/*
 * Recurring-task rule management.
 * Uses the actual Part 1 API v1 contract:
 *   GET    /task-templates
 *   GET    /task-recurrence-rules
 *   POST   /task-recurrence-rules { templateId, cadence, nextRunOn, active }
 *   PATCH  /task-recurrence-rules/:ruleId { active }
 *   DELETE /task-recurrence-rules/:ruleId
 *
 * Important: the current backend persists recurrence RULES. No scheduler was found in
 * the server source, so saving a rule does not promise that future task instances will
 * be generated automatically. The UI states this explicitly.
 */
(function () {
  'use strict';
  const F = window.E2MFeatures;
  const CADENCES = { daily: 'Daily', weekly: 'Weekly', monthly: 'Monthly' };
  const today = () => {
    const d = new Date();
    return new Date(d.getTime() - d.getTimezoneOffset() * 60000).toISOString().slice(0, 10);
  };
  const isDate = (value) => {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(String(value || ''))) return false;
    const d = new Date(value + 'T00:00:00Z');
    return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === value;
  };

  async function render(root, deps) {
    const { api, esc, pick } = deps;
    const canManage = !!deps.canManage;
    const state = { rules: [], templates: [], loading: false, error: '', notice: '' };
    root.classList.add('feat-recurring');

    const templateName = (id) => {
      const t = state.templates.find((item) => item.id === id);
      return t ? (t.name || t.title || 'Untitled template') : 'Unavailable template';
    };

    function draw() {
      const templateOptions = state.templates.map((t) =>
        `<option value="${esc(t.id)}">${esc(t.name || t.title || 'Untitled template')}</option>`
      ).join('');
      const ruleList = state.rules.length
        ? `<ul class="feat-stack">${state.rules.map((r) => {
            const active = r.active !== false;
            const date = r.next_run_on || r.nextRunOn || '';
            const cadence = r.cadence || 'daily';
            return `<li class="feat-item">
              <div class="feat-row-head"><strong>${esc(templateName(r.template_id || r.templateId))}</strong>
                <span class="feat-badge feat-badge--${active ? 'approved' : 'assigned'}">${active ? 'Active' : 'Paused'}</span></div>
              <p class="feat-muted">${esc(CADENCES[cadence] || cadence)} · Next run date: ${esc(date || '—')}</p>
              ${canManage ? `<div class="feat-actions">
                <button type="button" class="feat-btn feat-btn--small" data-act="toggle" data-id="${esc(r.id)}" data-active="${active ? '1' : '0'}">${active ? 'Pause' : 'Resume'}</button>
                <button type="button" class="feat-btn feat-btn--small feat-btn--danger" data-act="delete" data-id="${esc(r.id)}" data-template="${esc(templateName(r.template_id || r.templateId))}">Delete</button>
              </div>` : ''}
            </li>`;
          }).join('')}</ul>`
        : '<div class="feat-empty"><p>No recurrence rules have been saved yet.</p></div>';

      root.innerHTML = `
        <div class="feat-notice" role="status" aria-live="polite" data-rule-notice>${esc(state.notice || '')}</div>
        ${state.error ? `<div class="feat-error" role="alert"><p>${esc(state.error)}</p><button type="button" class="feat-btn" data-act="retry">Try again</button></div>` : ''}
        <div class="feat-unavailable" role="note">
          <strong>Recurrence rules are stored, but automatic task generation is not configured.</strong>
          <p>You can save, pause, resume and delete rules. A server-side scheduler is still required to create future tasks from active rules.</p>
        </div>
        ${canManage ? `<form class="feat-form feat-form--recurring" data-form="recurring" novalidate>
          <h3>New recurrence rule</h3>
          <label for="rec-template">Task template
            <select id="rec-template" name="templateId" required>
              <option value="">Choose a task template</option>${templateOptions}
            </select>
          </label>
          ${state.templates.length ? '' : '<p class="feat-muted">Create a task template before adding a recurrence rule.</p>'}
          <label for="rec-cadence">Repeat
            <select id="rec-cadence" name="cadence" required>${Object.entries(CADENCES).map(([key, label]) => `<option value="${key}">${label}</option>`).join('')}</select>
          </label>
          <label for="rec-date">Next run date
            <input id="rec-date" name="nextRunOn" type="date" min="${today()}" value="${today()}" required />
          </label>
          <label class="feat-check"><input type="checkbox" name="active" checked /> Active</label>
          <div class="feat-actions"><button class="feat-btn feat-btn--primary" type="submit" ${state.templates.length ? '' : 'disabled'}>Save recurrence rule</button></div>
        </form>` : '<p class="feat-muted">You can view recurrence rules. Task-management edit permission is required to change them.</p>'}
        <h3>Saved rules</h3>
        ${state.loading ? '<div class="feat-skeleton" aria-busy="true"><span></span><span></span></div>' : ruleList}`;
    }

    async function load() {
      state.loading = true;
      state.error = '';
      draw();
      try {
        const [templatesResult, rulesResult] = await Promise.all([
          api.get('/task-templates'),
          api.get('/task-recurrence-rules'),
        ]);
        state.templates = pick(templatesResult.data, 'templates');
        state.rules = pick(rulesResult.data, 'rules');
        state.loading = false;
        draw();
      } catch (err) {
        state.loading = false;
        state.error = err && err.message ? err.message : 'Could not load recurrence rules.';
        draw();
      }
    }

    root.addEventListener('submit', async (event) => {
      const form = event.target;
      if (!form || form.dataset.form !== 'recurring') return;
      event.preventDefault();
      const fd = new FormData(form);
      const templateId = String(fd.get('templateId') || '').trim();
      const cadence = String(fd.get('cadence') || '');
      const nextRunOn = String(fd.get('nextRunOn') || '');
      if (!state.templates.some((t) => t.id === templateId)) {
        state.notice = 'Choose an available task template.';
        draw();
        return;
      }
      if (!Object.prototype.hasOwnProperty.call(CADENCES, cadence)) {
        state.notice = 'Choose daily, weekly or monthly recurrence.';
        draw();
        return;
      }
      if (!isDate(nextRunOn) || nextRunOn < today()) {
        state.notice = 'Choose a valid next run date that is today or later.';
        draw();
        return;
      }
      const payload = { templateId, cadence, nextRunOn, active: fd.get('active') === 'on' };
      const submit = form.querySelector('button[type="submit"]');
      if (submit) submit.disabled = true;
      state.notice = '';
      try {
        await api.post('/task-recurrence-rules', payload);
        state.notice = 'Rule saved. Automatic task generation still requires a configured server scheduler.';
        await load();
      } catch (err) {
        state.error = err && err.message ? err.message : 'The recurrence rule was not saved.';
        state.loading = false;
        draw();
      }
    });

    root.addEventListener('click', async (event) => {
      const action = event.target.closest('[data-act]');
      if (!action) return;
      if (action.dataset.act === 'retry') return load();
      const id = action.dataset.id;
      if (!id) return;
      try {
        if (action.dataset.act === 'toggle') {
          await api.patch('/task-recurrence-rules/' + encodeURIComponent(id), { active: action.dataset.active !== '1' });
          state.notice = 'Recurrence rule updated.';
          await load();
        } else if (action.dataset.act === 'delete') {
          const label = action.dataset.template || 'this rule';
          if (!window.confirm('Delete the recurrence rule for ' + label + '?')) return;
          await api.del('/task-recurrence-rules/' + encodeURIComponent(id));
          state.notice = 'Recurrence rule deleted.';
          await load();
        }
      } catch (err) {
        state.error = err && err.message ? err.message : 'The recurrence rule could not be updated.';
        draw();
      }
    });

    await load();
  }

  F.recurring = { render };
})();
