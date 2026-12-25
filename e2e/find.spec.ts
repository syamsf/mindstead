import { writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { expect, type Page } from '@playwright/test';
import { built, selected, shape, t, thousandTopics, topic } from './helpers.ts';
import { signIn, test } from './server.ts';

test.use({ storageState: { cookies: [], origins: [] } });

/** Whether all of the topic can be seen, beside the field for finding topics if that is open. */
async function isInView(page: Page, title: string) {
  const [box, canvas] = [(await shape(page, title).boundingBox())!, (await page.locator('.canvas').boundingBox())!];
  const bar = page.locator('.find');
  const top = (await bar.count()) > 0 ? await bar.boundingBox().then(b => b!.y + b!.height) : canvas.y;
  return box.x >= canvas.x && box.y >= top && box.x + box.width <= canvas.x + canvas.width && box.y + box.height <= canvas.y + canvas.height;
}

test('from the home page to a topic in a collapsed branch of 1,000 topics, and back to the results', async ({ page, own }) => {
  const root = thousandTopics();
  const branch = root.children!.attached[4]!;
  Object.assign(branch, { branch: 'folded' });
  Object.assign(branch.children!.attached[7]!.children!.attached[2]!, { title: 'The hidden gate', id: 'gate' });
  writeFileSync(join(own.folder, 'Everything.xmind'), built([{ title: 'First', rootTopic: t('other') }, { title: 'Second', rootTopic: root }]).buffer);
  await signIn(page, own);
  await page.getByRole('searchbox').fill('hidden gate');
  await page.getByRole('list', { name: 'Topics' }).getByRole('link', { name: 'The hidden gate' }).click();
  await expect(topic(page, 'The hidden gate')).toBeVisible();
  expect(await selected(page)).toEqual(['The hidden gate']);
  await expect.poll(() => isInView(page, 'The hidden gate')).toBe(true);
  expect((await topic(page, 'The hidden gate').locator('text').first().boundingBox())!.height).toBeGreaterThan(10);

  // The address works by itself, too.
  await page.reload();
  await expect.poll(() => selected(page)).toEqual(['The hidden gate']);
  await page.goBack();
  await expect(page.getByRole('searchbox')).toHaveValue('hidden gate');
  await expect(page.getByRole('list', { name: 'Topics' }).getByRole('link')).toHaveCount(1);
});

test('Ctrl+F goes from match to match on a large map', async ({ page, own }) => {
  const root = thousandTopics();
  for (const [a, b] of [[1, 3], [6, 8]] as const) root.children!.attached[a]!.children!.attached[b]!.children!.attached[5]!.title = `needle ${a}`;
  writeFileSync(join(own.folder, 'Everything.xmind'), built([{ title: 'Sheet', rootTopic: root }]).buffer);
  await signIn(page, own);
  await page.getByRole('link', { name: 'Everything' }).click();
  await expect(page.getByRole('tree')).toBeVisible();
  await page.keyboard.press('ControlOrMeta+f');
  await page.keyboard.type('needle');
  await expect(page.getByText('2 found')).toBeVisible();
  await expect(page.locator('.outlined')).toHaveCount(2);
  for (const [text, title] of [['1 of 2', 'needle 1'], ['2 of 2', 'needle 6'], ['1 of 2', 'needle 1']] as const) {
    await page.keyboard.press('Enter');
    await expect(page.getByText(text)).toBeVisible();
    expect(await selected(page)).toEqual([title]);
    await expect.poll(() => isInView(page, title)).toBe(true);
  }
  await page.keyboard.press('Escape');
  await expect(page.locator('.outlined')).toHaveCount(0);
  await expect(page.getByLabel('Topic text')).toBeFocused();
});
