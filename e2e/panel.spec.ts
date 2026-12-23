import { expect, test, type Page } from '@playwright/test';
import { centerOf, dragTo, keyOf, openMap, selected, shape, t, topic } from './helpers.ts';

const panel = (page: Page) => page.getByRole('complementary', { name: 'Topic options' });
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
  await expect(size).toBeFocused();
  await page.keyboard.press('Delete');
  await expect(topic(page, 'a')).toBeVisible();
});

test('the panel stays closed after a reload', async ({ page }) => {
  await openMap(page, t('root', t('a')));
  await expect(panel(page)).toBeVisible();
  await page.getByRole('button', { name: 'Panel' }).click();
  await expect(panel(page)).toHaveCount(0);
  await page.reload();
  await expect(page.getByRole('tree')).toBeVisible();
  await expect(panel(page)).toHaveCount(0);
});
