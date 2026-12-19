const safeLink = (l) => { try { const u = new URL(l || '#', location.href); return u.origin === location.origin && ['http:', 'https:'].includes(u.protocol) ? u.pathname + u.search + u.hash : '#'; } catch (_) { return '#'; } };
window.E2MPages = window.E2MPages || {};
window.E2MPages['notifications'] = async function () {
  const s = await E2M.shell('notifications', { title: 'Notifications' });
  if (!s) return;
  const el = s.page;
  el.innerHTML = `<header class="page-head reveal"><div><h1>Notifications</h1><p>Assignments, review decisions, messages and deadlines that affect you.</p></div><button class="btn btn-ghost" type="button" id="all">Mark all as read</button></header>
    <section class="card reveal" id="list">${E2M.skeleton(4, 56)}</section>
    <section class="card reveal" style="margin-top:1rem"><h2 style="margin-bottom:.5rem">Email updates</h2><p class="muted small">Choose how you want to hear about updates. Email delivery is available once your company enables it.</p>
      <label class="check"><input type="checkbox" id="pref-in" checked /> <span>Show in E2M</span></label><label class="check" style="margin-top:.4rem"><input type="checkbox" id="pref-mail" /> <span>Email me (when enabled)</span></label><div style="margin-top:.6rem"><button class="btn btn-soft btn-sm" id="pref-save" type="button">Save preferences</button></div></section>`;
  E2M.reveal(el);
  const load = async () => {
    const r = await E2M.get('/notifications?limit=60');
    const box = el.querySelector('#list');
    box.innerHTML = r.items.length ? `<ul class="list">${r.items.map((n) => `<li style="${n.read_at ? '' : 'background:var(--teal-50);border-radius:12px;padding-inline:.6rem'}"><div style="flex:1;min-width:200px"><a class="strong" href="${E2M.esc(safeLink(n.link))}" data-id="${n.id}">${E2M.esc(n.title)}</a><div class="small muted">${E2M.relTime(n.created_at)}</div></div>${n.read_at ? '' : `<button class="btn btn-ghost btn-sm" data-read="${n.id}" type="button">Mark read</button>`}</li>`).join('')}</ul>` : E2M.empty('You are all caught up', 'New assignments and updates will show up here.');
  };
  el.addEventListener('click', async (e) => {
    const r = e.target.closest('[data-read]');
    if (r) { await E2M.post('/notifications/read', { ids: [r.dataset.read] }).catch(() => {}); load(); }
  });
  el.querySelector('#all').addEventListener('click', async () => { await E2M.post('/notifications/read', { all: true }); E2M.toast('All notifications marked as read.'); load(); });
  el.querySelector('#pref-save').addEventListener('click', async () => {
    try { await E2M.put('/notifications/preferences', { inApp: el.querySelector('#pref-in').checked, email: el.querySelector('#pref-mail').checked }); E2M.toast('Preferences saved.'); }
    catch (err) { E2M.toast(err.message, 'error'); }
  });
  const p = await E2M.get('/notifications/preferences').catch(() => null);
  if (p) { el.querySelector('#pref-in').checked = p.in_app; el.querySelector('#pref-mail').checked = p.email; }
  await load().catch((err) => E2M.showError(el.querySelector('#list'), err.message));
};
