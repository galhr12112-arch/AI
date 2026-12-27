export type Collection = 'profile' | 'gym' | 'plan' | 'workout' | 'checkin' | 'usage';
export interface Doc<T = unknown> { collection: Collection; id: string; data: T; updatedAt: number; deleted: boolean; dirty: boolean }

/** Durable on-device storage. SQLite on phones, localStorage in the web build. */
export interface DocStorage {
  init(): Promise<void>;
  all(): Promise<Doc[]>;
  put(docs: Doc[]): Promise<void>;
  getMeta(key: string): Promise<string | null>;
  setMeta(key: string, value: string | null): Promise<void>;
  clear(): Promise<void>;
}

export class MemoryStorage implements DocStorage {
  docs = new Map<string, Doc>(); meta = new Map<string, string>();
  async init() {}
  async all() { return structuredClone([...this.docs.values()]); }
  async put(docs: Doc[]) { for (const d of docs) this.docs.set(`${d.collection}/${d.id}`, structuredClone(d)); }
  async getMeta(k: string) { return this.meta.get(k) ?? null; }
  async setMeta(k: string, v: string | null) { if (v === null) this.meta.delete(k); else this.meta.set(k, v); }
  async clear() { this.docs.clear(); this.meta.clear(); }
}
