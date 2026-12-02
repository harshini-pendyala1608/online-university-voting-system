#!/usr/bin/env node
/**
 * Measures how the voting engine behaves with many voters.
 * Uses a SEPARATE database (<DB_NAME>_loadtest) so your dev data is untouched.
 *
 *   npm run loadtest                 -> 5,000 voters, 50 concurrent
 *   npm run loadtest -- 10000 100    -> 10,000 voters, 100 concurrent
 *
 * It calls the same castVote() transaction the API uses (no HTTP overhead),
 * then times the results tally. Numbers depend on your machine and MySQL setup.
 */
const voters = Number(process.argv[2]) || 5000;
const concurrency = Number(process.argv[3]) || 50;
process.env.DB_NAME = `${process.env.DB_NAME || require('dotenv').config({ quiet: true }).parsed.DB_NAME}_loadtest`;

const { applySchema } = require('./setup-db');

(async () => {
  await applySchema();
  const { pool } = require('../src/db');
  const { castVote } = require('../src/services/vote.service');
  const { getResults } = require('../src/services/results.service');

  await pool.query("INSERT INTO departments (id, code, name) VALUES (1, 'GEN', 'General')");
  await pool.query("INSERT INTO users (id, role, email, full_name, password_hash) VALUES (1, 'admin', 'a@load.test', 'Admin', 'x')");
  const rows = Array.from({ length: voters }, (_, i) => ['student', `LT${String(i).padStart(7, '0')}`, `lt${i}@load.test`, `Voter ${i}`, 'x', 1, 1 + (i % 4), 'Hostel']);
  for (let i = 0; i < rows.length; i += 2000) {
    await pool.query('INSERT INTO users (role, student_id, email, full_name, password_hash, department_id, year_of_study, student_group) VALUES ?', [rows.slice(i, i + 2000)]);
  }
  const now = Date.now();
  const [e] = await pool.query("INSERT INTO elections (title, starts_at, ends_at, status, created_by) VALUES ('Load test', ?, ?, 'published', 1)", [new Date(now - 3600000), new Date(now + 3600000)]);
  const positions = [];
  for (let p = 1; p <= 4; p++) {
    const [pos] = await pool.query('INSERT INTO positions (election_id, title, display_order) VALUES (?, ?, ?)', [e.insertId, `Position ${p}`, p]);
    const cands = [];
    for (let c = 1; c <= 3; c++) {
      const [cand] = await pool.query('INSERT INTO candidates (position_id, full_name) VALUES (?, ?)', [pos.insertId, `Candidate ${p}.${c}`]);
      cands.push(cand.insertId);
    }
    positions.push({ id: pos.insertId, cands });
  }
  const [students] = await pool.query("SELECT id FROM users WHERE role = 'student'");

  console.log(`Casting ${voters} ballots (4 positions each) with ${concurrency} concurrent voters...`);
  const latencies = [];
  let next = 0, failures = 0;
  const t0 = process.hrtime.bigint();
  async function worker() {
    while (next < students.length) {
      const s = students[next++];
      const selections = Object.fromEntries(positions.map((p) => [p.id, p.cands[Math.floor(Math.random() * p.cands.length)]]));
      const start = process.hrtime.bigint();
      try { await castVote({ id: s.id, role: 'student' }, e.insertId, selections); } catch { failures++; }
      latencies.push(Number(process.hrtime.bigint() - start) / 1e6);
    }
  }
  await Promise.all(Array.from({ length: concurrency }, worker));
  const totalMs = Number(process.hrtime.bigint() - t0) / 1e6;

  await pool.query('UPDATE elections SET ends_at = ? WHERE id = ?', [new Date(Date.now() - 1000), e.insertId]);
  const t1 = process.hrtime.bigint();
  const results = await getResults(e.insertId);
  const tallyMs = Number(process.hrtime.bigint() - t1) / 1e6;

  latencies.sort((a, b) => a - b);
  const pct = (q) => latencies[Math.min(latencies.length - 1, Math.floor(q * latencies.length))].toFixed(1);
  console.log('\nResults');
  console.log(`  Ballots recorded:      ${results.votesCast} of ${voters} (failures: ${failures})`);
  console.log(`  Total time:            ${(totalMs / 1000).toFixed(2)} s`);
  console.log(`  Throughput:            ${Math.round(voters / (totalMs / 1000))} ballots/second`);
  console.log(`  Latency per ballot:    median ${pct(0.5)} ms, p95 ${pct(0.95)} ms, max ${latencies[latencies.length - 1].toFixed(1)} ms`);
  console.log(`  Results tally time:    ${tallyMs.toFixed(0)} ms`);
  await pool.end();
})().catch((err) => { console.error(err); process.exit(1); });
