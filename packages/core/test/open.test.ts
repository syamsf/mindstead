import { strToU8, zipSync } from 'fflate';
import { expect, test } from 'vitest';
import { openXmind, XmindError } from '../src/index.ts';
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
