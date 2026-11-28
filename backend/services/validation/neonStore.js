const { sql, iso } = require('../../shared/neon');

function toRedemption(row) {
  return row && {
    orderId: row.order_id,
    code: row.code,
    campaignId: row.campaign_id,
    orderTotal: Number(row.order_total),
    discountAmount: Number(row.discount_amount),
    finalTotal: Number(row.final_total),
    status: row.status,
    redeemedBy: row.redeemed_by,
    redeemedAt: iso(row.redeemed_at),
    cancelledBy: row.cancelled_by,
    cancelledAt: iso(row.cancelled_at)
  };
}

async function redeem(r) {
  let rows;
  try {
    rows = await sql`
      WITH used AS (
        UPDATE promo_codes SET used_count = used_count + 1, updated_at = now()
        WHERE code = ${r.code} AND status = 'active' AND used_count < max_uses
        RETURNING code
      )
      INSERT INTO redemptions (order_id, code, campaign_id, order_total, discount_amount, final_total,
                               status, redeemed_by, redeemed_at)
      SELECT ${r.orderId}, code, ${r.campaignId}, ${r.orderTotal}, ${r.discountAmount}, ${r.finalTotal},
             'redeemed', ${r.redeemedBy}, ${r.redeemedAt}
      FROM used
      RETURNING order_id`;
  } catch (error) {
    if (error.code === '23505') return 'DUPLICATE_ORDER';
    throw error;
  }
  if (rows.length === 1) return 'OK';
  const codes = await sql`SELECT status FROM promo_codes WHERE code = ${r.code}`;
  return codes[0] && codes[0].status === 'active' ? 'USAGE_LIMIT_REACHED' : 'CODE_DISABLED';
}

async function getRedemption(orderId) {
  const rows = await sql`SELECT * FROM redemptions WHERE order_id = ${orderId}`;
  return toRedemption(rows[0]);
}

async function listRedemptions() {
  const rows = await sql`SELECT * FROM redemptions`;
  return rows.map(toRedemption);
}

async function cancelRedemption(orderId, f) {
  const rows = await sql`
    WITH cancelled AS (
      UPDATE redemptions SET status = 'cancelled', cancelled_by = ${f.cancelledBy}, cancelled_at = ${f.cancelledAt}
      WHERE order_id = ${orderId} AND status = 'redeemed'
      RETURNING *
    ), released AS (
      UPDATE promo_codes SET used_count = used_count - 1, updated_at = now()
      WHERE code IN (SELECT code FROM cancelled) AND used_count > 0
    )
    SELECT * FROM cancelled`;
  return toRedemption(rows[0]);
}

async function recordAttempt(a) {
  await sql`
    INSERT INTO validation_attempts (attempt_id, code, campaign_id, stage, result, reason, order_total, username, at)
    VALUES (${a.attemptId}, ${a.code}, ${a.campaignId}, ${a.stage}, ${a.result}, ${a.reason},
            ${a.orderTotal}, ${a.username}, ${a.at})`;
}

async function listAttempts() {
  const rows = await sql`SELECT * FROM validation_attempts`;
  return rows.map((row) => ({
    attemptId: row.attempt_id,
    code: row.code,
    campaignId: row.campaign_id,
    stage: row.stage,
    result: row.result,
    reason: row.reason,
    orderTotal: row.order_total === null ? null : Number(row.order_total),
    username: row.username,
    at: iso(row.at)
  }));
}

module.exports = { redeem, getRedemption, listRedemptions, cancelRedemption, recordAttempt, listAttempts };
