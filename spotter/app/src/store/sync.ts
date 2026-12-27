import type { Doc, DocStorage } from './docs';

export interface RemoteDoc { collection: Doc['collection']; id: string; data: unknown; updated_at: number; deleted: boolean; seq: number }
export interface Remote {
  push(docs: { collection: string; id: string; data: unknown; updated_at: number; deleted: boolean }[]): Promise<{ collection: string; id: string; accepted: boolean; updated_at: number }[]>;
  pull(afterSeq: number, limit: number): Promise<RemoteDoc[]>;
}
const PAGE = 200;
const key = (d: { collection: string; id: string }) => `${d.collection}/${d.id}`;

/**
 * Two-way sync, last edit wins per document. `current` returns live documents so edits
 * made while a request is in flight are never overwritten or wrongly marked as synced.
 * Returns the documents that changed locally.
 */
export async function syncOnce(storage: DocStorage, remote: Remote, userId: string, current: () => Doc[]): Promise<{ changed: Doc[]; pushed: number }> {
  const linked = await storage.getMeta('userId');
  const firstLink = linked !== userId;
  const changed: Doc[] = [];
  const live = () => new Map(current().map((d) => [key(d), d]));

  const pull = async () => {
    let cursor = firstLink && !(await storage.getMeta('linking')) ? 0 : Number((await storage.getMeta('cursor')) ?? 0);
    if (firstLink) await storage.setMeta('linking', '1');
    for (;;) {
      const page = await remote.pull(cursor, PAGE);
      const mine = live();
      const apply: Doc[] = [];
      for (const r of page) {
        const local = mine.get(key(r));
        // Signing in on a new phone: the profile and plan already in the account beat the ones just created here.
        const accountWins = firstLink && (r.collection === 'profile' || r.collection === 'plan');
        if (local?.dirty && !accountWins && local.updatedAt > r.updated_at) continue;
        if (local && !local.dirty && local.updatedAt === r.updated_at) continue;
        apply.push({ collection: r.collection, id: r.id, data: r.data, updatedAt: Number(r.updated_at), deleted: r.deleted, dirty: false });
      }
      await storage.put(apply);
      changed.push(...apply);
      if (page.length) { cursor = Number(page[page.length - 1]!.seq); await storage.setMeta('cursor', String(cursor)); }
      if (page.length < PAGE) return;
    }
  };

  await pull();
  if (firstLink) { await storage.setMeta('userId', userId); await storage.setMeta('linking', null); }

  const applied = new Map(changed.map((d) => [key(d), d]));
  const dirty = current().filter((d) => d.dirty && !(applied.get(key(d)) && applied.get(key(d))!.updatedAt >= d.updatedAt) && !(firstLink && applied.has(key(d)) && (d.collection === 'profile' || d.collection === 'plan')));
  let rejected = false;
  for (let i = 0; i < dirty.length; i += PAGE) {
    const batch = dirty.slice(i, i + PAGE);
    const res = new Map((await remote.push(batch.map((d) => ({ collection: d.collection, id: d.id, data: d.data, updated_at: d.updatedAt, deleted: d.deleted })))).map((r) => [key(r), r]));
    const mine = live();
    const clean = batch.flatMap((d): Doc[] => {
      const r = res.get(key(d));
      if (r && !r.accepted) rejected = true;
      if (!r?.accepted || mine.get(key(d))?.updatedAt !== d.updatedAt) return [];
      return [{ ...d, updatedAt: Number(r.updated_at), dirty: false }];
    });
    await storage.put(clean);
    changed.push(...clean);
  }
  if (rejected) await pull();
  return { changed, pushed: dirty.length };
}
