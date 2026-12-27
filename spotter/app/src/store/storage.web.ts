import type { Doc, DocStorage } from './docs';
const DOC = 'spotter:doc:', META = 'spotter:meta:';
const keys = (p: string) => Object.keys(localStorage).filter((k) => k.startsWith(p));
class WebStorage implements DocStorage {
  async init() {}
  async all() { return keys(DOC).map((k) => JSON.parse(localStorage.getItem(k)!) as Doc); }
  async put(docs: Doc[]) { for (const d of docs) localStorage.setItem(`${DOC}${d.collection}/${d.id}`, JSON.stringify(d)); }
  async getMeta(k: string) { return localStorage.getItem(META + k); }
  async setMeta(k: string, v: string | null) { if (v === null) localStorage.removeItem(META + k); else localStorage.setItem(META + k, v); }
  async clear() { for (const k of [...keys(DOC), ...keys(META)]) localStorage.removeItem(k); }
}
export const storage: DocStorage = new WebStorage();
