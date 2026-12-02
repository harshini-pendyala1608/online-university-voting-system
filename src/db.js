const mysql = require('mysql2/promise');
const config = require('./config');

const pool = mysql.createPool({
  ...config.db,
  waitForConnections: true,
  connectionLimit: 20,
  timezone: 'Z', // store and read all DATETIME values as UTC
  dateStrings: false,
});

// Make the session time zone UTC too, so CURRENT_TIMESTAMP defaults match application-written UTC values.
pool.pool.on('connection', (conn) => conn.query("SET time_zone = '+00:00'"));

/**
 * Runs `work` inside a single database transaction.
 * Commits if it resolves, rolls back if it throws, always releases the connection.
 */
async function withTransaction(work) {
  const conn = await pool.getConnection();
  try {
    await conn.beginTransaction();
    const result = await work(conn);
    await conn.commit();
    return result;
  } catch (err) {
    await conn.rollback();
    throw err;
  } finally {
    conn.release();
  }
}

async function audit(executor, { actorId = null, action, entity = null, entityId = null, details = null }) {
  await executor.query(
    'INSERT INTO audit_log (actor_id, action, entity, entity_id, details) VALUES (?, ?, ?, ?, ?)',
    [actorId, action, entity, entityId, details ? String(details).slice(0, 500) : null]
  );
}

module.exports = { pool, withTransaction, audit };
