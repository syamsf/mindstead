import { statSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { expect, type Page } from '@playwright/test';
import { built, keyOf, open, thousandTopics, thousandWithEverything, topic, upload } from './helpers.ts';
import { signIn, test } from './server.ts';

/** 20 photos of a megapixel each. */
async function photos(page: Page): Promise<Record<string, Uint8Array>> {
  const made = await page.evaluate(() =>
    Array.from({ length: 20 }, (_, i) => {
      const canvas = Object.assign(document.createElement('canvas'), { width: 1200, height: 800 });
      const context = canvas.getContext('2d')!;
      for (let n = 0; n < 400; n++) {
        context.fillStyle = `hsl(${(n * 37 + i * 18) % 360} 60% 50%)`;
        context.fillRect((n % 25) * 48, Math.floor(n / 25) * 50, 48, 50);
      }
      return canvas.toDataURL(i % 2 === 0 ? 'image/png' : 'image/jpeg').split(',')[1]!;
    }),
  );
  return Object.fromEntries(made.map((text, i) => [`resources/${i}.${i % 2 === 0 ? 'png' : 'jpg'}`, new Uint8Array(Buffer.from(text, 'base64'))]));
}
/** 1,000 topics with a bit of everything, and 33 summary topics. */
async function everything(page: Page, structureClass?: string) {
  await page.goto('/');
  const files = await photos(page);
  const { rootTopic, relationships } = thousandWithEverything(Object.keys(files));
  return built([{ title: 'S', rootTopic: { ...rootTopic, structureClass }, relationships }], 'Everything.xmind', files);
}
const COUNT = 1033;
const LAYOUTS = {
  balanced: undefined,
  org: 'org.xmind.ui.org-chart.down',
  tree: 'org.xmind.ui.tree.right',
  timeline: 'org.xmind.ui.timeline.horizontal',
  fishbone: 'org.xmind.ui.fishbone.leftHeaded',
};

for (const [layout, structure] of Object.entries(LAYOUTS)) test(`1,000 topics open within 2 seconds: ${layout}`, async ({ page }) => {
  const address = await upload(page, await everything(page, structure));
  const start = Date.now();
  await page.goto(address);
  await expect(page.locator('[data-key]')).toHaveCount(COUNT);
  await expect(page.getByText('Topic.8.9.9', { exact: true })).toBeVisible();
  const time = Date.now() - start;
  console.log(layout, { open: time });
  expect(time).toBeLessThan(2000);
});

/** Milliseconds from a key press until its result has been painted, as the median of several. */
async function timeOf(page: Page, keys: string[]): Promise<number> {
  const times: number[] = [];
  for (const key of keys) {
    const time = page.evaluate(
      () =>
        new Promise<number>(resolve => {
          const onKey = ({ timeStamp }: KeyboardEvent) =>
            requestAnimationFrame(() => requestAnimationFrame(() => resolve(performance.now() - timeStamp)));
          window.addEventListener('keydown', onKey, { capture: true, once: true });
          document.documentElement.dataset.ready = 'true';
        }),
    );
    await page.waitForFunction(() => document.documentElement.dataset.ready === 'true');
    await page.evaluate(() => delete document.documentElement.dataset.ready);
    await page.keyboard.press(key);
    times.push(await time);
  }
  return times.toSorted((a, b) => a - b)[Math.floor(times.length / 2)]!;
}

for (const [layout, structure] of Object.entries(LAYOUTS)) test(`with 1,000 topics, every key shows its result within 100 ms: ${layout}`, async ({ page }) => {
  await open(page, await everything(page, structure));
  await expect(page.getByRole('tree')).toBeVisible();
  await topic(page, 'Topic.4').click();
  const times: Record<string, number> = {};
  times.move = await timeOf(page, Array.from({ length: 7 }, (_, i) => (i % 2 === 0 ? 'Alt+ArrowDown' : 'Alt+ArrowUp')));
  expect(await keyOf(page, 'Topic.4')).toBe('r.5');
  times.typing = await timeOf(page, [...'letters']);
  await page.keyboard.press('Enter');
  times.add = await timeOf(page, Array<string>(7).fill('Tab'));
  await expect(page.getByRole('treeitem')).toHaveCount(COUNT + 7);
  await expect(page.locator('.save-state')).toHaveText('Saved');

  // Nothing may keep the page busy for longer than that while it saves either.
  await page.evaluate(() => {
    const busy: number[] = [];
    Object.assign(window, { busy });
    new PerformanceObserver(list => busy.push(...list.getEntries().map(entry => entry.duration))).observe({ type: 'longtask' });
  });
  for (let i = 0; i < 3; i++) {
    await page.keyboard.press('Tab');
    await expect(page.locator('.save-state')).toHaveText('Saving…');
    await expect(page.locator('.save-state')).toHaveText('Saved');
  }
  times.saving = Math.max(0, ...(await page.evaluate(() => (window as unknown as { busy: number[] }).busy)));
  console.log(layout, times);
  for (const time of Object.values(times)) expect(time).toBeLessThanOrEqual(100);
});

test('in a review of 1,000 topics, every key shows its result within 100 ms', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 }); // wide enough for all buttons
  await open(page, await everything(page));
  await expect(page.getByRole('tree')).toBeVisible();
  await page.getByRole('button', { name: 'Review' }).click();
  await expect(page.getByText(`1 of ${COUNT - 1}`)).toBeVisible();
  const time = await timeOf(page, Array.from({ length: 14 }, (_, i) => (i % 2 === 0 ? 'Space' : 'Enter')));
  await expect(page.getByText(`8 of ${COUNT - 1}`)).toBeVisible();
  console.log({ review: time });
  expect(time).toBeLessThanOrEqual(100);
});

test('in an outline of 1,000 topics, every key shows its result within 100 ms', async ({ page }) => {
  await open(page, await everything(page));
  await page.getByRole('button', { name: 'Outline', exact: true }).click();
  await expect(page.locator('.outline [data-key]')).toHaveCount(COUNT);
  await page.locator('.outline [data-key="r.4"] .line-title').click();
  const times: Record<string, number> = {};
  times.arrows = await timeOf(page, Array.from({ length: 7 }, (_, i) => (i % 2 === 0 ? 'ArrowDown' : 'ArrowUp')));
  await page.keyboard.press('Enter');
  times.typing = await timeOf(page, [...'letters']);
  const next: number[] = [];
  for (let i = 0; i < 7; i++) {
    next.push(await timeOf(page, ['Enter']));
    await page.keyboard.type('x'); // an empty one would go away
  }
  times.next = next.toSorted((a, b) => a - b)[3]!;
  times.in = await timeOf(page, Array.from({ length: 7 }, (_, i) => (i % 2 === 0 ? 'Tab' : 'Shift+Tab')));
  console.log('outline', times);
  for (const time of Object.values(times)) expect(time).toBeLessThanOrEqual(100);
});

test('a PDF of 1,000 topics takes less than 10 seconds', async ({ page }) => {
  await open(page, await everything(page));
  await page.getByRole('button', { name: 'Export' }).click();
  const dialog = page.getByRole('dialog', { name: 'Export' });
  await dialog.getByRole('radio', { name: 'PDF' }).check();
  const saving = page.waitForEvent('download');
  const start = Date.now();
  await dialog.getByRole('button', { name: 'Export' }).click();
  const file = await saving;
  const time = Date.now() - start;
  console.log({ pdf: time, bytes: statSync(await file.path()).size });
  expect(time).toBeLessThan(10_000);
});

test('200 maps are listed within a second', async ({ page, own }) => {
  const { buffer } = built([{ rootTopic: thousandTopics() }]);
  for (let i = 1; i <= 200; i++) writeFileSync(join(own.folder, `Map ${i}.xmind`), buffer);
  await signIn(page, own);
  const start = Date.now();
  await page.goto(own.url);
  await expect(page.getByRole('list', { name: 'Maps' }).getByRole('listitem')).toHaveCount(200);
  expect(Date.now() - start).toBeLessThan(1000);
});
