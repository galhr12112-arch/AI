import { createClient } from 'npm:@supabase/supabase-js@2';
import { fetchEntitlement, safeEqual } from '../_shared/entitlement.ts';

const env = (k: string) => { const v = Deno.env.get(k); if (!v) throw new Error(`Missing ${k}`); return v; };
const admin = createClient(env('SUPABASE_URL'), env('SUPABASE_SERVICE_ROLE_KEY'), { auth: { persistSession: false } });
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

Deno.serve(async (req) => {
  if (!(await safeEqual(req.headers.get('authorization') ?? '', env('REVENUECAT_WEBHOOK_AUTH')))) return new Response('unauthorized', { status: 401 });
  const event = (await req.json().catch(() => null))?.event;
  if (!event) return new Response('bad request', { status: 400 });
  // Transfers name several users; every one of them needs a refresh. Anonymous ids are skipped.
  const ids = new Set([event.app_user_id, ...(event.transferred_from ?? []), ...(event.transferred_to ?? [])].filter((x) => typeof x === 'string' && UUID.test(x)));
  for (const id of ids) {
    const e = await fetchEntitlement(id, env('REVENUECAT_SECRET_KEY'));
    const { error } = await admin.from('entitlements').upsert({ user_id: id, ...e, updated_at: new Date().toISOString() });
    // 23503: the account was deleted. Nothing to update and no point in retrying.
    if (error && error.code !== '23503') return new Response('retry', { status: 500 });
  }
  return new Response('ok');
});
