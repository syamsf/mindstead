import { expect, test, type Page } from '@playwright/test';
import { built, keyOf, open, openMap, thousandTopics, topic } from './helpers.ts';

test('1,000 topics open within 2 seconds', async ({ page }) => {
  const file = built([{ rootTopic: thousandTopics() }]);
  const start = Date.now();
  await open(page, file);
  await expect(page.locator('[data-key]')).toHaveCount(1000);
  await expect(page.getByText('Topic.8.9.9', { exact: true })).toBeVisible();
  expect(Date.now() - start).toBeLessThan(2000);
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
  console.log(times);
  for (const time of Object.values(times)) expect(time).toBeLessThanOrEqual(100);
});
