const { table } = require('../../shared/db');
const {
  db, UpdateCommand, scanAll, getItem, putNew, putItem, updateFields
} = require('../../shared/dynamo');

const CODES = table('Codes');
const REDEMPTIONS = table('Redemptions');
const ATTEMPTS = table('Attempts');

async function changeUsedCount(code, step, condition, values = {}) {
  try {
    await db.send(new UpdateCommand({
      TableName: CODES,
      Key: { code },
      UpdateExpression: 'ADD usedCount :step SET updatedAt = :now',
      ConditionExpression: `attribute_exists(code) AND ${condition}`,
      ...(condition.includes('#s') ? { ExpressionAttributeNames: { '#s': 'status' } } : {}),
      ExpressionAttributeValues: { ':step': step, ':now': new Date().toISOString(), ...values }
    }));
    return true;
  } catch (error) {
    if (error.name === 'ConditionalCheckFailedException') return false;
    throw error;
  }
}

async function redeem(redemption) {
  const took = await changeUsedCount(redemption.code, 1,
    'usedCount < maxUses AND #s = :active', { ':active': 'active' });
  if (!took) {
    const code = await getItem(CODES, { code: redemption.code });
    return code && code.status === 'active' ? 'USAGE_LIMIT_REACHED' : 'CODE_DISABLED';
  }
  const saved = await putNew(REDEMPTIONS, redemption, 'orderId');
  if (!saved) {
    await changeUsedCount(redemption.code, -1, 'usedCount > :zero', { ':zero': 0 });
    return 'DUPLICATE_ORDER';
  }
  return 'OK';
}

async function getRedemption(orderId) {
  return getItem(REDEMPTIONS, { orderId });
}

async function listRedemptions() {
  return scanAll(REDEMPTIONS);
}

async function cancelRedemption(orderId, fields) {
  const cancelled = await updateFields(REDEMPTIONS, { orderId }, fields, {
    condition: '#rs = :redeemed', names: { '#rs': 'status' }, values: { ':redeemed': 'redeemed' }
  });
  if (!cancelled) return null;
  await changeUsedCount(cancelled.code, -1, 'usedCount > :zero', { ':zero': 0 });
  return cancelled;
}

async function recordAttempt(attempt) {
  await putItem(ATTEMPTS, attempt);
}

async function listAttempts() {
  return scanAll(ATTEMPTS);
}

module.exports = { redeem, getRedemption, listRedemptions, cancelRedemption, recordAttempt, listAttempts };
