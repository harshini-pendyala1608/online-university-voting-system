const { pool, resetDb, makeElection, loginAs, fullBallot, DAY } = require('./helpers');

beforeEach(resetDb);
afterAll(() => pool.end());

const future = (days) => new Date(Date.now() + days * DAY).toISOString();

describe('election management', () => {
  test('full flow: create draft, add position, candidates and rule, publish, then students can vote', async () => {
    const admin = await loginAs('admin@test.edu');
    const { body: { id } } = await admin.post('/api/admin/elections').send({ title: 'Sports Council', startsAt: future(-0.01), endsAt: future(1) }).expect(201);
    const { body: { id: posId } } = await admin.post(`/api/admin/elections/${id}/positions`).send({ title: 'Captain' }).expect(201);
    const { body: { id: candId } } = await admin.post(`/api/admin/positions/${posId}/candidates`).send({ fullName: 'Ravi K', yearOfStudy: 3 }).expect(201);
    await admin.post(`/api/admin/elections/${id}/eligibility`).send({ departmentId: 1 }).expect(201);
    await admin.post(`/api/admin/elections/${id}/publish`).expect(200);

    const student = await loginAs('CSE0001');
    await student.post(`/api/elections/${id}/vote`).send({ selections: { [posId]: candId } }).expect(201);
    const list = await admin.get('/api/admin/elections');
    expect(list.body[0]).toMatchObject({ id, phase: 'open', ballots: 1, eligibleVoters: 2 });
  });

  test('validates election dates', async () => {
    const admin = await loginAs('admin@test.edu');
    const res = await admin.post('/api/admin/elections').send({ title: 'Bad dates', startsAt: future(2), endsAt: future(1) });
    expect(res.status).toBe(400);
    expect(res.body.error).toMatch(/after the start/);
    expect((await admin.post('/api/admin/elections').send({ title: 'No dates' })).status).toBe(400);
  });

  test('publishing requires positions, candidates, eligible voters and a future end time', async () => {
    const admin = await loginAs('admin@test.edu');
    const { body: { id } } = await admin.post('/api/admin/elections').send({ title: 'Empty', startsAt: future(1), endsAt: future(2) });
    expect((await admin.post(`/api/admin/elections/${id}/publish`)).body.error).toMatch(/at least one position/);

    const { body: { id: posId } } = await admin.post(`/api/admin/elections/${id}/positions`).send({ title: 'Lead' });
    expect((await admin.post(`/api/admin/elections/${id}/publish`)).body.error).toMatch(/Missing: Lead/);

    await admin.post(`/api/admin/positions/${posId}/candidates`).send({ fullName: 'A Person' });
    await admin.post(`/api/admin/elections/${id}/eligibility`).send({ year: 5, yearOfStudy: 5 });
    expect((await admin.post(`/api/admin/elections/${id}/publish`)).body.error).toMatch(/No active students/);

    const past = await makeElection({ status: 'draft', startDays: -3, endDays: -2 });
    expect((await admin.post(`/api/admin/elections/${past.id}/publish`)).body.error).toMatch(/already ended/);
  });

  test('published elections are locked against edits', async () => {
    const election = await makeElection({ startDays: 1, endDays: 2 });
    const admin = await loginAs('admin@test.edu');
    const checks = [
      admin.post(`/api/admin/elections/${election.id}/positions`).send({ title: 'Sneaky' }),
      admin.post(`/api/admin/positions/${election.positions[0].id}/candidates`).send({ fullName: 'Late Entry' }),
      admin.delete(`/api/admin/candidates/${election.positions[0].candidates[0]}`),
      admin.put(`/api/admin/elections/${election.id}`).send({ title: 'Renamed', startsAt: future(1), endsAt: future(3) }),
      admin.post(`/api/admin/elections/${election.id}/eligibility`).send({ departmentId: 2 }),
      admin.delete(`/api/admin/elections/${election.id}`),
    ];
    for (const res of await Promise.all(checks)) {
      expect(res.status).toBe(409);
      expect(res.body.code).toBe('ELECTION_LOCKED');
    }
  });

  test('duplicate position titles and empty eligibility rules are rejected', async () => {
    const admin = await loginAs('admin@test.edu');
    const { body: { id } } = await admin.post('/api/admin/elections').send({ title: 'Dupes', startsAt: future(1), endsAt: future(2) });
    await admin.post(`/api/admin/elections/${id}/positions`).send({ title: 'Lead' }).expect(201);
    expect((await admin.post(`/api/admin/elections/${id}/positions`).send({ title: 'Lead' })).status).toBe(409);
    expect((await admin.post(`/api/admin/elections/${id}/eligibility`).send({})).status).toBe(400);
  });

  test('cancelling an open election stops voting; closed elections cannot be cancelled', async () => {
    const open = await makeElection();
    const closed = await makeElection({ startDays: -3, endDays: -1 });
    const admin = await loginAs('admin@test.edu');
    await admin.post(`/api/admin/elections/${open.id}/cancel`).expect(200);
    const vote = await (await loginAs('CSE0001')).post(`/api/elections/${open.id}/vote`).send({ selections: fullBallot(open) });
    expect(vote.status).toBe(409);
    expect((await admin.post(`/api/admin/elections/${closed.id}/cancel`)).status).toBe(409);
  });

  test('drafts can be deleted', async () => {
    const draft = await makeElection({ status: 'draft', startDays: 1, endDays: 2 });
    const admin = await loginAs('admin@test.edu');
    await admin.delete(`/api/admin/elections/${draft.id}`).expect(200);
    const [rows] = await pool.query('SELECT id FROM elections WHERE id = ?', [draft.id]);
    expect(rows).toHaveLength(0);
  });

  test('officer actions are audited, but votes are not logged with choices', async () => {
    const election = await makeElection();
    await (await loginAs('CSE0001')).post(`/api/elections/${election.id}/vote`).send({ selections: fullBallot(election) });
    const admin = await loginAs('admin@test.edu');
    await admin.post('/api/admin/elections').send({ title: 'Audited', startsAt: future(1), endsAt: future(2) });
    const audit = await admin.get('/api/admin/audit');
    expect(audit.body.map((a) => a.action)).toContain('election.create');
    expect(audit.body.map((a) => a.action)).not.toContain('vote.cast');
    const [rows] = await pool.query("SELECT details FROM audit_log WHERE action = 'vote.cast'");
    expect(rows.every((r) => r.details === null)).toBe(true);
  });
});
