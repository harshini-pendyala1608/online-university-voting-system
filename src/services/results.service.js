const { pool } = require('../db');
const { forbidden } = require('../utils/errors');
const { getElection, getPhase, countEligible, ELIGIBLE_SQL, serializeElection } = require('./election.service');

/** Turnout statistics. Safe to show while voting is open: reveals participation only, never choices. */
async function getStats(electionId) {
  const election = await getElection(pool, electionId);
  const eligible = await countEligible(pool, electionId);
  const [[{ cast }]] = await pool.query('SELECT COUNT(*) AS cast FROM ballots WHERE election_id = ?', [electionId]);

  const [byDept] = await pool.query(
    `SELECT COALESCE(d.name, 'Unassigned') AS department,
            COUNT(*) AS eligible,
            SUM(CASE WHEN b.id IS NULL THEN 0 ELSE 1 END) AS voted
       FROM users u
       LEFT JOIN departments d ON d.id = u.department_id
       LEFT JOIN ballots b ON b.voter_id = u.id AND b.election_id = ?
      WHERE ${ELIGIBLE_SQL}
      GROUP BY d.name ORDER BY d.name`,
    [electionId, electionId, electionId]
  );

  const [timeline] = await pool.query(
    `SELECT DATE_FORMAT(cast_at, '%Y-%m-%d %H:00') AS hour, COUNT(*) AS ballots
       FROM ballots WHERE election_id = ? GROUP BY hour ORDER BY hour`,
    [electionId]
  );

  const votesCast = Number(cast);
  return {
    election: serializeElection(election),
    eligibleVoters: eligible,
    votesCast,
    turnoutPercent: eligible ? Math.round((votesCast / eligible) * 1000) / 10 : 0,
    byDepartment: byDept.map((r) => ({
      department: r.department,
      eligible: Number(r.eligible),
      voted: Number(r.voted),
      turnoutPercent: r.eligible ? Math.round((Number(r.voted) / Number(r.eligible)) * 1000) / 10 : 0,
    })),
    timeline: timeline.map((t) => ({ hour: t.hour, ballots: Number(t.ballots) })),
  };
}

/** Candidate-wise counts. Only available once the election has closed, to anyone (admins included). */
async function getResults(electionId) {
  const election = await getElection(pool, electionId);
  const phase = getPhase(election);
  if (phase !== 'closed') {
    throw forbidden('Results are published only after voting closes.', 'RESULTS_NOT_AVAILABLE');
  }

  const [rows] = await pool.query(
    `SELECT p.id AS position_id, p.title AS position_title, p.display_order,
            c.id AS candidate_id, c.full_name, c.department,
            COUNT(v.id) AS votes
       FROM positions p
       JOIN candidates c ON c.position_id = p.id
       LEFT JOIN votes v ON v.candidate_id = c.id AND v.election_id = p.election_id
      WHERE p.election_id = ?
      GROUP BY p.id, p.title, p.display_order, c.id, c.full_name, c.department
      ORDER BY p.display_order, p.id, votes DESC, c.full_name`,
    [electionId]
  );

  const positions = [];
  for (const r of rows) {
    let pos = positions.find((p) => p.id === r.position_id);
    if (!pos) {
      pos = { id: r.position_id, title: r.position_title, totalVotes: 0, candidates: [] };
      positions.push(pos);
    }
    const votes = Number(r.votes);
    pos.totalVotes += votes;
    pos.candidates.push({ id: r.candidate_id, name: r.full_name, department: r.department, votes });
  }
  for (const pos of positions) {
    const top = Math.max(0, ...pos.candidates.map((c) => c.votes));
    const leaders = pos.candidates.filter((c) => c.votes === top && top > 0);
    for (const c of pos.candidates) {
      c.percent = pos.totalVotes ? Math.round((c.votes / pos.totalVotes) * 1000) / 10 : 0;
      c.isWinner = leaders.length === 1 && leaders[0].id === c.id;
    }
    pos.isTie = leaders.length > 1;
  }

  const stats = await getStats(electionId);
  return { ...stats, positions };
}

function csvCell(v) {
  const s = v === null || v === undefined ? '' : String(v);
  // Quote everything and neutralise spreadsheet formula injection.
  const safe = /^[=+\-@]/.test(s) ? `'${s}` : s;
  return `"${safe.replace(/"/g, '""')}"`;
}

function toCsv(results) {
  const lines = [];
  lines.push(['Election', results.election.title].map(csvCell).join(','));
  lines.push(['Voting window (UTC)', `${results.election.startsAt} to ${results.election.endsAt}`].map(csvCell).join(','));
  lines.push(['Eligible voters', results.eligibleVoters].map(csvCell).join(','));
  lines.push(['Votes cast', results.votesCast].map(csvCell).join(','));
  lines.push(['Turnout %', results.turnoutPercent].map(csvCell).join(','));
  lines.push('');
  lines.push(['Position', 'Candidate', 'Department', 'Votes', 'Share %', 'Outcome'].map(csvCell).join(','));
  for (const p of results.positions) {
    for (const c of p.candidates) {
      const outcome = c.isWinner ? 'Elected' : p.isTie && c.votes === Math.max(...p.candidates.map((x) => x.votes)) ? 'Tied' : '';
      lines.push([p.title, c.name, c.department, c.votes, c.percent, outcome].map(csvCell).join(','));
    }
  }
  lines.push('');
  lines.push(['Department', 'Eligible', 'Voted', 'Turnout %'].map(csvCell).join(','));
  for (const d of results.byDepartment) {
    lines.push([d.department, d.eligible, d.voted, d.turnoutPercent].map(csvCell).join(','));
  }
  return lines.join('\r\n');
}

module.exports = { getStats, getResults, toCsv, csvCell };
