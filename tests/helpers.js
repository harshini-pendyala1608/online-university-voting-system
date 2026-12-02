const bcrypt = require('bcryptjs');
const request = require('supertest');
const { applySchema } = require('../scripts/setup-db');
const { pool } = require('../src/db');
const { createApp } = require('../src/app');

const DAY = 24 * 60 * 60 * 1000;
const PASSWORD = 'Passw0rd!';
const app = createApp();

/** Fresh schema plus a small, known set of users. Returns their ids. */
async function resetDb() {
  await applySchema();
  const hash = await bcrypt.hash(PASSWORD, 4);
  await pool.query("INSERT INTO departments (id, code, name) VALUES (1, 'CSE', 'Computer Science'), (2, 'ECE', 'Electronics')");
  await pool.query(
    `INSERT INTO users (id, role, student_id, email, full_name, password_hash, department_id, year_of_study, student_group) VALUES
     (1, 'admin',   NULL,      'admin@test.edu', 'Admin One',  ?, NULL, NULL, NULL),
     (2, 'student', 'CSE0001', 'cse1@test.edu',  'Cse One',    ?, 1, 3, 'Hostel'),
     (3, 'student', 'CSE0002', 'cse2@test.edu',  'Cse Two',    ?, 1, 4, 'Day Scholar'),
     (4, 'student', 'ECE0001', 'ece1@test.edu',  'Ece One',    ?, 2, 3, 'Hostel')`,
    [hash, hash, hash, hash]
  );
  return { adminId: 1, cse1: 2, cse2: 3, ece1: 4 };
}

/**
 * Inserts an election directly. `offsetStartDays`/`offsetEndDays` are relative to now,
 * so tests can create open, scheduled and closed elections.
 */
async function makeElection({ title = 'Test Election', status = 'published', startDays = -1, endDays = 1, positions = 2, candidatesPer = 2, rules = [] } = {}) {
  const now = Date.now();
  const [e] = await pool.query(
    'INSERT INTO elections (title, starts_at, ends_at, status, created_by) VALUES (?, ?, ?, ?, 1)',
    [title, new Date(now + startDays * DAY), new Date(now + endDays * DAY), status]
  );
  const result = { id: e.insertId, positions: [] };
  for (let p = 1; p <= positions; p++) {
    const [pos] = await pool.query('INSERT INTO positions (election_id, title, display_order) VALUES (?, ?, ?)', [e.insertId, `Position ${p}`, p]);
    const cands = [];
    for (let c = 1; c <= candidatesPer; c++) {
      const [cand] = await pool.query('INSERT INTO candidates (position_id, full_name) VALUES (?, ?)', [pos.insertId, `Candidate ${p}-${c}`]);
      cands.push(cand.insertId);
    }
    result.positions.push({ id: pos.insertId, candidates: cands });
  }
  for (const r of rules) {
    await pool.query('INSERT INTO election_eligibility (election_id, department_id, year_of_study, student_group) VALUES (?, ?, ?, ?)', [
      e.insertId, r.departmentId ?? null, r.year ?? null, r.group ?? null,
    ]);
  }
  return result;
}

async function loginAs(identifier, password = PASSWORD) {
  const agent = request.agent(app);
  const res = await agent.post('/api/auth/login').send({ identifier, password });
  if (res.status !== 200) throw new Error(`Login failed for ${identifier}: ${res.status} ${JSON.stringify(res.body)}`);
  return agent;
}

/** Picks the first candidate (or the given index) for every position. */
function fullBallot(election, index = 0) {
  return Object.fromEntries(election.positions.map((p) => [p.id, p.candidates[index]]));
}

module.exports = { app, pool, resetDb, makeElection, loginAs, fullBallot, PASSWORD, DAY };
