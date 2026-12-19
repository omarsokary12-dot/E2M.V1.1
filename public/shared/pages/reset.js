/* Choose a new password. The emailed link has already created a server-side recovery session
   (HttpOnly cookie) before this page opens, so this page never handles a token. */
(function () {
  'use strict';
  const E2M = window.E2M;
  const F = E2M.forms;
  document.addEventListener('DOMContentLoaded', async function () {
    const form = document.getElementById('reset-form');
    const submit = document.getElementById('reset-submit');
    const alertEl = document.getElementById('reset-alert');
    F.bindPasswordToggles(form);
    F.bindStrength(form.password, document.getElementById('pw-meter'), document.getElementById('pw-label'));
    try {
      const me = await E2M.auth.probe(true);
      if (!me) { F.showState(document, 'invalid'); return; }
      F.showState(document, 'form');
    } catch (err) {
      E2M.ui.setAlert(alertEl, 'We could not check your reset link. Check your connection and try again.', 'error');
      F.showState(document, 'invalid');
      return;
    }
    form.addEventListener('submit', async function (e) {
      e.preventDefault();
      E2M.ui.setFieldError(form.password, F.validPassword(form.password.value) ? '' : F.PASSWORD_HINT);
      E2M.ui.setFieldError(form.confirmPassword, form.confirmPassword.value !== form.password.value ? 'The passwords do not match.' : '');
      if (form.password.getAttribute('aria-invalid') || form.confirmPassword.getAttribute('aria-invalid')) {
        (form.password.getAttribute('aria-invalid') ? form.password : form.confirmPassword).focus();
        return;
      }
      F.busy(submit, true);
      try {
        await E2M.auth.updatePassword(form.password.value);
        await E2M.auth.signOut({ next: '/login.html?reset=1' });
      } catch (err) {
        E2M.ui.setAlert(alertEl, F.friendlyError(err, 'We could not update your password. Request a new link and try again.'), 'error');
        F.busy(submit, false);
      }
    });
  });
})();
