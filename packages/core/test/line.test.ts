import * as fc from 'fast-check';
import { expect, test } from 'vitest';
import { buildScene, highlight, type MeasureText, type Rect, type Scene, type Topic } from '../src/index.ts';
import { cropScene } from '../src/export/pieces.ts';
import { layoutSheet } from '../src/layout/sheet.ts';

const measure: MeasureText = (text, font) => [...text].length * font.size * 0.6;
const UI = 'org.xmind.ui.';
const [TIMELINE, LEFT_HEAD, RIGHT_HEAD] = [`${UI}timeline.horizontal`, `${UI}fishbone.leftHeaded`, `${UI}fishbone.rightHeaded`];
const t = (title: string, ...attached: Topic[]): Topic => ({ title, id: title, ...(attached.length > 0 && { children: { attached } }) });
const sceneOf = (rootTopic: Topic, structureClass: string) => buildScene({ rootTopic: { ...rootTopic, structureClass } }, measure);
const box = (scene: Scene, title: string): Rect => scene.nodes.find(({ topic }) => topic.title === title)!.box;
const right = ({ x, w }: Rect) => x + w;
const bottom = ({ y, h }: Rect) => y + h;
const center = ({ x, w }: Rect) => x + w / 2;
const middle = ({ y, h }: Rect) => y + h / 2;
const overlaps = (a: Rect, b: Rect) => a.x + 1e-6 < right(b) && b.x + 1e-6 < right(a) && a.y + 1e-6 < bottom(b) && b.y + 1e-6 < bottom(a);
const firstOverlap = ({ nodes }: Scene) => nodes.flatMap((a, i) => nodes.slice(i + 1).filter(b => overlaps(a.box, b.box)).map(b => [a.key, b.key]))[0] ?? null;
/** The ends of a line that has no corners. */
const endsOf = (scene: Scene, key: string) => {
  const [x1, y1, x2, y2] = [...scene.edges.find(edge => edge.key === key)!.d.matchAll(/-?[\d.]+(?:e-?\d+)?/g)].map(Number) as [number, number, number, number];
  return scene.edges.find(edge => edge.key === key)!.d.includes('H') ? { x1, y1, x2, y2: y1 } : { x1, y1, x2, y2 };
};

// Like the sheet "Timeline" of the sample that was made with XMind.
const year = t('Year', t('January', t('Plan'), t('Budget')), t('March', t('Rent'), t('Permits')), t('May', t('Build')), t('July', t('Hire'), t('Train')), t('October', t('Open')));

test('a timeline goes from left to right on one height, with subtopics above and beneath in turn', () => {
  const scene = sceneOf(year, TIMELINE);
  const months = ['Year', 'January', 'March', 'May', 'July', 'October'].map(title => box(scene, title));
  for (const [i, month] of months.entries()) {
    expect(middle(month)).toBeCloseTo(0);
    if (i > 0) expect(month.x - right(months[i - 1]!)).toBeGreaterThan(23.9);
  }
  const isBeneath = (title: string) => box(scene, title).y > bottom(box(scene, 'January'));
  expect(['Plan', 'Budget', 'Rent', 'Permits', 'Build', 'Hire', 'Train', 'Open'].map(isBeneath)).toEqual([false, false, true, true, false, true, true, false]); // as in XMind
  expect(box(scene, 'Plan').y).toBeLessThan(box(scene, 'Budget').y); // reads from top to bottom, also above
  expect(box(scene, 'March').x).toBeLessThan(right(box(scene, 'Budget')) + 100);
  expect(firstOverlap(scene)).toBeNull();
});

test('further down in a timeline, topics are beside each other', () => {
  const scene = sceneOf(t('root', t('a', t('a1', t('x', t('y')))), t('b', t('b1', t('z')))), TIMELINE);
  for (const [topic, sub] of [['a1', 'x'], ['x', 'y'], ['b1', 'z']] as const) {
    expect(middle(box(scene, sub))).toBeCloseTo(middle(box(scene, topic)));
    expect(box(scene, sub).x).toBeGreaterThan(right(box(scene, topic)));
  }
});

test('a timeline can keep all subtopics on one side', () => {
  for (const [variant, isUp] of [['up', true], ['down', false]] as const) {
    const scene = sceneOf(year, `${TIMELINE}.${variant}`);
    expect(['Plan', 'Permits', 'Build', 'Open'].map(title => box(scene, title).y < 0)).toEqual(Array(4).fill(isUp));
    expect(firstOverlap(scene)).toBeNull();
  }
});

test('topics of a timeline stand closer where their subtopics are on different sides', () => {
  const long = (title: string) => t(title, t(`${title} has a subtopic with a very long title`));
  const xOf = (hang: string) => box(sceneOf(t('root', long('a'), long('b'), long('c')), TIMELINE + hang), 'c').x;
  expect(xOf('')).toBeLessThan(xOf('.down') - 100);
});

test('the axis is one piece for each topic, in the color of the topic it starts at', () => {
  for (const structureClass of [TIMELINE, LEFT_HEAD]) {
    const scene = sceneOf(year, structureClass);
    let at = right(box(scene, 'Year'));
    for (let i = 0; i < 5; i++) {
      const { x1, y1, x2, y2 } = endsOf(scene, `axis:r.${i}`);
      expect([x1, y1, y2]).toEqual([at, 0, 0].map(value => expect.closeTo(value)));
      expect(x2).toBeGreaterThan(x1);
      const month = scene.nodes.find(({ key }) => key === `r.${i}`)!.box;
      if (structureClass === TIMELINE) expect(x2).toBeCloseTo(month.x);
      at = structureClass === TIMELINE ? right(month) : x2;
      expect(scene.edges.find(({ key }) => key === `axis:r.${i}`)!.color).toBe(scene.nodes[0]!.style.lineColor);
    }
    expect(scene.edges.filter(({ key }) => key === 'r.0')).toHaveLength(structureClass === TIMELINE ? 0 : 1);
  }
});

test('the ribs of a fishbone lean away from its head at 60 degrees, the first above and the second beneath', () => {
  for (const [structureClass, sign] of [[LEFT_HEAD, 1], [RIGHT_HEAD, -1]] as const) {
    const scene = sceneOf(year, structureClass);
    const joints: number[] = [];
    for (let i = 0; i < 5; i++) {
      const { x1, y1, x2, y2 } = endsOf(scene, `r.${i}`);
      const own = scene.nodes.find(({ key }) => key === `r.${i}`)!.box;
      joints.push(x1 * sign);
      expect(y1).toBeCloseTo(0);
      expect(x2).toBeCloseTo(center(own));
      expect(y2).toBeCloseTo(i % 2 === 0 ? bottom(own) : own.y);
      expect(y2 < 0).toBe(i % 2 === 0);
      expect(Math.abs((Math.atan2(Math.abs(y2), (x2 - x1) * sign) * 180) / Math.PI - 60)).toBeLessThan(0.1);
    }
    for (const [i, joint] of joints.entries()) if (i > 0) expect(joint - joints[i - 1]!).toBeGreaterThan(31.9);
    expect(firstOverlap(scene)).toBeNull();
  }
});

test('topics on a rib are between it and the axis, and their lines start on the rib', () => {
  for (const [structureClass, sign] of [[LEFT_HEAD, 1], [RIGHT_HEAD, -1]] as const) {
    const scene = sceneOf(t('root', t('a', t('a1', t('x'), t('y')), t('a2'), t('a3')), t('b', t('b1'), t('b2'))), structureClass);
    for (const [rib, twigs] of [['r.0', ['r.0.0', 'r.0.1', 'r.0.2']], ['r.1', ['r.1.0', 'r.1.1']]] as const) {
      const { x1, y2 } = endsOf(scene, rib);
      let last = -Infinity;
      // The first is closest to the topic at the end of the rib, as in XMind.
      for (const key of rib === 'r.0' ? twigs : twigs.toReversed()) {
        const twig = endsOf(scene, key);
        const own = scene.nodes.find(node => node.key === key)!.box;
        expect(twig.y1).toBeCloseTo(twig.y2);
        expect((twig.x1 - x1) * sign).toBeCloseTo(Math.abs(twig.y1) / Math.tan(Math.PI / 3));
        expect(twig.x2).toBeCloseTo(sign === 1 ? own.x : right(own));
        expect((twig.x2 - twig.x1) * sign).toBeGreaterThan(0);
        expect(Math.abs(middle(own))).toBeLessThan(Math.abs(y2));
        expect(own.y).toBeGreaterThan(last); // from top to bottom, on both sides of the axis
        last = own.y;
      }
    }
    expect(firstOverlap(scene)).toBeNull();
  }
});

test('works with no, one and many topics on the line, a tall head and tall topics', () => {
  for (const structureClass of [TIMELINE, LEFT_HEAD, RIGHT_HEAD]) {
    for (const count of [0, 1, 2, 60]) {
      const topics = Array.from({ length: count }, (_, i): Topic => ({ title: `${i}`, h: i % 7 === 3 ? 300 : 30, children: { attached: [{ title: 'x', h: 20 }] } }));
      const layout = layoutSheet({ rootTopic: { title: 'root', h: 700, structureClass, children: { attached: topics } } }, topic => ({ w: 80, h: topic.h as number }));
      const boxes = [...layout.boxes.values()];
      expect(boxes).toHaveLength(1 + 2 * count);
      expect(boxes.some((a, i) => boxes.slice(i + 1).some(b => overlaps(a, b)))).toBe(false);
    }
  }
});

const { tree } = fc.letrec<{ tree: Topic }>(tie => ({
  tree: fc.record({
    title: fc.constantFrom('a', 'some words', 'a title that is a good deal longer'),
    structureClass: fc.constantFrom(undefined, undefined, undefined, `${UI}tree.right`, TIMELINE, LEFT_HEAD, `${UI}logic.right`),
    children: fc.record({ attached: fc.array(tie('tree'), { maxLength: 4, depthIdentifier: 'line' }) }),
  }, { noNullPrototype: true }) as fc.Arbitrary<Topic>,
}));

test('an axis starts at its own topic, also within another line', () => {
  for (const outer of [LEFT_HEAD, TIMELINE]) {
    for (const inner of [LEFT_HEAD, TIMELINE]) {
      const scene = sceneOf(t('root', { ...t('a', t('b'), t('c')), structureClass: inner }), outer);
      const own = box(scene, 'a');
      const { x1, y1 } = endsOf(scene, 'axis:r.0.0');
      expect([x1, y1]).toEqual([expect.closeTo(right(own)), expect.closeTo(middle(own))]);
    }
  }
});

test('no axis, rib or line from a rib goes through a topic', async () => {
  let count = 0;
  await fc.assert(
    fc.property(tree, fc.constantFrom(TIMELINE, LEFT_HEAD, RIGHT_HEAD), (root, structureClass) => {
      const scene = sceneOf(root, structureClass);
      const flows = new Map(scene.nodes.map(({ key, box }) => [key, box.flow]));
      for (const { key, to } of scene.edges) {
        const flow = flows.get(to.slice(0, to.lastIndexOf('.')))!;
        if (!['axis', 'ribs', 'twigs'].includes(flow)) continue;
        count++;
        const { x1, y1, x2, y2 } = endsOf(scene, key);
        for (let i = 1; i < 40; i++) {
          const [x, y] = [x1 + ((x2 - x1) * i) / 40, y1 + ((y2 - y1) * i) / 40];
          const hit = scene.nodes.find(({ box }) => x > box.x + 1e-6 && x < right(box) - 1e-6 && y > box.y + 1e-6 && y < bottom(box) - 1e-6);
          expect([key, hit?.key]).toEqual([key, undefined]);
        }
      }
    }),
    { numRuns: 300 },
  );
  expect(count).toBeGreaterThan(300);
});

test('a wide callout does not hide that a topic has a row beneath it', () => {
  const row = { ...t('a', t('one'), t('two')), structureClass: `${UI}org-chart.down` };
  row.children = { ...row.children, callout: [t('a remark that is a good deal longer than the row')] };
  expect(firstOverlap(sceneOf(t('root', t('z', t('z1 is also rather long')), row, t('b', t('b1'), t('b2')), t('c', t('c1'))), TIMELINE))).toBeNull();
  const scene = sceneOf(t('root', row, t('b'), t('c', t('c1'))), TIMELINE);
  expect(box(scene, 'c1').x).toBeGreaterThan(right(box(scene, 'two')));
  expect(box(scene, 'b').x).toBeGreaterThan(right(box(scene, 'a remark that is a good deal longer than the row')));
  expect(firstOverlap(scene)).toBeNull();
  expect(firstOverlap(sceneOf(t('root', row, t('b'), { ...t('c', t('c1')), h: 1 }), `${TIMELINE}.down`))).toBeNull();
});

test('growing to the left is the mirror of growing to the right', async () => {
  await fc.assert(
    fc.property(tree, fc.constantFrom([`${UI}tree.right`, `${UI}tree.left`], [LEFT_HEAD, RIGHT_HEAD], [`${UI}logic.right`, `${UI}logic.left`]), (root, [one, other]) => {
      const [a, b] = [sceneOf(root, one!), sceneOf(root, other!)];
      for (const [i, node] of a.nodes.entries()) expect(b.nodes[i]!.box).toMatchObject({ x: expect.closeTo(-right(node.box), 5), y: expect.closeTo(node.box.y, 5) });
    }),
  );
});

test('a boundary on a line has no other topics within its part, and brackets are beneath everything', () => {
  for (const structureClass of [TIMELINE, LEFT_HEAD]) {
    const root = { ...year, boundaries: [{ range: '(1,2)', title: 'Spring' }], summaries: [{ range: '(3,4)', topicId: 's' }], children: { ...year.children, summary: [t('s')] } };
    const scene = sceneOf(root, structureClass);
    const [boundary, bracket] = [scene.groups.find(({ kind }) => kind === 'boundary')!, scene.groups.find(({ kind }) => kind === 'summary')!];
    for (const { key, box } of scene.nodes) {
      const isMember = /^r\.[12](\.|$)/.test(key);
      expect([key, box.x + 1e-6 > boundary.rect.x && right(box) < right(boundary.rect) + 1e-6]).toEqual([key, isMember]);
      if (/^r\.[34](\.|$)/.test(key)) expect(bottom(box)).toBeLessThan(bracket.rect.y);
    }
    expect(bracket.faces).toBe('down');
    expect(center(box(scene, 's'))).toBeCloseTo(center(bracket.rect));
    expect(firstOverlap(scene)).toBeNull();
  }
});

test('the axis stays clear up to the last highlighted topic, and is not part of a branch', () => {
  const marked: Topic = { ...year, children: { attached: year.children!.attached!.map((topic, i) => (i === 2 ? { ...topic, labels: ['x'] } : topic)) } };
  for (const structureClass of [TIMELINE, LEFT_HEAD]) {
    const scene = sceneOf(marked, structureClass);
    const { faded } = highlight(scene, ['label:x'])!;
    expect([0, 1, 2, 3, 4].map(i => faded.has(`axis:r.${i}`))).toEqual([false, false, false, true, true]);
    expect(cropScene(scene, 'r.1').edges.map(({ key }) => key).sort()).toEqual(['r.1.0', 'r.1.1']);
  }
});
