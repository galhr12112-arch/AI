// Renders src/content/sounds.ts to assets/sounds/*.wav: `node scripts/sounds.mjs`.
import { writeFileSync } from 'node:fs';
import { SOUNDS } from '../src/content/sounds.ts';
const rate = 44100;
for (const [name, notes] of Object.entries(SOUNDS)) {
  const len = Math.ceil((Math.max(...notes.map((x) => x.at + x.len)) + 0.03) * rate), pcm = Buffer.alloc(len * 2);
  for (let i = 0; i < len; i++) {
    let v = 0;
    for (const x of notes) { const t = i / rate - x.at; if (t >= 0 && t < x.len) v += x.vol * Math.min(1, t / 0.006) * Math.exp((-5 * t) / x.len) * (1 - Math.max(0, (t - x.len + 0.01) / 0.01)) * Math.sin(2 * Math.PI * x.hz * t); }
    pcm.writeInt16LE(Math.round(Math.max(-1, Math.min(1, v * 0.8)) * 32767), i * 2);
  }
  const h = Buffer.alloc(44); h.write('RIFF', 0); h.writeUInt32LE(36 + pcm.length, 4); h.write('WAVEfmt ', 8); h.writeUInt32LE(16, 16); h.writeUInt16LE(1, 20); h.writeUInt16LE(1, 22); h.writeUInt32LE(rate, 24); h.writeUInt32LE(rate * 2, 28); h.writeUInt16LE(2, 32); h.writeUInt16LE(16, 34); h.write('data', 36); h.writeUInt32LE(pcm.length, 40);
  writeFileSync(new URL(`../assets/sounds/${name}.wav`, import.meta.url), Buffer.concat([h, pcm]));
}
