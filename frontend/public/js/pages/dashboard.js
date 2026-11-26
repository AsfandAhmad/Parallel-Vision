import { animateIn, api, esc, fmtTime, FILTER, icon } from '../core.js';
import { lineChart } from '../charts.js';
import { bindCompare, compareSlider, jobRow, kpi } from '../components.js';

// Measured with the engine on 26 Nov 2026 (runs c32–c34): 1600 px NASA photos, 12 threads, dynamic,16.
const SHOWCASE = [
  { slug: 'glaciers', title: 'Himalayan glaciers', filter: 'edge', speedup: '5.12' },
  { slug: 'city', title: 'City lights at night', filter: 'sharpen', speedup: '5.71' },
  { slug: 'dunes', title: 'Sand dunes', filter: 'blur', speedup: '7.14' },
];

const SHORT = { big: '20k image', batch: '500-image batch' };

export async function render(view) {
  view.innerHTML = `<section class="hero">
      <div class="hero-text">
        <div class="eyebrow">PDC semester project · OpenMP</div>
        <h1>Parallel Vision</h1>
        <p data-lede>Blur, sharpen and edge-detect images across 12 CPU threads, then check every parallel output against the sequential one.</p>
        <div class="row"><a class="btn btn-primary btn-lg" href="#/new">${icon('play')} New run</a>
          <a class="btn btn-lg" href="#/reports">Benchmark results</a></div>
      </div>
      <div class="hero-photo" style="background-image:url('/img/photos/hero.jpg')" role="img" aria-label="Turquoise shallows around the Bahamas photographed from the International Space Station">
        <span class="photo-credit">Bahamas from the ISS, 2020 · NASA</span></div>
    </section>
    <div class="grid g4" data-kpis>${'<div class="card kpi"><div class="skel" style="height:16px;width:50%"></div><div class="skel" style="height:34px;width:70%;margin-top:14px"></div></div>'.repeat(4)}</div>
    <div class="card mt"><div class="card-head"><div><h2>Engine output on NASA photos</h2>
      <div class="sub">1600 px photos, 12 threads. Drag the handle to compare.</div></div><a class="btn btn-ghost" href="#/new">Try one ${icon('arrow')}</a></div>
      <div class="card-body"><div class="showcase">${SHOWCASE.map(s => `<figure>${compareSlider(`/img/photos/${s.slug}-orig.jpg`, `/img/photos/${s.slug}-${s.filter}.jpg`, FILTER[s.filter])}
        <figcaption><span><b>${s.title}</b> · ${FILTER[s.filter]}</span><span class="mono">${s.speedup}× faster</span></figcaption></figure>`).join('')}</div></div></div>
    <div class="grid g-main mt">
      <div class="card"><div class="card-head"><div><h2>Strong scaling</h2><div class="sub">Official benchmark · median of 2–3 runs</div></div>
        <a class="btn btn-ghost" href="#/reports">Full report ${icon('arrow')}</a></div><div class="card-body" data-chart><div class="skel" style="height:280px"></div></div></div>
      <div class="card"><div class="card-head"><div><h2>Fastest configurations</h2><div class="sub">20000 × 20000 RGB image</div></div></div><div class="card-body" data-best></div></div>
    </div>
    <div class="card mt"><div class="card-head"><div><h2>Recent runs</h2><div class="sub">Each run is checked against the sequential output</div></div>
      <a class="btn btn-ghost" href="#/runs">View all ${icon('arrow')}</a></div><div data-recent><div class="card-body"><div class="skel" style="height:120px"></div></div></div></div>`;

  const [res, jobs] = await Promise.all([api.get('/api/results'), api.get('/api/jobs?limit=6')]);
  const series = res.series;
  const big = series.filter(s => s.workload === 'big');
  const best = series.flatMap(s => s.rows.slice(1).map(r => ({ ...r, s }))).reduce((a, b) => b.speedup > a.speedup ? b : a);
  const blur = series.find(s => s.workload === 'big' && s.filter === 'blur') || series[0];
  const blurBest = blur.rows.slice(1).reduce((a, b) => b.time_s < a.time_s ? b : a);
  const allJobs = await api.get('/api/jobs?limit=200');
  const verified = allJobs.filter(j => j.status === 'done').length;

  view.querySelector('[data-lede]').textContent =
    `Blur, sharpen and edge-detect images across 12 CPU threads. On a 20000 × 20000 image the 5×5 Gaussian blur drops from ${fmtTime(blur.rows[0].time_s)} to ${fmtTime(blurBest.time_s)}, and every parallel output matches the sequential one byte for byte.`;
  const k = view.querySelector('[data-kpis]');
  k.classList.add('enter');
  k.innerHTML = [
    kpi('Peak speedup', `<span data-count="${best.speedup}">0</span>×`, `<span class="delta">${best.threads} threads</span> ${esc(FILTER[best.s.filter])}`, 'zap', true),
    kpi('Gaussian 5×5 · 20k²', fmtTime(blurBest.time_s), `from ${fmtTime(blur.rows[0].time_s)} sequential`, 'clock'),
    kpi('Peak throughput', `<span data-count="${Math.max(...big.flatMap(s => s.rows.map(r => r.mpix_per_s)))}" data-dec="0">0</span>`, 'megapixels per second', 'gauge'),
    kpi('Verified runs', `<span data-count="${verified + series.length}" data-dec="0">0</span>`, 'parallel output = sequential', 'shield'),
  ].join('');

  lineChart(view.querySelector('[data-chart]'), {
    series: series.map(s => ({ name: `${FILTER[s.filter]} · ${SHORT[s.workload]}`, points: s.rows.slice(1).map(r => ({ x: r.threads, y: r.speedup, t: r.time_s })) })),
    ideal: true, yLabel: 'Speedup', xMarker: 12, tip: p => `${p.y.toFixed(2)}× · ${fmtTime(p.t)}`, height: 300,
  });

  const top = big.map(s => ({ s, r: s.rows.slice(1).reduce((a, b) => b.speedup > a.speedup ? b : a) })).sort((a, b) => b.r.speedup - a.r.speedup);
  view.querySelector('[data-best]').innerHTML = `<div class="hbars">${top.map((o, i) => `<div class="hbar${i === 0 ? ' best' : ''}" style="grid-template-columns:120px 1fr 64px">
      <span style="font-family:var(--sans)">${esc(FILTER[o.s.filter])}<br><small>${o.r.threads} threads · ${fmtTime(o.r.time_s)}</small></span>
      <div class="track"><div class="fill" data-w="${(o.r.speedup / top[0].r.speedup * 100).toFixed(0)}%"></div></div><span class="v">${o.r.speedup.toFixed(2)}×</span></div>`).join('')}</div>
    <div class="sub mt" style="line-height:1.5">12 hardware threads · 2 performance + 8 efficiency cores</div>`;

  const rec = view.querySelector('[data-recent]');
  rec.innerHTML = jobs.length ? `<div class="table-wrap"><table class="t"><thead><tr><th>Run</th><th>Type</th><th>Filter</th><th>Input</th><th class="num">Speedup</th><th>Status</th><th class="num">Duration</th></tr></thead>
      <tbody>${jobs.map(jobRow).join('')}</tbody></table></div>`
    : `<div class="empty"><div class="e-icon">${icon('play')}</div><b>No runs yet</b><div class="sub">Runs you start appear here.</div>
       <a class="btn btn-primary mt" href="#/new">${icon('play')} New run</a></div>`;
  rec.querySelectorAll('tr[data-job]').forEach(tr => tr.onclick = () => location.hash = `#/runs/${tr.dataset.job}`);
  bindCompare(view);
  animateIn(view);
}
