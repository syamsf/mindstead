import { readFileSync } from 'node:fs';
import { expect, test, type Page } from '@playwright/test';
import { strFromU8, unzipSync } from 'fflate';
import { attached } from '../packages/core/src/topic/tree.ts';
import { openXmind, type Topic } from '../packages/core/src/index.ts';
import { built, open, SAMPLE, t, titles, topic } from './helpers.ts';

const dialog = (page: Page) => page.getByRole('dialog', { name: 'Export' });
const choose = (page: Page, name: string | RegExp) => dialog(page).getByRole('radio', { name }).check();

async function exported(page: Page) {
  const saving = page.waitForEvent('download');
  await dialog(page).getByRole('button', { name: 'Export' }).click();
  const file = await saving;
  await expect(dialog(page)).toHaveCount(0);
  return { name: file.suggestedFilename(), bytes: new Uint8Array(readFileSync(await file.path())) };
}
const openExport = (page: Page) => page.getByRole('button', { name: 'Export' }).click();
/** Width and height, from the start of a PNG file. */
const sizeOf = (png: Uint8Array) => {
  const view = new DataView(png.buffer, png.byteOffset);
  expect(strFromU8(png.slice(1, 4))).toBe('PNG');
  return [view.getUint32(16), view.getUint32(20)];
};
const sizeOfSvg = (svg: Uint8Array) => /width="(\d+)" height="(\d+)"/.exec(strFromU8(svg))!.slice(1).map(Number) as [number, number];

const main = attached(openXmind(new Uint8Array(readFileSync(SAMPLE))).sheets[0]!.rootTopic);

test('one picture for each main branch, twice as large as the same branch as SVG', async ({ page }) => {
  await open(page, SAMPLE);
  await openExport(page);
  await choose(page, /^One file per main branch/);
  const pictures = await exported(page);
  expect(pictures.name).toBe('xmind-2026.zip');
  const pngs = unzipSync(pictures.bytes);
  expect(Object.keys(pngs)).toHaveLength(main.length);

  await openExport(page);
  await choose(page, /^One file per main branch/);
  await choose(page, 'SVG');
  const svgs = unzipSync((await exported(page)).bytes);
  for (const [name, svg] of Object.entries(svgs)) {
    const [w, h] = sizeOfSvg(svg);
    expect(sizeOf(pngs[name.replace(/svg$/, 'png')]!)).toEqual([w * 2, h * 2]);
  }
});

test('the names of the groups stand beside their choices', async ({ page }) => {
  await open(page, SAMPLE);
  await openExport(page);
  for (const [name, first] of [['What', 'This sheet'], ['Format', 'PNG'], ['Size', '1x']] as const) {
    const label = (await dialog(page).getByText(name, { exact: true }).boundingBox())!;
    const choice = (await dialog(page).getByRole('radio', { name: first }).boundingBox())!;
    expect(choice.x).toBeGreaterThanOrEqual(label.x + label.width);
    expect(Math.abs(choice.y - label.y)).toBeLessThan(10);
  }
});

test('selected topics as SVG, which bring their font along', async ({ page }) => {
  await open(page, built([{ title: 'S', rootTopic: t('root', t('Кофе', t('a0')), t('b')) }]));
  await topic(page, 'Кофе').click();
  await openExport(page);
  await choose(page, 'Selected topics (1 file)');
  await choose(page, 'SVG');
  const { name, bytes } = await exported(page);
  expect(name).toBe('Кофе.svg');
  const svg = strFromU8(bytes);
  expect(svg).not.toContain('xap:');
  expect(svg.match(/@font-face/g)).toHaveLength(2);
  expect(svg).not.toContain('>b</tspan>');
  await page.setContent(svg); // the browser can read it
  await expect(page.locator('svg')).toContainText('Кофе');
});

test('all sheets as Markdown', async ({ page }) => {
  await open(page, built([{ title: 'One', rootTopic: t('first', t('a', t('b'))) }, { title: 'Two', rootTopic: t('second') }]));
  await openExport(page);
  await choose(page, 'All sheets (2)');
  await choose(page, 'Markdown');
  const files = unzipSync((await exported(page)).bytes);
  expect(Object.fromEntries(Object.entries(files).map(([name, bytes]) => [name, strFromU8(bytes)]))).toEqual({
    'One.md': '# first\n\n## a\n\n- b\n',
    'Two.md': '# second\n',
  });
});

test('a branch as .xmind is a map of its own', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 }); // wide enough for all buttons
  await open(page, SAMPLE);
  const branch = main[1]!;
  await page.locator('[data-key="r.1"]').click();
  await page.getByRole('button', { name: 'Show branch only' }).click();
  const shown = await titles(page);
  await openExport(page);
  await choose(page, '.xmind');
  const { name, bytes } = await exported(page);
  expect(name).toBe(`${branch.title}.xmind`);
  const files = unzipSync(bytes);
  const [w, h] = sizeOf(files['Thumbnails/thumbnail.png']!);
  expect(Math.max(w!, h!)).toBeLessThanOrEqual(800);
  const count = (each: Topic): number => attached(each).reduce((sum, child) => sum + count(child), 1);
  expect(count(openXmind(bytes).sheets[0]!.rootTopic)).toBe(count(branch));

  await open(page, { name: 'again.xmind', mimeType: 'application/octet-stream', buffer: Buffer.from(bytes) });
  await expect(page.getByRole('tree')).toBeVisible();
  expect(await titles(page)).toEqual(shown);
});

test('a slanted part of a title brings its letters along', async ({ page }) => {
  await open(page, built([{ title: 'S', rootTopic: { title: 'one two', attributedTitle: [{ text: 'one ' }, { text: 'two', 'fo:font-style': 'italic', 'fo:font-weight': '800' }] } }]));
  await openExport(page);
  await choose(page, 'SVG');
  const svg = strFromU8((await exported(page)).bytes);
  expect(svg).toContain('font-style:italic');
  expect(svg).toMatch(/<tspan [^>]*font-style="italic"[^>]*>two</);
});
