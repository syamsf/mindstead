import { expect, test } from 'vitest';
import { isMapName, isNewName, isPath, numbered, copyName } from '../src/names.ts';

const cafe = 'Caf\u00e9';

test.each(['v1.2 100% #1?.xmind', cafe, cafe.normalize('NFD'), '🚀.xmind', 'a', 'Q&A "x" <y>'])('allows %s', name => {
  expect(isNewName(name)).toBe(true);
  expect(isPath(`folder/${name}`)).toBe(true);
});

test.each(['', '.', '..', '.hidden', 'a/b', 'a\\b', 'a\0b', 'a\nb', 'a\u007fb', 'a ', 'a.', 'é'.repeat(128)])('refuses the new name %j', name => {
  expect(isNewName(name)).toBe(false);
});

test('files that are already there may end in a space or a dot', () => {
  expect(isPath('old /x..')).toBe(true);
});

test.each(['', '/etc', 'a//b', 'a/', '../x', 'a/../../x', 'a/./b', '.mindmap/x', 'a/.b/c', 'a\\..\\b', 'a\0'])('refuses the path %j', path => {
  expect(isPath(path)).toBe(false);
});

test('knows maps by their ending', () => {
  expect(['a.xmind', 'a.XMIND', 'xmind', 'a.xmind.zip'].map(isMapName)).toEqual([true, true, false, false]);
});

test('numbers go before the ending', () => {
  expect(numbered('Work/v1.2.xmind', 1)).toBe('Work/v1.2.xmind');
  expect(numbered('Work/v1.2.xmind', 3)).toBe('Work/v1.2 3.xmind');
});

test('added words and numbers fit into the longest name', () => {
  const longest = `${'é'.repeat(124)}x.xmind`;
  expect(Buffer.byteLength(longest)).toBe(255);
  for (const name of [numbered(`Work/${longest}`, 12), copyName(`Work/${longest}`)]) {
    expect(Buffer.byteLength(name.slice('Work/'.length))).toBeLessThanOrEqual(255);
    expect(name).toMatch(/^Work\/é+ (12|copy)\.xmind$/);
  }
});
