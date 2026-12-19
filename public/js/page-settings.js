window.E2MPages = window.E2MPages || {};
window.E2MPages['settings'] = async function () {
  const s = await E2M.shell('settings', { title: 'Settings' });
  if (!s) return;
  const el = s.page;
  const canRule = E2M.me.role === 'owner' || E2M.lvl(E2M.perms, 'settings') >= 3;
  const legal = ['terms', 'privacy', 'cookies', 'security', 'acceptable-use', 'dpa', 'ip', 'refunds', 'termination', 'contact'];
  el.innerHTML = `
    <header class="page-head reveal"><div><h1>Settings</h1><p>Appearance, security and legal documents.</p></div></header>
    <div class="grid grid-2">
      <section class="card reveal"><h2>Appearance</h2><p class="muted small">Stored on this device only.</p>
        <label for="theme">Theme</label><select id="theme" style="max-width:260px"><option value="light">Light</option><option value="dark">Dark</option></select></section>
      <section class="card reveal"><h2>Change password</h2>
        <form id="pw" novalidate><div class="alert" id="pwerr" role="alert"></div><div class="alert alert-ok" id="pwok" role="status"></div>
          <div class="field"><label for="p1">New password</label><input id="p1" type="password" autocomplete="new-password" minlength="10" maxlength="72" required /><span class="hint">10+ characters, with a letter and a number.</span></div>
          <div class="field"><label for="p2">Confirm new password</label><input id="p2" type="password" autocomplete="new-password" minlength="10" maxlength="72" required /></div>
          <button class="btn" type="submit">Update password</button></form></section>
      <section class="card reveal" id="ws-rule">${E2M.skeleton(2, 40)}</section>
      <section class="card reveal"><h2>Session</h2><p class="muted small">Your session is kept in a secure cookie and expires automatically.</p><button class="btn btn-danger" id="so" type="button">Sign out of E2M</button></section>
      <section class="card reveal"><h2>Legal</h2><ul class="list">${legal.map((d) => `<li><a href="/legal.html?doc=${d}">${E2M.esc(d.replace(/-/g, ' '))}</a><span class="small muted">v2026-12</span></li>`).join('')}</ul></section>
    </div>`;
  E2M.reveal(el);
  el.querySelector('#theme').value = E2M.theme.get();
  el.querySelector('#theme').addEventListener('change', (e) => E2M.theme.set(e.target.value));
  el.querySelector('#pw').addEventListener('submit', async (e) => {
    e.preventDefault();
    E2M.hideAlert(el.querySelector('#pwerr')); E2M.hideAlert(el.querySelector('#pwok'));
    const a = el.querySelector('#p1').value; const b = el.querySelector('#p2').value;
    if (a !== b) return E2M.showError(el.querySelector('#pwerr'), 'The two passwords do not match.');
    try { await E2M.put('/auth/password/update', { password: a }); e.target.reset(); E2M.showOk(el.querySelector('#pwok'), 'Password updated.'); }
    catch (err) { E2M.showError(el.querySelector('#pwerr'), err.message); }
  });
  el.querySelector('#so').addEventListener('click', E2M.signOut);
  const wsCard = el.querySelector('#ws-rule');
  const ruleText = { all_assignees: 'Complete when every assignee has finished', any_assignee: 'Complete when any assignee has finished' };
  const drawRule = (rule) => {
    wsCard.innerHTML = `<h2>Workspace</h2><p class="muted small">How shared tasks are marked complete.</p>` + (canRule
      ? `<label for="rule">Completion rule</label><select id="rule" style="width:100%;max-width:100%">${Object.entries(ruleText).map(([k, v]) => `<option value="${k}"${k === rule ? ' selected' : ''}>${v}</option>`).join('')}</select>
         <div style="margin-top:.6rem"><button class="btn btn-soft" id="rule-save" type="button">Save workspace rule</button></div><div class="alert" id="ruleerr" role="alert"></div><div class="alert alert-ok" id="ruleok" role="status"></div>`
      : `<p class="strong">${E2M.esc(ruleText[rule] || 'Not set')}</p><p class="hint">Owners and people with settings access can change this.</p>`);
    if (canRule) wsCard.querySelector('#rule-save').addEventListener('click', async () => {
      E2M.hideAlert(wsCard.querySelector('#ruleerr')); E2M.hideAlert(wsCard.querySelector('#ruleok'));
      try { const r = await E2M.patch('/workspace/settings', { completionRule: wsCard.querySelector('#rule').value }); drawRule(r.completion_rule); E2M.showOk(wsCard.querySelector('#ruleok'), 'Workspace rule saved.'); }
      catch (err) { E2M.showError(wsCard.querySelector('#ruleerr'), err.message); }
    });
  };
  try { const ws = await E2M.get('/workspace/settings'); drawRule(ws ? ws.completion_rule : null); }
  catch (err) { wsCard.innerHTML = `<h2>Workspace</h2><div class="alert" role="alert">${E2M.esc(err.message)}</div>`; }
};
