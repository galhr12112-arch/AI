import { describe, expect, it, vi } from 'vitest';
import { parseSubscriber, safeEqual } from '../../supabase/functions/_shared/entitlement';
import { handleCoach, type Deps, type ModelEvent } from '../../supabase/functions/coach/handler';

const model = (...e: ModelEvent[]) => async function* () { yield* e; };
const deps = (o: Partial<Deps> = {}): Deps => ({ userFromToken: async (t) => (t === 'good' ? { id: 'u' } : null), isPro: async () => true, consume: async () => true, run: model({ type: 'text', text: 'Hi' }, { type: 'stop', reason: 'end_turn' }), log: () => {}, ...o });
const post = (body: unknown, token = 'good') => new Request('https://x/coach', { method: 'POST', headers: { authorization: `Bearer ${token}` }, body: JSON.stringify(body) });
const ok = { messages: [{ role: 'user', content: 'How is my bench?' }], context: {} };
const events = async (r: Response) => (await r.text()).trim().split('\n').map((l) => JSON.parse(l));

describe('coach function', () => {
  it('streams text then done', async () => expect(await events(await handleCoach(post(ok), deps()))).toEqual([{ type: 'text', text: 'Hi' }, { type: 'done' }]));
  it('gates in the right order and never bills a rejected request', async () => {
    const run = vi.fn(); const consume = vi.fn(async () => true);
    expect((await handleCoach(post(ok, 'bad'), deps({ run, consume }))).status).toBe(401);
    expect((await handleCoach(post({ messages: [] }), deps({ run, consume }))).status).toBe(400);
    expect((await handleCoach(post({ ...ok, messages: [{ role: 'user', content: 'x'.repeat(3000) }] }), deps({ run, consume }))).status).toBe(400);
    expect((await handleCoach(post({ ...ok, messages: [{ role: 'system', content: 'x' }] }), deps({ run, consume }))).status).toBe(400);
    expect((await handleCoach(post(ok), deps({ run, consume, isPro: async () => false }))).status).toBe(402);
    expect(consume).not.toHaveBeenCalled();
    expect((await handleCoach(post(ok), deps({ run, consume: async () => false }))).status).toBe(429);
    expect(run).not.toHaveBeenCalled();
  });
  it('validates actions and ignores unfinished tool calls', async () => {
    const act = async (input: unknown, reason = 'tool_use') => (await events(await handleCoach(post(ok), deps({ run: model({ type: 'tool', input }, { type: 'stop', reason }) })))).find((e) => e.type === 'action')?.action;
    expect(await act({ type: 'fit_time', minutes: 25, exercise_id: null })).toEqual({ type: 'fit_time', minutes: 25 });
    expect(await act({ type: 'fit_time', minutes: 9999 })).toBeUndefined();
    expect(await act({ type: 'swap', exercise_id: '../../etc' })).toBeUndefined();
    expect(await act({ type: 'fit_time', minutes: 25 }, 'schema_enforcement_failed')).toBeUndefined();
  });
  it('reports refusals and upstream failures without leaking details', async () => {
    expect((await events(await handleCoach(post(ok), deps({ run: model({ type: 'stop', reason: 'refusal' }) }))))[0].code).toBe('declined');
    const r = await events(await handleCoach(post(ok), deps({ run: async function* () { throw new Error('sk-ant-secret'); } })));
    expect(r[0].code).toBe('upstream'); expect(JSON.stringify(r)).not.toContain('secret');
  });
});
describe('entitlements', () => {
  const s = (pro: object | undefined) => ({ subscriber: { entitlements: pro ? { pro } : {} } });
  it('reads subscription state', () => {
    const now = Date.parse('2026-06-01');
    expect(parseSubscriber(s(undefined), now).is_pro).toBe(false);
    expect(parseSubscriber(s({ expires_date: '2026-07-01T00:00:00Z' }), now).is_pro).toBe(true);
    expect(parseSubscriber(s({ expires_date: '2026-05-01T00:00:00Z' }), now).is_pro).toBe(false);
    expect(parseSubscriber(s({ expires_date: '2026-05-30T00:00:00Z', grace_period_expires_date: '2026-06-05T00:00:00Z' }), now).is_pro).toBe(true);
    expect(parseSubscriber(s({ expires_date: null }), now).is_pro).toBe(true);
    expect(parseSubscriber({}, now).is_pro).toBe(false);
  });
  it('compares secrets', async () => { expect(await safeEqual('a', 'a')).toBe(true); expect(await safeEqual('a', 'b')).toBe(false); expect(await safeEqual('', 'b')).toBe(false); });
});
