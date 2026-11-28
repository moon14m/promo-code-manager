const crypto = require('crypto');
const { checkText, checkNumber, checkInteger, checkDate } = require('../../shared/http');

const CAMPAIGN_STATUSES = ['active', 'paused', 'archived'];
const STATUS_TRANSITIONS = {
  active: ['paused', 'archived'],
  paused: ['active', 'archived'],
  archived: []
};
const CODE_STATUSES = ['active', 'disabled'];
const DISCOUNT_TYPES = ['percentage', 'fixed'];
const CODE_PATTERN = /^[A-Z0-9-]{4,20}$/;
const PREFIX_PATTERN = /^[A-Z0-9]{2,8}$/;
const MAX_MONEY = 1000000;

function validateCampaign(body) {
  const { name, description = '', startDate, endDate, budget } = body;
  const problem = checkText(name, 'Name', 3, 80) ||
    (typeof description === 'string' && description.length <= 300 ? null : 'Description must be text of at most 300 characters.') ||
    checkDate(startDate, 'Start date') ||
    checkDate(endDate, 'End date') ||
    checkNumber(budget, 'Budget', 1, MAX_MONEY);
  if (problem) return problem;
  if (endDate < startDate) return 'End date must be on or after the start date.';
  return null;
}

function canChangeStatus(from, to) {
  return (STATUS_TRANSITIONS[from] || []).includes(to);
}

function normaliseCode(value) {
  return typeof value === 'string' ? value.trim().toUpperCase() : value;
}

function validateCodeRules(body, campaign) {
  const {
    discountType, discountValue, maxDiscount = null, minOrder = 0, maxUses, validFrom, validTo
  } = body;
  if (!DISCOUNT_TYPES.includes(discountType)) return 'Discount type must be percentage or fixed.';
  const problem = (discountType === 'percentage'
    ? checkNumber(discountValue, 'Discount value', 1, 100)
    : checkNumber(discountValue, 'Discount value', 0.01, MAX_MONEY)) ||
    (maxDiscount === null ? null : checkNumber(maxDiscount, 'Maximum discount', 0.01, MAX_MONEY)) ||
    checkNumber(minOrder, 'Minimum order', 0, MAX_MONEY) ||
    checkInteger(maxUses, 'Usage limit', 1, 100000) ||
    checkDate(validFrom, 'Valid from') ||
    checkDate(validTo, 'Valid to');
  if (problem) return problem;
  if (discountType === 'fixed' && maxDiscount !== null) return 'Maximum discount only applies to percentage codes.';
  if (validTo < validFrom) return 'Valid to must be on or after valid from.';
  if (validFrom < campaign.startDate || validTo > campaign.endDate) {
    return `Code dates must be inside the campaign dates (${campaign.startDate} to ${campaign.endDate}).`;
  }
  return null;
}

function buildCode(code, body, campaign, username) {
  const now = new Date().toISOString();
  return {
    code,
    campaignId: campaign.campaignId,
    discountType: body.discountType,
    discountValue: body.discountValue,
    maxDiscount: body.maxDiscount ?? null,
    minOrder: body.minOrder ?? 0,
    maxUses: body.maxUses,
    usedCount: 0,
    validFrom: body.validFrom,
    validTo: body.validTo,
    status: 'active',
    createdBy: username,
    createdAt: now,
    updatedAt: now
  };
}

const CODE_CHARS = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';

function generateCode(prefix) {
  let random = '';
  for (let i = 0; i < 6; i += 1) random += CODE_CHARS[crypto.randomInt(CODE_CHARS.length)];
  return `${prefix}-${random}`;
}

module.exports = {
  CAMPAIGN_STATUSES, CODE_STATUSES, CODE_PATTERN, PREFIX_PATTERN,
  validateCampaign, canChangeStatus, normaliseCode, validateCodeRules, buildCode, generateCode
};
