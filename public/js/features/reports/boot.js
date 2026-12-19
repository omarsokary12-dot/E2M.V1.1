/*
 * Reports page boot. Permission flags come from E2M.can. The server enforces the export permission.
 */
(function () {
  'use strict';
  window.E2MPages = window.E2MPages || {};
window.E2MPages['reports'] = async function () {
    const s = await E2M.shell('reports', { title: 'Reports' });
    if (!s) return;
    const el = s.page;
    el.innerHTML = `
      <header class="page-head reveal"><div><h1>Reports</h1><p>Filter, summarise and export work. Every number comes from the tasks you are allowed to see.</p></div></header>
      <div id="reports-root" class="reveal"></div>`;
    E2M.reveal(el);
    E2MFeatures.reports.mount(el.querySelector('#reports-root'), {
      canExport: E2M.me.role === 'owner' || E2M.can('reports', 'view'),
      canAnalytics: E2M.me.role === 'owner' || E2M.can('analytics', 'view'),
    });
  };
})();
