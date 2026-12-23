import { expect, test } from 'vitest';
import { fit, pan, zoomAt } from '../src/viewport.ts';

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
