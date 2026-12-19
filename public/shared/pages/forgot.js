/* Password reset request. The server answers the same way whether or not the account exists. */
(function () {
  'use strict';
  const E2M = window.E2M;
  const F = E2M.forms;
  document.addEventListener('DOMContentLoaded', function () {
    const form = document.getElementById('forgot-form');
    const submit = document.getElementById('forgot-submit');
    form.addEventListener('submit', async function (e) {
      e.preventDefault();
      E2M.ui.setAlert(document.getElementById('forgot-alert'), '', 'error');
      E2M.ui.setFieldError(form.email, '');
      if (!F.validEmail(form.email.value)) { E2M.ui.setFieldError(form.email, 'Enter a valid email address.'); form.email.focus(); return; }
      F.busy(submit, true);
      try {
        await E2M.auth.requestPasswordReset(form.email.value.trim());
        F.busy(submit, false);
        F.showState(document, 'sent');
      } catch (err) {
        F.busy(submit, false);
        E2M.ui.setAlert(document.getElementById('forgot-alert'), F.friendlyError(err, 'We could not send the link. Try again.'), 'error');
      }
    });
  });
})();
