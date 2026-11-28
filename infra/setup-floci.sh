export AWS_PROFILE=floci AWS_PAGER="" MSYS_NO_PATHCONV=1
cd "$(dirname "$0")/.." || exit 1
ACCOUNT=000000000000
REGION=us-east-1
PREFIX=Promo
WEB_BUCKET=promo-web
REPORTS_BUCKET=promo-reports
QUEUE=promo-redemption-events
TOPIC=promo-budget-alerts
ALERT_INBOX=promo-budget-alerts-inbox
SECRET=promo-app/config
AUDIT_GROUP=/promo/audit
API_NAME=promo-code-http-api

aws() { command aws --endpoint-url http://localhost:4566 "$@"; }

if ! curl -s -o /dev/null http://localhost:4566/_floci/health; then
  echo "Floci is not running. Start Docker, then:"
  echo "  docker compose -f infra/floci/docker-compose.yml up -d"
  exit 1
fi

ok() {
  local output
  if ! output=$("$@" 2>&1); then
    if echo "$output" | grep -qiE 'already exists|ResourceInUse|AlreadyOwnedByYou|EntityAlreadyExists|ResourceConflict|ResourceExists'; then
      return 0
    fi
    echo "$output" >&2
    return 1
  fi
}

echo "1/9 DynamoDB tables"
create_table() {   
  ok aws dynamodb create-table --table-name "$PREFIX$1" \
    --attribute-definitions AttributeName="$2",AttributeType=S \
    --key-schema AttributeName="$2",KeyType=HASH \
    --billing-mode PAY_PER_REQUEST
  echo "  $PREFIX$1 (key $2)"
}
create_table Users username
create_table Sessions token
create_table Campaigns campaignId
create_table Codes code
create_table Redemptions orderId
create_table Attempts attemptId
create_table Alerts alertId
create_table Exports exportId

echo "2/9 SQS queue + SNS topic (with an SQS inbox that receives every alert)"
ok aws sqs create-queue --queue-name $QUEUE
ok aws sqs create-queue --queue-name $ALERT_INBOX
ok aws sns create-topic --name $TOPIC
TOPIC_ARN=arn:aws:sns:$REGION:$ACCOUNT:$TOPIC
if ! aws sns list-subscriptions-by-topic --topic-arn "$TOPIC_ARN" --query 'Subscriptions[].Endpoint' --output text | grep -q $ALERT_INBOX; then
  aws sns subscribe --topic-arn "$TOPIC_ARN" --protocol sqs \
    --notification-endpoint arn:aws:sqs:$REGION:$ACCOUNT:$ALERT_INBOX > /dev/null
fi

echo "3/9 S3 buckets: $WEB_BUCKET (website) and $REPORTS_BUCKET (CSV exports, private)"
ok aws s3 mb s3://$WEB_BUCKET
ok aws s3 mb s3://$REPORTS_BUCKET
aws s3api put-bucket-policy --bucket $WEB_BUCKET --policy file://infra/s3/public-read-policy.json > /dev/null 2>&1

echo "4/9 Secrets Manager: $SECRET"
SECRET_JSON='{"sessionTtlHours":8,"bulkMaxCodes":100,"cancelWindowHours":24}'
if aws secretsmanager describe-secret --secret-id $SECRET > /dev/null 2>&1; then
  aws secretsmanager put-secret-value --secret-id $SECRET --secret-string "$SECRET_JSON" > /dev/null
else
  aws secretsmanager create-secret --name $SECRET --secret-string "$SECRET_JSON" > /dev/null
fi

echo "5/9 CloudWatch Logs: $AUDIT_GROUP"
ok aws logs create-log-group --log-group-name $AUDIT_GROUP

echo "6/9 IAM: one role per service (least privilege)"
for SVC in campaign validation reporting; do
  ok aws iam create-role --role-name promo-$SVC-role \
    --assume-role-policy-document file://infra/iam/trust-policy.json
  aws iam put-role-policy --role-name promo-$SVC-role --policy-name promo-$SVC-access \
    --policy-document file://infra/iam/$SVC-policy.json
  echo "  promo-$SVC-role"
done

echo "7/9 Install, zip and deploy the three Lambda functions"
(cd backend && npm install --no-audit --no-fund --loglevel=error && npm run zip --silent) || exit 1

QUEUE_URL="http://floci:4566/$ACCOUNT/$QUEUE"
ENV_FILE=$(mktemp)
cat > "$ENV_FILE" <<JSON
{"Variables":{
  "NODE_ENV":"production",
  "DYNAMODB_PREFIX":"$PREFIX",
  "CORS_ORIGINS":"http://localhost:4566,http://localhost:8080",
  "REDEMPTION_QUEUE_URL":"$QUEUE_URL",
  "BUDGET_TOPIC_ARN":"$TOPIC_ARN",
  "REPORTS_BUCKET":"$REPORTS_BUCKET",
  "CONFIG_SECRET_ID":"$SECRET",
  "AUDIT_LOG_GROUP":"$AUDIT_GROUP"
}}
JSON

deploy_function() {   
  local FN=promo-$1-api
  if aws lambda get-function --function-name $FN > /dev/null 2>&1; then
    aws lambda update-function-code --function-name $FN --zip-file fileb://backend/lambda.zip > /dev/null
    aws lambda wait function-updated-v2 --function-name $FN
    aws lambda update-function-configuration --function-name $FN --runtime nodejs24.x \
      --handler lambda.$2 --role arn:aws:iam::$ACCOUNT:role/promo-$1-role --timeout 20 --memory-size 256 \
      --environment "file://$ENV_FILE" > /dev/null
  else
    aws lambda create-function --function-name $FN --runtime nodejs24.x --handler lambda.$2 \
      --role arn:aws:iam::$ACCOUNT:role/promo-$1-role --zip-file fileb://backend/lambda.zip \
      --timeout 20 --memory-size 256 --environment "file://$ENV_FILE" > /dev/null
  fi
  aws lambda wait function-active-v2 --function-name $FN
  echo "  $FN (handler lambda.$2)"
}
deploy_function campaign campaignHandler
deploy_function validation validationHandler
deploy_function reporting reportingHandler
rm -f "$ENV_FILE"

echo "8/9 API Gateway: one HTTP API, each route goes to its service's Lambda"
API_ID=$(aws apigatewayv2 get-apis --query "Items[?Name=='$API_NAME'].ApiId | [0]" --output text)
if [ -z "$API_ID" ] || [ "$API_ID" = "None" ]; then
  API_ID=$(aws apigatewayv2 create-api --name $API_NAME --protocol-type HTTP --query ApiId --output text)
  declare -A INTEGRATION
  for SVC in campaign validation reporting; do
    INTEGRATION[$SVC]=$(aws apigatewayv2 create-integration --api-id $API_ID \
      --integration-type AWS_PROXY --payload-format-version 2.0 \
      --integration-uri arn:aws:lambda:$REGION:$ACCOUNT:function:promo-$SVC-api \
      --query IntegrationId --output text)
  done
  while read -r SVC METHOD ROUTE_PATH; do
    [ -z "$SVC" ] && continue
    aws apigatewayv2 create-route --api-id $API_ID --route-key "$METHOD $ROUTE_PATH" \
      --target integrations/${INTEGRATION[$SVC]} > /dev/null
    echo "  $METHOD $ROUTE_PATH -> promo-$SVC-api"
  done < infra/routes.txt
  aws apigatewayv2 create-stage --api-id $API_ID --stage-name '$default' --auto-deploy > /dev/null
else
  echo "  $API_NAME already exists ($API_ID): reusing it"
fi
for SVC in campaign validation reporting; do
  aws lambda add-permission --function-name promo-$SVC-api --statement-id apigw-invoke \
    --action lambda:InvokeFunction --principal apigateway.amazonaws.com \
    --source-arn "arn:aws:execute-api:$REGION:$ACCOUNT:$API_ID/*" > /dev/null 2>&1
done
API_URL=http://$API_ID.execute-api.localhost.floci.io:4566
echo "  API_URL=$API_URL"

echo "9/9 Website on S3"
sed -i "s#^const FLOCI_API = .*#const FLOCI_API = '$API_URL';#" frontend/js/config.js
aws s3 cp frontend s3://$WEB_BUCKET --recursive --exclude "*" --include "*.html" --content-type text/html > /dev/null
aws s3 cp frontend/css s3://$WEB_BUCKET/css --recursive --content-type text/css > /dev/null
aws s3 cp frontend/js s3://$WEB_BUCKET/js --recursive --content-type text/javascript > /dev/null
aws s3 ls s3://$WEB_BUCKET --recursive | awk '{print "  " $4}'

echo
echo "Website: http://localhost:4566/$WEB_BUCKET/index.html"
echo "API:     $API_URL/api/health"
echo "Next:    create the three accounts once:  (cd backend && npm run seed)"
