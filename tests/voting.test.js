const { pool, resetDb, makeElection, loginAs, fullBallot } = require('./helpers');

let users;
beforeEach(async () => { users = await resetDb(); });
afterAll(() => pool.end());

describe('casting a vote', () => {
  test('records one ballot and one vote per position, and returns a receipt', async () => {
    const election = await makeElection({ positions: 3 });
    const agent = await loginAs('CSE0001');
    const res = await agent.post(`/api/elections/${election.id}/vote`).send({ selections: fullBallot(election, 1) });
    expect(res.status).toBe(201);
    expect(res.body.receiptCode).toMatch(/^[0-9A-F]{12}$/);

    const [[{ ballots }]] = await pool.query('SELECT COUNT(*) AS ballots FROM ballots WHERE election_id = ?', [election.id]);
    const [[{ votes }]] = await pool.query('SELECT COUNT(*) AS votes FROM votes WHERE election_id = ?', [election.id]);
    expect(Number(ballots)).toBe(1);
    expect(Number(votes)).toBe(3);

    const detail = await agent.get(`/api/elections/${election.id}`);
    expect(detail.body.ballot.receiptCode).toBe(res.body.receiptCode);
  });

  test('rejects a second vote from the same student', async () => {
    const election = await makeElection();
    const agent = await loginAs('CSE0001');
    await agent.post(`/api/elections/${election.id}/vote`).send({ selections: fullBallot(election) }).expect(201);
    const again = await agent.post(`/api/elections/${election.id}/vote`).send({ selections: fullBallot(election, 1) });
    expect(again.status).toBe(409);
    expect(again.body.code).toBe('ALREADY_VOTED');
  });

  test('only one of many simultaneous submissions succeeds', async () => {
    const election = await makeElection();
    const agent = await loginAs('CSE0001');
    const attempts = await Promise.all(
      Array.from({ length: 10 }, () => agent.post(`/api/elections/${election.id}/vote`).send({ selections: fullBallot(election) }))
    );
    const statuses = attempts.map((r) => r.status).sort();
    expect(statuses.filter((s) => s === 201)).toHaveLength(1);
    expect(statuses.filter((s) => s === 409)).toHaveLength(9);
    const [[{ votes }]] = await pool.query('SELECT COUNT(*) AS votes FROM votes WHERE election_id = ?', [election.id]);
    expect(Number(votes)).toBe(2); // exactly one ballot's worth
  });

  test('rejects incomplete ballots and candidates from the wrong position, leaving nothing behind', async () => {
    const election = await makeElection();
    const agent = await loginAs('CSE0001');
    const [p1, p2] = election.positions;
    const incomplete = await agent.post(`/api/elections/${election.id}/vote`).send({ selections: { [p1.id]: p1.candidates[0] } });
    expect(incomplete.status).toBe(400);
    expect(incomplete.body.code).toBe('INCOMPLETE_BALLOT');
    const crossed = await agent.post(`/api/elections/${election.id}/vote`).send({ selections: { [p1.id]: p2.candidates[0], [p2.id]: p2.candidates[1] } });
    expect(crossed.status).toBe(400);
    const [[{ n }]] = await pool.query('SELECT COUNT(*) AS n FROM ballots');
    expect(Number(n)).toBe(0); // transaction rolled back, student can still vote
    await agent.post(`/api/elections/${election.id}/vote`).send({ selections: fullBallot(election) }).expect(201);
  });

  test('rejects votes outside the voting window', async () => {
    const scheduled = await makeElection({ startDays: 1, endDays: 2 });
    const closed = await makeElection({ startDays: -3, endDays: -1 });
    const cancelled = await makeElection({ status: 'cancelled' });
    const agent = await loginAs('CSE0001');
    for (const e of [scheduled, closed]) {
      const res = await agent.post(`/api/elections/${e.id}/vote`).send({ selections: fullBallot(e) });
      expect(res.status).toBe(409);
      expect(res.body.code).toBe('ELECTION_NOT_OPEN');
    }
    const res = await agent.post(`/api/elections/${cancelled.id}/vote`).send({ selections: fullBallot(cancelled) });
    expect(res.status).toBe(409);
  });

  test('drafts are invisible to students', async () => {
    const draft = await makeElection({ status: 'draft' });
    const agent = await loginAs('CSE0001');
    expect((await agent.get(`/api/elections/${draft.id}`)).status).toBe(404);
    expect((await agent.post(`/api/elections/${draft.id}/vote`).send({ selections: fullBallot(draft) })).status).toBe(403);
    expect((await agent.get('/api/elections')).body).toHaveLength(0);
  });
});

describe('eligibility', () => {
  test('department rule: CSE students can vote, ECE students cannot see or vote', async () => {
    const election = await makeElection({ rules: [{ departmentId: 1 }] });
    const cse = await loginAs('CSE0001');
    const ece = await loginAs('ECE0001');
    expect((await cse.get('/api/elections')).body.map((e) => e.id)).toContain(election.id);
    expect((await ece.get('/api/elections')).body).toHaveLength(0);
    expect((await ece.get(`/api/elections/${election.id}`)).status).toBe(403);
    const res = await ece.post(`/api/elections/${election.id}/vote`).send({ selections: fullBallot(election) });
    expect(res.status).toBe(403);
    expect(res.body.code).toBe('NOT_ELIGIBLE');
  });

  test('combined rule (department AND year) and multiple rules (OR)', async () => {
    const finalYearCse = await makeElection({ rules: [{ departmentId: 1, year: 4 }] });
    const hostelOrEce = await makeElection({ rules: [{ group: 'Hostel' }, { departmentId: 2 }] });
    const ids = async (sid) => (await (await loginAs(sid)).get('/api/elections')).body.map((e) => e.id).sort();
    expect(await ids('CSE0001')).toEqual([hostelOrEce.id]); // year 3, hostel
    expect(await ids('CSE0002')).toEqual([finalYearCse.id]); // year 4, day scholar
    expect(await ids('ECE0001')).toEqual([hostelOrEce.id]);
  });
});

describe('results and integrity', () => {
  async function voteThenClose() {
    const election = await makeElection({ positions: 1, candidatesPer: 3 });
    for (const [sid, idx] of [['CSE0001', 0], ['CSE0002', 0], ['ECE0001', 2]]) {
      await (await loginAs(sid)).post(`/api/elections/${election.id}/vote`).send({ selections: fullBallot(election, idx) }).expect(201);
    }
    return election;
  }

  test('counts are hidden from everyone, admins included, while voting is open', async () => {
    const election = await voteThenClose();
    const admin = await loginAs('admin@test.edu');
    const res = await admin.get(`/api/elections/${election.id}/results`);
    expect(res.status).toBe(403);
    expect(res.body.code).toBe('RESULTS_NOT_AVAILABLE');
    const stats = await admin.get(`/api/elections/${election.id}/stats`);
    expect(stats.body).toMatchObject({ eligibleVoters: 3, votesCast: 3, turnoutPercent: 100 });
  });

  test('after closing, results show correct counts, winner, turnout and a CSV report', async () => {
    const election = await voteThenClose();
    await pool.query('UPDATE elections SET starts_at = ?, ends_at = ? WHERE id = ?', [new Date(Date.now() - 7200000), new Date(Date.now() - 1000), election.id]);
    const agent = await loginAs('CSE0001');
    const res = await agent.get(`/api/elections/${election.id}/results`);
    expect(res.status).toBe(200);
    const pos = res.body.positions[0];
    expect(pos.totalVotes).toBe(3);
    const byName = Object.fromEntries(pos.candidates.map((c) => [c.name, c]));
    expect(byName['Candidate 1-1']).toMatchObject({ votes: 2, isWinner: true, percent: 66.7 });
    expect(byName['Candidate 1-3']).toMatchObject({ votes: 1, isWinner: false });
    expect(byName['Candidate 1-2'].votes).toBe(0);
    const csv = await agent.get(`/api/elections/${election.id}/report.csv`);
    expect(csv.headers['content-type']).toMatch(/text\/csv/);
    expect(csv.text).toContain('"Candidate 1-1","","2","66.7","Elected"');
  });

  test('ties are reported as ties, not wins', async () => {
    const election = await makeElection({ positions: 1, candidatesPer: 2 });
    await (await loginAs('CSE0001')).post(`/api/elections/${election.id}/vote`).send({ selections: fullBallot(election, 0) });
    await (await loginAs('CSE0002')).post(`/api/elections/${election.id}/vote`).send({ selections: fullBallot(election, 1) });
    await pool.query('UPDATE elections SET ends_at = ? WHERE id = ?', [new Date(Date.now() - 1000), election.id]);
    const res = await (await loginAs('admin@test.edu')).get(`/api/elections/${election.id}/results`);
    expect(res.body.positions[0].isTie).toBe(true);
    expect(res.body.positions[0].candidates.every((c) => !c.isWinner)).toBe(true);
  });

  test('the database itself refuses to update or delete votes and ballots', async () => {
    const election = await voteThenClose();
    await expect(pool.query('UPDATE votes SET candidate_id = candidate_id WHERE election_id = ?', [election.id])).rejects.toThrow(/immutable/);
    await expect(pool.query('DELETE FROM votes WHERE election_id = ?', [election.id])).rejects.toThrow(/immutable/);
    await expect(pool.query('UPDATE ballots SET voter_id = 1')).rejects.toThrow(/immutable/);
    await expect(pool.query('DELETE FROM ballots')).rejects.toThrow(/immutable/);
  });

  test('votes cannot be traced to a voter: no voter or time columns on the votes table', async () => {
    const [cols] = await pool.query('SHOW COLUMNS FROM votes');
    const names = cols.map((c) => c.Field);
    expect(names).toEqual(['id', 'election_id', 'position_id', 'candidate_id']);
  });
});
