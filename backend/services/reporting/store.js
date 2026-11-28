// Budget alerts and CSV export records. DynamoDB on Floci, Neon on Vercel (see shared/db.js).
// Campaigns, redemptions and attempts are read through the other two services' stores.
const { pickStore } = require('../../shared/db');

module.exports = pickStore(() => require('./dynamoStore'), () => require('./neonStore'));
