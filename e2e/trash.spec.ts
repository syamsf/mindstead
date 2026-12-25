import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { expect, type Page } from '@playwright/test';
import { built, t, topic, troubles } from './helpers.ts';
import { signIn, test } from './server.ts';

test.use({ storageState: { cookies: [], origins: [] } });

const mapOf = (title: string) => built([{ title: 'Sheet', rootTopic: t(title) }]).buffer;

for (const [name, viewport] of Object.entries({ phone: { width: 390, height: 844 }, 'small phone': { width: 320, height: 568 }, computer: { width: 1280, height: 800 } })) {
  test.describe(name, () => {
    const isPhone = viewport.width < 700;
    test.use({ viewport, hasTouch: isPhone });

    test('what was deleted can be put back or deleted for good', async ({ page, own }) => {
      const choose = async (options: string, item: string) => {
        await page.getByRole('button', { name: `Options for ${options}`, exact: true }).click();
        await page.getByRole('menuitem', { name: item }).click();
      };
      const fits = async (of: Page) => {
        if (isPhone) expect(await troubles(of)).toEqual([]);
      };
      mkdirSync(join(own.folder, 'Work'));
      writeFileSync(join(own.folder, 'Garden.xmind'), mapOf('Garden'));
      writeFileSync(join(own.folder, 'Work', 'A plan with a name that is much too long for one line on a phone.xmind'), mapOf('Plan'));
      await signIn(page, own);
      await fits(page);
      for (const each of ['Garden', 'Work']) {
        await choose(each, 'Delete');
        await expect(page.getByRole('dialog')).toContainText('to the trash, and can be put back from there.');
        await page.getByRole('button', { name: 'Delete', exact: true }).click();
        await expect(page.getByRole('link', { name: each })).toHaveCount(0);
      }
      const trash = join(own.folder, '.mindmap', 'trash');
      expect(readdirSync(trash)).toHaveLength(2);

      await page.getByRole('link', { name: 'Trash' }).click();
      await expect(page.locator('.trashed-name')).toHaveText(['Work', 'Garden']);
      await fits(page);
      await page.screenshot({ path: test.info().outputPath('trash.png') });
      await page.getByRole('listitem').filter({ hasText: 'Garden' }).getByRole('button', { name: 'Put back' }).click();
      await expect(page.getByRole('status')).toHaveText('Garden is back.');
      expect(readFileSync(join(own.folder, 'Garden.xmind'))).toEqual(mapOf('Garden'));

      await choose('Work', 'Delete for good');
      await fits(page);
      await page.getByRole('dialog', { name: 'Delete Work for good?' }).getByRole('button', { name: 'Delete for good' }).click();
      await expect(page.getByText('The trash is empty.')).toBeVisible();
      expect([readdirSync(trash), existsSync(join(own.folder, 'Work'))]).toEqual([[], false]);

      await page.getByRole('link', { name: 'Maps' }).click();
      await page.getByRole('link', { name: 'Garden' }).click();
      await expect(topic(page, 'Garden')).toBeVisible();
    });
  });
}
