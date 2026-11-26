import { esc, icon, meta } from '../core.js';
import { errorCard, runLive, scheduleResult, sweepResult } from '../components.js';

const TABS = {
  scaling: { title: 'Thread scaling', ic: 'bench', desc: 'Fixed problem, more threads' },
  schedules: { title: 'Loop schedules', ic: 'timeline', desc: 'static vs dynamic vs guided' },
  batch: { title: 'Batch throughput', ic: 'stack', desc: 'Whole images per thread' },
};
const st = {
  tab: 'scaling', filter: 'blur', size: 4000, reps: 2, threads: [1, 2, 4, 8, 12, 16],
  sThreads: 12, schedules: ['static', 'dynamic,16', 'guided', 'dynamic,1'], count: 48, bThreads: [1, 2, 4, 8, 12],
};
const last = {};   // tab → finished job (kept while navigating)

const chips = (vals, sel, attr, fmt = v => v) => `<div class="chips">${vals.map(v => `<button type="button" class="chip${(Array.isArray(sel) ? sel.includes(v) : sel === v) ? ' on' : ''}" ${attr}="${v}">${esc(fmt(v))}</button>`).join('')}</div>`;

export async function render(view, arg) {
  if (arg && TABS[arg]) st.tab = arg;
  const m = await meta();
  view.innerHTML = `<div class="page-head"><div><h1>Benchmarks</h1><p>Sweep thread counts, compare loop schedules and measure batch throughput.</p></div></div>
    <div class="tabs" role="tablist">${Object.entries(TABS).map(([k, t]) => `<button role="tab" data-tab="${k}" class="${k === st.tab ? 'on' : ''}" aria-selected="${k === st.tab}">${icon(t.ic)} ${t.title}</button>`).join('')}</div>
    <div data-body></div>`;
  view.querySelectorAll('[data-tab]').forEach(b => b.onclick = () => { location.hash = `#/benchmarks/${b.dataset.tab}`; });
  const body = view.querySelector('[data-body]');
  const filterSeg = `<div class="seg" data-filter>${Object.entries(m.filters).map(([k, f]) => `<button type="button" data-v="${k}" class="${k === st.filter ? 'on' : ''}">${esc(f.label)}</button>`).join('')}</div>`;

  let form;
  if (st.tab === 'scaling') form = `
    <div class="field"><span class="label">Filter</span>${filterSeg}</div>
    <div class="field"><span class="label">Image size</span>${chips([1000, 2000, 4000, 6000, 8000, 12000], st.size, 'data-size', v => `${v.toLocaleString()}²`)}</div>
    <div class="field"><span class="label">Thread counts</span>${chips([1, 2, 3, 4, 6, 8, 10, 12, 14, 16], st.threads, 'data-th')}</div>
    <div class="field"><span class="label">Repetitions</span>${chips([1, 2, 3], st.reps, 'data-reps', v => `${v}×`)}</div>`;
  else if (st.tab === 'schedules') form = `
    <div class="field"><span class="label">Filter</span>${filterSeg}</div>
    <div class="field"><span class="label">Image size</span>${chips([2000, 4000, 6000, 8000], st.size, 'data-size', v => `${v.toLocaleString()}²`)}</div>
    <div class="field"><span class="label">Threads</span>${chips([4, 6, 8, 10, 12, 16], st.sThreads, 'data-sth')}</div>
    <div class="field"><span class="label">Schedules</span>${chips(m.schedules, st.schedules, 'data-sc')}</div>
    <div class="field"><span class="label">Repetitions</span>${chips([1, 2, 3], st.reps, 'data-reps', v => `${v}×`)}</div>`;
  else form = `
    <div class="field"><span class="label">Filter</span>${filterSeg}</div>
    <div class="field"><span class="label">Images (2000 × 2000)</span>${chips([12, 24, 48, 96, 192], st.count, 'data-count')}</div>
    <div class="field"><span class="label">Thread counts</span>${chips([1, 2, 4, 6, 8, 10, 12, 16], st.bThreads, 'data-bth')}</div>`;

  body.innerHTML = `<div class="grid" style="grid-template-columns:minmax(280px,360px) minmax(0,1fr);align-items:start">
      <form class="card" data-form><div class="card-head"><div><h2>${TABS[st.tab].title}</h2><div class="sub">${TABS[st.tab].desc}</div></div></div>
        <div class="card-body grid" style="gap:18px">${form}<button class="btn btn-primary btn-lg" type="submit" data-go>${icon('play')} Start</button></div></form>
      <div data-out>${last[st.tab] ? '' : `<div class="card"><div class="empty"><div class="e-icon">${icon(TABS[st.tab].ic)}</div><b>No results yet</b><div class="sub">Configure the experiment and press Start.</div></div></div>`}</div>
    </div>`;
  const out = body.querySelector('[data-out]');
  if (last[st.tab]) show(out, last[st.tab]);

  const toggle = (arr, v) => arr.includes(v) ? arr.splice(arr.indexOf(v), 1) : arr.push(v);
  const rerender = () => render(view);
  body.querySelectorAll('[data-filter] button').forEach(b => b.onclick = () => { st.filter = b.dataset.v; rerender(); });
  body.querySelectorAll('[data-size]').forEach(b => b.onclick = () => { st.size = +b.dataset.size; rerender(); });
  body.querySelectorAll('[data-reps]').forEach(b => b.onclick = () => { st.reps = +b.dataset.reps; rerender(); });
  body.querySelectorAll('[data-th]').forEach(b => b.onclick = () => { toggle(st.threads, +b.dataset.th); rerender(); });
  body.querySelectorAll('[data-sth]').forEach(b => b.onclick = () => { st.sThreads = +b.dataset.sth; rerender(); });
  body.querySelectorAll('[data-sc]').forEach(b => b.onclick = () => { toggle(st.schedules, b.dataset.sc); rerender(); });
  body.querySelectorAll('[data-count]').forEach(b => b.onclick = () => { st.count = +b.dataset.count; rerender(); });
  body.querySelectorAll('[data-bth]').forEach(b => b.onclick = () => { toggle(st.bThreads, +b.dataset.bth); rerender(); });

  body.querySelector('[data-form]').onsubmit = async e => {
    e.preventDefault();
    const tab = st.tab, go = body.querySelector('[data-go]');
    let ep, payload;
    if (tab === 'scaling') { ep = '/api/benchmarks'; payload = { workload: 'big', n: st.size, filter: st.filter, threads: st.threads, repeats: st.reps }; }
    else if (tab === 'schedules') { ep = '/api/schedules'; payload = { workload: 'big', n: st.size, filter: st.filter, threads: st.sThreads, schedules: st.schedules, repeats: st.reps }; }
    else { ep = '/api/benchmarks'; payload = { workload: 'batch', n: st.count, filter: st.filter, threads: st.bThreads, repeats: 1 }; }
    if ((payload.threads?.length === 0) || (payload.schedules?.length === 0)) { out.innerHTML = errorCard('Select at least one option.'); return; }
    go.disabled = true; go.innerHTML = `<span class="spin"></span> Running…`;
    try {
      const j = await runLive(out, ep, payload);
      if (j.status === 'done') { last[tab] = j; if (out.isConnected) show(out, j); }
      else out.innerHTML = errorCard(j.error || j.status);
    } catch { /* shown */ }
    if (go.isConnected) { go.disabled = false; go.innerHTML = `${icon('refresh')} Run again`; }
  };
}
function show(out, j) { (j.kind === 'schedules' ? scheduleResult : sweepResult)(out, j); }
