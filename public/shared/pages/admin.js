(function () {
  'use strict';
  document.addEventListener('DOMContentLoaded', function () {
    const alertBox = document.getElementById('admin-alert');
    const refreshButton = document.getElementById('admin-refresh');
    const signoutButton = document.getElementById('admin-signout');
    const numberFormat = new Intl.NumberFormat();

    function status(id, value) {
      const node = document.getElementById(id);
      if (!node) return;
      const ok = value === 'online' || value === 'configured';
      node.textContent = value === 'not_configured' ? 'Not configured' : value === 'online' ? 'Online' : value === 'configured' ? 'Configured' : 'Unavailable';
      node.dataset.state = ok ? 'ok' : 'bad';
    }
    function notice(message, kind) {
      alertBox.textContent = message;
      alertBox.dataset.visible = 'true';
      alertBox.dataset.kind = kind || 'info';
    }
    async function load() {
      refreshButton.disabled = true;
      refreshButton.textContent = 'Refreshing…';
      notice('Loading platform metrics securely…', 'info');
      try {
        const response = await fetch('/api/admin/overview', { method: 'GET', credentials: 'same-origin', headers: { Accept: 'application/json' } });
        const body = await response.json().catch(function () { return {}; });
        if (response.status === 401) { window.location.replace('/login.html?next=%2Fadmin.html'); return; }
        if (response.status === 404 || response.status === 403) { notice('This account is not enabled for the private platform admin panel.', 'error'); return; }
        if (!response.ok || !body.ok) throw new Error('The admin overview could not be loaded. Check the server and database connection.');
        Object.keys(body.database || {}).forEach(function (key) {
          const element = document.querySelector('[data-count="' + key + '"]');
          if (!element) return;
          const metric = body.database[key];
          element.textContent = metric && metric.available && metric.count !== null ? numberFormat.format(metric.count) : 'N/A';
        });
        status('service-app', body.services && body.services.application);
        status('service-supabase', body.services && body.services.supabase);
        status('service-gemini', body.services && body.services.gemini);
        const date = body.generatedAt ? new Date(body.generatedAt) : null;
        document.getElementById('admin-updated').textContent = date && !Number.isNaN(date.getTime()) ? 'Updated ' + date.toLocaleString() : 'Updated just now';
        notice('Admin session verified. Aggregate platform metrics loaded.', 'ok');
      } catch (error) {
        notice(error && error.message ? error.message : 'Unable to connect to the admin service.', 'error');
      } finally {
        refreshButton.disabled = false;
        refreshButton.textContent = 'Refresh data';
      }
    }
    refreshButton.addEventListener('click', load);
    signoutButton.addEventListener('click', function () {
      if (window.E2M && window.E2M.auth) window.E2M.auth.signOut();
      else window.location.replace('/login.html');
    });
    load();
  });
})();
