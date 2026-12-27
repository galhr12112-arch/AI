import { parseAction, type Action } from './prompt.ts';

export type Turn = { role: 'user' | 'assistant'; content: string };
export type Event = { type: 'text'; text: string } | { type: 'action'; action: Action } | { type: 'done' } | { type: 'error'; code: string; message: string };
export type ModelEvent = { type: 'text'; text: string } | { type: 'tool'; input: unknown } | { type: 'stop'; reason: string | null };

export interface Deps {
  userFromToken(token: string): Promise<{ id: string } | null>;
  isPro(userId: string): Promise<boolean>;
  consume(userId: string): Promise<boolean>;
  run(turns: Turn[], context: string, signal: AbortSignal): AsyncIterable<ModelEvent>;
  log(message: string): void;
}

const CORS = { 'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Headers': 'authorization, content-type, apikey, x-client-info', 'Access-Control-Allow-Methods': 'POST, OPTIONS' };
const fail = (status: number, code: string, message: string) => new Response(JSON.stringify({ code, message }), { status, headers: { ...CORS, 'content-type': 'application/json' } });

export function validate(body: any): { turns: Turn[]; context: string } | string {
  if (!body || !Array.isArray(body.messages) || typeof body.context !== 'object' || body.context === null) return 'Invalid request.';
  const turns: Turn[] = [];
  for (const m of body.messages.slice(-16)) {
    if ((m?.role !== 'user' && m?.role !== 'assistant') || typeof m.content !== 'string' || !m.content.trim()) return 'Invalid message.';
    if (m.content.length > (m.role === 'user' ? 2000 : 8000)) return 'That message is too long.';
    turns.push({ role: m.role, content: m.content });
  }
  while (turns.length && turns[0]!.role !== 'user') turns.shift();
  if (!turns.length || turns[turns.length - 1]!.role !== 'user') return 'The last message must be yours.';
  const context = JSON.stringify(body.context);
  if (context.length > 40000) return 'Training snapshot is too large.';
  return { turns, context };
}

export async function handleCoach(req: Request, deps: Deps): Promise<Response> {
  if (req.method === 'OPTIONS') return new Response(null, { status: 204, headers: CORS });
  if (req.method !== 'POST') return fail(405, 'method', 'Use POST.');
  const token = req.headers.get('authorization')?.replace(/^Bearer\s+/i, '') ?? '';
  const user = token ? await deps.userFromToken(token) : null;
  if (!user) return fail(401, 'auth', 'Please sign in again.');
  const parsed = validate(await req.json().catch(() => null));
  if (typeof parsed === 'string') return fail(400, 'invalid', parsed);
  if (!(await deps.isPro(user.id))) return fail(402, 'not_pro', 'The AI coach is part of Spotter Pro.');
  if (!(await deps.consume(user.id))) return fail(429, 'daily_limit', "You've reached today's message limit. It resets at midnight UTC.");

  const abort = new AbortController();
  const enc = new TextEncoder();
  const stream = new ReadableStream<Uint8Array>({
    async start(ctrl) {
      const send = (e: Event) => ctrl.enqueue(enc.encode(`${JSON.stringify(e)}\n`));
      try {
        const tools: unknown[] = [];
        let reason: string | null = null;
        for await (const e of deps.run(parsed.turns, parsed.context, abort.signal)) {
          if (e.type === 'text') send({ type: 'text', text: e.text });
          else if (e.type === 'tool') tools.push(e.input);
          else reason = e.reason;
        }
        if (reason === 'refusal') send({ type: 'error', code: 'declined', message: "I can't help with that one. Ask me about your training instead." });
        else {
          // Tool input is only trustworthy when the model finished the call properly.
          const action = reason === 'tool_use' ? parseAction(tools[0]) : null;
          if (action) send({ type: 'action', action });
          send({ type: 'done' });
        }
      } catch (err) {
        if (!abort.signal.aborted) {
          deps.log(`coach failed: ${err instanceof Error ? err.name : 'unknown'}`); // never log content
          try { send({ type: 'error', code: 'upstream', message: 'The coach is unavailable right now. Please try again in a moment.' }); } catch { /* client left */ }
        }
      } finally {
        try { ctrl.close(); } catch { /* already closed */ }
      }
    },
    cancel() { abort.abort(); },
  });
  return new Response(stream, { headers: { ...CORS, 'content-type': 'application/x-ndjson', 'cache-control': 'no-store' } });
}
