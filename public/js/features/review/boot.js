/*
 * Review queue page. Uses the Tasks feature in its review view, so managers can approve or request changes
 * with the same transition rules as the Tasks page. The server still enforces the reviewer rule (no self-review).
 */
(function () {
  'use strict';
  window.E2MPages = window.E2MPages || {};
window.E2MPages['review'] = async function () {
    const s = await E2M.shell('tasks', { title: 'Review queue', routeId: 'review' });
    if (!s) return;
    const el = s.page;
    const canReview = E2M.me.role === 'owner' || E2M.can('task_approval', 'edit');
    const canReassign = E2M.me.role === 'owner' || E2M.can('task_assignment', 'edit') || E2M.can('task_management', 'edit');
    el.innerHTML = `
      <header class="page-head reveal"><div><h1>Review queue</h1><p>Submitted work waiting for a decision. Approve it, or send it back with feedback. You cannot review your own work.</p></div></header>
      <div id="review-root" class="reveal"></div>`;
    E2M.reveal(el);
    E2MFeatures.tasks.mount(el.querySelector('#review-root'), {
      currentUserId: E2M.me.user.id,
      canReview,
      canReassign,
      canManage: false,
      initialView: 'review',
    });
  };
})();
