import { s } from './dom.js';

/** Generic responsive SVG line chart. series: [{name,color,points:[{x,y,label?}]}] */
export function lineChart({ series, width = 640, height = 220, yLabel = '', zero = true, onPick, xTicks = 8, area = false }) {
  const m = { l: 44, r: 12, t: 12, b: 26 };
  const pts = series.flatMap(S => S.points).filter(p => p.y !== null && p.y !== undefined);
  const svg = s('svg', { viewBox: `0 0 ${width} ${height}`, class: 'chart', role: 'img', 'aria-label': yLabel });
  if (!pts.length) { svg.append(s('text', { x: width / 2, y: height / 2, class: 'ctext', 'text-anchor': 'middle' }, 'ไม่มีข้อมูล')); return svg; }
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
    for (const p of P) {
      const c = s('circle', { cx: X(p.x), cy: Y(p.y), r: 3.2, fill: S.color, class: 'cdot' }, s('title', {}, `${S.name} · Turn ${p.x + 1}: ${p.label ?? p.y}`));
      if (onPick) { c.style.cursor = 'pointer'; c.addEventListener('click', () => onPick(p.x)); }
      svg.append(c);
    }
  }
  return svg;
}

/** Stacked horizontal bars. rows:[{label, parts:[{name,value,color}]}] */
export function stackedBars({ rows, width = 640, rowH = 34 }) {
  const height = rows.length * rowH + 10, lw = 110;
  const svg = s('svg', { viewBox: `0 0 ${width} ${height}`, class: 'chart', role: 'img', 'aria-label': 'Move quality distribution' });
  rows.forEach((row, i) => {
    const total = row.parts.reduce((a, p) => a + p.value, 0) || 1; let x = lw;
    svg.append(s('text', { x: lw - 8, y: i * rowH + 22, class: 'ctext', 'text-anchor': 'end' }, row.label));
    for (const p of row.parts) {
      if (!p.value) continue;
      const w = (width - lw - 10) * p.value / total;
      svg.append(s('rect', { x, y: i * rowH + 6, width: w, height: 22, fill: p.color, rx: 3 }, s('title', {}, `${p.name}: ${p.value}`)));
      if (w > 18) svg.append(s('text', { x: x + w / 2, y: i * rowH + 21, class: 'bartext', 'text-anchor': 'middle' }, String(p.value)));
      x += w;
    }
  });
  return svg;
}
