// Tables: budget_alerts, report_exports (see db/schema.sql)
const { sql, iso } = require('../../shared/neon');

function toAlert(row) {
  return row && {
    alertId: row.alert_id,
    campaignId: row.campaign_id,
    campaignName: row.campaign_name,
    threshold: row.threshold,
    usedPercent: Number(row.used_percent),
    spent: Number(row.spent),
    budget: Number(row.budget),
    status: row.status,
    notified: row.notified,
    createdAt: iso(row.created_at),
    acknowledgedBy: row.acknowledged_by,
    acknowledgedAt: iso(row.acknowledged_at),
    note: row.note
  };
}

function toExport(row, withContent) {
  if (!row) return row;
  const record = {
    exportId: row.export_id,
    reportType: row.report_type,
    from: row.from_date,
    to: row.to_date,
    rowCount: row.row_count,
    sizeBytes: row.size_bytes,
    storage: row.storage,
    s3Key: row.s3_key,
    createdBy: row.created_by,
    createdAt: iso(row.created_at)
  };
  if (withContent) record.content = row.content;
  return record;
}

async function createAlert(a) {
  const rows = await sql`
    INSERT INTO budget_alerts (alert_id, campaign_id, campaign_name, threshold, used_percent, spent, budget,
                               status, notified, created_at)
    VALUES (${a.alertId}, ${a.campaignId}, ${a.campaignName}, ${a.threshold}, ${a.usedPercent}, ${a.spent},
            ${a.budget}, ${a.status}, ${a.notified}, ${a.createdAt})
    ON CONFLICT (alert_id) DO NOTHING
    RETURNING alert_id`;
  return rows.length === 1;
}

async function listAlerts() {
  const rows = await sql`SELECT * FROM budget_alerts`;
  return rows.map(toAlert);
}

async function getAlert(alertId) {
  const rows = await sql`SELECT * FROM budget_alerts WHERE alert_id = ${alertId}`;
  return toAlert(rows[0]);
}

async function updateAlert(alertId, f) {
  const rows = await sql`
    UPDATE budget_alerts SET
      status = COALESCE(${f.status ?? null}, status),
      notified = COALESCE(${f.notified ?? null}, notified),
      acknowledged_by = COALESCE(${f.acknowledgedBy ?? null}, acknowledged_by),
      acknowledged_at = COALESCE(${f.acknowledgedAt ?? null}, acknowledged_at),
      note = COALESCE(${f.note ?? null}, note)
    WHERE alert_id = ${alertId}
    RETURNING *`;
  return toAlert(rows[0]);
}

async function createExport(e) {
  await sql`
    INSERT INTO report_exports (export_id, report_type, from_date, to_date, row_count, size_bytes, storage,
                                s3_key, content, created_by, created_at)
    VALUES (${e.exportId}, ${e.reportType}, ${e.from}, ${e.to}, ${e.rowCount}, ${e.sizeBytes}, ${e.storage},
            ${e.s3Key ?? null}, ${e.content ?? null}, ${e.createdBy}, ${e.createdAt})`;
}

async function listExports() {
  const rows = await sql`SELECT * FROM report_exports`;
  return rows.map((row) => toExport(row, false));
}

async function getExport(exportId) {
  const rows = await sql`SELECT * FROM report_exports WHERE export_id = ${exportId}`;
  return toExport(rows[0], true);
}

async function deleteExport(exportId) {
  const rows = await sql`DELETE FROM report_exports WHERE export_id = ${exportId} RETURNING export_id`;
  return rows.length === 1;
}

module.exports = { createAlert, listAlerts, getAlert, updateAlert, createExport, listExports, getExport, deleteExport };
