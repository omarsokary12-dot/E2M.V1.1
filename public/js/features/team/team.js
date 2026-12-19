/*
 * Team management: directory with filters, member detail with authorized actions, departments,
 * job titles, and per-person permission grants.
 * Mount: E2MFeatures.team.mount(el, { currentUserId, isOwner, can: { view, edit, manage, grantsView, grantsManage, departments, titles } })
 * The `can` flags come from the page (E2M.can) and are only used to show or hide controls.
 * The server re-checks every action.
 *
 * Routes (server/routes/workspace.js and messages.js):
 *   GET    /workspace/directory                      team_management:view
 *   GET    /workspace/people                         any member (fallback when directory is not allowed)
 *   GET    /workspace/titles                         any member
 *   POST   /workspace/titles {name}                  team_management:edit
 *   PATCH  /workspace/titles/:id {name}              team_management:edit
 *   DELETE /workspace/titles/:id                     team_management:edit
 *   PATCH  /workspace/members/:userId/title {titleId} (any member; server checks the RPC)
 *   PATCH  /workspace/members/:userId/department {departmentId, leader}
 *   PATCH  /workspace/members/:userId/status {status: 'active'|'suspended'}
 *   PATCH  /workspace/members/:userId/role {role}    owner (RPC enforces)
 *   GET    /workspace/departments                    any member
 *   POST   /workspace/departments {name}             departments:edit
 *   DELETE /workspace/departments/:id                departments:edit
 *   GET    /workspace/grants                         permission_management:view
 *   POST   /workspace/grants {userId, permission, level, scope, departmentId}  permission_management:manage
 *   POST   /messages/conversations {kind:'direct', memberIds:[id]} -> {id}
 *
 * Not available in the backend, so not offered: department rename, job-title permission bundles, a
 * custom-role template model, and revoking a grant (no DELETE route for grants).
 */
(function () {
  'use strict';
  const F = window.E2MFeatures;
  const { api, esc, pick } = F;

  // Mirrors PERMISSION_KEYS and LEVELS in server/routes/workspace.js. Replace with GET /permissions/catalog when Part 1 adds it.
  const PERMISSION_KEYS = ['dashboard', 'team_management', 'employee_profiles', 'task_management', 'task_creation', 'task_assignment',
    'task_approval', 'messages', 'reports', 'analytics', 'departments', 'organization', 'notifications', 'settings',
    'invitation_codes', 'permission_management', 'audit_log'];
  const LEVELS = ['none', 'view', 'create', 'edit', 'manage'];
  const ROLE_LABEL = { owner: 'Owner', manager: 'Manager', employee: 'Employee' };
  const STATUS_LABEL = { active: 'Active', suspended: 'Suspended' };
  const fmtDate = (d) => (d ? new Date(d).toLocaleDateString(undefined, { day: 'numeric', month: 'short', year: 'numeric' }) : '—');
  const label = (k) => String(k || '').replace(/_/g, ' ');

  function mount(container, options = {}) {
    const can = Object.assign({ view: false, edit: false, manage: false, grantsView: false, grantsManage: false, departments: false, titles: false }, options.can || {});
    const ctx = { me: options.currentUserId || null, isOwner: !!options.isOwner, can };
    const st = {
      tab: 'directory', people: [], depts: [], titles: [], grants: [],
      directoryMode: 'directory', filters: { q: '', dept: '', role: '', status: '', sort: 'name' },
      selected: null, loaded: false,
    };

    container.classList.add('feat-team');
    container.innerHTML = `
      <div class="feat-tabs" role="tablist" aria-label="Team sections">
        <button type="button" role="tab" data-tab="directory" aria-selected="true">Directory</button>
        <button type="button" role="tab" data-tab="departments" aria-selected="false">Departments</button>
        <button type="button" role="tab" data-tab="titles" aria-selected="false">Job titles</button>
        <button type="button" role="tab" data-tab="permissions" aria-selected="false">Permissions</button>
      </div>
      <div class="feat-team-body" data-body aria-live="polite"></div>`;
    const body = container.querySelector('[data-body]');

    const err = (msg) => `<div class="feat-error" role="alert"><p>${esc(msg)}</p></div>`;
    const skel = () => '<div class="feat-skeleton" aria-busy="true"><span></span><span></span><span></span></div>';

    async function loadCore(onPeopleReady) {
      // Fire all directory lookups together, but don't make the visible directory wait for
      // secondary metadata (departments/job titles) that is only needed in other tabs/forms.
      const peoplePromise = (ctx.can.view ? api.get('/workspace/directory') : api.get('/workspace/people'))
        .then((value) => ({ status: 'fulfilled', value }), (reason) => ({ status: 'rejected', reason }));
      const metadataPromise = Promise.allSettled([api.get('/workspace/departments'), api.get('/workspace/titles')]);
      const people = await peoplePromise;
      st.directoryMode = ctx.can.view && people.status === 'fulfilled' ? 'directory' : 'people';
      st.people = people.status === 'fulfilled' ? pick(people.value.data, 'people') : [];
      st.peopleError = people.status === 'rejected' ? people.reason.message : null;
      st.loaded = true;
      if (typeof onPeopleReady === 'function') onPeopleReady();

      const [depts, titles] = await metadataPromise;
      st.depts = depts.status === 'fulfilled' ? pick(depts.value.data, 'departments') : [];
      st.titles = titles.status === 'fulfilled' ? pick(titles.value.data, 'titles') : [];
    }

    // ---- directory -----------------------------------------------------------
    function filteredPeople() {
      const f = st.filters;
      const q = f.q.trim().toLowerCase();
      let rows = st.people.filter((p) =>
        (!q || String(p.full_name || '').toLowerCase().includes(q) || String(p.job_title || '').toLowerCase().includes(q) || String(p.email || '').toLowerCase().includes(q)) &&
        (!f.dept || p.department === f.dept) &&
        (!f.role || p.security_role === f.role) &&
        (!f.status || p.status === f.status));
      const by = {
        name: (a, b) => String(a.full_name || '').localeCompare(String(b.full_name || '')),
        dept: (a, b) => String(a.department || '').localeCompare(String(b.department || '')) || String(a.full_name || '').localeCompare(String(b.full_name || '')),
        load: (a, b) => (b.active_tasks || 0) - (a.active_tasks || 0),
        overdue: (a, b) => (b.overdue_tasks || 0) - (a.overdue_tasks || 0),
      };
      rows = rows.slice().sort(by[f.sort] || by.name);
      return rows;
    }

    function renderDirectory() {
      const isDir = st.directoryMode === 'directory';
      const depts = [...new Set(st.people.map((p) => p.department).filter(Boolean))].sort();
      const f = st.filters;
      const rows = filteredPeople();
      body.innerHTML = `
        ${st.peopleError ? err(st.peopleError) : ''}
        <div class="feat-filters">
          <input type="search" data-f="q" placeholder="Search name, title or email" aria-label="Search people" value="${esc(f.q)}" />
          <select data-f="dept" aria-label="Department"><option value="">All departments</option>${depts.map((d) => `<option value="${esc(d)}"${d === f.dept ? ' selected' : ''}>${esc(d)}</option>`).join('')}</select>
          ${isDir ? `<select data-f="role" aria-label="Security role"><option value="">All roles</option>${Object.entries(ROLE_LABEL).map(([k, v]) => `<option value="${k}"${k === f.role ? ' selected' : ''}>${v}</option>`).join('')}</select>
          <select data-f="status" aria-label="Membership status"><option value="">Any status</option>${Object.entries(STATUS_LABEL).map(([k, v]) => `<option value="${k}"${k === f.status ? ' selected' : ''}>${v}</option>`).join('')}</select>` : ''}
          <select data-f="sort" aria-label="Sort by"><option value="name"${f.sort === 'name' ? ' selected' : ''}>Name</option><option value="dept"${f.sort === 'dept' ? ' selected' : ''}>Department</option>${isDir ? `<option value="load"${f.sort === 'load' ? ' selected' : ''}>Open tasks</option><option value="overdue"${f.sort === 'overdue' ? ' selected' : ''}>Overdue</option>` : ''}</select>
        </div>
        <p class="feat-muted" aria-live="polite">${rows.length} of ${st.people.length} people${isDir ? '' : ' · role, status and task counts are shown to people with team access'}</p>
        ${rows.length ? `<div class="feat-table-wrap"><table class="feat-table">
          <caption class="sr-only">Team members</caption>
          <thead><tr><th scope="col">Name</th><th scope="col">Title</th><th scope="col">Department</th>${isDir ? '<th scope="col">Role</th><th scope="col">Status</th><th scope="col">Open</th><th scope="col">Overdue</th>' : ''}</tr></thead>
          <tbody>${rows.map((p) => `<tr class="feat-row${st.selected === p.user_id ? ' is-selected' : ''}" data-person="${esc(p.user_id)}" tabindex="0">
            <th scope="row" data-label="Name">${esc(p.full_name)}</th>
            <td data-label="Title">${esc(p.job_title || '—')}</td>
            <td data-label="Department">${esc(p.department || '—')}</td>
            ${isDir ? `<td data-label="Role">${esc(ROLE_LABEL[p.security_role] || p.security_role || '—')}</td>
            <td data-label="Status">${esc(STATUS_LABEL[p.status] || p.status || '—')}</td>
            <td data-label="Open">${p.active_tasks ?? '—'}</td>
            <td data-label="Overdue">${p.overdue_tasks ?? '—'}</td>` : ''}
          </tr>`).join('')}</tbody></table></div>` : '<div class="feat-empty"><p>No people match these filters.</p></div>'}
        <aside class="feat-member" data-member aria-label="Member details" ${st.selected ? '' : 'hidden'}></aside>`;
      if (st.selected) renderMember();
    }

    // ---- member detail and actions --------------------------------------------
    function renderMember() {
      const p = st.people.find((x) => x.user_id === st.selected);
      const el = container.querySelector('[data-member]');
      if (!p || !el) return;
      el.hidden = false;
      const isSelf = p.user_id === ctx.me;
      const dir = st.directoryMode === 'directory';
      el.innerHTML = `
        <div class="feat-detail-head">
          <div><h2>${esc(p.full_name)}</h2><p class="feat-muted">${esc(p.email || '')}</p></div>
          <button type="button" class="feat-btn feat-btn--small" data-act="close-member">Close</button>
        </div>
        <dl class="feat-dl">
          <dt>Display job title</dt><dd>${esc(p.job_title || '—')} <span class="feat-muted">(shown to people; does not grant access)</span></dd>
          <dt>Department</dt><dd>${esc(p.department || '—')}</dd>
          ${dir ? `<dt>Security role</dt><dd>${esc(ROLE_LABEL[p.security_role] || p.security_role || '—')} <span class="feat-muted">(controls access)</span></dd>
          <dt>Status</dt><dd>${esc(STATUS_LABEL[p.status] || p.status || '—')}</dd>
          <dt>Joined</dt><dd>${esc(fmtDate(p.joined_at))}</dd>
          <dt>Open tasks</dt><dd>${p.active_tasks ?? '—'}</dd>
          <dt>Overdue</dt><dd>${p.overdue_tasks ?? '—'}</dd>
          <dt>Completed</dt><dd>${p.completed_tasks ?? '—'}</dd>` : ''}
        </dl>
        <div class="feat-actions">
          ${isSelf ? '' : '<button type="button" class="feat-btn" data-act="message">Message</button>'}
          <a class="feat-btn" href="/tasks.html">Tasks</a>
        </div>
        <div class="feat-notice" data-mnotice role="status" aria-live="polite"></div>
        ${ctx.can.edit && !isSelf ? memberEditor(p) : ''}
        ${ctx.isOwner && !isSelf && dir ? `<section class="feat-section"><h3>Security role</h3>
          <form class="feat-form" data-form="role"><label>Role <select name="role">${Object.entries(ROLE_LABEL).map(([k, v]) => `<option value="${k}"${k === p.security_role ? ' selected' : ''}>${v}</option>`).join('')}</select></label>
          <button type="submit" class="feat-btn">Change role</button></form></section>` : ''}
        ${ctx.can.grantsView ? `<section class="feat-section"><h3>Permissions</h3><div data-grants>${skel()}</div>${ctx.can.grantsManage && !isSelf ? grantForm() : ''}</section>` : ''}`;
      if (ctx.can.grantsView) loadGrantsFor(p.user_id);
    }

    function memberEditor(p) {
      return `<section class="feat-section"><h3>Manage</h3>
        <form class="feat-form" data-form="title"><label>Job title <select name="titleId"><option value="">No title</option>${st.titles.map((t) => `<option value="${esc(t.id)}"${t.name === p.job_title ? ' selected' : ''}>${esc(t.name)}</option>`).join('')}</select></label>
          <button type="submit" class="feat-btn">Save title</button></form>
        <form class="feat-form" data-form="dept"><label>Department <select name="departmentId"><option value="">No department</option>${st.depts.map((d) => `<option value="${esc(d.id)}"${d.name === p.department ? ' selected' : ''}>${esc(d.name)}</option>`).join('')}</select></label>
          <label class="feat-check"><input type="checkbox" name="leader" /> Department leader</label>
          <button type="submit" class="feat-btn">Save department</button></form>
        ${p.status === 'suspended'
          ? '<button type="button" class="feat-btn" data-act="status" data-status="active">Restore access</button>'
          : '<button type="button" class="feat-btn feat-btn--danger" data-act="status" data-status="suspended">Suspend access</button>'}
      </section>`;
    }

    function grantRevoke(g) {
      if (!ctx.can.grantsManage || g.level === 'none') return '';
      return `<button type="button" class="feat-btn feat-btn--small feat-btn--danger" data-act="revoke" data-user="${esc(g.user_id)}" data-perm="${esc(g.permission_key)}" data-scope="${esc(g.scope)}" data-dept="${esc(g.department_id || '')}">Remove</button>`;
    }

    function grantForm() {
      return `<form class="feat-form" data-form="grant">
        <label>Permission <select name="permission">${PERMISSION_KEYS.map((k) => `<option value="${k}">${esc(label(k))}</option>`).join('')}</select></label>
        <label>Level <select name="level">${LEVELS.map((k) => `<option value="${k}">${esc(label(k))}</option>`).join('')}</select></label>
        <label>Scope <select name="scope"><option value="workspace">Whole company</option><option value="department">One department</option></select></label>
        <label>Department <select name="departmentId"><option value="">Choose a department</option>${st.depts.map((d) => `<option value="${esc(d.id)}">${esc(d.name)}</option>`).join('')}</select></label>
        <button type="submit" class="feat-btn feat-btn--primary">Grant permission</button>
      </form>`;
    }

    async function loadGrantsFor(userId) {
      const el = container.querySelector('[data-grants]');
      if (!el) return;
      try {
        const r = await api.get('/workspace/grants');
        const rows = pick(r.data, 'grants').filter((g) => g.user_id === userId);
        el.innerHTML = rows.length
          ? `<ul class="feat-stack">${rows.map((g) => `<li class="feat-item"><strong>${esc(label(g.permission_key))}</strong>: ${esc(label(g.level))} · ${g.scope === 'department' ? 'department' : 'company-wide'} ${grantRevoke(g)}</li>`).join('')}</ul>`
          : '<p class="feat-muted">No extra permissions granted. Role defaults apply.</p>';
      } catch (e) {
        el.innerHTML = err(e.message);
      }
    }

    function notifyMember(msg, kind) {
      const n = container.querySelector('[data-mnotice]');
      if (!n) return;
      n.className = 'feat-notice' + (kind ? ' feat-notice--' + kind : '');
      n.textContent = msg || '';
    }

    async function afterChange(msg) {
      await loadCore();
      renderDirectory();
      notifyMember(msg, 'ok');
    }

    // ---- departments and titles ----------------------------------------------
    async function renderDepartments() {
      const dirCount = (name) => st.people.filter((p) => p.department === name).length;
      body.innerHTML = `
        ${ctx.can.departments ? `<form class="feat-form feat-inline" data-form="dept-new"><label>New department <input name="name" maxlength="80" required /></label><button type="submit" class="feat-btn feat-btn--primary">Add department</button></form>` : ''}
        <div class="feat-notice" data-dnotice role="status"></div>
        ${st.depts.length ? `<ul class="feat-stack">${st.depts.map((d) => `<li class="feat-item feat-row-head"><span><strong>${esc(d.name)}</strong> <span class="feat-muted">${dirCount(d.name)} people</span></span>
          ${ctx.can.departments ? `<button type="button" class="feat-btn feat-btn--small feat-btn--danger" data-act="dept-del" data-id="${esc(d.id)}" data-name="${esc(d.name)}">Delete</button>` : ''}</li>`).join('')}</ul>`
          : '<div class="feat-empty"><p>No departments yet.</p></div>'}
        <p class="feat-muted">Renaming a department is not available: the backend has no route for it.</p>`;
    }

    async function renderTitles() {
      body.innerHTML = `
        ${ctx.can.titles ? `<form class="feat-form feat-inline" data-form="title-new"><label>New job title <input name="name" maxlength="80" required /></label><button type="submit" class="feat-btn feat-btn--primary">Add title</button></form>` : ''}
        <div class="feat-notice" data-tnotice role="status"></div>
        ${st.titles.length ? `<ul class="feat-stack">${st.titles.map((t) => `<li class="feat-item feat-row-head">
          ${ctx.can.titles ? `<form class="feat-inline" data-form="title-rename" data-id="${esc(t.id)}"><input name="name" maxlength="80" value="${esc(t.name)}" aria-label="Job title name" /><button type="submit" class="feat-btn feat-btn--small">Rename</button></form>
          <button type="button" class="feat-btn feat-btn--small feat-btn--danger" data-act="title-del" data-id="${esc(t.id)}" data-name="${esc(t.name)}">Delete</button>` : `<strong>${esc(t.name)}</strong>`}</li>`).join('')}</ul>`
          : '<div class="feat-empty"><p>No job titles yet.</p></div>'}`;
    }

    async function renderPermissions() {
      if (!ctx.can.grantsView) { body.innerHTML = '<div class="feat-empty"><p>You need permission management access to view grants.</p></div>'; return; }
      body.innerHTML = skel();
      try {
        const r = await api.get('/workspace/grants');
        st.grants = pick(r.data, 'grants');
        const names = Object.fromEntries(st.people.map((p) => [p.user_id, p.full_name]));
        const byUser = {};
        for (const g of st.grants) (byUser[g.user_id] = byUser[g.user_id] || []).push(g);
        body.innerHTML = `
          <p class="feat-muted">Permissions granted on top of each person's role. Custom role templates are not available: the backend has no role-template model.</p>
          ${Object.keys(byUser).length ? `<ul class="feat-stack">${Object.entries(byUser).map(([uid, gs]) => `<li class="feat-item"><strong>${esc(names[uid] || 'Former member')}</strong>
            <ul class="feat-list-plain">${gs.map((g) => `<li><span>${esc(label(g.permission_key))}</span><span class="feat-muted">${esc(label(g.level))} · ${g.scope === 'department' ? 'department' : 'company-wide'}</span> ${grantRevoke(g)}</li>`).join('')}</ul></li>`).join('')}</ul>`
            : '<div class="feat-empty"><p>No extra permissions have been granted.</p></div>'}
          ${ctx.can.grantsManage ? `<h3>Grant a permission</h3><p class="feat-muted">Choose a person from the directory and use their detail panel to grant a permission.</p>` : ''}`;
      } catch (e) {
        body.innerHTML = err(e.message);
      }
    }

    async function show(tab) {
      st.tab = tab;
      container.querySelectorAll('[role=tab]').forEach((b) => b.setAttribute('aria-selected', String(b.dataset.tab === tab)));
      if (tab === 'directory') { renderDirectory(); return; }
      if (tab === 'departments') return renderDepartments();
      if (tab === 'titles') return renderTitles();
      if (tab === 'permissions') return renderPermissions();
    }

    async function openMessage(userId) {
      try {
        const r = await api.post('/messages/conversations', { kind: 'direct', memberIds: [userId] });
        const id = r.data && r.data.id;
        if (!id) throw new Error('The conversation could not be opened.');
        const target = '/messages.html?c=' + encodeURIComponent(id);
        if (window.E2MPageRouter) window.E2MPageRouter.navigate(target);
        else window.location.href = target;
      } catch (e) { notifyMember(e.message || 'Could not start a conversation.', 'error'); }
    }

    // ---- events --------------------------------------------------------------
    container.addEventListener('click', async (e) => {
      const tab = e.target.closest('[role=tab]');
      if (tab) return show(tab.dataset.tab);
      const row = e.target.closest('tr[data-person]');
      if (row && !e.target.closest('button,a,form')) { st.selected = row.dataset.person; renderDirectory(); return; }
      const act = e.target.closest('[data-act]');
      if (!act) return;
      const a = act.dataset.act;
      if (a === 'close-member') { st.selected = null; renderDirectory(); return; }
      if (a === 'revoke') {
        if (!window.confirm('Remove this extra permission? The person keeps their role defaults. The backend keeps the grant row, set to None.')) return;
        const scope = act.dataset.scope;
        try {
          await api.post('/workspace/grants', { userId: act.dataset.user, permission: act.dataset.perm, level: 'none', scope, departmentId: scope === 'department' ? act.dataset.dept : null });
          if (st.tab === 'permissions') renderPermissions(); else if (st.selected) loadGrantsFor(st.selected);
        } catch (er) { notifyMember(er.message, 'error'); }
        return;
      }
      if (a === 'message') return openMessage(st.selected);
      if (a === 'status') {
        try {
          await api.patch(`/workspace/members/${encodeURIComponent(st.selected)}/status`, { status: act.dataset.status });
          await afterChange(act.dataset.status === 'suspended' ? 'Access suspended.' : 'Access restored.');
        } catch (er) { notifyMember(er.message, 'error'); }
        return;
      }
      if (a === 'dept-del') {
        if (!window.confirm(`Delete the department "${act.dataset.name}"? People in it are not deleted.`)) return;
        try { await api.del(`/workspace/departments/${encodeURIComponent(act.dataset.id)}`); await loadCore(); renderDepartments(); }
        catch (er) { container.querySelector('[data-dnotice]').textContent = er.message; }
        return;
      }
      if (a === 'title-del') {
        if (!window.confirm(`Delete the job title "${act.dataset.name}"? People keep their history, but lose this title.`)) return;
        try { await api.del(`/workspace/titles/${encodeURIComponent(act.dataset.id)}`); await loadCore(); renderTitles(); }
        catch (er) { container.querySelector('[data-tnotice]').textContent = er.message; }
      }
    });

    container.addEventListener('input', (e) => {
      if (e.target.matches('[data-f=q]')) { st.filters.q = e.target.value; renderDirectory(); const i = container.querySelector('[data-f=q]'); if (i) { i.focus(); i.setSelectionRange(i.value.length, i.value.length); } }
    });
    container.addEventListener('change', (e) => {
      const f = e.target.dataset.f;
      if (f && f !== 'q' && f in st.filters) { st.filters[f] = e.target.value; renderDirectory(); }
    });

    container.addEventListener('submit', async (e) => {
      const form = e.target;
      const kind = form.dataset.form;
      if (!kind) return;
      e.preventDefault();
      const fd = new FormData(form);
      try {
        if (kind === 'title') {
          await api.patch(`/workspace/members/${encodeURIComponent(st.selected)}/title`, { titleId: fd.get('titleId') || null });
          return afterChange('Job title saved.');
        }
        if (kind === 'dept') {
          await api.patch(`/workspace/members/${encodeURIComponent(st.selected)}/department`, { departmentId: fd.get('departmentId') || null, leader: fd.get('leader') === 'on' });
          return afterChange('Department saved.');
        }
        if (kind === 'role') {
          await api.patch(`/workspace/members/${encodeURIComponent(st.selected)}/role`, { role: fd.get('role') });
          return afterChange('Role changed.');
        }
        if (kind === 'grant') {
          const scope = fd.get('scope');
          if (scope === 'department' && !fd.get('departmentId')) return notifyMember('Choose a department for a department-scoped grant.', 'error');
          await api.post('/workspace/grants', {
            userId: st.selected, permission: fd.get('permission'), level: fd.get('level'), scope,
            departmentId: scope === 'department' ? fd.get('departmentId') : null,
          });
          await loadGrantsFor(st.selected);
          return notifyMember('Permission granted.', 'ok');
        }
        if (kind === 'dept-new') {
          await api.post('/workspace/departments', { name: String(fd.get('name') || '').trim() });
          form.reset();
          await loadCore();
          return renderDepartments();
        }
        if (kind === 'title-new') {
          await api.post('/workspace/titles', { name: String(fd.get('name') || '').trim() });
          form.reset();
          await loadCore();
          return renderTitles();
        }
        if (kind === 'title-rename') {
          await api.patch(`/workspace/titles/${encodeURIComponent(form.dataset.id)}`, { name: String(fd.get('name') || '').trim() });
          await loadCore();
          return renderTitles();
        }
      } catch (er) {
        const target = kind.startsWith('title') ? container.querySelector('[data-tnotice]') : kind.startsWith('dept-new') ? container.querySelector('[data-dnotice]') : null;
        if (target) target.textContent = er.message; else notifyMember(er.message, 'error');
      }
    });

    body.innerHTML = skel();
    loadCore(() => show('directory'));
    return { reload: () => loadCore().then(() => show(st.tab)) };
  }

  F.team = { mount };
})();
