const { pool, withTransaction, audit } = require('../db');
const v = require('../utils/validate');
const { badRequest, conflict, notFound } = require('../utils/errors');
const { getElection, getPhase, serializeElection, countEligible } = require('./election.service');

/** Structure (positions, candidates, eligibility, dates) can only change while the election is a draft. */
function assertEditable(election) {
  if (election.status !== 'draft') {
    throw conflict('Published elections are locked. Only drafts can be edited.', 'ELECTION_LOCKED');
  }
}

function readElectionFields(body) {
  const title = v.text(body.title, 'Title', { min: 3, max: 150 });
  const description = v.text(body.description, 'Description', { required: false, max: 2000 });
  const startsAt = v.date(body.startsAt, 'Start time');
  const endsAt = v.date(body.endsAt, 'End time');
  if (endsAt <= startsAt) throw badRequest('End time must be after the start time.');
  return { title, description, startsAt, endsAt };
}

async function listElections() {
  const [rows] = await pool.query(
    `SELECT e.*,
            (SELECT COUNT(*) FROM ballots b WHERE b.election_id = e.id) AS ballots,
            (SELECT COUNT(*) FROM positions p WHERE p.election_id = e.id) AS positions
       FROM elections e ORDER BY e.starts_at DESC`
  );
  return Promise.all(
    rows.map(async (e) => ({
      ...serializeElection(e),
      ballots: Number(e.ballots),
      positions: Number(e.positions),
      eligibleVoters: await countEligible(pool, e.id),
    }))
  );
}

async function overview() {
  const [[students]] = await pool.query("SELECT COUNT(*) AS n FROM users WHERE role = 'student' AND is_active = TRUE");
  const [[ballots]] = await pool.query('SELECT COUNT(*) AS n FROM ballots');
  const elections = await listElections();
  const count = (phase) => elections.filter((e) => e.phase === phase).length;
  return {
    students: Number(students.n),
    ballotsCast: Number(ballots.n),
    elections: { total: elections.length, open: count('open'), scheduled: count('scheduled'), draft: count('draft'), closed: count('closed') },
  };
}

async function createElection(actor, body) {
  const f = readElectionFields(body);
  const [res] = await pool.query(
    'INSERT INTO elections (title, description, starts_at, ends_at, created_by) VALUES (?, ?, ?, ?, ?)',
    [f.title, f.description, f.startsAt, f.endsAt, actor.id]
  );
  await audit(pool, { actorId: actor.id, action: 'election.create', entity: 'election', entityId: res.insertId, details: f.title });
  return res.insertId;
}

async function updateElection(actor, electionId, body) {
  const election = await getElection(pool, electionId);
  assertEditable(election);
  const f = readElectionFields(body);
  await pool.query('UPDATE elections SET title = ?, description = ?, starts_at = ?, ends_at = ? WHERE id = ?', [
    f.title, f.description, f.startsAt, f.endsAt, electionId,
  ]);
  await audit(pool, { actorId: actor.id, action: 'election.update', entity: 'election', entityId: electionId });
}

async function deleteElection(actor, electionId) {
  const election = await getElection(pool, electionId);
  assertEditable(election);
  await pool.query('DELETE FROM elections WHERE id = ?', [electionId]);
  await audit(pool, { actorId: actor.id, action: 'election.delete', entity: 'election', entityId: electionId, details: election.title });
}

async function publishElection(actor, electionId, now = new Date()) {
  return withTransaction(async (conn) => {
    const [rows] = await conn.query('SELECT * FROM elections WHERE id = ? FOR UPDATE', [electionId]);
    if (!rows.length) throw notFound('Election not found.');
    const election = rows[0];
    assertEditable(election);
    if (new Date(election.ends_at) <= now) throw badRequest('The voting window has already ended. Update the dates before publishing.');

    const [positions] = await conn.query(
      `SELECT p.title, COUNT(c.id) AS candidates FROM positions p
         LEFT JOIN candidates c ON c.position_id = p.id
        WHERE p.election_id = ? GROUP BY p.id, p.title`,
      [electionId]
    );
    if (!positions.length) throw badRequest('Add at least one position before publishing.');
    const empty = positions.filter((p) => Number(p.candidates) < 1).map((p) => p.title);
    if (empty.length) throw badRequest(`Every position needs at least one candidate. Missing: ${empty.join(', ')}.`);

    const eligible = await countEligible(conn, electionId);
    if (eligible === 0) throw badRequest('No active students match the eligibility rules.');

    await conn.query("UPDATE elections SET status = 'published', published_at = ? WHERE id = ?", [now, electionId]);
    await audit(conn, { actorId: actor.id, action: 'election.publish', entity: 'election', entityId: electionId });
  });
}

async function cancelElection(actor, electionId) {
  const election = await getElection(pool, electionId);
  const phase = getPhase(election);
  if (phase === 'closed') throw conflict('A closed election cannot be cancelled.', 'ELECTION_CLOSED');
  if (phase === 'cancelled') throw conflict('This election is already cancelled.', 'ALREADY_CANCELLED');
  await pool.query("UPDATE elections SET status = 'cancelled' WHERE id = ?", [electionId]);
  await audit(pool, { actorId: actor.id, action: 'election.cancel', entity: 'election', entityId: electionId });
}

async function addPosition(actor, electionId, body) {
  const election = await getElection(pool, electionId);
  assertEditable(election);
  const title = v.text(body.title, 'Position title', { min: 2, max: 100 });
  const description = v.text(body.description, 'Position description', { required: false, max: 255 });
  const [[{ next }]] = await pool.query('SELECT COALESCE(MAX(display_order), 0) + 1 AS next FROM positions WHERE election_id = ?', [electionId]);
  try {
    const [res] = await pool.query('INSERT INTO positions (election_id, title, description, display_order) VALUES (?, ?, ?, ?)', [
      electionId, title, description, next,
    ]);
    await audit(pool, { actorId: actor.id, action: 'position.create', entity: 'position', entityId: res.insertId, details: title });
    return res.insertId;
  } catch (err) {
    if (err.code === 'ER_DUP_ENTRY') throw conflict(`A position called "${title}" already exists in this election.`);
    throw err;
  }
}

async function electionForPosition(positionId) {
  const [rows] = await pool.query('SELECT e.* FROM elections e JOIN positions p ON p.election_id = e.id WHERE p.id = ?', [positionId]);
  if (!rows.length) throw notFound('Position not found.');
  return rows[0];
}

async function deletePosition(actor, positionId) {
  assertEditable(await electionForPosition(positionId));
  await pool.query('DELETE FROM positions WHERE id = ?', [positionId]);
  await audit(pool, { actorId: actor.id, action: 'position.delete', entity: 'position', entityId: positionId });
}

async function addCandidate(actor, positionId, body) {
  assertEditable(await electionForPosition(positionId));
  const fullName = v.text(body.fullName, 'Candidate name', { min: 2, max: 100 });
  const department = v.text(body.department, 'Department', { required: false, max: 100 });
  const year = v.int(body.yearOfStudy, 'Year of study', { min: 1, max: 5, required: false });
  const manifesto = v.text(body.manifesto, 'Manifesto', { required: false, max: 2000 });
  const [res] = await pool.query(
    'INSERT INTO candidates (position_id, full_name, department, year_of_study, manifesto) VALUES (?, ?, ?, ?, ?)',
    [positionId, fullName, department, year, manifesto]
  );
  await audit(pool, { actorId: actor.id, action: 'candidate.create', entity: 'candidate', entityId: res.insertId, details: fullName });
  return res.insertId;
}

async function deleteCandidate(actor, candidateId) {
  const [rows] = await pool.query(
    'SELECT e.* FROM elections e JOIN positions p ON p.election_id = e.id JOIN candidates c ON c.position_id = p.id WHERE c.id = ?',
    [candidateId]
  );
  if (!rows.length) throw notFound('Candidate not found.');
  assertEditable(rows[0]);
  await pool.query('DELETE FROM candidates WHERE id = ?', [candidateId]);
  await audit(pool, { actorId: actor.id, action: 'candidate.delete', entity: 'candidate', entityId: candidateId });
}

async function addEligibilityRule(actor, electionId, body) {
  assertEditable(await getElection(pool, electionId));
  const departmentId = v.int(body.departmentId, 'Department', { min: 1, required: false });
  const year = v.int(body.yearOfStudy, 'Year of study', { min: 1, max: 5, required: false });
  const group = v.text(body.studentGroup, 'Student group', { required: false, max: 40 });
  if (departmentId === null && year === null && group === null) {
    throw badRequest('A rule needs at least one condition. Leave the election without rules to open it to all students.');
  }
  if (departmentId !== null) {
    const [d] = await pool.query('SELECT id FROM departments WHERE id = ?', [departmentId]);
    if (!d.length) throw badRequest('Unknown department.');
  }
  const [res] = await pool.query(
    'INSERT INTO election_eligibility (election_id, department_id, year_of_study, student_group) VALUES (?, ?, ?, ?)',
    [electionId, departmentId, year, group]
  );
  await audit(pool, { actorId: actor.id, action: 'eligibility.create', entity: 'election', entityId: electionId });
  return res.insertId;
}

async function deleteEligibilityRule(actor, ruleId) {
  const [rows] = await pool.query(
    'SELECT e.* FROM elections e JOIN election_eligibility r ON r.election_id = e.id WHERE r.id = ?',
    [ruleId]
  );
  if (!rows.length) throw notFound('Rule not found.');
  assertEditable(rows[0]);
  await pool.query('DELETE FROM election_eligibility WHERE id = ?', [ruleId]);
  await audit(pool, { actorId: actor.id, action: 'eligibility.delete', entity: 'election', entityId: rows[0].id });
}

async function recentAudit(limit = 50) {
  const [rows] = await pool.query(
    `SELECT a.id, a.action, a.entity, a.entity_id, a.details, a.created_at, u.full_name AS actor
       FROM audit_log a LEFT JOIN users u ON u.id = a.actor_id
      WHERE a.action <> 'vote.cast'
      ORDER BY a.id DESC LIMIT ?`,
    [limit]
  );
  return rows;
}

module.exports = {
  listElections,
  overview,
  createElection,
  updateElection,
  deleteElection,
  publishElection,
  cancelElection,
  addPosition,
  deletePosition,
  addCandidate,
  deleteCandidate,
  addEligibilityRule,
  deleteEligibilityRule,
  recentAudit,
  assertEditable,
};
