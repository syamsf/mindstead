import { expect, type Page } from '@playwright/test';
import { SAMPLE, topic } from './helpers.ts';
import { test } from './server.ts';

test.use({ storageState: { cookies: [], origins: [] } });

async function signIn(page: Page, own: { url: string; password: string }) {
  await page.goto(own.url);
  await page.getByLabel('Password').fill(own.password);
  await page.keyboard.press('Enter');
  await expect(page.getByRole('button', { name: 'New map' })).toBeVisible();
}

test('sign in, make a map, find it with its picture, sign out', async ({ page, own }) => {
  const outside: string[] = [];
  const errors: string[] = [];
  page.on('request', r => {
    if (!r.url().startsWith(own.url) && !/^(blob|data):/.test(r.url())) outside.push(r.url());
  });
  page.on('pageerror', e => errors.push(e.message));
  page.on('console', m => m.type() === 'error' && errors.push(m.text()));

  await page.goto(`${own.url}/folder/Work`);
  await expect(page.getByLabel('Password')).toBeFocused();
  await page.keyboard.type(own.password);
  await page.getByRole('button', { name: 'Sign in' }).click();
  // The browser itself reports the first answer, which was that a password is needed.
  await expect(page.getByText('No maps here yet.')).toBeVisible();
  expect(errors.splice(0).every(text => text.includes('401'))).toBe(true);

  await page.goto(own.url);
  await page.getByRole('button', { name: 'New map' }).click();
  await expect(page.getByLabel('Name')).toBeFocused();
  await page.keyboard.type('v1.2 100% #1?');
  await page.keyboard.press('Enter');
  await expect(topic(page, 'v1.2 100% #1?')).toBeVisible();
  await page.reload();
  await expect(topic(page, 'v1.2 100% #1?')).toBeVisible();

  await page.getByRole('button', { name: 'Maps' }).click();
  const card = page.getByRole('link', { name: 'v1.2 100% #1?' });
  await expect(card).toBeVisible();
  await expect.poll(() => card.locator('img').evaluate((img: HTMLImageElement) => img.complete && img.naturalWidth)).toBe(480);

  await page.goBack();
  await expect(topic(page, 'v1.2 100% #1?')).toBeVisible();
  await page.goForward();
  await expect(card).toBeVisible();

  await page.getByRole('button', { name: 'More' }).click();
  await page.getByRole('menuitem', { name: 'Sign out' }).click();
  await expect(page.getByLabel('Password')).toBeVisible();
  expect(outside).toEqual([]);
  expect(errors.filter(text => !text.includes('401'))).toEqual([]);
});

test('upload, rename, download and delete', async ({ page, own }) => {
  await signIn(page, own);
  await page.getByLabel('Upload maps').setInputFiles(SAMPLE);
  const options = (name: string) => page.getByRole('button', { name: `Options for ${name}` });
  await options('xmind-2026').click();
  await page.getByRole('menuitem', { name: 'Rename' }).click();
  await page.keyboard.type('Größe 🚀'); // the old name is selected
  await page.keyboard.press('Enter');
  await options('Größe 🚀').click();
  const downloading = page.waitForEvent('download');
  await page.getByRole('menuitem', { name: 'Download' }).click();
  expect((await downloading).suggestedFilename()).toBe('Größe 🚀.xmind');
  await options('Größe 🚀').click();
  await page.getByRole('menuitem', { name: 'Delete' }).click();
  await page.keyboard.press('Escape');
  await expect(page.getByRole('dialog')).toHaveCount(0);
  await options('Größe 🚀').click();
  await page.getByRole('menuitem', { name: 'Delete' }).click();
  await page.getByRole('button', { name: 'Delete' }).click();
  await expect(page.getByText('No maps here yet.')).toBeVisible();
});
