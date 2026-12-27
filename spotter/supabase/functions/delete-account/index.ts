import { createClient } from 'npm:@supabase/supabase-js@2';
const env = (k: string) => { const v = Deno.env.get(k); if (!v) throw new Error(`Missing ${k}`); return v; };
const admin = createClient(env('SUPABASE_URL'), env('SUPABASE_SERVICE_ROLE_KEY'), { auth: { persistSession: false } });
const CORS = { 'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Headers': 'authorization, content-type, apikey, x-client-info' };

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response(null, { status: 204, headers: CORS });
  if (req.method !== 'POST') return new Response('method not allowed', { status: 405, headers: CORS });
  const token = req.headers.get('authorization')?.replace(/^Bearer\s+/i, '') ?? '';
  const { data } = await admin.auth.getUser(token);
  if (!data.user) return new Response('unauthorized', { status: 401, headers: CORS });
  // Every table references auth.users with on delete cascade, so this removes all of it.
  const { error } = await admin.auth.admin.deleteUser(data.user.id);
  return new Response(JSON.stringify({ deleted: !error }), { status: error ? 500 : 200, headers: { ...CORS, 'content-type': 'application/json' } });
});
