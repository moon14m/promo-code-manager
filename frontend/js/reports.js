// Reporting Service page (analyst, admin): budget alerts, budget forecast, rejection analysis, CSV exports.
const reportSession = requirePage(['analyst', 'admin']);

const rangeForm = document.querySelector('#range-form');
const fromInput = document.querySelector('#range-from');
const toInput = document.querySelector('#range-to');
const alertMessage = document.querySelector('#alert-message');
const exportMessage = document.querySelector('#export-message');

const REASON_TEXT = {
  CODE_NOT_FOUND: 'Code does not exist',
  CODE_DISABLED: 'Code disabled',
  CAMPAIGN_INACTIVE: 'Campaign not running',
  NOT_YET_VALID: 'Not valid yet',
  EXPIRED: 'Expired',
  USAGE_LIMIT_REACHED: 'Usage limit reached',
  BELOW_MIN_ORDER: 'Below minimum order',
  DUPLICATE_ORDER: 'Order already used a code'
};

function rangeQuery() {
  return `from=${fromInput.value}&to=${toInput.value}`;
}

function percentCell(value) {
  const bar = document.createElement('progress');
  bar.max = 100;
  bar.value = Math.min(value, 100);
  bar.className = value >= 100 ? 'over' : value >= 80 ? 'warn' : '';
  const label = document.createElement('span');
  label.textContent = ` ${value}%`;
  return cellWith(bar, label);
}

// ---------------------------------------------------------------------------
// Budget alerts: POST /api/alerts/refresh, GET /api/alerts, PATCH /api/alerts/{id}
// ---------------------------------------------------------------------------

async function acknowledge(alert) {
  const note = window.prompt(`Acknowledge the ${alert.threshold}% alert of "${alert.campaignName}". Note (optional):`, '');
  if (note === null) return;
  try {
    await apiRequest(`/api/alerts/${encodeURIComponent(alert.alertId)}`, { method: 'PATCH', body: { status: 'acknowledged', note } });
    showMessage(alertMessage, 'Alert acknowledged.', 'success');
    await loadAlerts();
  } catch (error) {
    showMessage(alertMessage, error.message, 'error');
  }
}

async function loadAlerts() {
  try {
    const alerts = await apiRequest('/api/alerts');
    fillTable(document.querySelector('#alert-rows'), alerts, (a) => [
      cell(a.campaignName), cellWith(badge(`${a.threshold}%`)), cell(`${a.usedPercent}%`),
      cell(`${money(a.spent)} / ${money(a.budget)}`), cell(a.createdAt.replace('T', ' ').slice(0, 16)),
      cell(a.notified ? 'sent' : 'not sent'), cellWith(badge(a.status)),
      a.status === 'open'
        ? cellWith(button('Acknowledge', () => acknowledge(a), 'small secondary'))
        : cell(a.acknowledgedBy ? `by ${a.acknowledgedBy}${a.note ? `: ${a.note}` : ''}` : '')
    ], 'No budget alerts yet.');
  } catch (error) {
    showMessage(alertMessage, `Could not load alerts: ${error.message}`, 'error');
  }
}

document.querySelector('#refresh-alerts').addEventListener('click', async () => {
  try {
    showMessage(alertMessage, 'Reading redemption events...');
    const result = await apiRequest('/api/alerts/refresh', { method: 'POST', body: {} });
    const events = result.eventsRead === null ? 'no queue (all campaigns checked)' : `${result.eventsRead} event(s) read from SQS`;
    showMessage(alertMessage, `${events}, ${result.campaignsChecked} campaign(s) checked, ${result.newAlerts.length} new alert(s).`,
      result.newAlerts.length ? 'error' : 'success');
    await Promise.all([loadAlerts(), loadBudgets()]);
  } catch (error) {
    showMessage(alertMessage, error.message, 'error');
  }
});

// ---------------------------------------------------------------------------
// Budget usage and forecast: GET /api/reports/budgets
// ---------------------------------------------------------------------------

async function loadBudgets() {
  try {
    const rows = await apiRequest('/api/reports/budgets');
    fillTable(document.querySelector('#budget-rows'), rows, (b) => [
      cell(b.name), cellWith(badge(b.status)), percentCell(b.usedPercent),
      cell(`${money(b.spent)} of ${money(b.budget)}`), cell(money(b.remaining)), cell(b.redemptions),
      cell(money(b.dailyBurn)), cell(b.projectedExhaustionDate || 'not before the end date')
    ], 'No campaigns yet.');
  } catch (error) {
    showMessage(alertMessage, `Could not load budgets: ${error.message}`, 'error');
  }
}

// ---------------------------------------------------------------------------
// Rejection analysis: GET /api/reports/rejections?from=&to=
// ---------------------------------------------------------------------------

async function loadRejections() {
  try {
    const report = await apiRequest(`/api/reports/rejections?${rangeQuery()}`);
    document.querySelector('#stat-attempts').textContent = report.totalAttempts;
    document.querySelector('#stat-rejected').textContent = report.rejected;
    document.querySelector('#stat-rate').textContent = `${report.rejectionRate}%`;

    const flagList = document.querySelector('#flag-list');
    flagList.replaceChildren();
    if (report.flags.length === 0) {
      const li = document.createElement('li');
      li.className = 'ok';
      li.textContent = 'Nothing suspicious in this period.';
      flagList.append(li);
    }
    for (const flag of report.flags) {
      const li = document.createElement('li');
      li.append(badge(flag.type.replaceAll('_', ' ')), document.createTextNode(` ${flag.message} (${flag.firstAt.slice(0, 16).replace('T', ' ')} to ${flag.lastAt.slice(11, 16)})`));
      flagList.append(li);
    }

    const reasons = Object.entries(report.byReason).sort((a, b) => b[1] - a[1]);
    fillTable(document.querySelector('#reason-rows'), reasons, ([reason, count]) => [
      cell(REASON_TEXT[reason] || reason), cell(count)
    ], 'No refusals.');
    fillTable(document.querySelector('#code-reject-rows'), report.byCode, (c) => [
      cell(c.code, 'mono'), cell(c.attempts), cell(c.rejected), cell(`${c.rejectionRate}%`),
      cell(c.topReason ? REASON_TEXT[c.topReason] || c.topReason : '-')
    ], 'No checks in this period.');
  } catch (error) {
    showMessage(document.querySelector('#range-message'), `Could not load the rejection analysis: ${error.message}`, 'error');
  }
}

// ---------------------------------------------------------------------------
// CSV exports: POST/GET /api/reports/exports, GET .../download, DELETE (admin)
// ---------------------------------------------------------------------------

async function deleteExport(e) {
  if (!window.confirm('Delete this export? The CSV file is removed and cannot be recovered.')) return;
  try {
    await apiRequest(`/api/reports/exports/${e.exportId}`, { method: 'DELETE' });
    showMessage(exportMessage, 'Export deleted.', 'success');
    await loadExports();
  } catch (error) {
    showMessage(exportMessage, error.message, 'error');
  }
}

async function loadExports() {
  try {
    const list = await apiRequest('/api/reports/exports');
    fillTable(document.querySelector('#export-rows'), list, (e) => {
      const actions = [button('Download', () => downloadFile(e.downloadPath, `${e.reportType}.csv`)
        .catch((error) => showMessage(exportMessage, error.message, 'error')), 'small')];
      if (reportSession.role === 'admin') actions.push(button('Delete', () => deleteExport(e), 'small danger'));
      return [
        cell(e.reportType), cell(e.reportType === 'budget-summary' ? 'all time' : `${e.from} to ${e.to}`),
        cell(e.rowCount), cell(e.storage === 's3' ? 'S3' : 'database'),
        cell(`${e.createdAt.replace('T', ' ').slice(0, 16)} by ${e.createdBy}`), cellWith(...actions)
      ];
    }, 'No exports yet.');
  } catch (error) {
    showMessage(exportMessage, `Could not load exports: ${error.message}`, 'error');
  }
}

document.querySelector('#export-form').addEventListener('submit', async (event) => {
  event.preventDefault();
  try {
    showMessage(exportMessage, 'Building the CSV...');
    const e = await apiRequest('/api/reports/exports', {
      method: 'POST', body: { reportType: document.querySelector('#export-type').value, from: fromInput.value, to: toInput.value }
    });
    showMessage(exportMessage, `CSV ready: ${e.rowCount} rows saved to ${e.storage === 's3' ? 'S3' : 'the database'}.`, 'success');
    await loadExports();
  } catch (error) {
    showMessage(exportMessage, error.message, 'error');
  }
});

rangeForm.addEventListener('submit', (event) => {
  event.preventDefault();
  if (fromInput.value > toInput.value) {
    showMessage(document.querySelector('#range-message'), 'From must be on or before To.', 'error');
    return;
  }
  document.querySelector('#range-message').textContent = '';
  loadRejections();
});

if (reportSession) {
  toInput.value = todayText();
  fromInput.value = daysFromToday(-29);
  loadAlerts();
  loadBudgets();
  loadRejections();
  loadExports();
}
