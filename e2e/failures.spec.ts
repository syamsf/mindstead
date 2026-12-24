import { readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { createServer, request, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { join } from 'node:path';
import { expect, type Page } from '@playwright/test';
import { openXmind } from '../packages/core/src/index.ts';
import { built, closeTab, t, topic } from './helpers.ts';
import { signIn, test as base, type OwnServer } from './server.ts';

interface Middle {
  url: string;
  /** While true, saves reach the server, but the browser never hears about it. */
  losesAnswers: boolean;
  lost: number;
}

const test = base.extend<{ middle: Middle }>({
  middle: async ({ own }, use) => {
    const middle: Middle = { url: '', losesAnswers: false, lost: 0 };
    const server: Server = createServer((req, res) => {
      const forward = request(own.url + req.url, { method: req.method, headers: req.headers }, answer => {
        if ((req.method === 'PUT' || req.method === 'PATCH') && middle.losesAnswers) {
          answer.resume().on('end', () => {
            middle.lost++;
            res.destroy();
          });
        } else {
          res.writeHead(answer.statusCode!, answer.headers);
          answer.pipe(res);
        }
      });
      forward.on('error', () => res.destroy());
      req.pipe(forward);
    });
    await new Promise<void>(resolve => server.listen(0, resolve));
    middle.url = `http://localhost:${(server.address() as AddressInfo).port}`;
    await use(middle);
    server.closeAllConnections();
    server.close();
  },
});
test.use({ storageState: { cookies: [], origins: [] } });

const status = (page: Page) => page.locator('.save-state');
const onDisk = (own: OwnServer, file = 'Plan.xmind') =>
  openXmind(readFileSync(join(own.folder, file))).sheets[0]!.rootTopic.children!.attached!.map(child => child.title);
const putPlan = (own: OwnServer) => writeFileSync(join(own.folder, 'Plan.xmind'), built([{ title: 'Sheet', rootTopic: t('root', t('a'), t('b')) }]).buffer);
async function rename(page: Page, from: string, to: string) {
  await topic(page, from).click();
  await page.keyboard.type(to);
  await page.keyboard.press('Enter');
}

test('a lost answer is not mistaken for a conflict', async ({ page, own, middle }) => {
  putPlan(own);
  await signIn(page, { ...own, url: middle.url });
  await page.getByRole('link', { name: 'Plan' }).click();
  middle.losesAnswers = true;
  await rename(page, 'a', 'one');
  await expect.poll(() => middle.lost).toBeGreaterThan(0);
  await rename(page, 'b', 'two');
  await expect(status(page)).toContainText('Offline');
  middle.losesAnswers = false;
  await expect(status(page)).toHaveText('Saved', { timeout: 15_000 });
  await expect(page.getByRole('dialog')).toHaveCount(0);
  expect(onDisk(own)).toEqual(['one', 'two']);
  expect(readdirSync(own.folder).filter(name => name.endsWith('.xmind'))).toEqual(['Plan.xmind']);
});

test('nor when the tab closes right after', async ({ page, own, middle, context }) => {
  putPlan(own);
  await signIn(page, { ...own, url: middle.url });
  await page.getByRole('link', { name: 'Plan' }).click();
  middle.losesAnswers = true;
  await rename(page, 'a', 'one');
  await expect.poll(() => middle.lost).toBeGreaterThan(0);
  await rename(page, 'b', 'two');
  await expect(status(page)).toContainText('Offline');
  await closeTab(page);
  expect(onDisk(own)).toEqual(['one', 'b']);

  middle.losesAnswers = false;
  const later = await context.newPage();
  await later.goto(`${middle.url}/map/Plan`);
  await expect(topic(later, 'two')).toBeVisible();
  await expect(status(later)).toHaveText('Saved');
  await expect(later.getByRole('dialog')).toHaveCount(0);
  expect(onDisk(own)).toEqual(['one', 'two']);
});

test('one map in two tabs, both changed offline: both changes survive', async ({ page, own, context }) => {
  putPlan(own);
  await signIn(page, own);
  const other = await context.newPage();
  for (const tab of [page, other]) await tab.goto(`${own.url}/map/Plan`);
  await expect(topic(page, 'a')).toBeVisible();
  await expect(topic(other, 'a')).toBeVisible();
  await own.stop();
  await rename(page, 'a', 'first tab');
  await rename(other, 'a', 'second tab');
  await expect(status(page)).toContainText('Offline');
  await expect(status(other)).toContainText('Offline');
  await own.start();

  const question = (tab: Page) => tab.getByRole('dialog', { name: 'This map was changed somewhere else' });
  await expect.poll(async () => (await question(page).count()) + (await question(other).count()), { timeout: 15_000 }).toBe(1);
  const loser = (await question(page).count()) === 1 ? page : other;
  await loser.getByRole('button', { name: 'Save mine as a copy' }).click();
  await expect(loser.getByRole('heading', { name: 'Plan (my changes)' })).toBeVisible();
  expect([onDisk(own)[0], onDisk(own, 'Plan (my changes).xmind')[0]].sort()).toEqual(['first tab', 'second tab']);
});
