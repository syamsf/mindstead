import { mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { expect, type Page } from '@playwright/test';
import { openXmind } from '../packages/core/src/index.ts';
import { built, t, titles, topic, troubles } from './helpers.ts';
import { signIn, test, type OwnServer } from './server.ts';

test.use({ storageState: { cookies: [], origins: [] }, timezoneId: 'Asia/Jakarta', locale: 'en-US' });

const i = (title: string, ...attached: object[]) => ({ id: title, title, ...(attached.length > 0 && { children: { attached } }) });
const mapOf = (rootTopic: object) => built([{ id: 's', title: 'Sheet', rootTopic }]).buffer;
const NAME = '2026-12-03T07-05-00.000Z.xmind';
const THERE = '3 Dec 2026, 14:05'; // 7 hours ahead
const kept = (own: OwnServer) => readdirSync(join(own.folder, '.mindmap', 'versions', 'Plan.xmind')).filter(name => name.endsWith('.xmind'));
const inFile = (bytes: Uint8Array) => openXmind(bytes).sheets[0]!.rootTopic.children!.attached!.map(({ title }) => title);
const onDisk = (own: OwnServer) => inFile(readFileSync(join(own.folder, 'Plan.xmind')));
const history = (page: Page) => page.locator('dialog.history');
const status = (page: Page) => page.locator('.save-state');

/** Opens a map with a version from before 'beds' got its topics. */
async function openPlan(page: Page, own: OwnServer) {
  writeFileSync(join(own.folder, 'Plan.xmind'), mapOf(i('garden', i('tools'), i('beds', i('carrots', i('sow'), i('water')), i('beans')))));
  const folder = join(own.folder, '.mindmap', 'versions', 'Plan.xmind');
  mkdirSync(folder, { recursive: true });
  writeFileSync(join(folder, NAME), mapOf(i('garden', i('tools'), i('beds', i('carrots', i('sow'), i('water')), i('beans')), i('site'))));
  await signIn(page, own);
  await page.getByRole('link', { name: 'Plan' }).click();
  await expect(topic(page, 'beds')).toBeVisible();
}
async function openVersion(page: Page) {
  const button = page.getByRole('button', { name: 'History', exact: true });
  if (!(await button.isVisible())) await page.getByRole('button', { name: 'More' }).click();
  await button.or(page.getByRole('menuitem', { name: 'History' })).click();
  await expect(history(page).getByRole('heading', { name: 'History of Plan' })).toBeVisible();
  expect(await history(page).boundingBox()).toEqual({ x: 0, y: 0, ...page.viewportSize() });
  if (page.viewportSize()!.width < 700) expect(await troubles(page)).toEqual([]);
  await history(page).getByRole('link', { name: THERE }).click();
  await expect(history(page).getByRole('heading', { name: THERE })).toBeVisible();
  await expect(history(page).getByRole('button', { name: 'Restore' })).toBeVisible();
}

for (const [name, viewport] of Object.entries({ phone: { width: 390, height: 844 }, 'small phone': { width: 320, height: 568 }, 'phone on its side': { width: 690, height: 320 }, computer: { width: 1500, height: 860 } })) {
  test.describe(name, () => {
    const isPhone = viewport.width < 700;
    test.use({ viewport, hasTouch: isPhone });

    test('a deleted branch comes back from an earlier version', async ({ page, own }) => {
      await openPlan(page, own);
      await topic(page, 'beds').click();
      if (isPhone) await page.getByRole('button', { name: 'Delete' }).click();
      else await page.keyboard.press('Delete');
      await expect(status(page)).toHaveText('Saved');
      await expect.poll(() => onDisk(own)).toEqual(['tools']);

      await openVersion(page);
      const changes = history(page).getByRole('region', { name: 'Changes' });
      await expect(changes.getByRole('heading', { name: 'Deleted (2)' })).toBeVisible();
      if (isPhone) expect(await troubles(page)).toEqual([]);
      await page.screenshot({ path: test.info().outputPath('changes.png') });
      if (isPhone) await history(page).getByRole('button', { name: 'Map', exact: true }).tap();
      await expect(history(page).locator('[data-key]')).toHaveCount(8);
      await expect(history(page).locator('.outlined')).toHaveCount(6);
      const [canvas, drawn] = [await history(page).locator('.map').boundingBox(), await history(page).locator('.map [role="tree"]').boundingBox()];
      expect(canvas!.height).toBeGreaterThan(viewport.height / 2);
      expect(drawn!.width).toBeLessThanOrEqual(canvas!.width);
      expect(drawn!.x).toBeGreaterThanOrEqual(canvas!.x);
      if (isPhone) expect(await troubles(page)).toEqual([]);
      await page.screenshot({ path: test.info().outputPath('map.png') });
      await history(page).getByRole('button', { name: 'Outline', exact: true }).click();
      await expect(history(page).locator('.line.found')).toHaveCount(6);
      const lefts = await history(page).locator('.line-title').evaluateAll(all => all.map(title => Math.round(title.getBoundingClientRect().left)));
      const depths = [...new Set(lefts)].sort((a, b) => a - b);
      expect(lefts.map(left => depths.indexOf(left))).toEqual([0, 1, 1, 2, 3, 3, 2, 1]); // marked lines keep their place
      await page.screenshot({ path: test.info().outputPath('outline.png') });

      if (isPhone) await history(page).getByRole('button', { name: 'Changes', exact: true }).tap();
      await changes.getByRole('listitem').filter({ hasText: 'beds' }).getByRole('button', { name: 'Put back' }).click();
      await expect(changes.getByRole('heading', { name: 'Deleted (1)' })).toBeVisible();
      await expect.poll(() => onDisk(own)).toEqual(['tools', 'beds']);
      const beds = openXmind(readFileSync(join(own.folder, 'Plan.xmind'))).sheets[0]!.rootTopic.children!.attached![1]!;
      expect(beds.children!.attached!.map(({ title }) => title)).toEqual(['carrots', 'beans']);
      await history(page).getByRole('button', { name: 'All versions' }).click();
      await history(page).getByRole('button', { name: 'Close' }).click();
      await expect(history(page)).toHaveCount(0);
      await expect(topic(page, 'water')).toBeVisible();
    });

    test('restoring keeps the newer one', async ({ page, own }) => {
      await openPlan(page, own);
      await openVersion(page);
      await history(page).getByRole('button', { name: 'Restore' }).click();
      const question = page.getByRole('dialog', { name: `Restore the version of ${THERE}?` });
      await question.getByRole('button', { name: 'Restore' }).click();
      await expect(page.getByRole('dialog')).toHaveCount(0);
      await expect(page.getByText(`Restored the version of ${THERE}.`)).toBeVisible();
      expect(await titles(page)).toEqual(['garden', 'tools', 'beds', 'carrots', 'sow', 'water', 'beans', 'site']);
      expect(onDisk(own)).toEqual(['tools', 'beds', 'site']);
      const others = kept(own).filter(each => each !== NAME);
      expect(others).toHaveLength(1);
      expect(inFile(readFileSync(join(own.folder, '.mindmap', 'versions', 'Plan.xmind', others[0]!)))).toEqual(['tools', 'beds']);
      await page.keyboard.press('Control+z');
      await expect.poll(() => onDisk(own)).toEqual(['tools', 'beds']);
      await expect(status(page)).toHaveText('Saved');
    });

    test('the back button of the browser leads out step by step', async ({ page, own }) => {
      await openPlan(page, own);
      await openVersion(page);
      await page.goBack();
      await expect(history(page).getByRole('heading', { name: 'History of Plan' })).toBeVisible();
      await page.goBack();
      await expect(history(page)).toHaveCount(0);
      await expect(topic(page, 'beds')).toBeVisible();
      await page.goBack();
      await expect(page.getByRole('button', { name: 'New map' })).toBeVisible();
    });
  });
}

test('Escape leads out as well, however fast', async ({ page, own }) => {
  await page.setViewportSize({ width: 1500, height: 860 });
  await openPlan(page, own);
  await openVersion(page);
  await page.keyboard.press('Escape');
  await expect(history(page).getByRole('heading', { name: 'History of Plan' })).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(history(page)).toHaveCount(0);
  await expect(page).toHaveURL(`${own.url}/map/Plan`);
  await openVersion(page);
  for (let n = 0; n < 6; n++) await page.keyboard.press('Escape');
  await expect(history(page)).toHaveCount(0);
  await expect(page).toHaveURL(`${own.url}/map/Plan`);
  await page.keyboard.press('Tab');
  await expect(topic(page, 'Main topic 3').or(topic(page, 'Subtopic 1'))).toBeVisible();
});

test('a reload in the history does not lose the way back', async ({ page, own }) => {
  await page.setViewportSize({ width: 1500, height: 860 });
  await openPlan(page, own);
  await openVersion(page);
  await page.reload();
  await expect(history(page).getByRole('heading', { name: THERE })).toBeVisible();
  await history(page).getByRole('button', { name: 'All versions' }).click();
  await history(page).getByRole('button', { name: 'Close' }).click();
  await expect(history(page)).toHaveCount(0);
  await page.goBack();
  await expect(page.getByRole('button', { name: 'New map' })).toBeVisible();
});
