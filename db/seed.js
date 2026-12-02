/**
 * Demo data for local exploration. Everything here is SYNTHETIC:
 * the students, candidates and votes are generated, not real university records.
 * The generator is seeded, so every run produces the same data.
 */
const crypto = require('crypto');
const bcrypt = require('bcryptjs');
const config = require('../src/config');
const { pool } = require('../src/db');

// Small deterministic PRNG (mulberry32) so the demo is reproducible.
function rng(seed) {
  let a = seed;
  return () => {
    a |= 0; a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
const rand = rng(20260601);
const pick = (arr) => arr[Math.floor(rand() * arr.length)];
function weightedPick(items, weights) {
  const total = weights.reduce((s, w) => s + w, 0);
  let r = rand() * total;
  for (let i = 0; i < items.length; i++) { r -= weights[i]; if (r <= 0) return items[i]; }
  return items[items.length - 1];
}

const DEPARTMENTS = [
  ['CSE', 'Computer Science & Engineering'],
  ['ECE', 'Electronics & Communication Engineering'],
  ['EEE', 'Electrical & Electronics Engineering'],
  ['ME', 'Mechanical Engineering'],
  ['CE', 'Civil Engineering'],
  ['BBA', 'Business Administration'],
];
const FIRST = ['Aarav', 'Ananya', 'Rohit', 'Sneha', 'Karthik', 'Divya', 'Rahul', 'Priya', 'Vikram', 'Meghana', 'Arjun', 'Keerthi', 'Sai', 'Lakshmi', 'Nikhil', 'Pooja', 'Varun', 'Bhavana', 'Teja', 'Swathi', 'Ravi', 'Harika', 'Manoj', 'Sravani', 'Aditya', 'Nandini', 'Kiran', 'Ishita', 'Rakesh', 'Yamini'];
const LAST = ['Reddy', 'Sharma', 'Naidu', 'Iyer', 'Rao', 'Varma', 'Kumar', 'Patel', 'Chowdary', 'Menon', 'Gupta', 'Pillai', 'Das', 'Krishnan', 'Bhat', 'Joshi'];

const DAY = 24 * 60 * 60 * 1000;
const STUDENTS_PER_DEPT = 80;
const ACADEMIC_YEAR = 2026;

async function insertElection(conn, { title, description, startsAt, endsAt, status, adminId, positions, rules = [] }) {
  const [e] = await conn.query(
    'INSERT INTO elections (title, description, starts_at, ends_at, status, created_by, published_at) VALUES (?, ?, ?, ?, ?, ?, ?)',
    [title, description, startsAt, endsAt, status, adminId, status === 'published' ? new Date(startsAt.getTime() - 3 * DAY) : null]
  );
  const electionId = e.insertId;
  const created = [];
  let order = 1;
  for (const pos of positions) {
    const [p] = await conn.query('INSERT INTO positions (election_id, title, description, display_order) VALUES (?, ?, ?, ?)', [
      electionId, pos.title, pos.description, order++,
    ]);
    const candIds = [];
    for (const c of pos.candidates) {
      const [c1] = await conn.query(
        'INSERT INTO candidates (position_id, full_name, department, year_of_study, manifesto) VALUES (?, ?, ?, ?, ?)',
        [p.insertId, c.name, c.department, c.year, c.manifesto]
      );
      candIds.push({ id: c1.insertId, weight: c.weight || 1 });
    }
    created.push({ id: p.insertId, candidates: candIds });
  }
  for (const r of rules) {
    await conn.query('INSERT INTO election_eligibility (election_id, department_id, year_of_study, student_group) VALUES (?, ?, ?, ?)', [
      electionId, r.departmentId || null, r.year || null, r.group || null,
    ]);
  }
  return { electionId, positions: created };
}

async function castSyntheticVotes(conn, election, voters, from, to) {
  const ballots = [];
  const votes = [];
  for (const voter of voters) {
    const castAt = new Date(from.getTime() + rand() * (to.getTime() - from.getTime()));
    ballots.push([election.electionId, voter.id, crypto.randomBytes(6).toString('hex').toUpperCase(), castAt]);
    for (const pos of election.positions) {
      const choice = weightedPick(pos.candidates, pos.candidates.map((c) => c.weight));
      votes.push([election.electionId, pos.id, choice.id]);
    }
  }
  if (ballots.length) {
    await conn.query('INSERT INTO ballots (election_id, voter_id, receipt_code, cast_at) VALUES ?', [ballots]);
    await conn.query('INSERT INTO votes (election_id, position_id, candidate_id) VALUES ?', [votes]);
  }
  return ballots.length;
}

const manifesto = (focus) =>
  `I will focus on ${focus}. I will publish a monthly update on progress and hold open office hours every week so every student can raise concerns directly.`;

async function seed() {
  const adminPassword = process.env.SEED_ADMIN_PASSWORD || 'Admin@12345';
  const studentPassword = process.env.SEED_STUDENT_PASSWORD || 'Student@123';
  const adminHash = await bcrypt.hash(adminPassword, config.bcryptRounds);
  const studentHash = await bcrypt.hash(studentPassword, config.bcryptRounds); // shared by demo students only

  const conn = await pool.getConnection();
  try {
    await conn.beginTransaction();
    const deptIds = {};
    for (const [code, name] of DEPARTMENTS) {
      const [r] = await conn.query('INSERT INTO departments (code, name) VALUES (?, ?)', [code, name]);
      deptIds[code] = r.insertId;
    }

    const [a] = await conn.query(
      "INSERT INTO users (role, email, full_name, password_hash) VALUES ('admin', 'admin@university.edu', 'Election Officer', ?)",
      [adminHash]
    );
    const adminId = a.insertId;

    const students = [];
    for (const [code] of DEPARTMENTS) {
      for (let i = 1; i <= STUDENTS_PER_DEPT; i++) {
        const year = ((i - 1) % 4) + 1;
        const admitted = String(ACADEMIC_YEAR - year + 1).slice(-2);
        const studentId = `${admitted}${code}${String(i).padStart(3, '0')}`;
        const name = `${pick(FIRST)} ${pick(LAST)}`;
        const group = rand() < 0.55 ? 'Hostel' : 'Day Scholar';
        students.push([studentId, `${studentId.toLowerCase()}@students.university.edu`, name, studentHash, deptIds[code], year, group]);
      }
    }
    // Demo student used in the README: CSE, 3rd year, Hostel, has NOT voted in the open election.
    students[2] = ['24CSE003', 'demo.student@students.university.edu', 'Demo Student', studentHash, deptIds.CSE, 3, 'Hostel'];
    await conn.query(
      'INSERT INTO users (student_id, email, full_name, password_hash, department_id, year_of_study, student_group) VALUES ?',
      [students]
    );
    const [allStudents] = await conn.query(
      "SELECT u.id, u.student_id, d.code AS dept, u.year_of_study, u.student_group FROM users u JOIN departments d ON d.id = u.department_id WHERE role = 'student'"
    );

    const now = new Date();

    // 1) Closed, campus-wide election with results.
    const council = await insertElection(conn, {
      title: 'Student Council Elections 2026',
      description: 'Annual campus-wide election for the Student Council executive committee. All registered students are eligible.',
      startsAt: new Date(now.getTime() - 20 * DAY), endsAt: new Date(now.getTime() - 18 * DAY),
      status: 'published', adminId,
      positions: [
        { title: 'President', description: 'Leads the council and represents students to the administration.', candidates: [
          { name: 'Ananya Reddy', department: 'Computer Science & Engineering', year: 4, manifesto: manifesto('a 24-hour library during exams and a transparent student grievance portal'), weight: 5 },
          { name: 'Rohit Varma', department: 'Mechanical Engineering', year: 4, manifesto: manifesto('better hostel facilities and more industry visits'), weight: 4 },
          { name: 'Meghana Iyer', department: 'Business Administration', year: 3, manifesto: manifesto('entrepreneurship support and startup mentoring for students'), weight: 2 },
        ] },
        { title: 'Vice President', description: 'Supports the President and coordinates student clubs.', candidates: [
          { name: 'Karthik Naidu', department: 'Electronics & Communication Engineering', year: 3, manifesto: manifesto('a single calendar for all club events'), weight: 3 },
          { name: 'Divya Sharma', department: 'Civil Engineering', year: 3, manifesto: manifesto('safer campus transport and better lighting on campus roads'), weight: 3.4 },
        ] },
        { title: 'General Secretary', description: 'Manages council communication and records.', candidates: [
          { name: 'Sai Krishnan', department: 'Electrical & Electronics Engineering', year: 3, manifesto: manifesto('weekly council minutes published online'), weight: 2 },
          { name: 'Priya Menon', department: 'Computer Science & Engineering', year: 2, manifesto: manifesto('a student feedback survey every semester'), weight: 3 },
          { name: 'Arjun Rao', department: 'Mechanical Engineering', year: 3, manifesto: manifesto('faster responses to student emails'), weight: 1.5 },
        ] },
        { title: 'Cultural Secretary', description: 'Organises cultural events and the annual fest.', candidates: [
          { name: 'Harika Chowdary', department: 'Business Administration', year: 2, manifesto: manifesto('more inter-college cultural competitions'), weight: 3 },
          { name: 'Varun Patel', department: 'Electronics & Communication Engineering', year: 4, manifesto: manifesto('a bigger and better-funded annual fest'), weight: 2.5 },
        ] },
      ],
    });
    const councilVoters = allStudents.filter((s) => rand() < 0.72);
    const councilBallots = await castSyntheticVotes(conn, council, councilVoters, new Date(now.getTime() - 20 * DAY), new Date(now.getTime() - 18 * DAY));

    // 2) Open election restricted to CSE.
    const cse = await insertElection(conn, {
      title: 'CSE Department Representative 2026',
      description: 'Choose the student representatives for the Computer Science & Engineering department. Open to CSE students of all years.',
      startsAt: new Date(now.getTime() - 1 * DAY), endsAt: new Date(now.getTime() + 6 * DAY),
      status: 'published', adminId,
      rules: [{ departmentId: deptIds.CSE }],
      positions: [
        { title: 'Department Representative', description: 'Represents CSE students in the department council.', candidates: [
          { name: 'Nikhil Gupta', department: 'Computer Science & Engineering', year: 4, manifesto: manifesto('more elective choices and earlier timetable announcements') },
          { name: 'Swathi Pillai', department: 'Computer Science & Engineering', year: 3, manifesto: manifesto('peer tutoring for core subjects and coding practice sessions') },
          { name: 'Teja Bhat', department: 'Computer Science & Engineering', year: 3, manifesto: manifesto('longer lab hours and better lab equipment') },
        ] },
        { title: 'Technical Club Lead', description: 'Runs hackathons and technical workshops.', candidates: [
          { name: 'Aditya Joshi', department: 'Computer Science & Engineering', year: 3, manifesto: manifesto('a monthly hackathon and alumni tech talks') },
          { name: 'Ishita Das', department: 'Computer Science & Engineering', year: 2, manifesto: manifesto('cloud and AI workshops with industry partners') },
        ] },
      ],
    });
    const cseVoters = allStudents.filter((s) => s.dept === 'CSE' && s.student_id !== '24CSE003' && rand() < 0.38);
    const cseBallots = await castSyntheticVotes(conn, cse, cseVoters, new Date(now.getTime() - 1 * DAY), new Date(now.getTime() - 60 * 1000));

    // 3) Scheduled election for hostel residents.
    await insertElection(conn, {
      title: 'Hostel Committee Elections 2027',
      description: 'Elect the hostel committee for the next academic year. Open to hostel residents only.',
      startsAt: new Date(now.getTime() + 10 * DAY), endsAt: new Date(now.getTime() + 12 * DAY),
      status: 'published', adminId,
      rules: [{ group: 'Hostel' }],
      positions: [
        { title: 'Mess Secretary', description: 'Oversees mess menu and food quality.', candidates: [
          { name: 'Ravi Kumar', department: 'Civil Engineering', year: 2, manifesto: manifesto('a rotating weekly menu chosen by student vote') },
          { name: 'Sravani Rao', department: 'Electrical & Electronics Engineering', year: 3, manifesto: manifesto('monthly hygiene audits of the mess') },
        ] },
        { title: 'Sports Secretary', description: 'Manages hostel sports facilities and tournaments.', candidates: [
          { name: 'Manoj Reddy', department: 'Mechanical Engineering', year: 3, manifesto: manifesto('an inter-hostel sports league') },
          { name: 'Yamini Naidu', department: 'Business Administration', year: 2, manifesto: manifesto('a new indoor games room') },
        ] },
      ],
    });

    // 4) Draft election, restricted to final-year students.
    await insertElection(conn, {
      title: 'Final-Year Placement Committee',
      description: 'Student coordinators who work with the placement office. Final-year students only.',
      startsAt: new Date(now.getTime() + 20 * DAY), endsAt: new Date(now.getTime() + 21 * DAY),
      status: 'draft', adminId,
      rules: [{ year: 4 }],
      positions: [
        { title: 'Placement Coordinator', description: 'Coordinates company visits and student registrations.', candidates: [
          { name: 'Bhavana Krishnan', department: 'Computer Science & Engineering', year: 4, manifesto: manifesto('mock interviews with alumni before every placement drive') },
          { name: 'Rakesh Sharma', department: 'Electronics & Communication Engineering', year: 4, manifesto: manifesto('more core-engineering companies on campus') },
        ] },
      ],
    });

    await conn.commit();
    return { departments: DEPARTMENTS.length, students: allStudents.length, elections: 4, councilBallots, cseBallots };
  } catch (err) {
    await conn.rollback();
    throw err;
  } finally {
    conn.release();
  }
}

module.exports = { seed };
