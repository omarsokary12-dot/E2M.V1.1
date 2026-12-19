/* E2M UI helpers: toast, confirm, modal and drawer (focus trap, Escape, restore focus),
   loading, empty/error/skeleton states, field errors, tabs, menus, accordions, tooltips.
   Dynamic text is always inserted with textContent. Icons come from a fixed set below. */
(function () {
  'use strict';
  const E2M = window.E2M;
  if (!E2M) throw new Error('ui.js requires core.js');
  const $ = E2M.utils.qsa;

  const ICONS = {
    check: '<path d="M5 12.5l4.5 4.5L19 7.5"/>',
    alert: '<path d="M12 8v5"/><path d="M12 16.5h.01"/><path d="M10.3 3.9L2.6 17.3A2 2 0 0 0 4.3 20h15.4a2 2 0 0 0 1.7-2.7L13.7 3.9a2 2 0 0 0-3.4 0z"/>',
    info: '<circle cx="12" cy="12" r="9"/><path d="M12 11v5"/><path d="M12 7.5h.01"/>',
    x: '<path d="M6 6l12 12M18 6L6 18"/>',
    inbox: '<path d="M3 13l2.5-7.5A2 2 0 0 1 7.4 4h9.2a2 2 0 0 1 1.9 1.5L21 13"/><path d="M3 13v5a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2v-5h-5l-1.5 2.5h-5L8 13z"/>',
    wifi: '<path d="M2 9a15 15 0 0 1 20 0"/><path d="M5 12.5a10 10 0 0 1 14 0"/><path d="M8.5 16a5 5 0 0 1 7 0"/><path d="M12 19.5h.01"/>',
    search: '<circle cx="11" cy="11" r="6.5"/><path d="M20 20l-4.2-4.2"/>',
  };
  function iconSvg(name, cls) {
    const aliases = { x: 'close' };
    const icon = document.createElement('e2m-icon');
    icon.setAttribute('name', aliases[name] || name);
    if (cls) icon.className = cls;
    icon.setAttribute('aria-hidden', 'true');
    return icon;
  }

  function h(tag, attrs, children) {
    const node = document.createElement(tag);
    Object.keys(attrs || {}).forEach(function (k) {
      const v = attrs[k];
      if (v === null || v === undefined || v === false) return;
      if (k === 'class') node.className = v;
      else if (k === 'text') node.textContent = v;
      else if (k === 'on') Object.keys(v).forEach(function (ev) { node.addEventListener(ev, v[ev]); });
      else node.setAttribute(k, v === true ? '' : String(v));
    });
    (children || []).forEach(function (c) {
      if (c === null || c === undefined || c === false) return;
      node.appendChild(typeof c === 'string' ? document.createTextNode(c) : c);
    });
    return node;
  }

  function overlayRoot() {
    let root = document.getElementById('e2m-overlay-root');
    if (!root) { root = h('div', { id: 'e2m-overlay-root', class: 'overlay-root' }); document.body.appendChild(root); }
    return root;
  }
  function toastRoot() {
    let root = document.getElementById('e2m-toast-root');
    if (!root) { root = h('div', { id: 'e2m-toast-root', class: 'toast-root', role: 'region', 'aria-label': 'Notifications' }); document.body.appendChild(root); }
    return root;
  }

  /* ---------- Toast ---------- */
  const TOAST_ICON = { ok: 'check', error: 'alert', warn: 'alert', info: 'info' };
  function toast(message, type, options) {
    const kind = ['ok', 'error', 'warn', 'info'].indexOf(type) !== -1 ? type : 'info';
    const opts = options || {};
    const root = toastRoot();
    while (root.children.length >= 4) root.removeChild(root.firstChild);
    const dismiss = function () {
      if (!node.parentNode) return;
      node.classList.add('is-leaving');
      setTimeout(function () { if (node.parentNode) node.parentNode.removeChild(node); }, E2M.prefersReducedMotion() ? 1 : 150);
    };
    const actionBtn = opts.action ? h('button', { class: 'btn btn-sm btn-soft', type: 'button', text: opts.action.label, on: { click: function () { opts.action.onClick && opts.action.onClick(); dismiss(); } } }) : null;
    const node = h('div', { class: 'toast toast-' + kind, role: kind === 'error' ? 'alert' : 'status' }, [
      iconSvg(TOAST_ICON[kind]),
      h('div', { class: 'toast-msg', text: String(message || '') }),
      actionBtn,
      h('button', { class: 'icon-btn', type: 'button', 'aria-label': 'Dismiss notification', on: { click: dismiss } }, [iconSvg('x')]),
    ]);
    root.appendChild(node);
    let timer = null;
    const duration = opts.duration || (kind === 'error' ? 6500 : 4500);
    const start = function () { timer = setTimeout(dismiss, duration); };
    node.addEventListener('mouseenter', function () { clearTimeout(timer); });
    node.addEventListener('mouseleave', start);
    start();
    return { dismiss: dismiss };
  }
  E2M.ui = E2M.ui || {};
  E2M.ui.toast = toast;

  /* ---------- Overlays: modal and drawer share a stack ---------- */
  const stack = [];
  let lastFocus = null;

  function lockScroll(lock) {
    document.documentElement.style.overflow = lock ? 'hidden' : '';
  }

  function trapKey(e) {
    const top = stack[stack.length - 1];
    if (!top) return;
    if (e.key === 'Escape' && top.dismissible) { e.preventDefault(); top.close(); return; }
    if (e.key !== 'Tab') return;
    const f = E2M.utils.focusables(top.dialog);
    if (!f.length) { e.preventDefault(); top.dialog.focus(); return; }
    const first = f[0], last = f[f.length - 1];
    if (e.shiftKey && (document.activeElement === first || !top.dialog.contains(document.activeElement))) { e.preventDefault(); last.focus(); }
    else if (!e.shiftKey && (document.activeElement === last || !top.dialog.contains(document.activeElement))) { e.preventDefault(); first.focus(); }
  }
  document.addEventListener('keydown', trapKey);

  function openOverlay(kind, opts) {
    const id = E2M.utils.uid(kind);
    const titleId = id + '-title';
    lastFocus = document.activeElement;
    const reduced = E2M.prefersReducedMotion();
    const closeBtn = h('button', { class: 'icon-btn', type: 'button', 'aria-label': 'Close', on: { click: function () { entry.close(); } } }, [iconSvg('x')]);
    const head = h('div', { class: kind === 'drawer' ? 'drawer-head' : 'modal-head' }, [
      h('h2', { id: titleId, text: opts.title || '' }),
      opts.dismissible === false ? null : closeBtn,
    ]);
    const bodyNode = h('div', { class: kind === 'drawer' ? 'drawer-body' : 'modal-body' });
    if (typeof opts.body === 'string') bodyNode.textContent = opts.body;
    else if (opts.body instanceof Node) bodyNode.appendChild(opts.body);
    const actions = (opts.actions || []).map(function (a) {
      return h('button', {
        class: 'btn ' + (a.variant || 'btn-ghost'), type: 'button', text: a.label,
        on: { click: function () {
          if (a.onClick) a.onClick(entry);
          if (a.dismiss !== false) entry.close(a.result);
        } },
      });
    });
    const foot = actions.length ? h('div', { class: kind === 'drawer' ? 'drawer-foot' : 'modal-foot' }, actions) : null;
    const dialog = h('div', {
      class: kind === 'drawer' ? 'drawer' : 'modal', role: 'dialog', 'aria-modal': 'true', 'aria-labelledby': titleId, tabindex: '-1', id: id,
    }, [head, bodyNode, foot]);
    const backdrop = h('div', { class: kind === 'drawer' ? 'drawer-backdrop' : 'modal-backdrop', on: { click: function () { if (opts.dismissible !== false) entry.close(); } } });
    const wrapper = h('div', { class: 'overlay-item overlay-anim-in' + (reduced ? ' is-reduced' : ''), 'data-kind': kind }, [backdrop, dialog]);

    const entry = {
      id: id, dialog: dialog, body: bodyNode, dismissible: opts.dismissible !== false,
      close: function (result) { closeEntry(entry, result); },
    };
    entry.result = new Promise(function (resolve) { entry._resolve = resolve; });
    entry.onClose = opts.onClose;
    overlayRoot().appendChild(wrapper);
    entry.wrapper = wrapper;
    stack.push(entry);
    lockScroll(true);
    requestAnimationFrame(function () {
      const first = E2M.utils.focusables(dialog).filter(function (el) { return el !== closeBtn; })[0];
      (first || dialog).focus({ preventScroll: true });
    });
    return entry;
  }

  function closeEntry(entry, result) {
    const idx = stack.indexOf(entry);
    if (idx === -1) return;
    stack.splice(idx, 1);
    if (entry.onClose) { try { entry.onClose(result); } catch (e) { /* ignore consumer errors */ } }
    entry._resolve(result === undefined ? null : result);
    const done = function () { if (entry.wrapper.parentNode) entry.wrapper.parentNode.removeChild(entry.wrapper); };
    if (E2M.prefersReducedMotion()) done();
    else {
      entry.wrapper.classList.remove('overlay-anim-in');
      entry.wrapper.classList.add('overlay-anim-out');
      setTimeout(done, 170);
    }
    if (!stack.length) {
      lockScroll(false);
      if (lastFocus && document.contains(lastFocus) && typeof lastFocus.focus === 'function') lastFocus.focus({ preventScroll: true });
    }
  }

  E2M.ui.openModal = function (options) { return openOverlay('modal', options || {}); };
  E2M.ui.closeModal = function (result) {
    const top = stack.filter(function (e) { return e.wrapper.getAttribute('data-kind') === 'modal'; }).pop();
    if (top) top.close(result);
  };
  E2M.ui.openDrawer = function (options) { return openOverlay('drawer', options || {}); };
  E2M.ui.closeDrawer = function (result) {
    const top = stack.filter(function (e) { return e.wrapper.getAttribute('data-kind') === 'drawer'; }).pop();
    if (top) top.close(result);
  };

  /** Resolves true or false. options: { title, message, confirmLabel, cancelLabel, danger } */
  E2M.ui.confirm = function (options) {
    const o = options || {};
    const entry = openOverlay('modal', {
      title: o.title || 'Are you sure?',
      body: o.message || '',
      actions: [
        { label: o.cancelLabel || 'Cancel', variant: 'btn-ghost', result: false },
        { label: o.confirmLabel || 'Confirm', variant: o.danger ? 'btn-solid-danger' : 'btn-accent', result: true },
      ],
    });
    return entry.result.then(function (r) { return r === true; });
  };

  E2M.ui.openModalDialog = E2M.ui.openModal; // alias kept for readability in pages

  /* ---------- Loading ---------- */
  E2M.ui.setLoading = function (el, state) {
    if (!el) return;
    if (el.tagName === 'BUTTON' || el.tagName === 'A') {
      if (state) {
        if (!el.querySelector('.btn-label')) {
          const label = h('span', { class: 'btn-label' });
          while (el.firstChild) label.appendChild(el.firstChild);
          el.appendChild(label);
          el.appendChild(h('span', { class: 'spinner btn-spinner', 'aria-hidden': 'true' }));
        }
        el.classList.add('is-loading');
        el.setAttribute('aria-busy', 'true');
        if (el.tagName === 'BUTTON') el.disabled = true;
      } else {
        el.classList.remove('is-loading');
        el.removeAttribute('aria-busy');
        if (el.tagName === 'BUTTON') el.disabled = false;
      }
      return;
    }
    el.setAttribute('aria-busy', state ? 'true' : 'false');
    el.classList.toggle('is-loading', !!state);
  };

  /* ---------- States ---------- */
  function stateNode(kind, o) {
    const children = [
      h('div', { class: 'state-icon' }, [iconSvg(o.icon || (kind === 'error' ? 'alert' : 'inbox'))]),
      h('h3', { text: o.title || '' }),
      o.description || o.message ? h('p', { text: o.description || o.message }) : null,
    ];
    const actions = [];
    if (o.action) actions.push(h('a', { class: 'btn btn-accent', href: E2M.utils.safeUrl(o.action.href, '#'), text: o.action.label }));
    if (o.retryLabel || o.onRetry) {
      actions.push(h('button', { class: 'btn btn-ghost', type: 'button', text: o.retryLabel || 'Try again', on: { click: function () { o.onRetry && o.onRetry(); } } }));
    }
    if (actions.length) children.push(h('div', { class: 'state-actions' }, actions));
    return h('div', { class: 'state' + (kind === 'error' ? ' state-error' : ''), role: kind === 'error' ? 'alert' : 'status' }, children);
  }
  E2M.ui.showEmptyState = function (target, options) {
    if (!target) return;
    target.replaceChildren(stateNode('empty', options || {}));
  };
  E2M.ui.showErrorState = function (target, options) {
    if (!target) return;
    const o = options || {};
    const msg = o.message || (o.error && o.error.message) || 'Something went wrong. Please try again.';
    target.replaceChildren(stateNode('error', { icon: 'wifi', title: o.title || 'We could not load this', message: msg, retryLabel: o.retryLabel, onRetry: o.onRetry }));
  };
  /** variant: 'list' | 'cards' | 'table' | 'text' */
  E2M.ui.showSkeleton = function (target, options) {
    if (!target) return;
    const o = options || {};
    const rows = Math.max(1, Math.min(o.rows || 3, 12));
    const wrap = h('div', { class: 'skeleton-wrap', role: 'status', 'aria-live': 'polite' });
    wrap.appendChild(h('span', { class: 'sr-only', text: o.label || 'Loading' }));
    for (let i = 0; i < rows; i++) {
      if (o.variant === 'cards') wrap.appendChild(h('div', { class: 'skeleton skeleton-block', 'aria-hidden': 'true' }));
      else if (o.variant === 'table') wrap.appendChild(h('div', { class: 'skeleton skeleton-line', 'aria-hidden': 'true', style: 'width:' + (60 + ((i * 17) % 35)) + '%' }));
      else wrap.appendChild(h('div', { class: 'list-item', 'aria-hidden': 'true' }, [h('div', { class: 'skeleton skeleton-circle' }), h('div', { class: 'grow' }, [h('div', { class: 'skeleton skeleton-line', style: 'width:70%' }), h('div', { class: 'skeleton skeleton-line', style: 'width:40%' })])]));
    }
    target.replaceChildren(wrap);
  };

  /* ---------- Form feedback ---------- */
  E2M.ui.setFieldError = function (input, message) {
    if (!input) return;
    const field = input.closest('.field') || input.parentElement;
    let err = field.querySelector('.field-error[data-for="' + input.name + '"]') || field.querySelector('.field-error');
    if (!err) {
      err = h('div', { class: 'field-error', 'data-for': input.name || '', role: 'alert' });
      field.appendChild(err);
    }
    err.id = err.id || E2M.utils.uid('err');
    err.textContent = message || '';
    if (message) {
      input.setAttribute('aria-invalid', 'true');
      input.setAttribute('aria-describedby', err.id);
      field.classList.remove('is-shake'); void field.offsetWidth; field.classList.add('is-shake');
    } else {
      input.removeAttribute('aria-invalid');
    }
  };
  E2M.ui.clearFieldError = function (input) { E2M.ui.setFieldError(input, ''); };
  /** Sets an alert element's text and visibility. type: 'error' | 'ok' | 'info' | 'warn'. */
  E2M.ui.setAlert = function (el, message, type) {
    if (!el) return;
    el.className = 'alert' + (type && type !== 'error' ? ' alert-' + type : '');
    el.textContent = message || '';
    el.setAttribute('role', type === 'ok' || type === 'info' ? 'status' : 'alert');
    el.setAttribute('data-visible', message ? 'true' : 'false');
  };

  /* ---------- Tabs ---------- */
  E2M.ui.initTabs = function (root) {
    $('[role="tablist"]', root || document).forEach(function (list) {
      if (list.dataset.ready) return; list.dataset.ready = '1';
      let ind = list.querySelector('.tab-indicator');
      if (!ind) { ind = h('span', { class: 'tab-indicator', 'aria-hidden': 'true' }); list.appendChild(ind); }
      const tabs = $('[role="tab"]', list);
      const select = function (tab, focus) {
        tabs.forEach(function (t) {
          const on = t === tab;
          t.setAttribute('aria-selected', String(on));
          t.tabIndex = on ? 0 : -1;
          const panel = document.getElementById(t.getAttribute('aria-controls'));
          if (panel) {
            panel.hidden = !on;
            if (on) { panel.classList.remove('page-enter'); void panel.offsetWidth; if (!E2M.prefersReducedMotion()) panel.classList.add('page-enter'); }
          }
        });
        E2M.motion.moveTabIndicator(list, tab);
        if (focus) tab.focus();
        E2M.events.emit('tab:change', { tab: tab.id, value: tab.getAttribute('data-value') }, list);
      };
      tabs.forEach(function (t) {
        t.addEventListener('click', function () { select(t, false); });
        t.addEventListener('keydown', function (e) {
          const i = tabs.indexOf(t);
          if (e.key === 'ArrowRight') { e.preventDefault(); select(tabs[(i + 1) % tabs.length], true); }
          if (e.key === 'ArrowLeft') { e.preventDefault(); select(tabs[(i - 1 + tabs.length) % tabs.length], true); }
          if (e.key === 'Home') { e.preventDefault(); select(tabs[0], true); }
          if (e.key === 'End') { e.preventDefault(); select(tabs[tabs.length - 1], true); }
        });
      });
      const current = tabs.filter(function (t) { return t.getAttribute('aria-selected') === 'true'; })[0] || tabs[0];
      if (current) select(current, false);
      window.addEventListener('resize', E2M.utils.throttle(function () {
        const sel = tabs.filter(function (t) { return t.getAttribute('aria-selected') === 'true'; })[0];
        if (sel) E2M.motion.moveTabIndicator(list, sel);
      }, 120));
    });
  };

  /* ---------- Menus (dropdowns) ---------- */
  let openMenu = null;
  function closeMenu() {
    if (!openMenu) return;
    const { trigger, menu } = openMenu;
    menu.hidden = true; menu.classList.remove('is-open');
    trigger.setAttribute('aria-expanded', 'false');
    openMenu = null;
  }
  E2M.ui.closeMenus = closeMenu;
  E2M.ui.initMenus = function (root) {
    $('[data-menu-trigger]', root || document).forEach(function (trigger) {
      if (trigger.dataset.ready) return; trigger.dataset.ready = '1';
      const menu = document.getElementById(trigger.getAttribute('aria-controls'));
      if (!menu) return;
      menu.hidden = true;
      trigger.setAttribute('aria-haspopup', 'menu');
      trigger.setAttribute('aria-expanded', 'false');
      const items = function () { return $('[role="menuitem"]:not([aria-disabled="true"])', menu); };
      const open = function (focusFirst) {
        if (openMenu && openMenu.menu !== menu) closeMenu();
        menu.hidden = false;
        menu.classList.remove('is-open'); void menu.offsetWidth; menu.classList.add('is-open');
        trigger.setAttribute('aria-expanded', 'true');
        openMenu = { trigger: trigger, menu: menu };
        if (focusFirst && items()[0]) items()[0].focus();
      };
      trigger.addEventListener('click', function (e) {
        e.stopPropagation();
        if (openMenu && openMenu.menu === menu) closeMenu(); else open(false);
      });
      trigger.addEventListener('keydown', function (e) {
        if (e.key === 'ArrowDown') { e.preventDefault(); open(true); }
      });
      menu.addEventListener('keydown', function (e) {
        const list = items(); const i = list.indexOf(document.activeElement);
        if (e.key === 'ArrowDown') { e.preventDefault(); list[(i + 1) % list.length].focus(); }
        if (e.key === 'ArrowUp') { e.preventDefault(); list[(i - 1 + list.length) % list.length].focus(); }
        if (e.key === 'Escape') { e.preventDefault(); closeMenu(); trigger.focus(); }
        if (e.key === 'Tab') closeMenu();
      });
    });
  };
  document.addEventListener('click', function (e) {
    if (openMenu && !openMenu.menu.contains(e.target) && !openMenu.trigger.contains(e.target)) closeMenu();
  });
  document.addEventListener('keydown', function (e) { if (e.key === 'Escape' && openMenu) { closeMenu(); } });

  /* ---------- Accordions ---------- */
  E2M.ui.initAccordions = function (root) {
    $('[data-accordion-trigger]', root || document).forEach(function (trigger) {
      if (trigger.dataset.ready) return; trigger.dataset.ready = '1';
      const panel = document.getElementById(trigger.getAttribute('aria-controls'));
      if (!panel) return;
      trigger.setAttribute('aria-expanded', trigger.getAttribute('aria-expanded') === 'true' ? 'true' : 'false');
      panel.hidden = trigger.getAttribute('aria-expanded') !== 'true';
      trigger.addEventListener('click', function () { E2M.motion.toggleAccordion(trigger, panel); });
    });
  };

  /* ---------- Tooltips (text from data-tooltip; no HTML) ---------- */
  E2M.ui.initTooltips = function (root) {
    let tip = null;
    function show(el) {
      const text = el.getAttribute('data-tooltip');
      if (!text) return;
      if (!tip) { tip = h('div', { class: 'tooltip', role: 'tooltip' }); document.body.appendChild(tip); }
      tip.textContent = text;
      const r = el.getBoundingClientRect();
      tip.style.left = Math.max(8, r.left + r.width / 2 - 120) + 'px';
      tip.style.top = Math.max(8, r.top - 36) + 'px';
      tip.classList.add('is-open');
      tip.hidden = false;
      el.setAttribute('aria-describedby', tip.id || (tip.id = E2M.utils.uid('tip')));
    }
    function hide() { if (tip) { tip.classList.remove('is-open'); tip.hidden = true; } }
    $('[data-tooltip]', root || document).forEach(function (el) {
      el.addEventListener('mouseenter', function () { show(el); });
      el.addEventListener('mouseleave', hide);
      el.addEventListener('focus', function () { show(el); });
      el.addEventListener('blur', hide);
    });
  };

  /* Called once per page by app-shell and public pages. */
  E2M.ui.initAll = function (root) {
    E2M.ui.initTabs(root);
    E2M.ui.initMenus(root);
    E2M.ui.initAccordions(root);
    E2M.ui.initTooltips(root);
  };
  document.addEventListener('DOMContentLoaded', function () { E2M.ui.initAll(document); });
  E2M.ui.iconSvg = iconSvg;
  E2M.ui.h = h;
})();
