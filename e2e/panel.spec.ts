import { expect, test, type Page } from '@playwright/test';
import { centerOf, dragTo, keyOf, openMap, selected, shape, t, topic } from './helpers.ts';

const panel = (page: Page) => page.getByRole('complementary', { name: 'Topic options' });
const sheetPanel = (page: Page) => page.getByRole('complementary', { name: 'Sheet options' });
const isSaved = (page: Page) => expect(page.locator('header')).toContainText('Saved');
const checkbox = (page: Page, title: string) => topic(page, title).getByRole('checkbox', { name: 'Done' });
const todo = (title: string) => ({ ...t(title), extensions: [{ provider: 'org.xmind.ui.task', content: { status: 'todo' } }] });

test('a checkbox on the map is ticked without selecting or moving its topic', async ({ page }) => {
  await openMap(page, t('root', todo('a'), t('b')));
  await topic(page, 'b').click();
  await checkbox(page, 'a').click();
  await expect(checkbox(page, 'a')).toHaveAttribute('aria-checked', 'true');
  expect(await selected(page)).toEqual(['b']);

  const { x, y, width, height } = (await checkbox(page, 'a').boundingBox())!;
  await dragTo(page, { x: x + width / 2, y: y + height / 2 }, await centerOf(page, 'b'));
  await expect(page.locator('.drag')).toHaveCount(0);
  await page.mouse.up();
  expect(await keyOf(page, 'a')).toBe('r.0');
  expect(await selected(page)).toEqual(['b']);
});

test('colors, labels, markers and tasks are still there after a reload', async ({ page }) => {
  await openMap(page, t('root', t('a', t('a0')), t('b')));
  await topic(page, 'a').click();
  await panel(page).getByRole('button', { name: 'Color #3f73c9' }).click();
  await panel(page).getByLabel('Add a label').fill('urgent');
  await page.keyboard.press('Enter');
  await panel(page).getByRole('button', { name: 'Add a marker' }).click();
  await panel(page).getByRole('button', { name: 'Priority 2', exact: true }).click();
  await panel(page).getByLabel('Task', { exact: true }).selectOption('Checkbox');
  await panel(page).getByRole('checkbox', { name: 'Done' }).click();

  const check = async () => {
    await expect(shape(page, 'a')).toHaveAttribute('fill', '#3f73c9');
    await expect(topic(page, 'a').locator('text', { hasText: 'urgent' })).toBeVisible();
    await expect(checkbox(page, 'a')).toHaveAttribute('aria-checked', 'true');
    await topic(page, 'a').click();
    await expect(panel(page).getByRole('button', { name: 'Remove Priority 2' })).toBeVisible();
  };
  await check();
  await isSaved(page);
  await page.reload();
  await check();
});

test('a real color picker reports to the topic it was opened for', async ({ page }) => {
  await openMap(page, t('root', t('a'), t('b')));
  await topic(page, 'a').click();
  await panel(page).getByLabel('Other color').fill('#112233');
  await expect(shape(page, 'a')).toHaveAttribute('fill', '#112233');
  await page.keyboard.press('Control+z');
  await expect(shape(page, 'a')).not.toHaveAttribute('fill', '#112233');
});

test('after choosing from a list, the keyboard acts on the map again', async ({ page }) => {
  await openMap(page, t('root', t('a')));
  await topic(page, 'a').click();
  const size = panel(page).getByLabel('Text size');
  await size.focus();
  await page.keyboard.press('ArrowDown'); // with the keyboard, the list keeps the focus
  await expect(page.locator('.panel select:focus, .panel option:focus')).toHaveCount(1);
  await page.keyboard.press('Delete');
  await expect(topic(page, 'a')).toBeVisible();
});

test.describe('lists to choose from', () => {
  test.beforeEach(async ({ page }) => {
    await openMap(page, t('root', t('a'), t('b')));
    const canStyle = await page.evaluate(() => CSS.supports('appearance: base-select'));
    test.skip(!canStyle, 'this browser draws the open list itself');
    await topic(page, 'a').click();
  });
  const list = (page: Page) => panel(page).getByLabel('Shape', { exact: true });
  const isOpen = (page: Page) => list(page).evaluate(select => select.matches(':open'));

  test('look like the menus of the app', async ({ page }) => {
    await list(page).click();
    const look = await list(page).evaluate(select => {
      const [box, row] = [getComputedStyle(select, '::picker(select)'), getComputedStyle(select.querySelector('option:checked')!)];
      return { appearance: box.appearance, radius: box.borderTopLeftRadius, border: box.borderTopColor, rowRadius: row.borderTopLeftRadius };
    });
    expect(look).toEqual({ appearance: 'base-select', radius: '8px', border: 'rgb(223, 227, 230)', rowRadius: '6px' });
  });

  test('after choosing with the mouse, the keyboard acts on the map again', async ({ page }) => {
    await list(page).click();
    const ellipse = list(page).getByRole('option', { name: 'Ellipse' });
    await ellipse.hover();
    await page.mouse.down();
    await expect(page.locator('.panel :focus')).toHaveCount(1); // not yet, because the list is still open
    await page.mouse.up();
    await expect(list(page)).toHaveValue('ellipse');
    expect(await isOpen(page)).toBe(false);
    await page.keyboard.press('Delete');
    await expect(topic(page, 'a')).toHaveCount(0);
  });

  test('keys work inside the list and Escape closes only the list', async ({ page }) => {
    await list(page).focus();
    await page.keyboard.press('Space');
    await expect.poll(() => isOpen(page)).toBe(true);
    await page.keyboard.press('Delete');
    await expect(topic(page, 'a')).toBeVisible();
    await page.keyboard.press('Escape');
    await expect.poll(() => isOpen(page)).toBe(false);
    await expect(list(page)).toBeFocused();
    const before = await list(page).inputValue();
    await page.keyboard.press('Space');
    await page.keyboard.press('ArrowDown');
    await page.keyboard.press('Enter');
    await expect(list(page)).not.toHaveValue(before);
    await expect(list(page)).toBeFocused();
    await page.keyboard.press('Escape');
    await expect(list(page)).not.toBeFocused();
  });
});

test('the panel stays closed after a reload', async ({ page }) => {
  await openMap(page, t('root', t('a')));
  await expect(sheetPanel(page)).toBeVisible();
  await page.getByRole('button', { name: 'Panel' }).click();
  await expect(sheetPanel(page)).toHaveCount(0);
  await page.reload();
  await expect(page.getByRole('tree')).toBeVisible();
  await expect(sheetPanel(page)).toHaveCount(0);
});

/** The dates of the first main topic, as the panel shows them. */
const dates = async (page: Page) => [await panel(page).getByLabel('Start').inputValue(), await panel(page).getByLabel('Due').inputValue()];
const planned = (title: string) => {
  const [start, due] = [new Date(2027, 2, 15).getTime(), new Date(2027, 2, 18, 23, 59, 59).getTime()];
  return { ...t(title), extensions: [{ provider: 'org.xmind.ui.task', content: { start, due, duration: 4 * 86_400_000, progress: 0 } }] };
};

test('typing one date digit by digit leaves the other one alone', async ({ page, browserName }) => {
  await openMap(page, t('root', planned('a'), t('b')));
  await topic(page, 'a').click();
  const due = panel(page).getByLabel('Due');
  await due.focus();
  // Each part begins with a digit that is a complete month or day too. Safari does not go on to the next part by itself.
  for (const [i, part] of ['12', '25', '2027'].entries()) {
    if (i > 0 && browserName === 'webkit') await page.keyboard.press('Tab');
    await page.keyboard.type(part);
  }
  await page.keyboard.press('Enter');
  expect(await dates(page)).toEqual(['2027-03-15', '2027-12-25']);
  await page.keyboard.press('Control+z');
  await topic(page, 'b').click();
  await topic(page, 'a').click();
  await due.focus();
  await page.keyboard.press('Tab'); // on to the day
  await page.keyboard.type('25');
  await topic(page, 'b').click();
  await topic(page, 'a').click();
  expect((await dates(page))[0]).toBe('2027-03-15');
  expect((await dates(page))[1]).toMatch(/-25$/);
});

test('a date that is cleared stays cleared when another topic is clicked', async ({ page }) => {
  await openMap(page, t('root', planned('a'), t('b')));
  await topic(page, 'a').click();
  await panel(page).getByLabel('Due').focus();
  for (const key of ['Backspace', 'Tab', 'Backspace', 'Tab', 'Backspace']) await page.keyboard.press(key);
  await topic(page, 'b').click();
  await topic(page, 'a').click();
  expect(await dates(page)).toEqual(['2027-03-15', '']);
});

test('moving through the calendar changes nothing until a day is chosen', async ({ page, browserName }) => {
  test.skip(browserName !== 'chromium', 'tests cannot reach the calendar of other browsers');
  await openMap(page, t('root', planned('a')));
  await topic(page, 'a').click();
  const due = panel(page).getByLabel('Due');
  const openCalendar = async () => {
    await due.scrollIntoViewIfNeeded();
    const { x, y, width, height } = (await due.boundingBox())!;
    await page.mouse.click(x + width - 14, y + height / 2);
  };
  const undo = page.getByRole('button', { name: 'Undo' });
  await openCalendar();
  await expect(async () => {
    await page.keyboard.press('ArrowUp'); // a week earlier, which is before the start
    expect(await due.inputValue()).not.toBe('2027-03-18');
  }).toPass();
  await expect(undo).toBeDisabled();
  await page.keyboard.press('Escape');
  await expect(due).toHaveValue('2027-03-18');

  await openCalendar();
  await expect(async () => {
    await page.keyboard.press('ArrowDown');
    expect(await due.inputValue()).not.toBe('2027-03-18');
  }).toPass();
  await expect(undo).toBeDisabled();
  await page.keyboard.press('Enter');
  await expect(undo).toBeEnabled();
  expect((await dates(page))[0]).toBe('2027-03-15');
});
