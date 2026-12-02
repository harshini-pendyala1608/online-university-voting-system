# Online University Voting System

A secure web platform for running student elections: officers create elections and decide who may vote, students vote once from any device, and results are published automatically the moment voting closes.

Built with **Node.js, Express, MySQL and vanilla JavaScript (HTML, CSS, JS)**.

![Student ballot](docs/screenshots/03-ballot.png)

---

## Contents

1. [Problem statement and objectives](#problem-statement-and-objectives)
2. [Key features](#key-features)
3. [Technology stack](#technology-stack)
4. [System architecture](#system-architecture)
5. [Screenshots](#screenshots)
6. [Database schema](#database-schema)
7. [How vote integrity is guaranteed](#how-vote-integrity-is-guaranteed)
8. [Getting started](#getting-started)
9. [Demo accounts](#demo-accounts)
10. [Running the tests](#running-the-tests)
11. [Load test](#load-test)
12. [API reference](#api-reference)
13. [Deployment](#deployment)
14. [Project background](#project-background)
15. [Future enhancements](#future-enhancements)

---

## Problem statement and objectives

Paper-based student elections are slow to count, hard to audit and easy to dispute. Simple online forms fix the speed problem but create new ones: a student can submit twice, an administrator can quietly edit a row, and choices can be traced back to the voter.

**Objectives**

- Let every eligible student vote **exactly once** per election, even if they click Submit repeatedly or from two devices at the same time.
- Keep each student's choices **secret**: the system records *that* a student voted, never *who they voted for*.
- Make submitted votes **unchangeable by anyone**, including election officers.
- Support many elections over time, each with its own positions, candidates and eligibility rules (department, year, student group).
- Publish results **within seconds of voting closing**, with turnout statistics and a downloadable report.

## Key features

| Area | What it does |
|---|---|
| **Accounts and access** | Student self-registration with unique student ID and email; bcrypt-hashed passwords; server-side sessions stored in MySQL; separate **student** and **election officer (admin)** roles enforced on every API route; login rate limiting; session regeneration on login. |
| **Election management** | Officers create draft elections, add positions and candidates with manifestos, set the voting window, and define eligibility rules. Publishing runs validation (positions, candidates, eligible voters, future end time) and then **locks the ballot**. Elections can be cancelled before they close. |
| **Eligibility** | Rules combine department, year of study and student group (for example "CSE, year 4" or "Hostel residents"). A student is eligible if they match any rule; no rules means all students. Ineligible students cannot see or vote in the election. |
| **Voting** | Candidate cards with profiles, one choice per position, a review screen and a final confirmation. Incomplete or tampered ballots are rejected server-side. Each voter gets a receipt code that proves participation without revealing choices. |
| **Results dashboard** | Live turnout (overall, by department and per hour) while voting is open; candidate-wise counts, vote shares, winners and ties after it closes; Chart.js visualisations; CSV export and a print-ready report. |
| **Audit trail** | Officer actions (create, publish, cancel, edit) are logged. Votes are never logged with the voter's identity. |

## Technology stack

| Layer | Technology |
|---|---|
| Front end | HTML5, CSS3 (custom design system, responsive), vanilla JavaScript, Chart.js |
| Back end | Node.js 18+, Express 4, express-session, helmet (security headers and Content Security Policy), express-rate-limit |
| Database | MySQL 8 (also tested on MariaDB 10.11), mysql2 driver, express-mysql-session |
| Security | bcryptjs password hashing, httpOnly SameSite=Strict cookies, parameterised SQL everywhere, database triggers for immutability |
| Testing | Jest, Supertest (integration tests against a real MySQL database) |
| CI | GitHub Actions with a MySQL 8 service container |

## System architecture

```mermaid
flowchart LR
  subgraph Browser
    UI["HTML / CSS / vanilla JS pages<br/>login, ballot, results, admin"]
  end
  subgraph Server["Node.js + Express"]
    MW["Middleware<br/>helmet, sessions, rate limit, auth + roles"]
    R["Routes<br/>/api/auth, /api/elections, /api/admin"]
    S["Services<br/>auth, election, vote, results, admin"]
  end
  DB[("MySQL<br/>users, elections, positions,<br/>candidates, eligibility,<br/>ballots, votes, audit_log,<br/>sessions")]
  UI -- "JSON over HTTPS<br/>(session cookie)" --> MW --> R --> S
  S -- "parameterised SQL,<br/>transactions" --> DB
```

Static image: [docs/architecture.png](docs/architecture.png)

The code follows a simple layered structure: **routes** handle HTTP, **services** hold the business rules, and **db.js** provides the connection pool and a transaction helper.

```
online-university-voting-system/
├── db/
│   ├── schema.sql          # tables, keys, constraints, immutability triggers
│   └── seed.js             # synthetic demo data
├── public/                 # static front end (no build step)
│   ├── css/styles.css      # design system
│   ├── js/                 # one script per page + shared helpers
│   └── *.html
├── scripts/
│   ├── setup-db.js         # create database, apply schema, seed
│   └── load-test.js        # 5,000-voter benchmark
├── src/
│   ├── app.js              # Express app factory
│   ├── server.js           # entry point
│   ├── config.js           # environment configuration
│   ├── db.js               # pool, transactions, audit helper
│   ├── middleware/auth.js  # session user, requireAuth, requireRole
│   ├── routes/             # auth, elections (student), admin
│   ├── services/           # business logic
│   └── utils/              # validation and error types
├── tests/                  # Jest + Supertest suites
└── docs/screenshots/
```

## Screenshots

| | |
|---|---|
| **Login** ![](docs/screenshots/01-login.png) | **Student dashboard** ![](docs/screenshots/02-student-dashboard.png) |
| **Ballot** ![](docs/screenshots/03-ballot.png) | **Review before submitting** ![](docs/screenshots/04-review-vote.png) |
| **Vote receipt** ![](docs/screenshots/05-vote-receipt.png) | **Results** ![](docs/screenshots/06-results.png) |
| **Officer dashboard** ![](docs/screenshots/07-admin-dashboard.png) | **Ballot setup (draft)** ![](docs/screenshots/08-admin-ballot-setup.png) |
| **Eligibility rules** ![](docs/screenshots/09-admin-eligibility.png) | **Live turnout** ![](docs/screenshots/10-admin-live-turnout.png) |
| **Mobile** ![](docs/screenshots/11-mobile-ballot.png) | |

## Database schema

```mermaid
erDiagram
  departments ||--o{ users : "has"
  users ||--o{ elections : "creates (admin)"
  elections ||--o{ positions : "has"
  positions ||--o{ candidates : "has"
  elections ||--o{ election_eligibility : "restricted by"
  departments ||--o{ election_eligibility : "used in"
  elections ||--o{ ballots : "participation"
  users ||--o{ ballots : "casts"
  elections ||--o{ votes : "choices"
  positions ||--o{ votes : ""
  candidates ||--o{ votes : ""

  users {
    int id PK
    enum role
    varchar student_id UK
    varchar email UK
    varchar password_hash
    int department_id FK
    tinyint year_of_study
    varchar student_group
    bool is_active
  }
  elections {
    int id PK
    varchar title
    datetime starts_at
    datetime ends_at
    enum status
    int created_by FK
  }
  positions {
    int id PK
    int election_id FK
    varchar title
    int display_order
  }
  candidates {
    int id PK
    int position_id FK
    varchar full_name
    text manifesto
  }
  election_eligibility {
    int id PK
    int election_id FK
    int department_id FK
    tinyint year_of_study
    varchar student_group
  }
  ballots {
    int id PK
    int election_id FK
    int voter_id FK
    char receipt_code UK
    datetime cast_at
  }
  votes {
    bigint id PK
    int election_id FK
    int position_id FK
    int candidate_id FK
  }
```

Static image: [docs/er-diagram.png](docs/er-diagram.png)

Key design decisions:

- **`ballots` and `votes` are separate tables.** `ballots` has `UNIQUE (election_id, voter_id)` and records participation. `votes` holds the choices and has **no voter column and no timestamp**, so choices cannot be linked back to a student.
- **Election phase is derived, not stored.** `draft`, `scheduled`, `open`, `closed` and `cancelled` are computed from `status` and the voting window, so there is no background job that can fail to "open" an election.
- **Many elections over time.** Every table hangs off `election_id`, and eligibility rules are rows, not columns.

Full DDL: [`db/schema.sql`](db/schema.sql).

## How vote integrity is guaranteed

| Threat | Defence |
|---|---|
| Student submits twice, or from two tabs at once | The ballot is written inside a transaction. `UNIQUE (election_id, voter_id)` on `ballots` makes the database reject the second insert, and the whole transaction rolls back. Tested with 10 simultaneous submissions: exactly one succeeds. |
| Partially filled or tampered ballot | `validateBallot()` checks every position has exactly one valid candidate from that position. Unknown positions or wrong candidates are rejected before anything is written. |
| Votes edited or deleted after submission | There is no API to change votes, and MySQL **triggers** (`BEFORE UPDATE/DELETE ON votes` and `ballots`) raise an error for any change, even from direct SQL using the application's account. |
| Officer peeks at early results | Candidate counts are only returned once the election phase is `closed`, for everyone including admins. Only turnout is visible while voting is open. |
| Ineligible student votes | Eligibility is checked inside the vote transaction with the same SQL used for turnout counts (one source of truth). |
| Session hijacking or CSRF | httpOnly, `SameSite=Strict` cookies; session id regenerated at login; Content Security Policy blocks inline scripts; all output is HTML-escaped. |
| Credential guessing | bcrypt hashing, login rate limiting, and the same error message and timing for unknown users and wrong passwords. |

## Getting started

### Prerequisites

- **Node.js 18 or newer** (`node -v`)
- **MySQL 8.0+** (or MariaDB 10.6+) running locally
- Git

### 1. Clone and install

```bash
git clone https://github.com/<your-username>/online-university-voting-system.git
cd online-university-voting-system
npm install
```

### 2. Create a database user

Log in to MySQL as root and create a dedicated user (choose your own password):

```sql
CREATE USER 'voting_app'@'localhost' IDENTIFIED BY 'choose-a-strong-password';
GRANT ALL PRIVILEGES ON university_voting.* TO 'voting_app'@'localhost';
GRANT ALL PRIVILEGES ON university_voting_test.* TO 'voting_app'@'localhost';
GRANT ALL PRIVILEGES ON university_voting_loadtest.* TO 'voting_app'@'localhost';
FLUSH PRIVILEGES;
```

> If schema setup fails with error **1419** (creating triggers with binary logging on), run `SET GLOBAL log_bin_trust_function_creators = 1;` as root, or run the setup once with the root account.

### 3. Configure environment variables

```bash
cp .env.example .env
```

Edit `.env`:

| Variable | Purpose |
|---|---|
| `DB_HOST`, `DB_PORT` | MySQL server location |
| `DB_USER`, `DB_PASSWORD` | The user created above |
| `DB_NAME` | Database name (created automatically) |
| `SESSION_SECRET` | Long random string. Generate with `node -e "console.log(require('crypto').randomBytes(32).toString('hex'))"` |
| `BCRYPT_ROUNDS` | Password hashing cost (12 recommended) |
| `SEED_ADMIN_PASSWORD`, `SEED_STUDENT_PASSWORD` | Passwords for the demo accounts |

### 4. Create the schema and demo data

```bash
npm run db:setup
```

This creates the database, applies `db/schema.sql` and loads synthetic demo data: 6 departments, 480 students and 4 elections (one closed with results, one open, one scheduled, one draft). Use `npm run db:schema` for an empty database instead.

> Re-running setup **drops and recreates all tables**.

### 5. Start the app

```bash
npm start          # or: npm run dev  (auto-restarts on file changes)
```

Open **http://localhost:3000**.

## Demo accounts

All demo data is synthetic. Passwords come from `SEED_ADMIN_PASSWORD` and `SEED_STUDENT_PASSWORD` in your `.env` (defaults shown).

| Role | Log in with | Password | What to try |
|---|---|---|---|
| Election officer | `admin@university.edu` | `Admin@12345` | Open the draft "Final-Year Placement Committee", add a candidate, publish it; watch live turnout on the open election |
| Student (CSE, year 3, hostel) | `24CSE003` | `Student@123` | Vote in the open CSE election, try to vote again, view council results |
| Any other student | e.g. `26CSE001`, `25ECE002`, `23ME004` | `Student@123` | Different departments and years see different elections |

Student IDs follow the pattern `<admission year><department code><number>`, for example `24CSE003`.

## Running the tests

Tests run against a separate database, `university_voting_test`, which they create and reset automatically. Make sure your `.env` database user can create it (see step 2).

```bash
npm test
```

**46 tests across 4 suites:**

| Suite | Covers |
|---|---|
| `unit.test.js` | Election phase calculation, ballot validation, CSV formula-injection protection |
| `auth.test.js` | Registration validation, duplicate accounts, password hashing, login by ID or email, identical errors for unknown users, deactivated accounts, logout, cookie flags, role-based access |
| `voting.test.js` | Successful vote and receipt, double voting, **10 concurrent submissions**, incomplete and tampered ballots with rollback, voting window, drafts hidden, eligibility rules (AND within a rule, OR across rules), results hidden until close, correct counts, ties, CSV report, **database triggers block UPDATE/DELETE**, votes table has no voter column |
| `admin.test.js` | Full create-to-vote flow, date validation, publish checks, ballot locking after publish, duplicates, cancelling, deleting drafts, audit trail |

## Load test

`npm run loadtest` creates a separate `<DB_NAME>_loadtest` database with **5,000 synthetic voters** and an election with 4 positions, casts every ballot through the same transactional `castVote()` code the API uses (50 at a time), then times the results tally.

Sample run on a development container (MariaDB 10.11, default settings):

```
Ballots recorded:      5000 of 5000 (failures: 0)
Total time:            3.10 s
Throughput:            1613 ballots/second
Latency per ballot:    median 26.6 ms, p95 60.4 ms, max 123.5 ms
Results tally time:    52 ms
```

These figures measure this implementation on one machine, not a production deployment. Your numbers will vary with hardware and MySQL configuration. Run `npm run loadtest -- 10000 100` to try 10,000 voters with 100 concurrent workers.

## API reference

All endpoints return JSON. Errors have the shape `{ "error": "Readable message", "code": "MACHINE_CODE" }`.

| Method | Endpoint | Role | Purpose |
|---|---|---|---|
| POST | `/api/auth/register` | public | Register a student and start a session |
| POST | `/api/auth/login` | public | Log in with student ID or email |
| POST | `/api/auth/logout` | any | End the session |
| GET | `/api/auth/me` | any | Current user |
| GET | `/api/auth/meta` | public | Departments and student groups |
| GET | `/api/elections` | student | Elections the student is eligible for |
| GET | `/api/elections/:id` | student, admin | Election with positions, candidates and the student's receipt |
| POST | `/api/elections/:id/vote` | student | Cast a ballot: `{ "selections": { "<positionId>": <candidateId> } }` |
| GET | `/api/elections/:id/stats` | student, admin | Turnout overall, by department and per hour |
| GET | `/api/elections/:id/results` | student, admin | Candidate counts (closed elections only) |
| GET | `/api/elections/:id/report.csv` | student, admin | Results report as CSV |
| GET | `/api/admin/overview` | admin | Dashboard counters |
| GET, POST | `/api/admin/elections` | admin | List or create elections |
| GET, PUT, DELETE | `/api/admin/elections/:id` | admin | Read, edit or delete a draft |
| POST | `/api/admin/elections/:id/publish` | admin | Validate and publish (locks the ballot) |
| POST | `/api/admin/elections/:id/cancel` | admin | Cancel before close |
| POST | `/api/admin/elections/:id/positions` | admin | Add a position |
| DELETE | `/api/admin/positions/:id` | admin | Remove a position |
| POST | `/api/admin/positions/:id/candidates` | admin | Add a candidate |
| DELETE | `/api/admin/candidates/:id` | admin | Remove a candidate |
| POST | `/api/admin/elections/:id/eligibility` | admin | Add an eligibility rule |
| DELETE | `/api/admin/eligibility/:id` | admin | Remove a rule |
| GET | `/api/admin/audit` | admin | Recent officer activity |

## Deployment

The app is **not currently deployed**. It needs a Node.js host plus a MySQL database. One free-tier option:

1. Create a MySQL database on a provider such as Aiven, Railway or Clever Cloud and note the connection details.
2. Create a Web Service on Render (or Railway) from this repository with build command `npm ci` and start command `npm start`.
3. Set the environment variables from `.env.example`, with `NODE_ENV=production` and a strong `SESSION_SECRET`.
4. Run `npm run db:setup` once against the hosted database (from your machine with the hosted credentials in `.env`, or from the host's shell).

In production the session cookie is marked `Secure`, so the site must be served over HTTPS (Render and Railway do this automatically).

## Project background

The first version of this system was a college project at KL University, built with HTML, CSS, JavaScript and MySQL, and used to run student elections there.

This repository is a **rebuilt and extended portfolio version**, written from scratch. The following are new in this version and were not part of the original: role-based access with server-side sessions, eligibility rules, transactional one-vote enforcement with database triggers, anonymous vote storage, the results dashboard with charts and CSV/print reports, the audit log, the automated test suite, CI and the load-test script. All data in this repository is synthetic.

## Future enhancements

- Email verification at registration and password reset by email
- Ranked-choice and multi-seat positions
- Officer accounts with separate "creator" and "approver" roles (two-person publish)
- Public, verifiable receipt check page
- Candidate photos with image upload and moderation
- Docker Compose file for one-command local setup

## License

[MIT](LICENSE)
