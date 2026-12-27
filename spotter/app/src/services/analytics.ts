import { randomUUID } from 'expo-crypto';
import { VERSION } from '@/config';
import { storage } from '@/store/storage';
import { supabase } from './supabase';

export type EventName = 'onboarding_completed' | 'workout_started' | 'workout_completed' | 'smart_swap' | 'adapt_time' | 'adapt_crowded' | 'adapt_easier'
  | 'adapt_equipment' | 'week_reorganized' | 'checkin_completed' | 'coach_message' | 'paywall_viewed' | 'purchase_completed' | 'import_completed' | 'rep_counter_used';

let optedIn = false;
export const setAnalytics = (on: boolean) => { optedIn = on; if (!on) void storage.setMeta('installId', null); };
/** Off unless the person turns it on. Sends an event name and a random install id, nothing else. */
export async function track(name: EventName) {
  if (!optedIn || !supabase) return;
  try {
    let id = await storage.getMeta('installId');
    if (!id) await storage.setMeta('installId', (id = randomUUID()));
    await supabase.from('analytics_events').insert({ install_id: id, name, app_version: VERSION });
  } catch { /* analytics must never get in the way */ }
}
