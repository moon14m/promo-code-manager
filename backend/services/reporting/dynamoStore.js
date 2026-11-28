// Tables: PromoAlerts (key alertId = campaignId-threshold), PromoExports (key exportId)
const { table } = require('../../shared/db');
const { scanAll, getItem, putNew, updateFields, deleteItem } = require('../../shared/dynamo');

const ALERTS = table('Alerts');
const EXPORTS = table('Exports');

// false when this campaign already has an alert for this threshold (each alert fires once)
async function createAlert(alert) {
  return putNew(ALERTS, alert, 'alertId');
}

async function listAlerts() {
  return scanAll(ALERTS);
}

async function getAlert(alertId) {
  return getItem(ALERTS, { alertId });
}

async function updateAlert(alertId, fields) {
  return updateFields(ALERTS, { alertId }, fields);
}

async function createExport(record) {
  await putNew(EXPORTS, record, 'exportId');
}

// The list never includes the CSV text itself
async function listExports() {
  return (await scanAll(EXPORTS)).map(({ content, ...meta }) => meta);
}

async function getExport(exportId) {
  return getItem(EXPORTS, { exportId });
}

async function deleteExport(exportId) {
  return deleteItem(EXPORTS, { exportId });
}

module.exports = { createAlert, listAlerts, getAlert, updateAlert, createExport, listExports, getExport, deleteExport };
