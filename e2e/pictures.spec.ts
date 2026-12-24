import { readFileSync } from 'node:fs';
import { expect, test, type Page } from '@playwright/test';
import { build } from 'vite';
import { openXmind, type Sheet } from '../packages/core/src/index.ts';
import { built, open, SAMPLE, t } from './helpers.ts';
import type { Input, pictures as Pictures } from './pictures-page.ts';

declare const pictures: typeof Pictures;

test.use({ deviceScaleFactor: 1 });

function inputOf(file: string): Input {
  const { sheets, entries } = openXmind(new Uint8Array(readFileSync(file)));
  const files = Object.entries(entries).map(([name, bytes]) => [name, Buffer.from(bytes).toString('base64')]);
  return { sheet: sheets[0]!, files: Object.fromEntries(files) };
}
const sheet = inputOf(SAMPLE);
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
async function openPage(page: Page, file = SAMPLE) {
  await open(page, file);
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

for (const file of ['xmind-2026', 'xmind-zen']) test(`a picture of ${file} looks like the screen`, async ({ page, browserName }) => {
  const place = `packages/core/test/fixtures/${file}.xmind`;
  const sheet = inputOf(place);
  await page.setViewportSize({ width: 2600, height: 2400 });
  await openPage(page, place);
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
  expect(different).toBeLessThan(browserName === 'chromium' ? 0.0001 : 0.0005); // the others smooth edges a little differently in pictures
});

for (const [name, titles] of Object.entries({
  Czech: ['Žluťoučký kůň'],
  Cyrillic: ['Кофе'],
  'all kinds of': ['中文标题测试', 'مرحبا', 'Кофе και καφές', 'Tiếng Việt'],
})) {
  test(`the very first picture has all its ${name} letters`, async ({ page }) => {
    const rootTopic = t('Coffee', ...titles.map(title => t(title)));
    await open(page, built([{ title: 'S', rootTopic }]));
    await expect(page.getByRole('tree')).toBeVisible();
    await page.evaluate(code);
    expect(await page.evaluate(input => pictures.lateInFirst(input), { sheet: { rootTopic }, files: {} } as Input)).toBe(0);
  });
}

test('a size the browser cannot make is noticed', async ({ page, browserName }) => {
  test.skip(browserName === 'webkit', 'it can make this size');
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

test('an SVG image cannot do anything', async ({ page }) => {
  const outside: string[] = [];
  page.on('request', r => !/^(http:\/\/localhost:4173\/|blob:|data:)/.test(r.url()) && outside.push(r.url()));
  await page.addInitScript(() => Object.assign(window, { alert: () => Object.assign(window, { wasFooled: true }) }));
  const evil = `<svg xmlns="http://www.w3.org/2000/svg" width="80" height="60" onload="alert()"><script>alert()</script>
    <style>@import url(https://evil.example/a.css);</style><rect width="80" height="60" fill="#00ff00"/>
    <image href="https://evil.example/b.png" width="9" height="9"/><image href="/api/maps" width="9" height="9"/></svg>`;
  const calls: string[] = [];
  page.on('request', r => r.url().endsWith('/api/maps') && calls.push(r.url()));
  await open(page, built([{ rootTopic: { title: 'r', image: { src: 'xap:resources/e.svg' } } }], 'e.xmind', { 'resources/e.svg': new TextEncoder().encode(evil) }));
  const image = page.locator('[data-key] image');
  await expect(image).toHaveAttribute('href', /^blob:/);
  await page.waitForTimeout(300);
  const { x, y, width, height } = (await image.boundingBox())!;
  expect([Math.round(width / height * 3)]).toEqual([4]);
  const shot = await page.screenshot({ clip: { x: x + width / 2, y: y + height / 2, width: 1, height: 1 } });
  await page.evaluate(code);
  expect((await page.evaluate(png => pictures.firstPixel(png), shot.toString('base64'))).slice(0, 3)).toEqual([0, 255, 0]);
  expect([outside, calls, await page.evaluate(() => 'wasFooled' in window)]).toEqual([[], [], false]);
});

test('the very first picture has all images in it', async ({ page }) => {
  await openPage(page);
  const files = { 'resources/e.svg': Buffer.from('<svg xmlns="http://www.w3.org/2000/svg" width="80" height="60"><rect width="80" height="60" fill="#00ff00"/></svg>').toString('base64') };
  const sheet = { rootTopic: { title: '', image: { src: 'xap:resources/e.svg' } } } as Sheet;
  expect(await page.evaluate(input => pictures.shareOf(input, [0, 255, 0]), { sheet, files } as Input)).toBeGreaterThan(0.1);
});

test('an SVG image with a web page inside is in the exported picture', async ({ page }) => {
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="80" height="60"><rect width="80" height="60" fill="#00ff00"/>
    <foreignObject width="80" height="20"><div xmlns="http://www.w3.org/1999/xhtml">Hello</div></foreignObject></svg>`;
  const sheet = { rootTopic: { title: '', image: { src: 'xap:resources/e.svg' } } } as Sheet;
  await openPage(page);
  const green = await page.evaluate(([input]) => pictures.shareOf(input, [0, 255, 0]), [{ sheet, files: { 'resources/e.svg': Buffer.from(svg).toString('base64') } }] as const);
  expect(green).toBeGreaterThan(0.1);
});

test('a picture the browser does not let us read is no matter of size', async ({ page }) => {
  await openPage(page);
  const outcome = await page.evaluate(() => {
    HTMLCanvasElement.prototype.toBlob = () => {
      throw new DOMException('Tainted', 'SecurityError');
    };
    return pictures.outcome(100, 100, 1);
  });
  expect(outcome).toContain('SecurityError');
});
