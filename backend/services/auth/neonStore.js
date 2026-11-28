const { sql, iso } = require('../../shared/neon');

function toUser(row) {
  return row && {
    username: row.username,
    role: row.role,
    passwordHash: row.password_hash,
    passwordSalt: row.password_salt,
    createdAt: iso(row.created_at),
    createdBy: row.created_by
  };
}

async function getUser(username) {
  const rows = await sql`SELECT * FROM users WHERE username = ${username}`;
  return toUser(rows[0]);
}

async function createUser(user) {
  const rows = await sql`
    INSERT INTO users (username, role, password_hash, password_salt, created_at, created_by)
    VALUES (${user.username}, ${user.role}, ${user.passwordHash}, ${user.passwordSalt},
            ${user.createdAt}, ${user.createdBy})
    ON CONFLICT (username) DO NOTHING
    RETURNING username`;
  return rows.length === 1;
}

async function listUsers() {
  const rows = await sql`SELECT * FROM users ORDER BY username`;
  return rows.map(toUser).map(({ username, role, createdAt, createdBy }) => ({ username, role, createdAt, createdBy }));
}

async function createSession(session) {
  await sql`
    INSERT INTO sessions (token, username, role, created_at, expires_at)
    VALUES (${session.token}, ${session.username}, ${session.role}, ${session.createdAt}, ${session.expiresAt})`;
}

async function getSession(token) {
  const rows = await sql`SELECT * FROM sessions WHERE token = ${token}`;
  const row = rows[0];
  return row && {
    token: row.token,
    username: row.username,
    role: row.role,
    createdAt: iso(row.created_at),
    expiresAt: iso(row.expires_at)
  };
}

async function deleteSession(token) {
  await sql`DELETE FROM sessions WHERE token = ${token}`;
}

module.exports = { getUser, createUser, listUsers, createSession, getSession, deleteSession };
