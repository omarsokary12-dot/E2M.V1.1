/*
 * Reports. All numbers come from the API.
 *   GET /analytics?range&department&priority  (any member; scope computed by server)
 *   GET /analytics/departments                (analytics:view)
 *   GET /tasks?limit=100                      (RLS-limited; used for the overdue list)
 *   GET /api/analytics/export/tasks.csv       (reports:view). Exports ALL visible tasks; it does not apply the filters on this page.
 * Client-side CSV downloads use only the rows currently shown, and formulas are neutralised.
 */
(function () {
  'use strict';
  const F = window.E2MFeatures;
  const { api, esc, pick } = F;
  const RANGES = { '7d': 'Last 7 days', '30d': 'Last 30 days', '90d': 'Last 90 days', all: 'All time' };
  const STATUS = { assigned: 'Assigned', in_progress: 'In progress', blocked: 'Blocked', submitted_for_review: 'In review', changes_requested: 'Changes requested', approved: 'Approved', completed: 'Completed' };
  const PRIORITY = { low: 'Low', normal: 'Normal', high: 'High', urgent: 'Urgent' };
  const CLOSED = ['completed', 'approved'];
  const fmtDate = (d) => (d ? new Date(d.length === 10 ? d + 'T00:00:00' : d).toLocaleDateString(undefined, { day: 'numeric', month: 'short', year: 'numeric' }) : '—');
  const pct = (n, t) => (t ? Math.round((n / t) * 100) : 0);
  const csvCell = (v) => { let s = v == null ? '' : String(v); if (/^[=+\-@\t\r]/.test(s)) s = "'" + s; return '"' + s.replace(/"/g, '""') + '"'; };
  const toCsv = (headers, rows) => [headers.join(','), ...rows.map((r) => r.map(csvCell).join(','))].join('\r\n');
  function download(name, text) {
    const url = URL.createObjectURL(new Blob(['\ufeff' + text], { type: 'text/csv;charset=utf-8' }));
    const a = Object.assign(document.createElement('a'), { href: url, download: name });
    document.body.appendChild(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1500);
  }

  function mount(container, options = {}) {
    const ctx = { canExport: !!options.canExport, canAnalytics: !!options.canAnalytics, departments: [] };
    const st = { range: '30d', department: '', priority: '', analytics: null, deptRows: null, deptError: null, overdue: [], overdueError: null, analyticsError: null, shown: { overdue: [] } };

    container.classList.add('feat-reports');
    container.innerHTML = `
      <div class="feat-toolbar">
        <div class="feat-filters">
          <label>Range <select data-f="range">${Object.entries(RANGES).map(([k, v]) => `<option value="${k}"${k === '30d' ? ' selected' : ''}>${esc(v)}</option>`).join('')}</select></label>
          <label>Department <select data-f="department"><option value="">All departments</option></select></label>
          <label>Priority <select data-f="priority"><option value="">All priorities</option>${Object.entries(PRIORITY).map(([k, v]) => `<option value="${k}">${esc(v)}</option>`).join('')}</select></label>
        </div>
        <div class="feat-actions">
          <button type="button" class="feat-btn" data-act="print">Print</button>
          <button type="button" class="feat-btn" data-act="csv-overdue">Download overdue list (CSV)</button>
          ${ctx.canExport ? '<button type="button" class="feat-btn feat-btn--primary" data-act="csv-all">Download all visible tasks (CSV)</button>' : ''}
        </div>
      </div>
      <div class="feat-notice" data-notice role="status" aria-live="polite"></div>
      <div class="feat-reports-grid" data-grid aria-live="polite"></div>`;
    const grid = container.querySelector('[data-grid]');

    async function load() {
      grid.innerHTML = '<div class="feat-skeleton" aria-busy="true"><span></span><span></span><span></span></div>';
      const q = new URLSearchParams({ range: st.range });
      if (st.department) q.set('department', st.department);
      if (st.priority) q.set('priority', st.priority);
      const [a, t, d, deps] = await Promise.allSettled([
        api.get('/analytics?' + q),
        api.get('/tasks?limit=100'),
        ctx.canAnalytics ? api.get('/analytics/departments') : Promise.reject(new Error('Department figures need analytics access.')),
        api.get('/workspace/departments'),
      ]);
      st.analytics = a.status === 'fulfilled' ? a.value.data : null;
      st.analyticsError = a.status === 'rejected' ? a.reason.message : null;
      st.overdue = t.status === 'fulfilled'
        ? pick(t.value.data, 'tasks').filter((x) => x.due_date && !CLOSED.includes(x.status) && x.due_date < new Date().toISOString().slice(0, 10)
            && (!st.department || x.department_id === st.department) && (!st.priority || x.priority === st.priority))
        : [];
      st.overdueError = t.status === 'rejected' ? t.reason.message : null;
      st.deptRows = d.status === 'fulfilled' ? pick(d.value.data, 'departments') : null;
      st.deptError = d.status === 'rejected' ? d.reason.message : null;
      if (deps.status === 'fulfilled') {
        ctx.departments = pick(deps.value.data, 'departments');
        const sel = container.querySelector('[data-f=department]');
        const keep = sel.value;
        sel.innerHTML = '<option value="">All departments</option>' + ctx.departments.map((x) => `<option value="${esc(x.id)}">${esc(x.name)}</option>`).join('');
        sel.value = keep;
      }
      draw();
    }

    function section(title, body, wide) {
      return `<section class="feat-widget${wide ? ' is-wide' : ''}"><h3>${esc(title)}</h3>${body}</section>`;
    }

    function draw() {
      const a = st.analytics;
      const parts = [];
      if (st.analyticsError) parts.push(section('Summary', `<p class="feat-error">${esc(st.analyticsError)}</p>`));
      else if (a) {
        const scopeNote = a.scope === 'workspace' ? 'Company-wide, from every task you are allowed to see.' : 'Only the tasks assigned to you or created by you.';
        parts.push(section('Summary', `<p class="feat-muted">${esc(scopeNote)}</p>
          <div class="feat-kpis">
            <div class="feat-kpi"><span class="feat-muted">Tasks</span><strong>${a.total}</strong></div>
            <div class="feat-kpi is-good"><span class="feat-muted">Completion rate</span><strong>${a.completionRate}%</strong></div>
            <div class="feat-kpi${a.overdue ? ' is-bad' : ''}"><span class="feat-muted">Overdue now</span><strong>${a.overdue}</strong></div>
            <div class="feat-kpi${a.reviewQueue ? ' is-warn' : ''}"><span class="feat-muted">Awaiting review</span><strong>${a.reviewQueue}</strong></div>
          </div>`, true));
        const st1 = Object.entries(STATUS).map(([k, label]) => {
          const n = (a.statusCounts && a.statusCounts[k]) || 0;
          return `<tr><th scope="row">${esc(label)}</th><td>${n}</td><td>${pct(n, a.total)}%</td></tr>`;
        }).join('');
        parts.push(section('Task completion by status', `<div class="feat-table-wrap"><table class="feat-table"><caption class="sr-only">Tasks by status</caption>
          <thead><tr><th scope="col">Status</th><th scope="col">Tasks</th><th scope="col">Share</th></tr></thead><tbody>${st1}</tbody></table></div>`));
        const pr = Object.entries(PRIORITY).map(([k, label]) => {
          const n = (a.priorityCounts && a.priorityCounts[k]) || 0;
          return `<tr><th scope="row">${esc(label)}</th><td>${n}</td><td>${pct(n, a.total)}%</td></tr>`;
        }).join('');
        parts.push(section('Tasks by priority', `<div class="feat-table-wrap"><table class="feat-table"><caption class="sr-only">Tasks by priority</caption>
          <thead><tr><th scope="col">Priority</th><th scope="col">Tasks</th><th scope="col">Share</th></tr></thead><tbody>${pr}</tbody></table></div>`));
        if (a.scope === 'workspace') {
          const rows = (a.workload || []).map((w) => `<tr><th scope="row">${esc(w.name)}</th><td>${w.active}</td></tr>`).join('');
          parts.push(section('Employee workload (open assignments)', rows
            ? `<div class="feat-table-wrap"><table class="feat-table"><caption class="sr-only">Open assignments per person</caption><thead><tr><th scope="col">Person</th><th scope="col">Open</th></tr></thead><tbody>${rows}</tbody></table></div>`
            : '<p class="feat-muted">No open assignments in this range.</p>', true));
        }
      }
      if (st.deptError) parts.push(section('Department report', `<p class="feat-muted">${esc(st.deptError)}</p>`, true));
      else if (st.deptRows) {
        const rows = st.deptRows.map((r) => `<tr><th scope="row">${esc(r.name)}</th><td>${r.total}</td><td>${r.open}</td><td>${r.overdue}</td></tr>`).join('');
        parts.push(section('Department report (all time, not filtered by range)', rows
          ? `<div class="feat-table-wrap"><table class="feat-table"><caption class="sr-only">Department totals</caption><thead><tr><th scope="col">Department</th><th scope="col">Tasks</th><th scope="col">Open</th><th scope="col">Overdue</th></tr></thead><tbody>${rows}</tbody></table></div>`
          : '<p class="feat-muted">No departments yet.</p>', true));
      }
      st.shown.overdue = st.overdue;
      if (st.overdueError) parts.push(section('Overdue tasks', `<p class="feat-error">${esc(st.overdueError)}</p>`, true));
      else parts.push(section('Overdue tasks (current, not limited to the range)', st.overdue.length
        ? `<div class="feat-table-wrap"><table class="feat-table"><caption class="sr-only">Overdue tasks</caption><thead><tr><th scope="col">Task</th><th scope="col">Due</th><th scope="col">Status</th><th scope="col">Priority</th><th scope="col">Assignees</th></tr></thead><tbody>
            ${st.overdue.map((t) => `<tr><th scope="row">${esc(t.title)}</th><td>${fmtDate(t.due_date)}</td><td>${esc(STATUS[t.status] || t.status)}</td><td>${esc(PRIORITY[t.priority] || t.priority)}</td><td>${esc((t.assignees || []).map((x) => x.name).join(', ') || '—')}</td></tr>`).join('')}
          </tbody></table></div>`
        : '<p class="feat-muted">No overdue tasks in the filtered set.</p>', true));
      grid.innerHTML = parts.join('');
    }

    function notify(text, kind) {
      const n = container.querySelector('[data-notice]');
      n.className = 'feat-notice' + (kind ? ' feat-notice--' + kind : ''); n.textContent = text || '';
    }

    container.addEventListener('change', (e) => {
      const f = e.target.dataset.f;
      if (f && f in st) { st[f] = e.target.value; load(); }
    });
    container.addEventListener('click', async (e) => {
      const act = e.target.closest('[data-act]');
      if (!act) return;
      const a = act.dataset.act;
      if (a === 'print') return window.print();
      if (a === 'csv-overdue') {
        const rows = st.overdue.map((t) => [t.id, t.title, STATUS[t.status] || t.status, PRIORITY[t.priority] || t.priority, t.due_date || '', (t.assignees || []).map((x) => x.name).join('; ')]);
        download(`e2m-overdue-${new Date().toISOString().slice(0, 10)}.csv`, toCsv(['task_id', 'title', 'status', 'priority', 'due_date', 'assignees'], rows));
        return notify(`Downloaded ${rows.length} overdue task(s) as shown on this page.`, 'ok');
      }
      if (a === 'csv-all') {
        notify('');
        try {
          const res = await fetch('/api/analytics/export/tasks.csv', { credentials: 'same-origin' });
          if (res.status === 401) { location.href = '/login.html?expired=1'; return; }
          if (!res.ok) { const j = await res.json().catch(() => ({})); throw new Error((j.error && j.error.message) || j.error || 'Export failed.'); }
          const blob = await res.blob();
          const url = URL.createObjectURL(blob);
          const link = Object.assign(document.createElement('a'), { href: url, download: 'e2m-tasks.csv' });
          document.body.appendChild(link); link.click(); link.remove();
          setTimeout(() => URL.revokeObjectURL(url), 1500);
          notify('Export downloaded. It contains every task you can see, not only the filtered set.', 'ok');
        } catch (err) { notify(err.message || 'Export failed.', 'error'); }
      }
    });

    load();
    return { reload: load };
  }

  F.reports = { mount };
})();
