const { checkText, checkNumber, toCents, fromCents } = require('../../shared/http');

const REASONS = {
  CODE_NOT_FOUND: { status: 404, message: 'This promo code does not exist.' },
  CODE_DISABLED: { status: 422, message: 'This promo code has been disabled.' },
  CAMPAIGN_INACTIVE: { status: 422, message: 'The campaign of this code is not running.' },
  NOT_YET_VALID: { status: 422, message: 'This promo code is not valid yet.' },
  EXPIRED: { status: 422, message: 'This promo code has expired.' },
  USAGE_LIMIT_REACHED: { status: 422, message: 'This promo code has reached its usage limit.' },
  BELOW_MIN_ORDER: { status: 422, message: 'The order total is below the minimum order for this code.' },
  DUPLICATE_ORDER: { status: 409, message: 'This order has already used a promo code.' }
};

const ORDER_ID_PATTERN = /^[A-Za-z0-9-]{3,40}$/;

function validateOrderInput(body, needsOrderId) {
  const problem = checkText(body.code, 'Code', 4, 20) ||
    checkNumber(body.orderTotal, 'Order total', 0.01, 1000000);
  if (problem) return problem;
  if (needsOrderId && (typeof body.orderId !== 'string' || !ORDER_ID_PATTERN.test(body.orderId))) {
    return 'Order ID must be 3-40 characters: letters, numbers or "-".';
  }
  return null;
}

function findRejection(code, campaign, orderTotal, day) {
  if (!code) return 'CODE_NOT_FOUND';
  if (code.status !== 'active') return 'CODE_DISABLED';
  if (!campaign || campaign.status !== 'active') return 'CAMPAIGN_INACTIVE';
  if (day < code.validFrom || day < campaign.startDate) return 'NOT_YET_VALID';
  if (day > code.validTo || day > campaign.endDate) return 'EXPIRED';
  if (code.usedCount >= code.maxUses) return 'USAGE_LIMIT_REACHED';
  if (orderTotal < code.minOrder) return 'BELOW_MIN_ORDER';
  return null;
}

function calculateDiscount(code, orderTotal) {
  const totalCents = toCents(orderTotal);
  let discountCents;
  if (code.discountType === 'percentage') {
    discountCents = Math.round((totalCents * code.discountValue) / 100);
    if (code.maxDiscount !== null && code.maxDiscount !== undefined) {
      discountCents = Math.min(discountCents, toCents(code.maxDiscount));
    }
  } else {
    discountCents = Math.min(toCents(code.discountValue), totalCents);
  }
  return {
    orderTotal: fromCents(totalCents),
    discountAmount: fromCents(discountCents),
    finalTotal: fromCents(totalCents - discountCents)
  };
}

module.exports = { REASONS, ORDER_ID_PATTERN, validateOrderInput, findRejection, calculateDiscount };
