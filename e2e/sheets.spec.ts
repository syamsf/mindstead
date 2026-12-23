import { expect, test } from '@playwright/test';
import { built, dragTo, open, t } from './helpers.ts';

test('tabs can be dragged into another order', async ({ page }) => {
  await page.goto('/');
  await open(page, built(['One', 'Two', 'Three'].map((title, i) => ({ id: `s${i}`, title, rootTopic: t(title) }))));
  const tabs = page.getByRole('tab');
  await expect(tabs).toHaveText(['One', 'Two', 'Three']);
  const center = async (name: string, dx = 0) => {
    const { x, y, width, height } = (await page.getByRole('tab', { name }).boundingBox())!;
    return { x: x + width / 2 + dx, y: y + height / 2 };
  };
  await dragTo(page, await center('One'), await center('Three', 8));
  await page.mouse.up();
  await expect(tabs).toHaveText(['Two', 'Three', 'One']);
  await expect(page.getByRole('tab', { selected: true })).toHaveText('One');
  await dragTo(page, await center('Three'), await center('Two', -8));
  await page.mouse.up();
  await expect(tabs).toHaveText(['Three', 'Two', 'One']);
  await expect(page.getByRole('tab', { selected: true })).toHaveText('One');
  await page.keyboard.press('Control+z');
  await page.keyboard.press('Control+z');
  await expect(tabs).toHaveText(['One', 'Two', 'Three']);
});

test('the sheet menu is fully visible above its tab', async ({ page }) => {
  await page.goto('/');
  await open(page, built([{ title: 'One', rootTopic: t('One') }]));
  await page.getByRole('button', { name: 'Sheet options' }).click();
  await expect(page.getByRole('menu')).toBeInViewport({ ratio: 1 });
  await page.getByRole('menuitem', { name: 'Duplicate' }).click(); // and nothing covers it
  await expect(page.getByRole('tab')).toHaveText(['One', 'One copy']);
});
