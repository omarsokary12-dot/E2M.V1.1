/*
 * Task management feature: list, review queue, detail, per-assignee workflow,
 * comments, evidence (notes, links, file uploads with progress), create, edit, delete.
 * Mount: E2MFeatures.tasks.mount(containerElement, { currentUserId, canReview, canManage, people? })
 * All data comes from the API. Server rules are authoritative; UI gating only hides actions.
 */
(function () {
  'use strict';
  const F = window.E2MFeatures;
  const { api, esc, pick } = F;

  const STATUS = { assigned: 'Assigned', in_progress: 'In progress', blocked: 'Blocked', submitted_for_review: 'In review', changes_requested: 'Changes requested', approved: 'Approved', completed: 'Completed' };
  const PRIORITY = { low: 'Low', normal: 'Normal', high: 'High', urgent: 'Urgent' };
  const ACTION = { start: 'Start', progress: 'Update progress', block: 'Mark blocked', unblock: 'Unblock', submit: 'Submit for review', approve: 'Approve', request_changes: 'Request changes', complete: 'Mark complete', reassign: 'Reassign' };
  // Own-row actions by status. The database function transition_assignment is authoritative.
  const OWN = { assigned: ['start', 'block'], in_progress: ['progress', 'block', 'submit'], blocked: ['unblock'], changes_requested: ['start', 'submit'] };
  const REVIEW = { submitted_for_review: ['approve', 'request_changes'], approved: ['complete'] };
  const FIELD = { progress: 'Progress (0–100)', block: 'Reason for block', unblock: 'Note (optional)', request_changes: 'What needs changing', approve: 'Note (optional)', reassign: 'New assignee', start: 'Note (optional)', submit: 'Note (optional)', complete: 'Note (optional)' };

  const fmtDate = (d) => (d ? new Date(d.length === 10 ? d + 'T00:00:00' : d).toLocaleDateString(undefined, { day: 'numeric', month: 'short', year: 'numeric' }) : '—');
  const fmtDateTime = (d) => (d ? new Date(d).toLocaleString(undefined, { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' }) : '—');
  const fmtSize = (b) => (b == null ? '' : b < 1024 ? b + ' B' : b < 1048576 ? (b / 1024).toFixed(1) + ' KB' : (b / 1048576).toFixed(1) + ' MB');
  const badge = (s) => `<span class="feat-badge feat-badge--${esc(s)}">${esc(STATUS[s] || s)}</span>`;
  const opts = (map) => Object.entries(map).map(([k, v]) => `<option value="${esc(k)}">${esc(v)}</option>`).join('');
  const skeleton = () => '<div class="feat-skeleton" aria-busy="true"><span></span><span></span><span></span></div>';
  const errorBlock = (err, retryId) => `<div class="feat-error" role="alert"><p>${esc(err.message || 'Could not load this.')}</p>${err.status === 403 ? '' : `<button class="feat-btn" data-retry="${esc(retryId)}">Try again</button>`}</div>`;
  const emptyBlock = (text, action) => `<div class="feat-empty"><p>${esc(text)}</p>${action || ''}</div>`;
  const safeHref = (u) => { try { const x = new URL(u, location.href); return ['http:', 'https:'].includes(x.protocol) ? x.href : null; } catch (_) { return null; } };

  function mount(container, options = {}) {
    const ctx = {
      currentUserId: options.currentUserId || null,
      canReview: !!options.canReview,
      canReassign: !!options.canReassign,
      canManage: !!options.canManage,
      canManageRecurring: !!options.canManageRecurring,
      people: [], departments: [], referencesReady: false,
    };
    const st = { view: options.initialView || 'all', status: '', priority: '', search: '', tasks: [], templates: [], current: null, detail: null, pendingFile: null };

    container.classList.add('feat-tasks');
    container.innerHTML = `
      <div class="feat-task-workspace-head">
        <div class="feat-task-workspace-copy">
          <span class="feat-task-eyebrow"><span class="feat-task-eyebrow__dot"></span> WORK MANAGEMENT</span>
          <p>Keep ownership, progress and priorities in one place.</p>
        </div>
        <div class="feat-task-workspace-mark" aria-hidden="true"><span class="feat-task-workspace-mark__bar"></span><span class="feat-task-workspace-mark__bar"></span><span class="feat-task-workspace-mark__bar"></span><span class="feat-task-workspace-mark__bar"></span></div>
      </div>
      <div class="feat-toolbar feat-task-toolbar">
        <div class="feat-tabs feat-task-tabs" role="tablist" aria-label="Task views">
          <button role="tab" type="button" data-view="all" aria-selected="${st.view === 'all'}">All assignments</button>
          <button role="tab" type="button" data-view="review" aria-selected="${st.view === 'review'}">Review queue</button>
          <button role="tab" type="button" data-view="templates" aria-selected="${st.view === 'templates'}">Templates</button>
          <button role="tab" type="button" data-view="recurring" aria-selected="${st.view === 'recurring'}">Recurring</button>
        </div>
        <div class="feat-task-controls">
          <label class="feat-task-search" aria-label="Search assignments">
            <svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="10.8" cy="10.8" r="6.8"></circle><path d="m16 16 4.5 4.5"></path></svg>
            <input type="search" data-f="search" placeholder="Search assignments" aria-label="Search assignments" />
          </label>
          <label class="feat-task-select" aria-label="Filter assignments by status">
            <span class="feat-task-select__label">Status</span>
            <select data-f="status" aria-label="Filter by status"><option value="">All statuses</option>${opts(STATUS)}</select>
            <svg viewBox="0 0 24 24" aria-hidden="true"><path d="m7 10 5 5 5-5"></path></svg>
          </label>
          <label class="feat-task-select" aria-label="Filter assignments by priority">
            <span class="feat-task-select__label">Priority</span>
            <select data-f="priority" aria-label="Filter by priority"><option value="">All priorities</option>${opts(PRIORITY)}</select>
            <svg viewBox="0 0 24 24" aria-hidden="true"><path d="m7 10 5 5 5-5"></path></svg>
          </label>
          ${ctx.canManage ? '<button type="button" class="feat-btn feat-btn--primary feat-task-create" data-act="new"><span aria-hidden="true">＋</span> New task</button>' : ''}
        </div>
      </div>
      <div class="feat-layout">
        <section class="feat-list" data-list aria-live="polite"></section>
        <aside class="feat-detail" data-detail aria-label="Task details"><p class="feat-empty">Select a task to see progress, evidence and history.</p></aside>
      </div>`;
    const list = container.querySelector('[data-list]');
    const detail = container.querySelector('[data-detail]');
    if (window.E2MFilePicker && typeof window.E2MFilePicker.init === 'function') window.E2MFilePicker.init(container);

    async function loadReference() {
      try {
        const [p, d] = await Promise.all([api.get('/workspace/people'), api.get('/workspace/departments')]);
        ctx.people = pick(p.data, 'people');
        ctx.departments = pick(d.data, 'departments');
      } catch (_) { /* pickers stay empty; the error is shown where the picker is used */ }
      finally { ctx.referencesReady = true; }
    }

    async function loadList() {
      if (st.view === 'templates') return renderTemplates();
      if (st.view === 'recurring') return F.recurring.render(list, { api, esc, pick, canManage: ctx.canManageRecurring, people: ctx.people, departments: ctx.departments });
      list.innerHTML = skeleton();
      try {
        if (st.view === 'review') {
          const r = await api.get('/tasks/review-queue');
          renderReview(pick(r.data, 'items'));
        } else {
          const q = new URLSearchParams({ limit: '100' });
          if (st.status) q.set('status', st.status);
          if (st.priority) q.set('priority', st.priority);
          const r = await api.get('/tasks?' + q.toString());
          st.tasks = pick(r.data, 'tasks');
          renderList();
        }
      } catch (err) {
        list.innerHTML = errorBlock(err, 'list');
      }
    }

    function renderList() {
      const term = st.search.trim().toLowerCase();
      const rows = st.tasks.filter((t) => !term || String(t.title).toLowerCase().includes(term));
      if (!rows.length) {
        list.innerHTML = emptyBlock(st.tasks.length ? 'No tasks match these filters.' : 'No tasks yet.',
          ctx.canManage && !st.tasks.length ? '<button type="button" class="feat-btn feat-btn--primary" data-act="new">Create the first task</button>' : '');
        return;
      }
      const inProgress = st.tasks.filter((t) => ['in_progress', 'assigned'].includes(t.status)).length;
      const inReview = st.tasks.filter((t) => t.status === 'submitted_for_review').length;
      const today = new Date();
      const todayKey = [today.getFullYear(), String(today.getMonth() + 1).padStart(2, '0'), String(today.getDate()).padStart(2, '0')].join('-');
      const overdue = st.tasks.filter((t) => t.due_date && String(t.due_date).slice(0, 10) < todayKey && !['completed', 'approved'].includes(t.status)).length;
      list.innerHTML = `
        <section class="feat-assignment-overview" aria-label="Assignment overview">
          <div class="feat-assignment-overview__heading"><div><span>ASSIGNMENT OVERVIEW</span><strong>${rows.length} <small>visible</small></strong></div><span class="feat-assignment-overview__scope">Live workspace view</span></div>
          <div class="feat-assignment-metrics">
            <div class="feat-assignment-metric feat-assignment-metric--navy"><span class="feat-assignment-metric__icon" aria-hidden="true">▤</span><span>All assignments</span><strong>${st.tasks.length}</strong></div>
            <div class="feat-assignment-metric feat-assignment-metric--teal"><span class="feat-assignment-metric__icon" aria-hidden="true">↗</span><span>Active work</span><strong>${inProgress}</strong></div>
            <div class="feat-assignment-metric feat-assignment-metric--orange"><span class="feat-assignment-metric__icon" aria-hidden="true">◷</span><span>Awaiting review</span><strong>${inReview}</strong></div>
            <div class="feat-assignment-metric feat-assignment-metric--coral"><span class="feat-assignment-metric__icon" aria-hidden="true">!</span><span>Overdue</span><strong>${overdue}</strong></div>
          </div>
        </section>
        <div class="feat-table-wrap feat-assignment-table-wrap">
          <table class="feat-table">
            <caption class="sr-only">All assignments</caption>
            <thead><tr><th scope="col">Assignment</th><th scope="col">Status</th><th scope="col">Priority</th><th scope="col">Due</th><th scope="col">Assignees</th></tr></thead>
            <tbody>${rows.map((t) => {
              const as = t.assignees || [];
              const avg = as.length ? Math.round(as.reduce((s, a) => s + (parseFloat(a.progress) || 0), 0) / as.length) : 0;
              const names = as.slice(0, 2).map((a) => esc(a.name)).join(', ') + (as.length > 2 ? ` +${as.length - 2}` : '');
              return `<tr data-task="${esc(t.id)}" class="feat-row${st.current === t.id ? ' is-selected' : ''}" tabindex="0">
                <th scope="row" data-label="Assignment">${esc(t.title)}</th>
                <td data-label="Status">${badge(t.status)}</td>
                <td data-label="Priority"><span class="feat-priority feat-priority--${esc(t.priority)}">${esc(PRIORITY[t.priority] || t.priority)}</span></td>
                <td data-label="Due">${fmtDate(t.due_date)}</td>
                <td data-label="Assignees">${names || '—'}${as.length ? ` <span class="feat-muted">${avg}%</span>` : ''}</td>
              </tr>`;
            }).join('')}</tbody>
          </table>
        </div>`;
    }

    function renderReview(items) {
      if (!items.length) { list.innerHTML = emptyBlock('Nothing is waiting for review.'); return; }
      list.innerHTML = `<ul class="feat-stack">${items.map((i) => `
        <li><button type="button" class="feat-card-btn" data-task="${esc(i.taskId)}">
          <strong>${esc(i.title)}</strong>
          <span class="feat-muted">${esc(i.assignee)} · submitted ${fmtDateTime(i.submittedAt)}</span>
        </button></li>`).join('')}</ul>`;
    }

    async function renderTemplates() {
      list.innerHTML = skeleton();
      try {
        const r = await api.get('/tasks/templates');
        st.templates = Array.isArray(r.data) ? r.data : pick(r.data, 'templates');
      } catch (err) { list.innerHTML = errorBlock(err, 'list'); return; }
      list.innerHTML = `
        ${ctx.canManage ? `<form class="feat-form" data-form="template">
          <label>Template name <input name="name" maxlength="80" required /></label>
          <label>Task title <input name="title" maxlength="160" required /></label>
          <label>Description <textarea name="description" rows="3" maxlength="4000"></textarea></label>
          <label>Priority <select name="priority">${opts(PRIORITY)}</select></label>
          <div class="feat-actions"><button type="submit" class="feat-btn feat-btn--primary">Save template</button></div>
          <div class="feat-notice" data-tplnotice role="status" aria-live="polite"></div>
        </form>` : ''}
        ${st.templates.length ? `<ul class="feat-stack">${st.templates.map((t) => `<li class="feat-item feat-row-head">
          <span><strong>${esc(t.name)}</strong><br><span class="feat-muted">${esc(t.title)} · ${esc(PRIORITY[t.priority] || t.priority)}</span></span>
          <span class="feat-actions">
            <button type="button" class="feat-btn feat-btn--small" data-act="from-template" data-id="${esc(t.id)}">New task from template</button>
            ${ctx.canManage ? `<button type="button" class="feat-btn feat-btn--small feat-btn--danger" data-act="tpl-del" data-id="${esc(t.id)}" data-name="${esc(t.name)}">Delete</button>` : ''}
          </span></li>`).join('')}</ul>`
          : '<div class="feat-empty"><p>No templates yet.</p></div>'}`;
    }

    function depSection(t) {
      const choices = st.tasks.filter((x) => x.id !== t.id);
      return `<section class="feat-section" aria-labelledby="dp-h">
        <h3 id="dp-h">Depends on</h3>
        <p class="feat-muted">The assignee cannot start this task until every task listed here is complete.</p>
        <div data-deps>${skeleton()}</div>
        ${ctx.canManage ? `<form class="feat-form" data-form="dep">
          <label>Add a dependency <select name="dependsOnId" required><option value="">Choose a task</option>${choices.map((x) => `<option value="${esc(x.id)}">${esc(x.title)}</option>`).join('')}</select></label>
          <button type="submit" class="feat-btn">Add dependency</button>
        </form>` : ''}
      </section>`;
    }

    async function loadDeps(taskId) {
      const el = container.querySelector('[data-deps]');
      if (!el) return;
      try {
        const r = await api.get(`/tasks/${encodeURIComponent(taskId)}/dependencies`);
        if (taskId !== st.current) return;
        const items = pick(r.data, 'items');
        el.innerHTML = items.length
          ? `<ul class="feat-stack">${items.map((d) => `<li class="feat-item feat-row-head">
              <span>${esc(d.title)} <span class="feat-muted">${esc(STATUS[d.status] || d.status)}${d.done ? ' · done' : ''}</span></span>
              ${ctx.canManage ? `<button type="button" class="feat-btn feat-btn--small feat-btn--danger" data-act="dep-del" data-id="${esc(d.id)}">Remove</button>` : ''}
            </li>`).join('')}</ul>`
          : '<p class="feat-muted">No dependencies.</p>';
      } catch (er) {
        if (taskId === st.current) el.innerHTML = `<p class="feat-error">${esc(er.message)}</p>`;
      }
    }

    async function openTask(id) {
      st.current = id;
      container.querySelectorAll('.feat-row').forEach((r) => r.classList.toggle('is-selected', r.dataset.task === id));
      detail.innerHTML = skeleton();
      try {
        const r = await api.get('/tasks/' + encodeURIComponent(id));
        st.detail = r.data;
        renderDetail();
        loadDeps(id);
      } catch (err) {
        detail.innerHTML = errorBlock(err, 'detail');
      }
    }

    function renderDetail() {
      const d = st.detail;
      const t = d.task;
      const assignees = t.assignees || [];
      const own = assignees.find((a) => a.user_id === ctx.currentUserId);
      detail.innerHTML = `
        <div class="feat-detail-head">
          <div>
            <h2>${esc(t.title)}</h2>
            <p class="feat-muted">${badge(t.status)} · ${esc(PRIORITY[t.priority] || t.priority)} · Due ${fmtDate(t.due_date)} · Created by ${esc(t.creatorName)}</p>
          </div>
          ${ctx.canManage ? `<div class="feat-actions">
            <button type="button" class="feat-btn" data-act="edit">Edit</button>
            <button type="button" class="feat-btn feat-btn--danger" data-act="delete">Delete</button></div>` : ''}
        </div>
        ${t.description ? `<p class="feat-desc">${esc(t.description)}</p>` : ''}
        <div class="feat-notice" data-notice role="status" aria-live="polite"></div>

        <section class="feat-section" aria-labelledby="as-h">
          <h3 id="as-h">Assignees and progress</h3>
          ${assignees.length ? `<ul class="feat-stack">${assignees.map((a) => assigneeRow(a, own)).join('')}</ul>` : '<p class="feat-muted">No one is assigned.</p>'}
        </section>

        <section class="feat-section" aria-labelledby="ev-h">
          <h3 id="ev-h">Evidence</h3>
          ${d.evidence.length ? `<ul class="feat-stack">${d.evidence.map(evidenceRow).join('')}</ul>` : '<p class="feat-muted">No evidence yet.</p>'}
          <form class="feat-form" data-form="note">
            <label>Add a note or link
              <select name="kind"><option value="note">Note</option><option value="link">Link</option></select>
            </label>
            <label>Content <textarea name="content" rows="2" maxlength="2000" required></textarea></label>
            <button type="submit" class="feat-btn">Add evidence</button>
          </form>
          <form class="feat-form feat-evidence-upload" data-form="file">
            <div class="feat-evidence-upload__heading"><div><strong>Attach evidence</strong><span>Share a photo or PDF to keep this assignment accountable.</span></div><span class="feat-evidence-upload__mark" aria-hidden="true">↥</span></div>
            <label class="feat-evidence-upload__label">Choose an image or PDF <input type="file" name="file" accept="image/*,application/pdf" required aria-label="Choose an image or PDF" /></label>
            <div class="feat-progress feat-progress--upload" hidden role="progressbar" aria-valuemin="0" aria-valuemax="100" aria-valuenow="0"><span></span></div>
            <button type="submit" class="feat-btn feat-btn--primary">Upload evidence</button>
          </form>
        </section>

        ${depSection(t)}
        <section class="feat-section" aria-labelledby="cm-h">
          <h3 id="cm-h">Comments</h3>
          ${d.comments.length ? `<ul class="feat-stack">${d.comments.map((c) => `<li class="feat-item"><div class="feat-meta"><strong>${esc(c.authorName)}</strong> · ${fmtDateTime(c.created_at)}</div><p>${esc(c.body)}</p></li>`).join('')}</ul>` : '<p class="feat-muted">No comments yet.</p>'}
          <form class="feat-form" data-form="comment">
            <label>Comment <textarea name="body" rows="2" maxlength="2000" required></textarea></label>
            <button type="submit" class="feat-btn">Post comment</button>
          </form>
        </section>

        <section class="feat-section" aria-labelledby="hi-h">
          <h3 id="hi-h">History</h3>
          ${d.activity.length ? `<ol class="feat-timeline">${d.activity.map((a) => `<li><span class="feat-muted">${fmtDateTime(a.created_at)}</span> ${esc(a.actorName)} · ${esc(String(a.event).replace(/_/g, ' '))}</li>`).join('')}</ol>` : '<p class="feat-muted">No activity yet.</p>'}
          ${d.handoffs.length ? `<ul class="feat-stack">${d.handoffs.map((h) => `<li class="feat-item">Handed from ${esc(h.fromName)} to ${esc(h.toName)} ${h.reason ? '· ' + esc(h.reason) : ''}</li>`).join('')}</ul>` : ''}
        </section>`;
      // The evidence panel is injected after the Tasks page mounted. Initialise the
      // branded file chooser here as well as through the global observer so it is
      // always visible when a manager opens an assignment from the All assignments tab.
      if (window.E2MFilePicker && typeof window.E2MFilePicker.init === 'function') window.E2MFilePicker.init(detail);
    }

    function assigneeRow(a, own) {
      const pct = Math.max(0, Math.min(100, Math.round(parseFloat(a.progress) || 0)));
      const isOwn = a.user_id === ctx.currentUserId;
      const actions = [];
      if (isOwn) actions.push(...(OWN[a.status] || []));
      else if (ctx.canReview) actions.push(...(REVIEW[a.status] || []));
      if (ctx.canReassign) actions.push('reassign');
      const uniq = [...new Set(actions)];
      return `<li class="feat-item feat-assignee">
        <div class="feat-row-head"><strong>${esc(a.name)}</strong> ${badge(a.status)}</div>
        <div class="feat-progress" role="progressbar" aria-label="Progress for ${esc(a.name)}" aria-valuemin="0" aria-valuemax="100" aria-valuenow="${pct}"><span style="width:${pct}%"></span></div>
        <div class="feat-meta">${pct}% · Submitted ${fmtDateTime(a.submitted_at)} · Decided ${fmtDateTime(a.decided_at)}</div>
        ${a.blocker ? `<p class="feat-note">Blocked: ${esc(a.blocker)}</p>` : ''}
        ${a.feedback ? `<p class="feat-note">Feedback: ${esc(a.feedback)}</p>` : ''}
        ${uniq.length ? `<form class="feat-assign-form" data-form="assign" data-user="${esc(a.user_id)}">
          <label>Action <select name="action">${uniq.map((k) => `<option value="${k}">${esc(ACTION[k])}</option>`).join('')}</select></label>
          <div class="feat-value-slot">${valueField(uniq[0])}</div>
          <button type="submit" class="feat-btn feat-btn--primary">Apply</button>
        </form>` : ''}
      </li>`;
    }

    function valueField(action) {
      if (action === 'reassign') return `<label>New assignee <select name="value" required><option value="">Choose a person</option>${ctx.people.map((p) => `<option value="${esc(p.user_id)}">${esc(p.full_name)}</option>`).join('')}</select></label><label>Reason for reassigning <input name="reason" type="text" maxlength="500" required /></label>`;
      if (action === 'progress') return `<label>Progress (0–99) <input name="value" type="number" min="0" max="99" step="1" required /></label>`;
      if (action === 'block') return `<label>Reason for the block <input name="value" type="text" maxlength="500" required /></label>`;
      if (action === 'request_changes') return `<label>What needs changing <textarea name="value" rows="2" maxlength="2000" required></textarea></label>`;
      if (action === 'approve') return `<label>Note (optional) <input name="value" type="text" maxlength="2000" /></label>`;
      return '';
    }

    function evidenceRow(e) {
      const who = `<span class="feat-muted">${esc(e.uploaderName)} · ${fmtDateTime(e.created_at)}</span>`;
      if (e.kind === 'file') {
        return `<li class="feat-item"><div><strong>${esc(e.file_name)}</strong> <span class="feat-muted">${esc(e.mime_type || '')} ${fmtSize(e.size_bytes)}</span></div>
          <div>${who} <button type="button" class="feat-btn feat-btn--small" data-act="download" data-evidence="${esc(e.id)}">Download</button></div></li>`;
      }
      const href = e.kind === 'link' ? safeHref(e.content) : null;
      return `<li class="feat-item"><div>${href ? `<a href="${esc(href)}" target="_blank" rel="noopener noreferrer">${esc(e.content)}</a>` : esc(e.content)}</div><div>${who}</div></li>`;
    }

    function notice(text, kind) {
      const n = detail.querySelector('[data-notice]');
      if (!n) return;
      n.className = 'feat-notice' + (kind ? ' feat-notice--' + kind : '');
      n.textContent = text || '';
    }

    async function run(fn, success) {
      try { await fn(); } catch (err) { notice(err.message || 'That did not save. Please try again.', 'error'); return; }
      await Promise.all([openTask(st.current), loadList()]);
      notice(success, 'ok');
    }

    async function submitAssign(form) {
      const fd = new FormData(form);
      const action = fd.get('action');
      const val = String(fd.get('value') || '').trim();
      const body = { action };
      if (action === 'progress') {
        const n = Number(val);
        if (!/^\d{1,2}$/.test(val) || n > 99) return notice('Progress must be a whole number from 0 to 99. Submitting the work sets it to 100.', 'error');
        body.progress = n;
      } else if (action === 'block') {
        if (!val) return notice('Explain what is blocking the work.', 'error');
        body.reason = val;
      } else if (action === 'request_changes') {
        if (!val) return notice('Describe the changes needed.', 'error');
        body.feedback = val;
      } else if (action === 'approve') {
        if (val) body.feedback = val;
      } else if (action === 'reassign') {
        const reason = String(fd.get('reason') || '').trim();
        if (!val) return notice('Choose the new assignee.', 'error');
        if (!reason) return notice('Give a reason for the reassignment.', 'error');
        body.newUser = val;
        body.reason = reason;
      }
      const uid = form.dataset.user;
      await run(() => api.post(`/tasks/${encodeURIComponent(st.current)}/assignments/${encodeURIComponent(uid)}/actions`, body), 'Saved.');
    }

    async function submitFile(form) {
      const input = form.querySelector('input[type=file]');
      const file = input.files && input.files[0];
      if (!file) return notice('Choose a file first.', 'error');
      const bar = form.querySelector('.feat-progress--upload');
      const setBar = (p) => { bar.hidden = false; bar.setAttribute('aria-valuenow', String(Math.round(p * 100))); bar.firstElementChild.style.width = Math.round(p * 100) + '%'; };
      const dataUrl = await new Promise((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = () => resolve(reader.result);
        reader.onerror = () => reject(new Error('The file could not be read.'));
        reader.readAsDataURL(file);
      });
      setBar(0.05);
      try {
        await api.upload(`/tasks/${encodeURIComponent(st.current)}/evidence/file`, { fileName: file.name, dataUrl }, setBar);
        form.reset();
        bar.hidden = true;
        await openTask(st.current);
        notice('File uploaded.', 'ok');
      } catch (err) {
        bar.hidden = true;
        notice(err.message || 'Upload failed. Check the file type and size, then try again.', 'error');
      }
    }

    async function downloadEvidence(evId) {
      try {
        const r = await api.get(`/tasks/${encodeURIComponent(st.current)}/evidence/${encodeURIComponent(evId)}/url`);
        const url = safeHref(r.data.url);
        if (!url) throw new Error('The download link is not valid.');
        window.open(url, '_blank', 'noopener');
      } catch (err) { notice(err.message || 'Download failed.', 'error'); }
    }

    function openEditor(task, prefill) {
      const create = !task;
      const t = task || prefill || {};
      detail.innerHTML = `
        <div class="feat-detail-head"><h2>${create ? 'New task' : 'Edit task'}</h2></div>
        <div class="feat-notice" data-notice role="status" aria-live="polite"></div>
        <form class="feat-form feat-form--task" data-form="task">
          <label>Title <input name="title" maxlength="160" required value="${esc(t.title || '')}" /></label>
          <label>Description <textarea name="description" rows="4" maxlength="4000">${esc(t.description || '')}</textarea></label>
          <label>Priority <select name="priority">${opts(PRIORITY)}</select></label>
          <label>Start date <input name="startDate" type="date" value="${esc(t.start_date || '')}" /></label>
          <label>Due date <input name="dueDate" type="date" value="${esc(t.due_date || '')}" /></label>
          <label>Department <select name="departmentId"><option value="">No department</option>${ctx.departments.map((d) => `<option value="${esc(d.id)}"${d.id === t.department_id ? ' selected' : ''}>${esc(d.name)}</option>`).join('')}</select></label>
          ${create ? `<fieldset class="feat-fieldset"><legend>Assign to</legend>${ctx.people.map((p) => `<label class="feat-check"><input type="checkbox" name="assigneeIds" value="${esc(p.user_id)}" /> ${esc(p.full_name)}</label>`).join('') || '<p class="feat-muted">No people available.</p>'}</fieldset>` : ''}
          <div class="feat-actions">
            <button type="submit" class="feat-btn feat-btn--primary">${create ? 'Create task' : 'Save changes'}</button>
            <button type="button" class="feat-btn" data-act="cancel">Cancel</button>
          </div>
        </form>`;
      const form = detail.querySelector('[data-form=task]');
      form.elements.priority.value = t.priority || 'normal';
      form.onsubmit = async (e) => {
        e.preventDefault();
        const fd = new FormData(form);
        const payload = {
          title: String(fd.get('title') || '').trim(),
          description: String(fd.get('description') || ''),
          priority: fd.get('priority'),
          startDate: fd.get('startDate') || null,
          dueDate: fd.get('dueDate') || null,
          departmentId: fd.get('departmentId') || null,
        };
        if (!payload.title) return notice('Enter a title.', 'error');
        if (payload.startDate && payload.dueDate && payload.dueDate < payload.startDate) return notice('The due date cannot be before the start date.', 'error');
        try {
          if (create) {
            payload.assigneeIds = fd.getAll('assigneeIds');
            const r = await api.post('/tasks', payload);
            await loadList();
            await openTask(r.data.id);
          } else {
            await api.patch('/tasks/' + encodeURIComponent(t.id), payload);
            await Promise.all([openTask(t.id), loadList()]);
          }
        } catch (err) { notice(err.message || 'Could not save the task.', 'error'); }
      };
    }

    // ---- events ----------------------------------------------------------
    let searchTimer = null;
    container.addEventListener('input', (e) => {
      if (e.target.matches('[data-f=search]')) {
        clearTimeout(searchTimer);
        searchTimer = setTimeout(() => { st.search = e.target.value; renderList(); }, 200);
      }
    });
    container.addEventListener('change', (e) => {
      if (e.target.matches('[data-f=status]')) { st.status = e.target.value; loadList(); }
      if (e.target.matches('[data-f=priority]')) { st.priority = e.target.value; loadList(); }
      if (e.target.matches('select[name=action]')) {
        const slot = e.target.closest('form').querySelector('.feat-value-slot');
        slot.innerHTML = valueField(e.target.value);
      }
    });
    container.addEventListener('click', async (e) => {
      const tab = e.target.closest('[data-view]');
      if (tab) {
        st.view = tab.dataset.view;
        container.querySelectorAll('[data-view]').forEach((b) => b.setAttribute('aria-selected', String(b === tab)));
        loadList();
        return;
      }
      const retry = e.target.closest('[data-retry]');
      if (retry) { retry.dataset.retry === 'detail' ? openTask(st.current) : loadList(); return; }
      const act = e.target.closest('[data-act]');
      if (act) {
        const a = act.dataset.act;
        if (a === 'new') {
          if (!ctx.referencesReady) { detail.innerHTML = '<p class="feat-muted">Preparing assignment options…</p>'; return referencePromise.then(() => openEditor(null)); }
          return openEditor(null);
        }
        if (a === 'from-template') {
          const tpl = st.templates.find((x) => x.id === act.dataset.id);
          if (tpl && !ctx.referencesReady) { detail.innerHTML = '<p class="feat-muted">Preparing assignment options…</p>'; return referencePromise.then(() => openEditor(null, tpl)); }
          if (tpl) openEditor(null, tpl);
          return;
        }
        if (a === 'tpl-del') {
          if (!window.confirm(`Delete the template "${act.dataset.name}"? Tasks already created from it are not changed.`)) return;
          try { await api.del('/tasks/templates/' + encodeURIComponent(act.dataset.id)); renderTemplates(); }
          catch (er) { const n = container.querySelector('[data-tplnotice]'); if (n) n.textContent = er.message; }
          return;
        }
        if (a === 'dep-del') {
          if (!window.confirm('Remove this dependency?')) return;
          try { await api.del(`/tasks/${encodeURIComponent(st.current)}/dependencies/${encodeURIComponent(act.dataset.id)}`); loadDeps(st.current); }
          catch (er) { notice(er.message, 'error'); }
          return;
        }
        if (a === 'edit') return openEditor(st.detail.task);
        if (a === 'cancel') return renderDetail();
        if (a === 'download') return downloadEvidence(act.dataset.evidence);
        if (a === 'delete') {
          const go = window.E2M && E2M.ui && E2M.ui.confirm ? E2M.ui.confirm({ title: 'Delete this task?', message: 'Its comments, evidence and history will be removed.', confirmText: 'Delete' }) : Promise.resolve(window.confirm('Delete this task?'));
          return Promise.resolve(go).then(async (ok) => {
            if (!ok) return;
            try {
              await api.del('/tasks/' + encodeURIComponent(st.current));
              st.current = null; st.detail = null;
              detail.innerHTML = '<p class="feat-empty">The task was deleted.</p>';
              loadList();
            } catch (err) { notice(err.message || 'Could not delete the task.', 'error'); }
          });
        }
      }
      const row = e.target.closest('[data-task]');
      if (row && !e.target.closest('button, a, form')) openTask(row.dataset.task);
    });
    container.addEventListener('keydown', (e) => {
      const row = e.target.closest && e.target.closest('tr[data-task]');
      if (row && (e.key === 'Enter' || e.key === ' ')) { e.preventDefault(); openTask(row.dataset.task); }
    });
    container.addEventListener('submit', (e) => {
      const form = e.target;
      if (form.dataset.form === 'assign') { e.preventDefault(); return submitAssign(form); }
      if (form.dataset.form === 'file') { e.preventDefault(); return submitFile(form); }
      if (form.dataset.form === 'comment') {
        e.preventDefault();
        const body = String(form.elements.body.value || '').trim();
        if (!body) return notice('Write a comment first.', 'error');
        return run(() => api.post(`/tasks/${encodeURIComponent(st.current)}/comments`, { body }), 'Comment posted.');
      }
      if (form.dataset.form === 'template') {
        e.preventDefault();
        const fd = new FormData(form);
        const payload = { name: String(fd.get('name') || '').trim(), title: String(fd.get('title') || '').trim(), description: String(fd.get('description') || '').trim(), priority: fd.get('priority') };
        api.post('/tasks/templates', payload)
          .then(() => { form.reset(); renderTemplates(); })
          .catch((er) => { const n = container.querySelector('[data-tplnotice]'); if (n) n.textContent = er.message; });
        return;
      }
      if (form.dataset.form === 'dep') {
        e.preventDefault();
        const v = form.elements.dependsOnId.value;
        if (!v) return notice('Choose a task first.', 'error');
        return run(() => api.post(`/tasks/${encodeURIComponent(st.current)}/dependencies`, { dependsOnId: v }), 'Dependency added.');
      }
      if (form.dataset.form === 'note') {
        e.preventDefault();
        const content = String(form.elements.content.value || '').trim();
        if (!content) return notice('Add some content first.', 'error');
        return run(() => api.post(`/tasks/${encodeURIComponent(st.current)}/evidence`, { kind: form.elements.kind.value, content }), 'Evidence added.');
      }
    });

    // List data is the primary content. Load it immediately instead of waiting for the
    // people/departments lookup used only by create/reassign forms.
    const referencePromise = loadReference();
    loadList();
    return { reload: loadList, openTask: (id) => openTask(id) };
  }

  F.tasks = { mount };
})();
