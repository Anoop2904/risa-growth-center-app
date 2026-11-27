// Persistence. Edits (campaigns, tasks, targets, daily rows, rules, plan) live in an "overlay".
// Three layers, used in this order:
// 1. Claude artifact store: when the app runs as a Claude artifact and the viewer can write, the overlay is saved
//    to the viewer's private document (data/users/<id>/overlay), so it follows them across devices.
// 2. Shared Vercel store: if the Vercel deployment has an Upstash/Vercel KV store, /api/state keeps one overlay for everyone.
// 3. This browser: IndexedDB, falling back to localStorage. Always written, so a reload never loses work.
// An imported workbook replaces the original dataset in this browser only (it is too large for the stores above).
import { emptyOverlay } from './engine.js';

const DB = 'campusfest-growth', STORE = 'kv';
function idb() {
  return new Promise((res, rej) => {
    if (!('indexedDB' in window)) return rej(new Error('no idb'));
    const r = indexedDB.open(DB, 1);
    r.onupgradeneeded = () => r.result.createObjectStore(STORE);
    r.onsuccess = () => res(r.result); r.onerror = () => rej(r.error);
  });
}
async function idbGet(k) { const db = await idb(); return new Promise((res, rej) => { const t = db.transaction(STORE).objectStore(STORE).get(k); t.onsuccess = () => res(t.result); t.onerror = () => rej(t.error); }); }
async function idbSet(k, v) { const db = await idb(); return new Promise((res, rej) => { const t = db.transaction(STORE, 'readwrite').objectStore(STORE).put(v, k); t.onsuccess = () => res(); t.onerror = () => rej(t.error); }); }
async function idbDel(k) { const db = await idb(); return new Promise((res, rej) => { const t = db.transaction(STORE, 'readwrite').objectStore(STORE).delete(k); t.onsuccess = () => res(); t.onerror = () => rej(t.error); }); }

async function localGet(k) { try { return await idbGet(k); } catch { try { const v = localStorage.getItem(DB + ':' + k); return v ? JSON.parse(v) : undefined; } catch { return undefined; } } }
async function localSet(k, v) { try { await idbSet(k, v); } catch { try { localStorage.setItem(DB + ':' + k, JSON.stringify(v)); } catch {} } }
async function localDel(k) { try { await idbDel(k); } catch {} try { localStorage.removeItem(DB + ':' + k); } catch {} }

const withTimeout = (p, ms) => Promise.race([p, new Promise(res => setTimeout(() => res(null), ms))]);

async function claudeDoc() {
  if (!window.claude || typeof window.claude.use !== 'function') return null;
  try {
    const [db, user] = await withTimeout(Promise.all([window.claude.use('db'), window.claude.use('user')]), 12000) || [];
    if (!db || !user) return null;
    const id = await user.id();
    if (!id) return null;
    return db.doc(`data/users/${id}/overlay`);
  } catch { return null; }
}

export const store = {
  shared: false, cloud: false, _doc: null,
  async init() {
    this._doc = await claudeDoc();
    this.cloud = !!this._doc;
    if (window.claude) return; // inside Claude there is no /api/state
    try {
      const r = await fetch('/api/state', { cache: 'no-store' });
      if (r.ok) { const j = await r.json(); if (j.enabled) { this.shared = true; return; } }
    } catch {}
    this.shared = false;
  },
  async loadOverlay() {
    let ov;
    if (this.cloud) {
      try { const s = await this._doc.get(); if (s.exists) { const d = s.data(); ov = typeof d.overlay === 'string' ? JSON.parse(d.overlay) : undefined; } } catch { this.cloud = false; }
    }
    if (!ov && this.shared) { try { const j = await (await fetch('/api/state', { cache: 'no-store' })).json(); ov = j.overlay; } catch {} }
    if (!ov) ov = await localGet('overlay');
    return normalize(ov);
  },
  _timer: null, _writing: Promise.resolve(),
  saveOverlay(ov) {
    clearTimeout(this._timer);
    return new Promise(res => {
      this._timer = setTimeout(async () => {
        await localSet('overlay', ov);
        if (this.cloud) {
          const body = { overlay: JSON.stringify(ov), saved_at: new Date().toISOString() };
          this._writing = this._writing.then(() => this._doc.set(body)).catch(() => { this.cloud = false; window.growthApp?.onStoreChange?.(); });
          await this._writing;
        }
        if (this.shared) { try { await fetch('/api/state', { method: 'PUT', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ overlay: ov }) }); } catch {} }
        res();
      }, 250);
    });
  },
  async resetOverlay() {
    await localDel('overlay');
    if (this.cloud) { try { await this._doc.delete(); } catch {} }
    if (this.shared) { try { await fetch('/api/state', { method: 'DELETE' }); } catch {} }
  },
  label() {
    if (this.cloud) return 'Changes are saved to your account in this app (and in this browser).';
    if (this.shared) return 'Changes are saved for everyone (shared store).';
    return 'Changes are saved in this browser.';
  },
  async loadImported() { return await localGet('imported'); },
  async saveImported(raw) { await localSet('imported', raw); },
  async clearImported() { await localDel('imported'); },
};

function normalize(ov) {
  const base = emptyOverlay();
  if (!ov || typeof ov !== 'object') return base;
  return { ...base, ...ov, rules: { ...base.rules, ...(ov.rules || {}) } };
}
