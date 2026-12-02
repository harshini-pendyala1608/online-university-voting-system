const { pool } = require('../db');
const { unauthorized, forbidden } = require('../utils/errors');

/** Loads the logged-in user from the session on every request (fresh from DB, so deactivation takes effect immediately). */
async function loadUser(req, _res, next) {
  try {
    req.user = null;
    if (req.session && req.session.userId) {
      const [rows] = await pool.query(
        `SELECT u.id, u.role, u.student_id, u.email, u.full_name, u.department_id,
                d.name AS department_name, u.year_of_study, u.student_group, u.is_active
           FROM users u LEFT JOIN departments d ON d.id = u.department_id
          WHERE u.id = ?`,
        [req.session.userId]
      );
      if (rows.length && rows[0].is_active) req.user = rows[0];
    }
    next();
  } catch (err) {
    next(err);
  }
}

function requireAuth(req, _res, next) {
  if (!req.user) return next(unauthorized());
  next();
}

function requireRole(...roles) {
  return (req, _res, next) => {
    if (!req.user) return next(unauthorized());
    if (!roles.includes(req.user.role)) return next(forbidden());
    next();
  };
}

module.exports = { loadUser, requireAuth, requireRole };
