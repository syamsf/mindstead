import { expect, test } from '@playwright/test';
import { built, open, openMap, selected, t, topic, type T } from './helpers.ts';

test('an address opens in a tab of its own, which cannot reach the map', async ({ page, context, baseURL }) => {
  await openMap(page, t('root', t('one')));
  await topic(page, 'one').click();
  const address = `${baseURL}/`;
  await page.getByLabel('Web address').fill(address);
  await page.getByLabel('Web address').press('Enter');
  const waiting = context.waitForEvent('page');
  await topic(page, 'one').getByRole('button', { name: `Open ${address}` }).click();
  const other = await waiting;
  await other.waitForLoadState();
  expect(other.url()).toBe(address);
  expect(await other.evaluate(() => window.opener)).toBeNull();
  expect(await selected(page)).toEqual(['one']);
});

test('a topic chosen from the list is linked, reached and still linked after a reload', async ({ page }) => {
  const many: T[] = Array.from({ length: 60 }, (_, i) => t(`topic ${i}`));
  const far = { title: 'deep', branch: 'folded', children: { attached: [t('target', t('beneath'))] } };
  await open(page, built([{ title: 'One', rootTopic: t('root', t('one')) }, { title: 'Two', rootTopic: { title: 'other', children: { attached: [...many, far] } } }]));
  await topic(page, 'one').click();
  await page.getByRole('button', { name: 'Choose a topic…' }).click();
  await page.keyboard.type('targ');
  await page.keyboard.press('Enter');
  const arrow = topic(page, 'one').getByRole('button', { name: 'Go to “target”' });
  await expect(arrow).toBeVisible();
  await expect(page.locator('.save-state')).toHaveText('Saved');
  await page.reload();
  await arrow.click();
  await expect(topic(page, 'target')).toBeInViewport({ ratio: 1 });
  expect(await selected(page)).toEqual(['target']);
  await page.keyboard.press('Tab'); // keys act on the map right away
  await expect(topic(page, 'Subtopic 2')).toBeVisible();
});

test('a link that runs code does nothing', async ({ page, context }) => {
  let pages = 0;
  context.on('page', () => pages++);
  await openMap(page, { title: 'root', children: { attached: [{ title: 'bad', href: 'java\nscript:document.title="ran"' }] } });
  await topic(page, 'bad').getByRole('button', { name: 'This kind of link cannot be opened here.' }).click();
  await page.waitForTimeout(300);
  expect(pages).toBe(0);
  expect(await page.title()).not.toBe('ran');
});
