import { expect, test } from '@playwright/test';
import { openMap, selected, shape, t, titles, topic } from './helpers.ts';

const right = 'org.xmind.ui.logic.right';

test('fast typing: every letter lands in the right topic', async ({ page }) => {
  await openMap(page, t('root', t('main')));
  await topic(page, 'main').click();
  await page.keyboard.press('Tab');
  await page.keyboard.type('alpha');
  await page.keyboard.press('Enter');
  await page.keyboard.press('Enter');
  await page.keyboard.type('beta');
  await page.keyboard.press('Enter');
  expect(await titles(page)).toEqual(['root', 'main', 'alpha', 'beta']);
  expect(await selected(page)).toEqual(['beta']);
});

test('the first characters can come from an input method', async ({ page }) => {
  await openMap(page, t('root', t('main')));
  await topic(page, 'main').click();
  const cdp = await page.context().newCDPSession(page);
  for (const text of ['c', 'ce', 'ceshi']) {
    await cdp.send('Input.imeSetComposition', { text, selectionStart: text.length, selectionEnd: text.length });
  }
  await cdp.send('Input.insertText', { text: '测试' });
  await page.keyboard.press('Enter');
  expect(await titles(page)).toEqual(['root', '测试']);

  await page.keyboard.insertText('👨‍👩‍👧');
  await page.keyboard.type(' ok');
  await page.keyboard.press('Enter');
  expect(await titles(page)).toEqual(['root', '👨‍👩‍👧 ok']);
});

test('giving up on an input method leaves the title alone', async ({ page }) => {
  await openMap(page, t('root', t('main'), t('other')));
  await topic(page, 'main').click();
  const cdp = await page.context().newCDPSession(page);
  for (const text of ['c', '']) await cdp.send('Input.imeSetComposition', { text, selectionStart: text.length, selectionEnd: text.length });
  await topic(page, 'other').click();
  expect(await titles(page)).toEqual(['root', 'main', 'other']);
  await expect(page.getByRole('button', { name: 'Undo' })).toBeDisabled();
});

test('while typing, the field lies over its topic', async ({ page }) => {
  await openMap(page, { ...t('root', t('a main topic'), t('second')), structureClass: right });
  const field = page.getByLabel('Topic text');
  const expectAligned = async () => {
    const [a, b] = [await field.boundingBox(), await shape(page, 'a main topic').boundingBox()];
    for (const side of ['x', 'y', 'width', 'height'] as const) expect(Math.abs(a![side] - b![side])).toBeLessThanOrEqual(1);
  };
  await topic(page, 'a main topic').dblclick();
  await expectAligned();
  await page.keyboard.press('Escape');
  // From 100% to 50%
  await page.mouse.move(400, 300);
  await page.keyboard.down('Control');
  for (let i = 0; i < 3; i++) await page.mouse.wheel(0, 23.1);
  await page.keyboard.up('Control');
  await expect(page.locator('.zoom')).toHaveText('50%');
  await page.keyboard.press('F2');
  await expectAligned();
});

test('typing in a topic that is out of view brings it back', async ({ page }) => {
  await openMap(page, t('root', t('main')));
  await topic(page, 'main').click();
  await page.mouse.move(400, 300);
  await page.mouse.wheel(3000, 0);
  await expect(shape(page, 'main')).not.toBeInViewport();
  await page.keyboard.type('here');
  await expect(page.getByLabel('Topic text')).toBeInViewport({ ratio: 1 });
  await page.keyboard.press('Enter');
  await expect(shape(page, 'here')).toBeInViewport({ ratio: 1 });
  expect(await page.locator('main').evaluate(main => [main.scrollLeft, main.scrollTop])).toEqual([0, 0]);
});
