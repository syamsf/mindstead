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
const numbers = (path: string) => [...path.matchAll(/-?\d+(?:\.\d+)?/g)].map(Number);
const startOf = (path: string) => ({ x: numbers(path)[0], y: numbers(path)[1] });
const endOf = (path: string) => ({ x: numbers(path).at(-2), y: numbers(path).at(-1) });

test('draws every visible topic once', () => {
  const scene = buildScene(sheet2026, measure);
  expect(scene.nodes).toHaveLength(41); // central + 36 attached + floating + 3 below it
  expect(scene.edges).toHaveLength(39); // every topic except central and floating
  expect(new Set(scene.nodes.map(n => n.key)).size).toBe(41);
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
  expect(startOf(edgePath(central, main))).toEqual({ x: 0, y: 0 });
  expect(endOf(edgePath(central, main))).toEqual({ x: main.box.x, y: main.box.y + main.box.h / 2 });
  expect(startOf(edgePath(main, sub))).toEqual({ x: main.box.x + main.box.w, y: main.box.y + main.box.h / 2 });
  expect(sub.style.shape).toBe('underline');
  expect(endOf(edgePath(main, sub))).toEqual({ x: sub.box.x, y: sub.box.y + sub.box.h });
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
