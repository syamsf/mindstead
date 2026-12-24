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

test('a line follows the mouse to the other topic, and can then be clicked', async ({ page }) => {
  await openMap(page, t('root', t('a'), t('b'), t('c'), t('d'))); // a and b on the right, c and d on the left
  await topic(page, 'a').click();
  await page.getByRole('button', { name: 'Relationship' }).click();
  const d = await centerOf(page, 'd');
  await page.mouse.move(d.x + 90, d.y + 80);
  const aim = page.locator('.aim');
  const first = await aim.getAttribute('d');
  await page.mouse.move(d.x + 20, d.y + 60);
  expect(await aim.getAttribute('d')).not.toBe(first);
  await page.mouse.click(d.x, d.y);
  await expect(aim).toHaveCount(0);
  await page.keyboard.type('sold here');
  await page.keyboard.press('Enter');
  const line = page.getByRole('group', { name: 'Relationship “sold here” from “a” to “d”' });
  await expect(line.locator('.selection-line')).toHaveCount(1);

  // On the screen: a point on the line, 5 px beside it, and 9 px beside it.
  const near = await line.locator('.part-line').evaluate((path: SVGPathElement) => {
    const [at, next] = [path.getPointAtLength(path.getTotalLength() * 0.2), path.getPointAtLength(path.getTotalLength() * 0.2 + 1)];
    const matrix = path.getScreenCTM()!;
    const [p, q] = [at.matrixTransform(matrix), next.matrixTransform(matrix)];
    const length = Math.hypot(q.x - p.x, q.y - p.y);
    const [across, along] = [-(q.y - p.y) / length, (q.x - p.x) / length];
    return [0, 5, 9].map(distance => ({ x: p.x + across * distance, y: p.y + along * distance }));
  });
  for (const [i, isHit] of [true, true, false].entries()) {
    await page.mouse.click(EMPTY.x, EMPTY.y);
    await page.mouse.click(near[i]!.x, near[i]!.y);
    await expect(line.locator('.selection-line'), `${[0, 5, 9][i]} px away`).toHaveCount(isHit ? 1 : 0);
  }

  await topic(page, 'root').click(); // whatever runs across it
  expect(await selected(page)).toEqual(['root']);
  await page.reload();
  await expect(line).toHaveCount(1);
});
const EMPTY = { x: 110, y: 600 };
