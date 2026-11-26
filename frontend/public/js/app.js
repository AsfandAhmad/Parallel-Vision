// Parallel Vision SPA: hash router, navigation, theme, command palette, live backend status.
import { api, esc, icon, toast, tracker } from './core.js';
import { errorCard } from './components.js';

const ROUTES = {
  dashboard: { title: 'Dashboard', ic: 'dashboard', load: () => import('./pages/dashboard.js') },
  new: { title: 'New run', ic: 'play', load: () => import('./pages/newrun.js') },
  benchmarks: { title: 'Benchmarks', ic: 'bench', load: () => import('./pages/benchmarks.js') },
  runs: { title: 'Runs', ic: 'list', load: () => import('./pages/runs.js') },
  reports: { title: 'Reports', ic: 'file', load: () => import('./pages/reports.js') },
  system: { title: 'System', ic: 'cpu', load: () => import('./pages/system.js') },
};
const NAV = [['Workspace', ['dashboard', 'new', 'benchmarks', 'runs']], ['Insights', ['reports', 'system']]];
const $ = id => document.getElementById(id);

// ------------------------------------------------------------------ chrome
$('nav').innerHTML = NAV.map(([label, keys]) => `<div class="nav-label">${label}</div>` +
  keys.map(k => `<a href="#/${k}" data-r="${k}">${icon(ROUTES[k].ic)}<span>${ROUTES[k].title}</span>${k === 'runs' ? '<span class="badge running" data-run-badge hidden>0</span>' : ''}</a>`).join('')).join('');
$('new-run-btn').innerHTML = `${icon('plus')}<span>New run</span>`;
$('menu-btn').innerHTML = icon('menu');
$('menu-btn').onclick = () => $('sidebar').classList.toggle('open');
const mac = /Mac|iPhone|iPad/.test(navigator.platform);
$('search-btn').innerHTML = `${icon('search')}<span>Search or jump to…</span><kbd>${mac ? '⌘' : 'Ctrl'} K</kbd>`;
$('palette-hint').querySelector('span:last-child').innerHTML = `<kbd>${mac ? '⌘' : 'Ctrl'}</kbd> <kbd>K</kbd>`;

// ------------------------------------------------------------------ theme (dark / light / system, persisted)
const THEMES = [['light', 'sun', 'Light'], ['dark', 'moon', 'Dark'], ['system', 'monitor', 'System']];  // light is the default
function applyTheme(t) {
  localStorage.setItem('pv-theme', t);
  const dark = t === 'dark' || (t === 'system' && !matchMedia('(prefers-color-scheme: light)').matches);
  document.documentElement.dataset.theme = dark ? 'dark' : 'light';
  $('theme-switch').querySelectorAll('button').forEach(b => { b.classList.toggle('on', b.dataset.t === t); b.setAttribute('aria-pressed', b.dataset.t === t); });
  document.dispatchEvent(new CustomEvent('theme-changed'));
}
$('theme-switch').innerHTML = THEMES.map(([t, ic, l]) => `<button type="button" data-t="${t}" title="${l} theme" aria-label="${l} theme">${icon(ic)}</button>`).join('');
$('theme-switch').querySelectorAll('button').forEach(b => b.onclick = () => applyTheme(b.dataset.t));
matchMedia('(prefers-color-scheme: light)').addEventListener('change', () => localStorage.getItem('pv-theme') === 'system' && applyTheme('system'));
applyTheme(localStorage.getItem('pv-theme') || 'light');
const cycleTheme = () => { const order = ['dark', 'light', 'system'], cur = localStorage.getItem('pv-theme') || 'light'; applyTheme(order[(order.indexOf(cur) + 1) % 3]); };

// ------------------------------------------------------------------ router
const view = $('view');
let renderToken = 0;
async function route() {
  const [, name = 'dashboard', arg] = (location.hash || '#/dashboard').split('/');
  const r = ROUTES[name] ? name : 'dashboard';
  $('nav').querySelectorAll('a').forEach(a => a.classList.toggle('active', a.dataset.r === r));
  $('page-title').textContent = ROUTES[r].title;
  document.title = `${ROUTES[r].title} · Parallel Vision`;
  $('sidebar').classList.remove('open');
  const token = ++renderToken;
  view.classList.remove('fade-in'); void view.offsetWidth; view.classList.add('fade-in');
  try {
    const mod = await ROUTES[r].load();
    if (token !== renderToken) return;
    await mod.render(view, arg);
  } catch (e) {
    if (token === renderToken) view.innerHTML = errorCard(e.message || String(e));
    console.error(e);
  }
  view.focus({ preventScroll: true });
}
window.addEventListener('hashchange', route);
route();

// ------------------------------------------------------------------ command palette (Ctrl/⌘ + K)
const go = h => () => { location.hash = h; };
const ACTIONS = [
  ['Navigate', 'Dashboard', 'dashboard', go('#/dashboard'), 'G D'],
  ['Navigate', 'New run', 'play', go('#/new'), 'N'],
  ['Navigate', 'Benchmarks · Thread scaling', 'bench', go('#/benchmarks/scaling'), 'G B'],
  ['Navigate', 'Benchmarks · Loop schedules', 'timeline', go('#/benchmarks/schedules')],
  ['Navigate', 'Benchmarks · Batch throughput', 'stack', go('#/benchmarks/batch')],
  ['Navigate', 'Runs history', 'list', go('#/runs'), 'G R'],
  ['Navigate', 'Reports', 'file', go('#/reports')],
  ['Navigate', 'System', 'cpu', go('#/system')],
  ['Actions', 'Download report (PDF)', 'download', () => { location.href = '/api/report'; }],
  ['Actions', 'Download raw timings (CSV)', 'download', () => { location.href = '/api/results/csv'; }],
  ['Actions', 'Open API documentation', 'sparkles', () => window.open(`${location.protocol}//${location.hostname}:8010/docs`, '_blank', 'noopener')],
  ['Appearance', 'Theme: Dark', 'moon', () => applyTheme('dark')],
  ['Appearance', 'Theme: Light', 'sun', () => applyTheme('light')],
  ['Appearance', 'Theme: System', 'monitor', () => applyTheme('system')],
  ['Help', 'Keyboard shortcuts', 'keyboard', () => toast('Keyboard shortcuts', `${mac ? '⌘' : 'Ctrl'}+K palette · N new run · G then D/B/R go to page · T toggle theme · Esc close`, { timeout: 9000 })],
];
let palette = null;
function openPalette() {
  if (palette) return;
  const root = $('palette-root');
  root.innerHTML = `<div class="palette-wrap" role="dialog" aria-modal="true" aria-label="Quick actions"><div class="palette">
    <span class="pi">${icon('search')}</span><input type="text" placeholder="Type a page or action…" aria-label="Search actions" autocomplete="off" />
    <ul role="listbox"></ul><div class="foot"><span><kbd>↑</kbd> <kbd>↓</kbd> navigate</span><span><kbd>Enter</kbd> open</span><span><kbd>Esc</kbd> close</span></div></div></div>`;
  const wrap = root.firstElementChild, input = wrap.querySelector('input'), list = wrap.querySelector('ul');
  let items = [], sel = 0;
  const close = () => { root.innerHTML = ''; palette = null; };
  const draw = () => {
    const q = input.value.trim().toLowerCase();
    items = ACTIONS.filter(a => !q || a[1].toLowerCase().includes(q) || a[0].toLowerCase().includes(q));
    sel = Math.min(sel, Math.max(0, items.length - 1));
    let last = '';
    list.innerHTML = items.length ? items.map((a, i) => {
      const g = a[0] !== last ? `<div class="group">${a[0]}</div>` : ''; last = a[0];
      return `${g}<li role="option" data-i="${i}" class="${i === sel ? 'sel' : ''}" aria-selected="${i === sel}">${icon(a[2])}<span>${esc(a[1])}</span>${a[4] ? `<span class="k">${a[4].split(' ').map(k => `<kbd>${k}</kbd>`).join('')}</span>` : ''}</li>`;
    }).join('') : `<div class="empty" style="padding:24px">No matches</div>`;
    list.querySelectorAll('li').forEach(li => {
      li.onmouseenter = () => { sel = +li.dataset.i; list.querySelectorAll('li').forEach(x => x.classList.toggle('sel', x === li)); };
      li.onclick = () => run(+li.dataset.i);
    });
    list.querySelector('li.sel')?.scrollIntoView({ block: 'nearest' });
  };
  const run = i => { const a = items[i]; close(); a && a[3](); };
  input.oninput = () => { sel = 0; draw(); };
  input.onkeydown = e => {
    if (e.key === 'ArrowDown') { e.preventDefault(); sel = Math.min(items.length - 1, sel + 1); draw(); }
    else if (e.key === 'ArrowUp') { e.preventDefault(); sel = Math.max(0, sel - 1); draw(); }
    else if (e.key === 'Enter') { e.preventDefault(); run(sel); }
    else if (e.key === 'Escape') close();
  };
  wrap.addEventListener('mousedown', e => { if (e.target === wrap) close(); });
  palette = { close }; draw(); input.focus();
}
$('search-btn').onclick = openPalette;
$('palette-hint').onclick = openPalette;

// keyboard shortcuts
let gPressed = 0;
document.addEventListener('keydown', e => {
  if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') { e.preventDefault(); palette ? palette.close() : openPalette(); return; }
  const typing = /INPUT|TEXTAREA|SELECT/.test(document.activeElement?.tagName) || e.ctrlKey || e.metaKey || e.altKey;
  if (typing || palette) return;
  const k = e.key.toLowerCase();
  if (gPressed && Date.now() - gPressed < 900) {
    gPressed = 0;
    if (k === 'd') location.hash = '#/dashboard'; else if (k === 'b') location.hash = '#/benchmarks'; else if (k === 'r') location.hash = '#/runs';
    return;
  }
  if (k === 'g') gPressed = Date.now();
  else if (k === 'n') location.hash = '#/new';
  else if (k === 't') cycleTheme();
});

// ------------------------------------------------------------------ live backend status
const pill = $('status-pill'), txt = $('status-text');
async function status() {
  try {
    const h = await api.get('/api/health');
    const busy = h.queue.running || tracker.active().length;
    pill.className = `status-pill ${busy ? 'busy' : 'ok'}`;
    txt.textContent = busy ? `Processing${h.queue.queued ? ` · ${h.queue.queued} queued` : ''}` : 'Engine online';
    $('engine-meta').textContent = h.engine_built ? 'C11 · OpenMP · online' : 'engine not built';
  } catch {
    pill.className = 'status-pill bad'; txt.textContent = 'Backend offline';
    $('engine-meta').textContent = 'offline';
  }
}
status(); setInterval(status, 3000);
document.addEventListener('activity', e => {
  const b = document.querySelector('[data-run-badge]');
  if (b) { b.hidden = !e.detail; b.textContent = e.detail; }
  status();
});
document.addEventListener('jobs-changed', () => {
  const [, name] = location.hash.split('/');
  if (name === 'dashboard' || name === 'runs' || !name) route();
});
