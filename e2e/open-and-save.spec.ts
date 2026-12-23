import { readFileSync } from 'node:fs';
import { expect, test, type Page } from '@playwright/test';
import { strFromU8, unzipSync } from 'fflate';
import { built, dragTo, open, SAMPLE } from './helpers.ts';

const filesIn = (path: string) => unzipSync(new Uint8Array(readFileSync(path)));
const contentOf = (path: string) => JSON.parse(strFromU8(filesIn(path)['content.json']!));

test('open, look, save a copy: nothing is lost', async ({ page }) => {
  const outside: string[] = [];
  const errors: string[] = [];
  page.on('request', r => {
    if (!/^(http:\/\/localhost:4173\/|blob:|data:)/.test(r.url())) outside.push(r.url());
  });
  page.on('pageerror', e => errors.push(e.message));
  page.on('console', m => m.type() === 'error' && errors.push(m.text()));

  await page.goto('/');
  await open(page, SAMPLE);
  await expect(page.locator('[data-key="r"]')).toContainText('test');

  const saving = page.waitForEvent('download');
  await page.getByRole('button', { name: 'Save a copy' }).click();
  const saved = await saving;
  expect(saved.suggestedFilename()).toBe('xmind-2026 copy.xmind');
  const path = await saved.path();
  expect(contentOf(path)).toEqual(contentOf(SAMPLE));
  const names = (p: string) => Object.keys(filesIn(p)).filter(name => !name.endsWith('/')).sort();
  expect(names(path)).toEqual(names(SAMPLE));
  expect(outside).toEqual([]);
  expect(errors).toEqual([]);
});

/** How far, in map pixels, any title sticks out of its box. */
const widestOverflow = (page: Page) =>
  page.evaluate(() =>
    Math.max(
      ...[...document.querySelectorAll('[data-key]')].map(group => {
        const shape = (group.querySelector('rect, ellipse, path') as SVGGraphicsElement).getBBox();
        const text = (group.querySelector('text') as SVGGraphicsElement).getBBox();
        if (text.width === 0) return 0;
        return Math.max(shape.x - text.x, text.x + text.width - (shape.x + shape.width));
      }),
    ),
  );

test('titles fit inside their boxes', async ({ page }) => {
  await page.goto('/');
  await open(page, SAMPLE);
  await expect(page.locator('[data-key]')).toHaveCount(41);
  expect(await widestOverflow(page)).toBeLessThanOrEqual(1);
});

test('titles in other writing systems fit too', async ({ page }) => {
  const titles = ['Резервное копирование по ночам', 'Εβδομαδιαίο αντίγραφο ασφαλείας', '每周一次的异地备份测试', '🚀 Lancer 👨‍👩‍👧 ça'];
  await page.goto('/');
  await open(page, built([{ rootTopic: { title: 'r', children: { attached: titles.map(title => ({ title })) } } }]));
  await expect(page.locator('[data-key]')).toHaveCount(5);
  expect(await widestOverflow(page)).toBeLessThanOrEqual(1);
});

test('italic titles fit too', async ({ page }) => {
  const italic = (weight: string) => ({
    title: 'Weekly offsite backup verification for the family photo archive',
    width: 1000,
    style: { properties: { 'fo:font-style': 'italic', 'fo:font-weight': weight } },
  });
  await page.goto('/');
  await open(page, built([{ rootTopic: { title: 'r', children: { attached: [italic('400'), italic('700')] } } }]));
  await expect(page.locator('[data-key]')).toHaveCount(3);
  await page.evaluate(() => document.fonts.ready);
  expect(await widestOverflow(page)).toBeLessThanOrEqual(1);
});

test('the map can be dragged with Space and zoomed, and Fit brings it back', async ({ page }) => {
  await page.goto('/');
  await open(page, SAMPLE);
  const central = page.locator('[data-key="r"]');
  await expect(central).toBeVisible();
  const box = async () => (await central.boundingBox())!;
  const before = await box();

  await page.keyboard.down('Space');
  await dragTo(page, { x: 200, y: 200 }, { x: 260, y: 230 });
  await page.mouse.up();
  await page.keyboard.up('Space');
  const dragged = await box();
  expect(dragged.x - before.x).toBeCloseTo(60, 0);
  expect(dragged.y - before.y).toBeCloseTo(30, 0);

  await page.keyboard.down('Control');
  await page.mouse.wheel(0, -100);
  await page.keyboard.up('Control');
  await expect.poll(async () => (await box()).width).toBeGreaterThan(dragged.width * 1.1);

  await page.getByRole('button', { name: 'Fit' }).click();
  await expect.poll(async () => Math.abs((await box()).x - before.x)).toBeLessThan(1);
});

test('1,000 topics open within 2 seconds', async ({ page }) => {
  const many = (n: number, prefix: string, children?: (title: string) => unknown[]) =>
    Array.from({ length: n }, (_, i) => {
      const title = `${prefix}.${i}`;
      return { title, children: { attached: children?.(title) ?? [] } };
    });
  const attached = many(9, 'Topic', a => many(10, a, b => many(10, b)));
  const file = built([{ rootTopic: { title: 'Everything', children: { attached } } }]);

  await page.goto('/');
  const start = Date.now();
  await open(page, file);
  await expect(page.locator('[data-key]')).toHaveCount(1000);
  await expect(page.getByText('Topic.8.9.9', { exact: true })).toBeVisible();
  expect(Date.now() - start).toBeLessThan(2000);
});
