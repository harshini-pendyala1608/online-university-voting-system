-- Online University Voting System: database schema
-- Compatible with MySQL 8.0+ and MariaDB 10.6+.
-- All DATETIME values are stored in UTC by the application.

SET FOREIGN_KEY_CHECKS = 0;
DROP TABLE IF EXISTS audit_log;
DROP TABLE IF EXISTS votes;
DROP TABLE IF EXISTS ballots;
DROP TABLE IF EXISTS election_eligibility;
DROP TABLE IF EXISTS candidates;
DROP TABLE IF EXISTS positions;
DROP TABLE IF EXISTS elections;
DROP TABLE IF EXISTS users;
DROP TABLE IF EXISTS departments;
SET FOREIGN_KEY_CHECKS = 1;

CREATE TABLE departments (
  id          INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  code        VARCHAR(10)  NOT NULL UNIQUE,
  name        VARCHAR(100) NOT NULL
) ENGINE=InnoDB;

CREATE TABLE users (
  id             INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  role           ENUM('student','admin') NOT NULL DEFAULT 'student',
  student_id     VARCHAR(20)  NULL UNIQUE,          -- university-issued ID, NULL for admins
  email          VARCHAR(150) NOT NULL UNIQUE,
  full_name      VARCHAR(100) NOT NULL,
  password_hash  VARCHAR(100) NOT NULL,             -- bcrypt hash, never plain text
  department_id  INT UNSIGNED NULL,
  year_of_study  TINYINT UNSIGNED NULL,
  student_group  VARCHAR(40)  NULL,                 -- e.g. 'Hostel', 'Day Scholar'
  is_active      BOOLEAN NOT NULL DEFAULT TRUE,
  created_at     DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT fk_users_department FOREIGN KEY (department_id) REFERENCES departments(id),
  CONSTRAINT chk_users_year CHECK (year_of_study IS NULL OR year_of_study BETWEEN 1 AND 5)
) ENGINE=InnoDB;

CREATE TABLE elections (
  id           INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  title        VARCHAR(150) NOT NULL,
  description  TEXT NULL,
  starts_at    DATETIME NOT NULL,
  ends_at      DATETIME NOT NULL,
  status       ENUM('draft','published','cancelled') NOT NULL DEFAULT 'draft',
  created_by   INT UNSIGNED NOT NULL,
  created_at   DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  published_at DATETIME NULL,
  CONSTRAINT fk_elections_creator FOREIGN KEY (created_by) REFERENCES users(id),
  CONSTRAINT chk_elections_window CHECK (ends_at > starts_at)
) ENGINE=InnoDB;

CREATE TABLE positions (
  id            INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  election_id   INT UNSIGNED NOT NULL,
  title         VARCHAR(100) NOT NULL,
  description   VARCHAR(255) NULL,
  display_order INT NOT NULL DEFAULT 0,
  CONSTRAINT fk_positions_election FOREIGN KEY (election_id) REFERENCES elections(id) ON DELETE CASCADE,
  UNIQUE KEY uq_position_title (election_id, title)
) ENGINE=InnoDB;

CREATE TABLE candidates (
  id            INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  position_id   INT UNSIGNED NOT NULL,
  full_name     VARCHAR(100) NOT NULL,
  department    VARCHAR(100) NULL,
  year_of_study TINYINT UNSIGNED NULL,
  manifesto     TEXT NULL,
  CONSTRAINT fk_candidates_position FOREIGN KEY (position_id) REFERENCES positions(id) ON DELETE CASCADE
) ENGINE=InnoDB;

-- Each row is one eligibility rule; NULL columns mean "any".
-- A student is eligible if they match at least one rule.
-- An election with no rules is open to every active student.
CREATE TABLE election_eligibility (
  id            INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  election_id   INT UNSIGNED NOT NULL,
  department_id INT UNSIGNED NULL,
  year_of_study TINYINT UNSIGNED NULL,
  student_group VARCHAR(40) NULL,
  CONSTRAINT fk_elig_election FOREIGN KEY (election_id) REFERENCES elections(id) ON DELETE CASCADE,
  CONSTRAINT fk_elig_department FOREIGN KEY (department_id) REFERENCES departments(id)
) ENGINE=InnoDB;

-- A ballot records THAT a student voted (participation), never WHAT they chose.
-- The unique key is the final guarantee of one vote per student per election,
-- including under concurrent submissions.
CREATE TABLE ballots (
  id           INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  election_id  INT UNSIGNED NOT NULL,
  voter_id     INT UNSIGNED NOT NULL,
  receipt_code CHAR(12) NOT NULL UNIQUE,
  cast_at      DATETIME NOT NULL,
  CONSTRAINT fk_ballots_election FOREIGN KEY (election_id) REFERENCES elections(id),
  CONSTRAINT fk_ballots_voter    FOREIGN KEY (voter_id)    REFERENCES users(id),
  UNIQUE KEY uq_one_ballot_per_voter (election_id, voter_id)
) ENGINE=InnoDB;

-- Individual selections. Deliberately NOT linked to the voter or ballot,
-- and carrying no timestamp, so choices cannot be traced back to a student.
CREATE TABLE votes (
  id           BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  election_id  INT UNSIGNED NOT NULL,
  position_id  INT UNSIGNED NOT NULL,
  candidate_id INT UNSIGNED NOT NULL,
  CONSTRAINT fk_votes_election  FOREIGN KEY (election_id)  REFERENCES elections(id),
  CONSTRAINT fk_votes_position  FOREIGN KEY (position_id)  REFERENCES positions(id),
  CONSTRAINT fk_votes_candidate FOREIGN KEY (candidate_id) REFERENCES candidates(id),
  KEY idx_votes_tally (election_id, position_id, candidate_id)
) ENGINE=InnoDB;

CREATE TABLE audit_log (
  id         BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  actor_id   INT UNSIGNED NULL,
  action     VARCHAR(60) NOT NULL,
  entity     VARCHAR(40) NULL,
  entity_id  INT UNSIGNED NULL,
  details    VARCHAR(500) NULL,
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  KEY idx_audit_created (created_at)
) ENGINE=InnoDB;

-- Database-level immutability: once written, ballots and votes cannot be
-- changed or removed by anyone using the application's database account.
CREATE TRIGGER trg_votes_no_update   BEFORE UPDATE ON votes   FOR EACH ROW SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'Votes are immutable';
CREATE TRIGGER trg_votes_no_delete   BEFORE DELETE ON votes   FOR EACH ROW SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'Votes are immutable';
CREATE TRIGGER trg_ballots_no_update BEFORE UPDATE ON ballots FOR EACH ROW SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'Ballots are immutable';
CREATE TRIGGER trg_ballots_no_delete BEFORE DELETE ON ballots FOR EACH ROW SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'Ballots are immutable';
