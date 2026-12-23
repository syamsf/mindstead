import { expect, test } from 'vitest';
import { drawMarker } from '../src/scene/icons.ts';
import { toMarkup } from '../src/scene/svg.ts';
import { MARKER_GROUPS, markerGroup, markerName } from '../src/topic/markers.ts';

const all = MARKER_GROUPS.flatMap(group => group.markers);
const drawing = (id: string) => toMarkup(drawMarker(id, 10, 20, 16));

test('knows every marker once, by name', () => {
  expect(MARKER_GROUPS.map(({ id, markers }) => [id, markers.length])).toEqual([
    ['priority', 9], ['task', 10], ['flag', 10], ['star', 10], ['people', 10], ['tag', 9], ['half-star', 6],
    ['smiley', 14], ['arrow', 11], ['symbol', 80], ['week', 7], ['month', 12],
  ]);
  expect(new Set(all.map(({ id }) => id)).size).toBe(all.length);
  expect(MARKER_GROUPS.filter(group => !group.isSingle).map(({ id }) => id)).toEqual(['arrow', 'symbol']);
  expect(markerName('priority-1')).toBe('Priority 1');
  expect(markerName('flag-dark-blue')).toBe('Dark blue flag');
  expect(markerName('week-wed')).toBe('Wednesday');
  expect(markerName('xyz-9')).toBe('xyz-9');
  expect(markerName('constructor')).toBe('constructor');
});

test('names tell markers apart', () => {
  const names = all.map(({ name }) => name);
  expect(names.filter((name, i) => names.indexOf(name) !== i)).toEqual([]);
});

test('finds the group, also of markers it does not know', () => {
  expect(markerGroup('half-star-red')).toBe('half-star');
  expect(markerGroup('c_simbol-plus')).toBe('symbol');
  expect(markerGroup('c_symbol_like')).toBe('symbol');
  expect(markerGroup('other-email')).toBe('symbol');
  expect(markerGroup('week-web')).toBe('week'); // how older versions of XMind spell Wednesday
  expect(markerGroup('flag-pink')).toBe('flag');
  expect(markerGroup('xyz-9')).toBe('xyz');
  expect(markerGroup('toString')).toBe('toString');
});

test('every marker has a drawing of its own', () => {
  const neutral = drawing('xyz-9').replace('xyz-9', '');
  const seen = new Map<string, string>();
  for (const { id, name } of all) {
    const drawn = drawing(id);
    expect(drawn, id).toContain(`<title>${name}</title>`);
    expect(drawn).not.toMatch(/undefined|NaN|null/);
    const picture = drawn.replace(/<title>.*?<\/title>/, '');
    expect(picture, id).not.toBe(neutral.replace(/<title>.*?<\/title>/, ''));
    expect(seen.get(picture), `${id} looks like ${seen.get(picture)}`).toBeUndefined();
    seen.set(picture, id);
  }
  expect(drawing('week-web')).toBe(drawing('week-wed'));
});

test('unknown markers get a neutral picture with their id', () => {
  for (const id of ['toString', 'xyz-9', 'flag-pink', '__proto__']) {
    expect(drawing(id)).toContain(`<title>${id}</title>`);
    expect(drawing(id).replace(id, '')).toBe(drawing('unknown').replace('unknown', ''));
  }
});
