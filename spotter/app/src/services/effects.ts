import { createAudioPlayer, setAudioModeAsync, type AudioPlayer } from 'expo-audio';
import type { SoundName } from '@/content/sounds';
const FILES: Record<SoundName, number> = { start: require('../../assets/sounds/start.wav'), tick: require('../../assets/sounds/tick.wav'), done: require('../../assets/sounds/done.wav'), log: require('../../assets/sounds/log.wav'), finish: require('../../assets/sounds/finish.wav') };
const players: Partial<Record<SoundName, AudioPlayer>> = {};
let mode: Promise<void> | null = null;
/** Plays over the person's own music, and stays quiet when the phone is on silent. */
export async function playEffect(name: SoundName) {
  await (mode ??= setAudioModeAsync({ playsInSilentMode: false, interruptionMode: 'mixWithOthers' }));
  const p = (players[name] ??= createAudioPlayer(FILES[name]));
  await p.seekTo(0);
  p.play();
}
