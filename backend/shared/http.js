
function sendError(res, status, code, message) {
  return res.status(status).json({ error: { code, message } });
}

function requireJson(req, res) {
  if (!req.is('application/json')) {
    sendError(res, 415, 'UNSUPPORTED_MEDIA_TYPE', 'Content-Type must be application/json.');
    return false;
  }
  return true;
}

function checkText(value, label, min, max) {
  if (typeof value !== 'string') return `${label} is required.`;
  const length = value.trim().length;
  if (length < min || length > max) {
    return `${label} must contain between ${min} and ${max} characters.`;
  }
  return null;
}

function checkNumber(value, label, min, max) {
  if (typeof value !== 'number' || !Number.isFinite(value)) return `${label} must be a number.`;
  if (value < min || value > max) return `${label} must be between ${min} and ${max}.`;
  return null;
}

function checkInteger(value, label, min, max) {
  if (!Number.isInteger(value)) return `${label} must be a whole number.`;
  return checkNumber(value, label, min, max);
}

const DATE_PATTERN = /^\d{4}-\d{2}-\d{2}$/;

function checkDate(value, label) {
  if (typeof value !== 'string' || !DATE_PATTERN.test(value)) {
    return `${label} must be a date in the format YYYY-MM-DD.`;
  }
  const parsed = new Date(`${value}T00:00:00Z`);
  if (Number.isNaN(parsed.getTime()) || parsed.toISOString().slice(0, 10) !== value) {
    return `${label} is not a real calendar date.`;
  }
  return null;
}

function today() {
  return new Date().toISOString().slice(0, 10);
}

function addDays(date, days) {
  const d = new Date(`${date}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}

function readDateRange(query) {
  const to = query.to || today();
  const from = query.from || addDays(to, -29);
  const problem = checkDate(from, 'from') || checkDate(to, 'to');
  if (problem) return { error: problem };
  if (from > to) return { error: 'from must be on or before to.' };
  return { from, to };
}

function toCents(amount) {
  return Math.round(amount * 100);
}

function fromCents(cents) {
  return cents / 100;
}

module.exports = {
  sendError, requireJson, checkText, checkNumber, checkInteger, checkDate,
  today, addDays, readDateRange, toCents, fromCents
};
