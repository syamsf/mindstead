import * as fc from 'fast-check';
import { expect, test } from 'vitest';
import { buildScene, openXmind, type Rect, type Topic } from '../src/index.ts';
import { layoutSheet, type SheetLayout } from '../src/layout/sheet.ts';
import type { Box, SizeOf } from '../src/layout/tree.ts';
import { fixture } from './helpers.ts';

const sizeOf: SizeOf = t => ({ w: 100, h: typeof t.h === 'number' ? t.h : 30 });

/** The first topic drawn with this title. */
function box(layout: SheetLayout, title: string): Box {
  for (const [topic, found] of layout.boxes) if (topic.title === title) return found;
  throw new Error(`"${title}" was not drawn`);
}
const sideOf = (l: SheetLayout, title: string) => box(l, title).side;
const centerOf = (l: SheetLayout, title: string) => {
  const { x, y, w, h } = box(l, title);
  return { x: x + w / 2, y: y + h / 2 };
};
const mains = (...titles: string[]): Topic[] => titles.map(title => ({ title }));
const layoutOf = (structureClass: string | undefined, children: Topic[], extensions?: Topic['extensions']) =>
  layoutSheet({ rootTopic: { title: 'root', structureClass, extensions, children: { attached: children } } }, sizeOf);

/** Titles on one side, top to bottom. */
const column = (l: SheetLayout, side: string) =>
  [...l.boxes].filter(([t, b]) => t.title !== 'root' && b.side === side).sort((a, b) => a[1].y - b[1].y).map(([t]) => t.title);

test('logic layouts put everything on one side', () => {
  const right = layoutOf('org.xmind.ui.logic.right', mains('a', 'b', 'c'));
  expect(column(right, 'right')).toEqual(['a', 'b', 'c']);
  expect(box(right, 'a').x).toBeGreaterThan(50);
  const left = layoutOf('org.xmind.ui.logic.left', mains('a', 'b', 'c'));
  expect(column(left, 'left')).toEqual(['a', 'b', 'c']);
  expect(box(left, 'a').x + 100).toBeLessThan(-50);
});

test('map layouts order each side as XMind does', () => {
  const four = () => mains('a', 'b', 'c', 'd');
  const clockwise = layoutOf('org.xmind.ui.map.clockwise', four());
  expect([column(clockwise, 'right'), column(clockwise, 'left')]).toEqual([['a', 'b'], ['d', 'c']]);
  const anticlockwise = layoutOf('org.xmind.ui.map.anticlockwise', four());
  expect([column(anticlockwise, 'left'), column(anticlockwise, 'right')]).toEqual([['a', 'b'], ['d', 'c']]);
  for (const sc of ['org.xmind.ui.map', 'org.xmind.ui.map.balanced', undefined]) {
    const balanced = layoutOf(sc, four());
    expect([column(balanced, 'right'), column(balanced, 'left')]).toEqual([['a', 'b'], ['c', 'd']]);
  }
});

test('a single main topic goes on the right', () => {
  expect(column(layoutOf('org.xmind.ui.map.clockwise', mains('a')), 'right')).toEqual(['a']);
});

test('a clockwise map matches the XMind sample', () => {
  // XMind draws a on the right, b lower left and c upper left.
  const l = layoutSheet(openXmind(fixture('xmind-2026')).sheets[0]!, sizeOf);
  expect([sideOf(l, 'a'), sideOf(l, 'b'), sideOf(l, 'c')]).toEqual(['right', 'left', 'left']);
  expect(centerOf(l, 'c').y).toBeLessThan(centerOf(l, 'b').y);
});

test('an unbalanced map uses right-number', () => {
  const zen = layoutSheet(openXmind(fixture('xmind-zen')).sheets[0]!, sizeOf);
  expect([sideOf(zen, 'topic 1'), sideOf(zen, 'topic 2')]).toEqual(['right', 'right']);
  const withNumber = (content: string) =>
    column(
      layoutOf('org.xmind.ui.map.unbalanced', mains('a', 'b', 'c', 'd'), [
        { provider: 'org.xmind.ui.map.unbalanced', content: [{ name: 'right-number', content }] },
      ]),
      'right',
    );
  expect(withNumber('1')).toEqual(['a']);
  expect(withNumber('99')).toEqual(['a', 'b']);
  expect(withNumber('-1')).toEqual(['a', 'b']);
});

test('uses the layout set on the sheet when the central topic has none', () => {
  const l = layoutSheet(
    {
      rootTopic: { title: 'root', children: { attached: mains('a', 'b') } },
      extensions: [{ provider: 'org.xmind.ui.skeleton.structure.style', content: { centralTopic: 'org.xmind.ui.logic.left' } }],
    },
    sizeOf,
  );
  expect(column(l, 'left')).toEqual(['a', 'b']);
});

test('floating topics sit at their position and grow outward', () => {
  const floating = (title: string, x: number): Topic => ({
    title,
    position: { x, y: 50 },
    children: { attached: [{ title: `${title}1` }] },
  });
  const l = layoutSheet({ rootTopic: { children: { detached: [floating('L', -300), floating('R', 300)] } } }, sizeOf);
  expect(centerOf(l, 'L')).toEqual({ x: -300, y: 50 });
  expect([sideOf(l, 'L1'), sideOf(l, 'R1')]).toEqual(['left', 'right']);
  expect(centerOf(l, 'L1').x).toBeLessThan(-300);
});

test('a floating topic without a position does not cover the map', () => {
  const l = layoutSheet({ rootTopic: { title: 'root', children: { detached: [{ title: 'lost' }] } } }, sizeOf);
  expect(box(l, 'lost').y).toBeGreaterThan(box(l, 'root').y + 30);
});

test('absurd floating positions count as none', () => {
  for (const x of [1e300, NaN, Infinity, -2e6]) {
    const l = layoutSheet({ rootTopic: { title: 'root', children: { detached: [{ title: 'far', position: { x, y: 0 } }] } } }, sizeOf);
    expect(centerOf(l, 'far').x).toBe(0);
  }
});

test('knows where later siblings are drawn above earlier ones', () => {
  const branch = (title: string): Topic => ({ title, children: { attached: mains(`${title}1`, `${title}2`) } });
  const reversed = (structureClass: string) =>
    [...layoutOf(structureClass, ['a', 'b', 'c', 'd'].map(branch)).reversed].map(t => t.title).sort();
  expect(reversed('org.xmind.ui.map.clockwise')).toEqual(['c', 'd']);
  expect(reversed('org.xmind.ui.map.anticlockwise')).toEqual(['c', 'd']);
  expect(reversed('org.xmind.ui.map.unbalanced')).toEqual([]);
  expect(reversed('org.xmind.ui.logic.left')).toEqual([]);
});

test('collapsed topics hide what is beneath them', () => {
  const l = layoutOf(undefined, [{ title: 'a', branch: 'folded', children: { attached: mains('b') } }]);
  expect(l.boxes.size).toBe(2);
});

test('says which layouts are drawn as another one, once for each', () => {
  const [up, spreadsheet] = ['org.xmind.ui.org-chart.up', 'org.xmind.ui.spreadsheet'];
  const l = layoutOf(up, [{ title: 'a', structureClass: spreadsheet }, { title: 'b', structureClass: 'org.xmind.ui.logic.left' }, { title: 'c', structureClass: spreadsheet }]);
  expect(l.unsupported).toEqual([{ wanted: up, shown: 'org' }, { wanted: spreadsheet, shown: 'logicRight' }]);
  expect(l.boxes.size).toBe(4);
  for (const known of ['map', 'logic.left', 'org-chart.down', 'tree.left', 'timeline.horizontal', 'timeline.horizontal.up', 'fishbone.leftHeaded', 'fishbone.rightHeaded']) {
    expect(layoutOf(`org.xmind.ui.${known}`, mains('a')).unsupported).toEqual([]);
  }
});

test('works with no structureClass and null children', () => {
  expect(layoutSheet({ rootTopic: { children: null } }, sizeOf).boxes.size).toBe(1);
});

const { tree: randomTree } = fc.letrec<{ tree: Topic }>(tie => ({
  tree: fc.record({
    w: fc.integer({ min: 40, max: 400 }),
    h: fc.integer({ min: 24, max: 200 }),
    branch: fc.constantFrom(undefined, undefined, undefined, 'folded'),
    children: fc.record({ attached: fc.array(tie('tree'), { maxLength: 5, depthIdentifier: 'topic' }) }),
  }, { noNullPrototype: true }) as fc.Arbitrary<Topic>,
}));
const randomSizeOf: SizeOf = t => ({ w: t.w as number, h: t.h as number });
const randomStructure = fc.constantFrom(
  undefined,
  'org.xmind.ui.map.clockwise',
  'org.xmind.ui.map.anticlockwise',
  'org.xmind.ui.map.unbalanced',
  'org.xmind.ui.logic.right',
  'org.xmind.ui.logic.left',
);

function firstOverlap<T extends Rect>(boxes: T[]): [T, T] | null {
  for (const [i, a] of boxes.entries()) {
    for (const b of boxes.slice(i + 1)) {
      if (a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h) return [a, b];
    }
  }
  return null;
}

test('topics never overlap', async () => {
  let largest = 0;
  await fc.assert(
    fc.property(randomTree, randomStructure, (root, structureClass) => {
      const { boxes } = layoutSheet({ rootTopic: { ...root, structureClass } }, randomSizeOf);
      largest = Math.max(largest, boxes.size);
      expect(firstOverlap([...boxes.values()])).toBeNull();
    }),
    { numRuns: 200 },
  );
  expect(largest).toBeGreaterThan(10); // the generator must produce real trees, not just single topics
});

const START = new Date(2027, 2, 15).getTime();
const { tree: randomTopic } = fc.letrec<{ tree: Topic }>(tie => ({
  tree: fc.record({
    title: fc.string({ maxLength: 40 }),
    labels: fc.array(fc.string({ minLength: 1, maxLength: 60 }), { maxLength: 6 }),
    markers: fc.subarray(['priority-1', 'flag-red', 'xyz'].map(markerId => ({ markerId }))),
    extensions: fc.constantFrom([], [{ status: 'todo' }], [{ start: START, duration: 86400000, progress: 0.3 }]).map(contents =>
      contents.map(content => ({ provider: 'org.xmind.ui.task', content })),
    ),
    style: fc.constantFrom('underline', 'ellipse', 'roundedRect').map(shape => ({ properties: { 'shape-class': shape } })),
    children: fc.record({ attached: fc.array(tie('tree'), { maxLength: 4, depthIdentifier: 'content' }) }),
  }, { noNullPrototype: true }) as fc.Arbitrary<Topic>,
}));

test('nothing on a topic overlaps anything else', async () => {
  let labels = 0;
  await fc.assert(
    fc.property(randomTopic, randomStructure, (root, structureClass) => {
      const { nodes, bounds } = buildScene({ rootTopic: { ...root, structureClass } }, (text, font) => text.length * font.size * 0.6);
      const outside: Rect[] = [];
      for (const { box, size } of nodes) {
        const icons = size.icons.map(({ x, y }) => ({ x, y, w: 16, h: 16 }));
        const inside: Rect[] = [size.title, ...icons, ...(size.card ? [size.card.bar] : [])];
        for (const { x, y, w, h } of inside) {
          expect(Math.min(x, y, box.w - (x + w), box.h - (y + h))).toBeGreaterThanOrEqual(-1e-6);
        }
        expect(firstOverlap(inside)).toBeNull();
        // Rounding errors in sums are not overlaps.
        const shrunk = ({ x, y, w, h }: Rect) => ({ x: x + 1e-6, y: y + 1e-6, w: w - 2e-6, h: h - 2e-6 });
        outside.push(shrunk(box), ...size.labels.map(({ rect }) => shrunk({ ...rect, x: box.x + rect.x, y: box.y + rect.y })));
        labels += size.labels.length;
      }
      expect(firstOverlap(outside)).toBeNull();
      for (const { x, y, w, h } of outside) {
        expect(Math.min(x - bounds.x, y - bounds.y, bounds.x + bounds.w - (x + w), bounds.y + bounds.h - (y + h))).toBeGreaterThanOrEqual(0);
      }
    }),
    { numRuns: 150 },
  );
  expect(labels).toBeGreaterThan(100);
});

test('lines still meet the middle of a topic that has labels', () => {
  const l = layoutSheet(
    { rootTopic: { title: 'root', structureClass: 'org.xmind.ui.logic.right', children: { attached: [{ title: 'a', children: { attached: mains('b') } }] } } },
    topic => ({ w: 100, h: 30, below: topic.title === 'a' ? 60 : 0 }),
  );
  expect(centerOf(l, 'a').y).toBe(centerOf(l, 'b').y);
});
