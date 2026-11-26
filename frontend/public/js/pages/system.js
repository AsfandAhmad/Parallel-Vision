import { animateIn, api, esc, icon } from '../core.js';
import { kpi } from '../components.js';

export async function render(view) {
  view.innerHTML = `<div class="page-head"><div><h1>System</h1><p>Hardware and engine status</p></div></div><div data-b><div class="skel" style="height:200px"></div></div>`;
  const [s, h] = await Promise.all([api.get('/api/system'), api.get('/api/health')]);
  const cores = s.physical_cores, lc = s.logical_cpus;
  const p = Math.max(0, lc - cores), e = cores - p;     // hybrid: HT cores = logical − physical
  view.querySelector('[data-b]').innerHTML = `
    <div class="grid g4 enter">
      ${kpi('Hardware threads', `<span data-count="${lc}" data-dec="0">0</span>`, `${cores} physical cores`, 'cpu', true)}
      ${kpi('Memory', s.memory_gb ? `<span data-count="${s.memory_gb}" data-dec="0">0</span> GB` : '–', 'a 20k² run needs ~2.4 GB', 'memory')}
      ${kpi('L3 cache', esc((s.l3_cache || '–').replace(/ \(.*\)/, '')), `L2 ${esc((s.l2_cache || '–').replace(/ \(.*\)/, ''))}`, 'layers')}
      ${kpi('Engine', h.engine_built ? 'Online' : 'Not built', h.queue.running ? `running ${h.queue.running}` : `idle · ${h.queue.queued} queued`, 'zap')}
    </div>
    <div class="grid g2 mt">
      <div class="card"><div class="card-head"><div><h2>Processor</h2><div class="sub">${esc(s.cpu_model)}</div></div></div>
        <div class="card-body">
          <div class="sub" style="margin-bottom:10px">Core layout (${p} performance cores with 2 threads, ${e} efficiency cores)</div>
          <div class="row wrap" style="gap:8px">
            ${Array.from({ length: p }, (_, i) => `<div class="core p"><b>P${i}</b><div class="sub">2 threads</div></div>`).join('')}
            ${Array.from({ length: e }, (_, i) => `<div class="core"><b>E${i}</b><div class="sub">1 thread</div></div>`).join('')}
          </div>
          <div class="sub mt">Max ${esc(s.max_mhz ? Math.round(s.max_mhz) + ' MHz' : '–')} · ${esc(s.os)}</div>
        </div></div>
      <div class="card"><div class="card-head"><h2>Engine</h2><span class="badge ${h.engine_built ? 'ok' : 'bad'}">${h.engine_built ? 'ready' : 'missing'}</span></div>
        <div class="kv" style="margin:20px">
          <div><small>Compiler flags</small><b>-O3 -fopenmp</b></div><div><small>Default schedule</small><b>dynamic,16</b></div>
          <div><small>Max threads</small><b>${s.max_threads_allowed}</b></div><div><small>Job policy</small><b>one at a time</b></div>
          <div><small>Timing</small><b>omp_get_wtime()</b></div><div><small>Verification</small><b>checksum</b></div>
        </div></div>
    </div>
    <div class="card mt"><div class="card-head"><div><h2>Image credits</h2><div class="sub">Photos used in this app</div></div></div>
      <div class="card-body credits" data-credits>Loading…</div></div>`;
  fetch('/img/photos/credits.json').then(r => r.json()).then(c => {
    view.querySelector('[data-credits]').innerHTML = c.images.map(i =>
      `${esc(i.title)}, ${esc(i.mission)} · NASA <a href="${i.source}" target="_blank" rel="noopener">${esc(i.nasa_id)}</a>`).join('<br>') +
      `<p style="margin:12px 0 0">${esc(c.license)}</p>`;
  }).catch(() => {});
  animateIn(view);
}
