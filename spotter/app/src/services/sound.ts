import * as Speech from 'expo-speech';
import { AccessibilityInfo, Platform } from 'react-native';
import { create } from 'zustand';
import type { SoundName } from '@/content/sounds';
import { storage } from '@/store/storage';
import { playEffect } from './effects';

/** Kept per device, because a phone and a tablet can want different things. */
export const useSound = create(() => ({ effects: true, voice: true }));
export async function loadSound() { useSound.setState({ effects: (await storage.getMeta('mute-effects')) !== '1', voice: (await storage.getMeta('mute-voice')) !== '1' }); }
export async function saveSound(p: Partial<{ effects: boolean; voice: boolean }> = {}) {
  useSound.setState(p);
  const s = useSound.getState();
  if (!s.voice) hush();
  await storage.setMeta('mute-effects', s.effects ? null : '1');
  await storage.setMeta('mute-voice', s.voice ? null : '1');
}

let reader = false;
if (Platform.OS !== 'web') { void AccessibilityInfo.isScreenReaderEnabled().then((v) => { reader = v; }); AccessibilityInfo.addEventListener('screenReaderChanged', (v) => { reader = v; }); }

// A missing speaker or voice must never get in the way of logging a set, so failures are ignored here.
export function play(name: SoundName) { if (useSound.getState().effects) void playEffect(name).catch(() => {}); }
export function hush() { try { void Promise.resolve(Speech.stop()).catch(() => {}); } catch { /* no speech on this device */ } }
export function say(text: string) {
  if (!useSound.getState().voice || reader) return; // VoiceOver already reads the screen
  hush();
  try { Speech.speak(text, { language: 'en-US', rate: 1 }); } catch { /* no speech on this device */ }
}
const count = (n: number, unit: string) => `${n} ${unit}${n === 1 ? '' : 's'}`;
export function spokenTime(seconds: number) {
  const m = Math.floor(seconds / 60), s = Math.round(seconds % 60);
  return [m ? count(m, 'minute') : '', s ? count(s, 'second') : ''].filter(Boolean).join(' ');
}
