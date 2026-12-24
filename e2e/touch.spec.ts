import { expect, test, type Page } from '@playwright/test';
import { centerOf, openMap, selected, shape, t, titles, topic } from './helpers.ts';

test.use({ hasTouch: true, isMobile: true, viewport: { width: 1000, height: 700 } });

interface Point {
  x: number;
  y: number;
}

/** a (with a0 and a1), b and c, in a column to the right of the root. */
const openColumn = (page: Page, b: object = {}) =>
  openMap(page, { ...t('root', t('a', t('a0'), t('a1')), { ...t('b'), ...b }, t('c')), structureClass: 'org.xmind.ui.logic.right' });

async function fingers(page: Page) {
  const session = await page.context().newCDPSession(page);
  const send = (type: 'touchStart' | 'touchMove' | 'touchEnd' | 'touchCancel', points: Point[]) =>
    session.send('Input.dispatchTouchEvent', { type, touchPoints: points.map(({ x, y }, id) => ({ x, y, id })) });
  return {
    down: (...points: Point[]) => send('touchStart', points),
    async move(from: Point[], to: Point[], steps = 4) {
      for (let i = 1; i <= steps; i++) await send('touchMove', from.map((at, n) => ({ x: at.x + ((to[n]!.x - at.x) * i) / steps, y: at.y + ((to[n]!.y - at.y) * i) / steps })));
    },
    /** Lifts all fingers. */
    up: () => send('touchEnd', []),
    /** Lifts the second finger. */
    upSecond: (at: Point) => session.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [{ ...at, id: 1 }] }),
    async tap(at: Point) {
      await send('touchStart', [at]);
      await send('touchEnd', []);
    },
  };
}
const by = ({ x, y }: Point, dx: number, dy: number) => ({ x: x + dx, y: y + dy });
const moved = (from: Point, to: Point) => [to.x - from.x, to.y - from.y].map(Math.round);
const field = (page: Page) => page.getByLabel('Topic text');
const isTyping = (page: Page) => expect(field(page)).toHaveAttribute('data-typing', 'true');

test('one finger moves the map, also from a selected topic, and a tap selects', async ({ page }) => {
  await openColumn(page);
  const finger = await fingers(page);
  const b = await centerOf(page, 'b');
  await finger.tap(b);
  expect(await selected(page)).toEqual(['b']);
  const before = await titles(page);
  await finger.down(b);
  await finger.move([b], [by(b, 60, -40)]);
  await expect(page.locator('.dragged')).toHaveCount(0);
  await finger.up();
  expect(moved(b, await centerOf(page, 'b'))).toEqual([60, -40]);
  expect(await titles(page)).toEqual(before);
  expect(await selected(page)).toEqual(['b']);
  await finger.tap({ x: 100, y: 650 });
  expect(await selected(page)).toEqual([]);
});

test('holding a topic picks it up', async ({ page }) => {
  await openColumn(page);
  const finger = await fingers(page);
  const [b, c] = [await centerOf(page, 'b'), await centerOf(page, 'c')];
  await finger.down(b);
  await expect(page.locator('.dragged')).toHaveCount(1);
  expect(await selected(page)).toEqual(['b']);
  await finger.move([b], [c]);
  await finger.up();
  await expect(page.locator('.dragged')).toHaveCount(0);
  await expect(topic(page, 'b')).toHaveAttribute('data-key', 'r.1.0');
});

test('holding and letting go changes nothing, and neither does a hold on the canvas', async ({ page }) => {
  await openColumn(page);
  const finger = await fingers(page);
  const before = await page.getByRole('tree').innerHTML();
  const b = await centerOf(page, 'b');
  await finger.down(b);
  await expect(page.locator('.dragged')).toHaveCount(1);
  await finger.up();
  await finger.tap({ x: 100, y: 650 });
  expect(await page.getByRole('tree').innerHTML()).toBe(before);
  await finger.down({ x: 100, y: 650 });
  await page.waitForTimeout(700);
  await expect(page.locator('.selection-box, .dragged')).toHaveCount(0);
  await finger.up();
  expect(await page.getByRole('tree').innerHTML()).toBe(before);
});

test('two fingers zoom the map and not the page, and the one that stays moves it on', async ({ page }) => {
  await openColumn(page);
  const finger = await fingers(page);
  const b = await centerOf(page, 'b');
  const wide = (await shape(page, 'b').boundingBox())!.width;
  const [left, right] = [by(b, -50, 0), by(b, 50, 0)];
  await finger.down(left);
  await finger.down(left, right);
  await finger.move([left, right], [by(left, -50, 30), by(right, 50, 30)]);
  expect(moved(b, await centerOf(page, 'b'))).toEqual([0, 30]);
  expect((await shape(page, 'b').boundingBox())!.width / wide).toBeCloseTo(2, 1);
  expect(await page.evaluate(() => window.visualViewport!.scale)).toBe(1);
  const stays = by(left, -50, 30);
  await finger.upSecond(by(right, 50, 30));
  await finger.move([stays], [by(stays, 40, 0)]);
  await finger.up();
  expect(moved(b, await centerOf(page, 'b'))).toEqual([40, 30]);
  expect(await selected(page)).toEqual([]);
});

test('two taps open the title, the keyboard may come up, and a tap elsewhere saves it', async ({ page }) => {
  await openColumn(page);
  const finger = await fingers(page);
  const b = await centerOf(page, 'b');
  await expect(field(page)).toHaveAttribute('inputmode', 'none');
  await page.evaluate(() => {
    // Phones bring up the keyboard for a new focus that a person caused.
    const state = window as unknown as { focused: unknown[] };
    state.focused = [];
    document.addEventListener('focusin', ({ target }) => state.focused.push([(target as HTMLElement).inputMode, navigator.userActivation.isActive]));
  });
  await finger.tap(b);
  await finger.tap(b);
  await isTyping(page);
  await expect(field(page)).toHaveValue('b');
  await expect(field(page)).toBeFocused();
  expect(await page.evaluate(() => (window as unknown as { focused: unknown[] }).focused)).toEqual([['text', true]]);
  await page.keyboard.type(' and more');
  await finger.tap({ x: 100, y: 650 });
  await expect(topic(page, 'b and more')).toHaveCount(1);
  await expect(field(page)).toHaveAttribute('data-typing', 'false');
  await expect(field(page)).toHaveAttribute('inputmode', 'none');
  await expect(field(page)).toBeFocused();
  await page.keyboard.press('Control+z');
  await expect(topic(page, 'b')).toHaveCount(1);
});

test('two taps on empty canvas add a topic to type in', async ({ page }) => {
  await openColumn(page);
  const finger = await fingers(page);
  await finger.tap({ x: 150, y: 620 });
  await finger.tap({ x: 150, y: 620 });
  await isTyping(page);
  await page.keyboard.type('new');
  await page.keyboard.press('Enter');
  expect(await titles(page)).toContain('new');
});

test('buttons on topics take taps a little beside them, and only once', async ({ page }) => {
  await openColumn(page, { extensions: [{ provider: 'org.xmind.ui.task', content: { status: 'todo' } }] });
  const finger = await fingers(page);
  const box = page.getByRole('tree').getByRole('checkbox');
  const { x, y, height } = (await box.boundingBox())!;
  await finger.tap({ x: x - 9, y: y + height / 2 });
  await expect(box).toBeChecked();
  await finger.tap({ x: x + 5, y: y + height / 2 });
  await expect(box).not.toBeChecked();
  await finger.tap({ x: x - 14, y: y + height / 2 });
  await expect(box).not.toBeChecked();

  // A finger that starts on a button can still move the map.
  await finger.down({ x: x + 5, y: y + 5 });
  await finger.move([{ x: x + 5, y: y + 5 }], [{ x: x + 55, y: y + 5 }]);
  await finger.up();
  await expect(box).not.toBeChecked();
  expect(Math.round((await box.boundingBox())!.x - x)).toBe(50);
});

test('seen from far away, a tap in the middle of a topic selects it rather than ticking it', async ({ page }) => {
  await openColumn(page, { title: 'b with more words', extensions: [{ provider: 'org.xmind.ui.task', content: { status: 'todo' } }] });
  const finger = await fingers(page);
  const b = await centerOf(page, 'b with more words');
  const [left, right] = [by(b, -200, 0), by(b, 200, 0)];
  await finger.down(left);
  await finger.down(left, right);
  await finger.move([left, right], [by(b, -50, 0), by(b, 50, 0)]);
  await finger.up();
  await finger.tap(await centerOf(page, 'b with more words'));
  expect(await selected(page)).toEqual(['b with more words']);
  await expect(page.getByRole('tree').getByRole('checkbox')).not.toBeChecked();
});

test('two quick taps on the button beside a topic only collapse and expand it', async ({ page }) => {
  await openColumn(page);
  const finger = await fingers(page);
  await finger.tap(await centerOf(page, 'a'));
  const button = (await page.getByRole('button', { name: 'Collapse' }).boundingBox())!;
  const at = { x: button.x + button.width / 2, y: button.y + button.height / 2 };
  const before = await titles(page);
  await page.waitForTimeout(400);
  await finger.tap(at);
  await finger.tap(at);
  await expect(field(page)).toHaveAttribute('data-typing', 'false');
  expect((await titles(page)).filter(title => !before.includes(title) && !title.startsWith('+'))).toEqual([]);
});

test('a topic to relate to is chosen with a tap', async ({ page }) => {
  await openColumn(page);
  const finger = await fingers(page);
  await finger.tap(await centerOf(page, 'b'));
  await page.keyboard.press('Control+Shift+l');
  await expect(page.locator('.map[data-choosing="true"]')).toHaveCount(1);
  await finger.tap(await centerOf(page, 'a0'));
  await expect(page.locator('[data-part]')).toHaveCount(1);
});
