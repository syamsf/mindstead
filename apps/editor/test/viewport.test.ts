import { expect, test } from 'vitest';
import { fit, pan, reveal, zoomAt } from '../src/viewport.ts';

test('fit centers the map and never enlarges it', () => {
  expect(fit({ x: 0, y: 0, w: 100, h: 100 }, { w: 1000, h: 500 })).toEqual({ scale: 1, x: 450, y: 200 });
  expect(fit({ x: -500, y: 0, w: 2000, h: 100 }, { w: 1080, h: 500 }).scale).toBe(0.5);
});

test('fit gives a usable view when the screen has no size yet', () => {
  const v = fit({ x: 0, y: 0, w: 100, h: 100 }, { w: 0, h: 0 });
  expect(v.scale).toBeGreaterThan(0);
});

test('zooming keeps the point under the cursor still', () => {
  expect(zoomAt({ scale: 1, x: 10, y: 20 }, { x: 110, y: 220 }, 2)).toEqual({ scale: 2, x: -90, y: -180 });
});

test('zoom stops at its limits without moving the map', () => {
  expect(zoomAt({ scale: 4, x: 5, y: 6 }, { x: 100, y: 100 }, 2)).toEqual({ scale: 4, x: 5, y: 6 });
  expect(zoomAt({ scale: 0.02, x: 5, y: 6 }, { x: 100, y: 100 }, 0.5)).toEqual({ scale: 0.02, x: 5, y: 6 });
});

test('panning moves the map', () => {
  expect(pan({ scale: 2, x: 1, y: 2 }, 10, -5)).toEqual({ scale: 2, x: 11, y: -3 });
});

test('reveal moves the map only as far as needed', () => {
  const screen = { w: 1000, h: 500 };
  const v = { scale: 2, x: 0, y: 0 };
  const box = (x: number, y: number) => ({ x, y, w: 100, h: 50 });
  expect(reveal(v, box(100, 100), screen)).toBe(v);
  expect(reveal(v, box(-10, 100), screen)).toEqual({ scale: 2, x: 44, y: 0 }); // 24 px of room at the left
  expect(reveal(v, box(450, 100), screen)).toEqual({ scale: 2, x: -124, y: 0 });
  expect(reveal(v, box(100, -5), screen)).toEqual({ scale: 2, x: 0, y: 34 });
  expect(reveal(v, box(100, 240), screen)).toEqual({ scale: 2, x: 0, y: -104 });
  expect(reveal(v, { x: 10, y: 10, w: 900, h: 900 }, screen)).toEqual({ scale: 2, x: 4, y: 4 });
});

test('reveal leaves room for what is over the map', () => {
  const screen = { w: 1000, h: 500 };
  const box = (y: number) => ({ x: 100, y, w: 100, h: 50 });
  const v = { scale: 1, x: 0, y: 0 };
  expect(reveal(v, box(100), screen, 24, 60)).toBe(v);
  expect(reveal(v, box(30), screen, 24, 60)).toEqual({ scale: 1, x: 0, y: 54 });
  expect(reveal(v, box(480), screen, 24, 60)).toEqual({ scale: 1, x: 0, y: -54 });
});
