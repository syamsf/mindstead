import { expect, test } from 'vitest';
import type { Clip } from '@mindmap/core';
import { CLIP_TYPE, readClip, writeClip } from '../src/clipboard.ts';

/** jsdom has no DataTransfer. */
function transfer(contents: Record<string, string> = {}): DataTransfer {
  const data = new Map(Object.entries(contents));
  return {
    setData: (type: string, value: string) => void data.set(type, value),
    getData: (type: string) => data.get(type) ?? '',
  } as unknown as DataTransfer;
}
/** The same clipboard as another tab sees it, which does not know what this one copied last. */
const elsewhere = (data: DataTransfer) => ours({ ...JSON.parse(data.getData(CLIP_TYPE)), id: 'other' });
const ours = (value: unknown, text = '') => transfer({ [CLIP_TYPE]: JSON.stringify(value), 'text/plain': text });

const clip: Clip = {
  topics: [{ id: '1', title: 'Größe 测试', children: { attached: [{ title: 'sub' }] } }],
  relationships: [{ id: 'r', end1Id: '1', end2Id: '1' }],
  resources: { 'resources/a.png': Uint8Array.from({ length: 70_000 }, (_, i) => i % 256) },
};

test('topics survive the clipboard, files included, and read as text elsewhere', () => {
  const data = transfer();
  writeClip(data, clip);
  expect(readClip(elsewhere(data))).toEqual(clip);
  expect(data.getData('text/plain')).toBe('Größe 测试\n\tsub');
});

test('files beyond 10 MB in total are left out', () => {
  const data = transfer();
  const big = new Uint8Array(6_000_000);
  writeClip(data, { ...clip, resources: { 'resources/1': big, 'resources/2': big, 'resources/3': new Uint8Array(9) } });
  expect(Object.keys(readClip(elsewhere(data))!.resources)).toEqual(['resources/1', 'resources/3']);
  expect(Object.keys(readClip(data)!.resources)).toHaveLength(3); // the same tab still has them all
});

test('text from other programs becomes topics', () => {
  expect(readClip(transfer({ 'text/plain': 'a\n  b\nc' }))).toMatchObject({
    topics: [{ title: 'a', children: { attached: [{ title: 'b' }] } }, { title: 'c' }],
    relationships: [],
    resources: {},
  });
  expect(readClip(transfer())).toBeNull();
  expect(readClip(transfer({ 'text/plain': ' \n ' }))).toBeNull();
});

test('malformed data is never used', () => {
  expect(readClip(transfer({ [CLIP_TYPE]: '{oops', 'text/plain': 'a' }))).toMatchObject({ topics: [{ title: 'a' }] });
  for (const value of [null, 5, [], {}, { topics: 'x' }, { topics: [null] }, { topics: { length: 3 } }]) {
    expect(readClip(ours(value))).toBeNull();
    expect(readClip(ours(value, 'text'))).toMatchObject({ topics: [{ title: 'text' }] });
  }
  const odd = { topics: [null, { title: 'ok' }], relationships: 'x', resources: { 'resources/a': 5, 'resources/b': '%%%', 'resources/c': 'AAE=' } };
  expect(readClip(ours(odd))).toEqual({ topics: [{ title: 'ok' }], relationships: [], resources: { 'resources/c': new Uint8Array([0, 1]) } });
});

test('unsafe file names do not come back', () => {
  const names = ['../x', 'resources/../x', '/etc/passwd', 'content.json', 'resources/..', 'resources\\x', 'resources/ok.png'];
  const read = readClip(ours({ topics: [{ title: 'a' }], resources: Object.fromEntries(names.map(name => [name, 'AAE='])) }))!;
  expect(Object.keys(read.resources)).toEqual(['resources/ok.png']);
});

test('numbers JavaScript cannot hold survive the clipboard', () => {
  const data = transfer({ [CLIP_TYPE]: '{"topics":[{"title":"a","x":12345678901234567890}]}' });
  const again = transfer();
  writeClip(again, readClip(data)!);
  expect(again.getData(CLIP_TYPE)).toContain('"x":12345678901234567890');
});
