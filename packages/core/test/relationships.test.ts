import { expect, test } from 'vitest';
import {
  buildScene,
  copyTopics,
  cropScene,
  deleteTopics,
  drawFront,
  moveTopics,
  pasteTopics,
  removePart,
  relate,
  setFolded,
  setPartTitle,
  thumbnailSvg,
  topicAt,
  type MeasureText,
  type Rect,
  type Scene,
  type SceneRelationship,
  type Sheet,
  type Topic,
  type Workbook,
} from '../src/index.ts';
import { drawScene } from '../src/scene/draw.ts';
import { deepFreeze } from './helpers.ts';

const measure: MeasureText = (text, font) => [...text].length * font.size * 0.6;
const t = (title: string, ...attached: Topic[]): Topic => ({ id: title, title, ...(attached.length > 0 && { children: { attached } }) });
const link = (from: string, to: string, more: object = {}) => ({ id: `${from}-${to}`, end1Id: from, end2Id: to, ...more });
/** Balanced: a and b are on the right, c and d on the left. */
const sheetWith = (...relationships: unknown[]): Sheet => ({
  rootTopic: {
    ...t('root', t('a', t('a0'), t('a1')), t('b'), t('c', t('c0')), t('d')),
    structureClass: 'org.xmind.ui.map.unbalanced',
  },
  relationships,
});
const draw = (sheet: Sheet, root?: string) => buildScene(sheet, measure, root);
const boxOf = (scene: Scene, title: string) => scene.nodes.find(({ topic }) => topic.title === title)!.box;
const flagsOf = (scene: Scene, title: string) => scene.nodes.find(({ topic }) => topic.title === title)!.flags;

type Point = { x: number; y: number };
/** Start, two control points and end. */
function curveOf({ d }: SceneRelationship): [Point, Point, Point, Point] {
  const numbers = /^M(\S+) (\S+)C(\S+) (\S+) (\S+) (\S+) (\S+) (\S+)$/.exec(d)!.slice(1).map(Number);
  expect(numbers.every(Number.isFinite)).toBe(true);
  return [0, 2, 4, 6].map(i => ({ x: numbers[i]!, y: numbers[i + 1]! })) as [Point, Point, Point, Point];
}
const at = ([a, b, c, d]: Point[], s: number): Point => {
  const mix = (key: 'x' | 'y') => (1 - s) ** 3 * a![key] + 3 * (1 - s) ** 2 * s * b![key] + 3 * (1 - s) * s ** 2 * c![key] + s ** 3 * d![key];
  return { x: mix('x'), y: mix('y') };
};
const isOnEdge = ({ x, y, w, h }: Rect, p: Point) => {
  const near = (a: number, b: number) => Math.abs(a - b) < 0.01;
  const isWithin = p.x > x - 0.01 && p.x < x + w + 0.01 && p.y > y - 0.01 && p.y < y + h + 0.01;
  return isWithin && (near(p.x, x) || near(p.x, x + w) || near(p.y, y) || near(p.y, y + h));
};
const holds = ({ x, y, w, h }: Rect, p: Point) => p.x >= x - 0.01 && p.x <= x + w + 0.01 && p.y >= y - 0.01 && p.y <= y + h + 0.01;
const isInside = ({ x, y, w, h }: Rect, p: Point) => p.x > x + 0.01 && p.x < x + w - 0.01 && p.y > y + 0.01 && p.y < y + h - 0.01;

test('the ends are on the edges of both topics, and the line leaves them outward', () => {
  for (const [from, to] of [['a', 'c'], ['c', 'a'], ['a', 'b'], ['c0', 'd'], ['a', 'a0'], ['a1', 'a'], ['root', 'b'], ['c0', 'root'], ['a0', 'a1']] as const) {
    const scene = draw(sheetWith(link(from, to)));
    const [line] = scene.relationships;
    expect(line).toMatchObject({ key: 'relationship:0' });
    const [start, c1, c2, end] = curveOf(line!);
    const [a, b] = [boxOf(scene, from), boxOf(scene, to)];
    expect([isOnEdge(a, start), isOnEdge(b, line!.end)], `${from} to ${to}`).toEqual([true, true]);
    expect([isInside(a, c1), isInside(b, c2)], `${from} to ${to}`).toEqual([false, false]);
    expect(Math.hypot(end.x - line!.end.x, end.y - line!.end.y)).toBeLessThan(15); // the arrow fills the rest
    const bend = Math.hypot(c1.x - start.x, c1.y - start.y);
    expect(bend).toBeGreaterThanOrEqual(39.9);
    expect(bend).toBeLessThanOrEqual(160.1);
  }
});

test('topics on both sides are joined by the edges that face each other, and those in a column by their outer ones', () => {
  const across = draw(sheetWith(link('a', 'd')));
  const [start, , , ] = curveOf(across.relationships[0]!);
  expect(start.x).toBeCloseTo(boxOf(across, 'a').x);
  expect(across.relationships[0]!.end.x).toBeCloseTo(boxOf(across, 'd').x + boxOf(across, 'd').w);
  const column = draw(sheetWith(link('a', 'b'), link('d', 'c')));
  const [right, left] = column.relationships as [SceneRelationship, SceneRelationship];
  expect(curveOf(right)[0].x).toBeCloseTo(boxOf(column, 'a').x + boxOf(column, 'a').w);
  expect(right.end.x).toBeCloseTo(boxOf(column, 'b').x + boxOf(column, 'b').w);
  expect(left.end.x).toBeCloseTo(boxOf(column, 'c').x);
});

test('a topic joined with itself has a loop', () => {
  const scene = draw(sheetWith(link('b', 'b')));
  const curve = curveOf(scene.relationships[0]!);
  expect(isOnEdge(boxOf(scene, 'b'), curve[0])).toBe(true);
  expect(isInside(boxOf(scene, 'b'), at(curve, 0.5))).toBe(false);
  expect(relate(sheetWith(), 'r.0', 'r.0')).toBeNull();
});

test('the bounds hold the line, its arrow and its title', () => {
  const far = { controlPoints: { 0: { x: 900, y: -700 }, 1: { x: 800, y: 900 } } };
  const scene = draw(sheetWith(link('a', 'b', { ...far, title: 'why' })));
  const curve = curveOf(scene.relationships[0]!);
  for (let s = 0; s <= 1; s += 0.01) expect(holds(scene.bounds, at(curve, s))).toBe(true);
  expect(scene.bounds.w).toBeLessThan(2500); // the control points themselves are not on the line
  const label = scene.relationships[0]!.label!;
  expect(label.lines).toEqual(['why']);
  const middle = at(curve, 0.5);
  expect([label.rect.x + label.rect.w / 2, label.rect.y + label.rect.h / 2]).toEqual([expect.closeTo(middle.x, 0), expect.closeTo(middle.y, 0)]);
  for (const corner of [label.rect, { x: label.rect.x + label.rect.w, y: label.rect.y + label.rect.h }]) expect(holds(scene.bounds, corner)).toBe(true);
  const long = draw(sheetWith(link('a', 'b', { title: 'word '.repeat(30) }))).relationships[0]!.label!;
  expect(long.lines.length).toBeGreaterThan(2);
  expect(long.rect.w).toBeLessThan(230);
});

test('bends from a file are used if they are places', () => {
  const curve = (controlPoints: unknown) => {
    const scene = draw(sheetWith(link('a', 'c', { controlPoints })));
    return { scene, points: curveOf(scene.relationships[0]!) };
  };
  const plain = curve(undefined).points;
  const { scene, points } = curve({ 0: { x: 0, y: -200 }, 1: { x: 50, y: 300 } });
  const center = ({ x, y, w, h }: Rect) => ({ x: x + w / 2, y: y + h / 2 });
  const [a, c] = [center(boxOf(scene, 'a')), center(boxOf(scene, 'c'))];
  expect(points[1]).toEqual({ x: expect.closeTo(a.x), y: expect.closeTo(a.y - 200) });
  expect(points[2]).toEqual({ x: expect.closeTo(c.x + 50), y: expect.closeTo(c.y + 300) });
  expect(points[0]).toEqual({ x: expect.closeTo(a.x), y: expect.closeTo(boxOf(scene, 'a').y) });
  expect(isOnEdge(boxOf(scene, 'c'), scene.relationships[0]!.end)).toBe(true);

  const one = curve({ 1: { x: 50, y: 300 } }).points;
  expect([one[0], one[1].y]).toEqual([plain[0], plain[1].y]);
  expect(one[2]).toEqual(points[2]);
  for (const useless of [{ 0: { angle: 1, amount: 2 }, 1: { angle: 1, amount: 2 } }, { 0: { x: 0, y: 0 } }, { 0: { x: 'a', y: null } }, [], null, 'x', { 0: { x: NaN, y: Infinity } }]) {
    expect(curve(useless).points).toEqual(plain);
  }
  expect(Math.max(...curve({ 0: { x: 1e300, y: 1e300 } }).points.map(({ x }) => Math.abs(x)))).toBeLessThan(1e6);
});

test('an end that is not shown leaves an icon on the other one', () => {
  const missing = draw(sheetWith(link('a', 'gone'), null, { id: 'x' }));
  expect([missing.relationships, flagsOf(missing, 'a'), flagsOf(missing, 'b')]).toEqual([[], ['relationship'], []]);
  const both = sheetWith(link('a0', 'b'));
  expect(draw(both).relationships).toHaveLength(1);
  expect(flagsOf(draw(both), 'b')).toEqual([]);
  const folded = draw(setFolded(both, ['r.0'], true)!.sheet);
  expect([folded.relationships, flagsOf(folded, 'b'), flagsOf(folded, 'a')]).toEqual([[], ['relationship'], []]);
  const branch = draw(both, 'r.0');
  expect([branch.relationships, flagsOf(branch, 'a0')]).toEqual([[], ['relationship']]);
  expect(draw(sheetWith(link('a0', 'a1')), 'r.0').relationships).toHaveLength(1);
  const hint = JSON.stringify(drawScene(branch));
  expect(hint).toContain('Is connected to a topic that is not shown');
});

test('boundaries and summary topics can be ends', () => {
  const sheet = sheetWith(link('box', 'd'), link('sum', 'd'));
  Object.assign(sheet.rootTopic, { boundaries: [{ id: 'box', range: '(0,0)' }], summaries: [{ id: 'y', range: '(0,1)', topicId: 'sum' }] });
  sheet.rootTopic.children!.summary = [t('sum')];
  const scene = draw(sheet);
  expect(scene.relationships.map(({ from, to }) => [from, to])).toEqual([['boundary:r:0', 'r.3'], ['r.s0', 'r.3']]);
  expect(isOnEdge(scene.groups.find(({ kind }) => kind === 'boundary')!.rect, curveOf(scene.relationships[0]!)[0])).toBe(true);
  expect(flagsOf(draw(sheet, 'r.3'), 'd')).toEqual(['relationship']);
});

test('the look: a dashed gray line with an arrow, or as the theme and the file say', () => {
  const [plain] = draw(sheetWith(link('a', 'c'))).relationships;
  expect(plain!.style).toMatchObject({ color: '#9aa3ab', width: 2, dash: 'dash', start: 'none', end: 'triangle', textColor: '#000000' });
  const styled = { style: { properties: { 'line-color': '#FF0000', 'line-width': '4pt', 'line-pattern': 'solid', 'arrow-begin-class': 'org.xmind.arrowShape.spearhead', 'arrow-end-class': 'org.xmind.arrowShape.none' } } };
  const scene = draw(sheetWith(link('a', 'c', styled)));
  expect(scene.relationships[0]!.style).toMatchObject({ color: '#ff0000', width: 4, dash: 'solid', start: 'triangle', end: 'none' });
  expect(scene.relationships[0]!.arrows).toHaveLength(1);
  const themed = { ...sheetWith(link('a', 'c')), theme: { relationship: { properties: { 'line-color': '#00000066', 'line-width': '1' } } } } as Sheet;
  expect(draw(themed).relationships[0]!.style).toMatchObject({ color: '#999999', width: 1 });
});

test('relationships are drawn above the topics, everywhere', () => {
  const scene = draw(sheetWith(link('a', 'c', { title: 'why' })));
  const front = drawFront(scene);
  expect(front.map(({ tag }) => tag)).toEqual(['path', 'path', 'rect', 'text']);
  expect(drawScene(scene).slice(-front.length)).toEqual(front);
  expect(thumbnailSvg(sheetWith(link('a', 'c')))).toContain('stroke-dasharray');
  expect(cropScene(scene, 'r.0').relationships).toEqual([]);
  expect(cropScene(draw(sheetWith(link('a0', 'a1'))), 'r.0').relationships).toHaveLength(1);
});

test('joining topics', () => {
  const sheet = deepFreeze(sheetWith());
  const edit = relate(sheet, 'r.0.1', 'r.3')!;
  expect(edit.sheet.relationships).toEqual([{ id: expect.any(String), end1Id: 'a1', end2Id: 'd' }]);
  expect(edit.selection).toEqual(['relationship:0']);
  const nameless: Sheet = deepFreeze({ rootTopic: { title: 'root', children: { attached: [{ title: 'a' }, { title: 'b', id: 'same' }, { title: 'c', id: 'same' }] } } });
  const { sheet: made } = relate(nameless, 'r.0', 'r.2')!;
  const [relationship] = made.relationships as { end1Id: string; end2Id: string }[];
  expect([topicAt(made, 'r.0')!.id, topicAt(made, 'r.2')!.id]).toEqual([relationship!.end1Id, relationship!.end2Id]);
  expect(relationship!.end2Id).not.toBe('same');
  for (const [from, to] of [['r', 'r.9'], ['boundary:r:0', 'r'], ['r.0', 'relationship:0']] as const) expect(relate(sheet, from, to)).toBeNull();
});

test('a relationship stays while its topics move, goes with either end, and is copied with both', () => {
  const sheet = deepFreeze(sheetWith(link('a0', 'b', { title: 'why', controlPoints: { 0: { amount: 0.3, angle: 1 } } }), link('c', 'd')));
  const moved = moveTopics(sheet, ['r.0.0'], { parent: 'r.3', index: 0, joins: 'previous' })!;
  expect(moved.sheet.relationships).toEqual(sheet.relationships);
  expect(draw(moved.sheet).relationships[0]).toMatchObject({ from: 'r.3.0', to: 'r.1' });
  expect(deleteTopics(sheet, ['r.0'])!.sheet.relationships).toEqual([sheet.relationships![1]]);
  expect(removePart(sheet, 'relationship:0')!.sheet.relationships).toEqual([sheet.relationships![1]]);
  const workbook: Workbook = { sheets: [sheet], entries: {} };
  const pasted = pasteTopics(workbook, 0, 'r.3', copyTopics(workbook, 0, ['r.0', 'r.1']))!.workbook.sheets[0]!;
  expect(draw(pasted).relationships.map(({ from, to }) => [from, to])).toEqual([['r.0.0', 'r.1'], ['r.2', 'r.3'], ['r.3.0.0', 'r.3.1']]);
  expect(pasted.relationships![2]).toMatchObject({ title: 'why', controlPoints: { 0: { amount: 0.3, angle: 1 } } });
  expect((setPartTitle(sheet, 'relationship:0', ' two\r\nlines ')!.sheet.relationships![0] as Topic).title).toBe('two\nlines');
});
