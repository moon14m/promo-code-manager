# Promo Code Manager

A cloud web application for marketing teams: create campaigns and promo codes (discount type,
usage limit, validity dates), check and redeem codes at checkout, and follow campaign budgets
with alerts, rejection analysis and CSV exports.

Three services, one per student, in one Express code base:

| Service | Student | Lambda on Floci | AWS services used |
|---|---|---|---|
| Campaign & Code (+ sign-in) | Student 1 | `promo-campaign-api` | Lambda, DynamoDB, Secrets Manager, IAM, API Gateway |
| Validation | Student 2 | `promo-validation-api` | Lambda, DynamoDB (conditional updates), SQS, IAM, API Gateway |
| Reporting | Student 3 | `promo-reporting-api` | Lambda, SQS, SNS, S3, CloudWatch Logs, IAM, API Gateway |

The same code also runs as one Express app on Vercel, using Neon Postgres (Lab 5).

## Folders

```
frontend/   HTML, CSS, JavaScript pages (sign-in, admin, checkout, reports)
backend/    Express API
  create-app.js      middleware + routes (createApp)
  server.js          all services on your PC and on Vercel
  lambda.js          one handler per service for AWS Lambda
  shared/            validation helpers, auth, DynamoDB / Neon / AWS clients
  services/          auth, campaign-code, validation, reporting (routes, controller, rules, stores)
  db/schema.sql      Neon tables
  scripts/           zip, seed accounts, self-check, API test, concurrency test
infra/      Floci: docker-compose, setup script, routes, IAM policies, S3 policy
docs/       API contract, deployment guide, test results
```

## Run on Floci (main deployment)

```bash
docker compose -f infra/floci/docker-compose.yml up -d
aws configure set aws_access_key_id test --profile floci
aws configure set aws_secret_access_key test --profile floci
aws configure set region us-east-1 --profile floci
cp backend/.env.example backend/.env      # then set the three SEED_*_PASSWORD values
bash infra/setup-floci.sh                 # tables, queue, topic, buckets, secret, roles, 3 Lambdas, API, website
(cd backend && npm run seed)              # creates admin, cashier and analyst
```

Open `http://localhost:4566/promo-web/index.html` and sign in. The Floci console is at
`http://localhost:4566/_floci/ui`.

## Run on your PC (development)

```bash
cd backend && npm install && npm run dev        # http://localhost:3000, uses Floci (or Neon) from .env
cd frontend && npm install && npm start         # http://localhost:8080
```

## Tests

```bash
cd backend
npm run selfcheck                                          # business rules, no network
API_URL=http://<api-id>.execute-api.localhost.floci.io:4566 npm run test:api
API_URL=http://<api-id>.execute-api.localhost.floci.io:4566 npm run test:concurrency
```

`test:api` saves its results to `docs/test-results-<target>.json`.

## Deploy to Vercel + Neon

See [docs/deployment.md](docs/deployment.md).

## Secrets

`backend/.env` holds the Neon connection string and the seed passwords. It is in `.gitignore`
and must never be committed. Floci uses the dummy keys `test/test`, which are not secrets.
