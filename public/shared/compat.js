/* Compatibility layer for the Part 3 feature modules.
 *
 * This file EXTENDS the single canonical window.E2M created by shared/core.js. It never creates a second
 * namespace, never loads the legacy js/core.js, and never writes a competing shell. Authenticated pages load it
 * after shared/core.js, ui.js, api.js, auth.js and app-shell.js, and before their feature module.
 *
 * Auth model unchanged: HttpOnly cookie session. The browser never holds a token.
 */
(function () {
  'use strict';

  var E2M = window.E2M;
  if (!E2M) throw new Error('compat.js requires shared/core.js to be loaded first.');
  if (E2M.legacyBridge) return;
  E2M.legacyBridge = true;

  /* ---------- Text and formatting helpers (same semantics the feature modules were written against) ---------- */
  var esc = function (v) {
    return String(v == null ? '' : v).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  };
  var LABEL = {
    assigned: 'Assigned', in_progress: 'In progress', blocked: 'Blocked', submitted_for_review: 'In review',
    changes_requested: 'Changes requested', approved: 'Approved', completed: 'Completed', low: 'Low', normal: 'Normal',
    high: 'High', urgent: 'Urgent', owner: 'Owner', manager: 'Manager', employee: 'Employee', active: 'Active',
    suspended: 'Suspended'
  };
  E2M.esc = esc;
  E2M.initials = function (name, email) {
    return ((name || email || '?').trim().split(/[\s@._-]+/).filter(Boolean).slice(0, 2)
      .map(function (s) { return s[0].toUpperCase(); }).join('') || '?');
  };
  E2M.hueOf = function (s) {
    var h = 0;
    Array.from(String(s || '')).forEach(function (ch) { h = (h * 31 + ch.charCodeAt(0)) >>> 0; });
    return h % 5;
  };
  E2M.label = function (s) { return LABEL[s] || String(s || '').replace(/_/g, ' '); };
  E2M.badge = function (s) { return '<span class="badge b-' + esc(s) + '">' + esc(E2M.label(s)) + '</span>'; };
  E2M.fmtDate = function (d) {
    if (!d) return '\u2014';
    return new Date(d.length === 10 ? d + 'T00:00:00' : d).toLocaleDateString(document.documentElement.lang || undefined,
      { day: 'numeric', month: 'short', year: 'numeric' });
  };
  E2M.fmtTime = function (d) {
    return new Date(d).toLocaleString(document.documentElement.lang || undefined,
      { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });
  };
  E2M.relTime = function (d) {
    var diff = (Date.now() - new Date(d).getTime()) / 1000;
    if (diff < 60) return 'just now';
    if (diff < 3600) return Math.floor(diff / 60) + ' min ago';
    if (diff < 86400) return Math.floor(diff / 3600) + ' h ago';
    return Math.floor(diff / 86400) + ' d ago';
  };

  /* ---------- API: one callable function that also carries the Part 2 methods ----------
   * Part 2 pages call E2M.api.get/post/... (v1 contract). Feature modules call E2M.api(path, opts) and
   * E2M.get/post/... against the legacy /api routes. Both work on the same object. */
  var legacyApi = async function (path, opts) {
    var o = opts || {};
    var method = o.method || 'GET';
    var headers = { Accept: 'application/json' };
    if (method !== 'GET') headers['x-e2m-request'] = '1';
    if (o.body !== undefined) headers['Content-Type'] = 'application/json';
    var res = await fetch('/api' + path, {
      method: method, headers: headers, credentials: 'same-origin',
      body: o.body === undefined ? undefined : JSON.stringify(o.body)
    });
    var type = res.headers.get('content-type') || '';
    var data = type.indexOf('application/json') !== -1 ? await res.json() : null;
    if (res.status === 401 && path.indexOf('/auth/') !== 0) {
      location.replace('/login.html?expired=1&next=' + encodeURIComponent(location.pathname + location.search));
      throw new Error('Your session has expired.');
    }
    if (!res.ok) {
      var err = new Error((data && data.error) || 'Something went wrong. Please try again.');
      err.status = res.status;
      throw err;
    }
    return data;
  };
  Object.keys(E2M.api || {}).forEach(function (k) { legacyApi[k] = E2M.api[k]; });
  E2M.api = legacyApi;
  E2M.get = function (p) { return legacyApi(p); };
  E2M.post = function (p, body) { return legacyApi(p, { method: 'POST', body: body || {} }); };
  E2M.patch = function (p, body) { return legacyApi(p, { method: 'PATCH', body: body || {} }); };
  E2M.put = function (p, body) { return legacyApi(p, { method: 'PUT', body: body || {} }); };
  E2M.del = function (p) { return legacyApi(p, { method: 'DELETE' }); };

  /* ---------- Feedback and buttons ---------- */
  E2M.toast = function (message, kind) {
    var wrap = document.querySelector('.toast-wrap');
    if (!wrap) {
      wrap = document.createElement('div');
      wrap.className = 'toast-wrap';
      wrap.setAttribute('role', 'status');
      wrap.setAttribute('aria-live', 'polite');
      document.body.appendChild(wrap);
    }
    var t = document.createElement('div');
    t.className = 'toast' + (kind === 'error' ? ' error' : '');
    t.textContent = message;
    wrap.appendChild(t);
    setTimeout(function () { t.classList.add('out'); setTimeout(function () { t.remove(); }, 230); }, 3400);
  };
  E2M.busy = function (btn, on) {
    if (!btn) return;
    btn.disabled = !!on;
    btn.classList.toggle('is-loading', !!on);
    btn.setAttribute('aria-busy', on ? 'true' : 'false');
  };
  E2M.showError = function (el, msg) {
    if (!el) return;
    el.textContent = msg;
    el.classList.remove('alert-ok');
    el.classList.add('alert', 'alert-error', 'show');
  };
  E2M.showOk = function (el, msg) {
    if (!el) return;
    el.textContent = msg;
    el.classList.remove('alert-error');
    el.classList.add('alert', 'alert-ok', 'show');
  };
  E2M.hideAlert = function (el) { if (el) el.classList.remove('show'); };

  /* ---------- Modal (legacy signature, Part 2 focus and motion conventions) ---------- */
  E2M.modal = function (title, bodyHtml, opts) {
    var o = opts || {};
    var back = document.createElement('div');
    back.className = 'modal-backdrop';
    back.innerHTML = '<div class="modal" role="dialog" aria-modal="true" aria-labelledby="modal-title"' +
      (o.wide ? ' style="width:min(860px,100%)"' : '') + '>' +
      '<div class="modal-head"><h2 id="modal-title">' + esc(title) + '</h2>' +
      '<button class="icon-btn" type="button" data-close aria-label="Close">&times;</button></div>' +
      '<div class="modal-body">' + bodyHtml + '</div></div>';
    document.body.appendChild(back);
    var prev = document.activeElement;
    var close = function () {
      back.classList.remove('open');
      setTimeout(function () { back.remove(); if (prev && prev.focus) prev.focus(); }, 180);
    };
    back.addEventListener('click', function (e) {
      if (e.target === back || (e.target.closest && e.target.closest('[data-close]'))) close();
    });
    back.addEventListener('keydown', function (e) { if (e.key === 'Escape') close(); });
    requestAnimationFrame(function () { back.classList.add('open'); });
    var first = back.querySelector('input,select,textarea,button:not([data-close])');
    if (first) setTimeout(function () { first.focus(); }, 60);
    if (o.onOpen) o.onOpen(back.querySelector('.modal-body'), close);
    return { el: back, close: close };
  };

  /* ---------- Avatars, counters, placeholders, reveal ---------- */
  E2M.avatarHtml = function (p, size) {
    var name = p.full_name || p.name || p.email || '';
    var id = p.user_id || p.id || '';
    var hue = E2M.hueOf(id || name);
    var inner = p.hasAvatar || p.avatar_path
      ? '<img alt="" data-avatar="' + esc(id) + '" src="data:image/gif;base64,R0lGODlhAQABAAAAACw=" />'
      : esc(E2M.initials(name, p.email));
    return '<span class="avatar av-' + hue + ' ' + (size || '') + '" aria-hidden="true">' + inner + '</span>';
  };
  var avatarCache = new Map();
  E2M.hydrateAvatars = function (root) {
    (root || document).querySelectorAll('img[data-avatar]').forEach(function (img) {
      var id = img.dataset.avatar;
      try {
        if (!avatarCache.has(id)) avatarCache.set(id, E2M.get('/profile/avatar/' + id).then(function (r) { return r.url; }));
        avatarCache.get(id).then(function (url) { img.src = url; });
      } catch (e) { if (img.parentElement) img.parentElement.textContent = '\u2022'; }
    });
  };
  /* Animates only real values; never fabricates a number. */
  E2M.countUp = function (el, to, duration) {
    var target = Number(to) || 0;
    if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) { el.textContent = target.toLocaleString(); return; }
    var start = performance.now();
    var d = duration || 700;
    var step = function (now) {
      var k = Math.min(1, (now - start) / d);
      el.textContent = Math.round(target * (1 - Math.pow(1 - k, 3))).toLocaleString();
      if (k < 1) requestAnimationFrame(step);
    };
    requestAnimationFrame(step);
  };
  E2M.skeleton = function (n, h) {
    var count = n || 3, height = h || 56;
    return Array.from({ length: count }, function () {
      return '<div class="skeleton" style="height:' + height + 'px;margin-bottom:12px"></div>';
    }).join('');
  };
  E2M.empty = function (title, text, action) {
    return '<div class="empty"><h3>' + esc(title) + '</h3><p class="muted">' + esc(text) + '</p>' + (action || '') + '</div>';
  };
  E2M.reveal = function (root) {
    var scope = root || document;
    /* One reveal engine owns both shared pages and legacy feature modules.
       The previous bridge added `.in`, while motion.css only reveals
       `.is-revealed`; that mismatch left authenticated page content at opacity:0. */
    if (E2M.motion && typeof E2M.motion.initReveal === 'function') {
      E2M.motion.initReveal(scope);
      return;
    }
    var items = scope.querySelectorAll('.reveal:not(.is-revealed), [data-stagger]:not(.is-revealed)');
    var show = function (el) { el.classList.add('is-revealed'); };
    if (E2M.prefersReducedMotion() || !('IntersectionObserver' in window)) {
      items.forEach(show);
      return;
    }
    var io = new IntersectionObserver(function (entries) {
      entries.forEach(function (entry) {
        if (!entry.isIntersecting) return;
        show(entry.target);
        io.unobserve(entry.target);
      });
    }, { rootMargin: '0px 0px -8% 0px', threshold: 0.12 });
    items.forEach(function (el, index) {
      el.style.setProperty('--i', String(Math.min(index, 12)));
      io.observe(el);
    });
  };

  /* ---------- Theme: feature code uses get/set/apply() with no argument ---------- */
  if (E2M.theme) {
    var sharedApply = E2M.theme.apply;
    E2M.theme.get = function () { return E2M.theme.current(); };
    E2M.theme.apply = function (mode) {
      if (mode === undefined) {
        var saved = null;
        try { saved = localStorage.getItem(E2M.theme.KEY); } catch (e) { saved = null; }
        mode = saved || (window.matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light');
      }
      sharedApply(mode);
    };
  }

  /* ---------- Permissions (role and permission keys come from the server, never from the client) ---------- */
  var LVL = { none: 0, view: 1, create: 2, edit: 3, manage: 4 };
  E2M.me = null;
  E2M.perms = {};
  E2M.ws = null;
  E2M.lvl = function (perms, key) { return LVL[(perms || {})[key]] || 0; };
  E2M.can = function (key, level) {
    var need = LVL[level || 'view'];
    return !!E2M.me && (E2M.me.role === 'owner' || E2M.lvl(E2M.perms, key) >= need);
  };
  E2M.session = function () { return E2M.get('/auth/me'); };
  E2M.signOut = async function () {
    try { await E2M.post('/auth/logout'); } catch (e) { /* ignore: the cookie is cleared server-side when reachable */ }
    location.href = '/login.html';
  };

  /* ---------- Shell: the ONLY shell is E2M.mountAppShell from app-shell.js ---------- */
  E2M.shell = async function (active, opts) {
    var o = opts || {};
    var shell = window.__E2M_ACTIVE_SHELL || null;
    if (!shell) {
      shell = await E2M.mountAppShell({ activePage: active, title: o.title || '' });
      if (!shell) return null;
      window.__E2M_ACTIVE_SHELL = shell;
    }
    var me = await E2M.auth.loadMe();
    var m = me && me.membership;
    if (!m) return null;
    E2M.me = {
      id: m.workspace.id,
      name: m.workspace.name,
      role: m.role,
      status: m.status,
      jobTitle: m.jobTitle,
      department: m.department,
      departmentId: m.departmentId,
      isLeader: m.isLeader,
      user: { id: me.user.id, email: me.user.email, fullName: me.user.fullName || '', full_name: me.user.fullName || '' }
    };
    E2M.perms = me.permissions || {};
    E2M.ws = m.workspace;
    var routeId = o.routeId || (window.E2MPageRouter && window.E2MPageRouter.currentKey ? window.E2MPageRouter.currentKey() : active);
    var page = shell.showPage ? shell.showPage(routeId, active, o.title || '', o.breadcrumbs || null) : shell.main;
    return { page: page, shell: shell, me: E2M.me };
  };
})();
