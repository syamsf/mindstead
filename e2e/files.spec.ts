import { readFileSync } from 'node:fs';
import { expect, test, type Page } from '@playwright/test';
import { centerOf, openMap, selected, shape, t, titles, topic } from './helpers.ts';

/** A red picture of this size, made by the browser itself. */
async function redPng(page: Page, width: number, height: number): Promise<Buffer> {
  const url = await page.evaluate(([w, h]) => {
    const canvas = document.createElement('canvas');
    [canvas.width, canvas.height] = [w!, h!];
    const context = canvas.getContext('2d')!;
    context.fillStyle = 'red';
    context.fillRect(0, 0, w!, h!);
    return canvas.toDataURL('image/png');
  }, [width, height]);
  return Buffer.from(url.split(',')[1]!, 'base64');
}

interface Dragged {
  name: string;
  data: Buffer;
}
/** Files dragged from the desktop, which Playwright can only pretend. */
async function drag(page: Page, at: { x: number; y: number }, files: Dragged[], ...events: string[]) {
  await page.evaluate(
    ([point, list, names]) => {
      const dataTransfer = new DataTransfer();
      for (const { name, data } of list) dataTransfer.items.add(new File([Uint8Array.from(atob(data), c => c.charCodeAt(0))], name));
      const target = document.elementFromPoint(point.x, point.y)!;
      for (const name of names) target.dispatchEvent(new DragEvent(name, { dataTransfer, clientX: point.x, clientY: point.y, bubbles: true, cancelable: true }));
    },
    [at, files.map(({ name, data }) => ({ name, data: data.toString('base64') })), events] as const,
  );
}
const isSaved = (page: Page) => expect(page.locator('.save-state')).toHaveText('Saved');
const image = (page: Page, title: string) => topic(page, title).locator('image');
/** Whether the browser could show what is on the map. */
const loads = (page: Page, href: string) =>
  page.evaluate(async address => {
    const picture = new Image();
    picture.src = address;
    await picture.decode();
    return [picture.naturalWidth, picture.naturalHeight];
  }, href);

test('pictures are chosen, dropped and pasted, resized and kept', async ({ page }) => {
  await openMap(page, t('root', t('one'), t('two'), t('three')));
  const picture = await redPng(page, 640, 320);

  await topic(page, 'one').click();
  await page.getByLabel('Picture file').setInputFiles({ name: 'p.png', mimeType: 'image/png', buffer: picture });
  await expect(image(page, 'one')).toHaveAttribute('width', '320');
  await page.getByRole('spinbutton', { name: 'Width' }).fill('100');
  await page.getByRole('spinbutton', { name: 'Width' }).press('Enter');
  await expect(image(page, 'one')).toHaveAttribute('height', '50');

  const over = await centerOf(page, 'two');
  await drag(page, over, [{ name: 'p.png', data: picture }], 'dragover');
  await expect(page.locator('.drop-target')).toBeVisible();
  await drag(page, over, [{ name: 'p.png', data: picture }], 'drop');
  await expect(image(page, 'two')).toBeVisible();
  await expect(page.locator('.drop-target')).toHaveCount(0);
  expect(await selected(page)).toEqual(['two']);

  await topic(page, 'three').click();
  await page.evaluate(data => {
    const clipboardData = new DataTransfer();
    clipboardData.items.add(new File([Uint8Array.from(atob(data), c => c.charCodeAt(0))], 'image.png', { type: 'image/png' }));
    clipboardData.setData('text/html', '<img src="https://example.com/a.png">');
    document.activeElement!.dispatchEvent(new ClipboardEvent('paste', { clipboardData, bubbles: true, cancelable: true }));
  }, picture.toString('base64'));
  await expect(image(page, 'three')).toBeVisible();

  await isSaved(page);
  await page.reload();
  await expect(page.locator('image')).toHaveCount(3);
  await expect(image(page, 'one')).toHaveAttribute('width', '100');
  expect(await loads(page, (await image(page, 'three').getAttribute('href'))!)).toEqual([640, 320]);
});

test('an attached file comes back byte for byte, also after deleting, saving and undoing', async ({ page }) => {
  await openMap(page, t('root', t('one')));
  const data = Buffer.from('<script>document.title = "ran"</script>\0\xff', 'latin1');
  await topic(page, 'one').click();
  await page.getByLabel('Files to attach').setInputFiles({ name: 'my page.html', mimeType: 'text/html', buffer: data });
  await expect(topic(page, 'my page.html')).toBeVisible();

  async function fetched() {
    const waiting = page.waitForEvent('download');
    await topic(page, 'my page.html').getByRole('button', { name: 'Save the file my page.html' }).click();
    const download = await waiting;
    expect(download.suggestedFilename()).toBe('my page.html');
    return readFileSync(await download.path());
  }
  await isSaved(page);
  await page.reload();
  expect(await fetched()).toEqual(data);

  const saves: string[] = [];
  page.on('request', request => void (['PUT', 'PATCH'].includes(request.method()) && saves.push(request.method())));
  await topic(page, 'my page.html').locator('text').first().click();
  await page.keyboard.press('Delete');
  await expect.poll(() => saves.length).toBeGreaterThan(0);
  await isSaved(page);
  await page.keyboard.press('Control+z');
  await expect(topic(page, 'my page.html')).toBeVisible();
  await expect.poll(() => saves.length).toBeGreaterThan(1);
  await isSaved(page);
  await page.reload();
  expect(await fetched()).toEqual(data);
});

test('files dropped on the empty map float where they were dropped', async ({ page }) => {
  await openMap(page, t('root', t('one')));
  const { x, y } = (await page.locator('.canvas').boundingBox())!;
  await drag(page, { x: x + 150, y: y + 120 }, [{ name: 'a.txt', data: Buffer.from('a') }], 'drop');
  await expect(topic(page, 'a.txt')).toBeVisible();
  const center = await centerOf(page, 'a.txt');
  expect(Math.abs(center.x - x - 150)).toBeLessThan(2);
  expect(Math.abs(center.y - y - 120)).toBeLessThan(2);
  expect(await titles(page)).toEqual(['root', 'one', 'a.txt']);
  await expect(shape(page, 'a.txt')).toBeVisible();
});
