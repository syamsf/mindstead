import { strToU8 } from 'fflate';
import { expect, test } from 'vitest';
import { imageSize, imageType, openXmind } from '../src/index.ts';
import { exif, fixture, png } from './helpers.ts';

const bytes = (...parts: (string | number[])[]) =>
  Uint8Array.from(parts.flatMap(part => (typeof part === 'string' ? [...part].map(letter => letter.charCodeAt(0)) : part)));

/** A JPEG up to where its size is written, after a table that looks a little like a size. */
const jpeg = (w: number, h: number, orientation?: number) =>
  bytes([0xff, 0xd8], orientation === undefined ? [] : [...exif(orientation)], [0xff, 0xc4, 0, 5, 1, 2, 3], [0xff, 0xff, 0xc2, 0, 11, 8, h >> 8, h & 255, w >> 8, w & 255, 1, 0, 0, 0]);

test.each([
  ['png', png(300, 200), 300, 200],
  ['gif', bytes('GIF89a', [44, 1, 200, 0, 0]), 300, 200],
  ['jpeg', jpeg(300, 200), 300, 200],
  ['jpeg', jpeg(300, 200, 1), 300, 200],
  ['jpeg', jpeg(300, 200, 3), 300, 200],
  ['jpeg', jpeg(300, 200, 6), 200, 300],
  ['webp', bytes('RIFF', [0, 0, 0, 0], 'WEBPVP8X', [10, 0, 0, 0, 0, 0, 0, 0], [43, 1, 0], [199, 0, 0]), 300, 200],
  ['webp', bytes('RIFF', [0, 0, 0, 0], 'WEBPVP8L', [9, 0, 0, 0], [0x2f, 0x2b, 0xc1, 0x31, 0]), 300, 200],
  ['webp', bytes('RIFF', [0, 0, 0, 0], 'WEBPVP8 ', [9, 0, 0, 0], [0, 0, 0, 0x9d, 1, 0x2a, 44, 1, 200, 0x40]), 300, 200],
] as const)('reads the size of a %s', (type, data, w, h) => {
  expect(imageType(data)).toBe(type);
  expect(imageSize(data)).toEqual({ w, h });
});

test.each([
  ['<svg width="30" height="20px"/>', 30, 20],
  ['<svg width="3in" height="72pt"/>', 288, 96],
  ['\ufeff<?xml version="1.0"?>\n<!-- <svg width="1" height="1"> --><!DOCTYPE svg [<!ENTITY a "<svg>">]>\n<svg\n viewBox="0 0 48 24" stroke-width="3"/>', 48, 24],
  ["<svg viewBox='-5,-5 48 24' width='100%' height='100%'/>", 48, 24],
  ['<svg viewBox="0 0 48 24" width="96"/>', 96, 48],
  ['<svg width="2em" height="4ex"/>', 32, 32],
  ['<svg xmlns="x"/>', 300, 150],
])('reads the size of %s', (text, w, h) => {
  expect(imageType(strToU8(text))).toBe('svg');
  expect(imageSize(strToU8(text))).toEqual({ w, h });
});

test('what is no picture, or has no size, gives null', () => {
  for (const data of [new Uint8Array(), strToU8('hello <svg width="1" height="1"/>'), strToU8('<html><svg/></html>'), strToU8('<!-- '.repeat(50_000)), strToU8('<svgx/>')]) {
    expect(imageType(data)).toBeNull();
    expect(imageSize(data)).toBeNull();
  }
  expect(imageSize(png(0, 5))).toBeNull();
  expect(imageSize(strToU8('<svg width="0" height="5"/>'))).toBeNull();
  for (const whole of [png(3, 2), jpeg(3, 2, 6)]) for (let length = 0; length < whole.length - 8; length++) expect(() => imageSize(whole.subarray(0, length))).not.toThrow();
  expect(imageSize(jpeg(3, 2).subarray(0, 12))).toBeNull();
});

test('reads every picture in the sample files', () => {
  for (const name of ['xmind-2026', 'xmind-zen']) {
    for (const [path, data] of Object.entries(openXmind(fixture(name)).entries)) {
      if (/\.(png|jpe?g|svg)$/.test(path)) expect(imageSize(data), path).toEqual({ w: expect.any(Number), h: expect.any(Number) });
    }
  }
});
