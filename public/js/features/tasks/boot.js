/*
 * Boots the Tasks page using the existing core.js shell (E2M.shell, E2M.can, E2M.me),
 * then mounts the Part 3 tasks feature. Permission flags come from the server-supplied
 * session (E2M.can reads session.permissions). The server still enforces every rule.
 */
(function () {
  'use strict';
  window.E2MPages = window.E2MPages || {};
window.E2MPages['tasks'] = async function () {
    const s = await E2M.shell('tasks', { title: 'Tasks' });
    if (!s) return;
    const el = s.page;
    // Keys match the permission checks in supabase/migrations/002_multi_tenant.sql
    const canCreate = E2M.can('task_creation', 'create');
    const canReview = E2M.can('task_approval', 'edit');
    const canReassign = E2M.can('task_assignment', 'edit') || E2M.can('task_management', 'edit');
    el.innerHTML = `
      <header class="page-head reveal"><div><h1>Tasks</h1><p>${E2M.me.role === 'employee' && !E2M.can('task_management') ? 'Work assigned to you and your team.' : 'Everything you can see in the company.'}</p></div></header>
      <div id="tasks-root" class="reveal"></div>`;
    E2M.reveal(el);
    E2MFeatures.tasks.mount(el.querySelector('#tasks-root'), {
      currentUserId: E2M.me.user.id,
      canReview,
      canReassign,
      canManage: canCreate,
      canManageRecurring: E2M.can('task_management', 'edit'),
    });
  };
})();
