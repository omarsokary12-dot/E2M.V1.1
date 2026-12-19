/* E2M core: global namespace, config loader, events, utilities, theme.
   Load first. No inline code, no eval, no dependencies. Classic script. */
(function () {
  'use strict';

  document.documentElement.classList.add('js');
  const E2M = (window.E2M = window.E2M || {});
  E2M.version = '2.0.0';

  /* ---------- Environment ---------- */
  E2M.prefersReducedMotion = function () {
    return !!(window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches);
  };

  /* ---------- Config (public values only) ---------- */
  const ALLOWED_CONFIG_KEYS = ['appOrigin', 'aiEnabled', 'supabaseReady'];
  E2M.config = {
    apiBase: '/api/v1',
    values: {},
    loaded: false,
    _promise: null,
    /** Loads GET /api/v1/public/config once. Only whitelisted, non-secret flags are kept. */
    load: function () {
      if (!this._promise) {
        this._promise = fetch(this.apiBase + '/public/config', {
          method: 'GET', credentials: 'same-origin', headers: { Accept: 'application/json' },
        })
          .then(function (res) {
            if (!res.ok) throw new Error('Configuration unavailable (' + res.status + ').');
            return res.json();
          })
          .then(function (body) {
            const data = (body && body.data) || {};
            const clean = {};
            ALLOWED_CONFIG_KEYS.forEach(function (k) { if (data[k] !== undefined) clean[k] = data[k]; });
            E2M.config.values = clean;
            E2M.config.loaded = true;
            return clean;
          })
          .catch(function (err) {
            E2M.config._promise = null; // allow retry
            throw err;
          });
      }
      return this._promise;
    },
    get: function (key) { return this.values[key]; },
  };

  /* ---------- Events (CustomEvent, prefixed to avoid collisions) ---------- */
  const PREFIX = 'e2m:';
  E2M.events = {
    on: function (name, handler, target) {
      const t = target || document;
      t.addEventListener(PREFIX + name, handler);
      return function off() { t.removeEventListener(PREFIX + name, handler); };
    },
    off: function (name, handler, target) {
      (target || document).removeEventListener(PREFIX + name, handler);
    },
    emit: function (name, detail, target) {
      const t = target || document;
      t.dispatchEvent(new CustomEvent(PREFIX + name, { detail: detail === undefined ? null : detail, bubbles: true }));
    },
  };

  /* ---------- Utilities ---------- */
  const DATE_FMT = new Intl.DateTimeFormat(undefined, { day: 'numeric', month: 'short', year: 'numeric' });
  const DATE_TIME_FMT = new Intl.DateTimeFormat(undefined, { day: 'numeric', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' });
  const REL_FMT = typeof Intl.RelativeTimeFormat === 'function' ? new Intl.RelativeTimeFormat(undefined, { numeric: 'auto' }) : null;

  E2M.utils = {
    escapeHTML: function (value) {
      return String(value === null || value === undefined ? '' : value).replace(/[&<>"']/g, function (c) {
        return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
      });
    },
    formatDate: function (value, withTime) {
      const d = value instanceof Date ? value : new Date(value);
      if (isNaN(d)) return '';
      return (withTime ? DATE_TIME_FMT : DATE_FMT).format(d);
    },
    formatRelativeTime: function (value) {
      const d = value instanceof Date ? value : new Date(value);
      if (isNaN(d)) return '';
      const diffSec = Math.round((d.getTime() - Date.now()) / 1000);
      const abs = Math.abs(diffSec);
      if (!REL_FMT) return E2M.utils.formatDate(d, true);
      if (abs < 45) return REL_FMT.format(0, 'second');
      if (abs < 3600) return REL_FMT.format(Math.round(diffSec / 60), 'minute');
      if (abs < 86400) return REL_FMT.format(Math.round(diffSec / 3600), 'hour');
      if (abs < 86400 * 30) return REL_FMT.format(Math.round(diffSec / 86400), 'day');
      return E2M.utils.formatDate(d);
    },
    formatNumber: function (value, options) {
      const n = Number(value);
      if (!Number.isFinite(n)) return '';
      return new Intl.NumberFormat(undefined, options || {}).format(n);
    },
    debounce: function (fn, delay) {
      let timer = null;
      return function () {
        const args = arguments, ctx = this;
        clearTimeout(timer);
        timer = setTimeout(function () { fn.apply(ctx, args); }, delay || 200);
      };
    },
    throttle: function (fn, delay) {
      let last = 0, timer = null;
      return function () {
        const now = Date.now(), args = arguments, ctx = this, wait = delay || 200;
        if (now - last >= wait) { last = now; fn.apply(ctx, args); }
        else if (!timer) {
          timer = setTimeout(function () { last = Date.now(); timer = null; fn.apply(ctx, args); }, wait - (now - last));
        }
      };
    },
    getInitials: function (name) {
      const parts = String(name || '').trim().split(/\s+/).filter(Boolean);
      if (!parts.length) return '?';
      const first = parts[0].charAt(0);
      const last = parts.length > 1 ? parts[parts.length - 1].charAt(0) : '';
      return (first + last).toUpperCase();
    },
    qs: function (sel, root) { return (root || document).querySelector(sel); },
    qsa: function (sel, root) { return Array.prototype.slice.call((root || document).querySelectorAll(sel)); },
    uid: function (prefix) { return (prefix || 'e2m') + '-' + Math.random().toString(36).slice(2, 9); },
    clamp: function (n, min, max) { return Math.min(max, Math.max(min, n)); },
    sleep: function (ms) { return new Promise(function (r) { setTimeout(r, ms); }); },
    /** Only allows same-origin relative paths or http(s) URLs. Blocks javascript: and data: links. */
    safeUrl: function (url, fallback) {
      const s = String(url || '').trim();
      if (/^\/(?!\/)/.test(s)) return s;
      try { const u = new URL(s, window.location.origin); if (u.protocol === 'https:' || u.protocol === 'http:') return u.href; } catch (e) { /* fall through */ }
      return fallback || '#';
    },
    focusables: function (root) {
      return E2M.utils.qsa('a[href], button:not([disabled]), input:not([disabled]):not([type="hidden"]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])', root)
        .filter(function (el) { return el.offsetParent !== null || el === document.activeElement || getComputedStyle(el).position === 'fixed'; });
    },
  };

  /* ---------- Theme preference (auto/light/dark; preference only) ---------- */
  E2M.theme = {
    KEY: 'e2m-theme',
    preference: function () {
      let saved = null;
      try { saved = localStorage.getItem(E2M.theme.KEY); } catch (e) { saved = null; }
      return ['auto', 'light', 'dark'].includes(saved) ? saved : 'auto';
    },
    system: function () {
      return window.matchMedia && window.matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light';
    },
    current: function () { return document.documentElement.getAttribute('data-theme') || 'light'; },
    apply: function (mode) {
      const preference = ['auto', 'light', 'dark'].includes(mode) ? mode : E2M.theme.preference();
      const effective = preference === 'auto' ? E2M.theme.system() : preference;
      document.documentElement.setAttribute('data-theme', effective);
      document.documentElement.setAttribute('data-theme-mode', preference);
      document.querySelectorAll('[data-theme-toggle]').forEach(function (b) {
        const next = preference === 'auto' ? 'light' : preference === 'light' ? 'dark' : 'auto';
        b.setAttribute('aria-pressed', String(preference === 'dark'));
        b.setAttribute('aria-label', next === 'auto' ? 'Use system theme' : next === 'light' ? 'Switch to light theme' : 'Switch to dark theme');
        b.setAttribute('title', preference === 'auto' ? 'Theme: system' : preference === 'light' ? 'Theme: light' : 'Theme: dark');
        const icon = b.querySelector('e2m-icon');
        if (icon) icon.setAttribute('name', preference === 'auto' ? 'monitor' : preference === 'light' ? 'sun' : 'moon');
      });
    },
    set: function (mode) {
      const next = ['auto', 'light', 'dark'].includes(mode) ? mode : 'auto';
      try { localStorage.setItem(E2M.theme.KEY, next); } catch (e) { /* preference is optional */ }
      E2M.theme.apply(next);
    },
    cycle: function () {
      const current = E2M.theme.preference();
      E2M.theme.set(current === 'auto' ? 'light' : current === 'light' ? 'dark' : 'auto');
    },
    init: function () {
      E2M.theme.apply(E2M.theme.preference());
      const media = window.matchMedia && window.matchMedia('(prefers-color-scheme: dark)');
      if (media) {
        const refresh = function () { if (E2M.theme.preference() === 'auto') E2M.theme.apply('auto'); };
        if (media.addEventListener) media.addEventListener('change', refresh);
        else if (media.addListener) media.addListener(refresh);
      }
    },
  };

  document.addEventListener('click', function (e) {
    const t = e.target.closest && e.target.closest('[data-theme-toggle]');
    if (!t) return;
    e.preventDefault();
    E2M.theme.cycle();
  });

  E2M.theme.init();
})();
