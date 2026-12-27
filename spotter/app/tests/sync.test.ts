import { describe, expect, it } from 'vitest';
import { MemoryStorage, type Doc } from '../src/store/docs';
import { syncOnce, type Remote, type RemoteDoc } from '../src/store/sync';

/** Mirrors sync_push/pull semantics, which database.test.ts verifies against real Postgres. */
class Server implements Remote {
  rows = new Map<string, RemoteDoc>(); seq = 0; onPush?: () => void; failNext = false;
  async push(docs: any[]) {
    if (this.failNext) { this.failNext = false; throw new Error('network'); }
    this.onPush?.();
    return docs.map((d) => { const k = `${d.collection}/${d.id}`; const cur = this.rows.get(k); const accepted = !cur || d.updated_at >= cur.updated_at; if (accepted) this.rows.set(k, { ...d, data: d.deleted ? {} : d.data, seq: ++this.seq }); return { collection: d.collection, id: d.id, accepted, updated_at: d.updated_at }; });
  }
  async pull(after: number, limit: number) { return [...this.rows.values()].filter((r) => r.seq > after).sort((a, b) => a.seq - b.seq).slice(0, limit); }
}
class Phone {
  storage = new MemoryStorage(); docs = new Map<string, Doc>(); t: number;
  constructor(public server: Server, public user = 'u', start = 1000) { this.t = start; }
  edit(id: string, data: any, collection: Doc['collection'] = 'workout', deleted = false) { const d = { collection, id, data, updatedAt: ++this.t, deleted, dirty: true }; this.docs.set(`${collection}/${id}`, d); return this.storage.put([d]); }
  async sync() { const r = await syncOnce(this.storage, this.server, this.user, () => [...this.docs.values()]); for (const d of r.changed) { const live = this.docs.get(`${d.collection}/${d.id}`); if (!(live?.dirty && live.updatedAt > d.updatedAt && !['profile', 'plan'].includes(d.collection))) this.docs.set(`${d.collection}/${d.id}`, d); } return r; }
  get(id: string, c = 'workout') { return this.docs.get(`${c}/${id}`)?.data as any; }
  dirty() { return [...this.docs.values()].filter((d) => d.dirty).length; }
}

describe('sync', () => {
  it('converges two phones, including deletes', async () => {
    const s = new Server(), a = new Phone(s), b = new Phone(s, 'u', 2000);
    await a.edit('1', { v: 'a' }); await a.sync(); await b.sync(); expect(b.get('1')).toEqual({ v: 'a' });
    await b.edit('1', { v: 'b' }); await b.sync(); await a.sync(); expect(a.get('1')).toEqual({ v: 'b' });
    await b.edit('1', {}, 'workout', true); await b.sync(); await a.sync(); expect(a.docs.get('workout/1')!.deleted).toBe(true); expect(a.dirty() + b.dirty()).toBe(0);
  });
  it('keeps offline work through a failed push', async () => {
    const s = new Server(), a = new Phone(s); await a.edit('1', { v: 1 }); s.failNext = true;
    await expect(a.sync()).rejects.toThrow(); expect(a.dirty()).toBe(1); await a.sync(); expect(a.dirty()).toBe(0); expect(s.rows.size).toBe(1);
  });
  it('does not lose an edit made mid-sync', async () => {
    const s = new Server(), a = new Phone(s); await a.edit('1', { v: 1 }); s.onPush = () => { s.onPush = undefined; void a.edit('1', { v: 2 }); };
    await a.sync(); expect(a.get('1')).toEqual({ v: 2 }); expect(a.dirty()).toBe(1); await a.sync(); expect((s.rows.get('workout/1') as any).data).toEqual({ v: 2 });
  });
  it('new phone: account profile wins, local workouts are kept', async () => {
    const s = new Server(), old = new Phone(s); await old.edit('me', { goal: 'strength' }, 'profile'); await old.edit('w1', { v: 1 }); await old.sync();
    const n = new Phone(s, 'u', 999999); await n.edit('me', { goal: 'fresh' }, 'profile'); await n.edit('w2', { v: 2 }); await n.sync();
    expect(n.get('me', 'profile')).toEqual({ goal: 'strength' }); expect((s.rows.get('profile/me') as any).data).toEqual({ goal: 'strength' }); expect(n.get('w1')).toEqual({ v: 1 }); expect(s.rows.has('workout/w2')).toBe(true); expect(n.dirty()).toBe(0);
  });
  it('pages through large histories', async () => { const s = new Server(), a = new Phone(s), b = new Phone(s); for (let i = 0; i < 950; i++) await a.edit(`w${i}`, { i }); await a.sync(); await b.sync(); expect(b.docs.size).toBe(950); });
  it('settles a stale edit in favour of the newer one', async () => { const s = new Server(), a = new Phone(s, 'u', 5000), b = new Phone(s, 'u', 100); await a.edit('1', { v: 'new' }); await a.sync(); await b.edit('1', { v: 'old' }); await b.sync(); expect(b.get('1')).toEqual({ v: 'new' }); expect(b.dirty()).toBe(0); });
});
