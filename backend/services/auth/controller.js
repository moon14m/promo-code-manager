const crypto = require('crypto');
const authStore = require('./store');
const { ROLES, hashPassword, verifyPassword } = require('../../shared/auth');
const { sendError, requireJson } = require('../../shared/http');
const { loadConfig, audit } = require('../../shared/aws');

const USERNAME_PATTERN = /^[a-zA-Z0-9_]{3,30}$/;
const MIN_PASSWORD = 8;
const MAX_PASSWORD = 72;

function validateCredentials(username, password) {
  if (typeof username !== 'string' || !USERNAME_PATTERN.test(username)) {
    return 'Username must be 3-30 characters: letters, numbers or underscore.';
  }
  if (typeof password !== 'string' || password.length < MIN_PASSWORD || password.length > MAX_PASSWORD) {
    return `Password must be ${MIN_PASSWORD}-${MAX_PASSWORD} characters.`;
  }
  return null;
}

async function login(req, res) {
  if (!requireJson(req, res)) return;
  const { username, password } = req.body;
  if (typeof username !== 'string' || typeof password !== 'string' || !username || !password) {
    return sendError(res, 400, 'VALIDATION_ERROR', 'Username and password are required.');
  }

  const user = await authStore.getUser(username);
  const ok = user && await verifyPassword(password, user.passwordSalt, user.passwordHash);
  if (!ok) {
    await audit('LOGIN_FAILED', { username });
    return sendError(res, 401, 'INVALID_CREDENTIALS', 'Invalid username or password.');
  }

  const { sessionTtlHours } = await loadConfig();
  const now = new Date();
  const session = {
    token: crypto.randomBytes(32).toString('hex'),
    username: user.username,
    role: user.role,
    createdAt: now.toISOString(),
    expiresAt: new Date(now.getTime() + sessionTtlHours * 3600 * 1000).toISOString()
  };
  await authStore.createSession(session);
  await audit('LOGIN', { username: user.username, role: user.role });

  res.status(200).json({
    token: session.token, username: user.username, role: user.role, expiresAt: session.expiresAt
  });
}

async function logout(req, res) {
  await authStore.deleteSession(req.user.token);
  res.status(204).end();
}

async function me(req, res) {
  res.status(200).json({ username: req.user.username, role: req.user.role });
}

async function createUser(req, res) {
  if (!requireJson(req, res)) return;
  const { username, password, role } = req.body;
  const problem = validateCredentials(username, password);
  if (problem) return sendError(res, 400, 'VALIDATION_ERROR', problem);
  if (!ROLES.includes(role)) {
    return sendError(res, 400, 'VALIDATION_ERROR', `Role must be one of: ${ROLES.join(', ')}.`);
  }

  const { salt, hash } = await hashPassword(password);
  const user = {
    username, role, passwordHash: hash, passwordSalt: salt,
    createdAt: new Date().toISOString(), createdBy: req.user.username
  };
  const created = await authStore.createUser(user);
  if (!created) return sendError(res, 409, 'USERNAME_TAKEN', 'That username is already taken.');

  await audit('USER_CREATED', { username, role, by: req.user.username });
  res.status(201).json({ username, role, createdAt: user.createdAt, createdBy: user.createdBy });
}

async function listUsers(req, res) {
  res.status(200).json(await authStore.listUsers());
}

module.exports = { validateCredentials, login, logout, me, createUser, listUsers };
