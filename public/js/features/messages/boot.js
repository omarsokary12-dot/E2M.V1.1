/*
 * Boots the Messages page on the existing core.js shell (E2M.shell, E2M.can, E2M.me).
 * Group creation is allowed when the server-side messages permission is held.
 * The server re-checks it in create_conversation.
 */
(function () {
  'use strict';
  window.E2MPages = window.E2MPages || {};
window.E2MPages['messages'] = async function () {
    const s = await E2M.shell('messages', { title: 'Messages' });
    if (!s) return;
    const el = s.page;
    const canGroup = E2M.can('messages', 'create');
    el.innerHTML = `
      <header class="page-head reveal"><div><h1>Messages</h1><p>Private conversations. Only people in a conversation can read it, including managers.</p></div></header>
      <div id="messages-root" class="reveal"></div>`;
    E2M.reveal(el);
    E2MFeatures.messages.mount(el.querySelector('#messages-root'), {
      currentUserId: E2M.me.user.id,
      canGroup,
      routeKey: window.E2MPageRouter ? window.E2MPageRouter.currentKey() : 'messages',
    });
  };
})();
