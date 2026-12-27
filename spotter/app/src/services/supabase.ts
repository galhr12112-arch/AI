import 'react-native-url-polyfill/auto';
import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import { AppState, Platform } from 'react-native';
import { cloudEnabled, ENV } from '@/config';
import type { Remote } from '@/store/sync';
import { secureStorage } from './secure';

export const supabase: SupabaseClient | null = cloudEnabled
  ? createClient(ENV.supabaseUrl, ENV.supabaseKey, { auth: { storage: secureStorage, autoRefreshToken: true, persistSession: true, detectSessionInUrl: false } })
  : null;

if (supabase && Platform.OS !== 'web') {
  AppState.addEventListener('change', (s) => { if (s === 'active') supabase.auth.startAutoRefresh(); else supabase.auth.stopAutoRefresh(); });
}

export const remote: Remote = {
  async push(docs) {
    const { data, error } = await supabase!.rpc('sync_push', { docs });
    if (error) throw error;
    return data;
  },
  async pull(after, limit) {
    const { data, error } = await supabase!.from('user_documents').select('collection,id,data,updated_at,deleted,seq').gt('seq', after).order('seq').limit(limit);
    if (error) throw error;
    return data as Awaited<ReturnType<Remote['pull']>>;
  },
};
