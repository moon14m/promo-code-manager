const { table } = require('../../shared/db');
const { scanAll, getItem, putNew, putItem, deleteItem } = require('../../shared/dynamo');

const USERS = table('Users');
const SESSIONS = table('Sessions');

async function getUser(username) {
  return getItem(USERS, { username });
}

async function createUser(user) {
  return putNew(USERS, user, 'username');
}

async function listUsers() {
  const users = await scanAll(USERS);
  return users.map(({ username, role, createdAt, createdBy }) => ({ username, role, createdAt, createdBy }));
}

async function createSession(session) {
  await putItem(SESSIONS, session);
}

async function getSession(token) {
  return getItem(SESSIONS, { token });
}

async function deleteSession(token) {
  await deleteItem(SESSIONS, { token });
}

module.exports = { getUser, createUser, listUsers, createSession, getSession, deleteSession };
