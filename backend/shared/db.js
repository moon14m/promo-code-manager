const dynamoPrefix = (process.env.DYNAMODB_PREFIX || '').trim();
const databaseUrl = (process.env.DATABASE_URL || '').trim();

let mode = null;
if (dynamoPrefix) mode = 'dynamodb';
else if (databaseUrl) mode = 'neon';

if (mode === 'dynamodb') {
  console.log(`Storage: DynamoDB tables with prefix ${dynamoPrefix}`);
} else if (mode === 'neon') {
  console.log('Storage: Neon Postgres (DATABASE_URL)');
} else {
  console.error('Storage: NOT CONFIGURED. Set DYNAMODB_PREFIX (Floci) or DATABASE_URL (Neon).');
}

function pickStore(loadDynamo, loadNeon) {
  if (mode === 'neon') return loadNeon();
  return loadDynamo();
}

function table(name) {
  return `${dynamoPrefix}${name}`;
}

module.exports = { mode, pickStore, table };
