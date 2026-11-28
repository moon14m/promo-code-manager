const { randomUUID } = require('crypto');
const store = require('./store');
const codeStore = require('../campaign-code/store');
const rules = require('./rules');
const { normaliseCode } = require('../campaign-code/rules');
const { sendError, requireJson, today, readDateRange } = require('../../shared/http');
const { loadConfig, sendRedemptionEvent, audit } = require('../../shared/aws');

async function recordAttempt(req, stage, code, campaignId, reason) {
  try {
    await store.recordAttempt({
      attemptId: randomUUID(),
      code: String(code).slice(0, 20),
      campaignId: campaignId || null,
      stage,
      result: reason ? 'rejected' : 'accepted',
      reason: reason || null,
      orderTotal: typeof req.body.orderTotal === 'number' ? req.body.orderTotal : null,
      username: req.user.username,
      at: new Date().toISOString()
    });
  } catch (error) {
    console.warn(`[attempts] could not record attempt: ${error.message}`);
  }
}

function sendRejection(res, reason) {
  const { status, message } = rules.REASONS[reason];
  return sendError(res, status, reason, message);
}

async function checkCode(rawCode, orderTotal) {
  const code = await codeStore.getCode(normaliseCode(rawCode));
  const campaign = code ? await codeStore.getCampaign(code.campaignId) : null;
  return { code, campaign, reason: rules.findRejection(code, campaign, orderTotal, today()) };
}

async function validateCode(req, res) {
  if (!requireJson(req, res)) return;
  const problem = rules.validateOrderInput(req.body, false);
  if (problem) return sendError(res, 400, 'VALIDATION_ERROR', problem);

  const { code, reason } = await checkCode(req.body.code, req.body.orderTotal);
  await recordAttempt(req, 'validate', normaliseCode(req.body.code), code && code.campaignId, reason);
  if (reason) return sendRejection(res, reason);

  res.status(200).json({
    valid: true,
    code: code.code,
    campaignId: code.campaignId,
    discountType: code.discountType,
    discountValue: code.discountValue,
    remainingUses: code.maxUses - code.usedCount,
    ...rules.calculateDiscount(code, req.body.orderTotal)
  });
}

async function redeemCode(req, res) {
  if (!requireJson(req, res)) return;
  const problem = rules.validateOrderInput(req.body, true);
  if (problem) return sendError(res, 400, 'VALIDATION_ERROR', problem);
  const normalised = normaliseCode(req.body.code);

  if (await store.getRedemption(req.body.orderId)) {
    await recordAttempt(req, 'redeem', normalised, null, 'DUPLICATE_ORDER');
    return sendRejection(res, 'DUPLICATE_ORDER');
  }

  const { code, reason } = await checkCode(req.body.code, req.body.orderTotal);
  if (reason) {
    await recordAttempt(req, 'redeem', normalised, code && code.campaignId, reason);
    return sendRejection(res, reason);
  }

  const redemption = {
    orderId: req.body.orderId,
    code: code.code,
    campaignId: code.campaignId,
    ...rules.calculateDiscount(code, req.body.orderTotal),
    status: 'redeemed',
    redeemedBy: req.user.username,
    redeemedAt: new Date().toISOString()
  };
  const result = await store.redeem(redemption);
  if (result !== 'OK') {
    await recordAttempt(req, 'redeem', code.code, code.campaignId, result);
    if (result === 'USAGE_LIMIT_REACHED') {
      return sendError(res, 409, result, 'Another checkout just used the last use of this code.');
    }
    return sendRejection(res, result);
  }

  await recordAttempt(req, 'redeem', code.code, code.campaignId, null);
  await sendRedemptionEvent('RedemptionRecorded', {
    orderId: redemption.orderId, code: redemption.code,
    campaignId: redemption.campaignId, discountAmount: redemption.discountAmount
  });
  await audit('CODE_REDEEMED', { orderId: redemption.orderId, code: redemption.code, by: req.user.username });
  res.status(201).json(redemption);
}

async function listRedemptions(req, res) {
  const range = readDateRange(req.query);
  if (range.error) return sendError(res, 400, 'VALIDATION_ERROR', range.error);
  const code = req.query.code ? normaliseCode(req.query.code) : null;
  const { campaignId, orderId } = req.query;

  const items = (await store.listRedemptions())
    .filter((r) => req.user.role !== 'cashier' || r.redeemedBy === req.user.username)
    .filter((r) => !code || r.code === code)
    .filter((r) => !campaignId || r.campaignId === campaignId)
    .filter((r) => !orderId || r.orderId.includes(orderId))
    .filter((r) => r.redeemedAt.slice(0, 10) >= range.from && r.redeemedAt.slice(0, 10) <= range.to)
    .sort((a, b) => b.redeemedAt.localeCompare(a.redeemedAt));
  res.status(200).json(items);
}

async function cancelRedemption(req, res) {
  const existing = await store.getRedemption(req.params.orderId);
  if (!existing) return sendError(res, 404, 'REDEMPTION_NOT_FOUND', 'No redemption for this order.');
  if (existing.status !== 'redeemed') {
    return sendError(res, 409, 'ALREADY_CANCELLED', 'This redemption was already cancelled.');
  }
  if (req.user.role === 'cashier') {
    const { cancelWindowHours } = await loadConfig();
    const ageHours = (Date.now() - new Date(existing.redeemedAt).getTime()) / 3600000;
    if (existing.redeemedBy !== req.user.username) {
      return sendError(res, 403, 'FORBIDDEN', 'Cashiers can only cancel their own redemptions.');
    }
    if (ageHours > cancelWindowHours) {
      return sendError(res, 409, 'CANCEL_WINDOW_PASSED', `Redemptions can only be cancelled within ${cancelWindowHours} hours.`);
    }
  }

  const cancelled = await store.cancelRedemption(existing.orderId, {
    status: 'cancelled', cancelledBy: req.user.username, cancelledAt: new Date().toISOString()
  });
  if (!cancelled) return sendError(res, 409, 'ALREADY_CANCELLED', 'This redemption was already cancelled.');
  await sendRedemptionEvent('RedemptionCancelled', {
    orderId: cancelled.orderId, code: cancelled.code,
    campaignId: cancelled.campaignId, discountAmount: cancelled.discountAmount
  });
  await audit('REDEMPTION_CANCELLED', { orderId: cancelled.orderId, by: req.user.username });
  res.status(200).json(cancelled);
}

module.exports = { validateCode, redeemCode, listRedemptions, cancelRedemption };
