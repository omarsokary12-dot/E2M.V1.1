/* Workspace setup for a signed-in user who has no membership yet. Uses POST /api/v1/onboarding/owner
   or /api/v1/onboarding/join with the same photo data-URL contract as sign-up. */
(function () {
  'use strict';
  const E2M = window.E2M;
  const F = E2M.forms;
  document.addEventListener('DOMContentLoaded', async function () {
    const form = document.getElementById('onboard-form');
    const alertEl = document.getElementById('onboard-alert');
    const submit = document.getElementById('onboard-submit');
    const progressWrap = document.getElementById('onboard-progress');
    const progressBar = document.getElementById('onboard-progress-bar');
    const getPhoto = F.bindPhoto(form.photo, document.getElementById('photo-preview'), document.getElementById('photo-error'));
    F.bindRoleSwitch(form);
    let me;
    try {
      me = await E2M.auth.requireSession();
      if (me.membership) { window.location.replace('/dashboard.html'); return; }
      F.showState(document, 'form');
    } catch (err) {
      E2M.ui.setAlert(alertEl, F.friendlyError(err, 'We could not load your setup. Try again.'), 'error');
      F.showState(document, 'error');
      return;
    }
    form.addEventListener('submit', async function (e) {
      e.preventDefault();
      E2M.ui.setAlert(alertEl, '', 'error');
      const role = (form.querySelector('input[name="role"]:checked') || {}).value;
      const photo = getPhoto();
      if (!photo) { E2M.ui.setFieldError(form.photo, 'Add a profile photo to continue.'); form.photo.focus(); return; }
      if (!form.legal.checked) { E2M.ui.setAlert(alertEl, 'Accept the Terms and Privacy Policy to continue.', 'error'); form.legal.focus(); return; }
      if (role === 'owner' && form.companyName.value.trim().length < 2) { E2M.ui.setFieldError(form.companyName, 'Enter your company name.'); form.companyName.focus(); return; }
      if (role === 'employee' && !F.validInvite(form.inviteCode.value)) { E2M.ui.setFieldError(form.inviteCode, 'Enter the code exactly as your administrator sent it: E2M-XXXX-XXXX-XXXX.'); form.inviteCode.focus(); return; }
      F.busy(submit, true);
      progressWrap.hidden = false;
      progressBar.classList.add('is-measured');
      try {
        const payload = { consent: true, avatarDataUrl: await F.readDataUrl(photo) };
        if (role === 'owner') {
          payload.companyName = form.companyName.value.trim();
          if (form.website.value.trim()) payload.website = form.website.value.trim();
          if (form.industry.value) payload.industry = form.industry.value;
          if (form.companySize.value) payload.companySize = form.companySize.value;
        } else {
          payload.inviteCode = form.inviteCode.value.trim().toUpperCase();
        }
        await E2M.api.upload(role === 'owner' ? '/onboarding/owner' : '/onboarding/join', payload, {
          onProgress: function (p) { progressBar.style.setProperty('--p', String(p / 100)); },
        });
        window.location.replace('/dashboard.html');
      } catch (err) {
        E2M.ui.setAlert(alertEl, F.friendlyError(err, 'Setup could not be completed. Try again.'), 'error');
        progressWrap.hidden = true;
        F.busy(submit, false);
      }
    });
  });
})();
