import { DEFAULT_SETTINGS } from '../engine/constants.js';
const KEY = 'sa.settings.v1';
let settings = structuredClone(DEFAULT_SETTINGS);
try { const raw = localStorage.getItem(KEY); if (raw) { const p = JSON.parse(raw); settings = { ...settings, ...p, thresholds: { ...settings.thresholds, ...(p.thresholds || {}) } }; } } catch { /* storage unavailable: keep defaults */ }
const subs = new Set();
export const getSettings = () => settings;
export function setSettings(patch) {
  settings = { ...settings, ...patch, thresholds: { ...settings.thresholds, ...(patch.thresholds || {}) } };
  try { localStorage.setItem(KEY, JSON.stringify(settings)); } catch { /* ignore */ }
  applyTheme(); subs.forEach(f => f(settings));
}
export const subscribe = (f) => { subs.add(f); return () => subs.delete(f); };
export function applyTheme() { document.documentElement.setAttribute('data-theme', settings.theme === 'light' ? 'light' : 'dark'); }

export const CLASS_INFO = {
  Best: { label: 'Best Move', th: 'Best', sym: '★', css: 'best' },
  Excellent: { label: 'Excellent', th: 'Excellent', sym: '!', css: 'excellent' },
  Good: { label: 'Good', th: 'Good', sym: '✓', css: 'good' },
  Inaccuracy: { label: 'Inaccuracy', th: 'Slightly inaccurate', sym: '?!', css: 'inaccuracy' },
  Mistake: { label: 'Mistake', th: 'Mistake', sym: '?', css: 'mistake' },
  Blunder: { label: 'Blunder', th: 'Blunder', sym: '??', css: 'blunder' },
};

let toastEl = null;
export function toast(msg, kind = 'info') {
  if (!toastEl) { toastEl = document.createElement('div'); toastEl.className = 'toasts'; document.body.append(toastEl); }
  const t = document.createElement('div'); t.className = `toast ${kind}`; t.textContent = msg; toastEl.append(t);
  setTimeout(() => t.remove(), kind === 'error' ? 8000 : 3500);
}
