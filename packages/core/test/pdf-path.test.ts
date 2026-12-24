import { expect, test } from 'vitest';
import { drawMarker, MARKER_GROUPS, pathToPdf, type Drawn } from '../src/index.ts';
import { LUCIDE } from '../src/scene/lucide.ts';

type Point = [x: number, y: number];
type Line = Point[];

const STEPS = 64;
const steps = (at: (t: number) => Point): Line => Array.from({ length: STEPS + 1 }, (_, i) => at(i / STEPS));
const between = (points: Point[]) => (t: number): Point => {
  let left = points;
  while (left.length > 1) left = left.slice(1).map((p, i) => [left[i]![0] * (1 - t) + p[0] * t, left[i]![1] * (1 - t) + p[1] * t]);
  return left[0]!;
};

/** The lines that these PDF operators draw. */
function drawnBy(operators: string): Line[] {
  const lines: Line[] = [];
  const numbers: number[] = [];
  let at: Point = [NaN, NaN];
  for (const word of operators.split(/\s+/).filter(Boolean)) {
    if (/^-?\d*\.?\d+$/.test(word)) {
      numbers.push(Number(word));
      continue;
    }
    const points = Array.from({ length: numbers.length / 2 }, (_, i): Point => [numbers[2 * i]!, numbers[2 * i + 1]!]);
    numbers.length = 0;
    const line = lines.at(-1);
    if (word === 'm') lines.push([points[0]!]);
    else if (word === 'l') line!.push(points[0]!);
    else if (word === 'c') line!.push(...steps(between([at, ...points])));
    else if (word === 'h') line!.push(line![0]!);
    else throw new Error(`${word} is no path operator`);
    at = lines.at(-1)!.at(-1)!;
  }
  return lines;
}

/** Points on the path itself, worked out as the SVG specification says. */
function pointsOn(d: string): Line[] {
  const lines: Line[] = [];
  let [at, start, control]: [Point, Point, Point | null] = [[0, 0], [0, 0], null];
  let before = '';
  for (const [, letter, rest] of d.matchAll(/([a-z])([^a-z]*)/gi)) {
    const kind = letter!.toUpperCase();
    const isRelative = letter !== kind;
    const pattern = kind === 'A' ? /(\d*\.?\d+)[\s,]*(\d*\.?\d+)[\s,]*(-?\d*\.?\d+)[\s,]+([01])[\s,]*([01])[\s,]*(-?\d*\.?\d+)[\s,]*(-?\d*\.?\d+)/g : /-?\d*\.?\d+(?:e-?\d+)?/g;
    const count = { M: 2, L: 2, H: 1, V: 1, C: 6, S: 4, Q: 4, T: 2, A: 7, Z: 0 }[kind]!;
    const all = [...rest!.matchAll(pattern)].flatMap(match => (kind === 'A' ? match.slice(1) : [match[0]]).map(Number));
    for (let i = 0; i === 0 || i < all.length; i += count || 1) {
      const given = all.slice(i, i + count);
      const [dx, dy] = isRelative ? at : [0, 0];
      const pair = (j: number): Point => [given[j]! + dx, given[j + 1]! + dy];
      const mirrored = (kinds: string): Point => (control && kinds.includes(before) ? [2 * at[0] - control[0], 2 * at[1] - control[1]] : at);
      let points: Line = [];
      let next: Point | null = null;
      if (kind === 'M') {
        if (i === 0) {
          at = start = pair(0);
          lines.push([at]);
        } else points = [pair(0)];
      } else if (kind === 'Z') points = [start];
      else {
        if (before === 'Z') lines.push([at]);
        if (kind === 'L') points = [pair(0)];
        if (kind === 'H') points = [[given[0]! + dx, at[1]]];
        if (kind === 'V') points = [[at[0], given[0]! + dy]];
        if (kind === 'C') points = steps(between([at, pair(0), (next = pair(2)), pair(4)]));
        if (kind === 'S') points = steps(between([at, mirrored('CS'), (next = pair(0)), pair(2)]));
        if (kind === 'Q') points = steps(between([at, (next = pair(0)), pair(2)]));
        if (kind === 'T') points = steps(between([at, (next = mirrored('QT')), pair(0)]));
        if (kind === 'A') points = arc(at, given, pair(5));
      }
      lines.at(-1)!.push(...points);
      at = points.at(-1) ?? at;
      [control, before] = [next, kind];
    }
  }
  return lines;
}

function arc(from: Point, [a, b, degrees, large, sweep]: number[], to: Point): Line {
  let [rx, ry] = [Math.abs(a!), Math.abs(b!)];
  if (rx === 0 || ry === 0) return [to];
  const [cos, sin] = [Math.cos((degrees! * Math.PI) / 180), Math.sin((degrees! * Math.PI) / 180)];
  const half: Point = [(from[0] - to[0]) / 2, (from[1] - to[1]) / 2];
  const [x, y] = [cos * half[0] + sin * half[1], -sin * half[0] + cos * half[1]];
  const grow = Math.max(1, Math.hypot(x / rx, y / ry));
  [rx, ry] = [rx * grow, ry * grow];
  const root = Math.sqrt(Math.max(0, (rx * ry) ** 2 / ((rx * y) ** 2 + (ry * x) ** 2) - 1)) * (large === sweep ? -1 : 1);
  const [cx, cy] = [(root * rx * y) / ry, (-root * ry * x) / rx];
  const center: Point = [cos * cx - sin * cy + (from[0] + to[0]) / 2, sin * cx + cos * cy + (from[1] + to[1]) / 2];
  const first = Math.atan2((y - cy) / ry, (x - cx) / rx);
  let turn = Math.atan2((-y - cy) / ry, (-x - cx) / rx) - first;
  if (sweep === 1 && turn < 0) turn += 2 * Math.PI;
  if (sweep === 0 && turn > 0) turn -= 2 * Math.PI;
  return steps(t => {
    const [u, v] = [rx * Math.cos(first + t * turn), ry * Math.sin(first + t * turn)];
    return [center[0] + cos * u - sin * v, center[1] + sin * u + cos * v];
  });
}

function distance(point: Point, line: Line): number {
  let least = Infinity;
  for (const [i, a] of line.entries()) {
    const b = line[i + 1] ?? a;
    const [dx, dy] = [b[0] - a[0], b[1] - a[1]];
    const share = Math.min(1, Math.max(0, ((point[0] - a[0]) * dx + (point[1] - a[1]) * dy) / (dx * dx + dy * dy || 1)));
    least = Math.min(least, Math.hypot(point[0] - a[0] - share * dx, point[1] - a[1] - share * dy));
  }
  return least;
}

function expectSame(d: string) {
  const [is, want] = [drawnBy(pathToPdf(d)), pointsOn(d)];
  expect(is, d).toHaveLength(want.length);
  for (const [i, line] of want.entries()) {
    const furthest = Math.max(...line.map(point => distance(point, is[i]!)), ...is[i]!.map(point => distance(point, line)));
    expect(furthest, d).toBeLessThan(0.05);
    expect(Math.hypot(line.at(-1)![0] - is[i]!.at(-1)![0], line.at(-1)![1] - is[i]!.at(-1)![1]), d).toBeLessThan(0.01);
  }
}

test('writes lines and curves as PDF operators', () => {
  expect(pathToPdf('M1 2L3 4.5H-6V7.12345Z')).toBe('1 2 m\n3 4.5 l\n-6 4.5 l\n-6 7.123 l\nh');
  expect(pathToPdf('M0 0C1 2 3 4 5 6')).toBe('0 0 m\n1 2 3 4 5 6 c');
  expect(pathToPdf('M0 0Q3 3 6 0')).toBe('0 0 m\n2 2 4 2 6 0 c');
  expect(pathToPdf('')).toBe('');
});

test('knows every command, absolute and relative', () => {
  for (const d of [
    'M10 10L20 25H40V5Z',
    'm10 10l20 25h40v5z',
    'M10 10 20 20 30 10',
    'm10 10 20 20 30 10',
    'M0 0C10 0 20 10 20 20S30 40 40 20',
    'm5 5c10 0 20 10 20 20s10 20 20 0',
    'M0 0S30 40 40 20',
    'M0 0Q10 20 20 0T40 0T60 10',
    'm5 5q10 20 20 0t20 0t20 10',
    'M0 0T40 0',
    'M0 0L5 5Q10 20 20 0C1 1 2 2 3 3T40 0',
    'M10 10h5zl20 20M1 1h9z',
    'M10 10h5zh20',
  ]) {
    expectSame(d);
  }
});

test('arcs become curves', () => {
  for (const flags of ['0 0', '0 1', '1 0', '1 1']) {
    expectSame(`M10 20A30 20 0 ${flags} 50 40`);
    expectSame(`m10 20a30 20 35 ${flags} 25 -15`);
    expectSame(`M10 20a5 5 0 ${flags} 60 0`); // too small, so it grows
  }
  expectSame('M10 20a0 5 0 0 1 60 0');
  expect(pathToPdf('M10 20a5 5 0 0 1 0 0')).toBe('10 20 m');
  const turns = pathToPdf('M0 0a10 10 0 1 1 .01 0').split('\n');
  expect(turns.filter(line => line.endsWith('c'))).toHaveLength(4);
});

test('numbers and flags can touch each other', () => {
  expect(pathToPdf('M1.5.5-2-3e1')).toBe('1.5 0.5 m\n-2 -30 l');
  expect(pathToPdf('M0,0a1 1 0 011 1')).toBe(pathToPdf('M0 0 a 1 1 0 0 1 1 1'));
  expect(pathToPdf('M0 0a1 1 0 10-1.5.5')).toBe(pathToPdf('M0 0 a 1 1 0 1 0 -1.5 0.5'));
});

test('something else than a path is refused', () => {
  for (const wrong of ['L1 1', '1 1', 'M1', 'M1 1X2 2', 'M1 1A1 1 0 2 0 1 1', 'M1 1Lx', 'M1 1L1e999 1', 'M1 1Z5']) expect(() => pathToPdf(wrong), wrong).toThrow();
});

test('all icons look the same', () => {
  const paths: string[] = Object.values(LUCIDE).flat();
  const collect = (shapes: Drawn[]) => {
    for (const { attributes, children } of shapes) {
      if (attributes.d !== undefined) paths.push(String(attributes.d));
      collect(children ?? []);
    }
  };
  for (const { id } of MARKER_GROUPS.flatMap(({ markers }) => markers)) collect(drawMarker(id, 0, 0, 16));
  collect(drawMarker('unknown', 0, 0, 16));
  expect(paths.length).toBeGreaterThan(100);
  for (const d of new Set(paths)) expectSame(d);
});
