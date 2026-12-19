/* Sign-in: the server sets HttpOnly session cookies. Then the page checks membership and redirects. */
(function () {
  'use strict';
  const E2M = window.E2M;
  const F = E2M.forms;
  document.addEventListener('DOMContentLoaded', function () {
    const form = document.getElementById('login-form');
    const alertEl = document.getElementById('login-alert');
    const submit = document.getElementById('login-submit');
    const params = new URLSearchParams(window.location.search);
    F.bindPasswordToggles(document);

    // Restore an existing server-managed session automatically. Tokens remain in
    // HttpOnly cookies; this probe never reads or stores credentials in JavaScript.
    E2M.auth.probe(true).then(function (me) {
      if (!me) return;
      window.location.replace(me.membership ? F.nextTarget('/dashboard.html') : '/onboarding.html');
    }).catch(function () { /* keep the sign-in form available during transient outages */ });

    if (params.get('expired') === '1') E2M.ui.setAlert(document.getElementById('login-info'), 'Your session ended. Sign in again to continue.', 'info');
    if (params.get('reset') === '1') E2M.ui.setAlert(document.getElementById('login-info'), 'Your password was updated. Sign in with your new password.', 'ok');

    form.addEventListener('submit', async function (e) {
      e.preventDefault();
      E2M.ui.setAlert(alertEl, '', 'error');
      const email = form.email, password = form.password;
      E2M.ui.setFieldError(email, '');
      E2M.ui.setFieldError(password, '');
      let ok = true;
      if (!F.validEmail(email.value)) { E2M.ui.setFieldError(email, 'Enter the email address you registered with.'); ok = false; }
      if (!password.value) { E2M.ui.setFieldError(password, 'Enter your password.'); ok = false; }
      if (!ok) { form.classList.remove('is-shake'); void form.offsetWidth; (email.getAttribute('aria-invalid') ? email : password).focus(); return; }

      F.busy(submit, true);
      try {
        await E2M.auth.signIn(email.value.trim(), password.value);
        const me = await E2M.auth.loadMe(true);
        window.location.replace(me && me.membership ? F.nextTarget('/dashboard.html') : '/onboarding.html');
      } catch (err) {
        E2M.ui.setAlert(alertEl, F.friendlyError(err, 'We could not sign you in. Try again.'), 'error');
        F.busy(submit, false);
        password.value = '';
        password.focus();
      }
    });
  });
})();
