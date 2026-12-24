import { readFileSync } from 'node:fs';
import { expect, test, type Page } from '@playwright/test';
import { getDocument, VerbosityLevel } from 'pdfjs-dist/legacy/build/pdf.mjs';
import { build } from 'vite';
import { openXmind, type Sheet } from '../packages/core/src/index.ts';
import { everything } from '../packages/core/test/helpers.ts';
import { built, open, SAMPLE, t, titles } from './helpers.ts';
import type { Input, pictures as Pictures } from './pictures-page.ts';

declare const pictures: typeof Pictures;
let code: string;

test.beforeAll(async () => {
  const result = await build({
    configFile: false,
    logLevel: 'silent',
    build: { write: false, minify: false, lib: { entry: 'e2e/pictures-page.ts', formats: ['iife'], name: 'made' } },
  });
  code = (result as unknown as { output: { code: string }[] }[])[0]!.output[0]!.code;
});

const dialog = (page: Page) => page.getByRole('dialog', { name: 'Export' });
async function exportPdf(page: Page, what?: RegExp) {
  await page.getByRole('button', { name: 'Export' }).click();
  await dialog(page).getByRole('radio', { name: 'PDF' }).check();
  if (what) await dialog(page).getByRole('radio', { name: what }).check();
  const saving = page.waitForEvent('download');
  await dialog(page).getByRole('button', { name: 'Export' }).click();
  const file = await saving;
  return { name: file.suggestedFilename(), bytes: new Uint8Array(readFileSync(await file.path())) };
}

/** What Firefox's reader makes of the file, with each page as a picture at 100%. */
async function readPdf(bytes: Uint8Array) {
  const task = getDocument({ data: bytes.slice(), verbosity: VerbosityLevel.ERRORS });
  const document = await task.promise;
  type Factory = { create(w: number, h: number): { canvas: { toBuffer(type: 'image/png'): Buffer }; context: CanvasRenderingContext2D } };
  const pages = [];
  for (let i = 1; i <= document.numPages; i++) {
    const page = await document.getPage(i);
    const viewport = page.getViewport({ scale: 1 / 0.75 });
    const { canvas, context } = (document.canvasFactory as Factory).create(Math.round(viewport.width), Math.round(viewport.height));
    await page.render({ canvas: null, canvasContext: context, viewport }).promise;
    const { items } = await page.getTextContent({ disableNormalization: true });
    pages.push({ text: items.map(item => ('str' in item ? item.str : '')).join(''), png: canvas.toBuffer('image/png').toString('base64') });
  }
  await task.destroy();
  return pages;
}

/** A picture with a different color in each corner, in this format. */
async function photo(page: Page, type: string): Promise<Uint8Array> {
  const text = await page.evaluate(type => {
    const canvas = Object.assign(document.createElement('canvas'), { width: 240, height: 160 });
    const context = canvas.getContext('2d')!;
    for (const [i, color] of ['#c0392b', '#2980b9', '#27ae60', '#f1c40f'].entries()) {
      context.fillStyle = color;
      context.fillRect(i % 2 === 0 ? 0 : 120, i < 2 ? 0 : 80, 120, 80);
    }
    if (type === 'image/png') context.clearRect(60, 40, 120, 80);
    return canvas.toDataURL(type).split(',')[1]!;
  }, type);
  return new Uint8Array(Buffer.from(text, 'base64'));
}

const inputOf = (sheet: Sheet, files: Record<string, Uint8Array>): Input => ({
  sheet,
  files: Object.fromEntries(Object.entries(files).map(([name, bytes]) => [name, Buffer.from(bytes).toString('base64')])),
});

/** Letters are a little different without the browser's own smoothing. */
async function expectSame(page: Page, input: Input, png: string) {
  await page.evaluate(code);
  const share = await page.evaluate(([input, png]) => pictures.difference(input, png), [input, png] as const);
  expect(share).toBeLessThan(0.01);
}

const EQUATION = `<svg xmlns="http://www.w3.org/2000/svg" width="80" height="40" viewBox="0 0 80 40"><path d="M10 30L20 10L30 30Z"/></svg>`;

for (const background of ['#ffffff', '#101418']) {
  test(`a PDF of everything on ${background} looks like the picture`, async ({ page }) => {
    const sheet = { title: 'S', ...everything(background) };
    await page.goto('/');
    const files = { 'resources/a.png': await photo(page, 'image/png'), 'resources/b.jpg': await photo(page, 'image/jpeg'), 'resources/a.svg': new TextEncoder().encode(EQUATION) };
    // Without its LaTeX the equation is only a picture, which can be compared.
    const plain = JSON.parse(JSON.stringify(sheet).replaceAll('org.xmind.ui.mathJax', 'other')) as typeof sheet;
    await open(page, built([plain], 'All.xmind', files));
    await expect(page.getByRole('tree')).toBeVisible();
    const shown = await titles(page);
    const { name, bytes } = await exportPdf(page);
    expect(name).toBe('All.pdf');
    const [only, ...others] = await readPdf(bytes);
    expect(others).toEqual([]);
    const text = only!.text.replace(/\s/g, '');
    for (const title of shown) expect(text).toContain(title.replace(/\s/g, ''));
    await expectSame(page, inputOf(plain, files), only!.png);
  });
}

test('a PDF of a map from XMind looks like the picture', async ({ page }) => {
  await open(page, SAMPLE);
  await expect(page.getByRole('tree')).toBeVisible();
  const [only] = await readPdf((await exportPdf(page)).bytes);
  const { sheets, entries } = openXmind(new Uint8Array(readFileSync(SAMPLE)));
  await expectSame(page, inputOf(sheets[0]!, entries), only!.png);
});

for (const name of ['org-chart.down', 'tree.right', 'timeline.horizontal', 'fishbone.rightHeaded']) {
  test(`a PDF of a map as ${name} looks like the picture`, async ({ page }) => {
    const branch = (title: string) => ({ ...t(title, t(`${title}1`, t('x')), t(`${title}2`)), boundaries: [{ id: title, range: '(0,1)', title: 'Both' }] });
    const sheet = { title: 'S', rootTopic: { ...t('root', branch('a'), branch('b'), branch('c')), structureClass: `org.xmind.ui.${name}` } };
    await open(page, built([sheet], 'Layout.xmind'));
    await expect(page.getByRole('tree')).toBeVisible();
    const [only] = await readPdf((await exportPdf(page)).bytes);
    await expectSame(page, inputOf(sheet as Sheet, {}), only!.png);
  });
}

test('writing that our font lacks is in a PDF too', async ({ page }) => {
  const sheet = { title: 'S', rootTopic: t('Coffee', t('中文标题测试'), t('مرحبا بالعالم'), t('Café ☕ 👨‍👩‍👧'), t('Кофе και καφές')) };
  await open(page, built([sheet], 'Writing.xmind'));
  await expect(page.getByRole('tree')).toBeVisible();
  const [only] = await readPdf((await exportPdf(page)).bytes);
  expect(only!.text).toContain('Кофе και καφές');
  // Without one of these titles, more than 1% would be different.
  await expectSame(page, inputOf(sheet as Sheet, {}), only!.png);
});

test('a PDF has a page for each main branch, and what it needs is loaded only then', async ({ page }) => {
  const scripts: string[] = [];
  page.on('request', request => /\.js$/.test(request.url()) && scripts.push(request.url()));
  await open(page, built([{ title: 'S', rootTopic: t('root', t('One', t('a')), t('Two', t('b')), t('Three')) }], 'Plan.xmind'));
  await expect(page.getByRole('tree')).toBeVisible();
  const before = scripts.length;
  const { name, bytes } = await exportPdf(page, /^One page per main branch/);
  expect(scripts.length).toBeGreaterThan(before);
  expect(name).toBe('Plan.pdf');
  const pages = await readPdf(bytes);
  expect(pages.map(({ text }) => text.replace(/\s/g, ''))).toEqual(['Onea', 'Twob', 'Three']);
});

test('an SVG image with a web page inside is in the PDF', async ({ page }) => {
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="80" height="60"><rect width="80" height="60" fill="#00ff00"/>
    <foreignObject width="80" height="20"><div xmlns="http://www.w3.org/1999/xhtml">Hello</div></foreignObject></svg>`;
  const sheet = { title: 'S', rootTopic: { title: 'r', image: { src: 'xap:resources/e.svg' } } };
  const files = { 'resources/e.svg': new TextEncoder().encode(svg) };
  await open(page, built([sheet], 'Web.xmind', files));
  await expect(page.getByRole('tree')).toBeVisible();
  const [only] = await readPdf((await exportPdf(page)).bytes);
  await expectSame(page, inputOf(sheet as Sheet, files), only!.png);
});
