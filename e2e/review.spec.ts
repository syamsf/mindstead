import { copyFileSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { expect } from '@playwright/test';
import { openXmind, sheetTitle, titleOf } from '../packages/core/src/index.ts';
import { signIn, test } from './server.ts';

test.use({ storageState: { cookies: [], origins: [] }, viewport: { width: 1500, height: 900 } }); // wide enough for all buttons

for (const name of ['xmind-2026', 'xmind-zen'])
  test(`a review of every sheet of ${name} leaves the file as it was`, async ({ page, own }) => {
    const [from, file] = [`packages/core/test/fixtures/${name}.xmind`, join(own.folder, 'Sample.xmind')];
    copyFileSync(from, file);
    const errors: string[] = [];
    page.on('pageerror', error => errors.push(error.message));
    page.on('request', request => request.method() !== 'GET' && request.method() !== 'HEAD' && request.url().includes('/api/map') && errors.push(`${request.method()} ${request.url()}`));
    await signIn(page, own);
    await page.goto(`${own.url}/map/Sample`);
    for (const [index, sheet] of openXmind(new Uint8Array(readFileSync(from))).sheets.entries()) {
      const tab = page.getByRole('tab').nth(index);
      await tab.click();
      await expect(tab).toHaveAttribute('aria-selected', 'true');
      const before = await page.locator('[data-key]').count();
      const review = page.getByRole('button', { name: 'Review' });
      if (await review.isDisabled()) continue;
      await review.click();
      const bar = page.locator('.review');
      const count = Number(/of (\d+)/.exec((await bar.getByRole('status').textContent())!)![1]);
      const center = titleOf(sheet.rootTopic);
      const shown = await page.locator('[data-key] > text').allTextContents();
      expect(shown.filter(title => title !== '' && title !== center && !title.startsWith(center)).length, sheetTitle(sheet, index)).toBeLessThan(before);
      for (let i = 0; i < Math.min(10, count); i++) {
        await expect(bar.getByRole('status')).toHaveText(`${i + 1} of ${count}`);
        await page.keyboard.press('Space');
        await page.keyboard.press(i % 3 === 2 ? 'Backspace' : 'Enter');
      }
      await expect(bar.getByRole('status')).toHaveText(count <= 10 ? /known/ : `11 of ${count}`);
      await page.keyboard.press('Escape');
      await expect(bar).toHaveCount(0);
      await expect(page.locator('[data-key]')).toHaveCount(before);
    }
    await page.getByRole('button', { name: 'Maps' }).click();
    await expect(page.getByRole('link', { name: 'Sample' })).toBeVisible();
    expect(errors).toEqual([]);
    expect(readFileSync(file).equals(readFileSync(from))).toBe(true);
  });
