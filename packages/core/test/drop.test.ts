import { expect, test } from 'vitest';
import { buildScene, openXmind, type MeasureText, type Topic } from '../src/index.ts';
import { dropAt as dropAfterMove } from '../src/layout/drop.ts';
import { isWithin } from '../src/topic/path.ts';
import { fixture } from './helpers.ts';

const measure: MeasureText = (text, font) => [...text].length * font.size * 0.6;
const t = (title: string, ...attached: Topic[]): Topic => ({ title, children: { attached } });
const scene = (structureClass: string) =>
  buildScene(
    {
      rootTopic: {
        title: 'root',
        structureClass,
        children: {
          attached: [t('a', t('a0'), t('a1')), t('b'), t('c', t('c0')), t('d')],
          detached: [{ title: 'floating', position: { x: 0, y: 600 } }],
        },
      },
    },
    measure,
  );
type Scene = ReturnType<typeof scene>;
const dropAt = (s: Scene, keys: string[], point: { x: number; y: number }, moved = { x: 0, y: 0 }) => dropAfterMove(s, keys, point, moved);
const node = (s: Scene, title: string) => s.nodes.find(n => n.topic.title === title)!;
/** A point in a topic's box; 0,0 is the top left corner and 1,1 the bottom right. */
const at = (s: Scene, title: string, fx: number, fy: number) => {
  const { box } = node(s, title);
  return { x: box.x + box.w * fx, y: box.y + box.h * fy };
};
const logic = scene('org.xmind.ui.logic.right');
const clockwise = scene('org.xmind.ui.map.clockwise');

test('the middle of a topic means into it, at the end', () => {
  expect(dropAt(logic, ['r.1'], at(logic, 'a', 0.5, 0.5))).toEqual({ to: { parent: 'r.0', index: 2, joins: 'previous' }, into: 'r.0' });
  expect(dropAt(logic, ['r.0'], at(logic, 'root', 0.5, 0.01))).toEqual({ to: { parent: 'r', index: 4, joins: 'previous' }, into: 'r' });
  expect(dropAt(logic, ['r.0'], at(logic, 'floating', 0.5, 0.99))).toMatchObject({ to: { parent: 'f0', index: 0 }, into: 'f0' });
});

test('the edges of a topic mean above and below it', () => {
  const above = dropAt(logic, ['r.3'], at(logic, 'b', 0.5, 0.1))!;
  expect(above.to).toEqual({ parent: 'r', index: 1, joins: 'next' });
  const { box } = node(logic, 'b');
  expect(above.line).toMatchObject({ x1: box.x, x2: box.x + box.w });
  expect(above.line!.y1).toBeLessThan(box.y);
  expect(above).not.toHaveProperty('into');
  const below = dropAt(logic, ['r.3'], at(logic, 'b', 0.5, 0.9))!;
  expect(below.to).toEqual({ parent: 'r', index: 2, joins: 'previous' });
  expect(below.line!.y1).toBeGreaterThan(box.y + box.h);
});

test('beside a topic', () => {
  expect(dropAt(logic, ['r.0'], at(logic, 'b', 1.2, 0.5))).toMatchObject({ into: 'r.1' });
  const { x, y } = at(logic, 'b', 0.5, 0);
  expect(dropAt(logic, ['r.3'], { x, y: y - 4 })).toMatchObject({ to: { parent: 'r', index: 1, joins: 'next' } });
});

test('left of the center, outward is left', () => {
  const left = scene('org.xmind.ui.logic.left');
  expect(dropAt(left, ['r.0'], at(left, 'b', -0.2, 0.5))).toMatchObject({ into: 'r.1' });
});

test('where the order runs upwards, above means later in the file', () => {
  expect(node(clockwise, 'd').reversed).toBe(true);
  expect(dropAt(clockwise, ['r.0'], at(clockwise, 'd', 0.5, 0.1))!.to).toEqual({ parent: 'r', index: 4, joins: 'previous' });
  expect(dropAt(clockwise, ['r.0'], at(clockwise, 'd', 0.5, 0.9))!.to).toEqual({ parent: 'r', index: 3, joins: 'next' });
});

test('far from everything means floating', () => {
  const moved = { x: 5000, y: -4000 };
  const landing = (title: string) => {
    const { x, y } = at(logic, title, 0.5, 0.5);
    return { x: x + 5000, y: y - 4000 };
  };
  // Each topic lands where its outline is, so they keep their places among each other.
  expect(dropAt(logic, ['r.0', 'r.1', 'f0'], landing('b'), moved)).toEqual({
    to: { floating: { 'r.0': landing('a'), 'r.1': landing('b'), f0: { x: 5000, y: -3400 } } },
  });
  const { box } = node(logic, 'floating');
  const under = box.y + box.h;
  expect(dropAt(logic, ['r.0'], { x: 0, y: under + 59 })).toHaveProperty('into');
  expect(dropAt(logic, ['r.0'], { x: 0, y: under + 61 })).not.toHaveProperty('into');
});

test('a branch cannot be dropped into itself', () => {
  for (const name of ['xmind-2026', 'xmind-zen']) {
    const s = buildScene(openXmind(fixture(name)).sheets[0]!, measure);
    for (const dragged of s.nodes.filter(node => node.kind !== 'central')) {
      for (const { box } of s.nodes) {
        for (const fy of [0.1, 0.5, 0.9]) {
          const drop = dropAt(s, [dragged.key], { x: box.x + box.w / 2, y: box.y + box.h * fy });
          if (drop && 'parent' in drop.to) expect(isWithin(drop.to.parent, dragged.key)).toBe(false);
        }
      }
    }
  }
});

test('nothing to drop gives null', () => {
  expect(dropAt(logic, ['r'], { x: 0, y: 0 })).toBeNull();
  expect(dropAt(logic, [], { x: 0, y: 0 })).toBeNull();
});

test('on the dragged branch itself nothing happens, but a floating topic can be nudged', () => {
  expect(dropAt(logic, ['r.0'], at(logic, 'a', 0.9, 0.9))).toBeNull();
  expect(dropAt(logic, ['r.0'], at(logic, 'a1', 0.5, 0.5))).toBeNull();
  const close = buildScene({ rootTopic: { title: 'root', children: { detached: [{ title: 'floating', position: { x: 0, y: 60 } }] } } }, measure);
  expect(dropAt(close, ['f0'], at(close, 'floating', 0.6, 0.6), { x: 5, y: 3 })).toEqual({ to: { floating: { f0: { x: 5, y: 63 } } } });
});

test('nudging a floating topic leaves selected topics in the tree alone', () => {
  const nudge = dropAt(logic, ['r.0', 'f0'], at(logic, 'floating', 0.5, 0.5), { x: 5, y: 0 });
  expect(nudge).toEqual({ to: { floating: { f0: { x: 5, y: 600 } } } });
  expect(dropAt(logic, ['r.0', 'f0'], at(logic, 'a', 0.5, 0.5), { x: 5, y: 0 })).toBeNull();
});

// Tall branches, so that main topics are hundreds of pixels apart, as in most real maps.
const branch = (name: string) => t(name, ...Array.from({ length: 8 }, (_, i) => t(`${name}${i}`, t(`${name}${i}x`))));
const tall = buildScene({ rootTopic: { ...t('root', ...['a', 'b', 'c', 'd'].map(branch)), structureClass: 'org.xmind.ui.map.clockwise' } }, measure);
/** Halfway between two topics. */
const between = (one: string, other: string) => {
  const [p, q] = [at(tall, one, 0.5, 0.5), at(tall, other, 0.5, 0.5)];
  return { x: (p.x + q.x) / 2, y: (p.y + q.y) / 2 };
};

test('in the wide gaps between main topics, a topic stays in the tree', () => {
  const gap = between('a', 'b');
  expect(gap.y - at(tall, 'a', 0, 1).y).toBeGreaterThan(100);
  // Nearer to the branch of a, then nearer to that of b: the same place.
  for (const dy of [-60, 60]) {
    expect(dropAt(tall, ['r.3'], { x: gap.x, y: gap.y + dy })!.to).toMatchObject({ parent: 'r', index: 1 });
  }
  // On the left, d is above c.
  expect(dropAt(tall, ['r.0'], { ...between('c', 'd') })!.to).toMatchObject({ parent: 'r', index: 3 });
});

test('beyond the ends of a column, a topic becomes the first or last', () => {
  const top = Math.min(...tall.nodes.map(n => n.box.y));
  const x = at(tall, 'a', 0.5, 0).x;
  expect(dropAt(tall, ['r.1'], { x, y: top - 150 })!.to).toEqual({ parent: 'r', index: 0, joins: 'next' });
  expect(dropAt(tall, ['r.1'], { x: at(tall, 'd', 0.5, 0).x, y: top - 150 })!.to).toEqual({ parent: 'r', index: 4, joins: 'previous' });
  expect(dropAt(tall, ['r.1'], { x, y: top - 310 })!.to).toHaveProperty('floating');
  // The place a branch leaves behind still belongs to the map.
  const both = ['r.0', 'r.3']; // everything at the top
  for (const y of [top - 290, top + 10]) expect(dropAt(tall, both, { x: 0, y })!.to).toMatchObject({ parent: 'r' });
});

test('among subtopics, a topic joins the branch it is level with', () => {
  const { x } = at(tall, 'b0', 0.5, 0);
  expect(dropAt(tall, ['r.3'], { x, y: at(tall, 'b3', 0, 1).y + 3 })!.to).toEqual({ parent: 'r.1', index: 4, joins: 'previous' });
  expect(dropAt(tall, ['r.3'], { x, y: at(tall, 'b7', 0, 1).y + 15 })!.to).toEqual({ parent: 'r.1', index: 8, joins: 'previous' });
});

test('a side without other topics takes one at the end', () => {
  const two = buildScene({ rootTopic: { ...t('root', t('a'), t('b')), structureClass: 'org.xmind.ui.map.clockwise' } }, measure);
  const { x, y } = at(two, 'b', 0.5, 0.5);
  expect(dropAt(two, ['r.1'], { x, y: y - 90 })).toMatchObject({ to: { parent: 'r', index: 2 }, into: 'r' });
});
