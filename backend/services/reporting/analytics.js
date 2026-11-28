// Reporting calculations (pure functions, checked by scripts/selfcheck.js):
//  - budget usage, burn rate and forecast per campaign (drives the 80% / 100% alerts)
//  - rejection analysis per code and suspicious-activity flags
//  - CSV building
const { toCents, fromCents } = require('../../shared/http');

const ALERT_THRESHOLDS = [80, 100];
const DAY_MS = 24 * 3600 * 1000;

// Suspicious-activity rules: [minimum events, time window]
const GUESSING = { min: 5, windowMinutes: 10 };          // one user trying unknown codes
const REPEATED_REJECTIONS = { min: 5, windowMinutes: 60 }; // one code refused again and again
const EXPIRED_REUSE = { min: 3 };                          // an expired code still going round

function daysBetween(fromDate, toDate) {
  return Math.round((new Date(`${toDate}T00:00:00Z`) - new Date(`${fromDate}T00:00:00Z`)) / DAY_MS);
}

function crossedThresholds(usedPercent) {
  return ALERT_THRESHOLDS.filter((t) => usedPercent >= t);
}

// One row per campaign: spend so far against the budget, daily burn rate and the day the
// budget will run out at that rate (null when it will not run out before the campaign ends).
function summariseBudget(campaign, redemptions, day) {
  const own = redemptions.filter((r) => r.campaignId === campaign.campaignId && r.status === 'redeemed');
  const spentCents = own.reduce((sum, r) => sum + toCents(r.discountAmount), 0);
  const revenueCents = own.reduce((sum, r) => sum + toCents(r.finalTotal), 0);
  const budgetCents = toCents(campaign.budget);
  const usedPercent = budgetCents > 0 ? Math.round((spentCents / budgetCents) * 1000) / 10 : 0;

  const lastDay = day < campaign.endDate ? day : campaign.endDate;
  const daysRunning = Math.max(1, daysBetween(campaign.startDate, lastDay) + 1);
  const dailyBurnCents = day < campaign.startDate ? 0 : Math.round(spentCents / daysRunning);

  let projectedExhaustionDate = null;
  const remainingCents = Math.max(0, budgetCents - spentCents);
  if (remainingCents === 0 && spentCents > 0) {
    projectedExhaustionDate = day;
  } else if (dailyBurnCents > 0 && day <= campaign.endDate) {
    const date = new Date(`${day}T00:00:00Z`);
    date.setUTCDate(date.getUTCDate() + Math.ceil(remainingCents / dailyBurnCents));
    const projected = date.toISOString().slice(0, 10);
    projectedExhaustionDate = projected <= campaign.endDate ? projected : null;
  }

  return {
    campaignId: campaign.campaignId,
    name: campaign.name,
    status: campaign.status,
    startDate: campaign.startDate,
    endDate: campaign.endDate,
    budget: fromCents(budgetCents),
    spent: fromCents(spentCents),
    remaining: fromCents(remainingCents),
    usedPercent,
    redemptions: own.length,
    revenueAfterDiscount: fromCents(revenueCents),
    dailyBurn: fromCents(dailyBurnCents),
    projectedExhaustionDate,
    thresholdsCrossed: crossedThresholds(usedPercent)
  };
}

// Largest number of events that fall inside any window of "windowMinutes" (times are ISO text)
function busiestWindow(times, windowMinutes) {
  const sorted = times.map((t) => new Date(t).getTime()).sort((a, b) => a - b);
  const windowMs = windowMinutes * 60 * 1000;
  let best = { count: 0, firstAt: null, lastAt: null };
  let start = 0;
  for (let end = 0; end < sorted.length; end += 1) {
    while (sorted[end] - sorted[start] > windowMs) start += 1;
    const count = end - start + 1;
    if (count > best.count) {
      best = { count, firstAt: new Date(sorted[start]).toISOString(), lastAt: new Date(sorted[end]).toISOString() };
    }
  }
  return best;
}

function groupBy(items, keyOf) {
  const groups = new Map();
  for (const item of items) {
    const key = keyOf(item);
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key).push(item);
  }
  return groups;
}

function detectSuspicious(attempts) {
  const rejected = attempts.filter((a) => a.result === 'rejected');
  const flags = [];

  const guesses = rejected.filter((a) => a.reason === 'CODE_NOT_FOUND');
  for (const [username, list] of groupBy(guesses, (a) => a.username)) {
    const w = busiestWindow(list.map((a) => a.at), GUESSING.windowMinutes);
    if (w.count >= GUESSING.min) {
      flags.push({
        type: 'CODE_GUESSING', subject: username, count: w.count, firstAt: w.firstAt, lastAt: w.lastAt,
        message: `${username} tried ${w.count} codes that do not exist within ${GUESSING.windowMinutes} minutes.`
      });
    }
  }

  const known = rejected.filter((a) => a.reason !== 'CODE_NOT_FOUND' && a.reason !== 'DUPLICATE_ORDER');
  for (const [code, list] of groupBy(known, (a) => a.code)) {
    const w = busiestWindow(list.map((a) => a.at), REPEATED_REJECTIONS.windowMinutes);
    if (w.count >= REPEATED_REJECTIONS.min) {
      flags.push({
        type: 'REPEATED_REJECTIONS', subject: code, count: w.count, firstAt: w.firstAt, lastAt: w.lastAt,
        message: `${code} was refused ${w.count} times within ${REPEATED_REJECTIONS.windowMinutes} minutes.`
      });
    }
    const expired = list.filter((a) => a.reason === 'EXPIRED');
    if (expired.length >= EXPIRED_REUSE.min) {
      const times = expired.map((a) => a.at).sort();
      flags.push({
        type: 'EXPIRED_CODE_REUSE', subject: code, count: expired.length,
        firstAt: times[0], lastAt: times[times.length - 1],
        message: `${code} is expired but was presented ${expired.length} times: it may be shared online.`
      });
    }
  }
  return flags.sort((a, b) => b.count - a.count);
}

function rate(part, whole) {
  return whole === 0 ? 0 : Math.round((part / whole) * 1000) / 10;
}

// Rejection analysis for the attempts made between "from" and "to" (inclusive days)
function analyseRejections(attempts, from, to) {
  const inRange = attempts.filter((a) => a.at.slice(0, 10) >= from && a.at.slice(0, 10) <= to);
  const rejected = inRange.filter((a) => a.result === 'rejected');

  const byReason = {};
  for (const a of rejected) byReason[a.reason] = (byReason[a.reason] || 0) + 1;

  const byCode = [...groupBy(inRange, (a) => a.code)].map(([code, list]) => {
    const refused = list.filter((a) => a.result === 'rejected');
    const reasons = {};
    for (const a of refused) reasons[a.reason] = (reasons[a.reason] || 0) + 1;
    const top = Object.entries(reasons).sort((x, y) => y[1] - x[1])[0];
    return {
      code,
      campaignId: list.find((a) => a.campaignId)?.campaignId || null,
      attempts: list.length,
      rejected: refused.length,
      rejectionRate: rate(refused.length, list.length),
      topReason: top ? top[0] : null,
      reasons
    };
  }).sort((a, b) => b.rejected - a.rejected || b.attempts - a.attempts);

  return {
    from,
    to,
    totalAttempts: inRange.length,
    rejected: rejected.length,
    rejectionRate: rate(rejected.length, inRange.length),
    byReason,
    byCode,
    flags: detectSuspicious(inRange)
  };
}

// RFC 4180 CSV. Cells starting with = + - @ get a leading ' so spreadsheet apps
// do not run them as formulas (CSV injection).
function csvCell(value) {
  let text = value === null || value === undefined ? '' : String(value);
  if (/^[=+\-@]/.test(text)) text = `'${text}`;
  return /[",\r\n]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text;
}

function toCsv(headers, rows) {
  const lines = [headers.map(csvCell).join(',')];
  for (const row of rows) lines.push(headers.map((h) => csvCell(row[h])).join(','));
  return `${lines.join('\r\n')}\r\n`;
}

module.exports = {
  ALERT_THRESHOLDS, crossedThresholds, summariseBudget, busiestWindow,
  detectSuspicious, analyseRejections, toCsv
};
