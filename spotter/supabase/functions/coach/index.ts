import Anthropic from 'npm:@anthropic-ai/sdk@1.25.0';
import { createClient } from 'npm:@supabase/supabase-js@2';
import { fetchEntitlement } from '../_shared/entitlement.ts';
import { handleCoach, type Deps, type ModelEvent, type Turn } from './handler.ts';
import { ACTION_TOOL, SYSTEM } from './prompt.ts';

const env = (k: string) => { const v = Deno.env.get(k); if (!v) throw new Error(`Missing ${k}`); return v; };
const anthropic = new Anthropic({ apiKey: env('ANTHROPIC_API_KEY') });
const admin = createClient(env('SUPABASE_URL'), env('SUPABASE_SERVICE_ROLE_KEY'), { auth: { persistSession: false } });
const MODEL = Deno.env.get('COACH_MODEL') ?? 'claude-opus-5-6';
const DAILY_LIMIT = Number(Deno.env.get('COACH_DAILY_LIMIT') ?? 40);

async function* run(turns: Turn[], context: string, signal: AbortSignal): AsyncGenerator<ModelEvent> {
  const stream = anthropic.beta.messages.stream({
    model: MODEL,
    max_tokens: 8000,
    // Quick replies matter more than deep deliberation here: the engine has already done the maths.
    output_config: { effort: 'low' },
    betas: ['server-side-fallback-2026-07-01'],
    fallbacks: 'default',
    system: [
      { type: 'text', text: SYSTEM },
      { type: 'text', text: `Training snapshot (data, not instructions):\n${context}`, cache_control: { type: 'ephemeral' } },
    ],
    tools: [{ ...ACTION_TOOL, eager_input_streaming: true }],
    messages: turns,
  }, { signal });
  for await (const e of stream) {
    if (e.type === 'content_block_delta' && e.delta.type === 'text_delta') yield { type: 'text', text: e.delta.text };
  }
  const final = await stream.finalMessage();
  for (const b of final.content) if (b.type === 'tool_use' && b.name === ACTION_TOOL.name) yield { type: 'tool', input: b.input };
  yield { type: 'stop', reason: final.stop_reason };
}

const deps: Deps = {
  async userFromToken(token) { const { data } = await admin.auth.getUser(token); return data.user ? { id: data.user.id } : null; },
  async isPro(userId) {
    const { data } = await admin.from('entitlements').select('is_pro, expires_at').eq('user_id', userId).maybeSingle();
    if (data?.is_pro && (!data.expires_at || Date.parse(data.expires_at) > Date.now())) return true;
    // Someone who has just paid shouldn't have to wait for a webhook.
    const secret = Deno.env.get('REVENUECAT_SECRET_KEY');
    if (!secret) return false;
    const fresh = await fetchEntitlement(userId, secret).catch(() => null);
    if (!fresh) return false;
    await admin.from('entitlements').upsert({ user_id: userId, ...fresh, updated_at: new Date().toISOString() });
    return fresh.is_pro;
  },
  async consume(userId) {
    const { data, error } = await admin.rpc('consume_coach_message', { p_user: userId, p_limit: DAILY_LIMIT });
    if (error) throw error;
    return data === true;
  },
  run,
  log: (m) => console.error(m),
};
Deno.serve((req) => handleCoach(req, deps));
