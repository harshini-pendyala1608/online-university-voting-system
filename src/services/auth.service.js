const bcrypt = require('bcryptjs');
const config = require('../config');
const { pool, audit } = require('../db');
const v = require('../utils/validate');
const { badRequest, conflict, unauthorized } = require('../utils/errors');

const STUDENT_GROUPS = ['Hostel', 'Day Scholar'];
let dummyHash = null; // real bcrypt hash used to keep timing equal for unknown users

async function registerStudent(body) {
  const studentId = v.text(body.studentId, 'Student ID', {
    pattern: v.STUDENT_ID,
    patternMessage: 'Student ID must be 5 to 20 letters or digits.',
  }).toUpperCase();
  const fullName = v.text(body.fullName, 'Full name', { min: 2, max: 100 });
  const email = v.text(body.email, 'Email', { max: 150, pattern: v.EMAIL, patternMessage: 'Enter a valid email address.' }).toLowerCase();
  const departmentId = v.int(body.departmentId, 'Department', { min: 1 });
  const year = v.int(body.yearOfStudy, 'Year of study', { min: 1, max: 5 });
  const group = v.text(body.studentGroup, 'Student group', { max: 40 });
  if (!STUDENT_GROUPS.includes(group)) throw badRequest(`Student group must be one of: ${STUDENT_GROUPS.join(', ')}.`);
  const password = v.password(body.password);

  const [dept] = await pool.query('SELECT id FROM departments WHERE id = ?', [departmentId]);
  if (!dept.length) throw badRequest('Unknown department.');

  const hash = await bcrypt.hash(password, config.bcryptRounds);
  try {
    const [res] = await pool.query(
      `INSERT INTO users (role, student_id, email, full_name, password_hash, department_id, year_of_study, student_group)
       VALUES ('student', ?, ?, ?, ?, ?, ?, ?)`,
      [studentId, email, fullName, hash, departmentId, year, group]
    );
    await audit(pool, { actorId: res.insertId, action: 'user.register', entity: 'user', entityId: res.insertId });
    return res.insertId;
  } catch (err) {
    if (err.code === 'ER_DUP_ENTRY') {
      const field = /email/i.test(err.message) ? 'email address' : 'student ID';
      throw conflict(`An account with this ${field} already exists.`, 'DUPLICATE_ACCOUNT');
    }
    throw err;
  }
}

/** Login with a student ID or an email address. Same error for unknown user and wrong password. */
async function authenticate(body) {
  const identifier = v.text(body.identifier, 'Student ID or email', { max: 150 });
  const password = v.text(body.password, 'Password', { max: 72 });
  const [rows] = await pool.query(
    'SELECT id, role, password_hash, is_active FROM users WHERE student_id = ? OR email = ? LIMIT 1',
    [identifier.toUpperCase(), identifier.toLowerCase()]
  );
  const user = rows[0];
  // Compare against a dummy hash when the user is unknown, so response time does not reveal which IDs exist.
  if (!dummyHash) dummyHash = await bcrypt.hash('timing-equaliser', config.bcryptRounds);
  const hash = user ? user.password_hash : dummyHash;
  const ok = await bcrypt.compare(password, hash);
  if (!user || !ok || !user.is_active) {
    await audit(pool, { actorId: user ? user.id : null, action: 'auth.login_failed', details: identifier });
    throw unauthorized('Incorrect student ID/email or password.');
  }
  await audit(pool, { actorId: user.id, action: 'auth.login', entity: 'user', entityId: user.id });
  return { id: user.id, role: user.role };
}

function publicUser(u) {
  return {
    id: u.id,
    role: u.role,
    studentId: u.student_id,
    email: u.email,
    fullName: u.full_name,
    departmentId: u.department_id,
    department: u.department_name,
    yearOfStudy: u.year_of_study,
    studentGroup: u.student_group,
  };
}

module.exports = { registerStudent, authenticate, publicUser, STUDENT_GROUPS };
