import { readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { expect, type Page } from '@playwright/test';
import { openXmind } from '../packages/core/src/index.ts';
import { built, centerOf, openMap, selected, shape, t, topic } from './helpers.ts';
import { signIn, test } from './server.ts';

const SIZES = [
  { width: 390, height: 844 },
  { width: 320, height: 568 },
  { width: 844, height: 390 },
  { width: 568, height: 320 },
];
const EMPTY = { x: 30, y: 90 };
const field = (page: Page) => page.getByLabel('Topic text');
const bar = (page: Page) => page.getByRole('toolbar', { name: 'Topic' });
const press = (page: Page, name: string) => bar(page).getByRole('button', { name }).tap();
const tapOn = async (page: Page, title: string) => {
  const { x, y } = await centerOf(page, title);
  await page.touchscreen.tap(x, y);
};
const pick = async (page: Page, name: string) => {
  await page.getByRole('button', { name: 'More' }).tap();
  await page.getByRole('menuitem', { name }).tap();
};

/** What a finger could not use on this page. Lists that scroll by themselves can have more than fits. */
const troubles = (page: Page) =>
  page.evaluate(() => {
    const found: string[] = [];
    const root = document.documentElement;
    const [width, height] = [window.innerWidth, window.innerHeight];
    if (Math.max(root.scrollWidth, document.body.scrollWidth) > width) found.push(`the page is ${root.scrollWidth} wide`);
    for (const each of document.querySelectorAll<HTMLElement>('dialog, .panel, .home, .app')) if (each.scrollWidth > each.clientWidth + 1) found.push(`${each.className || each.tagName} scrolls sideways`);
    const scope = document.querySelector('dialog[open]') ?? document;
    for (const element of scope.querySelectorAll<HTMLElement>('button, .button, select, input, textarea, [contenteditable]')) {
      const box = element.getBoundingClientRect();
      const name = `${element.tagName} “${element.getAttribute('aria-label') ?? element.textContent}”`;
      if (box.width === 0 || element.classList.contains('visually-hidden')) continue;
      const isTouched = element.matches('button, .button, select');
      if (isTouched && (box.height < 43.9 || box.width < 43.9)) found.push(`${name} is ${Math.round(box.width)} x ${Math.round(box.height)}`);
      if (element.matches('[type="checkbox"], [type="radio"]') && element.closest('label')!.getBoundingClientRect().height < 43.9) found.push(`${name} has a low label`);
      if (!element.matches('button, .button, [type="checkbox"], [type="radio"], [type="color"], [type="file"]') && parseFloat(getComputedStyle(element).fontSize) < 16) found.push(`${name} has small text`);
      const isListed = element.closest('.panel, .tabs, .home, .picker, .menu, dialog') !== null;
      const isOut = box.left < -1 || box.right > width + 1 || (!isListed && (box.top < -1 || box.bottom > height + 1));
      if (isTouched && isOut && !element.closest('.tabs')) found.push(`${name} is out of view`);
    }
    return found;
  });

for (const size of SIZES) {
  test(`everything fits and can be hit with a finger at ${size.width} x ${size.height}`, async ({ page, own }) => {
    test.setTimeout(60_000);
    const look = async (where: string) => expect.soft(await troubles(page), where).toEqual([]);
    await page.setViewportSize(size);
    await page.context().clearCookies();
    await page.goto(own.url);
    await expect(page.getByLabel('Password')).toBeVisible();
    await look('sign-in');
    await signIn(page, own);
    await look('empty home page');
    await page.getByRole('button', { name: 'New map' }).tap();
    await look('new map');
    await page.keyboard.type('A map with quite a long name that has to be cut off');
    await page.keyboard.press('Enter');
    await expect(bar(page)).toBeVisible();
    await look('editor');
    await page.getByRole('button', { name: 'More' }).tap();
    await look('menu of the editor');
    await page.getByRole('menuitem', { name: 'Export' }).tap();
    await expect(page.getByRole('dialog')).toBeVisible();
    await look('export');
    await page.getByRole('button', { name: 'Cancel' }).tap();
    await press(page, 'Options');
    await look('options of the sheet');
    await page.getByRole('button', { name: 'Close' }).tap();
    await press(page, '+Topic');
    await look('typing');
    await page.keyboard.press('Enter');
    await expect(field(page)).toHaveAttribute('data-typing', 'false');
    await pick(page, 'Find');
    await page.keyboard.type('a');
    await look('finding topics');
    await page.getByRole('button', { name: 'Close' }).tap();
    await pick(page, 'Review');
    await look('review');
    await page.getByRole('button', { name: 'Show' }).tap();
    await look('review of a topic that is shown');
    await page.getByRole('button', { name: 'End review' }).tap();
    await press(page, 'Options');
    for (const head of await page.locator('.panel h2 button[aria-expanded="false"]').all()) await head.tap();
    await look('options of a topic');
    await page.getByRole('button', { name: 'Close' }).tap();
    await page.getByRole('button', { name: 'Maps' }).tap();
    await expect(page.locator('.card')).toHaveCount(1);
    await page.getByRole('button', { name: 'More' }).tap();
    await page.getByRole('menuitem', { name: 'New folder' }).tap();
    await page.keyboard.type('Folder');
    await page.keyboard.press('Enter');
    await expect(page.locator('.folder')).toHaveCount(1);
    await look('home page');
    await page.getByRole('searchbox').tap();
    await page.keyboard.type('quite long');
    await expect(page.getByRole('list', { name: 'Topics' })).toBeVisible();
    await look('results of a search');
    expect((await page.getByRole('searchbox').boundingBox())!.width).toBeGreaterThan(100);
    await page.getByRole('searchbox').fill('');
    const day = 86_400_000;
    const task = (title: string, content: object) => ({ ...t(title), extensions: [{ provider: 'org.xmind.ui.task', content }] });
    const tasks = [task('A task with quite a long title that does not fit on a line', { due: Date.now() - 9 * day, progress: 0.4 }), task('Today', { due: Date.now() }), task('Some day', { status: 'todo' })];
    writeFileSync(join(own.folder, 'Folder', 'Tasks of a project.xmind'), built([{ title: 'Sheet', rootTopic: t('Center', ...tasks) }]).buffer);
    await page.goto(own.url);
    await page.getByRole('link', { name: 'Due (2)' }).tap();
    await page.getByRole('button', { name: 'Without a date (1)' }).tap();
    await expect(page.locator('.task')).toHaveCount(3);
    await look('what is due');
    await page.getByRole('link', { name: 'Maps' }).tap();
    await expect(page.locator('.card')).toHaveCount(1);
    for (const name of ['Rename', 'Move', 'Delete']) {
      await page.locator('.card .menu-button').tap();
      await page.getByRole('menuitem', { name }).tap();
      await look(name);
      await page.getByRole('button', { name: 'Cancel' }).tap();
    }
  });
}

test('making a map with taps only', async ({ page, own }) => {
  await signIn(page, own);
  await page.getByRole('button', { name: 'New map' }).tap();
  await page.keyboard.type('Trip');
  await page.getByRole('button', { name: 'Create' }).tap();
  await expect(topic(page, 'Trip')).toBeVisible();
  const all = await page.locator('[data-key]').count();
  await press(page, '+Topic');
  await page.keyboard.type('Tickets');
  await press(page, '+Topic');
  await page.keyboard.type('Bags');
  await press(page, '+Sub');
  await page.keyboard.type('Shoes');
  await page.touchscreen.tap(EMPTY.x, EMPTY.y);
  await expect(page.locator('[data-key]')).toHaveCount(all + 3);

  await tapOn(page, 'Shoes');
  await press(page, 'Options');
  await page.getByRole('combobox', { name: 'Task' }).selectOption({ label: 'Checkbox' });
  await page.touchscreen.tap(EMPTY.x, EMPTY.y);
  await expect(page.getByRole('complementary')).toHaveCount(0);
  await page.getByRole('tree').getByRole('checkbox').tap();
  await expect(page.getByRole('tree').getByRole('checkbox')).toBeChecked();
  await pick(page, 'Fit');
  await page.getByRole('button', { name: 'Maps' }).tap();
  await expect(page.locator('.card')).toHaveCount(1);

  const file = join(own.folder, readdirSync(own.folder).find(name => name.endsWith('.xmind'))!);
  const text = JSON.stringify(openXmind(readFileSync(file)).sheets[0]!.rootTopic);
  for (const part of ['"Tickets"', '"Bags"', '"Shoes"', '"status":"done"']) expect(text).toContain(part);
});

/** Whether all of the element is between the bars. */
async function isInView(page: Page, element: ReturnType<typeof field>) {
  const [box, canvas] = [(await element.boundingBox())!, (await page.locator('.canvas').boundingBox())!];
  return box.x >= canvas.x && box.y >= canvas.y && box.x + box.width <= canvas.x + canvas.width && box.y + box.height <= canvas.y + canvas.height;
}

test('the topic being typed stays in view when the keyboard comes and goes', async ({ page }) => {
  const many = Array.from({ length: 12 }, (_, i) => t(`topic ${i}`));
  await openMap(page, { ...t('root', ...many), structureClass: 'org.xmind.ui.logic.right' });
  await tapOn(page, 'topic 11');
  await page.waitForTimeout(400);
  await press(page, 'Edit');
  await page.keyboard.type(' and');
  await page.setViewportSize({ width: 390, height: 400 });
  await expect.poll(() => isInView(page, field(page))).toBe(true);
  await page.keyboard.type(' more');
  await page.setViewportSize({ width: 390, height: 844 });
  await expect.poll(() => isInView(page, field(page))).toBe(true);
  await expect(field(page)).toHaveValue('topic 11 and more');
  // On its side, a keyboard leaves next to nothing.
  await page.setViewportSize({ width: 844, height: 190 });
  await expect.poll(() => isInView(page, field(page))).toBe(true);
  await page.keyboard.press('Enter');
  await expect(topic(page, 'topic 11 and more')).toHaveCount(1);
});

test('turning the phone keeps the middle of the map in the middle', async ({ page }) => {
  await openMap(page, t('root', t('a'), t('b')));
  const offset = async () => {
    const [at, canvas] = [await centerOf(page, 'root'), (await page.locator('.canvas').boundingBox())!];
    return [at.x - canvas.x - canvas.width / 2, at.y - canvas.y - canvas.height / 2].map(Math.round);
  };
  const before = await offset();
  await page.setViewportSize({ width: 844, height: 390 });
  await expect.poll(offset).toEqual(before);
  await page.setViewportSize({ width: 390, height: 844 });
  await expect.poll(offset).toEqual(before);
});

test('the options cover the lower half and leave the selected topic in view', async ({ page }) => {
  const many = Array.from({ length: 12 }, (_, i) => t(`topic ${i}`));
  await openMap(page, { ...t('root', ...many), structureClass: 'org.xmind.ui.logic.right' });
  await tapOn(page, 'topic 11');
  await press(page, 'Options');
  const panel = page.getByRole('complementary', { name: 'Topic options' });
  const box = (await panel.boundingBox())!;
  expect(box.y + box.height).toBeCloseTo(844, 0);
  expect(box.y).toBeGreaterThan(400);
  expect(box.y).toBeLessThan(480);
  await expect.poll(() => isInView(page, shape(page, 'topic 11'))).toBe(true);
  expect(await panel.evaluate(element => element.scrollHeight > element.clientHeight)).toBe(true);
  await tapOn(page, 'topic 11');
  await expect(panel).toHaveCount(0);
  expect(await selected(page)).toEqual(['topic 11']);
});

test('a title can be read while it is typed, also on a map seen from far away', async ({ page }) => {
  const many = Array.from({ length: 40 }, (_, i) => t(`topic ${i}`));
  await openMap(page, { ...t('root', ...many), structureClass: 'org.xmind.ui.logic.right' });
  const low = (await shape(page, 'topic 0').boundingBox())!.height;
  await tapOn(page, 'topic 39');
  await page.waitForTimeout(400);
  await press(page, 'Edit');
  await expect.poll(async () => (await field(page).boundingBox())!.height).toBeGreaterThan(24);
  expect(low).toBeLessThan(16);
  await expect.poll(() => isInView(page, field(page))).toBe(true);
});

test('colors are circles with room between them, and the map uses the width there is', async ({ page }) => {
  await openMap(page, t('root', ...Array.from({ length: 6 }, (_, i) => t(`a topic with a long title ${i}`, t('and more beneath it')))));
  const { width } = (await page.getByRole('tree').boundingBox())!;
  expect(width).toBeGreaterThan(350);
  expect(width).toBeLessThanOrEqual(390);
  await tapOn(page, 'a topic with a long title 0');
  await press(page, 'Options');
  expect(await page.locator('.swatch').first().evaluate(element => getComputedStyle(element).backgroundClip)).toBe('content-box');
});

test('finding topics with taps, on the home page and in the map', async ({ page, own }) => {
  const branches = Array.from({ length: 30 }, (_, i) => t(`branch ${i}`, t(`leaf ${i}`)));
  writeFileSync(join(own.folder, 'Garden.xmind'), built([{ title: 'Sheet', rootTopic: { ...t('Garden', ...branches), structureClass: 'org.xmind.ui.logic.right' } }]).buffer);
  await signIn(page, own);
  await page.getByRole('searchbox').tap();
  await page.keyboard.type('leaf 17');
  await page.getByRole('list', { name: 'Topics' }).getByRole('link').tap();
  await expect.poll(() => selected(page)).toEqual(['leaf 17']);
  await expect.poll(() => isInView(page, shape(page, 'leaf 17'))).toBe(true);

  await pick(page, 'Find');
  const find = page.getByRole('searchbox', { name: 'Find in this map' });
  await expect(find).toBeFocused();
  await page.keyboard.type('leaf');
  await page.setViewportSize({ width: 390, height: 500 }); // as if a keyboard came up
  for (const [title, number] of [['leaf 16', 17], ['leaf 15', 16], ['leaf 14', 15], ['leaf 13', 14], ['leaf 12', 13], ['leaf 11', 12], ['leaf 10', 11]] as const) {
    await page.getByRole('button', { name: 'Previous' }).tap();
    await expect(page.getByText(`${number} of 30`)).toBeVisible();
    await expect(find).toBeFocused();
    const [above, box] = [(await page.locator('.find').boundingBox())!, (await shape(page, title).boundingBox())!];
    expect(box.y).toBeGreaterThanOrEqual(above.y + above.height);
    expect(await isInView(page, shape(page, title))).toBe(true);
  }
  expect(await selected(page)).toEqual(['leaf 10']);
  await page.getByRole('button', { name: 'Close' }).tap();
  await expect(find).toHaveCount(0);
});

test('a review with taps only', async ({ page }) => {
  const branches = Array.from({ length: 6 }, (_, i) => t(`branch ${i}`, t(`leaf ${i}`), t(`other ${i}`)));
  await openMap(page, { ...t('root', ...branches), structureClass: 'org.xmind.ui.logic.right' });
  await pick(page, 'Review');
  const next = page.locator('.outlined');
  const review = page.locator('.review');
  const barHeight = async () => (await review.boundingBox())!.height;
  const first = await barHeight();
  for (let i = 0; i < 18; i++) {
    await expect(review.getByRole('status')).toHaveText(`${i + 1} of 18`);
    await expect.poll(() => isInView(page, next)).toBe(true);
    await review.getByRole('button', { name: 'Show' }).tap();
    await expect(review.getByRole('button', { name: 'Missed it' })).toBeVisible();
    expect(await barHeight()).toBe(first);
    await review.getByRole('button', { name: i === 4 ? 'Missed it' : 'Knew it' }).tap();
    // The map would jump with every answer if the bar grew and shrank.
    expect(await barHeight()).toBe(first);
  }
  await expect(review.getByRole('status')).toHaveText('17 of 18 known');
  expect(await barHeight()).toBe(first);
  await expect(topic(page, 'leaf 5')).toHaveCount(1);
  expect(await troubles(page)).toEqual([]);
  await review.getByRole('button', { name: 'Start again' }).tap();
  // A covered one can be tapped, and nothing else on the map answers.
  const { x, y, width, height } = (await page.locator('[data-key="r.2"]').boundingBox())!;
  await page.touchscreen.tap(x + width / 2, y + height / 2);
  await expect(page.locator('[data-key="r.2"] .outlined')).toHaveCount(1);
  await review.getByRole('button', { name: 'End review' }).tap();
  await expect(topic(page, 'branch 2')).toHaveCount(1);
  await expect(page.locator('.save-state')).toHaveText('Saved');
});
