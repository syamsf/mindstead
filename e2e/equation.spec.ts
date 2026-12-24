import { expect, test, type Page } from '@playwright/test';
import { openMap, t, topic } from './helpers.ts';

const field = (page: Page) => page.getByRole('textbox', { name: 'LaTeX' });
const picture = (page: Page, title: string) => topic(page, title).locator('image');
async function openField(page: Page, title: string) {
  await topic(page, title).click();
  await page.getByRole('button', { name: 'Equation section' }).click();
  await field(page).click();
}

test('the large part that draws equations is only loaded with the first one', async ({ page }) => {
  const asked: string[] = [];
  page.on('request', request => asked.push(request.url()));
  const isLoaded = () => asked.some(url => /mathjax/i.test(url));
  await openMap(page, t('root', t('a')));
  await openField(page, 'a');
  expect(asked.length).toBeGreaterThan(0);
  expect(isLoaded()).toBe(false);
  await page.keyboard.type('E = mc^2');
  await expect(picture(page, 'a')).toBeVisible();
  expect(isLoaded()).toBe(true);
  const origin = new URL(page.url()).origin;
  expect(asked.filter(url => /^http/.test(url) && !url.startsWith(origin))).toEqual([]);
});

test('a mistake leaves the map as it was, and the equation is saved', async ({ page }) => {
  await openMap(page, t('root', t('a')));
  await openField(page, 'a');
  await page.keyboard.type('\\sqrt{x}');
  await expect(picture(page, 'a')).toBeVisible();
  // Whether the browser can draw it as well.
  const drawn = await picture(page, 'a').evaluate(async element => {
    const image = new Image();
    image.src = element.getAttribute('href')!;
    await image.decode();
    return image.naturalWidth;
  });
  expect(drawn).toBeGreaterThan(10);
  const before = await picture(page, 'a').getAttribute('width');
  await page.keyboard.press('Control+a');
  await page.keyboard.type('\\frac{a');
  await expect(page.getByRole('alert')).toHaveText('Missing close brace');
  expect(await picture(page, 'a').getAttribute('width')).toBe(before);
  await page.keyboard.type('}{b}');
  await expect(page.getByRole('alert')).toHaveCount(0);
  await expect.poll(() => picture(page, 'a').getAttribute('width')).not.toBe(before);
  await page.keyboard.press('Escape');
  await expect(page.locator('.save-state')).toHaveText('Saved');
  await page.reload();
  await expect(picture(page, 'a')).toBeVisible();
  await topic(page, 'a').click();
  await expect(field(page)).toHaveValue('\\frac{a}{b}');
});

test('an equation is not lost by leaving while the part that draws it is still loading', async ({ page }) => {
  await page.route(/mathjax/i, async route => {
    await new Promise(resolve => setTimeout(resolve, 3_000));
    await route.continue();
  });
  await openMap(page, t('root', t('a')));
  const map = page.url();
  await openField(page, 'a');
  await page.keyboard.type('E = mc^2');
  await page.getByRole('button', { name: 'Maps', exact: true }).click();
  await page.getByRole('button', { name: 'New map' }).waitFor();
  await page.waitForTimeout(3_000);
  await page.goto(map);
  await expect(picture(page, 'a')).toBeVisible();
  await topic(page, 'a').click();
  await expect(field(page)).toHaveValue('E = mc^2');
});
