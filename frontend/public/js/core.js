// Core: API client, icons, formatting, animations, toasts, drawer and the global job tracker.

// ------------------------------------------------------------------ API
export class ApiError extends Error {}
async function req(method, path, body, isForm = false) {
  let r;
  try {
    r = await fetch(path, {
      method, body: isForm ? body : body ? JSON.stringify(body) : undefined,
      headers: isForm || !body ? {} : { 'Content-Type': 'application/json' },
    });
  } catch { throw new ApiError('Network error – is the frontend server running?'); }
  const txt = await r.text();
  let data; try { data = txt ? JSON.parse(txt) : null; } catch { data = txt; }
  if (!r.ok) {
    let d = data && data.detail;
    if (Array.isArray(d)) d = d.map(x => (x.msg || '').replace(/^Value error, /, '')).join('; ');
    throw new ApiError(d || `HTTP ${r.status}`);
  }
  return data;
}
export const api = {
  get: p => req('GET', p),
  post: (p, b) => req('POST', p, b),
  del: p => req('DELETE', p),
  upload(file, onProgress) {            // XHR for upload progress events
    return new Promise((resolve, reject) => {
      const x = new XMLHttpRequest(), fd = new FormData();
      fd.append('file', file);
      x.open('POST', '/api/images');
      x.upload.onprogress = e => e.lengthComputable && onProgress && onProgress(e.loaded / e.total);
      x.onload = () => {
        let d; try { d = JSON.parse(x.responseText); } catch { d = {}; }
        x.status < 300 ? resolve(d) : reject(new ApiError(typeof d.detail === 'string' ? d.detail : `Upload failed (${x.status})`));
      };
      x.onerror = () => reject(new ApiError('Upload failed – network error'));
      x.send(fd);
    });
  },
};

// cached metadata
let _meta;
export async function meta() { return _meta || (_meta = await api.get('/api/meta')); }

// ------------------------------------------------------------------ icons (Lucide paths, MIT)
const P = {
  dashboard: '<rect x="3" y="3" width="7" height="9" rx="1"/><rect x="14" y="3" width="7" height="5" rx="1"/><rect x="14" y="12" width="7" height="9" rx="1"/><rect x="3" y="16" width="7" height="5" rx="1"/>',
  play: '<polygon points="6 3 20 12 6 21 6 3"/>',
  plus: '<path d="M12 5v14M5 12h14"/>',
  bench: '<path d="M3 3v18h18"/><path d="m19 9-5 5-4-4-3 3"/>',
  list: '<path d="M8 6h13M8 12h13M8 18h13M3 6h.01M3 12h.01M3 18h.01"/>',
  file: '<path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z"/><path d="M14 2v6h6M16 13H8M16 17H8M10 9H8"/>',
  cpu: '<rect x="4" y="4" width="16" height="16" rx="2"/><rect x="9" y="9" width="6" height="6"/><path d="M15 2v2M15 20v2M2 15h2M2 9h2M20 15h2M20 9h2M9 2v2M9 20v2"/>',
  upload: '<path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"/><path d="m17 8-5-5-5 5M12 3v12"/>',
  check: '<path d="M20 6 9 17l-5-5"/>',
  x: '<path d="M18 6 6 18M6 6l12 12"/>',
  download: '<path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"/><path d="m7 10 5 5 5-5M12 15V3"/>',
  zap: '<path d="M13 2 3 14h9l-1 8 10-12h-9l1-8z"/>',
  clock: '<circle cx="12" cy="12" r="10"/><path d="M12 6v6l4 2"/>',
  image: '<rect x="3" y="3" width="18" height="18" rx="2"/><circle cx="9" cy="9" r="2"/><path d="m21 15-3.1-3.1a2 2 0 0 0-2.8 0L6 21"/>',
  layers: '<path d="m12 2 10 5-10 5L2 7z"/><path d="m2 17 10 5 10-5M2 12l10 5 10-5"/>',
  grid: '<rect x="3" y="3" width="18" height="18" rx="2"/><path d="M3 9h18M3 15h18M9 3v18M15 3v18"/>',
  shield: '<path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z"/><path d="m9 12 2 2 4-4"/>',
  gauge: '<path d="m12 14 4-4"/><path d="M3.34 19a10 10 0 1 1 17.32 0"/>',
  arrow: '<path d="M5 12h14M12 5l7 7-7 7"/>',
  menu: '<path d="M4 6h16M4 12h16M4 18h16"/>',
  sliders: '<path d="M4 21v-7M4 10V3M12 21v-9M12 8V3M20 21v-5M20 12V3M1 14h6M9 8h6M17 16h6"/>',
  timeline: '<path d="M3 12h4l3-9 4 18 3-9h4"/>',
  stack: '<rect x="2" y="6" width="14" height="14" rx="2"/><path d="M8 2h12a2 2 0 0 1 2 2v12"/>',
  memory: '<path d="M6 19v-3M10 19v-3M14 19v-3M18 19v-3M8 11V9M16 11V9M12 11V9"/><path d="M2 15h20V7a2 2 0 0 0-2-2H4a2 2 0 0 0-2 2z"/>',
  refresh: '<path d="M21 12a9 9 0 1 1-3-6.7L21 8"/><path d="M21 3v5h-5"/>',
  sun: '<circle cx="12" cy="12" r="4"/><path d="M12 2v2M12 20v2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M2 12h2M20 12h2M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4"/>',
  moon: '<path d="M12 3a6 6 0 0 0 9 9 9 9 0 1 1-9-9z"/>',
  monitor: '<rect x="2" y="3" width="20" height="14" rx="2"/><path d="M8 21h8M12 17v4"/>',
  search: '<circle cx="11" cy="11" r="8"/><path d="m21 21-4.3-4.3"/>',
  eye: '<path d="M2 12s3.6-7 10-7 10 7 10 7-3.6 7-10 7-10-7-10-7z"/><circle cx="12" cy="12" r="3"/>',
  sparkles: '<path d="M12 3l1.9 5.1L19 10l-5.1 1.9L12 17l-1.9-5.1L5 10l5.1-1.9z"/><path d="M19 3v4M17 5h4"/>',
  keyboard: '<rect x="2" y="6" width="20" height="12" rx="2"/><path d="M6 10h.01M10 10h.01M14 10h.01M18 10h.01M7 14h10"/>',
};
export const icon = (n, cls = 'i') => `<svg class="${cls}" viewBox="0 0 24 24" aria-hidden="true">${P[n] || ''}</svg>`;

// ------------------------------------------------------------------ formatting
export const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
export function fmtTime(s) {
  if (s == null || isNaN(s)) return '–';
  if (s < 1) return `${Math.round(s * 1000)} ms`;
  if (s < 60) return `${s.toFixed(2)} s`;
  return `${Math.floor(s / 60)}m ${Math.round(s % 60)}s`;
}
export const fmtX = v => `${(+v).toFixed(2)}×`;
export const fmtPct = v => `${Math.round(v * 100)}%`;
export const ago = ts => {
  const d = (Date.now() / 1000 - ts);
  if (d < 60) return 'just now'; if (d < 3600) return `${Math.floor(d / 60)} min ago`;
  if (d < 86400) return `${Math.floor(d / 3600)} h ago`; return new Date(ts * 1000).toLocaleDateString();
};
export const FILTER = { blur: 'Gaussian blur', sharpen: 'Sharpen', edge: 'Sobel edge' };
export const FILTER_K = { blur: '5×5', sharpen: '3×3', edge: '3×3 ×2' };
export const KIND = { compare: 'Single run', sweep: 'Thread scaling', schedules: 'Schedule test' };
export function sizeLabel(p) {
  if (p.workload === 'big') return `${p.n.toLocaleString()}²`;
  if (p.workload === 'batch') return `${p.n} images`;
  return `${p.width}×${p.height}`;
}
export const workloadLabel = w => ({ big: 'Synthetic', batch: 'Batch', file: 'Upload' }[w] || w);

// ------------------------------------------------------------------ motion helpers
const reduced = matchMedia('(prefers-reduced-motion: reduce)').matches;
export function countUp(el, to, { dur = 1100, dec = 2, suffix = '', prefix = '' } = {}) {
  if (!el) return;
  if (reduced) { el.textContent = prefix + to.toFixed(dec) + suffix; return; }
  const t0 = performance.now();
  const step = now => {
    const k = Math.min(1, (now - t0) / dur), e = 1 - Math.pow(1 - k, 3);
    el.textContent = prefix + (to * e).toFixed(dec) + suffix;
    if (k < 1) requestAnimationFrame(step);
  };
  requestAnimationFrame(step);
}
export function animateIn(root) {          // count-up every [data-count] and grow every [data-w]
  root.querySelectorAll('[data-count]').forEach(el =>
    countUp(el, parseFloat(el.dataset.count), { dec: +(el.dataset.dec ?? 2), suffix: el.dataset.suffix || '', prefix: el.dataset.prefix || '' }));
  requestAnimationFrame(() => requestAnimationFrame(() =>
    root.querySelectorAll('[data-w]').forEach(el => { el.style.width = el.dataset.w; })));
  root.querySelectorAll('[data-ring]').forEach(el => {
    const c = el.querySelector('.ring-fg'), len = 2 * Math.PI * 48;
    c.style.strokeDasharray = len; c.style.strokeDashoffset = len;
    requestAnimationFrame(() => requestAnimationFrame(() => { c.style.strokeDashoffset = len * (1 - Math.min(1, +el.dataset.ring)); }));
  });
}
export function ring(value, label) {
  return `<div class="ring" data-ring="${value}"><svg width="112" height="112" viewBox="0 0 112 112">
    <circle class="ring-bg" cx="56" cy="56" r="48" stroke-width="9" fill="none"/>
    <circle class="ring-fg" cx="56" cy="56" r="48" stroke-width="9" fill="none"/></svg>
    <div class="ring-label"><div><span data-count="${(value * 100).toFixed(1)}" data-dec="0" data-suffix="%">0%</span><small>${esc(label)}</small></div></div></div>`;
}

// ------------------------------------------------------------------ toasts
export function toast(title, body = '', { error = false, action, href, timeout = 5200 } = {}) {
  const el = document.createElement('div');
  el.className = `toast${error ? ' err' : ''}`;
  el.innerHTML = `<div class="ti">${icon(error ? 'x' : 'check')}</div><div style="flex:1"><b>${esc(title)}</b>${body ? `<small>${esc(body)}</small>` : ''}</div>
    ${action ? `<a class="btn btn-ghost" style="min-height:30px;padding:0 10px" href="${href}">${esc(action)}</a>` : ''}`;
  document.getElementById('toasts').appendChild(el);
  const kill = () => { el.classList.add('out'); setTimeout(() => el.remove(), 300); };
  setTimeout(kill, timeout); el.addEventListener('click', kill);
}

// ------------------------------------------------------------------ drawer
export function openDrawer(html, onClose) {
  const d = document.getElementById('drawer'), b = document.getElementById('drawer-backdrop');
  d.innerHTML = html; b.hidden = false; d.setAttribute('aria-hidden', 'false');
  requestAnimationFrame(() => d.classList.add('open'));
  const close = () => {
    d.classList.remove('open'); d.setAttribute('aria-hidden', 'true'); b.hidden = true;
    document.removeEventListener('keydown', esc_); onClose && onClose();
  };
  const esc_ = e => e.key === 'Escape' && close();
  b.onclick = close; document.addEventListener('keydown', esc_);
  d.querySelectorAll('[data-close]').forEach(x => x.onclick = close);
  return { el: d, close };
}

// ------------------------------------------------------------------ job tracker
// Polls every running job, drives the floating activity widget and notifies subscribers.
const jobs = new Map();            // id → { job, subs:Set, stepStart, lastDone }
export const tracker = {
  start(job, sub) { jobs.set(job.id, { job, subs: new Set(sub ? [sub] : []), stepStart: performance.now(), lastDone: 0 }); loop(); widget(); return job; },
  watch(id, sub) { const j = jobs.get(id); if (j) j.subs.add(sub); return () => j && j.subs.delete(sub); },
  active() { return [...jobs.values()].map(x => x.job); },
  info(id) { return jobs.get(id); },
};
let polling = false;
async function loop() {
  if (polling) return; polling = true;
  while (jobs.size) {
    await new Promise(r => setTimeout(r, 450));
    for (const [id, t] of [...jobs]) {
      let j; try { j = await api.get(`/api/jobs/${id}`); } catch { continue; }
      if (j.progress.done !== t.lastDone) { t.lastDone = j.progress.done; t.stepStart = performance.now(); }
      t.job = j; t.subs.forEach(f => f(j, t));
      if (['done', 'error', 'cancelled'].includes(j.status)) {
        jobs.delete(id);
        if (j.status === 'done') toast(`${KIND[j.kind]} finished`, `Best ${fmtX(j.result.best.speedup)} · ${j.result.verified ? 'output verified' : 'mismatch!'}`,
          { action: 'View', href: `#/runs/${id}` });
        else toast(`Run ${id} ${j.status}`, j.error || '', { error: true });
        document.dispatchEvent(new CustomEvent('jobs-changed'));
      }
    }
    widget();
  }
  polling = false; widget();
}
export function progressOf(j, t) {          // smooth 0..1 progress, eases inside the current step
  const total = Math.max(1, j.progress.total), done = j.progress.done;
  if (j.status === 'done') return 1;
  if (j.status === 'queued') return 0.02;
  const avg = done ? (j.elapsed_s || 1) / done : 2.5;
  const inStep = t ? (performance.now() - t.stepStart) / 1000 : 0;
  const frac = 1 - Math.exp(-inStep / Math.max(0.4, avg));
  return Math.min(0.99, (done + 0.92 * frac) / total);
}
function widget() {
  const w = document.getElementById('activity');
  const list = [...jobs.values()];
  document.dispatchEvent(new CustomEvent('activity', { detail: list.length }));
  if (!list.length || location.hash.startsWith('#/new') && list.length === 1 && list[0].job.kind === 'compare') { w.hidden = true; return; }
  const { job: j } = list[0], t = list[0];
  w.hidden = false;
  w.innerHTML = `<div class="row between"><b class="row" style="gap:8px">${icon('zap')} ${esc(KIND[j.kind])}</b>
      <span class="badge ${j.status}">${j.status}</span></div>
    <div class="progress slim live"><div class="bar" style="width:${(progressOf(j, t) * 100).toFixed(1)}%"></div></div>
    <div class="live-meta"><span>${esc(j.progress.current || (j.status === 'queued' ? `queue position ${j.queue_position || 1}` : 'starting'))}</span>
      <span class="mono">${fmtTime(j.elapsed_s || 0)}</span></div>`;
  w.onclick = () => { location.hash = `#/runs/${j.id}`; };
}
