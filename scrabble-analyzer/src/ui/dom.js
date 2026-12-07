const SVGNS = 'http://www.w3.org/2000/svg';
export function h(tag, props, ...kids) {
  const el = tag === 'svg' || props?.__svg ? document.createElementNS(SVGNS, tag) : document.createElement(tag);
  for (const [k, v] of Object.entries(props || {})) {
    if (k === '__svg' || v === undefined || v === null || v === false) continue;
    if (k === 'class') el.setAttribute('class', v);
    else if (k === 'style' && typeof v === 'object') Object.assign(el.style, v);
    else if (k.startsWith('on') && typeof v === 'function') el.addEventListener(k.slice(2).toLowerCase(), v);
    else if (k === 'html') el.innerHTML = v;
    else if (k === 'value') el.value = v;
    else if (v === true) el.setAttribute(k, '');
    else el.setAttribute(k, v);
  }
  const add = (c) => { if (c === null || c === undefined || c === false) return; if (Array.isArray(c)) c.forEach(add); else el.append(c.nodeType ? c : document.createTextNode(String(c))); };
  kids.forEach(add);
  return el;
}
export const s = (tag, props, ...kids) => h(tag, { ...props, __svg: true }, ...kids);
export function clear(el) { while (el.firstChild) el.removeChild(el.firstChild); return el; }
export function download(name, text, type = 'application/json') {
  const a = h('a', { href: URL.createObjectURL(new Blob([text], { type })), download: name }); document.body.append(a); a.click(); a.remove();
}
export const fmt = (x, d = 1) => (x === null || x === undefined ? '–' : (Math.round(x * 10 ** d) / 10 ** d).toFixed(d));
export const signed = (x, d = 1) => (x === null || x === undefined ? '–' : (x > 0 ? '+' : '') + fmt(x, d));
