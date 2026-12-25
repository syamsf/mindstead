import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { expect, type Page } from '@playwright/test';
import { openXmind, type Topic } from '../packages/core/src/index.ts';
import { built, openMap, t, troubles, type T } from './helpers.ts';
import { signIn, test } from './server.ts';

const lines = (page: Page) => page.locator('.outline [data-key]');
const line = (page: Page, title: string) => lines(page).filter({ has: page.getByText(title, { exact: true }) });
const names = (page: Page) => page.locator('.line-title').allTextContents();
const outline = (page: Page) => page.getByRole('button', { name: 'Outline', exact: true });

async function openOutline(page: Page, rootTopic: object) {
  await openMap(page, rootTopic);
  await outline(page).click();
  await expect(lines(page).first()).toBeVisible();
}
function deep(levels: number): T {
  let topic = t('the deepest one');
  for (let i = levels; i > 0; i--) topic = t(`level ${i}`, topic);
  return topic;
}

for (const size of [{ width: 390, height: 844 }, { width: 320, height: 568 }]) {
  test.describe(`at ${size.width} x ${size.height}`, () => {
    test.use({ viewport: size, hasTouch: true });

    test('everything fits and can be hit with a finger', async ({ page }) => {
      const rich = {
        ...t('w'.repeat(300)),
        labels: ['a label that is long enough to be cut off somewhere', 'b'],
        markers: [{ markerId: 'priority-1' }, { markerId: 'flag-red' }, { markerId: 'star-blue' }],
        notes: { plain: { content: 'note' } },
        href: 'https://example.com/',
        extensions: [{ provider: 'org.xmind.ui.task', content: { status: 'todo' } }],
      };
      await openOutline(page, t('root', deep(11), rich));
      expect(await troubles(page)).toEqual([]);
      const wide = await page.locator('.outline').evaluate(view => view.scrollWidth - view.clientWidth);
      expect(wide).toBe(0);
      const width = await line(page, 'the deepest one').locator('.line-title').evaluate(title => title.getBoundingClientRect().width);
      expect(width).toBeGreaterThan(100);
    });

    test('a tap selects a line, and a second one edits it', async ({ page }) => {
      await openOutline(page, t('root', t('a'), t('b')));
      await line(page, 'b').locator('.line-title').tap();
      await expect(line(page, 'b')).toHaveAttribute('aria-selected', 'true');
      await expect(page.locator('.title-field')).toHaveAttribute('data-typing', 'false');
      await line(page, 'b').locator('.line-title').tap();
      const field = page.locator('.title-field[data-typing="true"]');
      await expect(field).toBeFocused();
      const [over, title] = [await field.boundingBox(), await line(page, 'b').locator('.line-title').boundingBox()];
      for (const side of ['x', 'y', 'width', 'height'] as const) expect(Math.abs(over![side] - title![side]), side).toBeLessThan(1);
      await page.keyboard.press('Control+a');
      await page.keyboard.type('a much longer title that needs more than one line on a phone, by far');
      const [longer, room] = [await field.boundingBox(), await field.evaluate(each => each.scrollHeight - each.clientHeight)];
      expect(longer!.height).toBeGreaterThan(over!.height);
      expect(room).toBeLessThanOrEqual(0);
    });

    test('finding a topic brings its line into view', async ({ page }) => {
      const many = Array.from({ length: 80 }, (_, i) => t(`topic ${i}`, t(`beneath ${i}`)));
      await openOutline(page, t('root', ...many));
      await page.getByRole('button', { name: 'More' }).tap();
      await page.getByRole('menuitem', { name: 'Find' }).tap();
      await page.keyboard.type('beneath 60');
      await page.keyboard.press('Enter');
      const found = line(page, 'beneath 60');
      await expect(found).toBeInViewport({ ratio: 1 });
      await expect(found).toHaveClass(/found/);
      const [bar, box] = [await page.locator('.find').boundingBox(), await found.boundingBox()];
      expect(box!.y).toBeGreaterThanOrEqual(bar!.y + bar!.height);
      await page.reload();
      await expect(lines(page).first()).toBeVisible(); // this device remembers the outline
      expect((await names(page))[0]).toBe('root');
    });
  });
}

test.describe('typing on a phone', () => {
  test.use({ viewport: { width: 390, height: 700 }, screen: { width: 390, height: 844 }, hasTouch: true, isMobile: true });
  const field = (page: Page) => page.locator('.title-field');
  const press = (page: Page, name: string) => page.locator('.phone-bar').getByRole('button', { name, exact: true }).tap();
  const levels = (topic: Topic, depth = 0): string[] => [' '.repeat(depth) + topic.title, ...(topic.children?.attached ?? []).flatMap(each => levels(each, depth + 1))];

  test('a list is written line by line, and saved', async ({ page, own, browserName }) => {
    // The others say they have a mouse, also as a phone, so there is no keyboard to hide.
    const hides = browserName === 'chromium';
    const file = join(own.folder, 'List.xmind');
    writeFileSync(file, built([{ title: 'Sheet', rootTopic: t('Shopping') }]).buffer);
    await signIn(page, own);
    await page.goto(`${own.url}/map/List`);
    await outline(page).tap();
    await press(page, '+Topic');
    await expect(field(page)).toBeFocused();
    expect(await field(page).evaluate(each => [getComputedStyle(each).fontSize, (each as HTMLTextAreaElement).inputMode])).toEqual(['16px', hides ? 'text' : '']);
    // The keyboard goes away when the field loses the focus, even for a moment.
    await field(page).evaluate(each => {
      each.addEventListener('blur', () => (each.dataset.left = 'yes'));
    });
    for (const [i, name] of ['Fruit', 'Apples', 'Pears', 'Bread', 'Milk'].entries()) {
      if (i > 0) await page.keyboard.press('Enter');
      await page.keyboard.type(name);
      if (i === 1) await press(page, 'In');
      if (i === 3) await press(page, 'Out');
    }
    await expect(field(page)).toBeFocused();
    expect(await field(page).getAttribute('data-left')).toBeNull();
    await press(page, 'Done');
    await expect(field(page)).toHaveAttribute('data-typing', 'false');
    expect(await field(page).evaluate(each => (each as HTMLTextAreaElement).inputMode)).toBe(hides ? 'none' : '');
    const wanted = ['Shopping', ' Fruit', '  Apples', '  Pears', ' Bread', ' Milk'];
    expect(await names(page)).toEqual(wanted.map(each => each.trim()));
    await expect.poll(() => levels(openXmind(new Uint8Array(readFileSync(file))).sheets[0]!.rootTopic)).toEqual(wanted);
  });

  test('a line end written like a letter starts the next line too', async ({ page, own, browserName }) => {
    test.skip(browserName !== 'chromium', 'only Chrome can imitate an input method');
    const file = join(own.folder, 'List.xmind');
    writeFileSync(file, built([{ title: 'Sheet', rootTopic: t('Shopping') }]).buffer);
    await signIn(page, own);
    await page.goto(`${own.url}/map/List`);
    await outline(page).tap();
    await press(page, '+Topic');
    const cdp = await page.context().newCDPSession(page);
    const write = (text: string) => cdp.send('Input.insertText', { text });
    const compose = (text: string) => cdp.send('Input.imeSetComposition', { text, selectionStart: text.length, selectionEnd: text.length });
    await write('Fruit');
    await write('\n');
    await compose('Bre');
    await compose('Bread');
    await write('Bread');
    await write('\n');
    await compose('Mil');
    await write('Milk\n'); // the word and the line end at once
    await compose('Tea');
    await write('Tea');
    await press(page, 'Done');
    const wanted = ['Shopping', ' Fruit', ' Bread', ' Milk', ' Tea'];
    await expect.poll(() => levels(openXmind(new Uint8Array(readFileSync(file))).sheets[0]!.rootTopic)).toEqual(wanted);
  });

  for (const height of [300, 240])
    test(`the line being typed stays above the buttons in a height of ${height}`, async ({ page }) => {
      await openMap(page, t('root', ...Array.from({ length: 30 }, (_, i) => t(`topic ${i}`))));
      await outline(page).tap();
      await line(page, 'topic 12').locator('.line-title').tap();
      await press(page, '+Topic');
      await page.setViewportSize({ width: 390, height });
      for (let i = 0; i < 4; i++) await page.keyboard.type(`more ${i}\n`);
      await page.keyboard.type('a title that is long enough to need several lines on such a narrow screen, even now');
      const [box, bar] = [(await field(page).boundingBox())!, (await page.locator('.phone-bar').boundingBox())!];
      const frame = (await page.locator('.outline').boundingBox())!;
      expect(box.y).toBeGreaterThanOrEqual(frame.y - 1);
      expect(box.y + box.height).toBeLessThanOrEqual(bar.y + 1);
      expect(bar.y + bar.height).toBeLessThanOrEqual(height);
      expect(await troubles(page)).toEqual([]);
    });
});
