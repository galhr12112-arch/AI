// Renders every icon size from brand/mark.svg. Needs Playwright: `node scripts/brand.mjs`.
import { readFile, writeFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
const { chromium } = createRequire(import.meta.url)('playwright');
const svg = await readFile(new URL('../../brand/mark.svg', import.meta.url), 'utf8'), b = await chromium.launch();
const white = svg.replace(/fill="#[0-9A-F]+"/g, 'fill="#fff"');
for (const [name, size, pad, bg, art] of [["icon", 1024, 0.02, '#0A0A0B', svg], ['splash-icon', 512, 0.02, null, svg], ['favicon', 64, 0.04, '#0A0A0B', svg], ['android-icon-foreground', 1024, 0.24, null, svg], ['android-icon-monochrome', 1024, 0.24, null, white]]) {
  const p = await b.newPage({ viewport: { width: size, height: size } });
  await p.setContent(`<body style="margin:0;background:${bg ?? 'transparent'}"><div style="padding:${pad * size}px;box-sizing:border-box;width:${size}px;height:${size}px">${art}</div>`);
  await writeFile(new URL(`../assets/${name}.png`, import.meta.url), await p.screenshot({ omitBackground: !bg }));
}
await b.close();
