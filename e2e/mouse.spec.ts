import { expect, test, type Page } from '@playwright/test';
import { centerOf, dragTo, keyOf, openMap, selected, shape, t, titles, topic } from './helpers.ts';

/** a (with a0 and a1), b and c, in a column to the right of the root. */
const openColumn = (page: Page) =>
  openMap(page, { ...t('root', t('a', t('a0'), t('a1')), t('b'), t('c')), structureClass: 'org.xmind.ui.logic.right' });
const picture = (page: Page) => page.getByRole('tree').innerHTML();
const EMPTY = { x: 200, y: 600 };

/** Drags a topic somewhere, checks the result, then that one Ctrl+Z restores the earlier picture. */
async function dragAndUndo(page: Page, title: string, to: { x: number; y: number }, check: () => Promise<void>) {
  await topic(page, title).click();
  const before = await picture(page);
  await dragTo(page, await centerOf(page, title), to);
  await page.mouse.up();
  await check();
  await page.keyboard.press('Control+z');
  expect(await picture(page)).toBe(before);
}

test('a box selects the topics it touches', async ({ page }) => {
  await openColumn(page);
  const b = (await shape(page, 'b').boundingBox())!;
  const c = (await shape(page, 'c').boundingBox())!;
  await dragTo(page, { x: b.x - 10, y: c.y + c.height + 10 }, { x: b.x + 5, y: b.y + 5 });
  await expect(page.locator('.selection-box')).toBeVisible();
  await page.mouse.up();
  await expect(page.locator('.selection-box')).toHaveCount(0);
  expect(await selected(page)).toEqual(['b', 'c']);

  const a0 = (await shape(page, 'a0').boundingBox())!;
  await page.keyboard.down('Shift');
  await dragTo(page, { x: a0.x + a0.width + 20, y: a0.y - 10 }, { x: a0.x + a0.width - 3, y: a0.y + 5 });
  await page.mouse.up();
  await page.keyboard.up('Shift');
  expect((await selected(page)).toSorted()).toEqual(['a0', 'b', 'c']);
  await page.mouse.click(EMPTY.x, EMPTY.y);
  expect(await selected(page)).toEqual([]);
});

test('the middle button moves the map and leaves the selection alone', async ({ page }) => {
  await openColumn(page);
  await topic(page, 'b').click();
  const before = await centerOf(page, 'b');
  await page.mouse.move(before.x, before.y);
  await page.mouse.down({ button: 'middle' });
  await page.mouse.move(before.x + 50, before.y + 20);
  await page.mouse.up({ button: 'middle' });
  const after = await centerOf(page, 'b');
  expect([after.x - before.x, after.y - before.y].map(Math.round)).toEqual([50, 20]);
  expect(await selected(page)).toEqual(['b']);
});

test('drops a topic into another', async ({ page }) => {
  await openColumn(page);
  await dragAndUndo(page, 'a', await centerOf(page, 'c'), async () => {
    expect(await keyOf(page, 'a')).toBe('r.1.0');
    expect(await keyOf(page, 'a1')).toBe('r.1.0.1');
    expect(await selected(page)).toEqual(['a']);
  });
});

test('drops a topic between two others', async ({ page }) => {
  await openColumn(page);
  const b = (await shape(page, 'b').boundingBox())!;
  await dragAndUndo(page, 'c', { x: b.x + b.width / 2, y: b.y + 2 }, async () => {
    expect(await Promise.all(['a', 'c', 'b'].map(title => keyOf(page, title)))).toEqual(['r.0', 'r.1', 'r.2']);
  });
});

test('drops a topic on empty canvas, where its outline was', async ({ page }) => {
  await openColumn(page);
  const { x, y } = await centerOf(page, 'b');
  await topic(page, 'b').click();
  await dragTo(page, { x: x + 6, y: y + 4 }, EMPTY); // not taken by its center
  await page.mouse.up();
  expect(await keyOf(page, 'b')).toBe('f0');
  const dropped = await centerOf(page, 'b');
  expect(Math.abs(dropped.x - (EMPTY.x - 6))).toBeLessThanOrEqual(1);
  expect(Math.abs(dropped.y - (EMPTY.y - 4))).toBeLessThanOrEqual(1);
});

test('dragging a selected topic takes the whole selection along', async ({ page }) => {
  await openColumn(page);
  await topic(page, 'a0').click();
  await topic(page, 'b').click({ modifiers: ['Shift'] });
  await dragTo(page, await centerOf(page, 'b'), await centerOf(page, 'c'));
  await page.mouse.up();
  expect(await keyOf(page, 'a0')).toBe('r.1.0');
  expect(await keyOf(page, 'b')).toBe('r.1.1');
});

test('dropping a topic on itself or on its own subtopic changes nothing', async ({ page }) => {
  await openColumn(page);
  await topic(page, 'a').click();
  const before = await picture(page);
  const a = await centerOf(page, 'a');
  for (const to of [{ x: a.x + 6, y: a.y + 3 }, await centerOf(page, 'a1')]) {
    await dragTo(page, a, to);
    await page.mouse.up();
    expect(await picture(page)).toBe(before);
  }
  await expect(page.getByRole('button', { name: 'Undo' })).toBeDisabled();
});

test('Escape cancels a drag and keeps the selection', async ({ page }) => {
  await openColumn(page);
  await topic(page, 'b').click();
  const before = await picture(page);
  await dragTo(page, await centerOf(page, 'b'), await centerOf(page, 'c'));
  await expect(page.locator('.drop-mark')).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(page.locator('.drop-mark')).toHaveCount(0);
  await page.mouse.up();
  expect(await picture(page)).toBe(before);
  await expect(page.getByRole('button', { name: 'Undo' })).toBeDisabled();
});

test('the map scrolls while something is dragged near its edge', async ({ page }) => {
  await openColumn(page);
  const before = await centerOf(page, 'root');
  await topic(page, 'b').click();
  const main = (await page.locator('main').boundingBox())!;
  await dragTo(page, await centerOf(page, 'b'), { x: main.x + main.width - 10, y: main.y + 200 });
  await expect.poll(async () => (await centerOf(page, 'root')).x).toBeLessThan(before.x - 40);
  await page.keyboard.press('Escape');
  await page.mouse.up();
});

test('a double-click on empty canvas adds a floating topic to type in', async ({ page }) => {
  await openColumn(page);
  await page.mouse.dblclick(EMPTY.x, EMPTY.y);
  await expect(page.getByLabel('Topic text')).toHaveValue('Floating topic');
  await page.keyboard.press('Escape');
  const added = await centerOf(page, 'Floating topic');
  expect(Math.abs(added.x - EMPTY.x)).toBeLessThanOrEqual(1);
  expect(Math.abs(added.y - EMPTY.y)).toBeLessThanOrEqual(1);
  await page.mouse.dblclick(EMPTY.x, EMPTY.y - 200);
  await page.keyboard.type('idea');
  await page.keyboard.press('Enter');
  expect(await titles(page)).toEqual(expect.arrayContaining(['Floating topic', 'idea']));
});

test('collapses and expands with the buttons beside a topic', async ({ page }) => {
  await openColumn(page);
  await expect(page.getByRole('button', { name: 'Collapse' })).toHaveCount(0);
  await topic(page, 'b').click();
  await expect(page.getByRole('button', { name: 'Collapse' })).toHaveCount(0);
  await topic(page, 'a').click();
  await page.getByRole('button', { name: 'Collapse' }).click();
  expect(await titles(page)).toEqual(['root', 'a', 'b', 'c']);
  await topic(page, 'c').click();
  await page.getByRole('button', { name: 'Show 2 hidden topics' }).click();
  expect(await titles(page)).toEqual(['root', 'a', 'a0', 'a1', 'b', 'c']);
  expect(await selected(page)).toEqual(['a']);
});
