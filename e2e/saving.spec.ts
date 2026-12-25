import { existsSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { expect, type Page } from '@playwright/test';
import { openXmind } from '../packages/core/src/index.ts';
import { built, centerOf, closeTab, dragTo, selected, t, titles, topic } from './helpers.ts';
import { asAgent, signIn, test, type OwnServer } from './server.ts';

test.use({ storageState: { cookies: [], origins: [] } });

const mapOf = (...names: string[]) => built([{ title: 'Sheet', rootTopic: t('root', ...names.map(name => t(name))) }]).buffer;
const onDisk = (own: OwnServer, name = 'Plan') =>
  openXmind(readFileSync(join(own.folder, `${name}.xmind`))).sheets[0]!.rootTopic.children!.attached!.map(child => child.title);
const status = (page: Page) => page.locator('.save-state');

async function openPlan(page: Page, own: OwnServer) {
  writeFileSync(join(own.folder, 'Plan.xmind'), mapOf('a'));
  await signIn(page, own);
  await page.getByRole('link', { name: 'Plan' }).click();
  await expect(topic(page, 'a')).toBeVisible();
}
async function rename(page: Page, from: string, to: string) {
  await topic(page, from).click();
  await page.keyboard.type(to);
  await page.keyboard.press('Enter');
}

test('changes are saved without asking', async ({ page, own }) => {
  await openPlan(page, own);
  await rename(page, 'a', 'changed');
  await expect(status(page)).toHaveText('Saving…');
  await expect(status(page)).toHaveText('Saved');
  expect(onDisk(own)).toEqual(['changed']);
  await page.reload();
  await expect(topic(page, 'changed')).toBeVisible();
});

test('a half-typed title is saved too', async ({ page, own }) => {
  await openPlan(page, own);
  await topic(page, 'a').click();
  await page.keyboard.type('half a ti');
  await expect(status(page)).toHaveText('Saved');
  await expect.poll(() => onDisk(own)).toEqual(['half a ti']);
  await closeTab(page);
  expect(onDisk(own)).toEqual(['half a ti']);
});

test('changes made while the server is away survive closing the tab', async ({ page, own, context }) => {
  await openPlan(page, own);
  await own.stop();
  await rename(page, 'a', 'offline');
  await expect(status(page)).toHaveText('Offline. Your changes are kept in this browser.');
  await closeTab(page);
  expect(onDisk(own)).toEqual(['a']);

  await own.start();
  const later = await context.newPage();
  await later.goto(`${own.url}/map/Plan`);
  await expect(topic(later, 'offline')).toBeVisible();
  await expect(later.getByRole('status')).toContainText('Restored changes that had not been saved.');
  await expect(status(later)).toHaveText('Saved');
  expect(onDisk(own)).toEqual(['offline']);
  await later.reload();
  await expect(topic(later, 'offline')).toBeVisible();
  await expect(later.getByRole('status')).toHaveCount(0);
});

test('a short break of the server heals by itself', async ({ page, own }) => {
  await openPlan(page, own);
  await own.stop();
  await rename(page, 'a', 'one');
  await expect(status(page)).toContainText('Offline');
  await rename(page, 'one', 'two');
  await own.start();
  await expect(status(page)).toHaveText('Saved', { timeout: 15_000 });
  expect(onDisk(own)).toEqual(['two']);
});

test('changed on disk: load the newer version', async ({ page, own }) => {
  await openPlan(page, own);
  writeFileSync(join(own.folder, 'Plan.xmind'), mapOf('theirs'));
  await rename(page, 'a', 'mine');
  const question = page.getByRole('dialog', { name: 'This map was changed somewhere else' });
  await expect(question).toBeVisible();
  await page.keyboard.press('Escape');
  await page.keyboard.press('Escape'); // browsers let a second one through
  await expect(question).toBeVisible();
  expect(onDisk(own)).toEqual(['theirs']);
  await question.getByRole('button', { name: 'Load the newer version' }).click();
  await question.getByRole('button', { name: 'Drop my changes' }).click();
  await expect(topic(page, 'theirs')).toBeVisible();
  await expect(status(page)).toHaveText('Saved');
  await page.reload();
  await expect(topic(page, 'theirs')).toBeVisible();
  expect(await titles(page)).toEqual(['root', 'theirs']);
});

test('changed on disk: save mine as a copy and go on there', async ({ page, own }) => {
  await openPlan(page, own);
  writeFileSync(join(own.folder, 'Plan.xmind'), mapOf('theirs'));
  await rename(page, 'a', 'mine');
  await page.getByRole('button', { name: 'Save mine as a copy' }).click();
  await expect(page.getByRole('heading', { name: 'Plan (my changes)' })).toBeVisible();
  await rename(page, 'mine', 'still mine');
  await expect(status(page)).toHaveText('Saving…');
  await expect(status(page)).toHaveText('Saved');
  expect(onDisk(own)).toEqual(['theirs']);
  expect(onDisk(own, 'Plan (my changes)')).toEqual(['still mine']);
});

test('the password changes while a map is open', async ({ page, own }) => {
  await openPlan(page, own);
  await own.stop();
  await own.start('another');
  await rename(page, 'a', 'kept');
  const dialog = page.getByRole('dialog', { name: 'Sign in again' });
  await expect(dialog.getByLabel('Password')).toBeFocused();
  await page.keyboard.type('own');
  await page.keyboard.press('Enter');
  await expect(dialog.getByRole('alert')).toBeVisible();
  await dialog.getByLabel('Password').fill('another');
  await page.keyboard.press('Enter');
  await expect(dialog).toHaveCount(0);
  await expect(status(page)).toHaveText('Saved');
  expect(onDisk(own)).toEqual(['kept']);
  expect(existsSync(join(own.folder, 'Plan (my changes).xmind'))).toBe(false);
});

test('leftover changes are sent from the home page alone', async ({ page, own, context }) => {
  await openPlan(page, own);
  await own.stop();
  await rename(page, 'a', 'left behind');
  await expect(status(page)).toContainText('Offline');
  await closeTab(page);
  await own.start();
  const home = await context.newPage();
  await home.goto(own.url);
  await expect.poll(() => onDisk(own)).toEqual(['left behind']);
  await expect(home.getByRole('link', { name: 'Plan' })).toBeVisible();
  await expect(home.getByRole('list', { name: 'Changes that are not on the server' })).toHaveCount(0);
});

test('going back at once shows the change in the list', async ({ page, own }) => {
  await openPlan(page, own);
  await rename(page, 'a', 'quick');
  await page.goBack(); // not with the button, which would wait
  await expect(page.getByRole('link', { name: 'Plan' })).toBeVisible();
  await expect.poll(() => onDisk(own)).toEqual(['quick']);
  await page.goForward();
  await expect(topic(page, 'quick')).toBeVisible();
  await expect(page.getByRole('dialog')).toHaveCount(0);
});

test('typing on when the question appears answers nothing', async ({ page, own }) => {
  await openPlan(page, own);
  writeFileSync(join(own.folder, 'Plan.xmind'), mapOf('theirs'));
  await topic(page, 'a').click();
  await page.keyboard.type('mine');
  const question = page.getByRole('dialog', { name: 'This map was changed somewhere else' });
  await expect(question).toBeVisible();
  await page.keyboard.type(' and more ');
  await page.keyboard.press('Enter');
  await page.keyboard.press('Space');
  await expect(question.getByRole('button', { name: 'Load the newer version' })).toBeVisible();
  await page.waitForTimeout(300);
  expect(readdirSync(own.folder).filter(name => name.endsWith('.xmind'))).toEqual(['Plan.xmind']);
  await expect(question).toBeVisible();
  expect(await titles(page)).toEqual(['root', 'mine']);
});

test('two tabs that open together on leftover changes do not share them', async ({ page, own, context }) => {
  await openPlan(page, own);
  await own.stop();
  await rename(page, 'a', 'left');
  await expect(status(page)).toContainText('Offline');
  await closeTab(page);
  await own.start();

  const tabs = [await context.newPage(), await context.newPage()];
  await Promise.all(tabs.map(tab => tab.goto(`${own.url}/map/Plan`)));
  for (const tab of tabs) await expect(status(tab)).toHaveText('Saved');
  await own.stop();
  for (const [i, tab] of tabs.entries()) {
    const title = (await titles(tab))[1]!;
    await rename(tab, title, `work ${i}`);
    await expect(status(tab)).toContainText('Offline');
    await closeTab(tab);
  }
  await own.start();
  const later = await context.newPage();
  await later.goto(`${own.url}/map/Plan`);
  await expect(topic(later, 'work 1')).toBeVisible();
  // One of them is in a copy by now, or was the base of the other's question.
  const work = () => readdirSync(own.folder).filter(name => name.endsWith('.xmind')).map(name => onDisk(own, name.slice(0, -6))[0]);
  await expect.poll(work).toContain('work 0');
});

/** Adds a topic to the map Plan the way an agent does. */
async function addAsAgent(own: OwnServer, title: string) {
  const version = /version: (\w+)/.exec(await asAgent(own, 'read_map', { path: 'Plan' }))![1];
  await asAgent(own, 'change_map', { path: 'Plan', version, changes: [{ do: 'add', under: 'r', topics: [{ level: 1, title }] }] });
}

test('what an agent changes appears in the open map, which stays where it is', async ({ page, own }) => {
  await openPlan(page, own);
  await topic(page, 'a').click();
  await page.mouse.move(600, 300);
  await page.keyboard.down('Control');
  const viewNow = () => page.getByRole('tree').getAttribute('transform');
  const before = (await viewNow())!;
  await page.mouse.wheel(0, -30);
  await expect.poll(viewNow).not.toBe(before); // a wheel can turn before the page hears of it
  await page.keyboard.up('Control');
  const zoomed = (await viewNow())!;
  await page.mouse.wheel(40, 25);
  await expect.poll(viewNow).not.toBe(zoomed);
  const view = (await viewNow())!;
  const center = await centerOf(page, 'root');
  await addAsAgent(own, 'from the agent');
  await expect(topic(page, 'from the agent')).toBeVisible({ timeout: 5000 });
  await expect(page.getByRole('status')).toHaveText('Updated to the latest version.');
  expect(await viewNow()).toBe(view);
  expect(await centerOf(page, 'root')).toEqual(center);
  expect(await selected(page)).toEqual(['a']);

  await page.keyboard.press('Control+z');
  expect(await titles(page)).toEqual(['root', 'a']);
  await expect.poll(() => onDisk(own)).toEqual(['a']);
  await page.keyboard.press('Control+y');
  await expect.poll(() => onDisk(own)).toEqual(['a', 'from the agent']);
});

test('what an agent changes waits for the end of a drag', async ({ page, own }) => {
  writeFileSync(join(own.folder, 'Plan.xmind'), mapOf('a', 'b'));
  await signIn(page, own);
  await page.getByRole('link', { name: 'Plan' }).click();
  const [a, b] = [await centerOf(page, 'a'), await centerOf(page, 'b')];
  await dragTo(page, a, { x: a.x + 30, y: a.y + 30 });
  await addAsAgent(own, 'from the agent');
  await page.waitForTimeout(4000);
  expect(await titles(page)).toEqual(['root', 'a', 'b']);
  await expect(page.locator('.dragged')).toHaveCount(1);
  await page.keyboard.press('Escape');
  await page.mouse.move(b.x, b.y);
  await page.mouse.up();
  await expect(topic(page, 'from the agent')).toBeVisible({ timeout: 5000 });
  expect(onDisk(own)).toEqual(['a', 'b', 'from the agent']);
});

test('a file being chosen still goes to its topic when an agent changes the map meanwhile', async ({ page, own }) => {
  writeFileSync(join(own.folder, 'Plan.xmind'), mapOf('a', 'b', 'c'));
  await signIn(page, own);
  await page.getByRole('link', { name: 'Plan' }).click();
  await topic(page, 'b').click();
  const [chooser] = await Promise.all([page.waitForEvent('filechooser'), page.getByRole('button', { name: 'Attach files…' }).click()]);
  await addAsAgent(own, 'from the agent');
  await page.waitForTimeout(4000);
  expect(await titles(page)).toEqual(['root', 'a', 'b', 'c']);
  await chooser.setFiles({ name: 'list.txt', mimeType: 'text/plain', buffer: Buffer.from('x') });
  // Now both have changed the map, so the app asks. Nothing of either is lost.
  await page.getByRole('button', { name: 'Save mine as a copy' }).click();
  await expect(page.getByRole('heading', { name: 'Plan (my changes)' })).toBeVisible();
  const mine = openXmind(readFileSync(join(own.folder, 'Plan (my changes).xmind'))).sheets[0]!.rootTopic.children!.attached!;
  expect(mine.map(({ title, children }) => [title, children?.attached?.map(child => child.title)])).toEqual([['a', undefined], ['b', ['list.txt']], ['c', undefined]]);
  expect(onDisk(own)).toEqual(['a', 'b', 'c', 'from the agent']);
});
