import { strFromU8, strToU8 } from 'fflate';
import { expect, test } from 'vitest';
import type { Topic, Workbook } from '../src/index.ts';
import { attachFiles, attachmentOf, removeImage, setImage, setImageWidth } from '../src/edit/images.ts';
import { topicAt } from '../src/topic/path.ts';
import { deepFreeze, png } from './helpers.ts';

const workbook = (rootTopic: Topic): Workbook =>
  deepFreeze({ sheets: [{ rootTopic }], entries: { 'manifest.json': strToU8('{"file-entries":{"content.json":{}}}') } });
const sheetOf = (rootTopic: Topic) => workbook(rootTopic).sheets[0]!;
const listed = (map: Workbook) => Object.keys(JSON.parse(strFromU8(map.entries['manifest.json']!))['file-entries']);
const equation = { extensions: [{ provider: 'org.xmind.ui.mathJax', content: { content: 'x' } }, { provider: 'other' }], image: { src: 'xap:resources/e.svg', isMathJaxImage: true } };

test('puts a picture on a topic, in a file of its own', () => {
  const before = workbook({ title: 'root', children: { attached: [{ title: 'a', image: { src: 'xap:resources/old.png', width: 5 } }] } });
  const { workbook: after, selection } = setImage(before, 0, 'r.0', png(640, 480))!;
  expect(selection).toEqual(['r.0']);
  const { image, title } = topicAt(after.sheets[0]!, 'r.0')! as { image: { src: string }; title: string };
  expect(title).toBe('a');
  expect(image).toEqual({ src: expect.stringMatching(/^xap:resources\/[0-9a-f-]{36}\.png$/), width: 320, height: 240 });
  const name = image.src.slice(4);
  expect(after.entries[name]).toEqual(png(640, 480));
  expect(listed(after)).toEqual(['content.json', name]);
  expect(setImage(before, 0, 'r.0', strToU8('text'))).toBeNull();
  expect(setImage(before, 0, 'r.7', png(1, 1))).toBeNull();
});

test('the name of the file follows from its contents', () => {
  const svg = strToU8('<svg xmlns="http://www.w3.org/2000/svg" width="10" height="20"/>');
  const { workbook: after } = setImage(workbook({ title: 'root' }), 0, 'r', svg)!;
  expect(after.sheets[0]!.rootTopic.image).toEqual({ src: expect.stringMatching(/\.svg$/), width: 10, height: 20 });
});

test('a picture in the place of an equation takes the equation away', () => {
  const { workbook: after } = setImage(workbook({ title: 'root', ...equation }), 0, 'r', png(1, 1))!;
  expect(after.sheets[0]!.rootTopic.extensions).toEqual([{ provider: 'other' }]);
  expect(after.sheets[0]!.rootTopic.image).not.toHaveProperty('isMathJaxImage');
});

test('a new width keeps the proportions', () => {
  const widths = (image: object, width: number) => setImageWidth(sheetOf({ title: 'root', image }), 'r', width)?.sheet.rootTopic.image;
  expect(widths({ src: 'x', width: 200, height: 100, align: 'top' }, 50)).toEqual({ src: 'x', width: 50, height: 25, align: 'top' });
  expect(widths({ src: 'x', height: 100 }, 50)).toEqual({ src: 'x', width: 50 }); // the other side follows from the picture
  expect(widths({ src: 'x' }, 5)).toEqual({ src: 'x', width: 16 });
  expect(widths({ src: 'x' }, 5000)).toEqual({ src: 'x', width: 1200 });
  expect(widths({ src: 'x', width: 16, height: 16 }, 3)).toBeUndefined();
  expect(setImageWidth(sheetOf({ title: 'root' }), 'r', 50)).toBeNull();
});

test('removes pictures, and equations with theirs', () => {
  const sheet = sheetOf({ title: 'root', ...equation, children: { attached: [{ title: 'a' }, { title: 'b', image: { src: 'x' } }] } });
  const { sheet: after } = removeImage(sheet, ['r', 'r.0', 'r.1'])!;
  expect(after.rootTopic).toEqual({ title: 'root', extensions: [{ provider: 'other' }], children: { attached: [{ title: 'a' }, { title: 'b' }] } });
  expect(removeImage(sheet, ['r.0'])).toBeNull();
});

test('files become subtopics or floating topics', () => {
  const before = workbook({ title: 'root', children: { attached: [{ title: 'a', branch: 'folded', children: { attached: [{ title: 'a0' }] } }] } });
  const files = [{ name: 'Report 1.PDF', bytes: new Uint8Array([1]) }, { name: 'README', bytes: new Uint8Array([2]) }, { name: 'p.png', bytes: png(4, 2), isShown: true }];
  const { workbook: after, selection } = attachFiles(before, 0, 'r.0', files)!;
  expect(selection).toEqual(['r.0.1', 'r.0.2', 'r.0.3']);
  const [report, readme, picture] = selection.map(key => topicAt(after.sheets[0]!, key)!);
  expect(report).toEqual({ id: expect.any(String), title: 'Report 1.PDF', href: expect.stringMatching(/^xap:resources\/[0-9a-f-]{36}\.pdf$/) });
  expect(readme!.href).toMatch(/^xap:resources\/[0-9a-f-]{36}$/);
  expect(picture).toMatchObject({ title: '', image: { width: 4, height: 2 } });
  expect(topicAt(after.sheets[0]!, 'r.0')).not.toHaveProperty('branch');
  expect(listed(after)).toHaveLength(4);
  expect(attachFiles(before, 0, 'r.9', files)).toBeNull();
  expect(attachFiles(before, 0, 'r', [])).toBeNull();

  const floating = attachFiles(before, 0, { x: 10, y: 20 }, files)!;
  expect(floating.selection).toEqual(['f0', 'f1', 'f2']);
  const places = floating.workbook.sheets[0]!.rootTopic.children!.detached!.map(({ position }) => position!);
  expect(places[0]).toEqual({ x: 10, y: 20 });
  expect(places[1]!.y).toBeGreaterThan(50);
});

test('an attached file is called what its topic is called', () => {
  const entries = { 'resources/1.pdf': new Uint8Array([7]), 'resources/2': new Uint8Array([8]) };
  const nameOf = (title: string | undefined, href: string) => attachmentOf({ title, href } as Topic, entries)?.name;
  expect(attachmentOf({ title: 'a.pdf', href: 'xap:resources/1.pdf' }, entries)).toEqual({ resource: 'resources/1.pdf', name: 'a.pdf', bytes: entries['resources/1.pdf'] });
  expect(nameOf('A.PDF', 'xap:resources/1.pdf')).toBe('A.PDF');
  expect(nameOf('version 1.2', 'xap:resources/1.pdf')).toBe('version 1.2.pdf');
  expect(nameOf('two\nlines', 'xap:resources/2')).toBe('two lines');
  expect(nameOf('', 'xap:resources/1.pdf')).toBe('1.pdf');
  expect(attachmentOf({ title: 'x', href: 'xap:resources/9.pdf' }, entries)).toMatchObject({ bytes: null });
  expect(attachmentOf({ title: 'x', href: 'https://example.com' }, entries)).toBeNull();
  expect(attachmentOf({ title: 'x' }, entries)).toBeNull();
});
