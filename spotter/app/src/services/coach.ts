import { fetch } from 'expo/fetch';
import { ENV } from '@/config';
import { getExercise } from '@/content/exercises';
import type { CoachAction } from '@/engine/localCoach';
import { supabase } from './supabase';

export class CoachError extends Error { constructor(public code: string, message: string) { super(message); } }

export function toAction(a: any): CoachAction | null {
  if (a?.type === 'swap') { try { getExercise(a.exerciseId); } catch { return null; } }
  return a as CoachAction;
}

/** Streams newline-delimited JSON from the edge function. */
export async function askCloudCoach(messages: { role: 'user' | 'assistant'; content: string }[], context: object, onText: (t: string) => void, signal?: AbortSignal): Promise<CoachAction | null> {
  const token = (await supabase?.auth.getSession())?.data.session?.access_token;
  if (!token) throw new CoachError('auth', 'Sign in to use the AI coach.');
  let res: Awaited<ReturnType<typeof fetch>>;
  try {
    res = await fetch(`${ENV.supabaseUrl}/functions/v1/coach`, { method: 'POST', signal, headers: { authorization: `Bearer ${token}`, apikey: ENV.supabaseKey, 'content-type': 'application/json' }, body: JSON.stringify({ messages, context }) });
  } catch { throw new CoachError('offline', "You're offline. Quick answers still work on this phone."); }
  if (!res.ok) { const b = await res.json().catch(() => null); throw new CoachError(b?.code ?? 'upstream', b?.message ?? 'The coach is unavailable right now.'); }

  let action: CoachAction | null = null, buffer = '', finished = false;
  const line = (l: string) => {
    if (!l.trim()) return;
    const e = JSON.parse(l);
    if (e.type === 'text') onText(e.text);
    else if (e.type === 'action') action = toAction(e.action);
    else if (e.type === 'error') throw new CoachError(e.code, e.message);
    else if (e.type === 'done') finished = true;
  };
  const reader = res.body!.getReader();
  const dec = new TextDecoder();
  for (;;) {
    const { value, done } = await reader.read();
    if (done) break;
    buffer += dec.decode(value, { stream: true });
    const lines = buffer.split('\n');
    buffer = lines.pop()!;
    lines.forEach(line);
  }
  line(buffer);
  if (!finished) throw new CoachError('interrupted', 'The reply was cut off. Please try again.');
  return action;
}
