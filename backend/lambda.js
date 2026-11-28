const serverless = require('serverless-http');
const { createApp } = require('./create-app');

module.exports.campaignHandler = serverless(createApp(['campaign-code']));
module.exports.validationHandler = serverless(createApp(['validation']));
module.exports.reportingHandler = serverless(createApp(['reporting']));
