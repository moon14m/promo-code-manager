const { table } = require('../../shared/db');
const { scanAll, getItem, putNew, updateFields, deleteItem } = require('../../shared/dynamo');

const CAMPAIGNS = table('Campaigns');
const CODES = table('Codes');

async function createCampaign(campaign) {
  await putNew(CAMPAIGNS, campaign, 'campaignId');
  return campaign;
}

async function getCampaign(campaignId) {
  return getItem(CAMPAIGNS, { campaignId });
}

async function listCampaigns() {
  return scanAll(CAMPAIGNS);
}

async function updateCampaign(campaignId, fields) {
  return updateFields(CAMPAIGNS, { campaignId }, fields);
}

async function createCode(code) {
  return putNew(CODES, code, 'code');
}

async function getCode(code) {
  return getItem(CODES, { code });
}

async function listCodes() {
  return scanAll(CODES);
}

async function updateCode(code, fields) {
  if (fields.maxUses === undefined) return updateFields(CODES, { code }, fields);
  return updateFields(CODES, { code }, fields, {
    condition: 'usedCount <= :newMax', values: { ':newMax': fields.maxUses }
  });
}

async function deleteCode(code) {
  return deleteItem(CODES, { code }, 'usedCount = :zero', { ':zero': 0 });
}

async function disableCampaignCodes(campaignId) {
  const codes = (await scanAll(CODES)).filter((c) => c.campaignId === campaignId && c.status === 'active');
  const now = new Date().toISOString();
  for (const c of codes) await updateFields(CODES, { code: c.code }, { status: 'disabled', updatedAt: now });
  return codes.length;
}

module.exports = {
  createCampaign, getCampaign, listCampaigns, updateCampaign,
  createCode, getCode, listCodes, updateCode, deleteCode, disableCampaignCodes
};
