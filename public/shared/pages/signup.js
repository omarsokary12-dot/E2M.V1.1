/* Registration: one request to POST /api/v1/auth/signup with the photo as a data URL.
   The server creates the account and profile and either signs the user in (cookies set)
   or reports that email confirmation is required. */
(function () {
  'use strict';
  const E2M = window.E2M;
  const F = E2M.forms;
  document.addEventListener('DOMContentLoaded', function () {
    const form = document.getElementById('signup-form');
    if (!form) return;
    const alertEl = document.getElementById('signup-alert');
    const submit = document.getElementById('signup-submit');
    const progressWrap = document.getElementById('signup-progress');
    const progressBar = document.getElementById('signup-progress-bar');
    const progressLabel = document.getElementById('signup-progress-label');
    const photoError = document.getElementById('photo-error');
    const getPhoto = F.bindPhoto(form.photo, document.getElementById('photo-preview'), photoError);
    F.bindPasswordToggles(form);
    F.bindStrength(form.password, document.getElementById('pw-meter'), document.getElementById('pw-label'));
    F.bindRoleSwitch(form);

    // A signed-in visitor should return directly to the workspace rather than
    // accidentally creating a second account. Session state is verified server-side.
    E2M.auth.probe(true).then(function (me) {
      if (!me) return;
      window.location.replace(me.membership ? '/dashboard.html' : '/onboarding.html');
    }).catch(function () { /* do not block registration if the session check is temporarily offline */ });

    const preset = new URLSearchParams(window.location.search).get('as');
    if (preset === 'employee') {
      const r = form.querySelector('input[name="role"][value="employee"]');
      r.checked = true; r.dispatchEvent(new Event('change'));
    }

    function validate() {
      let ok = true, first = null;
      const mark = function (input, msg) {
        E2M.ui.setFieldError(input, msg);
        if (msg) { ok = false; if (!first) first = input; }
      };
      const role = form.role.value;
      mark(form.fullName, form.fullName.value.trim().length < 2 ? 'Enter your full name.' : '');
      mark(form.email, F.validEmail(form.email.value) ? '' : 'Enter a valid work email address.');
      mark(form.password, F.validPassword(form.password.value) ? '' : F.PASSWORD_HINT);
      mark(form.confirmPassword, form.confirmPassword.value !== form.password.value ? 'The passwords do not match.' : '');
      if (!getPhoto()) { photoError.textContent = 'Add a profile photo to continue.'; ok = false; if (!first) first = form.photo; }
      if (role === 'owner') mark(form.companyName, form.companyName.value.trim().length < 2 ? 'Enter your company name.' : '');
      if (role === 'employee') mark(form.inviteCode, F.validInvite(form.inviteCode.value) ? '' : 'Enter the code exactly as your administrator sent it: E2M-XXXX-XXXX-XXXX.');
      if (!form.terms.checked) { E2M.ui.setAlert(alertEl, 'Accept the Terms and Privacy Policy to continue.', 'error'); ok = false; if (!first) first = form.terms; }
      if (first) first.focus();
      return ok;
    }

    function setProgress(pct, label) {
      progressWrap.hidden = false;
      progressBar.classList.add('is-measured');
      progressBar.style.setProperty('--p', String(pct / 100));
      progressBar.setAttribute('aria-valuenow', String(Math.round(pct)));
      progressLabel.textContent = label;
    }

    form.addEventListener('submit', async function (e) {
      e.preventDefault();
      E2M.ui.setAlert(alertEl, '', 'error');
      if (!validate()) { form.classList.remove('is-shake'); void form.offsetWidth; return; }
      const role = form.role.value;
      F.busy(submit, true);
      try {
        setProgress(5, 'Reading your photo');
        const avatarDataUrl = await F.readDataUrl(getPhoto());
        const payload = {
          accountType: role === 'owner' ? 'company' : 'employee',
          email: form.email.value.trim(),
          password: form.password.value,
          fullName: form.fullName.value.trim(),
          consent: true,
          avatarDataUrl: avatarDataUrl,
        };
        if (role === 'owner') {
          payload.companyName = form.companyName.value.trim();
          if (form.website.value.trim()) payload.website = form.website.value.trim();
          if (form.industry.value) payload.industry = form.industry.value;
          if (form.companySize.value) payload.companySize = form.companySize.value;
        } else {
          payload.inviteCode = form.inviteCode.value.trim().toUpperCase();
        }
        setProgress(15, 'Uploading');
        const result = await E2M.auth.signUp(payload, {
          onProgress: function (p) { setProgress(15 + p * 0.8, 'Uploading ' + p + '%'); },
        });
        if (result.signedIn) {
          setProgress(100, 'Done. Opening your workspace');
          window.location.replace(result.redirect || '/dashboard.html');
          return;
        }
        F.showState(document, 'confirm');
        document.getElementById('confirm-email').textContent = result.email || payload.email;
      } catch (err) {
        E2M.ui.setAlert(alertEl, F.friendlyError(err, 'We could not create your account. Try again.'), 'error');
        progressWrap.hidden = true;
        F.busy(submit, false);
      }
    });
  });
})();
