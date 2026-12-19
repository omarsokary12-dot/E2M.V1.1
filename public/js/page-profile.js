window.E2MPages = window.E2MPages || {};
window.E2MPages['profile'] = async function () {
  const s = await E2M.shell('profile', { title: 'Profile' });
  if (!s) return;
  const el = s.page;
  let p = await E2M.get('/profile');
  const mine = E2M.me;
  const render = () => {
    el.innerHTML = `
      <header class="page-head reveal"><div><h1>Your profile</h1><p>How teammates see you in E2M.</p></div></header>
      <div class="grid g-main">
        <section class="card reveal">
          <form id="pf" novalidate>
            <div class="alert" id="perr" role="alert"></div><div class="alert alert-ok" id="pok" role="status"></div>
            <div class="field"><label for="pname">Full name</label><input id="pname" maxlength="120" value="${E2M.esc(p.full_name)}" required /></div>
            <div class="field"><span class="label">Email</span><input value="${E2M.esc(p.email)}" disabled aria-describedby="email-h" /><span class="hint" id="email-h">Contact your owner to change your company email.</span></div>
            <button class="btn" type="submit">Save changes</button>
          </form>
        </section>
        <aside class="stack">
          <section class="card reveal" style="text-align:center">
            <span class="avatar avatar-lg av-${E2M.hueOf(p.id)}" id="big-avatar">${E2M.esc(E2M.initials(p.full_name, p.email))}</span>
            <h2 style="margin-top:.75rem">${E2M.esc(p.full_name)}</h2>
            <p class="muted small">${E2M.esc(mine.jobTitle || 'No job title yet')}${mine.department ? ' · ' + E2M.esc(mine.department) : ''}</p>
            <div style="margin-top:.5rem">${E2M.badge(mine.role)}</div>
            <form id="af" style="margin-top:1rem;text-align:start" novalidate>
              <label for="afile" class="label">Change photo</label>
              <input id="afile" type="file" accept="image/jpeg,image/png,image/webp" />
              <div class="alert" id="aerr" role="alert"></div>
              <button class="btn btn-soft btn-block" type="submit" style="margin-top:.5rem">Upload photo</button>
            </form>
          </section>
        </aside>
      </div>`;
    E2M.reveal(el);
    E2M.hydrateAvatars(el);
    el.querySelector('#pf').addEventListener('submit', async (e) => {
      e.preventDefault();
      E2M.hideAlert(el.querySelector('#perr')); E2M.hideAlert(el.querySelector('#pok'));
      try {
        p = await E2M.patch('/profile', { fullName: el.querySelector('#pname').value.trim() });
        E2M.showOk(el.querySelector('#pok'), 'Profile saved.');
        document.querySelector('#me-name') && (document.querySelector('#me-name').textContent = p.email);
      } catch (err) { E2M.showError(el.querySelector('#perr'), err.message); }
    });
    el.querySelector('#af').addEventListener('submit', async (e) => {
      e.preventDefault();
      const f = el.querySelector('#afile').files[0];
      if (!f) return E2M.showError(el.querySelector('#aerr'), 'Choose an image first.');
      if (!['image/jpeg', 'image/png', 'image/webp'].includes(f.type)) return E2M.showError(el.querySelector('#aerr'), 'Use a JPG, PNG or WebP image.');
      if (f.size > 2 * 1024 * 1024) return E2M.showError(el.querySelector('#aerr'), 'The photo must be 2 MB or smaller.');
      const dataUrl = await new Promise((res) => { const r = new FileReader(); r.onload = () => res(r.result); r.readAsDataURL(f); });
      const btn = e.submitter; E2M.busy(btn, true);
      try { await E2M.post('/profile/avatar', { dataUrl }); E2M.toast('Photo updated.'); p = await E2M.get('/profile'); render(); }
      catch (err) { E2M.showError(el.querySelector('#aerr'), err.message); E2M.busy(btn, false); }
    });
  };
  render();
};
