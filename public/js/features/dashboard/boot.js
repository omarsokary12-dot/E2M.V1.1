/*
 * Boots the Dashboard page on the existing core.js shell. The feature decides role-specific
 * content from the server-computed analytics scope, not from client-side role checks.
 */
(function () {
  'use strict';
  window.E2MPages = window.E2MPages || {};
window.E2MPages['dashboard'] = async function () {
    const s = await E2M.shell('dashboard', { title: 'Dashboard' });
    if (!s) return;
    const el = s.page;
    el.innerHTML = `<div id="dashboard-root" class="reveal"></div>`;
    E2M.reveal(el);
    E2MFeatures.dashboard.mount(el.querySelector('#dashboard-root'), { currentUserId: E2M.me.user.id });
  };
})();
