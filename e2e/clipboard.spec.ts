import { expect, test, type Page } from '@playwright/test';
import { built, keyOf, open, openMap, pasteInto, selected, t, titles, topic } from './helpers.ts';

const map = { ...t('root', t('a', t('a0')), t('b'), t('c')), structureClass: 'org.xmind.ui.logic.right' };
const press = (page: Page, ...keys: string[]) => keys.reduce((done, key) => done.then(() => page.keyboard.press(key)), Promise.resolve());

/** Puts text on the clipboard the way another program would. */
async function copyText(page: Page, text: string) {
  const other = await page.context().newPage();
  await other.setContent('<textarea></textarea>');
  await other.locator('textarea').fill(text);
  await other.locator('textarea').press('Control+a');
  await other.locator('textarea').press('Control+c');
  await other.close();
  await page.bringToFront();
}

test('copies and pastes a branch, each paste one step to undo', async ({ page }) => {
  await openMap(page, map);
  await topic(page, 'a').click();
  await press(page, 'Control+c');
  await topic(page, 'b').click();
  await press(page, 'Control+v');
  expect(await titles(page)).toEqual(['root', 'a', 'a0', 'b', 'a', 'a0', 'c']);
  expect(await selected(page)).toEqual(['a']);
  await press(page, 'Control+z');
  expect(await titles(page)).toEqual(['root', 'a', 'a0', 'b', 'c']);
});

test('cuts and pastes a branch, one step each', async ({ page }) => {
  await openMap(page, map);
  await topic(page, 'a').click();
  await press(page, 'Control+x');
  expect(await titles(page)).toEqual(['root', 'b', 'c']);
  await topic(page, 'c').click();
  await press(page, 'Control+v');
  expect(await keyOf(page, 'a0')).toBe('r.1.0.0');
  await press(page, 'Control+z');
  expect(await titles(page)).toEqual(['root', 'b', 'c']);
  await press(page, 'Control+z');
  expect(await titles(page)).toEqual(['root', 'a', 'a0', 'b', 'c']);
});

test('the central topic can be copied but not cut', async ({ page }) => {
  await openMap(page, map);
  await topic(page, 'root').click();
  await press(page, 'Control+x');
  expect(await titles(page)).toEqual(['root', 'a', 'a0', 'b', 'c']);
  await press(page, 'Control+c');
  await topic(page, 'c').click();
  await press(page, 'Control+v');
  expect(await titles(page)).toEqual(['root', 'a', 'a0', 'b', 'c', 'root', 'a', 'a0', 'b', 'c']);
});

test('pastes into another file and another tab', async ({ page }) => {
  await openMap(page, map);
  await topic(page, 'a').click();
  await press(page, 'Control+c');
  await open(page, built([{ rootTopic: t('other') }]));
  await expect(topic(page, 'other')).toBeVisible();
  await press(page, 'Control+v'); // nothing is selected, so it goes beneath the central topic
  expect(await titles(page)).toEqual(['other', 'a', 'a0']);

  const tab = await page.context().newPage();
  await openMap(tab, t('tab'));
  await topic(tab, 'tab').click();
  await press(tab, 'Control+v');
  expect(await titles(tab)).toEqual(['tab', 'a', 'a0']);
});

test('pastes indented text as topics, and as text into a title', async ({ page }) => {
  await openMap(page, map);
  await copyText(page, 'one\n\ttwo\nthree');
  await topic(page, 'c').click();
  await press(page, 'Control+v');
  expect(await titles(page)).toEqual(['root', 'a', 'a0', 'b', 'c', 'one', 'two', 'three']);

  await copyText(page, 'XYZ');
  await topic(page, 'b').click();
  await press(page, 'F2', 'Control+v', 'Enter');
  await expect(topic(page, 'bXYZ')).toBeVisible();
});

test('copying inside a title takes the text only', async ({ page }) => {
  await openMap(page, map);
  await topic(page, 'a').click();
  await press(page, 'F2', 'Control+a', 'Control+c', 'Escape');
  await topic(page, 'c').click();
  await press(page, 'Control+v');
  expect(await titles(page)).toEqual(['root', 'a', 'a0', 'b', 'c', 'a']);
});

test('says so when a file was too large to copy', async ({ page, browserName }) => {
  test.skip(browserName === 'firefox', 'without a window, Firefox forgets our own kind of clipboard contents');
  const picture = { rootTopic: { title: 'root', children: { attached: [{ title: 'photo', image: { src: 'xap:resources/big.png' } }] } } };
  await open(page, built([picture], 'one.xmind', { 'resources/big.png': new Uint8Array(11_000_000) }));
  await topic(page, 'photo').click();
  await press(page, 'Control+c', 'Control+v');
  const message = page.getByText('Too large to copy: 1 picture. Open the original map to get what is missing.');
  await expect(message).toHaveCount(0); // the same map still has it
  await press(page, 'Control+z');
  page.on('dialog', dialog => void dialog.accept());
  await open(page, built([{ rootTopic: t('other') }]));
  await expect(topic(page, 'other')).toBeVisible();
  await press(page, 'Control+v');
  await expect(message).toBeVisible();
  await page.getByRole('button', { name: 'Dismiss' }).click();
  await expect(message).toHaveCount(0);
});

test('topics nested beyond reason do not break the page', async ({ page }) => {
  await openMap(page, map);
  await pasteInto(page, { 'application/x-mindmap-topics': `{"topics":[${'{"title":"x","children":{"attached":['.repeat(20_000)}${']}}'.repeat(20_000)}]}` });
  expect(await titles(page)).toEqual(['root', 'a', 'a0', 'b', 'c']);
  await press(page, 'Tab');
  expect(await titles(page)).toHaveLength(6);
});
