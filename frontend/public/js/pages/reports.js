import { animateIn, api, esc, fmtTime, FILTER, icon } from '../core.js';
import { lineChart } from '../charts.js';
import { kpi, rowsTable } from '../components.js';

const WL = { big: '20000² image', batch: '500 × 2000² batch' };
const st = { metric: 'speedup', series: 0 };

export async function render(view) {
  view.innerHTML = `<div class="page-head"><div><h1>Reports</h1><p>Official benchmark · 3 filters · sequential + 1–16 threads</p></div>
    <div class="row"><a class="btn" href="/api/results/csv" download>${icon('download')} CSV</a>
      <a class="btn btn-primary" href="/api/report" download="PDC_OpenMP_Report.pdf">${icon('file')} Report PDF</a></div></div>
    <div class="band" style="background-image:url('/img/photos/webb.jpg')" role="img" aria-label="A gold-coated James Webb Space Telescope mirror segment in a clean room">
      <span class="photo-credit">Webb telescope mirror segment, 2017 · NASA Goddard</span></div>
    <div class="grid g4" data-k></div>
    <div class="card mt"><div class="card-head"><div><h2>Scaling</h2><div class="sub">Click a legend item to hide a series</div></div>
      <div class="seg" data-metric>${[['speedup', 'Speedup'], ['efficiency', 'Efficiency'], ['time', 'Time']].map(([k, l]) => `<button type="button" data-v="${k}" class="${st.metric === k ? 'on' : ''}">${l}</button>`).join('')}</div></div>
      <div class="card-body" data-chart><div class="skel" style="height:320px"></div></div></div>
    <div class="card mt"><div class="card-head"><h2>Measurements</h2><div class="seg" data-ser></div></div><div data-table></div></div>
    <div class="card mt"><div class="card-head"><h2>Sample output</h2><span class="sub">800 × 800 crop of the test image</span></div>
      <div class="card-body"><div class="thumbs" data-thumbs></div></div></div>`;
  const { series } = await api.get('/api/results');
  const all = series.flatMap(s => s.rows.slice(1));
  const best = all.reduce((a, b) => b.speedup > a.speedup ? b : a);
  const totalRuns = series.reduce((n, s) => n + s.rows.reduce((m, r) => m + r.runs, 0), 0);
  view.querySelector('[data-k]').classList.add('enter');
  view.querySelector('[data-k]').innerHTML = [
    kpi('Peak speedup', `<span data-count="${best.speedup}">0</span>×`, `${best.threads} threads`, 'zap', true),
    kpi('Configurations', `<span data-count="${series.length * 7}" data-dec="0">0</span>`, '4 workloads × 7 thread counts', 'layers'),
    kpi('Timed runs', `<span data-count="${totalRuns}" data-dec="0">0</span>`, 'median reported', 'clock'),
    kpi('Verification', series.every(s => s.verified) ? 'Passed' : 'Failed', 'all outputs identical', 'shield'),
  ].join('');

  const draw = () => {
    const y = st.metric;
    lineChart(view.querySelector('[data-chart]'), {
      series: series.map(s => ({ name: `${FILTER[s.filter]} · ${WL[s.workload]}`,
        points: s.rows.slice(y === 'time' ? 0 : 1).map(r => ({ x: r.threads || 0, y: y === 'efficiency' ? r.efficiency * 100 : y === 'time' ? r.time_s : r.speedup, t: r.time_s })) })),
      ideal: y === 'speedup', refY: y === 'efficiency' ? 100 : null, refLabel: 'ideal 100%', xMarker: 12,
      yLabel: { speedup: 'Speedup', efficiency: 'Efficiency %', time: 'Seconds' }[y],
      xLabel: y === 'time' ? 'Threads (0 = sequential)' : 'Threads',
      yFmt: y === 'efficiency' ? v => `${v.toFixed(0)}%` : y === 'time' ? v => `${v.toFixed(0)}s` : v => v.toFixed(1),
      tip: p => y === 'time' ? fmtTime(p.y) : y === 'efficiency' ? `${p.y.toFixed(0)}%` : `${p.y.toFixed(2)}× · ${fmtTime(p.t)}`, height: 330,
    });
  };
  view.querySelectorAll('[data-metric] button').forEach(b => b.onclick = () => {
    st.metric = b.dataset.v; view.querySelectorAll('[data-metric] button').forEach(x => x.classList.toggle('on', x === b)); draw();
  });
  draw();

  const ser = view.querySelector('[data-ser]');
  const table = () => {
    ser.innerHTML = series.map((s, i) => `<button type="button" data-i="${i}" class="${i === st.series ? 'on' : ''}">${esc(FILTER[s.filter])}${s.workload === 'batch' ? ' · batch' : ''}</button>`).join('');
    ser.querySelectorAll('button').forEach(b => b.onclick = () => { st.series = +b.dataset.i; table(); });
    view.querySelector('[data-table]').innerHTML = rowsTable(series[st.series].rows);
  };
  table();

  const samples = await api.get('/api/samples');
  view.querySelector('[data-thumbs]').innerHTML = samples.map(s => `<a class="thumb" href="${s.url}" target="_blank" rel="noopener">
    <img src="${s.url}" alt="${esc(s.name)} sample" loading="lazy"/><div><b>${s.name === 'original' ? 'Original' : esc(FILTER[s.name])}</b><span class="sub">800²</span></div></a>`).join('');
  animateIn(view);
}
