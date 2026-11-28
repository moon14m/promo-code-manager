// Reporting Service (Student 3): budget alerts (SQS in, SNS out), rejection analysis with
// suspicious-activity flags, and CSV exports saved to S3 with a download link.
const { randomUUID } = require('crypto');
const store = require('./store');
const codeStore = require('../campaign-code/store');
const validationStore = require('../validation/store');
const analytics = require('./analytics');
const { sendError, requireJson, today, readDateRange } = require('../../shared/http');
const {
  drainRedemptionEvents, publishAlert, s3Enabled, putReportFile, getReportFile, deleteReportFile, audit
} = require('../../shared/aws');

const REPORT_TYPES = ['budget-summary', 'rejections', 'redemptions'];
const ALERT_STATUSES = ['open', 'acknowledged'];

async function budgetRows(campaigns) {
  const redemptions = await validationStore.listRedemptions();
  const day = today();
  return campaigns.map((c) => analytics.summariseBudget(c, redemptions, day));
}

// ---------------------------------------------------------------------------
// Budget usage and alerts
// ---------------------------------------------------------------------------

// GET /api/reports/budgets?status=active
async function getBudgets(req, res) {
  const { status } = req.query;
  const campaigns = (await codeStore.listCampaigns()).filter((c) => !status || c.status === status);
  const rows = await budgetRows(campaigns);
  res.status(200).json(rows.sort((a, b) => b.usedPercent - a.usedPercent));
}

// POST /api/alerts/refresh  { scope?: "all" }
// Reads the redemption events the Validation Service put on SQS, re-checks the budget of every
// campaign they mention and raises an alert (saved + SNS) the first time 80% or 100% is passed.
// Without a queue (Vercel), or with scope "all", every campaign that is not archived is checked.
async function refreshAlerts(req, res) {
  const events = await drainRedemptionEvents();
  const campaigns = (await codeStore.listCampaigns()).filter((c) => c.status !== 'archived');
  let toCheck = campaigns;
  if (events !== null && req.body && req.body.scope !== 'all') {
    const changed = new Set(events.map((e) => e.payload && e.payload.campaignId));
    toCheck = campaigns.filter((c) => changed.has(c.campaignId));
  }

  const newAlerts = [];
  for (const row of await budgetRows(toCheck)) {
    for (const threshold of row.thresholdsCrossed) {
      const alert = {
        alertId: `${row.campaignId}-${threshold}`,
        campaignId: row.campaignId,
        campaignName: row.name,
        threshold,
        usedPercent: row.usedPercent,
        spent: row.spent,
        budget: row.budget,
        status: 'open',
        notified: false,
        createdAt: new Date().toISOString()
      };
      if (!(await store.createAlert(alert))) continue;   // already raised earlier
      alert.notified = await publishAlert(
        `Budget alert: ${row.name} passed ${threshold}%`,
        JSON.stringify({ type: 'BudgetThresholdCrossed', ...alert })
      );
      if (alert.notified) await store.updateAlert(alert.alertId, { notified: true });
      await audit('BUDGET_ALERT', { alertId: alert.alertId, usedPercent: row.usedPercent });
      newAlerts.push(alert);
    }
  }
  res.status(200).json({
    eventsRead: events === null ? null : events.length,
    campaignsChecked: toCheck.length,
    newAlerts
  });
}

// GET /api/alerts?status=open&campaignId=
async function listAlerts(req, res) {
  const { status, campaignId } = req.query;
  if (status && !ALERT_STATUSES.includes(status)) {
    return sendError(res, 400, 'VALIDATION_ERROR', 'Status must be open or acknowledged.');
  }
  const alerts = (await store.listAlerts())
    .filter((a) => !status || a.status === status)
    .filter((a) => !campaignId || a.campaignId === campaignId)
    .sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  res.status(200).json(alerts);
}

// PATCH /api/alerts/:id  { status: "acknowledged", note? }
async function acknowledgeAlert(req, res) {
  if (!requireJson(req, res)) return;
  const status = req.body.status ?? req.query.status;   // Lab 7 ?status= fallback
  if (status !== 'acknowledged') {
    return sendError(res, 400, 'VALIDATION_ERROR', 'Status must be acknowledged.');
  }
  const note = req.body.note ?? '';
  if (typeof note !== 'string' || note.length > 200) {
    return sendError(res, 400, 'VALIDATION_ERROR', 'Note must be text of at most 200 characters.');
  }
  const existing = await store.getAlert(req.params.id);
  if (!existing) return sendError(res, 404, 'ALERT_NOT_FOUND', 'Alert not found.');
  if (existing.status === 'acknowledged') {
    return sendError(res, 409, 'ALREADY_ACKNOWLEDGED', 'This alert was already acknowledged.');
  }
  const alert = await store.updateAlert(existing.alertId, {
    status, note: note.trim(), acknowledgedBy: req.user.username, acknowledgedAt: new Date().toISOString()
  });
  res.status(200).json(alert);
}

// ---------------------------------------------------------------------------
// Rejection analysis
// ---------------------------------------------------------------------------

// GET /api/reports/rejections?from=&to=&campaignId=
async function getRejections(req, res) {
  const range = readDateRange(req.query);
  if (range.error) return sendError(res, 400, 'VALIDATION_ERROR', range.error);
  const { campaignId } = req.query;
  const attempts = (await validationStore.listAttempts())
    .filter((a) => !campaignId || a.campaignId === campaignId);
  res.status(200).json(analytics.analyseRejections(attempts, range.from, range.to));
}

// ---------------------------------------------------------------------------
// CSV exports (S3)
// ---------------------------------------------------------------------------

async function buildReport(reportType, from, to) {
  if (reportType === 'budget-summary') {
    const rows = await budgetRows(await codeStore.listCampaigns());
    const headers = ['campaignId', 'name', 'status', 'startDate', 'endDate', 'budget', 'spent', 'remaining',
      'usedPercent', 'redemptions', 'revenueAfterDiscount', 'dailyBurn', 'projectedExhaustionDate'];
    return { headers, rows };
  }
  if (reportType === 'rejections') {
    const report = analytics.analyseRejections(await validationStore.listAttempts(), from, to);
    const reasons = Object.keys(report.byReason).sort();
    const rows = report.byCode.map((c) => {
      const row = { ...c };
      for (const reason of reasons) row[reason] = c.reasons[reason] || 0;
      return row;
    });
    return { headers: ['code', 'campaignId', 'attempts', 'rejected', 'rejectionRate', 'topReason', ...reasons], rows };
  }
  const rows = (await validationStore.listRedemptions())
    .filter((r) => r.redeemedAt.slice(0, 10) >= from && r.redeemedAt.slice(0, 10) <= to)
    .sort((a, b) => a.redeemedAt.localeCompare(b.redeemedAt));
  const headers = ['orderId', 'code', 'campaignId', 'orderTotal', 'discountAmount', 'finalTotal', 'status',
    'redeemedBy', 'redeemedAt', 'cancelledBy', 'cancelledAt'];
  return { headers, rows };
}

function downloadPath(exportId) {
  return `/api/reports/exports/${exportId}/download`;
}

// POST /api/reports/exports  { reportType, from?, to? }
async function createExport(req, res) {
  if (!requireJson(req, res)) return;
  const { reportType } = req.body;
  if (!REPORT_TYPES.includes(reportType)) {
    return sendError(res, 400, 'VALIDATION_ERROR', `Report type must be one of: ${REPORT_TYPES.join(', ')}.`);
  }
  const range = readDateRange(req.body);
  if (range.error) return sendError(res, 400, 'VALIDATION_ERROR', range.error);

  const { headers, rows } = await buildReport(reportType, range.from, range.to);
  const csv = analytics.toCsv(headers, rows);
  const exportId = randomUUID();
  const record = {
    exportId,
    reportType,
    from: range.from,
    to: range.to,
    rowCount: rows.length,
    sizeBytes: Buffer.byteLength(csv),
    storage: s3Enabled() ? 's3' : 'database',
    createdBy: req.user.username,
    createdAt: new Date().toISOString()
  };
  if (s3Enabled()) {
    record.s3Key = `exports/${record.createdAt.slice(0, 10)}/${reportType}-${exportId}.csv`;
    await putReportFile(record.s3Key, csv);
  } else {
    record.content = csv;
  }
  await store.createExport(record);
  await audit('REPORT_EXPORTED', { exportId, reportType, rows: rows.length, by: req.user.username });

  const { content, ...meta } = record;
  res.status(201).json({ ...meta, downloadPath: downloadPath(exportId) });
}

// GET /api/reports/exports
async function listExports(req, res) {
  const exportsList = (await store.listExports())
    .map((e) => ({ ...e, downloadPath: downloadPath(e.exportId) }))
    .sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  res.status(200).json(exportsList);
}

// GET /api/reports/exports/:id/download  -> the CSV file (read back from S3)
async function downloadExport(req, res) {
  const record = await store.getExport(req.params.id);
  if (!record) return sendError(res, 404, 'EXPORT_NOT_FOUND', 'Export not found.');
  const csv = record.storage === 's3' ? await getReportFile(record.s3Key) : record.content;
  res.status(200)
    .set('Content-Type', 'text/csv; charset=utf-8')
    .set('Content-Disposition', `attachment; filename="${record.reportType}-${record.from}-to-${record.to}.csv"`)
    .send(csv);
}

// DELETE /api/reports/exports/:id
async function deleteExport(req, res) {
  const record = await store.getExport(req.params.id);
  if (!record) return sendError(res, 404, 'EXPORT_NOT_FOUND', 'Export not found.');
  if (record.storage === 's3') await deleteReportFile(record.s3Key);
  await store.deleteExport(record.exportId);
  await audit('REPORT_DELETED', { exportId: record.exportId, by: req.user.username });
  res.status(204).end();
}

module.exports = {
  getBudgets, refreshAlerts, listAlerts, acknowledgeAlert, getRejections,
  createExport, listExports, downloadExport, deleteExport
};
