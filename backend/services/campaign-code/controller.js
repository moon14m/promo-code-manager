const { randomUUID } = require('crypto');
const store = require('./store');
const rules = require('./rules');
const { sendError, requireJson, checkInteger, checkDate } = require('../../shared/http');
const { loadConfig, audit } = require('../../shared/aws');

const byNewest = (a, b) => b.createdAt.localeCompare(a.createdAt);


async function createCampaign(req, res) {
  if (!requireJson(req, res)) return;
  const problem = rules.validateCampaign(req.body);
  if (problem) return sendError(res, 400, 'VALIDATION_ERROR', problem);

  const now = new Date().toISOString();
  const campaign = await store.createCampaign({
    campaignId: randomUUID(),
    name: req.body.name.trim(),
    description: (req.body.description || '').trim(),
    startDate: req.body.startDate,
    endDate: req.body.endDate,
    budget: req.body.budget,
    status: 'active',
    createdBy: req.user.username,
    createdAt: now,
    updatedAt: now
  });
  await audit('CAMPAIGN_CREATED', { campaignId: campaign.campaignId, by: req.user.username });
  res.status(201).json(campaign);
}

async function listCampaigns(req, res) {
  const { status, q } = req.query;
  if (status && !rules.CAMPAIGN_STATUSES.includes(status)) {
    return sendError(res, 400, 'VALIDATION_ERROR', `Status must be one of: ${rules.CAMPAIGN_STATUSES.join(', ')}.`);
  }
  const search = (q || '').trim().toLowerCase();
  const campaigns = (await store.listCampaigns())
    .filter((c) => !status || c.status === status)
    .filter((c) => !search || c.name.toLowerCase().includes(search))
    .sort(byNewest);
  res.status(200).json(campaigns);
}

async function getCampaign(req, res) {
  const campaign = await store.getCampaign(req.params.id);
  if (!campaign) return sendError(res, 404, 'CAMPAIGN_NOT_FOUND', 'Campaign not found.');
  const codes = (await store.listCodes()).filter((c) => c.campaignId === campaign.campaignId).sort(byNewest);
  res.status(200).json({ ...campaign, codes });
}

async function updateCampaign(req, res) {
  if (!requireJson(req, res)) return;
  const existing = await store.getCampaign(req.params.id);
  if (!existing) return sendError(res, 404, 'CAMPAIGN_NOT_FOUND', 'Campaign not found.');
  if (existing.status === 'archived') {
    return sendError(res, 409, 'CAMPAIGN_ARCHIVED', 'An archived campaign cannot be changed.');
  }
  const problem = rules.validateCampaign(req.body);
  if (problem) return sendError(res, 400, 'VALIDATION_ERROR', problem);

  const campaign = await store.updateCampaign(existing.campaignId, {
    name: req.body.name.trim(),
    description: (req.body.description || '').trim(),
    startDate: req.body.startDate,
    endDate: req.body.endDate,
    budget: req.body.budget,
    updatedAt: new Date().toISOString()
  });
  res.status(200).json(campaign);
}

async function changeCampaignStatus(req, res) {
  if (!requireJson(req, res)) return;
  const status = (req.body && req.body.status) || req.query.status;
  if (!rules.CAMPAIGN_STATUSES.includes(status)) {
    return sendError(res, 400, 'VALIDATION_ERROR', `Status must be one of: ${rules.CAMPAIGN_STATUSES.join(', ')}.`);
  }
  const existing = await store.getCampaign(req.params.id);
  if (!existing) return sendError(res, 404, 'CAMPAIGN_NOT_FOUND', 'Campaign not found.');
  if (!rules.canChangeStatus(existing.status, status)) {
    return sendError(res, 409, 'INVALID_STATUS_CHANGE', `A campaign cannot go from ${existing.status} to ${status}.`);
  }

  const campaign = await store.updateCampaign(existing.campaignId, { status, updatedAt: new Date().toISOString() });
  let disabledCodes = 0;
  if (status === 'archived') disabledCodes = await store.disableCampaignCodes(existing.campaignId);
  await audit('CAMPAIGN_STATUS', { campaignId: existing.campaignId, from: existing.status, to: status, by: req.user.username });
  res.status(200).json({ ...campaign, disabledCodes });
}


async function loadOpenCampaign(res, campaignId) {
  if (typeof campaignId !== 'string' || !campaignId) {
    sendError(res, 400, 'VALIDATION_ERROR', 'campaignId is required.');
    return null;
  }
  const campaign = await store.getCampaign(campaignId);
  if (!campaign) {
    sendError(res, 404, 'CAMPAIGN_NOT_FOUND', 'Campaign not found.');
    return null;
  }
  if (campaign.status === 'archived') {
    sendError(res, 409, 'CAMPAIGN_ARCHIVED', 'Codes cannot be added to an archived campaign.');
    return null;
  }
  return campaign;
}

async function createCode(req, res) {
  if (!requireJson(req, res)) return;
  const code = rules.normaliseCode(req.body.code);
  if (typeof code !== 'string' || !rules.CODE_PATTERN.test(code)) {
    return sendError(res, 400, 'VALIDATION_ERROR', 'Code must be 4-20 characters: letters, numbers or "-".');
  }
  const campaign = await loadOpenCampaign(res, req.body.campaignId);
  if (!campaign) return;
  const problem = rules.validateCodeRules(req.body, campaign);
  if (problem) return sendError(res, 400, 'VALIDATION_ERROR', problem);

  const item = rules.buildCode(code, req.body, campaign, req.user.username);
  const created = await store.createCode(item);
  if (!created) return sendError(res, 409, 'DUPLICATE_CODE', `The code ${code} already exists.`);
  await audit('CODE_CREATED', { code, campaignId: campaign.campaignId, by: req.user.username });
  res.status(201).json(item);
}

async function createBulkCodes(req, res) {
  if (!requireJson(req, res)) return;
  const { bulkMaxCodes } = await loadConfig();
  const prefix = rules.normaliseCode(req.body.prefix);
  if (typeof prefix !== 'string' || !rules.PREFIX_PATTERN.test(prefix)) {
    return sendError(res, 400, 'VALIDATION_ERROR', 'Prefix must be 2-8 letters or numbers.');
  }
  const countProblem = checkInteger(req.body.count, 'Count', 1, bulkMaxCodes);
  if (countProblem) return sendError(res, 400, 'VALIDATION_ERROR', countProblem);
  const campaign = await loadOpenCampaign(res, req.body.campaignId);
  if (!campaign) return;
  const problem = rules.validateCodeRules(req.body, campaign);
  if (problem) return sendError(res, 400, 'VALIDATION_ERROR', problem);

  const created = [];
  let attempts = 0;
  while (created.length < req.body.count && attempts < req.body.count * 5) {
    attempts += 1;
    const item = rules.buildCode(rules.generateCode(prefix), req.body, campaign, req.user.username);
    if (await store.createCode(item)) created.push(item);
  }
  await audit('CODES_BULK_CREATED', { campaignId: campaign.campaignId, count: created.length, by: req.user.username });
  res.status(201).json({ campaignId: campaign.campaignId, requested: req.body.count, created: created.length, codes: created });
}

async function listCodes(req, res) {
  const { campaignId, status, q } = req.query;
  if (status && !rules.CODE_STATUSES.includes(status)) {
    return sendError(res, 400, 'VALIDATION_ERROR', `Status must be one of: ${rules.CODE_STATUSES.join(', ')}.`);
  }
  const search = (q || '').trim().toUpperCase();
  const codes = (await store.listCodes())
    .filter((c) => !campaignId || c.campaignId === campaignId)
    .filter((c) => !status || c.status === status)
    .filter((c) => !search || c.code.includes(search))
    .map((c) => ({ ...c, remainingUses: c.maxUses - c.usedCount }))
    .sort(byNewest);
  res.status(200).json(codes);
}

async function getCode(req, res) {
  const code = await store.getCode(rules.normaliseCode(req.params.code));
  if (!code) return sendError(res, 404, 'CODE_NOT_FOUND', 'Promo code not found.');
  res.status(200).json({ ...code, remainingUses: code.maxUses - code.usedCount });
}

async function updateCode(req, res) {
  if (!requireJson(req, res)) return;
  const existing = await store.getCode(rules.normaliseCode(req.params.code));
  if (!existing) return sendError(res, 404, 'CODE_NOT_FOUND', 'Promo code not found.');

  const fields = {};
  const { maxUses, validFrom, validTo } = req.body;
  const status = req.body.status ?? req.query.status;
  if (status !== undefined) {
    if (!rules.CODE_STATUSES.includes(status)) {
      return sendError(res, 400, 'VALIDATION_ERROR', 'Status must be active or disabled.');
    }
    fields.status = status;
  }
  if (maxUses !== undefined) {
    const problem = checkInteger(maxUses, 'Usage limit', 1, 100000);
    if (problem) return sendError(res, 400, 'VALIDATION_ERROR', problem);
    if (maxUses < existing.usedCount) {
      return sendError(res, 409, 'LIMIT_BELOW_USAGE', `The code has already been used ${existing.usedCount} times.`);
    }
    fields.maxUses = maxUses;
  }
  if (validFrom !== undefined || validTo !== undefined) {
    const from = validFrom ?? existing.validFrom;
    const to = validTo ?? existing.validTo;
    const problem = checkDate(from, 'Valid from') || checkDate(to, 'Valid to');
    if (problem) return sendError(res, 400, 'VALIDATION_ERROR', problem);
    if (to < from) return sendError(res, 400, 'VALIDATION_ERROR', 'Valid to must be on or after valid from.');
    fields.validFrom = from;
    fields.validTo = to;
  }
  if (Object.keys(fields).length === 0) {
    return sendError(res, 400, 'VALIDATION_ERROR', 'Send at least one of: status, maxUses, validFrom, validTo.');
  }

  const campaign = await store.getCampaign(existing.campaignId);
  if (fields.status === 'active' && campaign && campaign.status === 'archived') {
    return sendError(res, 409, 'CAMPAIGN_ARCHIVED', 'A code of an archived campaign cannot be enabled.');
  }
  if (fields.validFrom && campaign && (fields.validFrom < campaign.startDate || fields.validTo > campaign.endDate)) {
    return sendError(res, 400, 'VALIDATION_ERROR',
      `Code dates must be inside the campaign dates (${campaign.startDate} to ${campaign.endDate}).`);
  }

  fields.updatedAt = new Date().toISOString();
  const updated = await store.updateCode(existing.code, fields);
  if (!updated) {
    return sendError(res, 409, 'LIMIT_BELOW_USAGE', 'The code was used meanwhile; the new usage limit is too low.');
  }
  await audit('CODE_UPDATED', { code: existing.code, fields: Object.keys(fields), by: req.user.username });
  res.status(200).json({ ...updated, remainingUses: updated.maxUses - updated.usedCount });
}

async function deleteCode(req, res) {
  const code = rules.normaliseCode(req.params.code);
  const existing = await store.getCode(code);
  if (!existing) return sendError(res, 404, 'CODE_NOT_FOUND', 'Promo code not found.');
  const deleted = await store.deleteCode(code);
  if (!deleted) {
    return sendError(res, 409, 'CODE_IN_USE', 'A code that has been used cannot be deleted. Disable it instead.');
  }
  await audit('CODE_DELETED', { code, by: req.user.username });
  res.status(204).end();
}

module.exports = {
  createCampaign, listCampaigns, getCampaign, updateCampaign, changeCampaignStatus,
  createCode, createBulkCodes, listCodes, getCode, updateCode, deleteCode
};
