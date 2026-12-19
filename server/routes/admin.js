'use strict';

const express = require('express');
const { requireSession } = require('../session');
const { platformAdminConfig, diagnostics } = require('../config');
const { countService } = require('../supabase');
const { wrap } = require('../utils/async');
const { isPlatformAdmin } = require('../admin-access');

const router = express.Router();
const TABLES = Object.freeze({
  users: 'profiles',
  workspaces: 'workspaces',
  memberships: 'workspace_members',
  tasks: 'tasks',
  messages: 'messages',
  notifications: 'notifications',
  auditEvents: 'audit_logs',
});

function requireAdmin(req, res, next) {
  if (!isPlatformAdmin(req.session, platformAdminConfig().userId)) {
    return res.status(404).json({ error: 'Not found.' });
  }
  return next();
}

router.get('/overview', requireSession, requireAdmin, wrap(async (req, res) => {
  const entries = await Promise.all(Object.entries(TABLES).map(async ([key, table]) => {
    try {
      return [key, { count: await countService(table), available: true }];
    } catch {
      // A missing migration or unavailable Supabase table is shown as unavailable, never as zero.
      return [key, { count: null, available: false }];
    }
  }));
  const system = diagnostics();
  res.json({
    ok: true,
    generatedAt: new Date().toISOString(),
    services: {
      application: 'online',
      supabase: system.supabase.configured ? 'configured' : 'not_configured',
      gemini: system.gemini.configured ? 'configured' : 'not_configured',
    },
    database: Object.fromEntries(entries),
    security: {
      adminAccess: 'restricted_to_configured_user_id',
      rateLimitMode: process.env.E2M_RATE_LIMIT_MODE || 'development_default',
      secretsExposedToBrowser: false,
    },
  });
}));

module.exports = { router, requireAdmin };
