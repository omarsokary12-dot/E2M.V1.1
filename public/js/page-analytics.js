const charts = {};
function draw(id, config) {
  if (charts[id]) charts[id].destroy();
  const ctx = document.getElementById(id);
  charts[id] = new Chart(ctx, config);
}
window.E2MPages = window.E2MPages || {};
window.E2MPages['analytics'] = async function () {
  const s = await E2M.shell('analytics', { title: 'Analytics' });
  if (!s) return;
  const el = s.page;
  const css = (v) => getComputedStyle(document.documentElement).getPropertyValue(v).trim();
  el.innerHTML = `
    <header class="page-head reveal"><div><h1>Analytics</h1><p id="scope-note">Calculated from the tasks you are allowed to see.</p></div>
      <div class="row"><label class="sr-only" for="range">Date range</label><select id="range" style="width:auto"><option value="7d">Last 7 days</option><option value="30d" selected>Last 30 days</option><option value="90d">Last 90 days</option><option value="all">All time</option></select>
      ${E2M.can('analytics', 'view') ? '<a class="btn btn-ghost" href="/reports.html">Export CSV</a>' : ''}</div></header>
    <section class="grid g-4 reveal" id="kpis">${E2M.skeleton(4, 100)}</section>
    <div class="grid g-2" style="margin-top:1rem">
      <section class="card reveal"><h2 style="margin-bottom:.5rem">Status distribution</h2><div style="position:relative;height:280px"><canvas id="c-status" role="img" aria-label="Task status distribution"></canvas></div></section>
      <section class="card reveal"><h2 style="margin-bottom:.5rem">Completions per day</h2><div style="position:relative;height:280px"><canvas id="c-trend" role="img" aria-label="Completions over time"></canvas></div></section>
      <section class="card reveal"><h2 style="margin-bottom:.5rem">Priority mix</h2><div style="position:relative;height:260px"><canvas id="c-prio" role="img" aria-label="Tasks by priority"></canvas></div></section>
      <section class="card reveal"><h2 style="margin-bottom:.5rem">Workload by person</h2><div id="workload-empty" class="muted small" hidden>No active assignments in this range.</div><div style="position:relative;height:260px"><canvas id="c-load" role="img" aria-label="Active assignments per person"></canvas></div></section>
    </div>
    <p class="hint" style="margin-top:1rem">Charts animate only after your data loads. Tooltips show exact values.</p>`;
  E2M.reveal(el);
  const filters = { department: '', priority: '' };
  el.querySelector('#range').insertAdjacentHTML('afterend', `<label class="sr-only" for="fdept">Department</label><select id="fdept" style="width:auto"><option value="">All departments</option></select><label class="sr-only" for="fprio">Priority</label><select id="fprio" style="width:auto"><option value="">All priorities</option><option value="low">Low</option><option value="normal">Normal</option><option value="high">High</option><option value="urgent">Urgent</option></select>`);
  el.querySelector('#fdept').addEventListener('change', (e) => { filters.department = e.target.value; load(); });
  el.querySelector('#fprio').addEventListener('change', (e) => { filters.priority = e.target.value; load(); });
  E2M.get('/workspace/departments').then((rows) => {
    el.querySelector('#fdept').insertAdjacentHTML('beforeend', (rows || []).map((r) => `<option value="${E2M.esc(r.id)}">${E2M.esc(r.name)}</option>`).join(''));
  }).catch(() => {});

  async function load() {
    const range = el.querySelector('#range').value;
    el.querySelector('#kpis').innerHTML = E2M.skeleton(4, 100);
    let d;
    try { const q = new URLSearchParams({ range }); if (filters.department) q.set('department', filters.department); if (filters.priority) q.set('priority', filters.priority); d = await E2M.get('/analytics?' + q.toString()); }
    catch (err) { E2M.showError(el.querySelector('#kpis'), err.message); return; }
    el.querySelector('#scope-note').textContent = d.scope === 'workspace' ? 'Company-wide, from every task you are allowed to see.' : 'Only the tasks assigned to you or created by you.';
    const kpi = (c, l, v, i) => `<div class="card stat accent-${c}"><div class="stat-value" id="${i}">0</div><div class="stat-label">${l}</div></div>`;
    el.querySelector('#kpis').innerHTML = kpi('teal', 'Tasks in range', d.total, 'kv1') + kpi('navy', 'Completion rate', d.completionRate + '%', 'kv2') + kpi('coral', 'Overdue', d.overdue, 'kv3') + kpi('yellow', 'Awaiting review', d.reviewQueue, 'kv4');
    if (d.total) { E2M.countUp(el.querySelector('#kv1'), d.total); E2M.countUp(el.querySelector('#kv3'), d.overdue); E2M.countUp(el.querySelector('#kv4'), d.reviewQueue); el.querySelector('#kv2').textContent = d.completionRate + '%'; }
    else { el.querySelectorAll('#kv1,#kv3,#kv4').forEach((x) => (x.textContent = '0')); el.querySelector('#kv2').textContent = '—'; }

    const palette = [css('--navy'), css('--yellow'), css('--coral'), css('--orange'), css('--teal'), '#9AA0CF', '#2B9B6F'];
    const statusKeys = Object.keys(d.statusCounts);
    draw('c-status', { type: 'doughnut', data: { labels: statusKeys.map((k) => E2M.label(k)), datasets: [{ data: statusKeys.map((k) => d.statusCounts[k]), backgroundColor: palette, borderWidth: 0 }] }, options: { maintainAspectRatio: false, animation: { duration: 700 }, plugins: { legend: { position: 'bottom' } } } });
    draw('c-trend', { type: 'line', data: { labels: d.trend.map((t) => t.day.slice(5)), datasets: [{ label: 'Completed', data: d.trend.map((t) => t.completed), borderColor: css('--teal'), backgroundColor: 'rgba(32,178,167,.18)', fill: true, tension: .35, pointRadius: 2 }] }, options: { maintainAspectRatio: false, animation: { duration: 800 }, scales: { y: { beginAtZero: true, ticks: { precision: 0 } } }, plugins: { legend: { display: false } } } });
    const pk = Object.keys(d.priorityCounts);
    draw('c-prio', { type: 'bar', data: { labels: pk.map((k) => E2M.label(k)), datasets: [{ label: 'Tasks', data: pk.map((k) => d.priorityCounts[k]), backgroundColor: [css('--navy-2'), css('--teal'), css('--yellow'), css('--coral')], borderRadius: 8 }] }, options: { maintainAspectRatio: false, animation: { duration: 700 }, scales: { y: { beginAtZero: true, ticks: { precision: 0 } } }, plugins: { legend: { display: false } } } });
    const hasLoad = d.workload.length > 0;
    el.querySelector('#workload-empty').hidden = hasLoad;
    el.querySelector('#c-load').closest('div').style.display = hasLoad ? '' : 'none';
    if (hasLoad) draw('c-load', { type: 'bar', data: { labels: d.workload.map((w) => w.name), datasets: [{ label: 'Active', data: d.workload.map((w) => w.active), backgroundColor: css('--orange'), borderRadius: 8 }] }, options: { indexAxis: 'y', maintainAspectRatio: false, animation: { duration: 700 }, scales: { x: { beginAtZero: true, ticks: { precision: 0 } } }, plugins: { legend: { display: false } } } });
  }
  el.querySelector('#range').addEventListener('change', load);
  await load();
};
