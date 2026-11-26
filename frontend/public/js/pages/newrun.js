import { api, esc, fmtTime, icon, meta, toast } from '../core.js';
import { compareResult, errorCard, runLive } from '../components.js';

const THREADS = [1, 2, 4, 6, 8, 10, 12, 16];
const SIZES = [1000, 2000, 4000, 8000, 12000, 20000];
const KERN = {
  blur: [[1, 4, 6, 4, 1], [4, 16, 24, 16, 4], [6, 24, 36, 24, 6], [4, 16, 24, 16, 4], [1, 4, 6, 4, 1]],
  sharpen: [[0, -1, 0], [-1, 5, -1], [0, -1, 0]],
  edge: [[-1, 0, 1], [-2, 0, 2], [-1, 0, 1]],
};
const st = { source: 'sample', slug: 'glaciers', image: null, size: 4000, filter: 'edge', threads: 8, schedule: 'dynamic,16', reps: 1 };
let LIB = [];

function kernMini(k) {
  const max = Math.max(...k.flat().map(Math.abs));
  return `<div class="kern" style="grid-template-columns:repeat(${k.length},9px)">${k.flat().map(v =>
    `<i style="background:${v === 0 ? 'var(--muted)' : v > 0 ? `rgba(15,110,120,${.25 + .75 * v / max})` : `rgba(194,65,12,${.3 + .7 * -v / max})`}"></i>`).join('')}</div>`;
}

export async function render(view) {
  const m = await meta();
  if (!LIB.length) LIB = await api.get('/api/library').catch(() => []);
  view.innerHTML = `<div class="page-head"><div><h1>New run</h1><p>Runs the filter once on one thread, once on the threads you pick, and compares the two outputs.</p></div></div>
  <div class="grid g-run">
    <form class="card" data-form novalidate>
      <div class="card-head"><h2>Configure</h2><span class="sub">≈ <span data-eta>1 s</span></span></div>
      <div class="card-body grid" style="gap:22px">
        <div class="field"><span class="label">Input</span>
          <div class="seg" data-source><button type="button" data-v="sample">${icon('image')} Sample photo</button><button type="button" data-v="upload">${icon('upload')} Upload</button><button type="button" data-v="synthetic">${icon('grid')} Synthetic</button></div>
          <div data-src-body></div></div>
        <div class="field"><span class="label">Filter</span><div class="choice-grid" data-filters>
          ${Object.entries(m.filters).map(([k, f]) => `<button type="button" class="choice" data-v="${k}"><b>${esc(f.label.replace(/ \d×\d$/, ''))}</b><small>${esc(f.label.match(/\d×\d/)?.[0] || '')} kernel · ${f.macs} MAC/px</small>${kernMini(KERN[k])}</button>`).join('')}
        </div></div>
        <div class="field"><span class="label">Threads <span class="val" data-tval>${st.threads}</span></span>
          <input type="range" min="0" max="${THREADS.length - 1}" step="1" data-threads aria-label="Threads"/>
          <div class="ticks">${THREADS.map(t => `<span>${t}</span>`).join('')}</div></div>
        <div class="grid g2">
          <div class="field"><span class="label">Schedule</span><select class="input" data-sched>${m.schedules.map(s => `<option${s === st.schedule ? ' selected' : ''}>${s}</option>`).join('')}</select></div>
          <div class="field"><span class="label">Repetitions</span><select class="input" data-reps>${[1, 2, 3, 5].map(r => `<option value="${r}"${r === st.reps ? ' selected' : ''}>${r}× (median)</option>`).join('')}</select></div>
        </div>
        <button class="btn btn-primary btn-lg" type="submit" data-go>${icon('play')} Run</button>
      </div>
    </form>
    <div data-out><div class="card"><div class="empty"><div class="e-icon">${icon('zap')}</div><b>No result yet</b>
      <div class="sub">Pick an image and press Run. Timings, speedup and a before/after view show up here.</div></div></div></div>
  </div>`;
  const $ = s => view.querySelector(s);

  // source
  const srcBody = $('[data-src-body]');
  function renderSource() {
    view.querySelectorAll('[data-source] button').forEach(b => b.classList.toggle('on', b.dataset.v === st.source));
    if (st.source === 'sample') {
      const cur = LIB.find(x => x.slug === st.slug) || LIB[0];
      srcBody.innerHTML = LIB.length ? `<div class="lib">${LIB.map(x => `<button type="button" data-slug="${x.slug}" class="${x.slug === st.slug ? 'on' : ''}" aria-pressed="${x.slug === st.slug}">
          <img src="/img/photos/${x.slug}-thumb.jpg" alt="${esc(x.title)}" loading="lazy"/><span>${esc(x.title)}</span></button>`).join('')}</div>
        <div class="sub">${cur ? `${cur.width} × ${cur.height} px · NASA, ${esc(cur.mission)} · <a href="${cur.source}" target="_blank" rel="noopener" style="text-decoration:underline">source</a>` : ''}</div>`
        : `<div class="sub">Sample photos are unavailable. Is the backend running?</div>`;
      srcBody.querySelectorAll('[data-slug]').forEach(b => b.onclick = () => { st.slug = b.dataset.slug; renderSource(); eta(); });
    } else if (st.source === 'synthetic') {
      srcBody.innerHTML = `<div class="chips">${SIZES.map(s => `<button type="button" class="chip${s === st.size ? ' on' : ''}" data-size="${s}">${s.toLocaleString()}²</button>`).join('')}</div>
        <div class="sub">${(st.size * st.size / 1e6).toFixed(0)} MP RGB · generated in memory</div>`;
      srcBody.querySelectorAll('[data-size]').forEach(b => b.onclick = () => { st.size = +b.dataset.size; renderSource(); eta(); });
    } else {
      srcBody.innerHTML = st.image ? `<div class="drop has"><div class="drop-preview"><img src="${st.image.preview_url}" alt="Uploaded image preview"/>
          <div class="meta"><span class="mono">${esc(st.image.name)}</span><span class="row"><span class="badge plain">${st.image.width}×${st.image.height}</span>
          <button type="button" class="btn btn-ghost" style="min-height:28px;padding:0 8px" data-clear>${icon('x')}</button></span></div></div></div>`
        : `<label class="drop" data-drop tabindex="0"><input type="file" accept="image/*" hidden data-file/>
          <div class="drop-icon">${icon('upload')}</div><b>Drop an image or click to browse</b><span class="sub">PNG, JPG, WebP, TIFF · up to 60 MP</span></label>`;
      const clear = srcBody.querySelector('[data-clear]'); if (clear) clear.onclick = () => { st.image = null; renderSource(); eta(); };
      const drop = srcBody.querySelector('[data-drop]'); if (!drop) return;
      const inp = drop.querySelector('[data-file]');
      inp.onchange = () => inp.files[0] && upload(inp.files[0]);
      drop.addEventListener('keydown', e => (e.key === 'Enter' || e.key === ' ') && inp.click());
      ['dragenter', 'dragover'].forEach(ev => drop.addEventListener(ev, e => { e.preventDefault(); drop.classList.add('over'); }));
      ['dragleave', 'drop'].forEach(ev => drop.addEventListener(ev, e => { e.preventDefault(); drop.classList.remove('over'); }));
      drop.addEventListener('drop', e => e.dataTransfer.files[0] && upload(e.dataTransfer.files[0]));
    }
  }
  async function upload(file) {
    srcBody.innerHTML = `<div class="drop"><div class="drop-icon"><span class="spin" style="width:18px;height:18px;border:2px solid currentColor;border-right-color:transparent;border-radius:50%;animation:spin .7s linear infinite"></span></div>
      <b>Uploading ${esc(file.name)}</b><div class="upbar"><i data-up></i></div></div>`;
    try {
      st.image = await api.upload(file, f => { const b = srcBody.querySelector('[data-up]'); if (b) b.style.width = `${f * 100}%`; });
      toast('Image ready', `${st.image.width}×${st.image.height} · ${st.image.megapixels} MP`);
    } catch (e) { toast('Upload failed', e.message, { error: true }); }
    renderSource(); eta();
  }
  view.querySelectorAll('[data-source] button').forEach(b => b.onclick = () => { st.source = b.dataset.v; renderSource(); eta(); });
  renderSource();

  // filter cards
  const fl = () => view.querySelectorAll('[data-filters] .choice').forEach(c => c.classList.toggle('on', c.dataset.v === st.filter));
  view.querySelectorAll('[data-filters] .choice').forEach(c => c.onclick = () => { st.filter = c.dataset.v; fl(); eta(); }); fl();

  // threads slider
  const sl = $('[data-threads]');
  sl.value = THREADS.indexOf(st.threads);
  const paint = () => { sl.style.setProperty('--p', `${sl.value / (THREADS.length - 1) * 100}%`); st.threads = THREADS[sl.value]; $('[data-tval]').textContent = st.threads; eta(); };
  sl.oninput = paint; paint();
  $('[data-sched]').onchange = e => st.schedule = e.target.value;
  $('[data-reps]').onchange = e => { st.reps = +e.target.value; eta(); };

  function eta() {
    const lib = LIB.find(x => x.slug === st.slug);
    const px = st.source === 'upload' ? (st.image ? st.image.pixels : 4e6) : st.source === 'sample' ? (lib ? lib.width * lib.height : 2e6) : st.size * st.size;
    const per = { blur: 33e-9, sharpen: 12e-9, edge: 19e-9 }[st.filter] * px;   // measured ≈ sequential s/pixel
    $('[data-eta]').textContent = fmtTime((per * (1 + 1.5 / Math.min(st.threads, 6)) + 0.3) * st.reps);
    $('[data-go]').disabled = st.source === 'upload' && !st.image;
  }
  eta();

  // submit
  $('[data-form]').onsubmit = async e => {
    e.preventDefault();
    const go = $('[data-go]'); go.disabled = true; go.innerHTML = `<span class="spin"></span> Running…`;
    const out = $('[data-out]');
    try {
      let input;
      if (st.source === 'sample') input = { workload: 'file', image_id: (await api.post(`/api/library/${st.slug}`)).id };
      else if (st.source === 'upload') input = { workload: 'file', image_id: st.image.id };
      else input = { workload: 'big', n: st.size };
      const body = { filter: st.filter, threads: st.threads, schedule: st.schedule, repeats: st.reps, ...input };
      const j = await runLive(out, '/api/jobs', body);
      if (j.status === 'done') compareResult(out, j); else out.innerHTML = errorCard(j.error || j.status);
    } catch (e) { out.innerHTML = errorCard(e.message); }
    if (go.isConnected) { go.disabled = false; go.innerHTML = `${icon('refresh')} Run again`; }
  };
}
