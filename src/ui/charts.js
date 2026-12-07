import { h, s } from './dom.js';

const esc = (t) => String(t).replace(/[&<>]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;' }[c]));

function tooltipBox(wrap) {
  const tip = h('div', { class: 'ctip', role: 'status', hidden: true }); wrap.append(tip);
  return {
    show(html, clientX, clientY) {
      tip.innerHTML = html; tip.hidden = false;
      const r = wrap.getBoundingClientRect(); const w = tip.offsetWidth, hh = tip.offsetHeight;
      let x = clientX - r.left + 14, y = clientY - r.top - hh - 10;
      if (x + w > r.width) x = clientX - r.left - w - 14;
      if (x < 0) x = 4; if (y < 0) y = clientY - r.top + 14;
      tip.style.left = `${x}px`; tip.style.top = `${y}px`;
    },
    hide() { tip.hidden = true; },
  };
}

/**
 * Responsive SVG line chart with a hover crosshair + tooltip and a legend.
 * series: [{name,color,points:[{x,y,label?,tip?:string[]}]}]  (tip = extra tooltip lines for that point)
 */
export function lineChart({ series, width = 640, height = 220, yLabel = '', zero = true, onPick, xTicks = 8, area = false, unit = '', xName = 'Turn', legend = series.length > 1 }) {
  const m = { l: 44, r: 12, t: 12, b: 26 };
  const pts = series.flatMap(S => S.points).filter(p => p.y !== null && p.y !== undefined);
  const wrap = h('div', { class: 'chartwrap' });
  const svg = s('svg', { viewBox: `0 0 ${width} ${height}`, class: 'chart', role: 'img', 'aria-label': yLabel });
  wrap.append(svg);
  if (!pts.length) { svg.append(s('text', { x: width / 2, y: height / 2, class: 'ctext', 'text-anchor': 'middle' }, 'No data')); return wrap; }
  let x0 = Math.min(...pts.map(p => p.x)), x1 = Math.max(...pts.map(p => p.x)); if (x0 === x1) x1 = x0 + 1;
  let y0 = Math.min(...pts.map(p => p.y)), y1 = Math.max(...pts.map(p => p.y));
  if (zero) { y0 = Math.min(y0, 0); y1 = Math.max(y1, 0); }
  if (y0 === y1) y1 = y0 + 1;
  const pad = (y1 - y0) * 0.08; y0 -= zero && y0 === 0 ? 0 : pad; y1 += pad;
  const X = (x) => m.l + (x - x0) / (x1 - x0) * (width - m.l - m.r);
  const Y = (y) => m.t + (1 - (y - y0) / (y1 - y0)) * (height - m.t - m.b);
  for (let i = 0; i <= 4; i++) {
    const v = y0 + (y1 - y0) * i / 4, y = Y(v);
    svg.append(s('line', { x1: m.l, x2: width - m.r, y1: y, y2: y, class: 'grid' }));
    svg.append(s('text', { x: m.l - 6, y: y + 4, class: 'ctext', 'text-anchor': 'end' }, Math.abs(v) >= 10 ? Math.round(v) : v.toFixed(1)));
  }
  if (zero && y0 < 0 && y1 > 0) svg.append(s('line', { x1: m.l, x2: width - m.r, y1: Y(0), y2: Y(0), class: 'zero' }));
  const step = Math.max(1, Math.ceil((x1 - x0) / xTicks));
  for (let x = Math.ceil(x0); x <= x1; x += step) svg.append(s('text', { x: X(x), y: height - 8, class: 'ctext', 'text-anchor': 'middle' }, String(x + 1)));
  for (const S of series) {
    const P = S.points.filter(p => p.y !== null && p.y !== undefined); if (!P.length) continue;
    const d = P.map((p, i) => `${i ? 'L' : 'M'}${X(p.x).toFixed(1)},${Y(p.y).toFixed(1)}`).join('');
    if (area) svg.append(s('path', { d: `${d}L${X(P[P.length - 1].x)},${Y(0)}L${X(P[0].x)},${Y(0)}Z`, fill: S.color, opacity: 0.12 }));
    svg.append(s('path', { d, class: 'cline', stroke: S.color }));
    for (const p of P) svg.append(s('circle', { cx: X(p.x), cy: Y(p.y), r: 3, fill: S.color, class: 'cdot' }));
  }
  // hover layer
  const cross = s('line', { y1: m.t, y2: height - m.b, class: 'xhair', visibility: 'hidden' });
  const marks = series.map(S => s('circle', { r: 5.5, fill: S.color, class: 'hdot', visibility: 'hidden' }));
  svg.append(cross, ...marks);
  const hit = s('rect', { x: m.l, y: m.t, width: width - m.l - m.r, height: height - m.t - m.b, fill: 'transparent', class: 'hit' });
  svg.append(hit);
  const tb = tooltipBox(wrap);
  const nearest = (clientX) => {
    const r = svg.getBoundingClientRect(); const vx = (clientX - r.left) / r.width * width;
    const xv = x0 + (vx - m.l) / (width - m.l - m.r) * (x1 - x0);
    let best = null; for (const p of pts) if (best === null || Math.abs(p.x - xv) < Math.abs(best - xv)) best = p.x;
    return best;
  };
  const move = (e) => {
    const x = nearest(e.clientX); if (x === null) return;
    cross.setAttribute('x1', X(x)); cross.setAttribute('x2', X(x)); cross.setAttribute('visibility', 'visible');
    const rows = [];
    series.forEach((S, i) => {
      const p = S.points.find(q => q.x === x && q.y !== null && q.y !== undefined);
      if (!p) { marks[i].setAttribute('visibility', 'hidden'); return; }
      marks[i].setAttribute('cx', X(x)); marks[i].setAttribute('cy', Y(p.y)); marks[i].setAttribute('visibility', 'visible');
      rows.push(`<div class="trow"><i style="background:${S.color}"></i><b>${esc(S.name)}</b>: ${esc(p.label ?? `${Math.round(p.y * 10) / 10}${unit}`)}</div>` + (p.tip || []).map(t => `<div class="tsub">${esc(t)}</div>`).join(''));
    });
    tb.show(`<div class="thead">${esc(xName)} ${x + 1}</div>${rows.join('')}${onPick ? '<div class="tsub">Click to open this turn</div>' : ''}`, e.clientX, e.clientY);
  };
  const leave = () => { cross.setAttribute('visibility', 'hidden'); marks.forEach(k => k.setAttribute('visibility', 'hidden')); tb.hide(); };
  hit.addEventListener('pointermove', move); hit.addEventListener('pointerleave', leave);
  if (onPick) { hit.style.cursor = 'pointer'; hit.addEventListener('click', (e) => { const x = nearest(e.clientX); if (x !== null) onPick(x); }); }
  if (legend) wrap.append(h('div', { class: 'legend' }, ...series.map(S => h('span', { class: 'lg' }, h('i', { style: { background: S.color } }), S.name))));
  return wrap;
}

/** Stacked horizontal bars with percentage labels and a hover tooltip. rows:[{label, parts:[{name,value,color,desc?}]}] */
export function stackedBars({ rows, width = 640, rowH = 34 }) {
  const height = rows.length * rowH + 10, lw = 110;
  const wrap = h('div', { class: 'chartwrap' });
  const svg = s('svg', { viewBox: `0 0 ${width} ${height}`, class: 'chart', role: 'img', 'aria-label': 'Move quality distribution' });
  wrap.append(svg); const tb = tooltipBox(wrap);
  rows.forEach((row, i) => {
    const total = row.parts.reduce((a, p) => a + p.value, 0) || 1; let x = lw;
    svg.append(s('text', { x: lw - 8, y: i * rowH + 22, class: 'ctext', 'text-anchor': 'end' }, row.label));
    for (const p of row.parts) {
      if (!p.value) continue;
      const w = (width - lw - 10) * p.value / total, pct = Math.round(p.value / total * 100);
      const r = s('rect', { x, y: i * rowH + 6, width: w, height: 22, fill: p.color, rx: 3, class: 'bar' });
      r.addEventListener('pointermove', (e) => tb.show(`<div class="thead">${esc(row.label)}</div><div class="trow"><i style="background:${p.color}"></i><b>${esc(p.name)}</b>: ${p.value} move${p.value === 1 ? '' : 's'} (${pct}%)</div>${p.desc ? `<div class="tsub">${esc(p.desc)}</div>` : ''}`, e.clientX, e.clientY));
      r.addEventListener('pointerleave', () => tb.hide());
      svg.append(r);
      if (w > 30) svg.append(s('text', { x: x + w / 2, y: i * rowH + 21, class: 'bartext', 'text-anchor': 'middle', 'pointer-events': 'none' }, `${p.value}`));
      x += w;
    }
  });
  return wrap;
}
