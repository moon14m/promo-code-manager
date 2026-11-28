
const { pickStore } = require('../../shared/db');

module.exports = pickStore(() => require('./dynamoStore'), () => require('./neonStore'));
