// Shared UI pieces: live run panel, result views, tables, before/after compare.
import { animateIn, api, esc, fmtPct, fmtTime, fmtX, FILTER, icon, KIND, progressOf, ring, sizeLabel, tracker, workloadLabel } from './core.js';
import { hbars, lineChart } from './charts.js';

// ------------------------------------------------------------------ live run panel
function steps(j) {
  const total = j.progress.total, done = j.progress.done, par = total - 1;
  const mid = j.kind === 'compare' ? 'Parallel' : j.kind === 'sweep' ? `Threads ${Math.max(0, Math.min(par, done - 1))}/${par}` : `Schedules ${Math.max(0, Math.min(par, done - 1))}/${par}`;
  const labels = ['Queued', 'Baseline', mid, 'Verify'];
  let active;
  if (j.status === 'queued') active = 0;
  else if (j.status === 'running') active = done === 0 ? 1 : 2;
  else active = 4;
  return labels.map((l, i) => `<div class="step ${i < active ? 'done' : i === active ? 'active' : ''}">
    <div class="dot">${i < active ? icon('check', 'i') : i + 1}</div><span>${esc(l)}</span></div>`).join('');
}

/** Starts a job and renders live progress into host; resolves with the finished job. */
export async function runLive(host, endpoint, body) {
  host.innerHTML = `<div class="card live-card fade-in"><div class="live-top"><div class="row"><span class="btn btn-ghost" style="pointer-events:none;padding:0"><span class="spin"></span></span>
      <h3>Submitting…</h3></div></div><div class="progress live"><div class="bar" style="width:3%"></div></div></div>`;
  let job;
  try { job = await api.post(endpoint, body); }
  catch (e) { host.innerHTML = errorCard(e.message); throw e; }
  return new Promise(resolve => {
    const t0 = performance.now();
    host.innerHTML = `<div class="card live-card fade-in" aria-live="polite">
      <div class="live-top"><div><h3>${esc(KIND[job.kind])} <span class="badge plain mono" style="margin-left:6px">${job.id}</span></h3>
        <div class="sub" data-sub>Queued</div></div><div class="timer" data-timer>0.0 s</div></div>
      <div class="stepper" data-steps>${steps(job)}</div>
      <div class="progress live"><div class="bar" data-bar style="width:2%"></div></div>
      <div class="live-meta"><span data-cur>queued</span><span class="mono" data-pct>0%</span></div></div>`;
    const $ = s => host.querySelector(s);
    let last = job, info = null;
    const tick = setInterval(() => {
      if (!host.isConnected) return clearInterval(tick);
      const el = last.status === 'running' ? (last.elapsed_s || 0) + 0 : (performance.now() - t0) / 1000;
      $('[data-timer]').textContent = `${el.toFixed(1)} s`;
      const p = progressOf(last, info) * 100;
      $('[data-bar]').style.width = `${p.toFixed(1)}%`; $('[data-pct]').textContent = `${Math.floor(p)}%`;
    }, 120);
    tracker.start(job, (j, t) => {
      last = j; info = t;
      if (!host.isConnected) return;
      $('[data-steps]').innerHTML = steps(j);
      $('[data-cur]').textContent = j.status === 'queued' ? `queue position ${j.queue_position || 1}` : (j.progress.current || j.status);
      $('[data-sub]').textContent = j.status === 'queued' ? 'Waiting for another run to finish. Runs go one at a time so timings stay fair.'
        : j.status === 'running' ? `Step ${Math.min(j.progress.done + 1, j.progress.total)} of ${j.progress.total}` : '';
      if (['done', 'error', 'cancelled'].includes(j.status)) {
        clearInterval(tick);
        $('[data-bar]').style.width = '100%'; $('[data-pct]').textContent = '100%';
        host.querySelector('.progress').classList.remove('live');
        $('[data-timer]').textContent = fmtTime(j.elapsed_s);
        setTimeout(() => resolve(j), 350);
      }
    });
  });
}
export const errorCard = msg => `<div class="card card-pad fade-in" style="border-color:color-mix(in srgb,var(--danger) 45%,transparent)"><div class="row">
  <span class="kpi-icon" style="color:var(--danger);background:color-mix(in srgb,var(--danger) 12%,transparent)">${icon('x')}</span><div><b>Run failed</b><div class="sub">${esc(msg)}</div></div></div></div>`;

// ------------------------------------------------------------------ result: single compare
export function compareResult(host, j) {
  const r = j.result, p = j.params, seq = r.rows[0], par = r.rows[1];
  const file = p.workload === 'file' && r.output_preview_url;
  host.innerHTML = `<div class="grid fade-in">
    <div class="card">
      <div class="card-head"><div><h2>Result</h2><div class="sub">${esc(FILTER[p.filter])} · ${esc(sizeLabel(p))} · ${par.threads} threads · ${esc(p.schedule)}</div></div>
        <span class="badge ${r.verified ? 'ok' : 'bad'}">${r.verified ? 'Output verified' : 'Mismatch'}</span></div>
      <div class="card-body">
        <div class="row between" style="gap:18px">
          <div><div class="sub">Speedup</div><div class="big-speed"><span data-count="${par.speedup}" data-dec="2">0.00</span><small>×</small></div>
            <div class="sub" style="margin-top:6px">${fmtTime(seq.time_s - par.time_s)} faster than sequential</div></div>
          ${ring(par.efficiency, 'efficiency')}
        </div>
        <div class="cmp mt-lg">
          <div class="cmp-row"><span class="sub">Sequential</span><div class="track"><div class="fill" data-w="100%"></div></div><span class="t">${fmtTime(seq.time_s)}</span></div>
          <div class="cmp-row"><span class="sub">${par.threads} thread${par.threads > 1 ? 's' : ''}</span><div class="track"><div class="fill par" data-w="${(par.time_s / seq.time_s * 100).toFixed(1)}%"></div></div><span class="t" style="color:var(--accent)">${fmtTime(par.time_s)}</span></div>
        </div>
      </div>
      <div class="stats">
        <div><small>Throughput</small><b>${par.mpix_per_s.toFixed(0)} MP/s</b></div>
        <div><small>Baseline</small><b>${seq.mpix_per_s.toFixed(0)} MP/s</b></div>
        <div><small>Threads</small><b>${par.threads} · ${esc(p.schedule)}</b></div>
        <div><small>Serial fraction</small><b>${par.karp_flatt != null ? par.karp_flatt.toFixed(3) : '–'}</b></div>
      </div>
    </div>
    ${file ? `<div class="card"><div class="card-head"><h2>Before / after</h2>
        <a class="btn" href="${r.output_url}" download="${p.filter}_${j.id}.png">${icon('download')} Full resolution</a></div>
      <div class="card-body">${compareSlider(p.input_preview_url, r.output_preview_url, FILTER[p.filter], p.width && p.height ? `${p.width} / ${p.height}` : null)}</div></div>` : ''}
  </div>`;
  animateIn(host); bindCompare(host);
}

export function compareSlider(before, after, label, ratio) {
  return `<div class="compare" style="--x:50%${ratio ? `;aspect-ratio:${ratio}` : ''}"><img src="${before}" alt="Original image"/><img class="after" src="${after}" alt="${esc(label)} result"/>
    <div class="handle" role="slider" tabindex="0" aria-label="Drag to compare" aria-valuemin="0" aria-valuemax="100" aria-valuenow="50"></div>
    <span class="tag l">Original</span><span class="tag r">${esc(label)}</span></div>`;
}
export function bindCompare(root) {
  root.querySelectorAll('.compare').forEach(c => {
    const h = c.querySelector('.handle');
    const set = pct => { pct = Math.max(0, Math.min(100, pct)); c.style.setProperty('--x', `${pct}%`); h.setAttribute('aria-valuenow', Math.round(pct)); };
    const move = e => { const r = c.getBoundingClientRect(); set(((e.touches ? e.touches[0].clientX : e.clientX) - r.left) / r.width * 100); };
    let drag = false;
    c.addEventListener('pointerdown', e => { drag = true; move(e); c.setPointerCapture(e.pointerId); });
    c.addEventListener('pointermove', e => drag && move(e));
    c.addEventListener('pointerup', () => drag = false);
    h.addEventListener('keydown', e => { const v = +h.getAttribute('aria-valuenow'); if (e.key === 'ArrowLeft') set(v - 5); if (e.key === 'ArrowRight') set(v + 5); });
  });
}

// ------------------------------------------------------------------ result: sweeps & schedules
export function rowsTable(rows, { schedule = false } = {}) {
  return `<div class="table-wrap"><table class="t"><thead><tr><th>Configuration</th><th class="num">Time</th><th class="num">Speedup</th>
    <th>Efficiency</th><th class="num">MP/s</th>${rows.some(r => r.images_per_s) ? '<th class="num">Images/s</th>' : ''}<th class="num">Karp–Flatt</th></tr></thead><tbody>
    ${rows.map(r => `<tr><td>${r.threads ? esc(r.label) + (schedule ? '' : r.threads === 1 ? ' thread' : ' threads') : '<span class="muted">Sequential</span>'}</td>
      <td class="num">${fmtTime(r.time_s)}</td><td class="num"${r.threads ? ' style="color:var(--accent)"' : ''}>${fmtX(r.speedup)}</td>
      <td><span class="effbar"><i><b style="width:${Math.min(100, r.efficiency * 100)}%"></b></i><span class="mono sub">${fmtPct(r.efficiency)}</span></span></td>
      <td class="num">${r.mpix_per_s ? r.mpix_per_s.toFixed(0) : '–'}</td>${rows.some(x => x.images_per_s) ? `<td class="num">${r.images_per_s ? r.images_per_s.toFixed(1) : '–'}</td>` : ''}
      <td class="num">${r.karp_flatt != null ? r.karp_flatt.toFixed(3) : '–'}</td></tr>`).join('')}
  </tbody></table></div>`;
}

export function sweepResult(host, j) {
  const r = j.result, p = j.params, rows = r.rows, par = rows.slice(1);
  const best = par.reduce((a, b) => b.speedup > a.speedup ? b : a);
  const batch = p.workload === 'batch';
  host.innerHTML = `<div class="grid fade-in">
    <div class="grid g4 enter">
      ${kpi('Best speedup', `<span data-count="${best.speedup}">0</span>×`, `at ${best.threads} threads`, 'zap', true)}
      ${kpi(batch ? 'Peak throughput' : 'Fastest run', batch ? `<span data-count="${best.images_per_s}" data-dec="1">0</span>` : fmtTime(best.time_s), batch ? 'images per second' : `vs ${fmtTime(rows[0].time_s)} sequential`, 'gauge')}
      ${kpi('Efficiency at best', `<span data-count="${best.efficiency * 100}" data-dec="0">0</span>%`, 'speedup ÷ threads', 'layers')}
      ${kpi('Output', r.verified ? 'Verified' : 'Mismatch', `${j.runs.length} runs identical`, 'shield')}
    </div>
    <div class="grid g2">
      <div class="card"><div class="card-head"><div><h2>Speedup</h2><div class="sub">${esc(FILTER[p.filter])} · ${esc(sizeLabel(p))}</div></div></div><div class="card-body" data-c1></div></div>
      <div class="card"><div class="card-head"><div><h2>${batch ? 'Throughput' : 'Efficiency'}</h2><div class="sub">${batch ? 'images per second' : 'speedup ÷ threads'}</div></div></div><div class="card-body" data-c2></div></div>
    </div>
    <div class="card"><div class="card-head"><h2>Measurements</h2><span class="sub">median of ${p.reps} repetition${p.reps > 1 ? 's' : ''}</span></div>${rowsTable(rows)}</div>
  </div>`;
  lineChart(host.querySelector('[data-c1]'), { series: [{ name: 'Measured', points: par.map(x => ({ x: x.threads, y: x.speedup, t: x.time_s })) }],
    ideal: true, yLabel: 'Speedup', xMarker: 12, tip: pt => `${fmtX(pt.y)} · ${fmtTime(pt.t)}`, height: 280 });
  if (batch) lineChart(host.querySelector('[data-c2]'), { series: [{ name: 'Images/s', color: '#22D3EE', shape: 'square', points: par.map(x => ({ x: x.threads, y: x.images_per_s })) }],
    yLabel: 'Images / s', yFmt: v => v.toFixed(0), tip: pt => `${pt.y.toFixed(1)} img/s`, height: 280, xMarker: 12 });
  else lineChart(host.querySelector('[data-c2]'), { series: [{ name: 'Efficiency', color: '#22D3EE', shape: 'square', points: par.map(x => ({ x: x.threads, y: x.efficiency * 100 })) }],
    yLabel: 'Efficiency %', yMax: 120, yFmt: v => `${v.toFixed(0)}%`, refY: 100, refLabel: 'ideal 100%', tip: pt => `${pt.y.toFixed(0)}%`, height: 280, xMarker: 12 });
  animateIn(host);
}

export function scheduleResult(host, j) {
  const r = j.result, p = j.params, par = r.rows.slice(1);
  const best = par.reduce((a, b) => b.time_s < a.time_s ? b : a), worst = par.reduce((a, b) => b.time_s > a.time_s ? b : a);
  host.innerHTML = `<div class="grid fade-in">
    <div class="grid g4 enter">
      ${kpi('Fastest schedule', esc(best.schedule), `${fmtTime(best.time_s)} · ${fmtX(best.speedup)}`, 'zap', true)}
      ${kpi('Slowest schedule', esc(worst.schedule), `${fmtTime(worst.time_s)} · ${fmtX(worst.speedup)}`, 'clock')}
      ${kpi('Difference', `<span data-count="${(worst.time_s / best.time_s - 1) * 100}" data-dec="0">0</span>%`, 'extra time with the worst choice', 'gauge')}
      ${kpi('Output', r.verified ? 'Verified' : 'Mismatch', 'all schedules identical', 'shield')}
    </div>
    <div class="grid">
      <div class="card"><div class="card-head"><div><h2>Time per schedule</h2><div class="sub">${p.threads} threads · ${esc(FILTER[p.filter])} · ${esc(sizeLabel(p))} · lower is better</div></div></div>
        <div class="card-body"><div data-bars></div></div></div>
      <div class="card"><div class="card-head"><h2>Measurements</h2></div>${rowsTable(r.rows, { schedule: true })}</div>
    </div></div>`;
  hbars(host.querySelector('[data-bars]'), par.map(x => ({ label: x.schedule, value: x.time_s, text: fmtTime(x.time_s) })));
  animateIn(host);
}

export function kpi(label, value, foot, ic = 'zap', accent = false) {
  return `<div class="card kpi"><div class="kpi-top"><span>${esc(label)}</span><span class="kpi-icon${accent ? ' green' : ''}">${icon(ic)}</span></div>
    <div class="kpi-value${accent ? ' accent' : ''}">${value}</div><div class="kpi-foot">${foot}</div></div>`;
}

export function statusBadge(s) { return `<span class="badge ${s}">${s}</span>`; }
export function jobRow(j) {
  const r = j.result || {}, best = r.best;
  return `<tr class="click" data-job="${j.id}"><td class="mono">${j.id}</td><td>${esc(KIND[j.kind])}</td>
    <td>${esc(FILTER[j.params.filter])}</td><td><span class="muted">${workloadLabel(j.params.workload)}</span> · ${esc(sizeLabel(j.params))}</td>
    <td class="num"${best ? ' style="color:var(--accent)"' : ''}>${best ? fmtX(best.speedup) : '–'}</td>
    <td>${statusBadge(j.status)}</td><td class="num sub">${j.elapsed_s != null ? fmtTime(j.elapsed_s) : '–'}</td></tr>`;
}
