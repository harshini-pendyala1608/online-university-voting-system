const { pool } = require('../db');
const { notFound, forbidden } = require('../utils/errors');

/**
 * Lifecycle phase of an election at a given moment.
 * draft -> (publish) -> scheduled -> open -> closed;  any non-closed phase -> cancelled
 */
function getPhase(election, now = new Date()) {
  if (election.status === 'cancelled') return 'cancelled';
  if (election.status === 'draft') return 'draft';
  const start = new Date(election.starts_at);
  const end = new Date(election.ends_at);
  if (now < start) return 'scheduled';
  if (now >= end) return 'closed';
  return 'open';
}

/**
 * SQL fragment: true when student `u` is eligible for election `?`.
 * Single source of truth for eligibility, used for both per-student checks and turnout counts.
 */
const ELIGIBLE_SQL = `
  u.role = 'student' AND u.is_active = TRUE AND (
    NOT EXISTS (SELECT 1 FROM election_eligibility r0 WHERE r0.election_id = ?)
    OR EXISTS (
      SELECT 1 FROM election_eligibility r
       WHERE r.election_id = ?
         AND (r.department_id IS NULL OR r.department_id = u.department_id)
         AND (r.year_of_study IS NULL OR r.year_of_study = u.year_of_study)
         AND (r.student_group IS NULL OR r.student_group = u.student_group)
    )
  )`;

async function isEligible(executor, electionId, userId) {
  const [rows] = await executor.query(
    `SELECT 1 FROM users u WHERE u.id = ? AND ${ELIGIBLE_SQL}`,
    [userId, electionId, electionId]
  );
  return rows.length > 0;
}

async function countEligible(executor, electionId) {
  const [[row]] = await executor.query(
    `SELECT COUNT(*) AS n FROM users u WHERE ${ELIGIBLE_SQL}`,
    [electionId, electionId]
  );
  return Number(row.n);
}

async function getElection(executor, electionId) {
  const [rows] = await executor.query('SELECT * FROM elections WHERE id = ?', [electionId]);
  if (!rows.length) throw notFound('Election not found.');
  return rows[0];
}

/** Election with its positions, candidates and eligibility rules. */
async function getElectionDetail(electionId) {
  const election = await getElection(pool, electionId);
  const [positions] = await pool.query(
    'SELECT id, title, description, display_order FROM positions WHERE election_id = ? ORDER BY display_order, id',
    [electionId]
  );
  const [candidates] = await pool.query(
    `SELECT c.id, c.position_id, c.full_name, c.department, c.year_of_study, c.manifesto
       FROM candidates c JOIN positions p ON p.id = c.position_id
      WHERE p.election_id = ? ORDER BY c.full_name`,
    [electionId]
  );
  const [rules] = await pool.query(
    `SELECT r.id, r.department_id, d.name AS department_name, r.year_of_study, r.student_group
       FROM election_eligibility r LEFT JOIN departments d ON d.id = r.department_id
      WHERE r.election_id = ? ORDER BY r.id`,
    [electionId]
  );
  return {
    ...serializeElection(election),
    positions: positions.map((p) => ({
      ...p,
      candidates: candidates.filter((c) => c.position_id === p.id),
    })),
    eligibility: rules,
  };
}

function serializeElection(e) {
  return {
    id: e.id,
    title: e.title,
    description: e.description,
    startsAt: new Date(e.starts_at).toISOString(),
    endsAt: new Date(e.ends_at).toISOString(),
    status: e.status,
    phase: getPhase(e),
  };
}

/** Elections visible to a student: published or closed, not cancelled, and eligible. */
async function listForStudent(user) {
  const [rows] = await pool.query(
    `SELECT e.*, b.receipt_code, b.cast_at
       FROM elections e
       JOIN users u ON u.id = ?
       LEFT JOIN ballots b ON b.election_id = e.id AND b.voter_id = u.id
      WHERE e.status = 'published' AND ${ELIGIBLE_SQL.replace(/\?/g, 'e.id')}
      ORDER BY e.starts_at DESC`,
    [user.id]
  );
  return rows.map((e) => ({
    ...serializeElection(e),
    hasVoted: Boolean(e.receipt_code),
    receiptCode: e.receipt_code || null,
  }));
}

/** Throws unless the user may view this election (admins: any; students: published + eligible). */
async function assertCanView(user, election) {
  if (user.role === 'admin') return;
  if (election.status !== 'published') throw notFound('Election not found.');
  if (!(await isEligible(pool, election.id, user.id))) {
    throw forbidden('You are not eligible for this election.', 'NOT_ELIGIBLE');
  }
}

module.exports = {
  getPhase,
  ELIGIBLE_SQL,
  isEligible,
  countEligible,
  getElection,
  getElectionDetail,
  serializeElection,
  listForStudent,
  assertCanView,
};
