/*
 * Boots the Team page on the existing core.js shell. Permission flags come from E2M.can.
 * The server enforces every check. These flags only decide which controls are shown.
 */
(function () {
  'use strict';
  window.E2MPages = window.E2MPages || {};
window.E2MPages['team'] = async function () {
    const s = await E2M.shell('team', { title: 'Team' });
    if (!s) return;
    const el = s.page;
    const isOwner = E2M.me.role === 'owner';
    el.innerHTML = `
      <header class="page-head reveal"><div><h1>Team</h1><p>People, departments, job titles and the permissions granted to each person.</p></div></header>
      <div id="team-root" class="reveal"></div>`;
    E2M.reveal(el);
    E2MFeatures.team.mount(el.querySelector('#team-root'), {
      currentUserId: E2M.me.user.id,
      isOwner,
      can: {
        view: isOwner || E2M.can('team_management', 'view'),
        edit: isOwner || E2M.can('team_management', 'edit'),
        manage: isOwner || E2M.can('team_management', 'manage'),
        grantsView: isOwner || E2M.can('permission_management', 'view'),
        grantsManage: isOwner || E2M.can('permission_management', 'manage'),
        departments: isOwner || E2M.can('departments', 'edit'),
        titles: isOwner || E2M.can('team_management', 'edit'),
      },
    });
  };
})();
