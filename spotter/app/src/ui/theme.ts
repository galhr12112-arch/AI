import { Platform } from 'react-native';

/** One accent, used for the next action and the thing happening now. Everything else is ink on charcoal. */
export const C = {
  bg: '#0A0A0B', surface: '#141416', raised: '#1E1E21', line: '#2A2A2E', lineStrong: '#3C3C42',
  text: '#F5F4F2', dim: '#A9A8AE', faint: '#85848B',
  accent: '#FF7A33', accentInk: '#1C0C03', accentSoft: 'rgba(255,122,51,0.13)', accentText: '#FF9259',
  good: '#5FBF8B', warn: '#E3B04B', bad: '#EE7568', badSoft: 'rgba(238,117,104,0.12)',
  scrim: 'rgba(0,0,0,0.66)',
} as const;
export const S = { xs: 4, s: 8, m: 12, l: 16, xl: 24, xxl: 36 } as const;
export const R = { s: 8, m: 14, l: 20, full: 999 } as const;
export const F = {
  body: 'Barlow_400Regular', medium: 'Barlow_500Medium', strong: 'Barlow_600SemiBold',
  head: 'BarlowCondensed_600SemiBold', headBold: 'BarlowCondensed_700Bold',
} as const;
export const GUTTER = 20;
export const MAX_WIDTH = 560;
export const isWeb = Platform.OS === 'web';
