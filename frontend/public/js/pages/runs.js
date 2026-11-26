import { animateIn, api, ago, esc, fmtTime, FILTER, icon, KIND, openDrawer, ring, sizeLabel, tracker, workloadLabel } from '../core.js';
import { bindCompare, compareSlider, jobRow, rowsTable, statusBadge } from '../components.js';
import { hbars, lineChart } from '../charts.js';

const st = { filter: 'all' };

export async function render(view, id) {
  view.innerHTML = `<div class="page-head"><div><h1>Runs</h1><p>All runs on this machine, newest first.</p></div>
      <a class="btn btn-primary" href="#/new">${icon('play')} New run</a></div>
    <div class="row between mt" style="margin-bottom:14px"><div class="seg" data-f>
      ${['all', 'compare', 'sweep', 'schedules'].map(k => `<button type="button" data-v="${k}" class="${st.filter === k ? 'on' : ''}">${k === 'all' ? 'All' : KIND[k]}</button>`).join('')}</div>
      <span class="sub" data-count></span></div>
    <div class="card" data-list><div class="card-body"><div class="skel" style="height:240px"></div></div></div>`;
  view.querySelectorAll('[data-f] button').forEach(b => b.onclick = () => { st.filter = b.dataset.v; render(view); });
  const jobs = await api.get('/api/jobs?limit=200');
  const list = jobs.filter(j => st.filter === 'all' || j.kind === st.filter);
  view.querySelector('[data-count]').textContent = `${list.length} run${list.length === 1 ? '' : 's'}`;
  const box = view.querySelector('[data-list]');
  box.innerHTML = list.length ? `<div class="table-wrap"><table class="t"><thead><tr><th>Run</th><th>Type</th><th>Filter</th><th>Input</th><th class="num">Best speedup</th><th>Status</th><th class="num">Duration</th></tr></thead>
    <tbody>${list.map(jobRow).join('')}</tbody></table></div>`
    : `<div class="empty"><div class="e-icon">${icon('list')}</div><b>No runs here yet</b></div>`;
  box.querySelectorAll('tr[data-job]').forEach(tr => tr.onclick = () => { location.hash = `#/runs/${tr.dataset.job}`; });
  if (id) detail(id);
}

async function detail(id) {
  let j;
  try { j = await api.get(`/api/jobs/${id}`); } catch { return; }
  const p = j.params, r = j.result;
  const back = () => { if (location.hash.startsWith('#/runs/')) history.replaceState(null, '', '#/runs'); };
  const head = `<div class="drawer-head"><div><h2>${esc(KIND[j.kind])} <span class="badge plain mono">${j.id}</span></h2>
      <div class="sub">${new Date(j.created * 1000).toLocaleString()} · ${ago(j.created)}</div></div>
      <button class="icon-btn" data-close aria-label="Close">${icon('x')}</button></div>`;
  const kv = `<div class="kv">
      <div><small>Filter</small><b>${esc(FILTER[p.filter])}</b></div><div><small>Input</small><b>${workloadLabel(p.workload)} · ${esc(sizeLabel(p))}</b></div>
      <div><small>Threads</small><b>${Array.isArray(p.threads) ? p.threads.join(', ') : p.threads}</b></div>
      <div><small>Schedule</small><b>${esc(p.schedules ? p.schedules.join(', ') : p.schedule || 'dynamic,1')}</b></div>
      <div><small>Status</small><b>${statusBadge(j.status)}</b></div><div><small>Duration</small><b>${fmtTime(j.elapsed_s)}</b></div></div>`;
  let bodyHtml = kv;
  if (r) {
    const best = r.best;
    bodyHtml = `<div class="card card-pad row between" style="gap:16px"><div><div class="sub">Best speedup</div>
        <div class="big-speed" style="font-size:2.8rem"><span data-count="${best.speedup}">0</span><small>×</small></div>
        <div class="sub">${esc(best.label)}${j.kind === 'compare' ? ' threads' : ''} · ${fmtTime(best.time_s)}</div></div>
        ${ring(Math.min(1, (r.rows.find(x => x.label === best.label) || r.rows[1]).efficiency), 'efficiency')}</div>
      <span class="badge ${r.verified ? 'ok' : 'bad'}" style="align-self:flex-start">${r.verified ? 'Output identical to sequential' : 'Output mismatch'}</span>
      ${kv}
      ${r.output_preview_url ? `<div class="card"><div class="card-head"><h3>Before / after</h3><a class="btn" href="${r.output_url}" download>${icon('download')} PNG</a></div>
        <div class="card-body">${compareSlider(p.input_preview_url, r.output_preview_url, FILTER[p.filter], p.width && p.height ? `${p.width} / ${p.height}` : null)}</div></div>` : ''}
      ${j.kind !== 'compare' ? `<div class="card"><div class="card-head"><h3>${j.kind === 'sweep' ? 'Speedup' : 'Time per schedule'}</h3></div><div class="card-body" data-chart></div></div>` : ''}
      <div class="card">${rowsTable(r.rows, { schedule: j.kind === 'schedules' })}</div>`;
  } else if (j.error) bodyHtml += `<div class="card card-pad" style="border-color:color-mix(in srgb,var(--danger) 45%,transparent)"><b>Error</b><div class="sub">${esc(j.error)}</div></div>`;
  else if (tracker.info(id)) bodyHtml += `<div class="card card-pad"><div class="sub">Running – progress is shown in the activity panel.</div></div>`;

  const { el } = openDrawer(head + `<div class="drawer-body">${bodyHtml}</div>`, back);
  const c = el.querySelector('[data-chart]');
  if (c && j.kind === 'sweep') lineChart(c, { series: [{ name: 'Measured', points: r.rows.slice(1).map(x => ({ x: x.threads, y: x.speedup })) }], ideal: true, yLabel: 'Speedup', height: 260 });
  if (c && j.kind === 'schedules') { const h = document.createElement('div'); c.appendChild(h); hbars(h, r.rows.slice(1).map(x => ({ label: x.schedule, value: x.time_s, text: fmtTime(x.time_s) }))); }
  animateIn(el); bindCompare(el);
}
