/*
 * Messaging feature: conversation list, thread with history and "load earlier", send,
 * read marking, and new direct or group conversations.
 * Mount: E2MFeatures.messages.mount(el, { currentUserId, canGroup, transport? })
 *
 * Routes (server/routes/messages.js):
 *   GET  /messages/conversations                       -> { conversations: [{id, kind, label, memberCount, otherUserId, lastMessage, unread}] }
 *   POST /messages/conversations  {kind,title,memberIds} -> { id }
 *   GET  /messages/conversations/:id/messages?limit&before -> { messages: [{id, sender_id, body, created_at, senderName, mine}], nextCursor }
 *   POST /messages/conversations/:id/messages {body}   -> { id, body, created_at }
 *   POST /messages/conversations/:id/read               -> { marked }
 *   GET  /workspace/people                              -> [{user_id, full_name, job_title, department, status}]
 *
 * Access: RLS limits conversations and messages to their members. The server enforces
 * membership and group permission (create_conversation checks messages:create for groups).
 *
 * Not available in the backend, so NOT offered here: attachments (no column on messages),
 * group member lists and membership changes (no route), and read receipts for other people
 * (message_reads is readable only by its own reader).
 *
 * Live updates: the default transport polls every 5 seconds while the tab is visible.
 * A Supabase Realtime transport can be passed as options.transport:
 *   { subscribe(conversationId, onNewMessage) -> unsubscribeFn }. It is not wired in this build.
 */
(function () {
  'use strict';
  const F = window.E2MFeatures;
  const { api, esc, pick } = F;

  const fmtTime = (d) => (d ? new Date(d).toLocaleString(undefined, { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' }) : '');
  const initials = (s) => String(s || '?').trim().split(/\s+/).slice(0, 2).map((x) => x[0]).join('').toUpperCase() || '?';

  function mount(container, options = {}) {
    const ctx = { currentUserId: options.currentUserId || null, canGroup: !!options.canGroup, transport: options.transport || null };
    const routeKey = options.routeKey || 'messages';
    let routeIsActive = true;
    const st = { convs: [], active: null, messages: [], nextCursor: null, people: [], lastSig: '', pollTimer: null, unsub: null };

    container.classList.add('feat-messages');
    container.innerHTML = `
      <header class="feat-msg-workspace-head">
        <div><span class="feat-msg-eyebrow"><span></span> TEAM COMMUNICATION</span><h2>Keep your team aligned.</h2><p>Decisions, updates and conversations in one focused workspace.</p></div>
        <div class="feat-msg-workspace-stat"><strong data-conv-count>—</strong><span>conversations</span></div>
      </header>
      <div class="feat-msg-layout">
        <section class="feat-msg-list" aria-label="Conversations">
          <div class="feat-msg-listhead">
            <div><h2>Conversations</h2><p>Team inbox · <span data-unread-total>0 unread</span></p></div>
            <button type="button" class="feat-btn feat-btn--primary" data-act="new"><span aria-hidden="true">＋</span> New message</button>
          </div>
          <div data-convs aria-live="polite"></div>
        </section>
        <section class="feat-msg-thread" aria-label="Conversation" data-thread-pane>
          <div class="feat-empty feat-msg-welcome" data-empty>
            <span class="feat-msg-welcome__icon" aria-hidden="true">✦</span>
            <h3>Your team's signal, in one place.</h3>
            <p>Choose a conversation to pick up the thread, or start a new one.</p>
          </div>
          <div class="feat-msg-active" data-active hidden>
            <header class="feat-msg-head">
              <button type="button" class="feat-btn feat-btn--small feat-msg-back" data-act="back" aria-label="Back to conversations">Back</button>
              <span class="feat-msg-peer" data-peer-avatar aria-hidden="true">E2</span>
              <div class="feat-msg-peer-meta"><h2 data-title></h2><p class="feat-muted" data-sub></p></div>
              <span class="feat-msg-secure"><span></span> Private workspace</span>
            </header>
            <div class="feat-msg-notice" data-notice role="status" aria-live="polite"></div>
            <div class="feat-msg-log" data-log role="log" aria-live="polite"></div>
            <form class="feat-msg-composer" data-form="send">
              <label class="sr-only" for="feat-msg-body">Message</label>
              <textarea id="feat-msg-body" name="body" rows="1" maxlength="2000" placeholder="Write a message"></textarea>
              <button type="submit" class="feat-btn feat-btn--primary" data-send>Send</button>
            </form>
          </div>
        </section>
      </div>`;
    const convsEl = container.querySelector('[data-convs]');
    const emptyEl = container.querySelector('[data-empty]');
    convsEl.innerHTML = '<div class="feat-skeleton" aria-busy="true"><span></span><span></span><span></span></div>';
    const activeEl = container.querySelector('[data-active]');
    const logEl = container.querySelector('[data-log]');
    const noticeEl = container.querySelector('[data-notice]');
    const bodyEl = container.querySelector('#feat-msg-body');
    const sendBtn = container.querySelector('[data-send]');

    const notice = (text, kind) => { noticeEl.className = 'feat-msg-notice' + (kind ? ' feat-notice--' + kind : ''); noticeEl.textContent = text || ''; };

    function renderConvs() {
      const count = container.querySelector('[data-conv-count]');
      const unreadCount = st.convs.reduce((sum, c) => sum + (Number(c.unread) || 0), 0);
      const unreadEl = container.querySelector('[data-unread-total]');
      if (count) count.textContent = String(st.convs.length);
      if (unreadEl) unreadEl.textContent = unreadCount + ' unread';
      if (!st.convs.length) { convsEl.innerHTML = '<div class="feat-empty"><p>No conversations yet.</p><span class="feat-muted">Start a direct or group conversation with your team.</span></div>'; return; }
      convsEl.innerHTML = `<ul class="feat-msg-convs">${st.convs.map((c, i) => `
        <li><button type="button" class="feat-msg-conv${st.active === c.id ? ' is-active' : ''}" data-open="${esc(c.id)}" aria-pressed="${st.active === c.id}">
          <span class="feat-avatar feat-avatar--tone-${i % 5}">${esc(initials(c.label))}</span>
          <span class="feat-msg-conv-meta">
            <strong>${esc(c.label)}</strong>
            <span class="feat-muted">${c.lastMessage ? (c.lastMessage.mine ? 'You: ' : '') + esc(c.lastMessage.body) : 'Start the conversation'}</span>
          </span>
          ${c.unread ? `<span class="feat-unread" aria-label="${c.unread} unread">${c.unread}</span>` : ''}
          <span class="feat-msg-kind">${c.kind === 'group' ? `GROUP · ${c.memberCount}` : 'DIRECT'}</span>
        </button></li>`).join('')}</ul>`;
    }

    async function loadConvs() {
      try {
        const r = await api.get('/messages/conversations');
        st.convs = pick(r.data, 'conversations');
        renderConvs();
      } catch (err) {
        convsEl.innerHTML = `<div class="feat-error" role="alert"><p>${esc(err.message)}</p><button type="button" class="feat-btn" data-retry="convs">Try again</button></div>`;
      }
    }

    function renderMessages(scrollToEnd) {
      if (!st.messages.length) { logEl.innerHTML = '<p class="feat-muted feat-center">No messages yet.</p>'; return; }
      const earlier = st.nextCursor ? '<button type="button" class="feat-btn feat-btn--small feat-center" data-act="earlier">Load earlier messages</button>' : '';
      logEl.innerHTML = earlier + st.messages.map((m) => `
        <div class="feat-bubble-row ${m.mine ? 'is-mine' : ''}">
          <div class="feat-bubble">
            ${m.mine ? '' : `<div class="feat-muted feat-sender">${esc(m.senderName)}</div>`}
            <div class="feat-body">${esc(m.body)}</div>
            <div class="feat-muted feat-time">${fmtTime(m.created_at)}</div>
          </div>
        </div>`).join('');
      if (scrollToEnd) logEl.scrollTop = logEl.scrollHeight;
    }

    async function loadThread({ older = false, scroll = true } = {}) {
      if (!st.active) return;
      const conv = st.active;
      const q = new URLSearchParams({ limit: '50' });
      if (older && st.nextCursor) q.set('before', st.nextCursor);
      let r;
      try {
        r = await api.get(`/messages/conversations/${encodeURIComponent(conv)}/messages?${q}`);
      } catch (err) {
        notice(err.message || 'Could not load messages.', 'error');
        return;
      }
      if (conv !== st.active) return; // the user switched conversations while loading
      const page = pick(r.data, 'messages');
      const cursor = r.data && r.data.nextCursor ? r.data.nextCursor : null;
      if (older) {
        st.messages = page.concat(st.messages);
      } else {
        const sig = page.map((m) => m.id).join(',');
        if (sig === st.lastSig) { st.nextCursor = cursor; return; }
        st.lastSig = sig;
        st.messages = page;
      }
      st.nextCursor = cursor;
      const before = logEl.scrollHeight;
      renderMessages(scroll);
      if (older) logEl.scrollTop = logEl.scrollHeight - before;
    }

    async function markRead() {
      if (!st.active) return;
      try { await api.post(`/messages/conversations/${encodeURIComponent(st.active)}/read`, {}); } catch (_) { /* counts refresh on next poll */ }
    }

    function stopLive() {
      clearInterval(st.pollTimer); st.pollTimer = null;
      if (st.unsub) { st.unsub(); st.unsub = null; }
    }

    function startLive(convId) {
      stopLive();
      if (!routeIsActive) return;
      if (ctx.transport && typeof ctx.transport.subscribe === 'function') {
        st.unsub = ctx.transport.subscribe(convId, () => { loadThread({ scroll: true }); loadConvs(); });
        return;
      }
      st.pollTimer = setInterval(() => {
        if (document.hidden || !st.active) return;
        loadThread({ scroll: false });
        loadConvs();
      }, 5000);
    }

    async function openConv(id) {
      st.active = id;
      st.messages = []; st.nextCursor = null; st.lastSig = '';
      const c = st.convs.find((x) => x.id === id);
      emptyEl.hidden = true;
      activeEl.hidden = false;
      container.querySelector('.feat-msg-layout').classList.add('has-active');
      container.querySelector('[data-title]').textContent = c ? c.label : 'Conversation';
      container.querySelector('[data-sub]').textContent = c ? (c.kind === 'group' ? `Group · ${c.memberCount} people` : 'Direct conversation') : '';
      container.querySelector('[data-peer-avatar]').textContent = c ? initials(c.label) : 'E2';
      container.querySelector('[data-peer-avatar]').className = 'feat-msg-peer feat-msg-peer--tone-' + (Math.max(0, st.convs.findIndex((item) => item.id === id)) % 5);
      logEl.innerHTML = '<div class="feat-skeleton" aria-busy="true"><span></span><span></span></div>';
      notice('');
      renderConvs();
      await loadThread({ scroll: true });
      // Reading the thread is the critical path. Read receipts/list refresh can run in
      // the background and should not delay the composer or live updates.
      markRead();
      loadConvs();
      if (routeIsActive) startLive(id);
    }

    async function send(text) {
      if (!st.active || !text) return;
      sendBtn.disabled = true;
      try {
        await api.post(`/messages/conversations/${encodeURIComponent(st.active)}/messages`, { body: text });
        bodyEl.value = '';
        st.lastSig = '';
        await loadThread({ scroll: true });
        loadConvs();
      } catch (err) {
        bodyEl.value = text;
        notice(err.message || 'The message was not sent. Try again.', 'error');
      } finally {
        sendBtn.disabled = false;
        bodyEl.focus();
      }
    }

    async function openNewDialog() {
      const dlg = document.createElement('div');
      dlg.className = 'feat-dialog-backdrop';
      dlg.innerHTML = `
        <div class="feat-dialog" role="dialog" aria-modal="true" aria-labelledby="feat-nc-title">
          <h2 id="feat-nc-title">New conversation</h2>
          <form data-form="nc" class="feat-form">
            <fieldset class="feat-fieldset"><legend>Type</legend>
              <label class="feat-check"><input type="radio" name="kind" value="direct" checked /> Direct message</label>
              ${ctx.canGroup ? '<label class="feat-check"><input type="radio" name="kind" value="group" /> Group</label>' : ''}
            </fieldset>
            <label data-group-title hidden>Group name <input name="title" maxlength="80" /></label>
            <fieldset class="feat-fieldset"><legend>People</legend>
              <div class="feat-pick" data-pick><p class="feat-muted">Loading people…</p></div>
              <p class="feat-muted">Direct messages need exactly one person.</p>
            </fieldset>
            <div class="feat-notice" data-err role="alert"></div>
            <div class="feat-actions">
              <button type="submit" class="feat-btn feat-btn--primary">Start</button>
              <button type="button" class="feat-btn" data-close>Cancel</button>
            </div>
          </form>
        </div>`;
      document.body.appendChild(dlg);
      const close = () => dlg.remove();
      const err = (t) => { dlg.querySelector('[data-err]').textContent = t; };
      dlg.addEventListener('click', (e) => { if (e.target === dlg || e.target.closest('[data-close]')) close(); });
      document.addEventListener('keydown', function esc(e) { if (e.key === 'Escape') { close(); document.removeEventListener('keydown', esc); } });
      dlg.querySelectorAll('input[name=kind]').forEach((r) => r.addEventListener('change', () => {
        dlg.querySelector('[data-group-title]').hidden = dlg.querySelector('input[name=kind]:checked').value !== 'group';
      }));
      try {
        const r = await api.get('/workspace/people');
        st.people = pick(r.data, 'people');
        const pickEl = dlg.querySelector('[data-pick]');
        const others = st.people.filter((p) => p.user_id !== ctx.currentUserId);
        pickEl.innerHTML = others.length
          ? others.map((p) => `<label class="feat-check"><input type="checkbox" name="m" value="${esc(p.user_id)}" /> ${esc(p.full_name)} <span class="feat-muted">${esc(p.job_title || '')}</span></label>`).join('')
          : '<p class="feat-muted">No teammates yet.</p>';
      } catch (e) {
        dlg.querySelector('[data-pick]').innerHTML = `<p class="feat-error">${esc(e.message)}</p>`;
      }
      dlg.querySelector('form').addEventListener('submit', async (e) => {
        e.preventDefault();
        const kind = dlg.querySelector('input[name=kind]:checked').value;
        const memberIds = [...dlg.querySelectorAll('input[name=m]:checked')].map((x) => x.value);
        if (kind === 'direct' && memberIds.length !== 1) return err('Choose one person for a direct message.');
        if (kind === 'group' && memberIds.length < 1) return err('Choose at least one person for the group.');
        const title = dlg.querySelector('input[name=title]').value.trim() || null;
        try {
          const r = await api.post('/messages/conversations', { kind, title: kind === 'group' ? title : null, memberIds });
          close();
          await loadConvs();
          openConv(r.data.id);
        } catch (e2) { err(e2.message || 'Could not start the conversation.'); }
      });
    }

    container.addEventListener('click', (e) => {
      const open = e.target.closest('[data-open]');
      if (open) return openConv(open.dataset.open);
      const act = e.target.closest('[data-act]');
      if (act) {
        if (act.dataset.act === 'new') return openNewDialog();
        if (act.dataset.act === 'earlier') return loadThread({ older: true, scroll: false });
        if (act.dataset.act === 'back') {
          stopLive(); st.active = null;
          activeEl.hidden = true; emptyEl.hidden = false;
          container.querySelector('.feat-msg-layout').classList.remove('has-active');
          renderConvs();
          return;
        }
      }
      if (e.target.closest('[data-retry="convs"]')) loadConvs();
    });
    container.querySelector('[data-form=send]').addEventListener('submit', (e) => {
      e.preventDefault();
      const text = bodyEl.value.trim();
      if (text) send(text);
    });
    bodyEl.addEventListener('keydown', (e) => {
      if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); container.querySelector('[data-form=send]').requestSubmit(); }
    });

    // Cached SPA pages stay mounted. Pause the five-second polling loop while this
    // route is hidden, then refresh its visible data when the user returns.
    let hasActivated = false;
    const offDeactivate = E2M.events && E2M.events.on('route:deactivate', function (event) {
      if (event.detail && event.detail.key === routeKey) {
        routeIsActive = false;
        stopLive();
      }
    });
    const offActivate = E2M.events && E2M.events.on('route:activate', function (event) {
      if (!event.detail || event.detail.key !== routeKey) return;
      routeIsActive = true;
      if (!hasActivated) { hasActivated = true; return; }
      if (st.active) {
        loadThread({ scroll: false });
        markRead();
        startLive(st.active);
      } else {
        loadConvs();
      }
    });

    loadConvs().then(() => { const c = new URLSearchParams(location.search).get('c'); if (c && /^[0-9a-f-]{36}$/i.test(c)) openConv(c); });
    return { reload: loadConvs, stop: stopLive, openConv, destroy: function () { stopLive(); offDeactivate && offDeactivate(); offActivate && offActivate(); } };
  }

  F.messages = { mount };
})();
