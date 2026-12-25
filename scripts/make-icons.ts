/** Makes the PNGs of the app's icon from icon.svg. Run it again after a change to the picture. Needs Google Chrome. */
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { chromium } from '@playwright/test';

const folder = join(import.meta.dirname, '../apps/editor/public');
const svg = readFileSync(join(folder, 'icon.svg'), 'utf8');
// Phones cut these into a shape of their own, so the color has to reach the corners.
const square = svg.replace(' rx="112"', '');
// Android may cut away everything but a circle of 80%.
const small = square.replace('scale(1.2)', 'scale(1)');

const browser = await chromium.launch({ channel: 'chrome' });
const page = await browser.newPage();
for (const [name, size, picture] of [
  ['icon-192', 192, svg],
  ['icon-512', 512, svg],
  ['icon-maskable-512', 512, small],
  ['apple-touch-icon', 180, square],
] as const) {
  await page.setViewportSize({ width: size, height: size });
  await page.setContent(`<style>body { margin: 0 } svg { display: block }</style>${picture}`);
  await page.screenshot({ path: join(folder, `${name}.png`), omitBackground: true });
}
await browser.close();
