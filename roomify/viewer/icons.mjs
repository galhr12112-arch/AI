// Draws the app icon: a room corner with light coming in. Usage: node icons.mjs
import { createRequire } from "node:module";
const sharp = createRequire(new URL("../server/package.json", import.meta.url))("sharp");
const out = new URL("../app/assets/", import.meta.url).pathname;
const mark = (s, bg) => `<svg xmlns="http://www.w3.org/2000/svg" width="1024" height="1024" viewBox="0 0 1024 1024">${bg ? `<rect width="1024" height="1024" fill="${bg}"/>` : ""}<g transform="translate(512 512) scale(${s}) translate(-512 -512)"><path d="M512 232 L786 372 V652 L512 512 Z" fill="#D6F24B"/><path d="M512 232 L238 372 V652 L512 512 Z" fill="#F3F4F0"/><path d="M512 512 L786 652 L512 792 L238 652 Z" fill="#7F9A8B"/><path d="M590 372 L700 428 V540 L590 484 Z" fill="#14211C"/></g></svg>`;
const png = (svg, size, f) => sharp(Buffer.from(svg)).resize(size, size).png().toFile(out + f);
await png(mark(1.12, "#14211C"), 1024, "icon.png");
await png(mark(0.8), 1024, "adaptive.png");
await png(mark(1.7), 480, "splash.png");
await png(mark(1.25, "#14211C"), 96, "favicon.png");
