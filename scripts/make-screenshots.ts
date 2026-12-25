/** Makes the pictures in the README, from a made-up map. Run `npm run build` first. Needs Google Chrome. */
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { chromium, devices, type BrowserContextOptions, type Page } from '@playwright/test';
import { applyChanges, createWorkbook, dayAt, listTopics, saveXmind, shiftDay, type NewTopic, type Workbook } from '../packages/core/src/index.ts';

const pictures = join(import.meta.dirname, '../.github/images');
const folder = mkdtempSync(join(tmpdir(), 'mindstead-pictures-'));
const password = 'for the pictures';
const today = dayAt(Date.now())!;
const day = (days: number) => shiftDay(today, days);

const GARDEN: NewTopic[] = [
  { level: 1, title: 'Beds' },
  { level: 2, title: 'Vegetables' },
  { level: 3, title: 'Sow carrots', task: { done: true } },
  { level: 3, title: 'Plant out tomatoes', task: { due: day(0) }, markers: ['priority-1'] },
  { level: 3, title: 'Net over the cabbage', task: { due: day(4) } },
  { level: 2, title: 'Herbs' },
  { level: 3, title: 'Basil and dill' },
  { level: 3, title: 'Thyme' },
  { level: 3, title: 'Mint, in its own pot', note: 'It takes over the whole bed otherwise.' },
  { level: 1, title: 'Seeds' },
  { level: 2, title: 'Order for spring', task: { due: day(-1) }, link: 'https://example.com/seeds' },
  { level: 2, title: 'Swap with neighbors', labels: ['free'] },
  { level: 2, title: 'Save our own', markers: ['star-yellow'] },
  { level: 1, title: 'Water' },
  { level: 2, title: 'Rain barrels', task: { start: day(-6), due: day(8), progress: 60 } },
  { level: 2, title: 'Drip hose' },
  { level: 3, title: '30 m for the long beds' },
  { level: 1, title: 'People' },
  { level: 2, title: 'Open day', task: { due: day(8) }, markers: ['flag-red'] },
  { level: 3, title: 'Posters' },
  { level: 3, title: 'Cake and coffee' },
  { level: 2, title: 'Tuesday group', labels: ['5 people'] },
  { level: 1, title: 'Compost' },
  { level: 2, title: 'Three bins' },
  { level: 3, title: 'New' },
  { level: 3, title: 'Resting' },
  { level: 3, title: 'Ready' },
  { level: 2, title: 'What goes in' },
  { level: 1, title: 'Ideas' },
  { level: 2, title: 'Bee hotel', markers: ['smiley-smile'] },
  { level: 2, title: 'Greenhouse' },
  { level: 3, title: 'Old windows' },
  { level: 3, title: 'Permit' },
  { level: 2, title: 'Bench in the shade' },
];
const TRIP: NewTopic[] = [
  { level: 1, title: 'Before' },
  { level: 2, title: 'Book the night train', task: { due: day(1) } },
  { level: 2, title: 'Renew the passport', task: { due: day(12) } },
  { level: 1, title: 'There' },
  { level: 2, title: 'Museum' },
  { level: 2, title: 'Harbor by boat' },
];
/** The garden after some changes, for its history. They keep the ids of the topics, which the history goes by. */
function changed(garden: Workbook): Workbook {
  const topics = listTopics(garden);
  const name = (title: string) => topics.find(topic => topic.title === title)!.id!;
  return applyChanges(garden, 0, [
    { do: 'delete', topics: [name('Greenhouse')] },
    { do: 'set', topics: [name('Basil and dill')], title: 'Basil' },
    { do: 'add', under: name('Drip hose'), topics: [{ level: 1, title: 'Timer' }] },
    { do: 'add', under: name('Ideas'), topics: [{ level: 1, title: 'Pond' }] },
  ]).workbook;
}

const garden = createWorkbook({ title: 'Community garden', topics: GARDEN });
writeFileSync(join(folder, 'Community garden.xmind'), saveXmind(garden));
writeFileSync(join(folder, 'Weekend by the sea.xmind'), saveXmind(createWorkbook({ title: 'Weekend by the sea', topics: TRIP })));

const server = spawn(process.execPath, ['apps/server/src/main.ts'], {
  env: { PATH: process.env.PATH, MINDMAP_PASSWORD: password, MINDMAP_MAPS: folder, PORT: '0' },
  stdio: ['ignore', 'pipe', 'inherit'],
});
const url = `http://localhost:${/port (\d+)/.exec(String((await once(server.stdout, 'data'))[0]))![1]}`;
const browser = await chromium.launch({ channel: 'chrome' });

async function open(options: BrowserContextOptions): Promise<Page> {
  const page = await (await browser.newContext(options)).newPage();
  await page.goto(url);
  await page.getByLabel('Password').fill(password);
  await page.keyboard.press('Enter');
  await page.getByRole('button', { name: 'New map' }).waitFor();
  return page;
}
async function take(page: Page, name: string) {
  await page.evaluate(() => document.fonts.ready);
  await page.waitForTimeout(400); // for what is still moving
  await page.screenshot({ path: join(pictures, `${name}.png`) });
}

try {
  mkdirSync(pictures, { recursive: true });
  const map = `${url}/map/Community%20garden`;

  const wide = await open({ viewport: { width: 1600, height: 900 }, deviceScaleFactor: 1.25 });
  const address = `${url}/api/map?path=Community%20garden.xmind`;
  const version = (await wide.request.get(address)).headers()['x-map-version']!;
  const saved = await wide.request.put(address, { headers: { 'X-Mindmap': '1', 'X-Map-Version': version }, data: Buffer.from(saveXmind(changed(garden))) });
  if (!saved.ok()) throw new Error(`The map was not saved: ${saved.status()}`);
  await wide.goto(map);
  await wide.getByRole('treeitem').first().waitFor();
  await wide.getByText('Plant out tomatoes', { exact: true }).click();
  await take(wide, 'map');

  const phone = await open({ ...devices['Pixel 7'], viewport: { width: 390, height: 780 }, screen: { width: 390, height: 780 }, deviceScaleFactor: 2 });
  await phone.goto(map);
  await phone.getByRole('group', { name: 'View' }).getByRole('button', { name: 'Outline' }).tap();
  await take(phone, 'outline');
  await phone.goto(`${url}/due`);
  await phone.getByText('Plant out tomatoes').waitFor();
  await take(phone, 'due');
  await phone.goto(`${map}?history`);
  await phone.getByRole('dialog').getByRole('link').first().tap();
  await phone.getByRole('button', { name: 'Put back' }).first().waitFor();
  await take(phone, 'history');
} finally {
  await browser.close();
  server.kill();
  rmSync(folder, { recursive: true, force: true });
}
