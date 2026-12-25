import { randomUUID } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { basename } from 'node:path';
import { expect, type Page } from '@playwright/test';
import { addressOf } from '../apps/editor/src/route.ts';
import { buildXmind } from '../packages/core/test/helpers.ts';

export const SAMPLE = 'packages/core/test/fixtures/xmind-2026.xmind';

export const built = (sheets: unknown, name = 'built.xmind', extra?: Record<string, Uint8Array>) => ({
  name,
  mimeType: 'application/octet-stream',
  buffer: Buffer.from(buildXmind(sheets, extra)),
});

export const PASSWORD = 'for tests';
export const SIGNED_IN = 'test-results/signed-in.json';
const headers = { 'X-Mindmap': '1' };

/** Puts the file into a folder of its own on the server, and gives the address of the map. */
export async function upload(page: Page, file: string | ReturnType<typeof built>) {
  const { name, buffer } = typeof file === 'string' ? { name: basename(file), buffer: readFileSync(file) } : file;
  const folder = randomUUID();
  await page.request.post('/api/folder', { data: { path: folder }, headers });
  const path = `${folder}/${name}`;
  const response = await page.request.post(`/api/map?path=${encodeURIComponent(path)}`, { data: buffer, headers });
  expect(response.status()).toBe(200);
  return addressOf({ page: 'map', path });
}
export const open = async (page: Page, file: string | ReturnType<typeof built>) => void (await page.goto(await upload(page, file)));

export interface T {
  title: string;
  children?: { attached: T[] };
}
export const t = (title: string, ...attached: T[]): T => ({ title, ...(attached.length > 0 && { children: { attached } }) });

/** Opens the app with a map of these topics. */
export async function openMap(page: Page, rootTopic: object) {
  await open(page, built([{ title: 'Sheet', rootTopic }]));
  await expect(page.getByRole('tree')).toBeVisible();
}

export const topic = (page: Page, title: string) =>
  page.getByRole('treeitem').filter({ has: page.getByText(title, { exact: true }) });
/** The topic's own shape, without its selection outline. */
export const shape = (page: Page, title: string) => topic(page, title).locator('rect:not(.hit), ellipse, path').first();
export const titles = (page: Page) => page.locator('[data-key] > text').allTextContents();
export const selected = (page: Page) => page.locator('[data-key][aria-selected="true"] > text').allTextContents();
/** Where the topic is in the file, such as "r.0.1". */
export const keyOf = (page: Page, title: string) => topic(page, title).getAttribute('data-key');

export async function centerOf(page: Page, title: string) {
  const { x, y, width, height } = (await shape(page, title).boundingBox())!;
  return { x: x + width / 2, y: y + height / 2 };
}

/** Presses at one point and moves to another, without letting go. */
export async function dragTo(page: Page, from: { x: number; y: number }, to: { x: number; y: number }) {
  await page.mouse.move(from.x, from.y);
  await page.mouse.down();
  await page.mouse.move((from.x + to.x) / 2, (from.y + to.y) / 2);
  await page.mouse.move(to.x, to.y);
}

/** 9 main topics with 10 subtopics each, which have 10 each: 1,000 with the central one. Every third has a label, two markers and a task. */
export function thousandTopics(): T {
  const many = (n: number, prefix: string, children: (title: string) => T[] = () => []) =>
    Array.from({ length: n }, (_, i) => t(`${prefix}.${i}`, ...children(`${prefix}.${i}`)));
  const root = t('Everything', ...many(9, 'Topic', a => many(10, a, b => many(10, b))));
  const all = [root];
  for (const topic of all) all.push(...(topic.children?.attached ?? [])); // the list grows while it is walked
  const start = new Date(2027, 2, 15).getTime();
  for (const [i, topic] of all.entries()) {
    if (i % 3 !== 1) continue;
    const content = i % 2 === 0 ? { status: 'todo' } : { start, due: start, progress: 0.4 };
    Object.assign(topic, {
      labels: ['buy', `person ${i % 20}`],
      markers: [{ markerId: `priority-${1 + (i % 9)}` }, { markerId: 'flag-red' }],
      extensions: [{ provider: 'org.xmind.ui.task', content }],
    });
  }
  return root;
}

/** The same 1,000 topics, and on a part of them an image, a note that is shown, boundaries, summaries and relationships. Needs the files `pictures`. */
export function thousandWithEverything(pictures: string[]) {
  const rootTopic = thousandTopics();
  const relationships: object[] = [];
  const groups = [rootTopic, ...rootTopic.children!.attached].flatMap(topic => topic.children!.attached);
  for (const [i, topic] of groups.entries()) {
    const [first, , , last] = topic.children!.attached as [T, T, T, T];
    Object.assign(first, { image: { src: `xap:${pictures[i % pictures.length]}`, width: 60, height: 40 } });
    Object.assign(last, { id: `last ${i}`, notes: { plain: { content: 'A note that is shown\non the map' } }, notesDisplay: 'block' });
    if (i % 2 === 0) Object.assign(topic, { boundaries: [{ id: `b ${i}`, range: '(0,1)', title: `Group ${i}` }] });
    if (i % 3 === 0) {
      Object.assign(topic, { summaries: [{ id: `s ${i}`, range: '(2,4)', topicId: `sum ${i}` }] });
      Object.assign(topic.children!, { summary: [{ id: `sum ${i}`, title: `Sum ${i}` }] });
    }
    if (i % 5 === 4) relationships.push({ id: `r ${i}`, end1Id: `last ${i}`, end2Id: `last ${i - 3}`, title: 'depends on' });
  }
  return { rootTopic, relationships };
}

/** What the browser itself says about the page and nobody has to act on. Safari does not know this setting for keyboards on phones. */
export const isUsual = (text: string) => text.includes('interactive-widget');

/** Pastes what was made in the page, as the event of a real paste would bring it. */
export async function pasteInto(page: Page, contents: Record<string, string>, png?: Buffer) {
  await page.evaluate(
    ([texts, file]) => {
      const clipboardData = new DataTransfer();
      if (file) clipboardData.items.add(new File([Uint8Array.from(atob(file), c => c.charCodeAt(0))], 'image.png', { type: 'image/png' }));
      for (const [type, text] of Object.entries(texts)) clipboardData.setData(type, text);
      const event = new ClipboardEvent('paste', { bubbles: true, cancelable: true });
      Object.defineProperty(event, 'clipboardData', { value: clipboardData }); // Firefox takes none for events made by a page
      document.activeElement!.dispatchEvent(event);
    },
    [contents, png?.toString('base64')] as const,
  );
}

/** Closes the tab once the page would let a person go without a warning. Playwright itself skips that warning. */
export async function closeTab(page: Page) {
  const wouldAsk = () =>
    page.evaluate(() => !window.dispatchEvent(new Event('beforeunload', { cancelable: true })));
  await expect.poll(wouldAsk).toBe(false);
  await page.close();
}

/** What a finger could not use on this page. Lists that scroll by themselves can have more than fits. */
export const troubles = (page: Page) =>
  page.evaluate(() => {
    const found: string[] = [];
    const root = document.documentElement;
    const [width, height] = [window.innerWidth, window.innerHeight];
    if (Math.max(root.scrollWidth, document.body.scrollWidth) > width) found.push(`the page is ${root.scrollWidth} wide`);
    for (const each of document.querySelectorAll<HTMLElement>('dialog, .panel, .home, .app')) if (each.scrollWidth > each.clientWidth + 1) found.push(`${each.className || each.tagName} scrolls sideways`);
    const scope = document.querySelector('dialog[open]') ?? document;
    for (const element of scope.querySelectorAll<HTMLElement>('button, .button, select, input, textarea, [contenteditable]')) {
      const box = element.getBoundingClientRect();
      const name = `${element.tagName} “${element.getAttribute('aria-label') ?? element.textContent}”`;
      if (box.width === 0 || element.classList.contains('visually-hidden')) continue;
      const isTouched = element.matches('button, .button, select');
      if (isTouched && (box.height < 43.9 || box.width < 43.9)) found.push(`${name} is ${Math.round(box.width)} x ${Math.round(box.height)}`);
      if (element.matches('[type="checkbox"], [type="radio"]') && element.closest('label')!.getBoundingClientRect().height < 43.9) found.push(`${name} has a low label`);
      if (!element.matches('button, .button, [type="checkbox"], [type="radio"], [type="color"], [type="file"]') && parseFloat(getComputedStyle(element).fontSize) < 16) found.push(`${name} has small text`);
      const isListed = element.closest('.panel, .tabs, .home, .picker, .menu, .outline, dialog') !== null;
      const isOut = box.left < -1 || box.right > width + 1 || (!isListed && (box.top < -1 || box.bottom > height + 1));
      if (isTouched && isOut && !element.closest('.tabs')) found.push(`${name} is out of view`);
    }
    return found;
  });
