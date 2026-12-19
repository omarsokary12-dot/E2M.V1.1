/* E2M app shell: builds the authenticated layout inside <div id="e2m-app">.
   Usage in a Part 3 page:
     await E2M.mountAppShell({ activePage: "tasks", title: "Tasks", breadcrumbs: [...] })
   Returns an object described in PART-2-MANIFEST.md (section "mountAppShell"). */
(function () {
  'use strict';
  const E2M = window.E2M;
  if (!E2M) throw new Error('app-shell.js requires core.js');
  const h = function () { return E2M.ui.h.apply(null, arguments); };

  const ICON = {
    home: '<path d="M3 10.5L12 3l9 7.5V20a1 1 0 0 1-1 1h-5v-6H9v6H4a1 1 0 0 1-1-1z"/>',
    tasks: '<circle cx="12" cy="12" r="9"/><path d="M8.5 12.5l2.5 2.5 4.5-5"/>',
    team: '<circle cx="9" cy="8" r="3.2"/><path d="M3 20c.6-3.3 3-5 6-5s5.4 1.7 6 5"/><path d="M16 4.6a3.2 3.2 0 0 1 0 6.2M18 15c1.7.5 2.9 2.2 3 5"/>',
    messages: '<path d="M4 5h16v11H9l-5 4z"/>',
    reports: '<path d="M7 3h7l5 5v13H7z"/><path d="M14 3v5h5M10 13h6M10 17h6"/>',
    analytics: '<path d="M4 20V10M10 20V4M16 20v-7M22 20H2"/>',
    organization: '<rect x="5" y="3" width="14" height="18" rx="1"/><path d="M9 7h2M13 7h2M9 11h2M13 11h2M10 21v-4h4v4"/>',
    notifications: '<path d="M6 16V11a6 6 0 0 1 12 0v5l2 2H4z"/><path d="M10 20a2 2 0 0 0 4 0"/>',
    settings: '<circle cx="12" cy="12" r="3"/><path d="M12 2.8v2.4M12 18.8v2.4M4.2 7.2l2 1.2M17.8 15.6l2 1.2M4.2 16.8l2-1.2M17.8 8.4l2-1.2"/>',
    profile: '<circle cx="12" cy="8" r="4"/><path d="M4 21c.8-4 4-6 8-6s7.2 2 8 6"/>',
    menu: '<path d="M4 7h16M4 12h16M4 17h16"/>',
    search: '<circle cx="11" cy="11" r="6.5"/><path d="M20 20l-4.2-4.2"/>',
    chevron: '<path d="M6 9l6 6 6-6"/>',
    logout: '<path d="M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4"/><path d="M16 17l5-5-5-5M21 12H9"/>',
  };
  function svg(name, cls) {
    const icon = document.createElement('e2m-icon');
    icon.setAttribute('name', name);
    if (cls) icon.className = cls;
    icon.setAttribute('aria-hidden', 'true');
    return icon;
  }

  function t(value) { return E2M.i18n ? E2M.i18n.t(value) : value; }

  /* Navigation. `permission` must be a key from the canonical catalog (GET /api/v1/permissions/catalog)
     or null. Part 2 ships no hard-coded keys: a null permission means the item is shown to every
     member, and the server decides what data each page receives. Set the key once Part 1 publishes it. */
  const NAV = [
    { key: 'dashboard', label: t('Dashboard'), href: '/dashboard.html', icon: 'home' },
    { key: 'tasks', label: t('Tasks'), href: '/tasks.html', icon: 'tasks' },
    { key: 'team', label: t('Team'), href: '/team.html', icon: 'team', permission: null },
    { key: 'messages', label: t('Messages'), href: '/messages.html', icon: 'messages' },
    { key: 'reports', label: t('Reports'), href: '/reports.html', icon: 'reports', permission: null },
    { key: 'analytics', label: t('Analytics'), href: '/analytics.html', icon: 'analytics', permission: null },
    { key: 'organization', label: t('Organization'), href: '/organization.html', icon: 'organization', permission: null },
    { key: 'notifications', label: t('Notifications'), href: '/notifications.html', icon: 'notifications' },
    { key: 'settings', label: t('Settings'), href: '/settings.html', icon: 'settings' },
    { key: 'profile', label: t('Profile'), href: '/profile.html', icon: 'profile' },
  ];


  function visibleNav(me, catalog, activePage) {
    return NAV.filter(function (item) {
      if (!item.permission) return true;
      if (!me || !Array.isArray(me.permissions)) return false;
      if (catalog && catalog.keys.indexOf(item.permission) === -1) return false;
      return me.permissions.indexOf(item.permission) !== -1;
    }).map(function (item) {
      return Object.assign({}, item, { current: item.key === activePage });
    });
  }

  function brandNode() {
    return h('a', { class: 'brand', href: '/dashboard.html' }, [
      h('img', { class: 'brand-mark', src: '/assets/e2m-logo.png', alt: '', width: '40', height: '40' }),
      h('span', { class: 'brand-text', text: 'Employee 2 Manager' }),
    ]);
  }

  function avatarNode(user, cls) {
    const url = user && user.avatarUrl ? E2M.utils.safeUrl(user.avatarUrl, '') : '';
    if (url) return h('span', { class: 'avatar ' + (cls || '') }, [h('img', { src: url, alt: '', width: '40', height: '40' })]);
    return h('span', { class: 'avatar ' + (cls || ''), 'aria-hidden': 'true', text: E2M.utils.getInitials(user && user.fullName) });
  }

  function navLink(item) {
    const a = h('a', { href: item.href, title: item.label, 'data-nav': item.key }, [
      svg(item.icon),
      h('span', { text: item.label }),
    ]);
    if (item.current) a.setAttribute('aria-current', 'page');
    a.addEventListener('click', function () { closeNav(); });
    return a;
  }

  let navOpen = false;
  let sidebarEl = null, toggleEl = null, backdropEl = null;
  function openNav() {
    if (!sidebarEl) return;
    navOpen = true;
    sidebarEl.setAttribute('data-open', 'true');
    toggleEl && toggleEl.setAttribute('aria-expanded', 'true');
    if (!backdropEl) {
      backdropEl = h('div', { class: 'nav-backdrop', on: { click: closeNav } });
      document.body.appendChild(backdropEl);
    }
    const first = sidebarEl.querySelector('a');
    if (first) first.focus({ preventScroll: true });
  }
  function closeNav(returnFocus) {
    if (!sidebarEl || !navOpen) return;
    navOpen = false;
    sidebarEl.setAttribute('data-open', 'false');
    toggleEl && toggleEl.setAttribute('aria-expanded', 'false');
    if (backdropEl && backdropEl.parentNode) backdropEl.parentNode.removeChild(backdropEl);
    backdropEl = null;
    if (returnFocus !== false && toggleEl) toggleEl.focus({ preventScroll: true });
  }
  document.addEventListener('keydown', function (e) {
    if (e.key === 'Escape' && navOpen) closeNav();
  });
  window.matchMedia('(min-width: 901px)').addEventListener('change', function (e) { if (e.matches) closeNav(false); });

  function renderBreadcrumbs(items) {
    if (!items || !items.length) return null;
    const ol = h('ol', {}, items.map(function (it, i) {
      const last = i === items.length - 1;
      const inner = it.href && !last ? h('a', { href: E2M.utils.safeUrl(it.href, '#'), text: it.label }) : h('span', { text: it.label });
      const li = h('li', {}, [inner]);
      if (last) li.setAttribute('aria-current', 'page');
      return li;
    }));
    return h('nav', { class: 'breadcrumbs', 'aria-label': 'Breadcrumb' }, [ol]);
  }

  function showOfflineStatus(online) {
    const bar = document.getElementById('e2m-status-bar');
    if (!bar) return;
    bar.setAttribute('data-visible', online ? 'false' : 'true');
    bar.textContent = online ? '' : 'You are offline. Changes will not save until the connection returns.';
  }

  E2M.mountAppShell = async function (options) {
    const o = options || {};
    const root = document.getElementById('e2m-app');
    if (!root) throw new Error('mountAppShell: the page needs an element with id "e2m-app".');

    // Public config and the authenticated session are independent requests. Fetch them in
    // parallel so the app shell does not pay two network round-trips on every page navigation.
    const initial = await Promise.all([E2M.config.load(), E2M.auth.requireSession()]);
    const me = initial[1];
    if (!me || !me.membership) {
      window.location.replace('/onboarding.html');
      return new Promise(function () {});
    }

    const user = me.user || {};
    const membership = me.membership || {};
    const workspaceName = (membership.workspace && membership.workspace.name) || 'Workspace';
    const roleLabel = membership.role === 'owner' ? 'Owner' : membership.role === 'manager' ? 'Manager' : 'Employee';
    // None of the current navigation entries has a permission-catalog key. Avoid a protected
    // extra request on every route; if a future nav item needs one, load it only then.
    let catalog = E2M.auth.getPermissionCatalog ? E2M.auth.getPermissionCatalog() : null;
    if (NAV.some(function (item) { return !!item.permission; })) {
      try { catalog = await E2M.auth.loadPermissionCatalog(); } catch (e) { catalog = null; }
    }
    const nav = visibleNav(me, catalog, o.activePage);

    root.textContent = '';
    const pageViews = new Map();
    let activeView = null;
    const skip = h('a', { class: 'skip-link', href: '#e2m-content', text: 'Skip to content' });
    const status = h('div', { id: 'e2m-status-bar', class: 'app-status-bar', role: 'status', 'data-visible': 'false' });

    /* Full-width top navigation rail (legacy class name retained for CSS/API compatibility). */
    sidebarEl = h('aside', { class: 'app-sidebar', id: 'e2m-sidebar', 'aria-label': 'Main navigation', 'data-open': 'false' }, [
      brandNode(),
      h('div', { class: 'workspace-chip' }, [
        h('span', { class: 'avatar avatar-sm', 'aria-hidden': 'true', text: E2M.utils.getInitials(workspaceName) }),
        h('div', { class: 'meta' }, [h('strong', { text: workspaceName }), h('span', { text: roleLabel })]),
      ]),
      h('nav', { 'aria-label': 'Primary' }, [
        h('div', { class: 'app-nav-label', text: 'Work' }),
        h('div', { class: 'app-nav' }, nav.filter(function (n) { return ['dashboard', 'tasks', 'team', 'messages', 'reports', 'analytics'].indexOf(n.key) !== -1; }).map(navLink)),
        h('div', { class: 'app-nav-label', text: 'Account' }),
        h('div', { class: 'app-nav' }, nav.filter(function (n) { return ['organization', 'notifications', 'settings', 'profile'].indexOf(n.key) !== -1; }).map(navLink)),
      ]),
      h('div', { class: 'app-sidebar-foot', text: 'E2M · Evidence-based accountability' }),
    ]);

    /* Profile menu */
    const menuId = E2M.utils.uid('profile-menu');
    const profileMenu = h('div', { class: 'menu', id: menuId, role: 'menu', 'aria-label': 'Account' }, [
      h('div', { class: 'menu-head' }, [h('strong', { text: user.fullName || 'Your account' }), h('span', { text: user.email || '' })]),
      h('div', { class: 'menu-sep', role: 'separator' }),
      h('a', { class: 'menu-item', role: 'menuitem', href: '/profile.html' }, [svg('profile'), h('span', { text: 'Profile' })]),
      h('a', { class: 'menu-item', role: 'menuitem', href: '/settings.html' }, [svg('settings'), h('span', { text: 'Settings' })]),
      h('div', { class: 'menu-sep', role: 'separator' }),
      h('button', { class: 'menu-item danger', role: 'menuitem', type: 'button', on: { click: function () { E2M.auth.signOut(); } } }, [svg('logout'), h('span', { text: 'Sign out' })]),
    ]);
    profileMenu.hidden = true;
    const profileWrap = h('div', { class: 'profile-wrap' }, [
      h('button', { class: 'icon-btn', type: 'button', 'aria-label': 'Account menu for ' + (user.fullName || 'you'), 'aria-haspopup': 'menu', 'aria-expanded': 'false', 'data-menu-trigger': '', 'aria-controls': menuId }, [avatarNode(user, 'avatar-sm')]),
      profileMenu,
    ]);

    /* Page toolbar below the main navigation rail. */
    toggleEl = h('button', { class: 'icon-btn nav-toggle', type: 'button', 'aria-label': 'Open navigation', 'aria-controls': 'e2m-sidebar', 'aria-expanded': 'false', on: { click: function () { navOpen ? closeNav() : openNav(); } } }, [svg('menu')]);
    sidebarEl.insertBefore(toggleEl, sidebarEl.querySelector('nav'));
    const openSearch = function () {
      if (typeof o.onSearch === 'function') return o.onSearch();
      E2M.events.emit('search:open');
      E2M.ui.openModal({
        title: 'Search',
        body: 'Workspace search is not connected for this page yet.',
        actions: [{ label: 'Close', variant: 'btn-ghost' }],
      });
    };
    const searchEntry = h('button', { class: 'search-entry', type: 'button', 'aria-label': 'Search workspace', on: { click: openSearch } }, [svg('search'), h('span', { text: 'Search' }), h('kbd', { 'aria-hidden': 'true', text: '/' })]);
    const searchMobile = h('button', { class: 'icon-btn search-trigger-mobile', type: 'button', 'aria-label': 'Search workspace', on: { click: openSearch } }, [svg('search')]);
    const notifLink = h('a', { class: 'icon-btn', href: '/notifications.html', 'aria-label': 'Notifications' }, [svg('notifications')]);

    const crumbs = renderBreadcrumbs(o.breadcrumbs);
    const titleEl = h('div', { class: 'topbar-page-title', text: o.title || '' });
    const isCollapsed = false;
    let shell = null;
    const themeToggle = h('button', { class: 'icon-btn', type: 'button', 'data-theme-toggle': '', 'aria-label': 'Change theme', title: 'Change theme' }, [svg('sun')]);
    const languageToggle = h('button', { class: 'language-toggle language-toggle--app', type: 'button', 'data-language-toggle': '', 'aria-label': 'Switch language to Arabic', text: 'AR' });
    const topbar = h('header', { class: 'app-topbar' }, [
      h('div', { class: 'topbar-title' }, [crumbs, titleEl]),
      h('div', { class: 'topbar-actions' }, [searchEntry, searchMobile, themeToggle, languageToggle, notifLink, profileWrap]),
    ]);

    const main = h('main', { id: 'e2m-content', class: 'app-content', tabindex: '-1', 'data-page-root': '' });
    const col = h('div', { class: 'app-main-col' }, [status, topbar, main]);
    shell = h('div', { class: 'app-shell', 'data-collapsed': String(isCollapsed) }, [sidebarEl, col]);
    root.appendChild(skip);
    root.appendChild(shell);
    if (E2M.theme) E2M.theme.apply(E2M.theme.preference());
    if (E2M.i18n && E2M.i18n.refresh) E2M.i18n.refresh();

    window.addEventListener('offline', function () { showOfflineStatus(false); E2M.ui.toast('Connection lost.', 'warn'); });
    window.addEventListener('online', function () { showOfflineStatus(true); E2M.ui.toast('Back online.', 'ok'); });
    if (!navigator.onLine) showOfflineStatus(false);

    E2M.ui.initAll(root);
    const titleSetter = function (title, crumbsItems) {
      titleEl.textContent = title || '';
      document.title = (title ? title + ' · ' : '') + 'E2M';
      const next = renderBreadcrumbs(crumbsItems);
      const existing = topbar.querySelector('.breadcrumbs');
      if (existing) existing.replaceWith(next || h('span'));
      else if (next) topbar.querySelector('.topbar-title').insertBefore(next, titleEl);
    };
    const setActivePage = function (activePage) {
      root.querySelectorAll('[data-nav]').forEach(function (link) {
        if (link.getAttribute('data-nav') === activePage) link.setAttribute('aria-current', 'page');
        else link.removeAttribute('aria-current');
      });
    };
    const showPage = function (routeId, activePage, title, crumbsItems) {
      const key = String(routeId || activePage || 'dashboard');
      let view = pageViews.get(key);
      if (!view) {
        view = document.createElement('section');
        view.className = 'e2m-route-view';
        view.setAttribute('data-route-view', key);
        view.setAttribute('aria-label', title || key);
        main.appendChild(view);
        pageViews.set(key, view);
      }
      const changed = activeView !== view;
      if (changed && activeView) {
        const previousKey = activeView.getAttribute('data-route-view') || '';
        E2M.events.emit('route:deactivate', {
          routeId: previousKey,
          activePage: previousKey.split(':')[0],
          key: previousKey,
          nextRouteId: key
        }, root);
      }
      pageViews.forEach(function (candidate, candidateKey) {
        candidate.hidden = candidateKey !== key;
      });
      activeView = view;
      setActivePage(activePage || key.split(':')[0]);
      titleSetter(title || '', crumbsItems);
      if (changed && E2M.motion) E2M.motion.pageEnter(view);
      E2M.events.emit('route:shown', { routeId: key, activePage: activePage || key.split(':')[0] }, root);
      return view;
    };
    document.title = (o.title ? o.title + ' · ' : '') + 'E2M';
    E2M.motion.pageEnter(main);
    E2M.events.emit('shell:ready', { activePage: o.activePage }, root);

    const shellRef = {
      /** Main content container. Part 3 renders page content here. */
      main: main,
      /** The #e2m-app root. */
      root: root,
      /** Sidebar <aside> and its open/close helpers. */
      sidebar: sidebarEl,
      openNav: openNav,
      closeNav: closeNav,
      /** Top header, toggle button and profile menu wrapper. */
      header: topbar,
      /** Toast, modal and drawer containers are created on demand by E2M.ui. */
      toastRoot: document.getElementById('e2m-toast-root'),
      overlayRoot: document.getElementById('e2m-overlay-root'),
      /** Signed-in user and membership as returned by GET /api/v1/me. */
      user: user,
      membership: membership,
      permissions: Array.isArray(me.permissions) ? me.permissions.slice() : [],
      permissionCatalogVersion: catalog ? catalog.version : null,
      navItems: nav,
      setTitle: titleSetter,
      setActivePage: setActivePage,
      showPage: showPage,
      get activePageView() { return activeView; },
      pageViews: pageViews,
      /** Entry point for a Part 3 page to show a loading state for the whole content area. */
      setLoading: function (state) { E2M.ui.setLoading(main, state); },
    };
    window.__E2M_ACTIVE_SHELL = shellRef;
    return shellRef;
  };
})();
