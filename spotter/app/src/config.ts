import Constants from 'expo-constants';
import { Platform } from 'react-native';

/** Everything about the brand lives here so a rename is a one-file change (plus app.json and store copy). */
/** One-file edition sold as a download (scripts/download.mjs): works offline, everything unlocked, no accounts, no AI service. Web only. */
export const DOWNLOAD = Platform.OS === 'web' && process.env.EXPO_PUBLIC_EDITION === 'download';
export const BRAND = {
  ...(DOWNLOAD ? { name: 'SET BY SET TRACKER', short: 'Set by Set' } : { name: 'SPOTTER AI', short: 'Spotter' }), pro: 'Spotter Pro',
  tagline: 'Your gym. Your goals. Your personal AI coach.',
  site: process.env.EXPO_PUBLIC_SITE_URL ?? '',
  supportEmail: process.env.EXPO_PUBLIC_SUPPORT_EMAIL ?? '',
};
/** Only public, publishable values belong here. Real secrets live in Supabase function secrets. */
export const ENV = {
  supabaseUrl: process.env.EXPO_PUBLIC_SUPABASE_URL ?? '',
  supabaseKey: process.env.EXPO_PUBLIC_SUPABASE_ANON_KEY ?? '',
  revenueCatIos: process.env.EXPO_PUBLIC_REVENUECAT_IOS_KEY ?? '',
  revenueCatAndroid: process.env.EXPO_PUBLIC_REVENUECAT_ANDROID_KEY ?? '',
  sentryDsn: process.env.EXPO_PUBLIC_SENTRY_DSN ?? '',
  /** Hosted copy of public/pose. The web build serves it itself. */
  poseUrl: process.env.EXPO_PUBLIC_POSE_URL ?? '',
};
/** Browser preview (scripts/preview.mjs). Web only, so a store build can never switch it on. */
export const PREVIEW = Platform.OS === 'web' && process.env.EXPO_PUBLIC_PREVIEW === '1';
export const DEV_TOOLS = __DEV__ || PREVIEW;
export const VERSION = Constants.expoConfig?.version ?? '1.0.0';
export const cloudEnabled = !!(ENV.supabaseUrl && ENV.supabaseKey);
export const TERMS_URL = 'https://www.apple.com/legal/internet-services/itunes/dev/stdeula/';
export const privacyUrl = () => (BRAND.site ? `${BRAND.site}/privacy.html` : '');

/** Free accounts can feel the headline features every week before deciding to pay. */
export const FREE_SMART_ACTIONS_PER_WEEK = 2;
