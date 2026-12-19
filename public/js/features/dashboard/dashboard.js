/*
 * Role-aware dashboard with customizable, persistent widgets.
 * Mount: E2MFeatures.dashboard.mount(el, { currentUserId })
 *
 * Data (all real, read-only):
 *   GET /analytics?range=7d|30d|90d|all  -> { range, scope:'workspace'|'own', total, overdue, completionRate,
 *                                              statusCounts, priorityCounts, trend:[{day,completed}], workload:[{name,active}], reviewQueue }
 *       scope is computed by the server. Members see only their own tasks unless they hold analytics:view.
 *   GET /tasks?limit=100                  -> { tasks:[... with assignees] } (RLS limits to visible tasks)
 *   GET /notifications?limit=8            -> { items, unread }
 *
 * Widget persistence (existing routes, server/routes/workspace.js):
 *   GET /workspace/dashboards             -> [{ id, name, layout, updated_at }]
 *   PUT /workspace/dashboards/home  {layout:[{id,visible}]}
 *   These need analytics:view. Without it the layout cannot be saved, and the UI says so.
 *   It never reports a layout as saved when the request failed.
 */
(function () {
  'use strict';
  const F = window.E2MFeatures;
  const { api, esc, pick } = F;

  const LAYOUT_NAME = 'home';
  const DEFAULT_LAYOUT = ['kpis', 'status', 'trend', 'deadlines', 'review', 'mytasks', 'workload', 'priority', 'activity'];
  const WIDGETS = {
    kpis: { title: 'Summary', wide: true },
    status: { title: 'Task status' },
    trend: { title: 'Completions per day', wide: true },
    deadlines: { title: 'Upcoming deadlines' },
    review: { title: 'Awaiting review' },
    mytasks: { title: 'My open tasks' },
    workload: { title: 'Team workload' },
    priority: { title: 'Priorities' },
    activity: { title: 'Recent notifications' },
  };
  const STATUS = { assigned: 'Assigned', in_progress: 'In progress', blocked: 'Blocked', submitted_for_review: 'In review', changes_requested: 'Changes requested', approved: 'Approved', completed: 'Completed' };
  const PRIORITY = { low: 'Low', normal: 'Normal', high: 'High', urgent: 'Urgent' };
  const CLOSED = ['completed', 'approved'];
  const RANGES = { '7d': 'Last 7 days', '30d': 'Last 30 days', '90d': 'Last 90 days', all: 'All time' };

  const fmtDate = (d) => (d ? new Date(d.length === 10 ? d + 'T00:00:00' : d).toLocaleDateString(undefined, { day: 'numeric', month: 'short' }) : '—');
  const fmtWhen = (d) => (d ? new Date(d).toLocaleString(undefined, { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' }) : '');
  const pct = (n, total) => (total ? Math.round((n / total) * 100) : 0);
  const localHref = (link) => {
    if (!link) return null;
    try { const u = new URL(link, location.href); return u.origin === location.origin ? u.pathname + u.search + u.hash : null; } catch (_) { return null; }
  };
  const errorHtml = (msg) => `<p class="feat-error">${esc(msg || 'Could not load this widget.')}</p>`;

  // Normalise a saved layout: known ids only, in saved order, then any missing defaults appended.
  function normaliseLayout(raw) {
    const out = [];
    const seen = new Set();
    if (Array.isArray(raw)) {
      for (const item of raw) {
        const id = item && typeof item === 'object' ? item.id : item;
        if (WIDGETS[id] && !seen.has(id)) {
          seen.add(id);
          out.push({ id, visible: !(item && item.visible === false) });
        }
      }
    }
    for (const id of DEFAULT_LAYOUT) if (!seen.has(id)) out.push({ id, visible: true });
    return out;
  }

  function mount(container, options = {}) {
    const ctx = { currentUserId: options.currentUserId || null };
    const st = {
      range: '30d', analytics: null, tasks: [], notes: [],
      errors: {}, layout: normaliseLayout(null),
      layoutSaved: null,     // true = loaded from server, false = not loadable, null = unknown
      canSaveLayout: false, customising: false, saving: false,
    };

    container.classList.add('feat-dashboard');
    container.innerHTML = `
      <div class="feat-dash-bar">
        <div>
          <p class="feat-muted" data-scope></p>
          <h2 data-heading>Dashboard</h2>
        </div>
        <div class="feat-filters">
          <label>Range
            <select data-f="range">${Object.entries(RANGES).map(([k, v]) => `<option value="${k}"${k === st.range ? ' selected' : ''}>${esc(v)}</option>`).join('')}</select>
          </label>
          <button type="button" class="feat-btn" data-act="customise" aria-expanded="false">Customise</button>
        </div>
      </div>
      <div class="feat-notice" data-layout-notice role="status" aria-live="polite"></div>
      <section class="feat-dash-custom" data-custom hidden aria-label="Customise dashboard"></section>
      <div class="feat-dash-grid" data-grid aria-live="polite"></div>`;
    const grid = container.querySelector('[data-grid]');
    const custom = container.querySelector('[data-custom]');
    const layoutNotice = container.querySelector('[data-layout-notice]');

    async function loadLayout() {
      try {
        const r = await api.get('/workspace/dashboards');
        const row = pick(r.data, 'dashboards').find((d) => d.name === LAYOUT_NAME) || (Array.isArray(r.data) ? r.data.find((d) => d.name === LAYOUT_NAME) : null);
        st.layout = normaliseLayout(row ? row.layout : null);
        st.layoutSaved = true;
        st.canSaveLayout = true;
      } catch (err) {
        st.layout = normaliseLayout(null);
        st.layoutSaved = false;
        st.canSaveLayout = false;
        st.layoutError = err.status === 403
          ? 'Dashboard layouts need analytics access on this server (the route and its RLS policy check analytics:view). Showing the default layout; nothing is saved.'
          : 'Your saved layout could not be loaded. Showing the default layout.';
      }
    }

    async function loadData() {
      grid.innerHTML = '<div class="feat-skeleton" aria-busy="true"><span></span><span></span><span></span></div>';
      const [a, t, n] = await Promise.allSettled([
        api.get('/analytics?range=' + encodeURIComponent(st.range)),
        api.get('/tasks?limit=100'),
        api.get('/notifications?limit=8'),
      ]);
      st.errors = {};
      if (a.status === 'fulfilled') st.analytics = a.value.data; else { st.analytics = null; st.errors.analytics = a.reason && a.reason.message; }
      if (t.status === 'fulfilled') st.tasks = pick(t.value.data, 'tasks'); else { st.tasks = []; st.errors.tasks = t.reason && t.reason.message; }
      if (n.status === 'fulfilled') st.notes = pick(n.value.data, 'items'); else { st.notes = []; st.errors.notes = n.reason && n.reason.message; }
    }

    function headline() {
      const a = st.analytics;
      const scopeEl = container.querySelector('[data-scope]');
      const headEl = container.querySelector('[data-heading]');
      if (!a) { scopeEl.textContent = ''; headEl.textContent = 'Dashboard'; return; }
      const workspace = a.scope === 'workspace';
      scopeEl.textContent = workspace ? 'Company view · everyone in the workspace' : 'Your work · tasks assigned to you';
      headEl.textContent = workspace ? 'Company overview' : 'Your dashboard';
    }

    // ---- widget renderers (each returns HTML or an error) --------------------
    const widgetBody = {
      kpis(a) {
        if (!a.total) return '<p class="feat-muted">No tasks in this period.</p>';
        const cell = (label, value, cls) => `<div class="feat-kpi ${cls || ''}"><span class="feat-muted">${esc(label)}</span><strong>${esc(String(value))}</strong></div>`;
        return `<div class="feat-kpis">
          ${cell('Tasks', a.total)}
          ${cell('Completed', a.completionRate + '%', 'is-good')}
          ${cell('Overdue', a.overdue, a.overdue ? 'is-bad' : '')}
          ${cell('Awaiting review', a.reviewQueue, a.reviewQueue ? 'is-warn' : '')}
        </div>`;
      },
      status(a) {
        if (!a.total) return '<p class="feat-muted">No tasks yet.</p>';
        return `<ul class="feat-bars">${Object.entries(STATUS).map(([k, label], i) => {
          const n = (a.statusCounts && a.statusCounts[k]) || 0;
          const tones = ['--chart-1', '--chart-2', '--chart-4', '--chart-5', '--chart-3', '--chart-2', '--chart-6'];
          return `<li><span>${esc(label)}</span><span class="feat-bar-track"><span class="feat-bar-fill" style="--w:${pct(n, a.total)}%;--bar-fill:var(${tones[i % tones.length]});animation-delay:${i * 50}ms"></span></span><strong>${n}</strong></li>`;
        }).join('')}</ul>`;
      },
      trend(a) {
        const days = Array.isArray(a.trend) ? a.trend : [];
        if (!days.length) return '<p class="feat-muted">No completions to show yet.</p>';
        const max = Math.max(1, ...days.map((d) => d.completed));
        const total = days.reduce((s, d) => s + d.completed, 0);
        const bars = days.map((d, i) => {
          const h = Math.max(0, (d.completed / max) * 100);
          return `<rect class="feat-col" x="${i * 10 + 1}" y="${100 - h}" width="8" height="${h}" rx="2" style="--bar-fill:var(--chart-${(i % 6) + 1});animation-delay:${Math.min(i * 12, 600)}ms"><title>${esc(fmtDate(d.day))}: ${d.completed}</title></rect>`;
        }).join('');
        return `<p class="feat-muted">${total} completed in this period</p>
          <svg class="feat-trend" viewBox="0 0 ${days.length * 10} 100" preserveAspectRatio="none" role="img" aria-label="Completions per day, ${total} in total">${bars}</svg>
          <div class="feat-axis"><span>${esc(fmtDate(days[0].day))}</span><span>${esc(fmtDate(days[days.length - 1].day))}</span></div>`;
      },
      priority(a) {
        if (!a.total) return '<p class="feat-muted">No tasks yet.</p>';
        return `<ul class="feat-bars">${Object.entries(PRIORITY).map(([k, label], i) => {
          const n = (a.priorityCounts && a.priorityCounts[k]) || 0;
          const tones = ['--chart-2', '--chart-1', '--chart-5', '--chart-4'];
          return `<li><span>${esc(label)}</span><span class="feat-bar-track"><span class="feat-bar-fill" style="--w:${pct(n, a.total)}%;--bar-fill:var(${tones[i % tones.length]});animation-delay:${i * 50}ms"></span></span><strong>${n}</strong></li>`;
        }).join('')}</ul>`;
      },
      workload(a) {
        if (a.scope !== 'workspace') return '<p class="feat-muted">Team workload is shown to people with analytics access.</p>';
        const rows = Array.isArray(a.workload) ? a.workload : [];
        if (!rows.length) return '<p class="feat-muted">No open assignments.</p>';
        const max = Math.max(1, ...rows.map((r) => r.active));
        return `<ul class="feat-bars">${rows.map((r, i) => `<li><span>${esc(r.name)}</span><span class="feat-bar-track"><span class="feat-bar-fill" style="--w:${pct(r.active, max)}%;--bar-fill:var(--chart-${(i % 6) + 1})"></span></span><strong>${r.active}</strong></li>`).join('')}</ul>`;
      },
      review(a) {
        const n = a.reviewQueue || 0;
        return `<p class="feat-bigline"><strong>${n}</strong> ${n === 1 ? 'assignment' : 'assignments'} submitted and waiting</p>
          <a class="feat-btn feat-btn--small" href="/tasks.html">Open tasks</a>`;
      },
      deadlines() {
        const today = new Date().toISOString().slice(0, 10);
        const limit = new Date(Date.now() + 14 * 86400000).toISOString().slice(0, 10);
        const rows = st.tasks.filter((t) => t.due_date && !CLOSED.includes(t.status) && t.due_date <= limit)
          .sort((x, y) => (x.due_date < y.due_date ? -1 : 1)).slice(0, 8);
        if (!rows.length) return '<p class="feat-muted">No deadlines in the next 14 days.</p>';
        return `<ul class="feat-list-plain">${rows.map((t) => `<li><span>${esc(t.title)}</span><span class="${t.due_date < today ? 'feat-bad' : 'feat-muted'}">${esc(fmtDate(t.due_date))}${t.due_date < today ? ' · overdue' : ''}</span></li>`).join('')}</ul>`;
      },
      mytasks() {
        const me = ctx.currentUserId;
        const rows = st.tasks.filter((t) => (t.assignees || []).some((a) => a.user_id === me && !CLOSED.includes(a.status)));
        if (!rows.length) return '<p class="feat-muted">Nothing open is assigned to you.</p>';
        return `<ul class="feat-list-plain">${rows.slice(0, 8).map((t) => {
          const mine = t.assignees.find((a) => a.user_id === me);
          return `<li><span>${esc(t.title)}</span><span class="feat-muted">${esc(STATUS[mine.status] || mine.status)} · ${Math.round(parseFloat(mine.progress) || 0)}%</span></li>`;
        }).join('')}</ul>`;
      },
      activity() {
        if (!st.notes.length) return '<p class="feat-muted">No notifications yet.</p>';
        return `<ul class="feat-list-plain">${st.notes.slice(0, 8).map((n) => {
          const href = localHref(n.link);
          return `<li class="${n.read_at ? '' : 'is-unread'}"><span>${href ? `<a href="${esc(href)}">${esc(n.title)}</a>` : esc(n.title)}</span><span class="feat-muted">${esc(fmtWhen(n.created_at))}</span></li>`;
        }).join('')}</ul>`;
      },
    };
    const needsAnalytics = new Set(['kpis', 'status', 'trend', 'review', 'workload', 'priority']);
    const needsTasks = new Set(['deadlines', 'mytasks']);

    function renderGrid() {
      if (st.errors.analytics && !st.analytics) {
        grid.innerHTML = `<div class="feat-error" role="alert"><p>${esc(st.errors.analytics)}</p><button type="button" class="feat-btn" data-retry>Try again</button></div>`;
        return;
      }
      const visible = st.layout.filter((w) => w.visible);
      if (!visible.length) {
        grid.innerHTML = '<div class="feat-empty"><p>All widgets are hidden.</p><button type="button" class="feat-btn" data-act="customise">Choose widgets</button></div>';
        return;
      }
      grid.innerHTML = visible.map((w, i) => {
        const def = WIDGETS[w.id];
        let body;
        if (needsAnalytics.has(w.id)) body = st.analytics ? widgetBody[w.id](st.analytics) : errorHtml(st.errors.analytics);
        else if (needsTasks.has(w.id)) body = st.errors.tasks ? errorHtml(st.errors.tasks) : widgetBody[w.id]();
        else body = st.errors.notes ? errorHtml(st.errors.notes) : widgetBody[w.id]();
        return `<section class="feat-widget${def.wide ? ' is-wide' : ''}" style="--i:${i}" aria-labelledby="w-${w.id}">
          <h3 id="w-${w.id}">${esc(def.title)}</h3>${body}</section>`;
      }).join('');
    }

    function renderCustomise() {
      const notice = st.canSaveLayout ? '' : `<p class="feat-notice feat-notice--error">${esc(st.layoutError || 'Layouts cannot be saved right now.')}</p>`;
      custom.innerHTML = `
        <h3>Widgets</h3>
        ${notice}
        <ol class="feat-custom-list">${st.layout.map((w, i) => `
          <li>
            <label class="feat-check"><input type="checkbox" data-toggle="${w.id}"${w.visible ? ' checked' : ''} /> ${esc(WIDGETS[w.id].title)}</label>
            <span class="feat-actions">
              <button type="button" class="feat-btn feat-btn--small" data-move="up" data-id="${w.id}"${i === 0 ? ' disabled' : ''} aria-label="Move ${esc(WIDGETS[w.id].title)} up">Up</button>
              <button type="button" class="feat-btn feat-btn--small" data-move="down" data-id="${w.id}"${i === st.layout.length - 1 ? ' disabled' : ''} aria-label="Move ${esc(WIDGETS[w.id].title)} down">Down</button>
            </span></li>`).join('')}
        </ol>
        <div class="feat-actions">
          <button type="button" class="feat-btn feat-btn--primary" data-act="save"${st.canSaveLayout && !st.saving ? '' : ' disabled'}>${st.saving ? 'Saving…' : 'Save layout'}</button>
          <button type="button" class="feat-btn" data-act="reset"${st.canSaveLayout && !st.saving ? '' : ' disabled'}>Reset to default</button>
        </div>`;
    }

    async function saveLayout() {
      if (!st.canSaveLayout) return;
      st.saving = true; renderCustomise();
      try {
        await api.put(`/workspace/dashboards/${LAYOUT_NAME}`, { layout: st.layout.map((w) => ({ id: w.id, visible: w.visible })) });
        layoutNotice.className = 'feat-notice feat-notice--ok';
        layoutNotice.textContent = 'Layout saved to your account.';
      } catch (err) {
        layoutNotice.className = 'feat-notice feat-notice--error';
        layoutNotice.textContent = 'The layout was not saved: ' + (err.message || 'try again.');
      } finally {
        st.saving = false;
        renderCustomise();
        renderGrid();
      }
    }

    function setLayoutNotice() {
      if (!st.canSaveLayout && st.layoutError) {
        layoutNotice.className = 'feat-notice feat-notice--error';
        layoutNotice.textContent = st.layoutError;
      } else {
        layoutNotice.className = 'feat-notice';
        layoutNotice.textContent = '';
      }
    }

    async function refresh() {
      await loadData();
      headline();
      renderGrid();
      setLayoutNotice();
      if (st.customising) renderCustomise();
    }

    container.addEventListener('click', (e) => {
      const act = e.target.closest('[data-act]');
      if (act) {
        if (act.dataset.act === 'customise') {
          st.customising = !st.customising;
          custom.hidden = !st.customising;
          container.querySelector('[data-act=customise]').setAttribute('aria-expanded', String(st.customising));
          if (st.customising) renderCustomise();
          return;
        }
        if (act.dataset.act === 'save') return saveLayout();
        if (act.dataset.act === 'reset') {
          st.layout = normaliseLayout(null);
          renderCustomise();
          return saveLayout();
        }
      }
      const mv = e.target.closest('[data-move]');
      if (mv) {
        const i = st.layout.findIndex((w) => w.id === mv.dataset.id);
        const j = mv.dataset.move === 'up' ? i - 1 : i + 1;
        if (i >= 0 && j >= 0 && j < st.layout.length) {
          [st.layout[i], st.layout[j]] = [st.layout[j], st.layout[i]];
          renderCustomise();
          renderGrid();
        }
        return;
      }
      if (e.target.closest('[data-retry]')) refresh();
    });
    container.addEventListener('change', (e) => {
      if (e.target.matches('[data-f=range]')) { st.range = e.target.value; refresh(); return; }
      if (e.target.matches('[data-toggle]')) {
        const w = st.layout.find((x) => x.id === e.target.dataset.toggle);
        if (w) { w.visible = e.target.checked; renderGrid(); }
      }
    });

    // Render the dashboard as soon as its data is ready. The saved widget layout is fetched
    // in parallel and applied afterwards; it must not block the first useful screen.
    refresh();
    loadLayout().then(() => {
      renderGrid();
      setLayoutNotice();
      if (st.customising) renderCustomise();
    });
    return { reload: refresh };
  }

  F.dashboard = { mount };
})();
