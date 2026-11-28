require('dotenv').config({ quiet: true });
const fs = require('fs');
const path = require('path');

const API = (process.env.API_URL || 'http://localhost:3000').replace(/\/$/, '');
const results = [];

async function call(method, urlPath, token, body, contentType = 'application/json') {
  const response = await fetch(`${API}${urlPath}`, {
    method,
    headers: { ...(body !== undefined ? { 'Content-Type': contentType } : {}), ...(token ? { Authorization: `Bearer ${token}` } : {}) },
    body: body === undefined ? undefined : (typeof body === 'string' ? body : JSON.stringify(body))
  });
  const text = await response.text();
  let json = null;
  try { json = text ? JSON.parse(text) : null; } catch { json = text; }
  return { status: response.status, body: json, headers: response.headers };
}

async function test(id, service, scenario, expected, fn) {
  let actual;
  let detail = '';
  try {
    const out = await fn();
    actual = out.status;
    detail = out.body && out.body.error ? out.body.error.code : '';
  } catch (error) {
    actual = 'ERROR';
    detail = error.message;
  }
  const pass = actual === expected;
  results.push({ id, service, scenario, expected, actual, detail, result: pass ? 'PASS' : 'FAIL' });
  console.log(`${pass ? 'PASS' : 'FAIL'}  ${id.padEnd(6)} ${String(expected).padEnd(4)} ${String(actual).padEnd(5)} ${scenario}${detail ? ` (${detail})` : ''}`);
}

const day = new Date().toISOString().slice(0, 10);
const plus = (days) => { const d = new Date(`${day}T00:00:00Z`); d.setUTCDate(d.getUTCDate() + days); return d.toISOString().slice(0, 10); };
const run = Date.now().toString(36).toUpperCase().slice(-6);

(async () => {
  console.log(`Testing ${API}\n`);
  const login = (u, p) => call('POST', '/api/auth/login', null, { username: u, password: p });
  const tokens = {};

  await test('A-01', 'auth', 'Health check', 200, () => call('GET', '/api/health'));
  for (const role of ['admin', 'cashier', 'analyst']) {
    await test(`A-0${['admin', 'cashier', 'analyst'].indexOf(role) + 2}`, 'auth', `Login as ${role}`, 200, async () => {
      const r = await login(role, process.env[`SEED_${role.toUpperCase()}_PASSWORD`]);
      tokens[role] = r.body && r.body.token;
      return r;
    });
  }
  await test('A-05', 'auth', 'Wrong password', 401, () => login('admin', 'not-the-password'));
  await test('A-06', 'auth', 'Login with missing fields', 400, () => login('admin', ''));
  await test('A-07', 'auth', 'No token', 401, () => call('GET', '/api/campaigns'));
  await test('A-08', 'auth', 'Tampered token', 401, () => call('GET', '/api/campaigns', 'f'.repeat(64)));
  await test('A-09', 'auth', 'Who am I', 200, () => call('GET', '/api/auth/me', tokens.cashier));
  await test('A-10', 'auth', 'Admin creates a staff account', 201, () =>
    call('POST', '/api/auth/users', tokens.admin, { username: `cash_${run}`, password: 'Temp-pass-123', role: 'cashier' }));
  await test('A-11', 'auth', 'Duplicate username', 409, () =>
    call('POST', '/api/auth/users', tokens.admin, { username: `cash_${run}`, password: 'Temp-pass-123', role: 'cashier' }));
  await test('A-12', 'auth', 'Cashier cannot create accounts', 403, () =>
    call('POST', '/api/auth/users', tokens.cashier, { username: `x_${run}`, password: 'Temp-pass-123', role: 'admin' }));

  let campaign;
  const campaignBody = { name: `Black Friday ${run}`, description: 'Test campaign', startDate: plus(-5), endDate: plus(30), budget: 200 };
  await test('C-01', 'campaign-code', 'Create campaign', 201, async () => {
    const r = await call('POST', '/api/campaigns', tokens.admin, campaignBody);
    campaign = r.body;
    return r;
  });
  await test('C-02', 'campaign-code', 'Create campaign, end before start', 400, () =>
    call('POST', '/api/campaigns', tokens.admin, { ...campaignBody, startDate: plus(10), endDate: plus(1) }));
  await test('C-03', 'campaign-code', 'Create campaign, missing name', 400, () =>
    call('POST', '/api/campaigns', tokens.admin, { ...campaignBody, name: undefined }));
  await test('C-04', 'campaign-code', 'Create campaign, wrong Content-Type', 415, () =>
    call('POST', '/api/campaigns', tokens.admin, 'name=x', 'text/plain'));
  await test('C-05', 'campaign-code', 'Cashier cannot create campaign', 403, () =>
    call('POST', '/api/campaigns', tokens.cashier, campaignBody));
  await test('C-06', 'campaign-code', 'List and search campaigns', 200, () =>
    call('GET', `/api/campaigns?status=active&q=${run}`, tokens.analyst));
  await test('C-07', 'campaign-code', 'Update campaign (PUT)', 200, () =>
    call('PUT', `/api/campaigns/${campaign.campaignId}`, tokens.admin, { ...campaignBody, name: `Black Friday ${run} v2` }));
  await test('C-08', 'campaign-code', 'Update unknown campaign', 404, () =>
    call('PUT', '/api/campaigns/00000000-0000-0000-0000-000000000000', tokens.admin, campaignBody));

  const codeBody = (code, extra = {}) => ({
    code, campaignId: campaign.campaignId, discountType: 'percentage', discountValue: 20,
    minOrder: 50, maxUses: 3, validFrom: plus(-1), validTo: plus(20), ...extra
  });
  const SAVE = `SAVE${run}`;
  await test('C-09', 'campaign-code', 'Create percentage code', 201, () => call('POST', '/api/codes', tokens.admin, codeBody(SAVE)));
  await test('C-10', 'campaign-code', 'Duplicate code', 409, () => call('POST', '/api/codes', tokens.admin, codeBody(SAVE)));
  await test('C-11', 'campaign-code', 'Percentage over 100', 400, () =>
    call('POST', '/api/codes', tokens.admin, codeBody(`BAD${run}`, { discountValue: 150 })));
  await test('C-12', 'campaign-code', 'Code dates outside campaign', 400, () =>
    call('POST', '/api/codes', tokens.admin, codeBody(`OUT${run}`, { validTo: plus(90) })));
  await test('C-13', 'campaign-code', 'Code for unknown campaign', 404, () =>
    call('POST', '/api/codes', tokens.admin, { ...codeBody(`NOC${run}`), campaignId: '00000000-0000-0000-0000-000000000000' }));
  await test('C-14', 'campaign-code', 'Bulk-generate 5 fixed codes', 201, () =>
    call('POST', '/api/codes/bulk', tokens.admin, { ...codeBody(undefined, { discountType: 'fixed', discountValue: 15 }), prefix: 'BULK', count: 5 }));
  await test('C-15', 'campaign-code', 'Bulk count above the limit in Secrets Manager', 400, () =>
    call('POST', '/api/codes/bulk', tokens.admin, { ...codeBody(undefined), prefix: 'BULK', count: 5000 }));
  await test('C-16', 'campaign-code', 'Search codes by campaign and status', 200, () =>
    call('GET', `/api/codes?campaignId=${campaign.campaignId}&status=active`, tokens.admin));
  const EXP = `EXP${run}`;
  await test('C-17', 'campaign-code', 'Create a code that expired yesterday', 201, () =>
    call('POST', '/api/codes', tokens.admin, codeBody(EXP, { validFrom: plus(-4), validTo: plus(-1) })));
  const OFF = `OFF${run}`;
  await test('C-18', 'campaign-code', 'Create then disable a code (PATCH)', 200, async () => {
    await call('POST', '/api/codes', tokens.admin, codeBody(OFF));
    return call('PATCH', `/api/codes/${OFF}`, tokens.admin, { status: 'disabled' });
  });
  await test('C-19', 'campaign-code', 'Delete an unused code', 204, async () => {
    await call('POST', '/api/codes', tokens.admin, codeBody(`DEL${run}`));
    return call('DELETE', `/api/codes/DEL${run}`, tokens.admin);
  });

  await test('V-01', 'validation', 'Validate a good code (20% of 500)', 200, () =>
    call('POST', '/api/validate', tokens.cashier, { code: SAVE.toLowerCase(), orderTotal: 500 }));
  await test('V-02', 'validation', 'Unknown code', 404, () => call('POST', '/api/validate', tokens.cashier, { code: `NOPE${run}`, orderTotal: 500 }));
  await test('V-03', 'validation', 'Expired code', 422, () => call('POST', '/api/validate', tokens.cashier, { code: EXP, orderTotal: 500 }));
  await test('V-04', 'validation', 'Disabled code', 422, () => call('POST', '/api/validate', tokens.cashier, { code: OFF, orderTotal: 500 }));
  await test('V-05', 'validation', 'Below minimum order', 422, () => call('POST', '/api/validate', tokens.cashier, { code: SAVE, orderTotal: 20 }));
  await test('V-06', 'validation', 'Order total is not a number', 400, () => call('POST', '/api/validate', tokens.cashier, { code: SAVE, orderTotal: 'abc' }));
  await test('V-07', 'validation', 'Analyst cannot validate', 403, () => call('POST', '/api/validate', tokens.analyst, { code: SAVE, orderTotal: 500 }));
  const order = (n) => `ORD-${run}-${n}`;
  await test('V-08', 'validation', 'Redeem the code for an order', 201, () =>
    call('POST', '/api/redemptions', tokens.cashier, { code: SAVE, orderTotal: 500, orderId: order(1) }));
  await test('V-09', 'validation', 'Same order redeemed twice', 409, () =>
    call('POST', '/api/redemptions', tokens.cashier, { code: SAVE, orderTotal: 500, orderId: order(1) }));
  await test('V-10', 'validation', 'Redeem without order ID', 400, () =>
    call('POST', '/api/redemptions', tokens.cashier, { code: SAVE, orderTotal: 500 }));
  await test('V-11', 'validation', 'Redeem 2nd and 3rd use', 201, async () => {
    await call('POST', '/api/redemptions', tokens.cashier, { code: SAVE, orderTotal: 400, orderId: order(2) });
    return call('POST', '/api/redemptions', tokens.cashier, { code: SAVE, orderTotal: 300, orderId: order(3) });
  });
  await test('V-12', 'validation', 'Usage limit reached (4th use of 3)', 422, () =>
    call('POST', '/api/redemptions', tokens.cashier, { code: SAVE, orderTotal: 300, orderId: order(4) }));
  await test('V-13', 'validation', 'List own redemptions', 200, () => call('GET', `/api/redemptions?code=${SAVE}`, tokens.cashier));
  await test('V-14', 'validation', 'Cancel a redemption (use given back)', 200, () =>
    call('DELETE', `/api/redemptions/${order(3)}`, tokens.cashier));
  await test('V-15', 'validation', 'Cancel it again', 409, () => call('DELETE', `/api/redemptions/${order(3)}`, tokens.cashier));
  await test('V-16', 'validation', 'Cancel unknown order', 404, () => call('DELETE', `/api/redemptions/NOPE-${run}`, tokens.cashier));
  await test('C-20', 'campaign-code', 'Delete a used code is refused', 409, () => call('DELETE', `/api/codes/${SAVE}`, tokens.admin));
  await test('C-21', 'campaign-code', 'Usage limit below uses is refused', 409, () =>
    call('PATCH', `/api/codes/${SAVE}`, tokens.admin, { maxUses: 1 }));
  for (let i = 0; i < 5; i += 1) await call('POST', '/api/validate', tokens.cashier, { code: `GUESS${run}${i}`, orderTotal: 100 });
  for (let i = 0; i < 2; i += 1) await call('POST', '/api/validate', tokens.cashier, { code: EXP, orderTotal: 100 });

  await test('R-01', 'reporting', 'Budget usage per campaign', 200, () => call('GET', '/api/reports/budgets', tokens.analyst));
  let refresh;
  await test('R-02', 'reporting', 'Refresh alerts: SQS events take the campaign past 80% of its budget', 200, async () => {
    refresh = await call('POST', '/api/alerts/refresh', tokens.analyst, {});
    return refresh;
  });
  await test('R-03', 'reporting', 'Alerts list contains the 80% alert of this campaign', 200, async () => {
    const r = await call('GET', `/api/alerts?campaignId=${campaign.campaignId}`, tokens.analyst);
    if (!Array.isArray(r.body) || !r.body.some((a) => a.threshold === 80)) return { status: 'NO_ALERT' };
    return r;
  });
  await test('R-04', 'reporting', 'Acknowledge the alert', 200, () =>
    call('PATCH', `/api/alerts/${campaign.campaignId}-80`, tokens.analyst, { status: 'acknowledged', note: 'Budget raised next week' }));
  await test('R-05', 'reporting', 'Acknowledge it again', 409, () =>
    call('PATCH', `/api/alerts/${campaign.campaignId}-80`, tokens.analyst, { status: 'acknowledged' }));
  await test('R-06', 'reporting', 'Unknown alert', 404, () => call('PATCH', '/api/alerts/nope-80', tokens.analyst, { status: 'acknowledged' }));
  await test('R-07', 'reporting', 'Rejection analysis with suspicious flags', 200, async () => {
    const r = await call('GET', `/api/reports/rejections?from=${day}&to=${day}`, tokens.analyst);
    if (!r.body.flags || !r.body.flags.some((f) => f.type === 'CODE_GUESSING')) return { status: 'NO_FLAG' };
    return r;
  });
  await test('R-08', 'reporting', 'Rejection analysis, from after to', 400, () =>
    call('GET', `/api/reports/rejections?from=${plus(5)}&to=${day}`, tokens.analyst));
  let exported;
  await test('R-09', 'reporting', 'Export budget summary as CSV (S3)', 201, async () => {
    exported = await call('POST', '/api/reports/exports', tokens.analyst, { reportType: 'budget-summary' });
    return exported;
  });
  await test('R-10', 'reporting', 'Export with unknown report type', 400, () =>
    call('POST', '/api/reports/exports', tokens.analyst, { reportType: 'everything' }));
  await test('R-11', 'reporting', 'Download the CSV', 200, async () => {
    const r = await call('GET', exported.body.downloadPath, tokens.analyst);
    if (typeof r.body !== 'string' || !r.body.startsWith('campaignId,')) return { status: 'NOT_CSV' };
    return r;
  });
  await test('R-12', 'reporting', 'List exports', 200, () => call('GET', '/api/reports/exports', tokens.analyst));
  await test('R-13', 'reporting', 'Cashier cannot read reports', 403, () => call('GET', '/api/reports/budgets', tokens.cashier));
  await test('R-14', 'reporting', 'Analyst cannot delete an export', 403, () => call('DELETE', `/api/reports/exports/${exported.body.exportId}`, tokens.analyst));
  await test('R-15', 'reporting', 'Admin deletes the export', 204, () => call('DELETE', `/api/reports/exports/${exported.body.exportId}`, tokens.admin));

  await test('I-01', 'integration', 'Archive campaign (disables its codes)', 200, () =>
    call('PATCH', `/api/campaigns/${campaign.campaignId}/status`, tokens.admin, { status: 'archived' }));
  await test('I-02', 'integration', 'Archived campaign cannot come back', 409, () =>
    call('PATCH', `/api/campaigns/${campaign.campaignId}/status`, tokens.admin, { status: 'active' }));
  await test('I-03', 'integration', 'Code of archived campaign is refused at checkout', 422, () =>
    call('POST', '/api/validate', tokens.cashier, { code: SAVE, orderTotal: 500 }));
  await test('A-13', 'auth', 'Logout', 204, () => call('POST', '/api/auth/logout', tokens.cashier));
  await test('A-14', 'auth', 'Old token after logout', 401, () => call('GET', '/api/auth/me', tokens.cashier));

  const failed = results.filter((r) => r.result === 'FAIL').length;
  console.log(`\n${results.length - failed} passed, ${failed} failed`);
  if (refresh && refresh.body) console.log(`Alert refresh: ${JSON.stringify({ eventsRead: refresh.body.eventsRead, newAlerts: (refresh.body.newAlerts || []).map((a) => a.alertId) })}`);
  const target = API.includes('floci') ? 'floci' : API.includes('vercel') ? 'vercel' : 'local';
  const outFile = path.join(__dirname, '..', '..', 'docs', `test-results-${target}.json`);
  fs.mkdirSync(path.dirname(outFile), { recursive: true });
  fs.writeFileSync(outFile, JSON.stringify({ api: API, ranAt: new Date().toISOString(), results }, null, 2));
  console.log(`Saved ${path.relative(process.cwd(), outFile)}`);
  process.exitCode = failed ? 1 : 0;
})();
