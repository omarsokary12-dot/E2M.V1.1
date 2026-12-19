/*
 * Notification center. Mount: E2MFeatures.notifications.mount(container)
 * Data: GET /notifications (items, unread), POST /notifications/read ({ids} or {all:true}).
 * Links are only followed when they resolve to http(s) URLs on this origin.
 */
(function () {
  'use strict';
  const F = window.E2MFeatures;
  const { api, esc, pick } = F;

  const fmtWhen = (d) => (d ? new Date(d).toLocaleString(undefined, { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' }) : '');
  const localHref = (link) => {
    if (!link) return null;
    try {
      const u = new URL(link, location.href);
      return u.origin === location.origin && ['http:', 'https:'].includes(u.protocol) ? u.pathname + u.search + u.hash : null;
    } catch (_) { return null; }
  };

  function mount(container) {
    let items = [];
    let unreadOnly = false;
    container.classList.add('feat-notifications');
    container.innerHTML = `
      <div class="feat-toolbar">
        <div class="feat-filters">
          <label class="feat-check"><input type="checkbox" data-f="unread" /> Unread only</label>
          <button type="button" class="feat-btn" data-act="all">Mark all as read</button>
        </div>
        <p class="feat-muted" data-count aria-live="polite"></p>
      </div>
      <div data-list aria-live="polite"></div>`;
    const list = container.querySelector('[data-list]');
    const count = container.querySelector('[data-count]');

    function render() {
      const rows = unreadOnly ? items.filter((n) => !n.read_at) : items;
      const unread = items.filter((n) => !n.read_at).length;
      count.textContent = unread ? `${unread} unread` : 'All caught up';
      if (!rows.length) {
        list.innerHTML = `<div class="feat-empty"><p>${unreadOnly ? 'No unread notifications.' : 'No notifications yet. Task assignments, reviews and messages will appear here.'}</p></div>`;
        return;
      }
      list.innerHTML = `<ul class="feat-stack">${rows.map((n) => {
        const href = localHref(n.link);
        return `<li class="feat-item${n.read_at ? '' : ' is-unread'}">
          <div class="feat-row-head"><strong>${esc(n.title)}</strong><span class="feat-muted">${fmtWhen(n.created_at)}</span></div>
          ${n.body ? `<p>${esc(n.body)}</p>` : ''}
          <div class="feat-actions">
            ${href ? `<a class="feat-btn feat-btn--small" href="${esc(href)}">Open</a>` : ''}
            ${n.read_at ? '' : `<button type="button" class="feat-btn feat-btn--small" data-act="read" data-id="${esc(n.id)}">Mark as read</button>`}
          </div></li>`;
      }).join('')}</ul>`;
    }

    async function load() {
      list.innerHTML = '<div class="feat-skeleton" aria-busy="true"><span></span><span></span><span></span></div>';
      try {
        const r = await api.get('/notifications?limit=50');
        items = pick(r.data, 'items');
        render();
      } catch (err) {
        list.innerHTML = `<div class="feat-error" role="alert"><p>${esc(err.message)}</p><button type="button" class="feat-btn" data-retry>Try again</button></div>`;
      }
    }

    async function markRead(body) {
      try {
        await api.post('/notifications/read', body);
        await load();
      } catch (err) {
        count.textContent = err.message || 'Could not update notifications.';
      }
    }

    container.addEventListener('click', (e) => {
      const b = e.target.closest('[data-act]');
      if (b && b.dataset.act === 'read') return markRead({ ids: [b.dataset.id] });
      if (b && b.dataset.act === 'all') return markRead({ all: true });
      if (e.target.closest('[data-retry]')) load();
    });
    container.addEventListener('change', (e) => {
      if (e.target.matches('[data-f=unread]')) { unreadOnly = e.target.checked; render(); }
    });

    load();
    return { reload: load };
  }

  F.notifications = { mount };
})();
