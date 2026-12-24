import { expect, test, type Page } from '@playwright/test';
import { openXmind } from '../packages/core/src/index.ts';
import { centerOf, dragTo, keyOf, openMap, selected, shape, t, titles, topic } from './helpers.ts';

const map = t('root', t('a', t('a1'), t('a2')), t('b', t('b1'), t('b2')), t('c', t('c1')));
const box = async (page: Page, title: string) => (await shape(page, title).boundingBox())!;

/** The first sheet as the server has it. */
async function saved(page: Page) {
  await expect(page.getByText('Saved', { exact: true })).toBeVisible();
  const path = decodeURIComponent(new URL(page.url()).pathname.replace(/^\/map\//, ''));
  const response = await page.request.get(`/api/map?path=${encodeURIComponent(`${path}.xmind`)}`);
  expect(response.status()).toBe(200);
  return openXmind(new Uint8Array(await response.body())).sheets[0]!;
}

const LAYOUTS = [
  { name: 'org-chart.down', isAcross: true, next: 'ArrowRight', shift: 'Alt+ArrowRight' },
  { name: 'tree.right', isAcross: false, next: 'ArrowDown', shift: 'Alt+ArrowDown' },
  { name: 'timeline.horizontal', isAcross: true, next: 'ArrowRight', shift: 'Alt+ArrowRight' },
  { name: 'fishbone.rightHeaded', isAcross: true, next: 'ArrowLeft', shift: 'Alt+ArrowLeft' },
];

for (const { name, isAcross, next, shift } of LAYOUTS) {
  test(`${name}: add, move, drag, collapse, and undo all of it`, async ({ page }) => {
    await openMap(page, { ...map, structureClass: `org.xmind.ui.${name}` });
    const picture = () => page.getByRole('tree').innerHTML();
    await topic(page, 'c').click();
    const before = await picture();

    await page.keyboard.press('Tab');
    await page.keyboard.type('new');
    await page.keyboard.press('Enter');
    await page.keyboard.press('Enter');
    await page.keyboard.type('newer');
    await page.keyboard.press('Enter');
    expect(await keyOf(page, 'newer')).toBe('r.2.2');

    await topic(page, 'b').click();
    if (isAcross) {
      await page.keyboard.press(next);
      expect(await selected(page)).toEqual(['c']);
      await topic(page, 'b').click();
    }
    await page.keyboard.press(shift);
    expect([await keyOf(page, 'b'), await keyOf(page, 'c')]).toEqual(['r.2', 'r.1']);
    expect(await selected(page)).toEqual(['b']);

    // Between a and c, at the edge of a that is further along.
    const a = await box(page, 'a');
    const isLeft = name === 'fishbone.rightHeaded';
    const edge = isAcross ? { x: isLeft ? a.x + 3 : a.x + a.width - 3, y: a.y + a.height / 2 } : { x: a.x + a.width / 2, y: a.y + a.height - 3 };
    await dragTo(page, await centerOf(page, 'b'), edge);
    await expect(page.locator('path.drop-mark')).toHaveCount(1);
    await page.mouse.up();
    expect([await keyOf(page, 'a'), await keyOf(page, 'b'), await keyOf(page, 'c')]).toEqual(['r.0', 'r.1', 'r.2']);

    await topic(page, 'a').click();
    await page.keyboard.press('Control+/');
    await expect(topic(page, 'a1')).toHaveCount(0);
    await expect(topic(page, 'a')).toContainText('+2');

    for (let i = 0; i < 12; i++) await page.keyboard.press('Control+z');
    await topic(page, 'c').click();
    expect(await picture()).toBe(before);
  });

  test(`${name}: a title that is typed stays over its topic`, async ({ page }) => {
    await openMap(page, { ...map, structureClass: `org.xmind.ui.${name}` });
    for (const title of ['b', 'b1']) {
      await topic(page, title).click();
      const own = await box(page, title);
      await page.keyboard.type('a longer title than before');
      const field = (await page.getByLabel('Topic text').boundingBox())!;
      const isCentered = title === 'b' && (name.startsWith('org') || name.startsWith('fishbone'));
      if (isCentered || (title === 'b1' && name.startsWith('org'))) expect(Math.abs(field.x + field.width / 2 - own.x - own.width / 2)).toBeLessThan(2);
      else if (name === 'fishbone.rightHeaded') expect(Math.abs(field.x + field.width - own.x - own.width)).toBeLessThan(12);
      else expect(Math.abs(field.x - own.x)).toBeLessThan(12);
      await page.keyboard.press('Escape');
    }
  });
}

test('opening and closing a map changes nothing about its layouts', async ({ page }) => {
  const branches = ['org-chart.down', 'tree.left', 'timeline.horizontal.up', 'fishbone.leftHeaded', 'org-chart.up', 'spreadsheet'].map(name => ({ ...t(name, t(`${name} 1`)), structureClass: `org.xmind.ui.${name}` }));
  await openMap(page, { ...t('root', ...branches), structureClass: 'org.xmind.ui.timeline.vertical' });
  await topic(page, 'spreadsheet 1').click();
  await page.keyboard.type('changed');
  await page.keyboard.press('Enter');
  const { rootTopic } = await saved(page);
  expect([rootTopic, ...rootTopic.children!.attached!].map(({ structureClass }) => structureClass)).toEqual(['org.xmind.ui.timeline.vertical', ...branches.map(({ structureClass }) => structureClass)]);
  expect((await titles(page)).at(-1)).toBe('changed');
});

test('every layout can be chosen for the map, fits into the window, and is saved', async ({ page }) => {
  await openMap(page, t('root', ...Array.from({ length: 12 }, (_, i) => t(`topic ${i}`, t(`${i} a`), t(`${i} b`)))));
  const panel = page.getByRole('complementary', { name: 'Sheet options' });
  const canvas = (await page.locator('svg.map').boundingBox())!;
  for (const name of ['Logic right', 'Logic left', 'Org chart', 'Tree', 'Timeline', 'Balanced', 'Fishbone']) {
    await panel.getByRole('radio', { name, exact: true }).click();
    await expect(panel.getByRole('radio', { name, exact: true })).toBeChecked();
    const all = (await page.getByRole('tree').boundingBox())!;
    expect(all.x).toBeGreaterThanOrEqual(canvas.x);
    expect(all.y).toBeGreaterThanOrEqual(canvas.y);
    expect(all.x + all.width).toBeLessThanOrEqual(canvas.x + canvas.width);
    expect(all.y + all.height).toBeLessThanOrEqual(canvas.y + canvas.height);
  }
  expect((await saved(page)).rootTopic.structureClass).toBe('org.xmind.ui.fishbone.rightHeaded');
});

test('a branch with a layout of its own stays in view, and its topics can still be dragged', async ({ page }) => {
  await openMap(page, map);
  await topic(page, 'a').click();
  await page.getByRole('complementary', { name: 'Topic options' }).getByRole('radio', { name: 'Org chart' }).click();
  const [a, a1, a2] = [await box(page, 'a'), await box(page, 'a1'), await box(page, 'a2')];
  expect(a1.y).toBeGreaterThan(a.y + a.height);
  expect(a2.x).toBeGreaterThan(a1.x + a1.width);
  await dragTo(page, await centerOf(page, 'a2'), { x: a1.x + 3, y: a1.y + a1.height / 2 });
  await page.mouse.up();
  expect(await keyOf(page, 'a2')).toBe('r.0.0');
});
