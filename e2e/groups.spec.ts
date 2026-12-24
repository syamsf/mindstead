import { expect, test, type Page } from '@playwright/test';
import { centerOf, dragTo, keyOf, openMap, selected, shape, t, titles, topic } from './helpers.ts';

const openColumn = (page: Page) =>
  openMap(page, { ...t('root', t('a', t('a0'), t('a1')), t('b'), t('c')), structureClass: 'org.xmind.ui.logic.right' });
const frame = (page: Page) => page.locator('[data-part]');
const field = (page: Page) => page.getByLabel('Topic text');
/** Where the line is. The browser counts the area that takes clicks, which reaches 6 px further. */
async function boxOf(page: Page) {
  const { x, y, width, height } = (await frame(page).locator('.part-line').boundingBox())!;
  return { x: x + 6, y: y + 6, width: width - 12, height: height - 12 };
}

/** Selects a and b, and puts a boundary with this title around them. */
async function boundAB(page: Page, title: string) {
  await topic(page, 'a').click();
  await topic(page, 'b').click({ modifiers: ['Shift'] });
  await page.getByRole('button', { name: 'Boundary' }).click();
  await page.keyboard.type(title);
  await page.keyboard.press('Enter');
}

test('a boundary is made, selected by its line only, renamed and removed', async ({ page }) => {
  await openColumn(page);
  await boundAB(page, 'Every batch');
  await expect(frame(page)).toHaveAttribute('aria-label', 'Boundary “Every batch”');
  await expect(frame(page).locator('.selection')).toHaveCount(1);

  const { x, y, width, height } = await boxOf(page);
  const a = (await shape(page, 'a').boundingBox())!;
  const a0 = (await shape(page, 'a0').boundingBox())!;
  await page.mouse.click((a.x + a.width + a0.x) / 2, y + height - 14); // inside, on no topic
  await expect(frame(page).locator('.selection')).toHaveCount(0);
  await page.mouse.click(x + width - 30, y + height);
  await expect(frame(page).locator('.selection')).toHaveCount(1);
  expect(await selected(page)).toEqual([]);

  await page.mouse.dblclick(x + 30, y - 10);
  await expect(field(page)).toHaveValue('Every batch');
  const typing = (await field(page).boundingBox())!;
  expect([typing.x - (x + 8), typing.y + typing.height - y].every(distance => Math.abs(distance) < 9)).toBe(true);
  await page.keyboard.type(' of beans');
  await page.keyboard.press('Enter');
  await expect(frame(page)).toHaveAttribute('aria-label', 'Boundary “Every batch of beans”');

  await page.keyboard.press('Delete');
  await expect(frame(page)).toHaveCount(0);
  expect(await titles(page)).toEqual(['root', 'a', 'a0', 'a1', 'b', 'c']);
});

test('a topic dragged into a boundary makes it larger, and out of it smaller', async ({ page }) => {
  await openColumn(page);
  await boundAB(page, 'Box');
  const before = await boxOf(page);
  const b = (await shape(page, 'b').boundingBox())!;
  await dragTo(page, await centerOf(page, 'c'), { x: b.x + 10, y: b.y + 2 });
  await page.mouse.up();
  await expect.poll(async () => (await boxOf(page)).height).toBeGreaterThan(before.height + 10);
  await page.keyboard.press('Control+z');
  await dragTo(page, await centerOf(page, 'b'), await centerOf(page, 'c'));
  await page.mouse.up();
  expect(await keyOf(page, 'b')).toBe('r.1.0');
  expect((await boxOf(page)).height).toBeLessThan(before.height - 10);
});

test('a summary topic stays where it is, and goes with its topics', async ({ page }) => {
  await openColumn(page);
  await topic(page, 'b').click();
  await topic(page, 'c').click({ modifiers: ['Shift'] });
  await page.keyboard.press('Control+]');
  await page.keyboard.type('In short');
  await page.keyboard.press('Enter');
  await page.keyboard.press('Tab');
  expect(await titles(page)).toContain('Subtopic 1');
  const key = await keyOf(page, 'In short');
  expect(key).toBe('r.s0');

  await dragTo(page, await centerOf(page, 'In short'), await centerOf(page, 'a'));
  await expect(page.locator('.dragged')).toHaveCount(0);
  await page.mouse.up();
  expect(await keyOf(page, 'In short')).toBe('r.s0');

  await dragTo(page, await centerOf(page, 'Subtopic 1'), await centerOf(page, 'a'));
  await page.mouse.up();
  expect(await keyOf(page, 'Subtopic 1')).toBe('r.0.2');

  await topic(page, 'b').click();
  await topic(page, 'c').click({ modifiers: ['Shift'] });
  await page.keyboard.press('Delete');
  expect(await titles(page)).toEqual(['root', 'a', 'a0', 'a1', 'Subtopic 1']);
  await page.keyboard.press('Control+z');
  expect(await keyOf(page, 'In short')).toBe('r.s0');
});
