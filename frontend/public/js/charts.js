// Dependency-free SVG charts with draw-in animation, hover tooltips and toggleable legends.
// Accessibility: series differ by colour AND point shape, the ideal line is
// dashed and labelled, values are available on hover and in the tables next to each chart.
import { esc } from './core.js';

export const COLORS = ['#0F6E78', '#C2410C', '#1F2A44', '#7A8B2E', '#8E5B9E', '#5E646C'];
const SHAPES = ['circle', 'square', 'triangle', 'diamond', 'circle', 'square'];

function shape(kind, x, y, r, color, cls = '') {
  const a = `fill="${color}" class="pt ${cls}"`;
  if (kind === 'square') return `<rect x="${x - r}" y="${y - r}" width="${2 * r}" height="${2 * r}" rx="1.5" ${a}/>`;
  if (kind === 'triangle') return `<polygon points="${x},${y - r * 1.2} ${x + r * 1.1},${y + r * .8} ${x - r * 1.1},${y + r * .8}" ${a}/>`;
  if (kind === 'diamond') return `<polygon points="${x},${y - r * 1.25} ${x + r * 1.25},${y} ${x},${y + r * 1.25} ${x - r * 1.25},${y}" ${a}/>`;
  return `<circle cx="${x}" cy="${y}" r="${r}" ${a}/>`;
}
function legendIcon(kind, color) {
  return `<svg viewBox="0 0 14 14">${shape(kind, 7, 7, 4.6, color).replace('class="pt ', 'style="stroke:none" class="')}</svg>`;
}
function niceMax(v) {
  const p = Math.pow(10, Math.floor(Math.log10(v || 1))), n = v / p;
  return (n <= 1 ? 1 : n <= 2 ? 2 : n <= 2.5 ? 2.5 : n <= 5 ? 5 : 10) * p;
}

/** series: [{name, points:[{x, y, ...extra}]}] */
export function lineChart(host, { series, xTicks, xLabel = 'Threads', yLabel = '', ideal = false, yFmt = v => v.toFixed(2),
  yMax, tip, height = 300, refY, refLabel, xMarker } = {}) {
  const W = Math.max(280, Math.round(host.clientWidth || 760)), H = height, m = { l: 52, r: 18, t: 14, b: 44 };
  const iw = W - m.l - m.r, ih = H - m.t - m.b;
  const xs = xTicks || [...new Set(series.flatMap(s => s.points.map(p => p.x)))].sort((a, b) => a - b);
  const xMin = Math.min(...xs), xMax = Math.max(...xs);
  const allY = series.flatMap(s => s.points.map(p => p.y)).concat(ideal ? [] : [], refY != null ? [refY] : []);
  const top = yMax ?? niceMax(Math.max(...allY, ideal ? Math.min(xMax, Math.max(...allY) * 2.2) : 0) * 1.08);
  const X = x => m.l + (xMax === xMin ? iw / 2 : (x - xMin) / (xMax - xMin) * iw);
  const Y = y => m.t + ih - (y / top) * ih;
  const yt = [0, .25, .5, .75, 1].map(k => k * top);
  const hidden = new Set();

  host.classList.add('chart');
  host.innerHTML = `<svg viewBox="0 0 ${W} ${H}" role="img" aria-label="${esc(yLabel)} chart"></svg><div class="chart-tip"></div><div class="legend"></div>`;
  const svg = host.querySelector('svg'), tipEl = host.querySelector('.chart-tip'), leg = host.querySelector('.legend');

  function render() {
    let g = `<g class="grid">${yt.map(v => `<line x1="${m.l}" x2="${W - m.r}" y1="${Y(v)}" y2="${Y(v)}"/>`).join('')}</g>
      <g class="axis">${yt.map(v => `<text x="${m.l - 10}" y="${Y(v) + 4}" text-anchor="end">${yFmt(v)}</text>`).join('')}
      ${xs.map(x => `<text x="${X(x)}" y="${H - m.b + 20}" text-anchor="middle">${x}</text>`).join('')}</g>
      <text class="axis-title" x="${m.l + iw / 2}" y="${H - 4}" text-anchor="middle">${esc(xLabel)}</text>
      <text class="axis-title" transform="translate(13 ${m.t + ih / 2}) rotate(-90)" text-anchor="middle">${esc(yLabel)}</text>`;
    if (xMarker != null && xMarker >= xMin && xMarker <= xMax)
      g += `<line x1="${X(xMarker)}" x2="${X(xMarker)}" y1="${m.t}" y2="${m.t + ih}" class="marker"/>
            <text x="${X(xMarker) + 6}" y="${m.t + 12}" class="axis-title" style="font-size:10px">${xMarker} hw threads</text>`;
    if (ideal) {
      const x2 = Math.min(xMax, top);
      g += `<path class="ideal" d="M${X(xMin)},${Y(xMin)} L${X(x2)},${Y(x2)}"/>
            <text x="${X(x2) - 6}" y="${Y(x2) + 16}" text-anchor="end" class="axis-title" style="font-size:10.5px;font-family:var(--mono)">ideal S = p</text>`;
    }
    if (refY != null)
      g += `<line x1="${m.l}" x2="${W - m.r}" y1="${Y(refY)}" y2="${Y(refY)}" class="ideal"/>
            <text x="${W - m.r}" y="${Y(refY) - 6}" text-anchor="end" class="axis-title" style="font-size:10.5px">${esc(refLabel || '')}</text>`;
    series.forEach((s, i) => {
      const c = s.color || COLORS[i % COLORS.length], sh = s.shape || SHAPES[i % SHAPES.length];
      const pts = s.points.slice().sort((a, b) => a.x - b.x);
      const d = pts.map((p, k) => `${k ? 'L' : 'M'}${X(p.x).toFixed(1)},${Y(p.y).toFixed(1)}`).join(' ');
      const area = `${d} L${X(pts.at(-1).x)},${Y(0)} L${X(pts[0].x)},${Y(0)} Z`;
      g += `<g class="series${hidden.has(i) ? ' dim' : ''}" data-i="${i}">
        ${series.length === 1 ? `<path class="area" d="${area}" fill="${c}"/>` : ''}
        <path class="line draw" d="${d}" stroke="${c}" style="--len:2000"/>
        ${pts.map((p, k) => `<g class="pop" style="animation-delay:${300 + k * 90}ms;transform-origin:${X(p.x)}px ${Y(p.y)}px">${shape(sh, X(p.x), Y(p.y), 4.6, c)}</g>`).join('')}
      </g>`;
    });
    g += `<line class="hover-line" x1="0" x2="0" y1="${m.t}" y2="${m.t + ih}" opacity="0"/>
          <rect x="${m.l}" y="${m.t}" width="${iw}" height="${ih}" fill="transparent" class="hit"/>`;
    svg.innerHTML = g;
    svg.querySelectorAll('path.line').forEach(p => { const L = p.getTotalLength(); p.style.setProperty('--len', L); });
    const hit = svg.querySelector('.hit'), hl = svg.querySelector('.hover-line');
    hit.onmousemove = e => {
      const r = svg.getBoundingClientRect(), sx = (e.clientX - r.left) / r.width * W;
      const x = xs.reduce((a, b) => Math.abs(X(b) - sx) < Math.abs(X(a) - sx) ? b : a);
      hl.setAttribute('x1', X(x)); hl.setAttribute('x2', X(x)); hl.setAttribute('opacity', 1);
      const rows = series.map((s, i) => ({ s, i, p: s.points.find(p => p.x === x) })).filter(o => o.p && !hidden.has(o.i));
      tipEl.innerHTML = `<div class="sub" style="margin-bottom:6px">${esc(xLabel)}: <b class="mono">${x}</b></div>` + rows.map(o =>
        `<div class="r"><span style="color:${o.s.color || COLORS[o.i % COLORS.length]}">${esc(o.s.name)}</span><b>${tip ? tip(o.p) : yFmt(o.p.y)}</b></div>`).join('');
      tipEl.classList.add('show');
      const px = X(x) / W * r.width, flip = px > r.width * .62;
      tipEl.style.left = `${flip ? px - tipEl.offsetWidth - 14 : px + 14}px`; tipEl.style.top = `${10}px`;
    };
    hit.onmouseleave = () => { tipEl.classList.remove('show'); hl.setAttribute('opacity', 0); };
  }
  render();
  if (series.length > 1) {
    leg.innerHTML = series.map((s, i) => `<button type="button" data-i="${i}" aria-pressed="true">${legendIcon(s.shape || SHAPES[i % SHAPES.length], s.color || COLORS[i % COLORS.length])}${esc(s.name)}</button>`).join('');
    leg.querySelectorAll('button').forEach(b => b.onclick = () => {
      const i = +b.dataset.i; hidden.has(i) ? hidden.delete(i) : hidden.add(i);
      b.classList.toggle('off', hidden.has(i)); b.setAttribute('aria-pressed', !hidden.has(i));
      svg.querySelectorAll('.series').forEach(g => g.classList.toggle('dim', hidden.has(+g.dataset.i)));
    });
  } else leg.remove();
}

/** rows: [{label, value, text}] — animated horizontal bars; best = min (lowerBetter) or max */
export function hbars(host, rows, { lowerBetter = true } = {}) {
  const max = Math.max(...rows.map(r => r.value));
  const best = lowerBetter ? Math.min(...rows.map(r => r.value)) : max;
  host.className = 'hbars';
  host.innerHTML = rows.map(r => `<div class="hbar${r.value === best ? ' best' : ''}">
      <span>${esc(r.label)}</span><div class="track"><div class="fill" data-w="${(r.value / max * 100).toFixed(1)}%"></div></div>
      <span class="v">${esc(r.text)}</span></div>`).join('');
}
