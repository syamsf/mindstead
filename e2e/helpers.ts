import { expect, type Page } from '@playwright/test';
import { buildXmind } from '../packages/core/test/helpers.ts';

export const SAMPLE = 'packages/core/test/fixtures/xmind-2026.xmind';

export const built = (sheets: unknown, name = 'built.xmind', extra?: Record<string, Uint8Array>) => ({
  name,
  mimeType: 'application/octet-stream',
  buffer: Buffer.from(buildXmind(sheets, extra)),
});
export const open = (page: Page, file: string | ReturnType<typeof built>) => page.getByLabel('Open a map').setInputFiles(file);

export interface T {
  title: string;
  children?: { attached: T[] };
}
export const t = (title: string, ...attached: T[]): T => ({ title, ...(attached.length > 0 && { children: { attached } }) });

/** Opens the app with a map of these topics. */
export async function openMap(page: Page, rootTopic: object) {
  await page.goto('/');
  await open(page, built([{ title: 'Sheet', rootTopic }]));
  await expect(page.getByRole('tree')).toBeVisible();
}

export const topic = (page: Page, title: string) =>
  page.getByRole('treeitem').filter({ has: page.getByText(title, { exact: true }) });
/** The topic's own shape, without its selection outline. */
export const shape = (page: Page, title: string) => topic(page, title).locator('rect, ellipse, path').first();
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

/** 9 main topics with 10 subtopics each, which have 10 each: 1,000 with the central one. */
export function thousandTopics(): T {
  const many = (n: number, prefix: string, children: (title: string) => T[] = () => []) =>
    Array.from({ length: n }, (_, i) => t(`${prefix}.${i}`, ...children(`${prefix}.${i}`)));
  return t('Everything', ...many(9, 'Topic', a => many(10, a, b => many(10, b))));
}
