import { one } from '../db.ts';
import { sha256 } from '../util.ts';

/** Strip anything that could be personal data before an error is stored or leaves the system. */
export const scrub = (s: string) => s
  .replace(/[\w.+-]+@[\w-]+\.[\w.]+/g, '<email>').replace(/postgres(ql)?:\/\/\S+/g, '<db-url>').replace(/\b(sk|ghp|gho|ghs|Bearer)[-_ ][\w-]{8,}/g, '<secret>')
  .replace(/[0-9a-f]{8}-[0-9a-f-]{27}/gi, '<uuid>').replace(/\d{5,}/g, '<number>').replace(/[\u0590-\u05FF][\u0590-\u05FF\s"'״׳]{3,}/g, '<text>');

export async function captureError(err: unknown, ctx: { kind: string; route?: string }) {
  const e = err instanceof Error ? err : new Error(String(err));
  const message = scrub(e.message).slice(0, 500), stack = scrub(e.stack ?? '').slice(0, 4000);
  const frame = stack.split('\n').find((l) => l.includes('/src/'))?.replace(/:\d+\)?$/, '').trim() ?? '';
  const fp = sha256(`${ctx.kind}|${ctx.route}|${e.name}|${message.replace(/\d+/g, '#')}|${frame}`).slice(0, 24);
  console.error(`[${ctx.kind}] ${ctx.route ?? ''} ${message}\n${stack}`);
  try {
    const row = await one<{ count: number }>(`insert into errors(fingerprint,kind,message,stack,route) values($1,$2,$3,$4,$5)
      on conflict(fingerprint) do update set count=errors.count+1, last_seen=now(), stack=excluded.stack, status=case when errors.status='resolved' then 'open' else errors.status end returning count`, [fp, ctx.kind, message, stack, ctx.route ?? null]);
    if (row?.count === 1) { const { enqueue } = await import('./queue.ts'); await enqueue('investigate_error', { fingerprint: fp }, { dedupe: `investigate:${fp}`, max: 3 }); }
  } catch (x) { console.error('could not store error', (x as Error).message); }
}
