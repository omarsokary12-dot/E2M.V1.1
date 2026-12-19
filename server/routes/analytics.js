const express = require('express');
const { rest, ApiError } = require('../supabase');
const { requireSession } = require('../session');
const { requireWorkspace, requirePerm } = require('../middleware/workspace');
const { wrap } = require('../utils/async');
const { bad, isUuid } = require('../validate');
const { peopleMap, can } = require('../db');
const { toCsv } = require('../csv');

const router = express.Router();
router.use(requireSession, requireWorkspace);

const RANGES = { '7d': 7, '30d': 30, '90d': 90, all: null };
const isoDay = (d) => d.toISOString().slice(0, 10);

// Every number here is computed from rows the caller can read (RLS). Employees see only their own tasks.
router.get('/', wrap(async (req, res) => {
  const range = req.query.range || '30d';
  if (!(range in RANGES)) throw bad('Choose a valid date range.');
  const days = RANGES[range];
  const since = days ? new Date(Date.now() - days * 86400000).toISOString() : '1970-01-01T00:00:00Z';
  let q = `tasks?select=id,title,status,priority,department_id,due_date,created_at,completed_at&workspace_id=eq.${req.workspaceId}&created_at=gte.${encodeURIComponent(since)}&limit=5000`;
  if (req.query.department) {
    if (!isUuid(req.query.department)) throw bad('Invalid department.');
    q += `&department_id=eq.${req.query.department}`;
  }
  if (req.query.priority) q += `&priority=eq.${encodeURIComponent(req.query.priority)}`;
  const tasks = await rest.get(req.session.token, q);
  const ids = tasks.map((t) => t.id);
  const assignees = ids.length ? await rest.get(req.session.token, `task_assignees?select=task_id,user_id,status,submitted_at&task_id=in.(${ids.join(',')})`) : [];
  const people = await peopleMap(req);
  const today = isoDay(new Date());

  const statusCounts = { assigned: 0, in_progress: 0, blocked: 0, submitted_for_review: 0, changes_requested: 0, approved: 0, completed: 0 };
  const priorityCounts = { low: 0, normal: 0, high: 0, urgent: 0 };
  let overdue = 0;
  for (const t of tasks) {
    statusCounts[t.status] = (statusCounts[t.status] || 0) + 1;
    priorityCounts[t.priority] = (priorityCounts[t.priority] || 0) + 1;
    if (t.due_date && t.due_date < today && !['completed', 'approved'].includes(t.status)) overdue += 1;
  }

  // Daily completions over the range (or the last 30 days for "all time").
  const trendDays = days || 30;
  const trend = [];
  const byDay = {};
  for (const t of tasks) if (t.completed_at) byDay[isoDay(new Date(t.completed_at))] = (byDay[isoDay(new Date(t.completed_at))] || 0) + 1;
  for (let i = trendDays - 1; i >= 0; i--) {
    const day = isoDay(new Date(Date.now() - i * 86400000));
    trend.push({ day, completed: byDay[day] || 0 });
  }

  // Workload: active assignments per person (visible to the caller only).
  const load = {};
  for (const a of assignees) {
    if (['completed', 'approved'].includes(a.status)) continue;
    const name = people[a.user_id] ? people[a.user_id].full_name : 'Former member';
    load[name] = (load[name] || 0) + 1;
  }
  const workload = Object.entries(load).map(([name, active]) => ({ name, active })).sort((x, y) => y.active - x.active).slice(0, 15);

  const reviewQueue = assignees.filter((a) => a.status === 'submitted_for_review').length;
  const scope = can(req.ctx, 'analytics', 'view') ? 'workspace' : 'own';
  res.json({
    range, scope, total: tasks.length, overdue, completionRate: tasks.length ? Math.round((statusCounts.completed / tasks.length) * 100) : 0,
    statusCounts, priorityCounts, trend, workload, reviewQueue,
  });
}));

router.get('/departments', requirePerm('analytics', 'view'), wrap(async (req, res) => {
  const depts = await rest.get(req.session.token, `departments?select=id,name&workspace_id=eq.${req.workspaceId}`);
  const tasks = await rest.get(req.session.token, `tasks?select=id,department_id,status,due_date&workspace_id=eq.${req.workspaceId}&limit=5000`);
  const today = isoDay(new Date());
  const rows = depts.map((d) => {
    const mine = tasks.filter((t) => t.department_id === d.id);
    return {
      id: d.id, name: d.name, total: mine.length,
      open: mine.filter((t) => !['completed', 'approved'].includes(t.status)).length,
      overdue: mine.filter((t) => t.due_date && t.due_date < today && !['completed', 'approved'].includes(t.status)).length,
    };
  });
  res.json(rows);
}));

// CSV export: requires the reports permission. Rows are whatever the caller can read.
router.get('/export/tasks.csv', requirePerm('reports', 'view'), wrap(async (req, res) => {
  const tasks = await rest.get(req.session.token, `tasks?select=id,title,status,priority,due_date,created_at,completed_at,department_id&workspace_id=eq.${req.workspaceId}&order=created_at.desc&limit=5000`);
  const ids = tasks.map((t) => t.id);
  const assignees = ids.length ? await rest.get(req.session.token, `task_assignees?select=task_id,user_id&task_id=in.(${ids.join(',')})`) : [];
  const people = await peopleMap(req);
  const depts = Object.fromEntries((await rest.get(req.session.token, `departments?select=id,name&workspace_id=eq.${req.workspaceId}`)).map((d) => [d.id, d.name]));
  const rows = tasks.map((t) => ({
    task_id: t.id, title: t.title, status: t.status, priority: t.priority,
    department: depts[t.department_id] || '', due_date: t.due_date || '',
    assignees: assignees.filter((a) => a.task_id === t.id).map((a) => (people[a.user_id] ? people[a.user_id].full_name : 'Former member')).join('; '),
    created_at: t.created_at, completed_at: t.completed_at || '',
  }));
  const day = isoDay(new Date());
  res.set('Content-Type', 'text/csv; charset=utf-8');
  res.set('Content-Disposition', `attachment; filename="e2m-tasks-${day}.csv"`);
  res.send(toCsv(['task_id', 'title', 'status', 'priority', 'department', 'due_date', 'assignees', 'created_at', 'completed_at'], rows));
}));

module.exports = router;
