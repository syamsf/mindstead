import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { expect } from '@playwright/test';
import { openXmind, taskOf } from '../packages/core/src/index.ts';
import { built, t, topic } from './helpers.ts';
import { signIn, test } from './server.ts';

test.use({ storageState: { cookies: [], origins: [] } });

for (const timezoneId of ['Asia/Jakarta', 'America/New_York']) {
  test.describe(timezoneId, () => {
    test.use({ timezoneId });

    test('a task is due on the day it was given, from the first minute to the last', async ({ page, own }) => {
      writeFileSync(join(own.folder, 'Garden.xmind'), built([{ title: 'Sheet', rootTopic: t('Garden', t('Sow carrots')) }]).buffer);
      const offset = timezoneId === 'Asia/Jakarta' ? '+07:00' : '-05:00';
      const at = (time: string) => page.clock.setFixedTime(new Date(`${time}${offset}`));
      await at('2027-03-08T12:00');
      await signIn(page, own);
      await page.getByRole('link', { name: 'Garden' }).click();
      await topic(page, 'Sow carrots').click();
      await page.getByRole('combobox', { name: 'Task' }).selectOption({ label: 'Planned' });
      await page.getByLabel('Due', { exact: true }).fill('2027-03-10');
      await page.keyboard.press('Enter');
      await expect(page.getByRole('tree').getByText('Mar 10, 2027')).toBeVisible();
      await expect(page.getByText('Saved', { exact: true })).toBeVisible();

      const groupAt = async (time: string) => {
        await at(time);
        await page.goto(`${own.url}/due`);
        await expect(page.getByRole('link', { name: 'Sow carrots' })).toBeVisible();
        return page.getByRole('heading', { level: 2 }).textContent();
      };
      expect(await groupAt('2027-03-09T23:55')).toBe('Next 7 days (1)');
      expect(await groupAt('2027-03-10T00:05')).toBe('Today (1)');
      expect(await groupAt('2027-03-10T23:55')).toBe('Today (1)');
      expect(await groupAt('2027-03-11T00:05')).toBe('Late (1)');
      await expect(page.locator('.task time')).toHaveText('10 Mar');
    });
  });
}

test('ticking a task off changes the map that is open in another tab', async ({ page, own }) => {
  const task = (content: object) => ({ extensions: [{ provider: 'org.xmind.ui.task', content }] });
  const file = join(own.folder, 'House.xmind');
  writeFileSync(file, built([{ title: 'Sheet', rootTopic: t('House', { ...t('Call'), id: 'call', ...task({ status: 'todo' }) } as never, t('Other')) }]).buffer);
  await signIn(page, own);
  await page.getByRole('link', { name: 'House' }).click();
  await expect(page.getByRole('tree').getByRole('checkbox')).not.toBeChecked();

  const list = await page.context().newPage();
  await list.goto(`${own.url}/due`);
  await list.getByRole('button', { name: 'Without a date (1)' }).click();
  await list.getByRole('checkbox', { name: 'Call' }).click();
  await expect(list.locator('.task.done')).toHaveCount(1);
  await page.bringToFront();
  await expect(page.getByRole('tree').getByRole('checkbox')).toBeChecked({ timeout: 15_000 });
  const topics = openXmind(new Uint8Array(readFileSync(file))).sheets[0]!.rootTopic.children!.attached!;
  expect(topics.map(taskOf)).toEqual([{ kind: 'check', isDone: true }, null]);

  await list.bringToFront();
  await list.getByRole('link', { name: 'Call' }).click();
  await expect(topic(list, 'Call')).toHaveAttribute('aria-selected', 'true');
});
