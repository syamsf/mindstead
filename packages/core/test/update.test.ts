import { strToU8, unzipSync, zipSync } from 'fflate';
import * as fc from 'fast-check';
import { expect, test } from 'vitest';
import { applyUpdate, openXmind, saveXmind, updateOf, XmindError, type Workbook } from '../src/index.ts';
import { asZip64, buildXmind, fixture, unmarkedName } from './helpers.ts';

const mapOf = (title: string, entries: Workbook['entries'] = {}): Workbook => ({ sheets: [{ rootTopic: { title } }], entries });
const random = (length: number) => Uint8Array.from({ length }, () => Math.floor(Math.random() * 256));

const name = fc.constantFrom('resources/a.png', 'resources/b.txt', 'resources/图é.bin', 'metadata.json', 'x', 'Thumbnails/thumbnail.png');
const files = fc.dictionary(name, fc.uint8Array({ maxLength: 300 }));

test('an updated file holds the same as one saved whole', async () => {
  await fc.assert(
    fc.property(files, files, fc.subarray(['resources/a.png', 'resources/b.txt', 'resources/图é.bin', 'metadata.json', 'x']), (before, added, removed) => {
      const saved = openXmind(saveXmind(mapOf('before', before)));
      const kept = Object.fromEntries(Object.entries(saved.entries).filter(([entry]) => !removed.includes(entry)));
      const next = mapOf('after', { ...kept, ...added });
      const update = updateOf(next, saved);
      if (update === null) expect(Object.keys(kept).every(entry => entry in added)).toBe(true);
      else expect(openXmind(applyUpdate(saveXmind(saved), update))).toEqual(openXmind(saveXmind(next)));
    }),
  );
});

test('kept files stay packed and are not sent again', () => {
  const file = saveXmind(mapOf('one', { 'resources/film.bin': random(500_000), 'notes.txt': strToU8('text '.repeat(1000)) }));
  const saved = openXmind(file);
  const update = updateOf({ ...saved, sheets: mapOf('two').sheets }, saved)!;
  expect(update.length).toBeLessThan(1000);
  const after = applyUpdate(file, update);
  expect(Math.abs(after.length - file.length)).toBeLessThan(100);
  expect(unzipSync(after)['notes.txt']).toEqual(saved.entries['notes.txt']); // other programs can read it too
});

test('real files, zip64 files and names without a mark can be updated', () => {
  const zip64 = asZip64(buildXmind(mapOf('x').sheets, { 'resources/a.txt': strToU8('hello') }));
  for (const file of [fixture('xmind-2026'), fixture('xmind-zen'), zip64, unmarkedName(strToU8('resources/图é.png'))]) {
    const saved = openXmind(file);
    const next = { sheets: mapOf('new').sheets, entries: saved.entries };
    expect(openXmind(applyUpdate(file, updateOf(next, saved)!))).toEqual(next);
  }
});

test('with nothing to keep, the whole file has to be sent', () => {
  expect(updateOf(mapOf('two', { a: strToU8('new') }), mapOf('one', { a: strToU8('old') }))).toBeNull();
});

/** An update as another program might write it. */
function craft(keep: unknown, files: Record<string, Uint8Array> = { 'content.json': strToU8('[{"rootTopic":{}}]') }): Uint8Array {
  const head = strToU8(typeof keep === 'string' ? keep : JSON.stringify({ keep }));
  const update = new Uint8Array([...new Uint8Array(new Uint32Array([head.length]).buffer), ...head, ...zipSync(files)]);
  return update;
}

test('an update that makes no sense is refused', () => {
  const file = saveXmind(mapOf('one', { a: strToU8('a'), b: strToU8('b') }));
  const apply = (update: Uint8Array) => () => applyUpdate(file, update);
  expect(Object.keys(openXmind(applyUpdate(file, craft(['a']))).entries)).toEqual(['a']);
  const content = strToU8('[{"rootTopic":{}}]');
  for (const update of [
    craft(['missing']),
    craft(['../x']),
    craft(['content.json']),
    craft(['a', 'a']),
    craft(['a'], { 'content.json': content, a: strToU8('new') }),
    craft([], { a: content }),
    craft([], { 'content.json': content, '../x': content }),
    craft([1]),
    craft('a'),
    craft('{'),
    craft('null'),
    new Uint8Array(),
    new Uint8Array([255, 255, 255, 255, 1]),
  ]) expect(apply(update)).toThrow(XmindError);
  const whole = craft(['a']);
  for (let length = 0; length < whole.length; length++) expect(apply(whole.subarray(0, length))).toThrow(XmindError);
});
