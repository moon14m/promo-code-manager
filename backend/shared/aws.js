// AWS services other than DynamoDB (Lab 8 social-floci-lab/backend/server.js).
// Every client is created with {} like Lab 7: on Lambda the IAM role and Floci's endpoint are used,
// on your PC the "floci" profile and AWS_ENDPOINT_URL in .env are used.
// Each feature is switched on by its environment variable, so the same code runs on Vercel,
// where these AWS services do not exist.
const { SQSClient, SendMessageCommand, ReceiveMessageCommand, DeleteMessageCommand } = require('@aws-sdk/client-sqs');
const { SNSClient, PublishCommand } = require('@aws-sdk/client-sns');
const { S3Client, PutObjectCommand, GetObjectCommand, DeleteObjectCommand } = require('@aws-sdk/client-s3');
const { SecretsManagerClient, GetSecretValueCommand } = require('@aws-sdk/client-secrets-manager');
const { CloudWatchLogsClient, PutLogEventsCommand, CreateLogStreamCommand } = require('@aws-sdk/client-cloudwatch-logs');

const QUEUE_URL = (process.env.REDEMPTION_QUEUE_URL || '').trim();
const TOPIC_ARN = (process.env.BUDGET_TOPIC_ARN || '').trim();
const REPORTS_BUCKET = (process.env.REPORTS_BUCKET || '').trim();
const CONFIG_SECRET_ID = (process.env.CONFIG_SECRET_ID || '').trim();
const AUDIT_LOG_GROUP = (process.env.AUDIT_LOG_GROUP || '').trim();

const sqs = new SQSClient({});
const sns = new SNSClient({});
// forcePathStyle: emulators such as Floci serve buckets as http://host:4566/bucket/key
const s3 = new S3Client({ forcePathStyle: true });
const secretsManager = new SecretsManagerClient({});
const cwLogs = new CloudWatchLogsClient({});

// ---------------------------------------------------------------------------
// Secrets Manager: runtime settings (Campaign & Code service), loaded once per Lambda container
// ---------------------------------------------------------------------------
const DEFAULT_CONFIG = { sessionTtlHours: 8, bulkMaxCodes: 100, cancelWindowHours: 24 };
let configPromise = null;

function loadConfig() {
  if (!configPromise) {
    configPromise = (async () => {
      if (!CONFIG_SECRET_ID) return { ...DEFAULT_CONFIG };
      try {
        const out = await secretsManager.send(new GetSecretValueCommand({ SecretId: CONFIG_SECRET_ID }));
        const config = { ...DEFAULT_CONFIG, ...JSON.parse(out.SecretString) };
        console.log(`[config] loaded from Secrets Manager ${CONFIG_SECRET_ID}`);
        return config;
      } catch (error) {
        console.warn(`[config] Secrets Manager unavailable (${error.message}); using defaults`);
        return { ...DEFAULT_CONFIG };
      }
    })();
  }
  return configPromise;
}

// ---------------------------------------------------------------------------
// SQS: Validation sends one message per redemption, Reporting reads them
// ---------------------------------------------------------------------------
async function sendRedemptionEvent(type, payload) {
  if (!QUEUE_URL) return false;
  try {
    await sqs.send(new SendMessageCommand({
      QueueUrl: QUEUE_URL,
      MessageBody: JSON.stringify({ type, payload, at: new Date().toISOString() })
    }));
    return true;
  } catch (error) {
    // The redemption is already saved; POST /api/alerts/refresh {scope:"all"} re-checks every campaign
    console.warn(`[sqs] send failed: ${error.message}`);
    return false;
  }
}

// Reads every waiting message (at most 10 batches of 10) and deletes the ones it read
async function drainRedemptionEvents() {
  if (!QUEUE_URL) return null;
  const events = [];
  for (let batch = 0; batch < 10; batch += 1) {
    const out = await sqs.send(new ReceiveMessageCommand({
      QueueUrl: QUEUE_URL, MaxNumberOfMessages: 10, WaitTimeSeconds: 0
    }));
    const messages = out.Messages || [];
    if (messages.length === 0) break;
    for (const message of messages) {
      try {
        events.push(JSON.parse(message.Body));
      } catch {
        console.warn('[sqs] skipped a message that is not JSON');
      }
      await sqs.send(new DeleteMessageCommand({ QueueUrl: QUEUE_URL, ReceiptHandle: message.ReceiptHandle }));
    }
  }
  return events;
}

// ---------------------------------------------------------------------------
// SNS: budget alerts
// ---------------------------------------------------------------------------
async function publishAlert(subject, message) {
  if (!TOPIC_ARN) return false;
  try {
    await sns.send(new PublishCommand({ TopicArn: TOPIC_ARN, Subject: subject, Message: message }));
    return true;
  } catch (error) {
    console.warn(`[sns] publish failed: ${error.message}`);
    return false;
  }
}

// ---------------------------------------------------------------------------
// S3: CSV report files
// ---------------------------------------------------------------------------
function s3Enabled() {
  return Boolean(REPORTS_BUCKET);
}

async function putReportFile(key, csvText) {
  await s3.send(new PutObjectCommand({
    Bucket: REPORTS_BUCKET, Key: key, Body: csvText, ContentType: 'text/csv; charset=utf-8'
  }));
}

async function getReportFile(key) {
  const out = await s3.send(new GetObjectCommand({ Bucket: REPORTS_BUCKET, Key: key }));
  return out.Body.transformToString('utf-8');
}

async function deleteReportFile(key) {
  await s3.send(new DeleteObjectCommand({ Bucket: REPORTS_BUCKET, Key: key }));
}

// ---------------------------------------------------------------------------
// CloudWatch Logs: audit trail (Lab 8 putLog). console.log already goes to the
// function's own log group; audit lines also go to one shared group for all services.
// ---------------------------------------------------------------------------
const streamName = `${process.env.AWS_LAMBDA_FUNCTION_NAME || 'local'}-${process.pid}`;
let streamReady = null;

async function audit(action, detail) {
  console.log(`AUDIT ${action} ${JSON.stringify(detail)}`);
  if (!AUDIT_LOG_GROUP) return;
  try {
    if (!streamReady) {
      streamReady = cwLogs.send(new CreateLogStreamCommand({
        logGroupName: AUDIT_LOG_GROUP, logStreamName: streamName
      })).catch((error) => {
        if (error.name !== 'ResourceAlreadyExistsException') throw error;
      });
    }
    await streamReady;
    await cwLogs.send(new PutLogEventsCommand({
      logGroupName: AUDIT_LOG_GROUP,
      logStreamName: streamName,
      logEvents: [{ timestamp: Date.now(), message: `AUDIT ${action} ${JSON.stringify(detail)}` }]
    }));
  } catch (error) {
    streamReady = null;
    console.warn(`[audit] putLogEvents failed: ${error.message}`);
  }
}

module.exports = {
  loadConfig, sendRedemptionEvent, drainRedemptionEvents, publishAlert,
  s3Enabled, putReportFile, getReportFile, deleteReportFile, audit
};
