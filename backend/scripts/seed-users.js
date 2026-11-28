require('dotenv').config({ quiet: true });
const authStore = require('../services/auth/store');
const { hashPassword } = require('../shared/auth');
const { validateCredentials } = require('../services/auth/controller');

const accounts = [
  { username: 'admin', role: 'admin', password: process.env.SEED_ADMIN_PASSWORD },
  { username: 'cashier', role: 'cashier', password: process.env.SEED_CASHIER_PASSWORD },
  { username: 'analyst', role: 'analyst', password: process.env.SEED_ANALYST_PASSWORD }
];

(async () => {
  for (const account of accounts) {
    const problem = validateCredentials(account.username, account.password || '');
    if (problem) {
      console.error(`${account.username}: set SEED_${account.role.toUpperCase()}_PASSWORD in .env (${problem})`);
      process.exitCode = 1;
      continue;
    }
    const { salt, hash } = await hashPassword(account.password);
    const created = await authStore.createUser({
      username: account.username,
      role: account.role,
      passwordHash: hash,
      passwordSalt: salt,
      createdAt: new Date().toISOString(),
      createdBy: 'seed-script'
    });
    console.log(`${account.username} (${account.role}): ${created ? 'created' : 'already exists, unchanged'}`);
  }
})().catch((error) => {
  console.error(`Seeding failed: ${error.message}`);
  process.exit(1);
});
