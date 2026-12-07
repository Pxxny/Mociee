import { h, clear } from './dom.js';
import { applyTheme, subscribe, getSettings, setSettings } from './store.js';
import * as analyze from './analyze.js';
import * as pages from './pages.js';
import * as engine from './engine-client.js';
import * as play from './play.js';

applyTheme();
const ROUTES = { home: ['Home', pages.home], play: ['Play vs Bot', null], analyze: ['Analyze', null], history: ['Game History', pages.history], stats: ['Statistics', pages.stats], settings: ['Settings', pages.settings] };
const app = document.getElementById('app');
let current = null;

function shell() {
  const route = (location.hash.replace(/^#\//, '') || 'home').split('?')[0];
  clear(app);
  const nav = h('nav', { class: 'nav' }, h('a', { class: 'brand', href: '#/home' }, h('span', { class: 'logo' }, 'S'), 'Scrabble Analyzer'),
    h('div', { class: 'links' }, ...Object.entries(ROUTES).map(([k, [label]]) => h('a', { href: `#/${k}`, class: route === k ? 'on' : '', 'aria-current': route === k ? 'page' : null }, label))),
    h('button', { class: 'btn icon ghost', title: 'Dark / Light', 'aria-label': 'Toggle theme', onClick: () => setSettings({ theme: getSettings().theme === 'dark' ? 'light' : 'dark' }) }, '◐'));
  const main = h('main', { class: ['analyze', 'play'].includes(route) ? 'wide' : '' });
  app.append(nav, main);
  return { route, main };
}

async function render() {
  if (current === 'analyze') analyze.unmount();
  if (current === 'play') play.unmount();
  const { route, main } = shell(); current = route;
  if (route === 'analyze') analyze.mount(main);
  else if (route === 'play') play.mount(main);
  else { const fn = (ROUTES[route] || ROUTES.home)[1]; await fn(main); }
}
window.addEventListener('hashchange', render);
render();
// pre-load the lexicon in the background so the first analysis starts quickly
engine.loadLexicon(getSettings().lexicon).catch(() => {});
