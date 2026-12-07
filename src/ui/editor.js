// Interactive board + rack: click a rack tile, then a square. Click a pending tile to take it back.
import { h, clear } from './dom.js';
import { createBoard, tileEl } from './board-view.js';
import { Board } from '../engine/board.js';

export function pickLetter() {
  return new Promise(resolve => {
    const dlg = h('dialog', { class: 'dlg' }, h('h3', {}, 'Choose a letter for the blank'),
      h('div', { class: 'letters' }, ...[...'ABCDEFGHIJKLMNOPQRSTUVWXYZ'].map(l => h('button', { class: 'btn sm', onClick: () => { dlg.close(); resolve(l); } }, l))),
      h('button', { class: 'btn ghost', onClick: () => { dlg.close(); resolve(null); } }, 'Cancel'));
    document.body.append(dlg); dlg.addEventListener('close', () => { dlg.remove(); resolve(null); }); dlg.showModal();
  });
}

export function createEditor({ onChange = () => {} } = {}) {
  let base = new Board(), rack = [], pending = [], sel = null, hl = [], preview = [], disabled = false;
  const boardCtl = createBoard({ onSquare: (r, c) => onSquare(r, c) });
  const rackEl = h('div', { class: 'rack editable', role: 'group', 'aria-label': 'Rack' });

  async function onSquare(r, c) {
    if (disabled) return;
    const k = pending.findIndex(p => p.r === r && p.c === c);
    if (k >= 0) { pending.splice(k, 1); return refresh(true); }
    if (!base.isEmpty(r, c) || sel === null) return;
    const ch = rack[sel]; let letter = ch, blank = false;
    if (ch === '?') { const l = await pickLetter(); if (!l) return; letter = l; blank = true; }
    pending.push({ r, c, ch: letter.charCodeAt(0) - 64, blank, idx: sel }); sel = null; refresh(true);
  }
  function drawRack() {
    clear(rackEl);
    rack.forEach((ch, i) => {
      const used = pending.some(p => p.idx === i);
      const el = tileEl(ch, { used }); el.setAttribute('role', 'button'); el.tabIndex = 0;
      if (sel === i) el.classList.add('sel');
      const pick = () => { if (disabled || used) return; sel = sel === i ? null : i; drawRack(); };
      el.addEventListener('click', pick); el.addEventListener('keydown', (e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); pick(); } });
      rackEl.append(el);
    });
  }
  function refresh(changed) {
    boardCtl.update({ board: base, highlight: hl, ghost: preview.length ? preview : pending });
    drawRack(); if (changed) onChange();
  }
  const api = {
    boardEl: boardCtl.el, rackEl,
    setBase(b, highlight = []) { base = b; hl = highlight; pending = pending.filter(p => base.isEmpty(p.r, p.c)); refresh(); },
    setRack(str) { rack = [...str.toUpperCase()].filter(ch => /[A-Z?]/.test(ch)); pending = []; sel = null; preview = []; refresh(true); },
    setDisabled(d) { disabled = d; rackEl.classList.toggle('disabled', d); },
    setPreview(placed) { preview = placed || []; boardCtl.update({ board: base, highlight: hl, ghost: preview.length ? preview : pending }); },
    recall() { pending = []; sel = null; preview = []; refresh(true); },
    shuffle() { const used = new Set(pending.map(p => p.idx)); const free = rack.map((c, i) => i).filter(i => !used.has(i)); if (pending.length) return; for (let i = rack.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [rack[i], rack[j]] = [rack[j], rack[i]]; } sel = null; drawRack(); },
    placed() { return pending.map(({ r, c, ch, blank }) => ({ r, c, ch, blank })); },
    pendingCount: () => pending.length,
    get rack() { return rack.join(''); },
  };
  refresh();
  return api;
}
