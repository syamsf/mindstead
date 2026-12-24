import * as fc from 'fast-check';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { expect, test } from 'vitest';
import { allTopics, buildScene, cropScene, keyOfId, openXmind, outermost, parentKey, thumbnailSvg, topicAt, type MeasureText, type Rect, type Scene, type Sheet, type Topic } from '../src/index.ts';
import { dropAt } from '../src/layout/drop.ts';
import { neighbor } from '../src/layout/navigate.ts';
import { drawBack, drawEdge, drawScene, drawTabs } from '../src/scene/draw.ts';
import { toMarkup } from '../src/scene/svg.ts';
import { boundariesOf, masterBoundariesOf, summariesOf } from '../src/topic/groups.ts';
import { isWithin, replaceTopic } from '../src/topic/path.ts';
import { contentFlags, titleOf } from '../src/topic/tree.ts';
import { fixture } from './helpers.ts';

const measure: MeasureText = (text, font) => [...text].length * font.size * 0.6;
const t = (title: string, ...attached: Topic[]): Topic => ({ title, id: title, ...(attached.length > 0 && { children: { attached } }) });
const RIGHT = 'org.xmind.ui.logic.right';
const [ORG, TREE] = ['org.xmind.ui.org-chart.down', 'org.xmind.ui.tree.right'];
const [TIMELINE, FISHBONE] = ['org.xmind.ui.timeline.horizontal', 'org.xmind.ui.fishbone.leftHeaded'];
const sceneOf = (rootTopic: Topic, structureClass = RIGHT, root = 'r') => buildScene({ rootTopic: { ...rootTopic, structureClass } }, measure, root);
const node = (scene: Scene, title: string) => scene.nodes.find(({ topic }) => titleOf(topic) === title)!;
const isInside = (inner: Rect, outer: Rect) => inner.x >= outer.x && inner.y >= outer.y && inner.x + inner.w <= outer.x + outer.w && inner.y + inner.h <= outer.y + outer.h;
const overlaps = (a: Rect, b: Rect) => a.x + 1e-6 < b.x + b.w && b.x + 1e-6 < a.x + a.w && a.y + 1e-6 < b.y + b.h && b.y + 1e-6 < a.y + a.h;
const middle = ({ y, h }: Rect) => y + h / 2;
/** A topic with a summary of these subtopics. */
const summed = (topic: Topic, range: string, title = 'sum', more: Topic = {}): Topic => ({
  ...topic,
  summaries: [{ id: `${title}!`, range, topicId: title }],
  children: { ...topic.children, summary: [{ ...t(title), ...more }] },
});

test('ranges are read with care', () => {
  const topic = (range: unknown, ...attached: Topic[]) => ({ ...t('p', ...attached), boundaries: [{ range }] }) as Topic;
  const read = (range: unknown) => boundariesOf(topic(range, t('a'), t('b'), t('c'))).map(({ from, to }) => [from, to]);
  expect(read('(0,1)')).toEqual([[0, 1]]);
  expect(read('(2,1)')).toEqual([[1, 2]]);
  expect(read('(1,99)')).toEqual([[1, 2]]);
  for (const useless of ['(3,4)', '(-1,1)', '(0)', '', null, 5, {}, 'master']) expect(read(useless)).toEqual([]);
  expect(boundariesOf(topic('(0,0)'))).toEqual([]);
  expect(masterBoundariesOf({ boundaries: [null, { range: '(0,0)' }, { range: 'master', title: 'T' }, { range: 'master', title: 5 }] } as unknown as Topic)).toEqual([
    { index: 2, title: 'T' },
    { index: 3, title: '' },
  ]);
});

test('a summary belongs to the topic it names', () => {
  const topic = {
    children: { attached: [t('a'), t('b')], summary: [null, t('x'), t('y'), { title: 'without id' }] },
    summaries: [{ range: '(0,1)', topicId: 'y' }, { range: '(0,0)', topicId: 'gone' }, { range: '(9,9)', topicId: 'x' }, { range: '(0,0)' }, { range: '(1,1)', topicId: 'y' }],
  } as unknown as Topic;
  expect(summariesOf(topic)).toEqual([{ index: 0, from: 0, to: 1, key: 's2' }]);
});

test('keys lead to summary topics and callouts', () => {
  const root = { children: { attached: [{ ...t('a'), children: { attached: [t('a0')], summary: [t('s0'), t('s1', t('x'), t('y'))], callout: [t('c')] } }] } };
  const sheet: Sheet = { rootTopic: root };
  expect(topicAt(sheet, 'r.0.s1.1')?.title).toBe('y');
  expect(topicAt(sheet, 'r.0.c0')?.title).toBe('c');
  for (const wrong of ['r.0.s2', 'r.0.c1', 'r.s0', 'r.0.x1', 'r.0.s', 's0', 'r.0.1s']) expect(topicAt(sheet, wrong)).toBeUndefined();
  expect([parentKey('r.0.s1.1'), parentKey('r.0.s1')]).toEqual(['r.0.s1', 'r.0']);
  expect([isWithin('r.0.s1.1', 'r.0.s1'), isWithin('r.0.s1', 'r.0.1'), isWithin('r.0.s10', 'r.0.s1')]).toEqual([true, false, false]);
  expect(['y', 'c', 's0'].map(id => keyOfId(sheet, id))).toEqual(['r.0.s1.1', 'r.0.c0', 'r.0.s0']);
  expect(outermost(['r.0.c0', 'r.0.s1.1', 'r.0.s1', 'r.0.0', 'r.0.s0'])).toEqual(['r.0.0', 'r.0.s0', 'r.0.s1', 'r.0.c0']);
  expect(allTopics(sheet).map(titleOf).sort()).toEqual(['', 'a', 'a0', 'c', 's0', 's1', 'x', 'y']);
  const renamed = replaceTopic(sheet, 'r.0.s1.1', topic => ({ ...topic, title: 'new' }));
  expect(topicAt(renamed, 'r.0.s1.1')?.title).toBe('new');
  expect(topicAt(renamed, 'r.0.0')).toBe(topicAt(sheet, 'r.0.0'));
});

test('a boundary has room around its topics, and its title above', () => {
  const parent = { ...t('p', t('a'), t('b', t('b0')), t('c')), boundaries: [{ range: '(0,1)', title: 'Every batch' }] };
  const scene = sceneOf(t('root', parent));
  const [frame, ...others] = scene.groups;
  expect(others).toEqual([]);
  expect(frame).toMatchObject({ key: 'boundary:r.0:0', kind: 'boundary', topic: 'r.0' });
  const [a, b, b0, c] = ['a', 'b', 'b0', 'c'].map(title => node(scene, title).box) as Rect[] as [Rect, Rect, Rect, Rect];
  const { x, y, w, h } = frame!.rect;
  expect([a.x - x, a.y - y, x + w - (b0.x + b0.w), y + h - (b.y + b.h)]).toEqual([10, 10, 10, 10].map(value => expect.closeTo(value)));
  expect(overlaps(frame!.rect, c)).toBe(false);
  expect(frame!.title).toMatchObject({ h: 20, y: expect.closeTo(y - 20) });
  expect(frame!.title!.x).toBeGreaterThan(x);
  expect(a.x).toBeCloseTo(c.x);
  expect(isInside(frame!.rect, scene.bounds) && isInside(frame!.title!, scene.bounds)).toBe(true);
});

test('a boundary around a topic itself holds everything beneath it', () => {
  const master = { ...t('p', t('a')), boundaries: [{ range: 'master' }] };
  const scene = sceneOf(t('root', master, t('q')));
  const { rect } = scene.groups[0]!;
  expect(['p', 'a'].every(title => isInside(node(scene, title).box, rect))).toBe(true);
  expect(['root', 'q'].some(title => overlaps(node(scene, title).box, rect))).toBe(false);
  const all = sceneOf({ ...t('root', t('a'), t('b'), t('c')), boundaries: [{ range: 'master' }] }, 'org.xmind.ui.map.clockwise');
  expect(all.nodes.every(({ box }) => isInside(box, all.groups[0]!.rect))).toBe(true);
});

test('a summary is beside the widest of its topics', () => {
  const scene = sceneOf(t('root', summed(t('p', t('a'), t('much wider than the others'), t('c')), '(0,1)')));
  const [bracket] = scene.groups;
  const [a, wide, c, sum] = ['a', 'much wider than the others', 'c', 'sum'].map(title => node(scene, title)) as Scene['nodes'] as [Scene['nodes'][0], Scene['nodes'][0], Scene['nodes'][0], Scene['nodes'][0]];
  expect(bracket).toMatchObject({ key: 'summary:r.0:0', kind: 'summary', title: null, topic: 'r.0' });
  expect(bracket!.rect).toMatchObject({ x: expect.closeTo(wide.box.x + wide.box.w + 8), y: expect.closeTo(a.box.y), w: 12, h: expect.closeTo(wide.box.y + wide.box.h - a.box.y) });
  expect(sum).toMatchObject({ key: 'r.0.s0', kind: 'summary' });
  expect(sum.box.x).toBeCloseTo(bracket!.rect.x + 24);
  expect(middle(sum.box)).toBeCloseTo(middle(bracket!.rect));
  expect(overlaps(sum.box, c.box)).toBe(false);
  expect(scene.edges.some(({ key }) => key === 'r.0.s0')).toBe(false); // the bracket leads to it
  expect(isInside(sum.box, scene.bounds)).toBe(true);
});

test('a tall summary topic makes room for itself', () => {
  const tall = { children: { attached: Array.from({ length: 6 }, (_, i) => t(`s${i}`)) } };
  const scene = sceneOf(t('root', t('before', t('x')), summed(t('p', t('a')), '(0,0)', 'sum', tall), t('after', t('y'))));
  const boxes = scene.nodes.map(({ box }) => box);
  for (const [i, a] of boxes.entries()) for (const b of boxes.slice(i + 1)) expect(overlaps(a, b)).toBe(false);
  expect(node(scene, 's0').kind).toBe('sub');
});

test('a summary across both sides has a bracket on each, and its topic on the larger part', () => {
  const root = summed(t('root', t('a'), t('b'), t('c'), t('d'), t('e'), t('f')), '(1,4)');
  const scene = sceneOf(root, 'org.xmind.ui.map.clockwise');
  const sides = ['b', 'c', 'd', 'e'].map(title => node(scene, title).box.side);
  expect(new Set(sides).size).toBe(2);
  expect(scene.groups.map(({ key }) => key)).toEqual(['summary:r:0', 'summary:r:0']);
  expect(scene.groups[0]!.rect.x * scene.groups[1]!.rect.x).toBeLessThan(0);
  const larger = sides.filter(side => side === 'right').length >= 2 ? 'right' : 'left';
  expect(node(scene, 'sum').box.side).toBe(larger);
  const three = sceneOf(summed(t('root', t('a'), t('b'), t('c'), t('d'), t('e'), t('f')), '(2,5)'), 'org.xmind.ui.map.clockwise');
  expect(node(three, 'sum').box.side).toBe('left');
});

test('a callout is above its topic', () => {
  const scene = sceneOf(t('root', t('q'), { ...t('p', t('a'), t('b'), t('c'), t('d')), children: { attached: [t('a'), t('b')], callout: [t('note'), t('second')] } }), 'org.xmind.ui.logic.left');
  const [p, note, second] = ['p', 'note', 'second'].map(title => node(scene, title)) as Scene['nodes'] as [Scene['nodes'][0], Scene['nodes'][0], Scene['nodes'][0]];
  expect(note).toMatchObject({ key: 'r.1.c0', kind: 'callout', style: { fill: '#1d2329', textColor: '#ffffff', fontSize: 12 } });
  expect(note.box.x + note.box.w).toBeCloseTo(p.box.x + p.box.w); // the side of the center
  expect(note.pointer!.y).toBeCloseTo(p.box.y - 4);
  expect(note.pointer!.y - (note.box.y + note.box.h)).toBeGreaterThanOrEqual(6 - 1e-6);
  expect(second.box.y + second.box.h).toBeLessThan(note.box.y);
  expect(scene.nodes.filter(({ pointer }) => pointer).length).toBe(2);
  const long = sceneOf(t('root', { ...t('p'), children: { callout: [t('word '.repeat(60))] } }));
  expect(node(long, 'word '.repeat(60)).box.w).toBeLessThanOrEqual(220);
});

test('contents that are drawn have no icon any more', () => {
  const topic = { ...summed(t('p', t('a')), '(0,0)'), boundaries: [{ range: '(0,0)' }] };
  expect(contentFlags({ ...topic, children: { ...topic.children, callout: [t('c')] } })).toEqual([]);
});

test('nothing in a file about groups can stop a map from being drawn', () => {
  for (const range of ['(0,0)', '(5,1)', '(0,99)', 'x', null, 7, 'master']) {
    for (const attached of [undefined, [], [t('a')], [null, t('a'), 5]]) {
      const topic = { title: 'p', boundaries: [null, { range }], summaries: ['x', { range, topicId: 's' }, { range }], children: { attached, summary: [t('s'), null], callout: ['?', t('c'), {}] } } as unknown as Topic;
      expect(node(sceneOf(t('root', topic)), 's')).toBeDefined();
      expect(() => sceneOf(topic)).not.toThrow();
    }
  }
});

test('a summary topic that nothing refers to is an ordinary subtopic', () => {
  const scene = sceneOf(t('root', { ...t('p', t('a')), children: { attached: [t('a')], summary: [t('lost', t('x'))] } }));
  expect(node(scene, 'lost')).toMatchObject({ kind: 'sub', key: 'r.0.s0' });
  expect(node(scene, 'lost').box.x).toBeCloseTo(node(scene, 'a').box.x);
  expect(scene.edges.map(({ key }) => key)).toContain('r.0.s0');
});

test('a collapsed topic hides its groups and counts their topics', () => {
  const inner = { ...t('a'), children: { callout: [t('c')] } };
  const parent = { ...summed(t('p', inner, t('b')), '(0,1)', 'sum', { children: { attached: [t('x')] } }), boundaries: [{ range: '(0,0)' }], branch: 'folded' };
  const scene = sceneOf(t('root', { ...parent, children: { ...parent.children, callout: [t('own')] } }));
  expect(scene.groups).toEqual([]);
  expect(scene.nodes.map(({ topic }) => topic.title)).toEqual(['root', 'p', 'own']);
  expect(node(scene, 'p').hiddenCount).toBe(5); // a, c, b, sum, x
});

test('arrow keys lead to the summary topic and back, and to callouts', () => {
  const parent = summed(t('p', t('a'), t('b'), t('c')), '(0,1)', 'sum', { children: { attached: [t('x')] } });
  const scene = sceneOf(t('root', { ...parent, children: { ...parent.children, callout: [t('note')] } }, t('q')));
  const go = (from: string, direction: 'up' | 'down' | 'left' | 'right') => scene.nodes.find(({ key }) => key === neighbor(scene, node(scene, from).key, direction))?.topic.title;
  expect([go('a', 'right'), go('b', 'right'), go('sum', 'right')]).toEqual(['sum', 'sum', 'x']);
  expect(['a', 'b']).toContain(go('sum', 'left'));
  expect(go('x', 'left')).toBe('sum');
  expect(go('c', 'left')).toBe('p');
  expect([go('p', 'up'), go('note', 'down'), go('p', 'down')]).toEqual(['note', 'p', 'q']);
});

test('dropping between two topics of a boundary puts a topic inside', () => {
  const scene = sceneOf(t('root', { ...summed(t('p', t('a'), t('b')), '(0,1)'), boundaries: [{ range: '(0,1)' }] }, t('q')));
  const { box } = node(scene, 'b');
  expect(dropAt(scene, ['r.1'], { x: box.x + 5, y: box.y + 1 }, { x: 0, y: 0 })?.to).toEqual({ parent: 'r.0', index: 1, joins: 'next' });
  const sum = node(scene, 'sum').box;
  for (const y of [1, sum.h / 2, sum.h - 1]) expect(dropAt(scene, ['r.1'], { x: sum.x + 5, y: sum.y + y }, { x: 0, y: 0 })).toMatchObject({ to: { parent: 'r.0.s0' }, into: 'r.0.s0' });
});

test('styles come from the group itself, then from the theme', () => {
  const properties = { 'line-color': '#00000066', 'line-width': '3', 'line-pattern': 'dash', 'svg:fill': '#9B9B9B', 'fo:color': 'inherited', 'fo:font-size': '14pt' };
  const parent = { ...summed(t('p', t('a'), t('b')), '(0,1)'), boundaries: [{ range: '(0,0)', title: 'x' }, { range: '(1,1)', style: { properties: { 'line-color': '#FF0000', 'line-pattern': 'solid', 'fill-pattern': 'none' } } }] };
  const theme = { boundary: { properties }, summary: { properties: { 'shape-class': 'org.xmind.summaryShape.square', 'line-color': '#123456' } } };
  const { groups } = buildScene({ rootTopic: { ...t('root', parent as Topic), structureClass: RIGHT }, theme }, measure);
  const styleOf = (key: string) => groups.find(group => group.key === key)!.style;
  expect(styleOf('boundary:r.0:0')).toMatchObject({ color: '#999999', width: 3, dash: 'dash', fill: '#ebebeb', textColor: '#000000', fontSize: 14 });
  expect(styleOf('boundary:r.0:1')).toMatchObject({ color: '#ff0000', dash: 'solid', fill: null });
  expect(styleOf('summary:r.0:0')).toMatchObject({ color: '#123456', shape: 'square' });
  const plain = sceneOf(t('root', parent as Topic)).groups;
  expect(plain.find(({ key }) => key === 'boundary:r.0:0')!.style).toMatchObject({ color: '#9aa3ab', width: 1.5, dash: 'dash', fontSize: 11 });
});

test('groups are drawn, beneath the topics, and also in thumbnails', () => {
  const parent = { ...summed(t('p', t('a'), t('b')), '(0,1)'), boundaries: [{ range: '(0,0)', title: 'A <tab>' }] };
  const sheet = { rootTopic: { ...t('root', parent), structureClass: RIGHT } };
  const scene = buildScene(sheet, measure);
  const back = toMarkup(drawBack(scene));
  expect(toMarkup(drawTabs(scene))).toContain('A &lt;tab&gt;');
  expect(back).toContain('stroke-dasharray="6 4"');
  expect(toMarkup(drawScene(scene)).startsWith(back)).toBe(true);
  expect(thumbnailSvg(sheet)).toContain('stroke-dasharray');
  expect(back).not.toMatch(/NaN|undefined/);
});

test('a cropped picture has only the groups of its own topics', () => {
  const scene = sceneOf(t('root', { ...t('p', { ...t('a', t('a0')), boundaries: [{ range: '(0,0)' }] }, t('b')), boundaries: [{ range: '(0,1)' }] }));
  const cropped = cropScene(scene, 'r.0.0');
  expect(cropped.groups.map(({ key }) => key)).toEqual(['boundary:r.0.0:0']);
  expect(isInside(cropped.groups[0]!.rect, cropped.bounds)).toBe(true);
});

test('maps without groups look as they did before there were any', () => {
  const recorded: Record<string, string[]> = JSON.parse(readFileSync(join(import.meta.dirname, 'fixtures/layout.json'), 'utf8'));
  const strip = (topic: Topic): Topic => {
    const { boundaries: _, summaries: _s, children, ...rest } = topic;
    const { attached, detached } = children ?? {};
    return { ...rest, children: { ...(attached && { attached: attached.map(strip) }), ...(detached && { detached: detached.map(strip) }) } };
  };
  const round = (value: number) => Math.round(value * 100) / 100;
  for (const [name, expected] of Object.entries(recorded)) {
    const [file, index] = name.split(' ') as [string, string];
    const sheet = openXmind(fixture(file)).sheets[Number(index)]!;
    const { nodes } = buildScene({ ...sheet, relationships: [], rootTopic: strip(sheet.rootTopic) }, measure);
    expect(nodes.map(({ key, box }) => `${key} ${[box.x, box.y, box.w, box.h].map(round).join(' ')}`)).toEqual(expected);
  }
});

const range = fc.tuple(fc.nat(5), fc.nat(5)).map(([a, b]) => `(${Math.min(a, b)},${Math.max(a, b)})`);
let ids = 0;
const { tree } = fc.letrec<{ tree: Topic }>(tie => ({
  tree: fc
    .record({
      title: fc.constantFrom('a', 'some words', 'a title that is a good deal longer than the others'),
      attached: fc.array(tie('tree'), { maxLength: 5, depthIdentifier: 'group' }),
      boundaries: fc.array(fc.record({ range: fc.oneof(range, range, fc.constant('master')), title: fc.constantFrom('', 'tab', 'a tab that is long') }), { maxLength: 3 }),
      ranges: fc.array(range, { maxLength: 3 }),
      summary: fc.array(tie('tree'), { maxLength: 3, depthIdentifier: 'group' }),
      callout: fc.array(fc.constantFrom('hm', 'a remark that is longer than most topics'), { maxLength: 3 }),
      labels: fc.constantFrom([], ['label']),
      branch: fc.constantFrom(undefined, undefined, undefined, 'folded'),
      hasGroups: fc.boolean(),
      structureClass: fc.constantFrom(undefined, undefined, undefined, undefined, RIGHT, ORG, TREE, TIMELINE, FISHBONE),
    })
    .map(({ title, attached, boundaries, ranges, summary, callout, labels, branch, hasGroups, structureClass }) => {
      if (!hasGroups) return { title, labels, branch, structureClass, children: { attached } } as Topic;
      const summaries = ranges.map(range => ({ range, topicId: `id ${ids++}` }));
      const topics = summaries.map(({ topicId }, i) => ({ title: 'sum', ...summary[i], id: topicId }));
      return { title, labels, branch, structureClass, boundaries, summaries, children: { attached, summary: topics, callout: callout.map(text => ({ title: text })) } } as Topic;
    }),
}));

type Range = { from: number; to: number };
/** Of two groups around the same topics, the bracket is outside. */
const isPart = (a: Range, b: Range) => a.from >= b.from && a.to <= b.to && a.to - a.from < b.to - b.from;
const isCrossing = (a: Range, b: Range) => (a.from < b.from && a.to >= b.from && a.to < b.to) || (b.from < a.from && b.to >= a.from && b.to < a.to);

/** What a boundary is meant to hold: its topics, summaries that lie within, and everything beneath them. */
function membersOf(scene: Scene, { key, topic }: Scene['groups'][0]): Set<string> {
  const owner = scene.nodes.find(node => node.key === topic)!.topic;
  const index = Number(key.split(':').at(-1));
  const boundary = boundariesOf(owner).find(each => each.index === index);
  const tops = boundary
    ? [
        ...Array.from({ length: boundary.to - boundary.from + 1 }, (_, i) => `${topic}.${boundary.from + i}`),
        ...summariesOf(owner).flatMap(({ from, to, key: step }) => (isPart({ from, to }, boundary) ? [`${topic}.${step}`] : [])),
      ]
    : [topic];
  return new Set(scene.nodes.flatMap(node => (tops.some(top => isWithin(node.key, top)) ? [node.key] : [])));
}

test('nothing overlaps, and every boundary holds exactly its topics', async () => {
  const counts = { boundary: 0, summary: 0, callout: 0 };
  await fc.assert(
    fc.property(tree, fc.constantFrom('org.xmind.ui.map.clockwise', RIGHT, 'org.xmind.ui.logic.left', 'org.xmind.ui.map.unbalanced', ORG, TREE, 'org.xmind.ui.tree.left', TIMELINE, FISHBONE, 'org.xmind.ui.fishbone.rightHeaded'), (root, structureClass) => {
      const scene = sceneOf(root, structureClass);
      const boxes = scene.nodes.map(({ box }) => box);
      for (const [i, a] of boxes.entries()) for (const b of boxes.slice(i + 1)) if (overlaps(a, b)) expect([a, b]).toEqual('apart');
      counts.callout += scene.nodes.filter(({ kind }) => kind === 'callout').length;
      for (const group of scene.groups) {
        counts[group.kind]++;
        expect(isInside(group.rect, scene.bounds)).toBe(true);
        if (group.kind === 'summary') {
          for (const { key, box } of scene.nodes) if (overlaps(group.rect, box)) expect(key).toBe('beside the bracket');
          continue;
        }
        const members = membersOf(scene, group);
        const owner = scene.nodes.find(({ key }) => key === group.topic)!;
        const isMaster = members.has(group.topic);
        const boundary = boundariesOf(owner.topic).find(({ index }) => index === Number(group.key.split(':').at(-1)));
        const partly = summariesOf(owner.topic).flatMap(summary => (boundary && isCrossing(summary, boundary) ? [`${group.topic}.${summary.key}`] : []));
        const isSplit = group.topic === 'r' && !isMaster && new Set([...members].map(key => scene.nodes.find(node => node.key === key)!.box.side)).size > 1;
        for (const { key, box } of scene.nodes) {
          if (partly.some(top => isWithin(key, top))) continue; // its range is only partly in the boundary, so both cannot be true
          if (group.title) expect([key, 'title', overlaps(group.title, box)]).toEqual([key, 'title', false]);
          if (!members.has(key)) expect([key, overlaps(group.rect, box)]).toEqual([key, false]);
          else if (!isSplit) expect([key, isInside(box, group.rect)]).toEqual([key, true]);
        }
      }
    }),
    { numRuns: Number(process.env.MAPS ?? 600) },
  );
  expect(Math.min(...Object.values(counts))).toBeGreaterThan(100);
}, 30_000);

test('the title of a boundary is in front of the lines, which come down through it in an org chart', () => {
  const sheet = { rootTopic: { ...t('root', t('a'), t('b')), structureClass: 'org.xmind.ui.org-chart.down', boundaries: [{ range: '(0,1)', title: 'Tab' }] } };
  const scene = buildScene(sheet, measure);
  const picture = toMarkup(drawScene(scene));
  const places = [toMarkup([drawEdge(scene.edges.at(-1)!)]), '>Tab<', '>a<'].map(part => picture.indexOf(part));
  expect(places[0]).toBeGreaterThan(0);
  expect(places).toEqual(places.toSorted((a, b) => a - b));
  const small = thumbnailSvg(sheet);
  const { stroke } = drawEdge(scene.edges[0]!).attributes;
  expect(small.indexOf('>Tab<')).toBeGreaterThan(small.lastIndexOf(` stroke="${stroke}"`, small.indexOf('data-topic')));
  expect(small.lastIndexOf(` stroke="${stroke}"`, small.indexOf('data-topic'))).toBeGreaterThan(0);
});
