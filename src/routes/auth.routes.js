const express = require('express');
const rateLimit = require('express-rate-limit');
const config = require('../config');
const { pool } = require('../db');
const { requireAuth } = require('../middleware/auth');
const auth = require('../services/auth.service');

const router = express.Router();
const wrap = (fn) => (req, res, next) => Promise.resolve(fn(req, res, next)).catch(next);

const loginLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: config.loginRateLimit,
  standardHeaders: 'draft-7',
  legacyHeaders: false,
  skip: () => config.isTest,
  message: { error: 'Too many login attempts. Please wait 15 minutes and try again.', code: 'RATE_LIMITED' },
});

function startSession(req, userId) {
  // Regenerate the session id on login to prevent session fixation.
  return new Promise((resolve, reject) => {
    req.session.regenerate((err) => {
      if (err) return reject(err);
      req.session.userId = userId;
      req.session.save((e) => (e ? reject(e) : resolve()));
    });
  });
}

router.post('/register', loginLimiter, wrap(async (req, res) => {
  const id = await auth.registerStudent(req.body);
  await startSession(req, id);
  res.status(201).json({ id });
}));

router.post('/login', loginLimiter, wrap(async (req, res) => {
  const user = await auth.authenticate(req.body);
  await startSession(req, user.id);
  res.json({ role: user.role });
}));

router.post('/logout', (req, res, next) => {
  req.session.destroy((err) => {
    if (err) return next(err);
    res.clearCookie('ouvs.sid');
    res.json({ ok: true });
  });
});

router.get('/me', requireAuth, (req, res) => res.json(auth.publicUser(req.user)));

router.get('/meta', wrap(async (_req, res) => {
  const [departments] = await pool.query('SELECT id, code, name FROM departments ORDER BY name');
  res.json({ departments, studentGroups: auth.STUDENT_GROUPS });
}));

module.exports = router;
