import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import { png } from '../../../packages/core/test/helpers.ts';
import { createPictures } from '../src/pictures.ts';

const made: Blob[] = [];
const revoked: string[] = [];
beforeEach(() => {
  vi.useFakeTimers();
  made.length = revoked.length = 0;
  URL.createObjectURL = blob => `blob:${made.push(blob as Blob)}`;
  URL.revokeObjectURL = address => void revoked.push(address);
});
afterEach(() => void vi.useRealTimers());

const svg = new TextEncoder().encode('<svg width="30" height="20"/>');

test('gives each picture one address, with the type of its contents', () => {
  const pictures = createPictures({ 'resources/a.jpg': png(30, 20), 'resources/b.html': svg, 'resources/c.png': new TextEncoder().encode('<html>') });
  expect(pictures.sizeOf('resources/a.jpg')).toEqual({ w: 30, h: 20 });
  expect(pictures.urlOf('xap:resources/a.jpg')).toBe('blob:1');
  expect(pictures.urlOf('xap:resources/a.jpg')).toBe('blob:1');
  expect(pictures.urlOf('xap:resources/b.html')).toBe('blob:2');
  expect(made.map(blob => blob.type)).toEqual(['image/png', 'image/svg+xml']);
  for (const other of ['xap:resources/c.png', 'xap:resources/none.png', 'https://example.com/a.png', 'data:image/png;base64,AAAA', 'xap:toString', 'resources/a.jpg']) {
    expect(pictures.urlOf(other)).toBeNull();
    expect(pictures.sizeOf(other.replace('xap:', ''))?.w ?? null).toBe(other === 'resources/a.jpg' ? 30 : null);
  }
});

test('learns new files and still knows removed ones, for undo', () => {
  const pictures = createPictures({ 'resources/a.png': png(1, 1) });
  pictures.use({ 'resources/b.png': png(2, 2) });
  expect([pictures.sizeOf('resources/a.png'), pictures.sizeOf('resources/b.png')]).toEqual([{ w: 1, h: 1 }, { w: 2, h: 2 }]);
});

test('pictures inside files are complete', async () => {
  vi.useRealTimers();
  const pictures = createPictures({ 'resources/b.svg': svg });
  expect(await pictures.dataUrlOf('xap:resources/b.svg')).toBe(`data:image/svg+xml;base64,${btoa('<svg width="30" height="20"/>')}`);
  expect(await pictures.dataUrlOf('xap:resources/none')).toBeNull();
});

test('frees the memory after closing, unless it is opened again at once', () => {
  const pictures = createPictures({ 'resources/a.png': png(1, 1) });
  pictures.urlOf('xap:resources/a.png');
  pictures.close();
  pictures.keep();
  vi.runAllTimers();
  expect(revoked).toEqual([]);
  pictures.close();
  vi.runAllTimers();
  expect(revoked).toEqual(['blob:1']);
});
