const { neon } = require('@neondatabase/serverless');

const sql = neon(process.env.DATABASE_URL);

function iso(value) {
  return value instanceof Date ? value.toISOString() : value;
}

module.exports = { sql, iso };
