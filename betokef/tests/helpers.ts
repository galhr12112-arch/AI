import http from 'node:http';
import type { AddressInfo } from 'node:net';
process.env.DATABASE_URL = process.env.TEST_DATABASE_URL ?? 'postgres://betokef:betokef@127.0.0.1:5432/betokef_test';
if (!/test/.test(process.env.DATABASE_URL)) throw new Error('Tests erase the database; its name must contain "test"');
// Each test file gets its own schema, so files can run at the same time.
const schema = `t_${process.argv[1]!.split('/').pop()!.split('.')[0]}`;
process.env.DATABASE_URL += `?options=-c%20search_path%3D${schema}`;
Object.assign(process.env, { APP_URL: 'http://localhost:8080', ADMIN_EMAIL: 'admin@example.test', BUSINESS_VAT_RATE: '18', CARDCOM_TERMINAL: '1000', CARDCOM_API_NAME: 'test', CARDCOM_BIT: '1', BANK_NAME: 'בנק', BANK_BRANCH: '1', BANK_ACCOUNT: '123', BANK_ACCOUNT_HOLDER: 'בדיקה', BANK_INGEST_TOKEN: 'ingest-token-ingest-token', ANTHROPIC_API_KEY: 'test', AI_MODEL: 'stub-model', SMTP_URL: '' });

/** Stand-in for the card processor. Records every call; the test decides what it answers. */
export const cc = { calls: [] as { path: string; body: any }[], results: new Map<string, any>(), charge: (_b: any): any => ({ ResponseCode: 0 }), seen: new Map<string, any>() };
let n = 0;
const srv = http.createServer((req, res) => { let b = ''; req.on('data', (d) => (b += d)); req.on('end', () => {
  const body = JSON.parse(b), path = req.url!.replace('/api/v11/', ''); cc.calls.push({ path, body }); let out: any = {};
  if (path === 'LowProfile/Create') { const id = `lp-${++n}`; cc.results.set(id, { ResponseCode: 1, create: body }); out = { ResponseCode: 0, LowProfileId: id, Url: `https://secure.example/${id}`, UrlToBit: `https://bit.example/${id}` }; }
  else if (path === 'LowProfile/GetLpResult') out = cc.results.get(body.LowProfileId);
  else if (path === 'Transactions/Transaction') { out = cc.seen.get(body.ExternalUniqTranId) ?? cc.charge(body); cc.seen.set(body.ExternalUniqTranId, out); }
  res.setHeader('content-type', 'application/json'); res.end(JSON.stringify(out));
}); });
await new Promise<void>((r) => srv.listen(0, '127.0.0.1', r)); srv.unref();
process.env.CARDCOM_BASE_URL = `http://127.0.0.1:${(srv.address() as AddressInfo).port}`;

export const db = await import('../src/db.ts');
export const util = await import('../src/util.ts');
export const mail = await import('../src/services/mail.ts');
export const queue = await import('../src/services/queue.ts');
export const ops = await import('../src/services/ops.ts');
export const billing = await import('../src/services/billing.ts');
export const sup = await import('../src/services/suppliers.ts');
export const ai = await import('../src/services/ai.ts');
export const { buildApp } = await import('../src/server.ts');
await db.pool.query(`drop schema if exists ${schema} cascade; create schema ${schema}`); await db.migrate(); ops.registerJobs();
export const sent: any[] = [];
mail.setTransport({ sendMail: async (m: any) => { sent.push(m); return {}; } } as any);
export const app = buildApp();
export const pass = 'correct horse battery';

export class Client {
  jar = new Map<string, string>();
  async req(method: string, path: string, body?: Record<string, any> | FormData, headers: Record<string, string> = {}) {
    const h: Record<string, string> = { cookie: [...this.jar].map(([k, v]) => `${k}=${v}`).join('; '), ...(method === 'POST' ? { origin: 'http://localhost:8080' } : {}), ...headers };
    let payload: any; if (body instanceof FormData) payload = body; else if (body) { const p = new URLSearchParams(); for (const [k, v] of Object.entries(body)) for (const x of [v].flat()) p.append(k, String(x)); payload = p; }
    const r = await app.request(`http://localhost:8080${path}`, { method, headers: h, body: payload });
    for (const c of r.headers.getSetCookie()) { const [k, v] = c.split(';')[0]!.split('='); if (v) this.jar.set(k!, v); else this.jar.delete(k!); }
    return { status: r.status, location: r.headers.get('location') ?? '', headers: r.headers, text: await r.text() };
  }
  get(p: string) { return this.req('GET', p); }
  post(p: string, b: Record<string, any> | FormData = {}, h = {}) { return this.req('POST', p, b, h); }
}
let k = 0;
export async function signup(verified = true, email = `u${++k}@example.test`) {
  util.resetRateLimits();
  const c = new Client(), r = await c.post('/signup', { company: `חברה ${k} בע"מ`, name: 'דנה', email, password: pass, terms: '1', plan: 'starter' });
  if (r.location !== '/app') throw new Error(`signup failed: ${r.status} ${r.text.match(/role="alert"><p>([^<]+)/)?.[1]}`);
  const u = (await db.one('select * from users where email=$1', [email]))!; if (verified) await db.run('update users set verified_at=now() where id=$1', [u.id]);
  return { c, email, userId: u.id as string, orgId: u.org_id as string };
}
export async function addSupplier(a: { c: Client; orgId: string }, over: Record<string, string> = {}) {
  const r = await a.c.post('/app/suppliers/new', { name: 'אלון חשמל בע"מ', email: 'supplier@example.test', profile_id: (await db.one('select id from profiles where org_id=$1 and is_default', [a.orgId]))!.id, ...over });
  const id = r.location.split('/').pop()!; if (!/^[0-9a-f-]{36}$/.test(id)) throw new Error(`supplier: ${r.location} ${r.text.match(/role="alert"><p>([^<]+)/)?.[1]}`);
  return id;
}
export const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==', 'base64');
export const file = (kind: string, data: Buffer, name = 'doc.png') => { const f = new FormData(); f.set('kind', kind); f.set('file', new File([new Uint8Array(data)], name)); return f; };
export const uniquePng = () => Buffer.concat([PNG, Buffer.from(String(++k))]);
/** Replaces the model with fixed answers. */
export function stubAi(o: { parse?: (body: any) => any; run?: (body: any) => AsyncIterable<any> }) {
  const usage = { input_tokens: 1000, output_tokens: 100 };
  ai.setAnthropic({ beta: { messages: { parse: async (b: any) => { const out = o.parse!(b); return { model: 'stub-model', usage, stop_reason: 'end_turn', parsed_output: out }; }, toolRunner: (b: any) => o.run!(b) } } } as any);
}
export const finish = () => db.pool.end();
