import { writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { expect, type Page } from '@playwright/test';
import { built, keyOf, openMap, thousandTopics, topic, upload } from './helpers.ts';
import { signIn, test } from './server.ts';

test('1,000 topics open within 2 seconds', async ({ page }) => {
  const address = await upload(page, built([{ rootTopic: thousandTopics() }]));
  const start = Date.now();
  await page.goto(address);
  await expect(page.locator('[data-key]')).toHaveCount(1000);
  await expect(page.getByText('Topic.8.9.9', { exact: true })).toBeVisible();
  const time = Date.now() - start;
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

test('with 1,000 topics, every key shows its result within 100 ms', async ({ page }) => {
  await openMap(page, thousandTopics());
  await topic(page, 'Topic.4').click();
  const times: Record<string, number> = {};
  times.move = await timeOf(page, Array.from({ length: 7 }, (_, i) => (i % 2 === 0 ? 'Alt+ArrowDown' : 'Alt+ArrowUp')));
  expect(await keyOf(page, 'Topic.4')).toBe('r.5');
  times.typing = await timeOf(page, [...'letters']);
  await page.keyboard.press('Enter');
  times.add = await timeOf(page, Array<string>(7).fill('Tab'));
  await expect(page.getByRole('treeitem')).toHaveCount(1007);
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
  console.log(times);
  for (const time of Object.values(times)) expect(time).toBeLessThanOrEqual(100);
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
