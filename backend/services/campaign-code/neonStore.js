const { sql, iso } = require('../../shared/neon');

function toCampaign(row) {
  return row && {
    campaignId: row.campaign_id,
    name: row.name,
    description: row.description,
    startDate: row.start_date,
    endDate: row.end_date,
    budget: Number(row.budget),
    status: row.status,
    createdBy: row.created_by,
    createdAt: iso(row.created_at),
    updatedAt: iso(row.updated_at)
  };
}

function toCode(row) {
  return row && {
    code: row.code,
    campaignId: row.campaign_id,
    discountType: row.discount_type,
    discountValue: Number(row.discount_value),
    maxDiscount: row.max_discount === null ? null : Number(row.max_discount),
    minOrder: Number(row.min_order),
    maxUses: row.max_uses,
    usedCount: row.used_count,
    validFrom: row.valid_from,
    validTo: row.valid_to,
    status: row.status,
    createdBy: row.created_by,
    createdAt: iso(row.created_at),
    updatedAt: iso(row.updated_at)
  };
}

async function createCampaign(c) {
  const rows = await sql`
    INSERT INTO campaigns (campaign_id, name, description, start_date, end_date, budget, status,
                           created_by, created_at, updated_at)
    VALUES (${c.campaignId}, ${c.name}, ${c.description}, ${c.startDate}, ${c.endDate}, ${c.budget},
            ${c.status}, ${c.createdBy}, ${c.createdAt}, ${c.updatedAt})
    RETURNING *`;
  return toCampaign(rows[0]);
}

async function getCampaign(campaignId) {
  const rows = await sql`SELECT * FROM campaigns WHERE campaign_id = ${campaignId}`;
  return toCampaign(rows[0]);
}

async function listCampaigns() {
  const rows = await sql`SELECT * FROM campaigns`;
  return rows.map(toCampaign);
}

async function updateCampaign(campaignId, f) {
  const rows = await sql`
    UPDATE campaigns SET
      name = COALESCE(${f.name ?? null}, name),
      description = COALESCE(${f.description ?? null}, description),
      start_date = COALESCE(${f.startDate ?? null}, start_date),
      end_date = COALESCE(${f.endDate ?? null}, end_date),
      budget = COALESCE(${f.budget ?? null}, budget),
      status = COALESCE(${f.status ?? null}, status),
      updated_at = ${f.updatedAt}
    WHERE campaign_id = ${campaignId}
    RETURNING *`;
  return toCampaign(rows[0]);
}

async function createCode(c) {
  const rows = await sql`
    INSERT INTO promo_codes (code, campaign_id, discount_type, discount_value, max_discount, min_order,
                             max_uses, used_count, valid_from, valid_to, status, created_by, created_at, updated_at)
    VALUES (${c.code}, ${c.campaignId}, ${c.discountType}, ${c.discountValue}, ${c.maxDiscount}, ${c.minOrder},
            ${c.maxUses}, 0, ${c.validFrom}, ${c.validTo}, ${c.status}, ${c.createdBy}, ${c.createdAt}, ${c.updatedAt})
    ON CONFLICT (code) DO NOTHING
    RETURNING code`;
  return rows.length === 1;
}

async function getCode(code) {
  const rows = await sql`SELECT * FROM promo_codes WHERE code = ${code}`;
  return toCode(rows[0]);
}

async function listCodes() {
  const rows = await sql`SELECT * FROM promo_codes`;
  return rows.map(toCode);
}

async function updateCode(code, f) {
  const rows = await sql`
    UPDATE promo_codes SET
      status = COALESCE(${f.status ?? null}, status),
      max_uses = COALESCE(${f.maxUses ?? null}, max_uses),
      valid_from = COALESCE(${f.validFrom ?? null}, valid_from),
      valid_to = COALESCE(${f.validTo ?? null}, valid_to),
      updated_at = ${f.updatedAt}
    WHERE code = ${code} AND used_count <= COALESCE(${f.maxUses ?? null}, max_uses)
    RETURNING *`;
  return toCode(rows[0]);
}

async function deleteCode(code) {
  const rows = await sql`DELETE FROM promo_codes WHERE code = ${code} AND used_count = 0 RETURNING code`;
  return rows.length === 1;
}

async function disableCampaignCodes(campaignId) {
  const rows = await sql`
    UPDATE promo_codes SET status = 'disabled', updated_at = now()
    WHERE campaign_id = ${campaignId} AND status = 'active'
    RETURNING code`;
  return rows.length;
}

module.exports = {
  createCampaign, getCampaign, listCampaigns, updateCampaign,
  createCode, getCode, listCodes, updateCode, deleteCode, disableCampaignCodes
};
