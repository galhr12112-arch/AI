import { Hono } from 'hono';
import { getCookie, setCookie } from 'hono/cookie';
import { config, integrations } from '../config.ts';
import { many, one } from '../db.ts';
import { ingestBank, type BankLine } from '../services/billing.ts';
import { health } from '../services/ops.ts';
import { enqueue } from '../services/queue.ts';
import { answer } from '../services/support.ts';
import { isDate, randomToken, rateLimit, safeEqual, sha256 } from '../util.ts';
import { ip, type C, type Env } from './http.ts';

export const support = new Hono<Env>();
/** A conversation is bound to the browser key AND the signed-in user, so logging out never exposes account answers. */
async function conversation(c: C, create: boolean) {
  const u = c.get('user'), k = getCookie(c, 'chat');
  if (k) { const r = await one<{ id: string }>(`select id from conversations where key_hash=$1 and user_id is not distinct from $2 and updated_at>now()-interval '7 days' order by updated_at desc limit 1`, [sha256(k), u?.id ?? null]); if (r) return r.id; }
  if (!create) return null;
  const key = k ?? randomToken(); if (!k) setCookie(c, 'chat', key, { httpOnly: true, sameSite: 'Lax', path: '/support', secure: config.production, maxAge: 7 * 86400 });
  return (await one<{ id: string }>('insert into conversations(org_id,user_id,key_hash) values($1,$2,$3) returning id', [u?.org_id ?? null, u?.id ?? null, sha256(key)]))!.id;
}
support.get('/history', async (c) => { const id = await conversation(c, false); return c.json({ messages: id ? await many('select role,content from messages where conversation_id=$1 order by id limit 100', [id]) : [] }); });
support.post('/chat', async (c) => {
  const u = c.get('user'), body = (await c.req.json().catch(() => null)) as { text?: unknown } | null, text = typeof body?.text === 'string' ? body.text.trim() : '';
  if (!text) return c.json({ error: 'ההודעה ריקה.' }, 400);
  if (!rateLimit(`chat:${u?.id ?? ip(c)}`, u ? 60 : 20, 36e5) || (!u && !rateLimit('chat:anon', 400, 36e5))) return c.json({ error: 'הגעתם למספר ההודעות לשעה. אפשר לפתוח פנייה בטופס.' }, 429);
  const id = (await conversation(c, true))!;
  return c.json({ reply: (await answer(id, { orgId: u?.org_id ?? null, userId: u?.id ?? null, email: u?.verified_at ? u.email : null, role: u?.role ?? null }, text)).reply });
});

export const hooks = new Hono<Env>();
/** The webhook body is only a hint: it schedules a server-to-server check with the provider. */
const cardcomHook = async (c: C) => {
  let id = c.req.query('LowProfileId') ?? c.req.query('lowprofilecode');
  if (!id && c.req.method === 'POST') { const raw = (await c.req.text()).slice(0, 20_000); try { id = JSON.parse(raw).LowProfileId; } catch { const p = new URLSearchParams(raw); id = p.get('LowProfileId') ?? p.get('lowprofilecode') ?? undefined; } }
  if (integrations.cardcom && typeof id === 'string' && id.length < 100 && (await one('select 1 from checkouts where provider_id=$1', [id]))) await enqueue('verify_checkout', { id }, { dedupe: `verify:${id}:${Math.floor(Date.now() / 60_000)}` });
  return c.text('OK');
};
hooks.get('/cardcom', cardcomHook); hooks.post('/cardcom', cardcomHook);
/** For a bank-data provider or a script: pushes incoming transfers. Amounts in agorot. */
hooks.post('/bank', async (c) => {
  const t = config.bank.ingestToken, got = c.req.header('authorization')?.replace(/^Bearer /, '') ?? '';
  if (t.length < 24 || !safeEqual(got, t)) return c.json({ error: 'unauthorized' }, 401);
  const b = (await c.req.json().catch(() => null)) as { lines?: unknown } | null;
  const lines = (Array.isArray(b?.lines) ? b.lines : []).filter((l): l is BankLine => l && isDate(l.date) && Number.isInteger(l.amount) && l.amount > 0 && typeof l.description === 'string' && typeof l.externalId === 'string').slice(0, 1000);
  return c.json(await ingestBank(lines));
});
export const healthz = async (c: C) => { const h = await health(); return c.json({ ok: h.ok, checks: h.checks.map((x) => ({ name: x.name, ok: x.ok })) }, h.ok ? 200 : 503); };
