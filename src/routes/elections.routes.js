const express = require('express');
const { pool } = require('../db');
const { requireAuth, requireRole } = require('../middleware/auth');
const elections = require('../services/election.service');
const votes = require('../services/vote.service');
const results = require('../services/results.service');
const v = require('../utils/validate');

const router = express.Router();
const wrap = (fn) => (req, res, next) => Promise.resolve(fn(req, res, next)).catch(next);

router.use(requireAuth);

// Elections the logged-in student is eligible for.
router.get('/', requireRole('student'), wrap(async (req, res) => {
  res.json(await elections.listForStudent(req.user));
}));

router.get('/:id', wrap(async (req, res) => {
  const id = v.id(req.params.id);
  const election = await elections.getElection(pool, id);
  await elections.assertCanView(req.user, election);
  const detail = await elections.getElectionDetail(id);
  let ballot = null;
  if (req.user.role === 'student') {
    const [rows] = await pool.query('SELECT receipt_code, cast_at FROM ballots WHERE election_id = ? AND voter_id = ?', [id, req.user.id]);
    if (rows.length) ballot = { receiptCode: rows[0].receipt_code, castAt: new Date(rows[0].cast_at).toISOString() };
  }
  res.json({ ...detail, ballot });
}));

router.post('/:id/vote', requireRole('student'), wrap(async (req, res) => {
  const id = v.id(req.params.id);
  const receipt = await votes.castVote(req.user, id, req.body && req.body.selections);
  res.status(201).json(receipt);
}));

router.get('/:id/stats', wrap(async (req, res) => {
  const id = v.id(req.params.id);
  await elections.assertCanView(req.user, await elections.getElection(pool, id));
  res.json(await results.getStats(id));
}));

router.get('/:id/results', wrap(async (req, res) => {
  const id = v.id(req.params.id);
  await elections.assertCanView(req.user, await elections.getElection(pool, id));
  res.json(await results.getResults(id));
}));

router.get('/:id/report.csv', wrap(async (req, res) => {
  const id = v.id(req.params.id);
  await elections.assertCanView(req.user, await elections.getElection(pool, id));
  const data = await results.getResults(id);
  const slug = data.election.title.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
  res.setHeader('Content-Type', 'text/csv; charset=utf-8');
  res.setHeader('Content-Disposition', `attachment; filename="${slug || 'election'}-results.csv"`);
  res.send('﻿' + results.toCsv(data));
}));

module.exports = router;
