const request = require('supertest');
const { app, pool, resetDb, loginAs, makeElection, PASSWORD } = require('./helpers');

beforeEach(resetDb);
afterAll(() => pool.end());

const valid = {
  studentId: 'cse0099', fullName: 'New Student', email: 'New@Test.edu',
  departmentId: 1, yearOfStudy: 2, studentGroup: 'Hostel', password: 'secret123',
};

describe('registration', () => {
  test('creates a student, hashes the password and starts a session', async () => {
    const agent = request.agent(app);
    const res = await agent.post('/api/auth/register').send(valid);
    expect(res.status).toBe(201);
    const me = await agent.get('/api/auth/me');
    expect(me.body).toMatchObject({ role: 'student', studentId: 'CSE0099', email: 'new@test.edu', department: 'Computer Science' });
    const [[row]] = await pool.query('SELECT password_hash FROM users WHERE student_id = ?', ['CSE0099']);
    expect(row.password_hash).not.toContain('secret123');
    expect(row.password_hash).toMatch(/^\$2[aby]\$/);
  });

  test.each([
    [{ password: 'short1' }, /at least 8/],
    [{ password: 'lettersonly' }, /letter and one number/],
    [{ email: 'not-an-email' }, /valid email/],
    [{ studentId: 'ab' }, /Student ID/],
    [{ departmentId: 999 }, /Unknown department/],
    [{ yearOfStudy: 9 }, /at most 5/],
    [{ studentGroup: 'Martians' }, /Student group/],
  ])('rejects invalid input %#', async (override, message) => {
    const res = await request(app).post('/api/auth/register').send({ ...valid, ...override });
    expect(res.status).toBe(400);
    expect(res.body.error).toMatch(message);
  });

  test('rejects a duplicate student ID or email', async () => {
    const a = await request(app).post('/api/auth/register').send({ ...valid, studentId: 'CSE0001' });
    expect(a.status).toBe(409);
    const b = await request(app).post('/api/auth/register').send({ ...valid, email: 'cse1@test.edu' });
    expect(b.status).toBe(409);
    expect(b.body.error).toMatch(/email/);
  });
});

describe('login and sessions', () => {
  test('logs in with student ID (any case) or email', async () => {
    await loginAs('cse0001');
    await loginAs('CSE1@TEST.EDU');
  });

  test('gives the same error for a wrong password and an unknown user', async () => {
    const wrong = await request(app).post('/api/auth/login').send({ identifier: 'CSE0001', password: 'nope12345' });
    const unknown = await request(app).post('/api/auth/login').send({ identifier: 'NOBODY99', password: PASSWORD });
    expect(wrong.status).toBe(401);
    expect(unknown.status).toBe(401);
    expect(wrong.body.error).toBe(unknown.body.error);
  });

  test('deactivated accounts cannot log in, and existing sessions stop working', async () => {
    const agent = await loginAs('CSE0001');
    await pool.query('UPDATE users SET is_active = FALSE WHERE student_id = ?', ['CSE0001']);
    expect((await agent.get('/api/auth/me')).status).toBe(401);
    const res = await request(app).post('/api/auth/login').send({ identifier: 'CSE0001', password: PASSWORD });
    expect(res.status).toBe(401);
  });

  test('logout ends the session', async () => {
    const agent = await loginAs('CSE0001');
    expect((await agent.post('/api/auth/logout')).status).toBe(200);
    expect((await agent.get('/api/auth/me')).status).toBe(401);
  });

  test('session cookie is httpOnly and SameSite=Strict', async () => {
    const res = await request(app).post('/api/auth/login').send({ identifier: 'CSE0001', password: PASSWORD });
    const cookie = res.headers['set-cookie'].join(';');
    expect(cookie).toMatch(/HttpOnly/i);
    expect(cookie).toMatch(/SameSite=Strict/i);
  });
});

describe('role-based access control', () => {
  test('anonymous users are rejected from protected endpoints', async () => {
    expect((await request(app).get('/api/elections')).status).toBe(401);
    expect((await request(app).get('/api/admin/overview')).status).toBe(401);
  });

  test('students cannot use admin endpoints', async () => {
    const student = await loginAs('CSE0001');
    expect((await student.get('/api/admin/overview')).status).toBe(403);
    expect((await student.post('/api/admin/elections').send({ title: 'Hack', startsAt: new Date(), endsAt: new Date() })).status).toBe(403);
  });

  test('admins cannot vote', async () => {
    const election = await makeElection();
    const admin = await loginAs('admin@test.edu');
    const res = await admin.post(`/api/elections/${election.id}/vote`).send({ selections: {} });
    expect(res.status).toBe(403);
  });
});
