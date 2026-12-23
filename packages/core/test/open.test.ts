import { strToU8, zipSync } from 'fflate';
import { expect, test } from 'vitest';
import { openSheets, openXmind, saveXmind, XmindError } from '../src/index.ts';
import { assertWithinLimits } from '../src/xmind/open.ts';
import { buildXmind, fixture } from './helpers.ts';

test('opens a 2026 file', () => {
  const wb = openXmind(fixture('xmind-2026'));
  expect(wb.sheets).toHaveLength(1);
  expect(wb.sheets[0]!.rootTopic.title).toBe('test');
  expect(Object.keys(wb.entries)).toContain('Thumbnails/thumbnail.png');
  expect(Object.keys(wb.entries)).not.toContain('content.json');
  expect(Object.keys(wb.entries).some(k => k.endsWith('/'))).toBe(false);
});

test('opens every sheet', () => {
  expect(openXmind(fixture('xmind-zen')).sheets).toHaveLength(2);
});

const code = (bytes: Uint8Array) => {
  try {
    openXmind(bytes);
    return 'ok';
  } catch (e) {
    return e instanceof XmindError ? e.code : e;
  }
};

test('explains files it cannot open', () => {
  expect(code(fixture('xmind-8'))).toBe('legacy');
  expect(code(strToU8('hello'))).toBe('not-xmind');
  expect(code(new Uint8Array())).toBe('not-xmind');
  expect(code(zipSync({ 'a.txt': strToU8('x') }))).toBe('not-xmind');
  expect(code(zipSync({ 'content.json': strToU8('{oops') }))).toBe('damaged');
  expect(code(buildXmind([]))).toBe('damaged');
  expect(code(buildXmind([{ title: 'no root' }]))).toBe('damaged');
  expect(code(buildXmind([{ rootTopic: {} }], { '../evil.txt': strToU8('x') }))).toBe('unsafe-path');
});

test('reports a file cut short as damaged', () => {
  expect(code(fixture('xmind-2026').slice(0, 5000))).toBe('damaged');
});

/** Changes one byte of `find` where it sits in the zip, leaving the stored checksum as it was. */
function damage(bytes: Uint8Array, find: string): Uint8Array {
  const at = Buffer.from(bytes).indexOf(find);
  expect(at).toBeGreaterThan(0);
  const copy = bytes.slice();
  copy[at]! ^= 1;
  return copy;
}

test('notices damage that still unpacks', () => {
  const file = zipSync(
    {
      'content.json': strToU8(JSON.stringify([{ rootTopic: { title: 'Budget 1000' } }])),
      'resources/note.txt': strToU8('attachment text'),
    },
    { level: 0 },
  );
  expect(code(file)).toBe('ok');
  expect(code(damage(file, '1000'))).toBe('damaged');
  expect(code(damage(file, 'attachment text'))).toBe('damaged');
});

/** Rewrites the end of a zip the way zip64 writers do: the real numbers move to a record of their own. */
function asZip64(bytes: Uint8Array): Uint8Array {
  const end = bytes.length - 22;
  const old = new DataView(bytes.buffer, bytes.byteOffset + end, 22);
  const out = new Uint8Array(end + 56 + 20 + 22);
  out.set(bytes.subarray(0, end));
  out.set(bytes.subarray(end), end + 76);
  const view = new DataView(out.buffer);
  view.setUint32(end, 0x06064b50, true);
  view.setUint32(end + 32, old.getUint16(8, true), true);
  view.setUint32(end + 48, old.getUint32(16, true), true);
  view.setUint32(end + 56, 0x07064b50, true);
  view.setUint32(end + 64, end, true);
  view.setUint16(end + 76 + 8, 0xffff, true);
  view.setUint32(end + 76 + 16, 0xffffffff, true);
  return out;
}

test('checks zip64 files too', () => {
  const file = asZip64(zipSync({ 'content.json': strToU8('[{"rootTopic":{"title":"Budget 1000"}}]') }, { level: 0 }));
  expect(code(file)).toBe('ok');
  expect(code(damage(file, '1000'))).toBe('damaged');
});

test('reports text that is not valid UTF-8 as damaged', () => {
  const content = strToU8(JSON.stringify([{ rootTopic: { title: 'X' } }]));
  content[content.indexOf('X'.charCodeAt(0))] = 0xff;
  expect(code(zipSync({ 'content.json': content }))).toBe('damaged');
});

test('says when a file is password-protected', () => {
  const manifest = { 'file-entries': { 'content.json': { 'encryption-data': {} } } };
  const bytes = zipSync({
    'content.json': new Uint8Array([1, 2, 3]),
    'manifest.json': strToU8(JSON.stringify(manifest)),
  });
  expect(code(bytes)).toBe('encrypted');
});

test('refuses oversized files before unpacking them', () => {
  const codeOf = (files: { name: string; originalSize: number }[]) => {
    try {
      assertWithinLimits(files);
      return 'ok';
    } catch (e) {
      return (e as XmindError).code;
    }
  };
  expect(codeOf([{ name: 'a', originalSize: 1024 ** 3 }])).toBe('ok');
  expect(codeOf([{ name: 'a', originalSize: 1024 ** 3 + 1 }])).toBe('too-large');
  expect(codeOf(Array.from({ length: 10_001 }, (_, i) => ({ name: `${i}`, originalSize: 1 })))).toBe('too-large');
});

/** Zips a file under this name, marked as not being UTF-8. */
function unmarkedName(name: Uint8Array): Uint8Array {
  const zip = zipSync({ 'content.json': strToU8('[{"rootTopic":{}}]'), ['x'.repeat(name.length)]: strToU8('data') });
  const at = (from: number) => zip.findIndex((_, i) => i >= from && zip.subarray(i, i + name.length).every(byte => byte === 120));
  for (let i = at(0); i !== -1; i = at(i + name.length)) zip.set(name, i);
  return zip;
}

test('reads UTF-8 file names that are not marked as such', () => {
  const name = 'resources/图é.png';
  const workbook = openXmind(unmarkedName(strToU8(name)));
  expect(Object.keys(workbook.entries)).toEqual([name]);
  expect(Object.keys(openXmind(saveXmind(workbook)).entries)).toEqual([name]);
});

test('a file name in an unknown encoding does not stop a map from opening', () => {
  expect(Object.keys(openXmind(unmarkedName(new Uint8Array([0x61, 0xe9]))).entries)).toEqual(['aé']);
});

test('the sheets alone are read without unpacking the attachments', () => {
  const file = buildXmind([{ rootTopic: { title: 'root' } }], { 'resources/a.bin': new Uint8Array(1000) });
  expect(openSheets(file)).toEqual(openXmind(file).sheets);
  // Damage in an attachment goes unnoticed, because nobody looked.
  const damaged = zipSync({ 'content.json': strToU8('[{"rootTopic":{"title":"root"}}]'), a: strToU8('find me') }, { level: 0 });
  const at = Buffer.from(damaged).indexOf('find me');
  damaged[at] = 0;
  expect(() => openXmind(damaged)).toThrow('damaged');
  expect(openSheets(damaged)[0]!.rootTopic.title).toBe('root');
});

test('contents that are too large for a picture are refused before they are unpacked', () => {
  const file = buildXmind([{ rootTopic: { title: 'x'.repeat(33 * 1024 ** 2) } }]);
  expect(() => openSheets(file)).toThrow('not-xmind');
});
