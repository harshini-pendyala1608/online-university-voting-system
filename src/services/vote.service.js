const crypto = require('crypto');
const { withTransaction, audit } = require('../db');
const { badRequest, conflict, forbidden } = require('../utils/errors');
const { getElection, getPhase, isEligible } = require('./election.service');

/**
 * Pure validation of a ballot against an election's positions.
 * `positions`: [{ id, title, candidates: [{ id }] }]
 * `selections`: { [positionId]: candidateId }
 * Returns a normalised array of { positionId, candidateId }.
 */
function validateBallot(positions, selections) {
  if (!selections || typeof selections !== 'object' || Array.isArray(selections)) {
    throw badRequest('Ballot must be an object mapping each position to a candidate.', 'INVALID_BALLOT');
  }
  const known = new Map(positions.map((p) => [String(p.id), p]));
  for (const key of Object.keys(selections)) {
    if (!known.has(String(key))) throw badRequest('Ballot contains an unknown position.', 'INVALID_BALLOT');
  }
  const result = [];
  for (const p of positions) {
    const raw = selections[p.id] ?? selections[String(p.id)];
    if (raw === undefined || raw === null || raw === '') {
      throw badRequest(`Please choose a candidate for "${p.title}".`, 'INCOMPLETE_BALLOT');
    }
    const candidateId = Number(raw);
    if (!p.candidates.some((c) => c.id === candidateId)) {
      throw badRequest(`Invalid candidate selected for "${p.title}".`, 'INVALID_BALLOT');
    }
    result.push({ positionId: p.id, candidateId });
  }
  return result;
}

function newReceiptCode() {
  return crypto.randomBytes(6).toString('hex').toUpperCase(); // 12 chars
}

/**
 * Casts a complete ballot inside one transaction.
 * The UNIQUE(election_id, voter_id) key on `ballots` rejects duplicates,
 * so two simultaneous submissions from the same student can never both succeed.
 */
async function castVote(user, electionId, selections, now = new Date()) {
  if (user.role !== 'student') throw forbidden('Only students can vote.');

  return withTransaction(async (conn) => {
    const election = await getElection(conn, electionId);
    const phase = getPhase(election, now);
    if (phase === 'draft') throw forbidden('This election is not available.', 'NOT_AVAILABLE');
    if (phase !== 'open') {
      const msg = { scheduled: 'Voting has not started yet.', closed: 'Voting has closed for this election.', cancelled: 'This election was cancelled.' }[phase];
      throw conflict(msg, 'ELECTION_NOT_OPEN');
    }
    if (!(await isEligible(conn, electionId, user.id))) {
      throw forbidden('You are not eligible to vote in this election.', 'NOT_ELIGIBLE');
    }

    const [positions] = await conn.query('SELECT id, title FROM positions WHERE election_id = ? ORDER BY display_order, id', [electionId]);
    const [cands] = await conn.query(
      'SELECT c.id, c.position_id FROM candidates c JOIN positions p ON p.id = c.position_id WHERE p.election_id = ?',
      [electionId]
    );
    const ballot = validateBallot(
      positions.map((p) => ({ ...p, candidates: cands.filter((c) => c.position_id === p.id) })),
      selections
    );

    const receiptCode = newReceiptCode();
    try {
      await conn.query(
        'INSERT INTO ballots (election_id, voter_id, receipt_code, cast_at) VALUES (?, ?, ?, ?)',
        [electionId, user.id, receiptCode, now]
      );
    } catch (err) {
      if (err.code === 'ER_DUP_ENTRY') throw conflict('You have already voted in this election.', 'ALREADY_VOTED');
      throw err;
    }

    // Shuffle insertion order so row ids do not reveal position order per voter.
    const rows = ballot.map((b) => [electionId, b.positionId, b.candidateId]);
    for (let i = rows.length - 1; i > 0; i--) {
      const j = crypto.randomInt(i + 1);
      [rows[i], rows[j]] = [rows[j], rows[i]];
    }
    await conn.query('INSERT INTO votes (election_id, position_id, candidate_id) VALUES ?', [rows]);
    await audit(conn, { actorId: user.id, action: 'vote.cast', entity: 'election', entityId: electionId });

    return { receiptCode, castAt: now.toISOString() };
  });
}

module.exports = { validateBallot, castVote };
