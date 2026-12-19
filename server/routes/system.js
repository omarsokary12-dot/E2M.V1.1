const express = require('express');
const { diagnostics, appConfig, geminiConfig, supabaseConfig } = require('../config');
const { rest, ApiError } = require('../supabase');
const { wrap } = require('../utils/async');
const { bad } = require('../validate');
const { requireSession } = require('../session');
const { LEVEL } = require('../db');

const router = express.Router();

router.get('/health', (req, res) => res.json(diagnostics()));

// Public, secret-free settings the UI needs.
router.get('/config', (req, res) => {
  res.json({ origin: appConfig().origin, aiEnabled: geminiConfig().configured, supabaseReady: supabaseConfig().configured });
});

const DOCS = ['terms', 'privacy', 'cookies', 'security', 'acceptable-use', 'dpa', 'ip', 'refunds', 'termination', 'contact'];
router.post('/legal/accept', requireSession, wrap(async (req, res) => {
  const doc = (req.body || {}).document;
  if (!DOCS.includes(doc)) throw bad('Unknown legal document.');
  await rest.insert(req.session.token, 'legal_acceptances', { user_id: req.session.user.id, document: doc, version: '2026-12' }, 'id');
  res.json({ ok: true, accepted: doc });
}));

module.exports = { router, DOCS };
