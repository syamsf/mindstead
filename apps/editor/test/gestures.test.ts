import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import { createGestures, type Meaning } from '../src/gestures.ts';
import { pan, toMap, zoomAt, type Viewport } from '../src/viewport.ts';

beforeEach(() => void vi.useFakeTimers({ now: 1000 }));
afterEach(() => void vi.useRealTimers());

/** Fingers are 'a', 'b' and 'c'. */
function hands(isTaken = true) {
  const found: Meaning[] = [];
  const gestures = createGestures(meaning => {
    found.push(meaning);
    return meaning.kind === 'hold' && isTaken;
  });
  const touch = (finger: string, x: number, y: number) => ({ id: finger.charCodeAt(0), x, y, at: Date.now() });
  return {
    found,
    down: (finger: string, x: number, y: number) => gestures.down(touch(finger, x, y)),
    move: (finger: string, x: number, y: number) => gestures.move(touch(finger, x, y)),
    up: (finger: string, x: number, y: number) => gestures.up(touch(finger, x, y)),
    cancel: gestures.cancel,
    kinds: () => found.map(({ kind }) => kind),
    wait: (time: number) => vi.advanceTimersByTime(time),
  };
}

test('a short touch is a tap, also if the finger trembles', () => {
  const { found, down, move, up } = hands();
  down('a', 100, 50);
  move('a', 105, 54);
  up('a', 106, 54);
  expect(found).toEqual([{ kind: 'tap', at: { x: 100, y: 50 } }]);
});

test('a second tap soon and near is another meaning, and a third one starts anew', () => {
  const { down, up, wait, kinds } = hands();
  const tap = (x: number) => (down('a', x, 0), up('a', x, 0));
  tap(0);
  wait(300);
  tap(20);
  tap(20);
  expect(kinds()).toEqual(['tap', 'again', 'tap']);
  wait(400);
  tap(20); // too late
  tap(60); // too far
  expect(kinds().slice(3)).toEqual(['tap', 'tap']);
});

test('a pan between two taps keeps them apart', () => {
  const { down, move, up, kinds } = hands();
  down('a', 0, 0), up('a', 0, 0);
  down('a', 0, 0), move('a', 30, 0), up('a', 30, 0);
  down('a', 0, 0), up('a', 0, 0);
  expect(kinds()).toEqual(['tap', 'pan', 'tap']);
});

test('one finger moves the map, by just as much as it moved', () => {
  const { found, down, move, up, wait } = hands();
  down('a', 0, 0);
  move('a', 6, 0);
  expect(found).toEqual([]);
  move('a', 12, 0);
  move('a', 20, 5);
  wait(2000);
  move('a', 21, 5);
  up('a', 21, 5);
  expect(found).toEqual([{ kind: 'pan', dx: 12, dy: 0 }, { kind: 'pan', dx: 8, dy: 5 }, { kind: 'pan', dx: 1, dy: 0 }]);
});

test('a slow drag never holds', () => {
  const { down, move, wait, kinds } = hands();
  down('a', 0, 0);
  for (let x = 3; x <= 60; x += 3) (wait(100), move('a', x, 0));
  wait(1000);
  expect(new Set(kinds())).toEqual(new Set(['pan']));
});

test('half a second in one place is a hold, and nothing else after that', () => {
  const { found, down, move, up, wait } = hands();
  down('a', 7, 8);
  wait(499);
  expect(found).toEqual([]);
  wait(1);
  expect(found).toEqual([{ kind: 'hold', at: { x: 7, y: 8 } }]);
  move('a', 100, 100); // whoever took the hold follows the finger
  down('b', 0, 0);
  move('b', 50, 0);
  up('a', 100, 100);
  move('b', 90, 0);
  up('b', 90, 0);
  expect(found).toHaveLength(1);
  down('a', 0, 0), up('a', 0, 0);
  expect(found).toHaveLength(2);
});

test('a hold that nobody takes is as if it had not been', () => {
  const moving = hands(false);
  moving.down('a', 0, 0), moving.wait(800), moving.move('a', 40, 0);
  expect(moving.kinds()).toEqual(['hold', 'pan']);
  const still = hands(false);
  still.down('a', 0, 0), still.wait(800), still.up('a', 0, 0);
  expect(still.kinds()).toEqual(['hold', 'tap']);
});

/** Where the map is after all these. */
const after = (found: Meaning[], start: Viewport) =>
  found.reduce((v, meaning) => (meaning.kind === 'pan' ? pan(v, meaning.dx, meaning.dy) : meaning.kind === 'zoom' ? zoomAt(pan(v, meaning.dx, meaning.dy), meaning.center, meaning.factor) : v), start);

test('what is between two fingers stays between them', () => {
  const { found, down, move, kinds } = hands();
  const start = { scale: 1, x: 10, y: 20 };
  const between = toMap(start, { x: 150, y: 100 });
  down('a', 100, 100), down('b', 200, 100);
  move('a', 80, 130), move('b', 320, 170), move('a', 60, 110);
  expect(new Set(kinds())).toEqual(new Set(['zoom']));
  const end = after(found, start);
  expect(toMap(end, { x: 190, y: 140 }).x).toBeCloseTo(between.x);
  expect(toMap(end, { x: 190, y: 140 }).y).toBeCloseTo(between.y);
  expect(end.scale).toBeCloseTo(Math.hypot(260, 60) / 100);
});

test('two fingers in one place do not zoom without end', () => {
  const { found, down, move } = hands();
  down('a', 100, 100), down('b', 100, 100), move('b', 100.5, 100), move('b', 180, 100);
  for (const meaning of found) if (meaning.kind === 'zoom') expect(meaning.factor).toBeLessThan(100);
});

for (const [name, before] of [
  ['a tap', () => {}],
  ['a pan', (h: ReturnType<typeof hands>) => h.move('a', 50, 0)],
] as const) {
  test(`a second finger during ${name} zooms, and the one that stays pans on and never taps or holds`, () => {
    for (const [first, last] of [['a', 'b'], ['b', 'a']] as const) {
      const h = hands();
      h.down('a', 0, 0);
      before(h);
      h.down('b', 100, 0);
      h.move('b', 120, 0);
      expect(h.kinds().at(-1)).toBe('zoom');
      h.up(first, first === 'a' ? 50 : 120, 0);
      const count = h.found.length;
      h.wait(1000);
      expect(h.found).toHaveLength(count);
      const from = last === 'a' ? (name === 'a pan' ? 50 : 0) : 120;
      h.move(last, from + 2, 0);
      expect(h.found.slice(count)).toEqual([{ kind: 'pan', dx: 2, dy: 0 }]);
      h.up(last, from + 2, 0);
      expect(h.found).toHaveLength(count + 1);
    }
  });
}

test('two fingers that only touch do nothing', () => {
  const { found, down, up, wait } = hands();
  down('a', 0, 0), down('b', 100, 0), wait(1000), up('a', 0, 0), up('b', 100, 0);
  expect(found).toEqual([]);
});

test('of three fingers, two zoom, and nothing jumps when one is lifted', () => {
  const { found, down, move, up } = hands();
  down('a', 0, 0), down('b', 100, 0), down('c', 500, 500);
  move('c', 600, 600);
  expect(found).toEqual([]);
  move('b', 200, 0);
  expect(found).toEqual([{ kind: 'zoom', center: { x: 100, y: 0 }, factor: 2, dx: 50, dy: 0 }]);
  up('a', 0, 0);
  move('c', 601, 600);
  const [, last] = found as [Meaning, Extract<Meaning, { kind: 'zoom' }>];
  expect(last.kind).toBe('zoom');
  expect(last.factor).toBeCloseTo(1, 2);
  expect(last.dx).toBeCloseTo(0.5);
});

test('cancel ends everything, whatever was going on', () => {
  const states: ((h: ReturnType<typeof hands>) => void)[] = [
    () => {},
    h => h.down('a', 0, 0),
    h => (h.down('a', 0, 0), h.move('a', 40, 0)),
    h => (h.down('a', 0, 0), h.wait(600)),
    h => (h.down('a', 0, 0), h.down('b', 9, 0)),
    h => (h.down('a', 0, 0), h.down('b', 9, 0), h.up('a', 0, 0)),
    h => (h.down('a', 0, 0), h.up('a', 0, 0)),
  ];
  for (const enter of states) {
    const h = hands();
    enter(h);
    h.cancel();
    const count = h.found.length;
    h.wait(1000);
    h.move('a', 90, 90), h.up('a', 90, 90), h.up('b', 0, 0);
    expect(h.found).toHaveLength(count);
    h.down('a', 0, 0), h.up('a', 0, 0);
    expect(h.kinds().slice(count)).toEqual(['tap']);
  }
});
