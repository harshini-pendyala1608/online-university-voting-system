#!/usr/bin/env node
/**
 * Creates the database (if needed), applies db/schema.sql and loads demo data.
 *   npm run db:setup            -> schema + demo seed
 *   npm run db:setup -- --empty -> schema only
 * WARNING: re-applying the schema drops all existing tables.
 */
const fs = require('fs');
const path = require('path');
const mysql = require('mysql2/promise');
const config = require('../src/config');

async function applySchema({ database = config.db.database } = {}) {
  const conn = await mysql.createConnection({
    host: config.db.host,
    port: config.db.port,
    user: config.db.user,
    password: config.db.password,
    multipleStatements: true,
  });
  try {
    await conn.query("SET time_zone = '+00:00'");
    if (!/^[A-Za-z0-9_]+$/.test(database)) throw new Error('DB_NAME may only contain letters, digits and underscores.');
    await conn.query(`CREATE DATABASE IF NOT EXISTS \`${database}\` CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci`);
    await conn.query(`USE \`${database}\``);
    const schema = fs.readFileSync(path.join(__dirname, '..', 'db', 'schema.sql'), 'utf8');
    await conn.query(schema);
  } finally {
    await conn.end();
  }
}

module.exports = { applySchema };

if (require.main === module) {
  (async () => {
    const empty = process.argv.includes('--empty');
    console.log(`Applying schema to database "${config.db.database}" on ${config.db.host}:${config.db.port} ...`);
    await applySchema();
    if (!empty) {
      const { seed } = require('../db/seed');
      const summary = await seed();
      console.log('Demo data loaded:', summary);
    }
    const { pool } = require('../src/db');
    await pool.end();
    console.log('Done.');
  })().catch((err) => {
    console.error('Database setup failed:', err.message);
    if (err.errno === 1419) {
      console.error('Hint: your MySQL server needs log_bin_trust_function_creators=1 (or run setup as a user with SUPER) to create triggers.');
    }
    process.exit(1);
  });
}
