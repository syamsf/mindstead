import { readFileSync } from 'node:fs';
import { expect, test, type Page } from '@playwright/test';
import { build } from 'vite';
import { openXmind, type Sheet } from '../packages/core/src/index.ts';
import { open, SAMPLE } from './helpers.ts';
import type { pictures as Pictures } from './pictures-page.ts';

declare const pictures: typeof Pictures;

const sheet: Sheet = openXmind(new Uint8Array(readFileSync(SAMPLE))).sheets[0]!;
let code: string;

test.beforeAll(async () => {
  const result = await build({
    configFile: false,
    logLevel: 'silent',
    build: { write: false, minify: false, lib: { entry: 'e2e/pictures-page.ts', formats: ['iife'], name: 'made' } },
  });
  code = (result as unknown as { output: { code: string }[] }[])[0]!.output[0]!.code;
});

/** The app's own page, with its style sheets and its security rules. */
async function openPage(page: Page) {
  await open(page, SAMPLE);
  await expect(page.getByRole('tree')).toBeVisible();
  await page.evaluate(code);
}

test('pictures have exactly the size asked for, and nothing is loaded from elsewhere', async ({ page }) => {
  const outside: string[] = [];
  page.on('request', r => !/^(http:\/\/localhost:4173\/|blob:|data:)/.test(r.url()) && outside.push(r.url()));
  await openPage(page);
  for (const scale of [1, 2, 3]) {
    const { w, h, width, height, corner, last } = await page.evaluate(([s, n]) => pictures.sizeAt(s, n), [sheet, scale] as const);
    expect([width, height]).toEqual([w * scale, h * scale]);
    expect(corner[3]).toBe(255);
    expect(last).toEqual(corner);
  }
  const { corner, last } = await page.evaluate(s => pictures.sizeAt(s, 1, { isTransparent: true }), sheet);
  expect([corner, last]).toEqual([[0, 0, 0, 0], [0, 0, 0, 0]]);
  expect(outside).toEqual([]);
});

test('a picture looks like the screen', async ({ page }) => {
  await page.setViewportSize({ width: 2200, height: 2000 });
  await openPage(page);
  await page.getByRole('button', { name: 'Panel' }).click();
  await page.getByRole('button', { name: 'Fit' }).click();
  await expect(page.locator('.zoom')).toHaveText('100%');
  const { x, y, w, h } = await page.evaluate(async s => {
    const { svg, w, h } = await pictures.make(s);
    const [x, y] = /viewBox="(\S+) (\S+)/.exec(svg)!.slice(1).map(Number) as [number, number];
    // The map can lie between pixels on the screen, which would blur every edge differently.
    const map = document.querySelector('[role="tree"]')!;
    const [left, top] = /translate\((\S+) (\S+)\)/.exec(map.getAttribute('transform')!)!.slice(1).map(value => Math.round(Number(value))) as [number, number];
    map.setAttribute('transform', `translate(${left} ${top}) scale(1)`);
    const view = map.closest('svg')!.getBoundingClientRect();
    return { x: view.x + left + x, y: view.y + top + y, w, h };
  }, sheet);
  const screenshot = await page.screenshot({ clip: { x, y, width: w, height: h } });
  const different = await page.evaluate(([s, png]) => pictures.difference(s, png), [sheet, screenshot.toString('base64')] as const);
  expect(different).toBeLessThan(0.0005);
});

test('a size the browser cannot make is noticed', async ({ page }) => {
  await openPage(page);
  expect(await page.evaluate(() => pictures.outcome(30_000, 100, 3))).toBe('too large');
  expect(await page.evaluate(() => pictures.largestScale(30_000, 100, 3))).toBe(2);
  expect(await page.evaluate(() => pictures.outcome(30_000, 100, 2))).toEqual({ width: 60_000, height: 200, last: [255, 0, 0, 255] });
  expect(await page.evaluate(() => pictures.largestScale(1_000_000, 100, 3))).toBeNull();
});

test('a browser that gives up on a picture counts as too large', async ({ page }) => {
  await openPage(page);
  await page.evaluate(() => {
    HTMLCanvasElement.prototype.toBlob = callback => callback(null);
  });
  expect(await page.evaluate(() => pictures.outcome(100, 100, 1))).toBe('too large');
});

test('a picture that comes back empty, or cannot be read or stored, counts as too large', async ({ page }) => {
  await openPage(page);
  const outcomes = await page.evaluate(async () => {
    const [canvas, image, blob] = [CanvasRenderingContext2D.prototype, HTMLImageElement.prototype, Blob.prototype];
    const { drawImage } = canvas;
    const { decode } = image;
    canvas.drawImage = () => {};
    const empty = await pictures.outcome(100, 100, 1);
    canvas.drawImage = drawImage;
    image.decode = () => Promise.reject(new DOMException('', 'EncodingError'));
    const unread = await pictures.outcome(100, 100, 1);
    image.decode = decode;
    blob.arrayBuffer = () => Promise.reject(new RangeError('Array buffer allocation failed'));
    return [empty, unread, await pictures.outcome(100, 100, 1)];
  });
  expect(outcomes).toEqual(['too large', 'too large', 'too large']);
});
