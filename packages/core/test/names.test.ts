import * as fc from 'fast-check';
import { expect, test } from 'vitest';
import { nameWith } from '../src/index.ts';

const bytes = (text: string) => new TextEncoder().encode(text).length;

test('a name that fits is only put together', () => {
  expect(nameWith('Plan', ' copy', '.xmind')).toBe('Plan copy.xmind');
});

test('a long name gets shorter, but never within a character', () => {
  expect(nameWith('a'.repeat(249), ' copy', '.xmind')).toBe(`${'a'.repeat(244)} copy.xmind`);
  expect(nameWith('é'.repeat(124), ' copy', '.xmind')).toBe(`${'é'.repeat(122)} copy.xmind`);
  const family = '👨‍👩‍👧';
  expect(nameWith(family.repeat(14), ' copy', '.xmind')).toBe(`${family.repeat(13)} copy.xmind`);
  expect(nameWith(`${'a'.repeat(243)}  bc`, ' copy', '.xmind')).toBe(`${'a'.repeat(243)} copy.xmind`);
});

test('every name fits', async () => {
  await fc.assert(
    fc.property(fc.string({ unit: 'grapheme', maxLength: 300 }), base => {
      const name = nameWith(base, ' copy 12', '.xmind');
      expect(bytes(name)).toBeLessThanOrEqual(255);
      expect(name.endsWith(' copy 12.xmind')).toBe(true);
    }),
  );
});
