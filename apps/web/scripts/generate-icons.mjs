// Generates the PWA PNG icons from public/icons/icon.svg using the Chromium that
// Playwright already installs (no extra image dependency). Run: pnpm icons
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { chromium } from '@playwright/test';

const dir = fileURLToPath(new URL('../public/icons/', import.meta.url));
const svg = readFileSync(`${dir}icon.svg`, 'utf8');
const dataUrl = `data:image/svg+xml;base64,${Buffer.from(svg).toString('base64')}`;

/** @type {{ file: string, size: number, padding: number, background: string }[]} */
const targets = [
  { file: 'pwa-192x192.png', size: 192, padding: 0, background: 'transparent' },
  { file: 'pwa-512x512.png', size: 512, padding: 0, background: 'transparent' },
  // Maskable: the artwork stays inside the 80% safe zone, full-bleed background.
  { file: 'maskable-icon-512x512.png', size: 512, padding: 0.1, background: '#1e3a8a' },
  { file: 'apple-touch-icon-180x180.png', size: 180, padding: 0, background: '#1e3a8a' },
];

const browser = await chromium.launch();
for (const t of targets) {
  const page = await browser.newPage({ viewport: { width: t.size, height: t.size } });
  const inner = Math.round(t.size * (1 - 2 * t.padding));
  await page.setContent(
    `<body style="margin:0;width:${t.size}px;height:${t.size}px;display:grid;place-items:center;background:${t.background}">
       <img src="${dataUrl}" width="${inner}" height="${inner}">
     </body>`,
  );
  await page.screenshot({
    path: `${dir}${t.file}`,
    omitBackground: t.background === 'transparent',
  });
  await page.close();
  console.log('wrote', t.file);
}
await browser.close();
