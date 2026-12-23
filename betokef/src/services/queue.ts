import { many, pool, run, type Q } from '../db.ts';
import { config } from '../config.ts';
import { captureError } from './errors.ts';

export type Handler = (payload: any) => Promise<void>;
const handlers = new Map<string, Handler>();
export const register = (kind: string, h: Handler) => { handlers.set(kind, h); };

export async function enqueue(kind: string, payload: unknown = {}, opts: { dedupe?: string; delaySec?: number; max?: number } = {}, q: Q = pool) {
  await run(`insert into jobs(kind,payload,dedupe,run_at,max_attempts) values($1,$2,$3,now()+make_interval(secs=>$4),$5) on conflict(dedupe) do nothing`, [kind, JSON.stringify(payload), opts.dedupe ?? null, opts.delaySec ?? 0, opts.max ?? 6], q);
  wake();
}
/** Claims and runs due jobs. Failures back off exponentially; exhausted jobs are marked failed and reported. */
export async function runDue(limit = 10): Promise<number> {
  const jobs = await many(`update jobs set locked_at=now(), attempts=attempts+1 where id in (
      select id from jobs where done_at is null and failed_at is null and run_at<=now() and (locked_at is null or locked_at<now()-interval '10 minutes')
      order by run_at, id limit $1 for update skip locked) returning *`, [limit]);
  for (const j of jobs) {
    try {
      const h = handlers.get(j.kind);
      if (!h) throw new Error(`no handler for job ${j.kind}`);
      await h(j.payload);
      await run('update jobs set done_at=now(), locked_at=null, last_error=null where id=$1', [j.id]);
    } catch (e) {
      const dead = j.attempts >= j.max_attempts;
      await run(`update jobs set locked_at=null, last_error=$2, run_at=now()+make_interval(secs=>$3), failed_at=case when $4 then now() end where id=$1`, [j.id, (e as Error).message.slice(0, 800), Math.min(3600, 15 * 2 ** j.attempts), dead]);
      if (dead || j.attempts === 3) await captureError(e, { kind: 'job', route: j.kind });
    }
  }
  return jobs.length;
}
/** Runs everything that is due, including jobs that jobs create. Used by tests and by the shutdown path. */
export async function drain(max = 50) { for (let i = 0; i < max; i++) if (!(await runDue(25))) return; }

let timer: NodeJS.Timeout | null = null, busy = false, stopped = true, hotUntil = 0;
const POLL_MS = 3000;
/** New work: poll quickly for a while. The jobs row may still be inside an open transaction, so one immediate look is not enough. */
export function wake() { hotUntil = Date.now() + 15_000; if (!stopped && !busy) { if (timer) clearTimeout(timer); timer = setTimeout(loop, 250); } }
let loop: () => Promise<void> = async () => {};
/** Sleeps until the next job is due, but no longer than the idle limit. */
async function nextDelay() {
  if (config.workerIdleMs <= POLL_MS || Date.now() < hotUntil) return Math.min(POLL_MS, config.workerIdleMs);
  const r = (await many<{ s: number | null }>(`select extract(epoch from min(greatest(run_at, coalesce(locked_at+interval '10 minutes', run_at)))-now())::float8 s from jobs where done_at is null and failed_at is null`))[0]!;
  return r.s === null ? config.workerIdleMs : Math.min(config.workerIdleMs, Math.max(POLL_MS, r.s * 1000 + 100));
}
export let lastTick = 0;
export function startWorker(tick: () => Promise<void>) {
  stopped = false;
  loop = async () => {
    if (busy || stopped) return;
    busy = true; let delay = config.workerIdleMs;
    try { await tick(); while (!stopped && (await runDue())) { /* keep going */ } lastTick = Date.now(); delay = await nextDelay(); }
    catch (e) { await captureError(e, { kind: 'worker', route: 'tick' }); }
    finally { busy = false; if (timer) clearTimeout(timer); if (!stopped) timer = setTimeout(loop, Date.now() < hotUntil ? Math.min(delay, POLL_MS) : delay); }
  };
  void loop();
}
export async function stopWorker() { stopped = true; if (timer) clearTimeout(timer); for (let i = 0; i < 100 && busy; i++) await new Promise((r) => setTimeout(r, 100)); }
