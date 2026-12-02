const express = require('express');
const { requireRole } = require('../middleware/auth');
const admin = require('../services/admin.service');
const elections = require('../services/election.service');
const v = require('../utils/validate');

const router = express.Router();
const wrap = (fn) => (req, res, next) => Promise.resolve(fn(req, res, next)).catch(next);

router.use(requireRole('admin'));

router.get('/overview', wrap(async (_req, res) => res.json(await admin.overview())));
router.get('/audit', wrap(async (_req, res) => res.json(await admin.recentAudit())));

router.get('/elections', wrap(async (_req, res) => res.json(await admin.listElections())));
router.post('/elections', wrap(async (req, res) => {
  const id = await admin.createElection(req.user, req.body);
  res.status(201).json({ id });
}));
router.get('/elections/:id', wrap(async (req, res) => res.json(await elections.getElectionDetail(v.id(req.params.id)))));
router.put('/elections/:id', wrap(async (req, res) => {
  await admin.updateElection(req.user, v.id(req.params.id), req.body);
  res.json({ ok: true });
}));
router.delete('/elections/:id', wrap(async (req, res) => {
  await admin.deleteElection(req.user, v.id(req.params.id));
  res.json({ ok: true });
}));
router.post('/elections/:id/publish', wrap(async (req, res) => {
  await admin.publishElection(req.user, v.id(req.params.id));
  res.json({ ok: true });
}));
router.post('/elections/:id/cancel', wrap(async (req, res) => {
  await admin.cancelElection(req.user, v.id(req.params.id));
  res.json({ ok: true });
}));

router.post('/elections/:id/positions', wrap(async (req, res) => {
  const id = await admin.addPosition(req.user, v.id(req.params.id), req.body);
  res.status(201).json({ id });
}));
router.delete('/positions/:id', wrap(async (req, res) => {
  await admin.deletePosition(req.user, v.id(req.params.id));
  res.json({ ok: true });
}));

router.post('/positions/:id/candidates', wrap(async (req, res) => {
  const id = await admin.addCandidate(req.user, v.id(req.params.id), req.body);
  res.status(201).json({ id });
}));
router.delete('/candidates/:id', wrap(async (req, res) => {
  await admin.deleteCandidate(req.user, v.id(req.params.id));
  res.json({ ok: true });
}));

router.post('/elections/:id/eligibility', wrap(async (req, res) => {
  const id = await admin.addEligibilityRule(req.user, v.id(req.params.id), req.body);
  res.status(201).json({ id });
}));
router.delete('/eligibility/:id', wrap(async (req, res) => {
  await admin.deleteEligibilityRule(req.user, v.id(req.params.id));
  res.json({ ok: true });
}));

module.exports = router;
