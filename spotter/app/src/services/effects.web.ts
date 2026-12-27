import { SOUNDS, type SoundName } from '@/content/sounds';
let ctx: AudioContext | null = null;
export async function playEffect(name: SoundName) {
  ctx ??= new AudioContext();
  if (ctx.state !== 'running') await ctx.resume(); // browsers start audio only after a tap
  const now = ctx.currentTime + 0.01;
  for (const x of SOUNDS[name]) {
    const o = ctx.createOscillator(), g = ctx.createGain(), t = now + x.at;
    o.frequency.value = x.hz;
    g.gain.setValueAtTime(0.0001, t); g.gain.linearRampToValueAtTime(x.vol * 0.8, t + 0.006); g.gain.exponentialRampToValueAtTime(0.001, t + x.len);
    o.connect(g).connect(ctx.destination); o.start(t); o.stop(t + x.len + 0.02);
  }
}
