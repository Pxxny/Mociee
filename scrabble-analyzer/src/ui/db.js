// IndexedDB persistence (games + prefs) with an in-memory fallback if IndexedDB is unavailable.
const DB = 'scrabble-analyzer', VER = 1;
let dbp = null; const mem = { games: new Map(), prefs: new Map() };
function open() {
  if (dbp) return dbp;
  dbp = new Promise((resolve, reject) => {
    if (typeof indexedDB === 'undefined') return reject(new Error('no indexedDB'));
    const rq = indexedDB.open(DB, VER);
    rq.onupgradeneeded = () => { const d = rq.result; d.createObjectStore('games', { keyPath: 'id' }); d.createObjectStore('prefs'); };
    rq.onsuccess = () => resolve(rq.result); rq.onerror = () => reject(rq.error);
  }).catch(() => null);
  return dbp;
}
async function tx(store, mode, fn) {
  const db = await open(); if (!db) return null;
  return new Promise((resolve, reject) => { const t = db.transaction(store, mode); const rq = fn(t.objectStore(store)); t.oncomplete = () => resolve(rq && rq.result); t.onerror = () => reject(t.error); });
}
export const storageKind = async () => ((await open()) ? 'IndexedDB' : 'memory (IndexedDB unavailable)');
export async function saveGame(rec) { if (!(await open())) { mem.games.set(rec.id, rec); return rec; } await tx('games', 'readwrite', s => s.put(rec)); return rec; }
export async function listGames() { if (!(await open())) return [...mem.games.values()]; return (await tx('games', 'readonly', s => s.getAll())) || []; }
export async function getGame(id) { if (!(await open())) return mem.games.get(id); return tx('games', 'readonly', s => s.get(id)); }
export async function deleteGame(id) { if (!(await open())) { mem.games.delete(id); return; } await tx('games', 'readwrite', s => s.delete(id)); }
export async function setPref(k, v) { if (!(await open())) { mem.prefs.set(k, v); return; } await tx('prefs', 'readwrite', s => s.put(v, k)); }
export async function getPref(k) { if (!(await open())) return mem.prefs.get(k); return tx('prefs', 'readonly', s => s.get(k)); }
export async function delPref(k) { if (!(await open())) { mem.prefs.delete(k); return; } await tx('prefs', 'readwrite', s => s.delete(k)); }
