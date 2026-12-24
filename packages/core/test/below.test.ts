import * as fc from 'fast-check';
import { expect, test } from 'vitest';
import { buildScene, type MeasureText, type Rect, type Scene, type Topic } from '../src/index.ts';
import { layoutSheet } from '../src/layout/sheet.ts';
import { stack, type Block, type Group } from '../src/layout/groups.ts';

const measure: MeasureText = (text, font) => [...text].length * font.size * 0.6;
const [ORG, TREE, RIGHT] = ['org.xmind.ui.org-chart.down', 'org.xmind.ui.tree.right', 'org.xmind.ui.logic.right'];
const t = (title: string, ...attached: Topic[]): Topic => ({ title, id: title, ...(attached.length > 0 && { children: { attached } }) });
const sceneOf = (rootTopic: Topic, structureClass: string) => buildScene({ rootTopic: { ...rootTopic, structureClass } }, measure);
const box = (scene: Scene, title: string): Rect => scene.nodes.find(({ topic }) => topic.title === title)!.box;
const center = ({ x, w }: Rect) => x + w / 2;
const right = ({ x, w }: Rect) => x + w;
const bottom = ({ y, h }: Rect) => y + h;
const overlaps = (a: Rect, b: Rect) => a.x + 1e-6 < right(b) && b.x + 1e-6 < right(a) && a.y + 1e-6 < bottom(b) && b.y + 1e-6 < bottom(a);

test('an org chart puts subtopics in a row beneath their topic, in the order of the file', () => {
  const scene = sceneOf(t('root', t('a'), t('b'), t('c')), ORG);
  const [root, a, b, c] = ['root', 'a', 'b', 'c'].map(title => box(scene, title)) as Rect[] as [Rect, Rect, Rect, Rect];
  expect([a.y, b.y, c.y]).toEqual(Array(3).fill(expect.closeTo(bottom(root) + 64)));
  expect([b.x - right(a), c.x - right(b)]).toEqual([expect.closeTo(32), expect.closeTo(32)]);
  expect(center(b)).toBeCloseTo(center(root));
  expect(center(root)).toBeCloseTo(0);
});

test('a lone subtopic is exactly beneath its topic, whatever is beneath it', () => {
  const scene = sceneOf(t('root', t('a', t('b', t('c'), t('a much longer title')), t('d', t('e', t('f'))))), ORG);
  expect(center(box(scene, 'a'))).toBeCloseTo(center(box(scene, 'root')));
  expect(box(scene, 'b').y).toBeCloseTo(bottom(box(scene, 'a')) + 40);
  expect((center(box(scene, 'b')) + center(box(scene, 'd'))) / 2).toBeCloseTo(center(box(scene, 'a')));
});

test('a tree puts subtopics in a column beneath their topic, a step further in', () => {
  const scene = sceneOf(t('root', t('a', t('a1'), t('a2')), t('b')), TREE);
  const [root, a, a1, a2, b] = ['root', 'a', 'a1', 'a2', 'b'].map(title => box(scene, title)) as Rect[] as [Rect, Rect, Rect, Rect, Rect];
  expect([a.x - root.x, b.x - root.x, a1.x - a.x, a2.x - a.x]).toEqual([36, 36, 24, 24].map(value => expect.closeTo(value)));
  expect([a.y > bottom(root), a1.y > bottom(a), a2.y - bottom(a1), b.y - bottom(a2)]).toEqual([true, true, expect.closeTo(10), expect.closeTo(24)]);
});

test('a tree in the left half of a map is the mirror of one in the right half', () => {
  const tree = { ...t('a', t('a1'), t('a2', t('x'))), structureClass: TREE };
  const rightScene = sceneOf(t('root', tree), RIGHT);
  const left = sceneOf(t('root', tree), 'org.xmind.ui.logic.left');
  for (const title of ['root', 'a', 'a1', 'a2', 'x']) {
    const [one, other] = [box(rightScene, title), box(left, title)];
    expect(other).toMatchObject({ x: expect.closeTo(-right(one)), y: expect.closeTo(one.y) });
  }
});

test('an org chart in the left half still reads from left to right', () => {
  const scene = sceneOf(t('root', { ...t('p', t('a'), t('b', t('b1'), t('b2')), t('c')), structureClass: ORG }), 'org.xmind.ui.logic.left');
  expect(box(scene, 'a').x).toBeLessThan(box(scene, 'b').x);
  expect(box(scene, 'b').x).toBeLessThan(box(scene, 'c').x);
  expect(scene.nodes.filter(({ topic }) => topic.title !== 'root').every(node => right(node.box) < box(scene, 'root').x)).toBe(true);
});

test('labels and badges have their room between a topic and what is beneath it', () => {
  for (const structureClass of [ORG, TREE]) {
    const scene = sceneOf(t('root', { ...t('a', t('b')), labels: ['one', 'two'] }), structureClass);
    const a = scene.nodes.find(({ topic }) => topic.title === 'a')!;
    expect(box(scene, 'b').y).toBeGreaterThan(bottom(a.box) + a.size.below + 10);
  }
  const folded = sceneOf(t('root', { ...t('a', t('x')), branch: 'folded' }, t('b')), TREE);
  expect(box(folded, 'b').y - bottom(box(folded, 'a'))).toBeCloseTo(20 + 24);
});

test('a boundary in a row is around its topics, and as wide as its title', () => {
  const scene = sceneOf({ ...t('root', t('a'), t('b', t('b1')), t('c')), boundaries: [{ range: '(0,1)', title: 'x' }, { range: '(2,2)', title: 'A title that is wider than its topic' }] }, ORG);
  const [first, second] = ['boundary:r:0', 'boundary:r:1'].map(key => scene.groups.find(group => group.key === key)!) as [Scene['groups'][0], Scene['groups'][0]];
  expect(first.rect.x).toBeCloseTo(box(scene, 'a').x - 10);
  expect(first.rect.y).toBeCloseTo(box(scene, 'a').y - 10);
  expect(bottom(first.rect)).toBeCloseTo(bottom(box(scene, 'b1')) + 10);
  expect(right(second.title!)).toBeLessThanOrEqual(right(second.rect));
  expect(second.rect.x - right(first.rect)).toBeCloseTo(32);
  expect(bottom(second.title!)).toBeCloseTo(second.rect.y);
  expect(second.title!.y).toBeGreaterThan(bottom(box(scene, 'root')));
});

test('a summary in a row is beneath it, with its topic in the middle', () => {
  const scene = sceneOf({ ...t('root', t('a', t('a1')), t('b'), t('c')), summaries: [{ range: '(0,1)', topicId: 'sum' }], children: { attached: [t('a', t('a1')), t('b'), t('c')], summary: [t('sum', t('s1'))] } }, ORG);
  const [bracket] = scene.groups;
  expect(bracket).toMatchObject({ kind: 'summary', faces: 'down', rect: { h: 12, y: expect.closeTo(bottom(box(scene, 'a1')) + 8), x: expect.closeTo(box(scene, 'a').x), w: expect.closeTo(right(box(scene, 'b')) - box(scene, 'a').x) } });
  expect(center(box(scene, 'sum'))).toBeCloseTo(center(bracket!.rect));
  expect(box(scene, 'sum').y).toBeCloseTo(bottom(bracket!.rect) + 12);
  expect(box(scene, 's1').y).toBeGreaterThan(bottom(box(scene, 'sum')));
});

test('a row is a column on its side', async () => {
  const block = fc.record({ above: fc.nat(100), below: fc.nat(100), inner: fc.nat(30), outer: fc.nat(300) });
  const range = fc.tuple(fc.nat(4), fc.nat(4), fc.option(block, { nil: null }), fc.boolean());
  await fc.assert(
    fc.property(fc.array(block, { minLength: 5, maxLength: 5 }), fc.array(range, { maxLength: 3 }), (blocks: Block[], ranges) => {
      const groups = ranges.map(([a, b, topic, isSummary]): Group => ({ kind: isSummary ? 'summary' : 'boundary', from: Math.min(a, b), to: Math.max(a, b), title: null, topic: isSummary ? topic : null }));
      expect(stack(blocks, groups, 10, true)).toEqual(stack(blocks, groups, 10));
    }),
  );
});

test('lines meet both topics', () => {
  const shapes = ['curve', 'straight', 'elbow', 'roundedElbow'];
  for (const structureClass of [ORG, TREE]) {
    for (const shape of shapes) {
      const style = { properties: { 'line-class': `org.xmind.branchConnection.${shape}`, 'shape-class': 'org.xmind.topicShape.rect' } };
      const child = (title: string) => ({ ...t(title), style });
      const scene = sceneOf(t('root', { ...t('a', child('b'), child('c')), style }, child('d')), structureClass);
      for (const [title, above] of [['b', 'a'], ['c', 'a'], ['a', 'root'], ['d', 'root']] as const) {
        const { key } = scene.nodes.find(({ topic }) => topic.title === title)!;
        const points = pointsOf(scene.edges.find(edge => edge.key === key)!.d);
        const [first, last] = [points[0]!, points.at(-1)!];
        expect(first.y).toBeCloseTo(bottom(box(scene, above)));
        expect(first.x > box(scene, above).x && first.x < right(box(scene, above))).toBe(true);
        const to = box(scene, title);
        expect(last).toEqual(structureClass === ORG ? { x: expect.closeTo(center(to)), y: expect.closeTo(to.y) } : { x: expect.closeTo(to.x), y: expect.closeTo(to.y + to.h / 2) });
        for (const other of scene.nodes) {
          if (structureClass === TREE && other.topic.title !== above && other.topic.title !== title) {
            const inside = points.some(({ x, y }) => x > other.box.x && x < right(other.box) && y > other.box.y && y < bottom(other.box));
            expect([title, other.topic.title, inside]).toEqual([title, other.topic.title, false]);
          }
        }
      }
    }
  }
});

/** Where a path goes, corners and control points included. */
function pointsOf(d: string): { x: number; y: number }[] {
  const points: { x: number; y: number }[] = [];
  for (const [, command, rest] of d.matchAll(/([MLHVQC])([^MLHVQC]*)/g)) {
    const numbers = rest!.trim().split(/[ ,]+/).map(Number);
    const before = points.at(-1);
    if (command === 'H') points.push({ x: numbers[0]!, y: before!.y });
    else if (command === 'V') points.push({ x: before!.x, y: numbers[0]! });
    else for (let i = 0; i < numbers.length; i += 2) points.push({ x: numbers[i]!, y: numbers[i + 1]! });
  }
  return points;
}

test('above a row, lines go around what reaches up beside its topics', () => {
  const tall = { ...t('a', t('one'), t('two'), t('three'), t('four'), t('five'), t('six')), structureClass: RIGHT };
  for (const shape of ['curve', 'straight', 'elbow', 'roundedElbow']) {
    const scene = sceneOf({ ...t('root', { ...tall }, t('b'), { ...tall, title: 'c', id: 'c' }), style: { properties: { 'line-class': `org.xmind.branchConnection.${shape}` } } }, ORG);
    const highest = box(scene, 'one').y;
    expect(highest).toBeLessThan(box(scene, 'a').y);
    for (const key of ['r.0', 'r.2']) {
      const points = pointsOf(scene.edges.find(edge => edge.key === key)!.d);
      expect(points.at(-2)!.y).toBeLessThan(highest + 1e-6);
      expect(points.at(-2)!.x).toBeCloseTo(points.at(-1)!.x);
    }
  }
});

test('where lines share a way, those that leave it first are in front', () => {
  const orderOf = (structureClass: string) => sceneOf(t('root', t('a'), t('b'), t('c'), t('d')), structureClass).edges.map(({ key }) => key);
  expect(orderOf(TREE)).toEqual(['r.3', 'r.2', 'r.1', 'r.0']);
  expect(orderOf(ORG).slice(0, 2).sort()).toEqual(['r.0', 'r.3']);
});

test('the lines of one topic stay together, so that a move changes no others in a large map', () => {
  const branches = [t('a', t('a0'), t('a1'), t('a2')), t('b', t('b0')), t('c', t('c0'), t('c1'))];
  for (const structureClass of [ORG, TREE, 'org.xmind.ui.timeline.horizontal']) {
    for (const order of [branches, branches.toReversed()]) {
      const parents = sceneOf(t('root', ...order), structureClass).edges.map(({ key }) => key.split('.').slice(0, -1).join('.'));
      expect(parents.filter((parent, i) => parent.startsWith('r.') && parent !== parents[i - 1])).toEqual(['r.0', 'r.1', 'r.2']);
    }
  }
});

test('very deep maps are laid out quickly', () => {
  for (const structureClass of [ORG, TREE]) {
    let topic: Topic = { title: 'end' };
    for (let i = 0; i < 5_000; i++) topic = { title: 'x', children: { attached: [topic] } };
    const start = performance.now();
    expect(layoutSheet({ rootTopic: { ...topic, structureClass } }, () => ({ w: 30, h: 20 })).boxes.size).toBe(5_001);
    expect(performance.now() - start).toBeLessThan(1_000);
  }
});

test('beside a topic, lines go around what reaches back beneath its subtopics', () => {
  const wide = { ...t('a', t('a rather long title'), t('another long title')), structureClass: ORG };
  for (const shape of ['curve', 'straight', 'elbow', 'roundedElbow']) {
    const scene = sceneOf({ ...t('root', wide, t('b'), t('c')), style: { properties: { 'line-class': `org.xmind.branchConnection.${shape}` } } }, RIGHT);
    const first = box(scene, 'a rather long title');
    expect(first.x).toBeLessThan(box(scene, 'a').x);
    const points = pointsOf(scene.edges.find(({ key }) => key === 'r.0')!.d);
    expect(points.at(-2)!.x).toBeLessThan(first.x + 1e-6);
    expect(points.at(-2)!.y).toBeCloseTo(points.at(-1)!.y);
  }
});

test('nothing in an org chart or tree lies on anything else', () => {
  const scene = sceneOf(t('root', { ...t('a', t('a1'), t('a2')), structureClass: TREE }, { ...t('b', t('b1'), t('b2')), structureClass: RIGHT }, t('c', t('c1'))), ORG);
  for (const [i, a] of scene.nodes.entries()) for (const b of scene.nodes.slice(i + 1)) expect(overlaps(a.box, b.box)).toBe(false);
});
