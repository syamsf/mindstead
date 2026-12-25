import { expect, type Page } from '@playwright/test';
import { openMap, t, troubles, type T } from './helpers.ts';
import { test } from './server.ts';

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
