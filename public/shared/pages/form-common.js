/* Shared form behaviour for auth and onboarding pages: password visibility and strength,
   photo preview with type and size checks (read as a data URL for the server), role switching,
   state panels, and a safe redirect target. The server validates every field again. */
(function () {
  'use strict';
  const E2M = window.E2M;
  const $ = E2M.utils.qsa;
  const MAX_PHOTO_BYTES = 3 * 1024 * 1024;
  const PHOTO_TYPES = ['image/jpeg', 'image/png', 'image/webp'];

  const forms = (E2M.forms = {});

  forms.validEmail = function (v) { return /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(String(v || '').trim()); };

  /* Matches the server rule: 10 to 72 characters, at least one letter and one number. */
  forms.validPassword = function (pw) {
    return typeof pw === 'string' && pw.length >= 10 && pw.length <= 72 && /[A-Za-z]/.test(pw) && /\d/.test(pw);
  };
  forms.PASSWORD_HINT = 'Use 10 to 72 characters with at least one letter and one number.';

  /* Invitation codes: E2M-XXXX-XXXX-XXXX, letters A–Z (no I or O) and digits 2–9. */
  forms.validInvite = function (v) { return /^E2M-[A-Z2-9]{4}-[A-Z2-9]{4}-[A-Z2-9]{4}$/.test(String(v || '').trim().toUpperCase()); };

  /** Same-origin path from ?next=, or the fallback. Blocks external and protocol-relative targets. */
  forms.nextTarget = function (fallback) {
    const raw = new URLSearchParams(window.location.search).get('next') || '';
    if (/^\/(?!\/)[^\\]*$/.test(raw) && raw.indexOf('/login') !== 0) return raw;
    return fallback || '/dashboard.html';
  };

  forms.bindPasswordToggles = function (root) {
    $('[data-toggle-password]', root || document).forEach(function (btn) {
      const input = document.getElementById(btn.getAttribute('aria-controls'));
      if (!input) return;
      btn.addEventListener('click', function () {
        const show = input.type === 'password';
        input.type = show ? 'text' : 'password';
        btn.setAttribute('aria-pressed', String(show));
        btn.setAttribute('aria-label', show ? 'Hide password' : 'Show password');
      });
    });
  };

  forms.passwordLevel = function (pw) {
    let s = 0;
    if (pw.length >= 10) s++;
    if (pw.length >= 14) s++;
    if (/[a-z]/.test(pw) && /[A-Z]/.test(pw)) s++;
    if (/\d/.test(pw) && /[^A-Za-z0-9]/.test(pw)) s++;
    return pw ? Math.max(1, Math.min(4, s)) : 0;
  };
  forms.bindStrength = function (input, meter, label) {
    if (!input || !meter) return;
    input.addEventListener('input', function () {
      const level = forms.passwordLevel(input.value);
      meter.setAttribute('data-level', String(level));
      const words = ['', 'Weak', 'Fair', 'Good', 'Strong'];
      if (label) label.textContent = level ? 'Password strength: ' + words[level] : forms.PASSWORD_HINT;
    });
  };

  /** Validates the chosen photo and shows a preview. Returns a getter for the File, or null. */
  forms.bindPhoto = function (input, preview, errorEl) {
    let chosen = null;
    const fail = function (msg) {
      chosen = null;
      input.value = '';
      if (errorEl) errorEl.textContent = msg;
      input.setAttribute('aria-invalid', 'true');
      preview.replaceChildren();
    };
    input.addEventListener('change', function () {
      const file = input.files && input.files[0];
      if (errorEl) errorEl.textContent = '';
      input.removeAttribute('aria-invalid');
      if (!file) { chosen = null; preview.replaceChildren(); return; }
      if (PHOTO_TYPES.indexOf(file.type) === -1) return fail('Use a JPEG, PNG or WebP photo.');
      if (file.size > MAX_PHOTO_BYTES) return fail('The photo must be 3 MB or smaller.');
      chosen = file;
      const url = URL.createObjectURL(file);
      const img = document.createElement('img');
      img.src = url; img.alt = 'Preview of your profile photo';
      img.width = 72; img.height = 72;
      img.onload = function () { URL.revokeObjectURL(url); };
      preview.replaceChildren(img);
    });
    return function () { return chosen; };
  };

  /** Reads a File as a data URL (the server accepts avatarDataUrl in JSON). */
  forms.readDataUrl = function (file) {
    return new Promise(function (resolve, reject) {
      const r = new FileReader();
      r.onload = function () { resolve(String(r.result)); };
      r.onerror = function () { reject(new Error('The photo could not be read. Choose it again.')); };
      r.readAsDataURL(file);
    });
  };

  forms.bindRoleSwitch = function (root, onChange) {
    const radios = $('input[name="role"]', root);
    const apply = function () {
      const val = (radios.filter(function (r) { return r.checked; })[0] || {}).value;
      $('[data-role-section]', root).forEach(function (sec) {
        const on = sec.getAttribute('data-role-section') === val;
        sec.hidden = !on;
        $('input, select, textarea', sec).forEach(function (f) { f.disabled = !on; });
      });
      if (onChange) onChange(val);
    };
    radios.forEach(function (r) { r.addEventListener('change', apply); });
    apply();
    return apply;
  };

  forms.showState = function (root, name) {
    $('[data-state]', root).forEach(function (s) { s.hidden = s.getAttribute('data-state') !== name; });
    const target = root.querySelector('[data-state="' + name + '"]');
    if (target) { target.setAttribute('tabindex', '-1'); target.focus({ preventScroll: true }); }
  };

  /** Message for the user. Server messages are already written for people; codes cover the rest. */
  forms.friendlyError = function (err, fallback) {
    const code = err && err.code;
    if (code === 'network_error' || code === 'timeout') return err.message;
    if (code === 'payload_too_large') return 'That photo is too large. Use a photo of 3 MB or less.';
    if (code === 'rate_limited') return 'Too many attempts. Wait a few minutes and try again.';
    if (code === 'request_blocked') return err.message;
    if (err && err.message) return err.message;
    return fallback || 'Something went wrong. Please try again.';
  };

  forms.busy = function (btn, on) { E2M.ui.setLoading(btn, on); };
})();
