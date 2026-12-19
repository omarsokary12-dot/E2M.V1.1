/* E2M single-shell navigation.
 * App sections mount once, stay in the DOM, and are instantly reactivated on later visits.
 * New sections load their page scripts in the background and receive a full-page skeleton meanwhile.
 */
(function () {
  'use strict';
  var E2M = window.E2M;
  if (!E2M) throw new Error('router.js requires core.js');

  window.E2MPages = window.E2MPages || {};
  var ROUTES = {
    '/dashboard.html': { page: 'dashboard', nav: 'dashboard', title: 'Dashboard', assets: ['/js/features/api/adapter.js', '/js/features/dashboard/dashboard.js', '/js/features/dashboard/boot.js'] },
    '/tasks.html': { page: 'tasks', nav: 'tasks', title: 'Tasks', assets: ['/js/features/api/adapter.js', '/js/features/tasks/tasks.js', '/js/features/tasks/recurring.js', '/js/features/tasks/boot.js'] },
    '/team.html': { page: 'team', nav: 'team', title: 'Team', assets: ['/js/features/api/adapter.js', '/js/features/team/team.js', '/js/features/team/boot.js'] },
    '/messages.html': { page: 'messages', nav: 'messages', title: 'Messages', assets: ['/js/features/api/adapter.js', '/js/features/messages/messages.js', '/js/features/messages/boot.js'] },
    '/reports.html': { page: 'reports', nav: 'reports', title: 'Reports', assets: ['/js/features/api/adapter.js', '/js/features/reports/reports.js', '/js/features/reports/boot.js'] },
    '/analytics.html': { page: 'analytics', nav: 'analytics', title: 'Analytics', assets: ['/vendor/chart.umd.js', '/js/page-analytics.js'] },
    '/organization.html': { page: 'organization', nav: 'organization', title: 'Organization', assets: ['/js/page-organization.js'] },
    '/notifications.html': { page: 'notifications', nav: 'notifications', title: 'Notifications', assets: ['/js/page-notifications.js'] },
    '/settings.html': { page: 'settings', nav: 'settings', title: 'Settings', assets: ['/js/page-settings.js'] },
    '/profile.html': { page: 'profile', nav: 'profile', title: 'Profile', assets: ['/js/page-profile.js'] },
    '/task.html': { page: 'task', nav: 'tasks', title: 'Task', assets: ['/js/page-task.js'] },
    '/review.html': { page: 'review', nav: 'tasks', title: 'Review queue', assets: ['/js/features/api/adapter.js', '/js/features/tasks/tasks.js', '/js/features/review/boot.js'] }
  };

  var loadedScripts = new Set(Array.prototype.map.call(document.scripts, function (s) {
    try { return new URL(s.src, location.href).href; } catch (_) { return ''; }
  }).filter(Boolean));
  var scriptPromises = new Map();
  var mounted = new Set();
  var activeRequest = 0;
  var activeKey = '';

  function loadScript(src) {
    var url;
    try { url = new URL(src, location.origin).href; }
    catch (_) { return Promise.reject(new Error('Invalid page asset URL.')); }
    if (loadedScripts.has(url)) return Promise.resolve();
    if (scriptPromises.has(url)) return scriptPromises.get(url);

    var promise = new Promise(function (resolve, reject) {
      var script = document.createElement('script');
      script.src = url;
      script.async = false;
      script.dataset.e2mRouteAsset = 'true';
      script.onload = function () {
        loadedScripts.add(url);
        resolve();
      };
      script.onerror = function () {
        script.remove();
        reject(new Error('Could not load page module. Please check your connection and retry.'));
      };
      document.head.appendChild(script);
    }).catch(function (error) {
      scriptPromises.delete(url);
      throw error;
    });
    scriptPromises.set(url, promise);
    return promise;
  }

  function routeFor(url) { return ROUTES[url.pathname] || null; }
  function cacheKey(url, route) {
    if (route.page === 'task') {
      var taskId = new URLSearchParams(url.search).get('id') || 'missing';
      return 'task:' + taskId;
    }
    if (route.page === 'messages') {
      var conversationId = new URLSearchParams(url.search).get('c') || '';
      return /^[0-9a-f-]{36}$/i.test(conversationId) ? 'messages:' + conversationId : 'messages';
    }
    return route.page;
  }
  function titleFor(route, url) {
    if (route.page === 'task') return route.title;
    return route.title;
  }
  function pageSkeleton() {
    return '<div class="e2m-page-skeleton" aria-label="Loading page content" role="status">' +
      '<div class="e2m-skeleton-heading"><span class="skeleton" style="width:220px;height:30px"></span><span class="skeleton" style="width:130px;height:38px"></span></div>' +
      '<div class="e2m-skeleton-kpis">' + Array.from({length:4}, function(){ return '<span class="skeleton" style="height:112px"></span>'; }).join('') + '</div>' +
      '<div class="e2m-skeleton-columns"><span class="skeleton" style="height:290px"></span><span class="skeleton" style="height:290px"></span></div>' +
      '<span class="skeleton" style="height:190px"></span></div>';
  }
  function showError(view, error, retry) {
    view.textContent = '';
    var panel = document.createElement('div');
    panel.className = 'card e2m-route-error';
    var title = document.createElement('h2');
    title.textContent = 'This page could not be opened';
    var detail = document.createElement('p');
    detail.className = 'muted';
    detail.textContent = error && error.message ? error.message : 'Check your connection and try again.';
    var button = document.createElement('button');
    button.className = 'btn';
    button.type = 'button';
    button.textContent = 'Try again';
    button.addEventListener('click', retry);
    panel.append(title, detail, button);
    view.appendChild(panel);
  }

  async function ensurePageAssets(route) {
    var scripts = route && Array.isArray(route.assets) ? route.assets : [];
    for (var i = 0; i < scripts.length; i += 1) await loadScript(scripts[i]);
  }

  function getShell() { return window.__E2M_ACTIVE_SHELL || null; }
  function activateCached(key, route, url) {
    var shell = getShell();
    if (!shell || !shell.pageViews || !shell.pageViews.has(key)) return false;
    shell.showPage(key, route.nav, titleFor(route, url));
    return true;
  }

  async function visit(input, options) {
    var opts = options || {};
    var url;
    try { url = new URL(input, location.href); } catch (_) { return false; }
    if (url.origin !== location.origin) return false;
    var route = routeFor(url);
    if (!route) return false;

    var key = cacheKey(url, route);
    if (!opts.popstate && !opts.initial && (url.pathname !== location.pathname || url.search !== location.search || url.hash !== location.hash)) {
      history.pushState({ e2m: true, key: key }, '', url.pathname + url.search + url.hash);
    } else if (opts.replace) {
      history.replaceState({ e2m: true, key: key }, '', url.pathname + url.search + url.hash);
    }
    activeKey = key;
    var requestId = ++activeRequest;

    if (mounted.has(key) && activateCached(key, route, url)) {
      document.title = titleFor(route, url) + ' · E2M';
      window.scrollTo(0, 0);
      E2M.events.emit('route:activate', { route: route.page, key: key });
      return true;
    }

    var shell = getShell();
    var view = shell && shell.showPage ? shell.showPage(key, route.nav, titleFor(route, url)) : null;
    if (view) {
      view.setAttribute('aria-busy', 'true');
      view.innerHTML = pageSkeleton();
    }

    try {
      // The initial document already loaded its own route scripts. On later routes,
      // prefetch loads these modules before click whenever possible; first-time visits
      // fetch only the target route's scripts, not a replacement HTML document.
      var alreadyRegistered = window.E2MPages && typeof window.E2MPages[route.page] === 'function';
      if (!alreadyRegistered) await ensurePageAssets(route);
      if (requestId !== activeRequest || activeKey !== key) return true;
      var init = window.E2MPages && window.E2MPages[route.page];
      if (typeof init !== 'function') throw new Error('The page module was not registered.');
      await init();
      if (requestId !== activeRequest || activeKey !== key) return true;
      mounted.add(key);
      var activeShell = getShell();
      var activeView = activeShell && activeShell.pageViews && activeShell.pageViews.get(key);
      if (activeView) activeView.removeAttribute('aria-busy');
      if (activeView && window.E2MFilePicker) window.E2MFilePicker.init(activeView);
      window.scrollTo(0, 0);
      E2M.events.emit('route:activate', { route: route.page, key: key });
      return true;
    } catch (error) {
      if (requestId !== activeRequest) return true;
      var errShell = getShell();
      var errView = errShell && errShell.pageViews && errShell.pageViews.get(key);
      if (errView) { errView.removeAttribute('aria-busy'); showError(errView, error, function () { visit(url.href, { replace: true }); }); }
      else if (E2M.ui && E2M.ui.toast) E2M.ui.toast(error.message || 'Could not load page.', 'error');
      return false;
    }
  }

  function isModifiedClick(event) {
    return event.metaKey || event.ctrlKey || event.shiftKey || event.altKey || event.button !== 0;
  }
  document.addEventListener('click', function (event) {
    if (event.defaultPrevented || isModifiedClick(event)) return;
    var anchor = event.target && event.target.closest ? event.target.closest('a[href]') : null;
    if (!anchor || anchor.hasAttribute('download') || anchor.target === '_blank' || anchor.hasAttribute('data-no-spa')) return;
    var url;
    try { url = new URL(anchor.href, location.href); } catch (_) { return; }
    if (url.origin !== location.origin || !routeFor(url)) return;
    // Preserve native in-page anchor behavior such as the skip-to-content link.
    if (url.pathname === location.pathname && url.search === location.search && url.hash) return;
    event.preventDefault();
    visit(url.href);
  });

  function warmAnchor(event) {
    var anchor = event.target && event.target.closest ? event.target.closest('a[href]') : null;
    if (!anchor || anchor.hasAttribute('download') || anchor.target === '_blank') return;
    var url;
    try { url = new URL(anchor.href, location.href); } catch (_) { return; }
    if (url.origin !== location.origin || !routeFor(url) || url.pathname === location.pathname) return;
    ensurePageAssets(routeFor(url)).catch(function () { /* Prefetch is optional; navigation retries normally. */ });
  }
  document.addEventListener('pointerover', warmAnchor, { passive: true });
  document.addEventListener('focusin', warmAnchor);
  document.addEventListener('touchstart', warmAnchor, { passive: true });

  window.addEventListener('popstate', function () { visit(location.href, { popstate: true }); });

  window.E2MPageRouter = {
    currentKey: function () { return activeKey || cacheKey(new URL(location.href), routeFor(new URL(location.href)) || { page: 'dashboard' }); },
    navigate: visit,
    isMounted: function (key) { return mounted.has(key); },
  };

  document.addEventListener('DOMContentLoaded', function () {
    if (routeFor(new URL(location.href))) visit(location.href, { initial: true, replace: true });
  }, { once: true });
})();
