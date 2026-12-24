import { expect, test } from 'vitest';
import { buildScene, openXmind, type MeasureText, type SceneNode, type Sheet, type Topic } from '../src/index.ts';
import { edgePath } from '../src/scene/edge.ts';
import { fixture } from './helpers.ts';

const measure: MeasureText = (text, font) => [...text].length * font.size * 0.6;
const sheet2026 = openXmind(fixture('xmind-2026')).sheets[0]!;

const sheetWith = (attached: Topic[], structureClass?: string): Sheet => ({
  rootTopic: { title: 'root', structureClass, children: { attached } },
});
const node = (nodes: SceneNode[], key: string) => nodes.find(n => n.key === key)!;
const numbers = (path: string) => [...path.matchAll(/-?\d+(?:\.\d+)?(?:e-?\d+)?/g)].map(Number);
const startOf = (path: string) => ({ x: numbers(path)[0], y: numbers(path)[1] });
const endOf = (path: string) => ({ x: numbers(path).at(-2), y: numbers(path).at(-1) });

test('draws every visible topic once', () => {
  const scene = buildScene(sheet2026, measure);
  expect(scene.nodes).toHaveLength(42); // central + 36 attached + floating + 3 below it + the topic of a summary
  expect(scene.edges).toHaveLength(39); // every topic except central, floating and the one of the summary
  expect(new Set(scene.nodes.map(n => n.key)).size).toBe(42);
});

test('keys follow the order in the file, even when ids repeat', () => {
  const same = (title: string): Topic => ({ id: 'same', title });
  const sheet = sheetWith([same('a'), { ...same('b'), children: { attached: [same('c')] } }]);
  sheet.rootTopic.children!.detached = [{ ...same('f'), position: { x: 0, y: 300 }, children: { attached: [same('g')] } }];
  const titles = Object.fromEntries(buildScene(sheet, measure).nodes.map(n => [n.key, n.topic.title]));
  expect(titles).toEqual({ r: 'root', 'r.0': 'a', 'r.1': 'b', 'r.1.0': 'c', f0: 'f', 'f0.0': 'g' });
});

test('bounds contain every box and its border', () => {
  const { nodes, bounds: b } = buildScene(sheet2026, measure);
  for (const { box, style } of nodes) {
    const half = style.borderWidth / 2;
    expect(box.x - half).toBeGreaterThanOrEqual(b.x);
    expect(box.x + box.w + half).toBeLessThanOrEqual(b.x + b.w + 1e-9);
    expect(box.y - half).toBeGreaterThanOrEqual(b.y);
    expect(box.y + box.h + half).toBeLessThanOrEqual(b.y + b.h + 1e-9);
  }
});

test('collapsed topics report how many are hidden', () => {
  const folded: Topic = { branch: 'folded', children: { attached: [{ children: { attached: [{}] } }, {}] } };
  const scene = buildScene(sheetWith([folded]), measure);
  expect(node(scene.nodes, 'r.0').hiddenCount).toBe(3);
  expect(node(scene.nodes, 'r').hiddenCount).toBe(0);
});

test('edges join topics where XMind joins them', () => {
  const sheet = sheetWith([{ title: 'main', children: { attached: [{ title: 'sub' }] } }], 'org.xmind.ui.logic.right');
  const { nodes } = buildScene(sheet, measure);
  const [central, main, sub] = ['r', 'r.0', 'r.0.0'].map(key => node(nodes, key)) as [SceneNode, SceneNode, SceneNode];
  expect(startOf(edgePath(central, main)).x).toBeCloseTo(central.box.w / 2 - 4);
  expect(startOf(edgePath(central, main)).y).toBe(0);
  expect(endOf(edgePath(central, main))).toEqual({ x: main.box.x, y: main.box.y + main.box.h / 2 });
  expect(startOf(edgePath(main, sub))).toEqual({ x: main.box.x + main.box.w, y: main.box.y + main.box.h / 2 });
  expect(sub.style.shape).toBe('underline');
  expect(endOf(edgePath(main, sub))).toEqual({ x: sub.box.x, y: sub.box.y + sub.box.h });
});

test('lines end at the central topic, 4 px inside it', () => {
  const many = Array.from({ length: 9 }, (_, i) => ({ title: `main ${i}` }));
  for (const title of ['x', 'a title wide enough that lines leave at its top and bottom too']) {
    for (const shape of ['roundedRect', 'ellipse']) {
      for (const line of ['straight', 'curve', 'elbow', 'roundedElbow']) {
        const sheet = sheetWith(many);
        sheet.rootTopic.title = title;
        sheet.rootTopic.style = { properties: { 'shape-class': shape, 'line-class': line } };
        const { nodes } = buildScene(sheet, measure);
        const central = node(nodes, 'r');
        const [a, b] = [central.box.w / 2 - 4, central.box.h / 2 - 4];
        for (const main of nodes.slice(1)) {
          const d = edgePath(central, main);
          const start = startOf(d) as { x: number; y: number };
          const [x, y] = [Math.abs(start.x) / a, Math.abs(start.y) / b];
          expect(shape === 'ellipse' ? Math.hypot(x, y) : Math.max(x, y), `${shape}, ${line}: ${d}`).toBeCloseTo(1, 3);
          expect(Math.sign(start.x)).toBe(main.box.side === 'right' ? 1 : -1);
          const end = main.box.side === 'right' ? main.box.x : main.box.x + main.box.w;
          expect(/H\S+$/.test(d) ? numbers(d).at(-1) : endOf(d).x).toBe(end);
          expect(d).not.toMatch(/NaN|Infinity/);
        }
      }
    }
  }
});

test('a curve still runs where it would have run from the center', () => {
  const { nodes } = buildScene(sheetWith([{ title: 'a' }, { title: 'b' }, { title: 'c' }], 'org.xmind.ui.logic.right'), measure);
  const [central, main] = [node(nodes, 'r'), node(nodes, 'r.0')];
  const [x0, y0, x1, y1, x2, y2, x3, y3] = numbers(edgePath(central, main)) as [number, number, number, number, number, number, number, number];
  const middle = (t: number, [a, b, c, d]: number[]) => (1 - t) ** 3 * a! + 3 * (1 - t) ** 2 * t * b! + 3 * (1 - t) * t ** 2 * c! + t ** 3 * d!;
  const x = middle(0.5, [x0, x1, x2, x3]);
  // The same x on the whole curve, which leaves the center.
  let [low, high] = [0, 1];
  const whole = [0, x3 / 2, x3 / 2, x3];
  for (let i = 0; i < 60; i++) if (middle((low + high) / 2, whole) < x) low = (low + high) / 2; else high = (low + high) / 2;
  expect(middle(0.5, [y0, y1, y2, y3])).toBeCloseTo(middle(low, [0, 0, y3, y3]), 3);
});

test('bounds include the badge of a collapsed topic', () => {
  const folded: Topic = { title: 'a', branch: 'folded', children: { attached: [{ title: 'b' }] } };
  for (const [side, structure] of [['right', 'org.xmind.ui.logic.right'], ['left', 'org.xmind.ui.logic.left']] as const) {
    const { nodes, bounds } = buildScene(sheetWith([folded], structure), measure);
    const { box } = node(nodes, 'r.0');
    if (side === 'right') expect(bounds.x + bounds.w).toBeGreaterThanOrEqual(box.x + box.w + 30);
    else expect(bounds.x).toBeLessThanOrEqual(box.x - 30);
  }
});

test('edges on the left join right-hand edges', () => {
  const { nodes } = buildScene(sheetWith([{ title: 'main' }], 'org.xmind.ui.logic.left'), measure);
  const main = node(nodes, 'r.0');
  expect(endOf(edgePath(node(nodes, 'r'), main))).toEqual({ x: main.box.x + main.box.w, y: main.box.y + main.box.h / 2 });
});

test('edges take their color from the branch and their width and shape from the parent', () => {
  const sheet = sheetWith([{ title: 'main' }], 'org.xmind.ui.logic.right');
  sheet.rootTopic.style = { properties: { 'line-width': '7pt', 'line-class': 'org.xmind.branchConnection.elbow' } };
  const [edge] = buildScene(sheet, measure).edges;
  expect(edge).toMatchObject({ color: '#d9534a', width: 7 });
  expect(edge!.d).toContain('H');
});

test('rounded elbows turn with a curve that fits the space', () => {
  const rounded = (count: number) => {
    const sheet = sheetWith([{ title: 'main', children: { attached: Array.from({ length: count }, () => ({ title: 'x' })) } }], 'org.xmind.ui.logic.right');
    sheet.theme = { mainTopic: { properties: { 'line-class': 'org.xmind.branchConnection.roundedElbow' } } };
    return buildScene(sheet, measure).edges.filter(edge => edge.key !== 'r.0').map(edge => edge.d);
  };
  for (const d of rounded(2)) expect(d).toMatch(/^M\S+ \S+H\S+V\S+Q/);
  expect(rounded(1)[0]).not.toMatch(/NaN|Infinity/);
});

test('passes on layouts it could not honor', () => {
  expect(buildScene(sheetWith([], 'org.xmind.ui.fishbone.leftHeaded'), measure).unsupported).toHaveLength(1);
});

test('1,000 topics are ready in time', () => {
  const leaves = (n: number): Topic[] => Array.from({ length: n }, (_, i) => ({ title: `Topic number ${i}` }));
  const big = sheetWith(leaves(9).map(main => ({ ...main, children: { attached: leaves(10).map(t => ({ ...t, children: { attached: leaves(10) } })) } })));
  const start = performance.now();
  const scene = buildScene(big, measure);
  expect(performance.now() - start).toBeLessThan(500);
  expect(scene.nodes).toHaveLength(1000);
});
