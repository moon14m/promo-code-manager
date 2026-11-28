require('dotenv').config({ quiet: true });

const API = (process.env.API_URL || 'http://localhost:3000').replace(/\/$/, '');
const PARALLEL = 20;
const USES = 5;

async function call(method, path, token, body) {
  const response = await fetch(`${API}${path}`, {
    method,
    headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}) },
    body: body ? JSON.stringify(body) : undefined
  });
  const text = await response.text();
  return { status: response.status, body: text ? JSON.parse(text) : null };
}

async function login(username, password) {
  const res = await call('POST', '/api/auth/login', null, { username, password });
  if (res.status !== 200) throw new Error(`login ${username} failed: ${res.status}`);
  return res.body.token;
}

(async () => {
  const admin = await login('admin', process.env.SEED_ADMIN_PASSWORD);
  const cashier = await login('cashier', process.env.SEED_CASHIER_PASSWORD);
  const day = new Date().toISOString().slice(0, 10);
  const run = Date.now().toString(36).toUpperCase();

  const campaign = await call('POST', '/api/campaigns', admin, {
    name: `Concurrency ${run}`, startDate: day, endDate: day, budget: 1000
  });
  const code = `RACE-${run}`.slice(0, 20);
  const created = await call('POST', '/api/codes', admin, {
    code, campaignId: campaign.body.campaignId, discountType: 'fixed', discountValue: 5,
    minOrder: 0, maxUses: USES, validFrom: day, validTo: day
  });
  if (created.status !== 201) throw new Error(`code not created: ${JSON.stringify(created.body)}`);

  const results = await Promise.all(Array.from({ length: PARALLEL }, (_, i) =>
    call('POST', '/api/redemptions', cashier, { code, orderTotal: 50, orderId: `RACE-${run}-${i}` })));
  const counts = {};
  for (const r of results) counts[r.status] = (counts[r.status] || 0) + 1;
  const after = await call('GET', `/api/codes/${code}`, admin);

  console.log(`Status codes: ${JSON.stringify(counts)}`);
  console.log(`usedCount after the test: ${after.body.usedCount} of ${after.body.maxUses}`);
  const ok = (counts[201] || 0) === USES && after.body.usedCount === USES;
  console.log(ok ? 'PASS: exactly 5 redemptions succeeded.' : 'FAIL: the usage limit was not respected.');
  process.exitCode = ok ? 0 : 1;
})().catch((error) => {
  console.error(error.message);
  process.exit(1);
});
