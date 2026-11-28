const crypto = require('crypto');
const authStore = require('../services/auth/store');
const { sendError } = require('./http');

const SCRYPT_KEYLEN = 64;
const ROLES = ['admin', 'cashier', 'analyst'];

function hashPassword(password) {
  return new Promise((resolve, reject) => {
    const salt = crypto.randomBytes(16).toString('hex');
    crypto.scrypt(password, salt, SCRYPT_KEYLEN, (err, derivedKey) => {
      if (err) return reject(err);
      resolve({ salt, hash: derivedKey.toString('hex') });
    });
  });
}

function verifyPassword(password, salt, expectedHashHex) {
  return new Promise((resolve, reject) => {
    crypto.scrypt(password, salt, SCRYPT_KEYLEN, (err, derivedKey) => {
      if (err) return reject(err);
      const expected = Buffer.from(expectedHashHex, 'hex');
      if (expected.length !== derivedKey.length) return resolve(false);
      resolve(crypto.timingSafeEqual(derivedKey, expected));
    });
  });
}

function readToken(req) {
  const header = req.headers.authorization || '';
  return header.startsWith('Bearer ') ? header.slice(7).trim() : null;
}

function requireRole(...allowed) {
  return async (req, res, next) => {
    const token = readToken(req);
    if (!token) return sendError(res, 401, 'UNAUTHORIZED', 'Sign in first.');

    const session = await authStore.getSession(token);
    if (!session || session.expiresAt <= new Date().toISOString()) {
      return sendError(res, 401, 'SESSION_EXPIRED', 'Your session has expired. Sign in again.');
    }
    if (!allowed.includes(session.role)) {
      return sendError(res, 403, 'FORBIDDEN', `This action needs one of these roles: ${allowed.join(', ')}.`);
    }
    req.user = { username: session.username, role: session.role, token };
    next();
  };
}

module.exports = { ROLES, hashPassword, verifyPassword, readToken, requireRole };
