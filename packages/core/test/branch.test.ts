import { expect, test } from 'vitest';
import { buildScene, dropAt, isWithin, neighbor, openXmind, topicAt, traitsOn, type MeasureText, type Sheet, type Topic } from '../src/index.ts';
import { deepFreeze, fixture } from './helpers.ts';

const measure: MeasureText = (text, font) => [...text].length * font.size * 0.6;
const t = (title: string, ...attached: Topic[]): Topic => ({ title, ...(attached.length > 0 && { children: { attached } }) });
const sheet: Sheet = deepFreeze({
  rootTopic: {
    title: 'root',
    children: {
      attached: [
        t('a', t('a0')),
        t('b'),
        { ...t('c', t('c0', t('c00')), { ...t('c1', t('c10')), branch: 'folded' }, { ...t('c2'), labels: ['x'] }), branch: 'folded' },
        t('d'),
      ],
      detached: [{ ...t('f', t('f0')), position: { x: 0, y: 600 } }],
    },
  },
});
const branch = buildScene(sheet, measure, 'r.2');
const node = (title: string) => branch.nodes.find(n => n.topic.title === title)!;

test('shows one topic in the center and what is beneath it to the right', () => {
  expect(branch.root).toBe('r.2');
  expect(branch.nodes.map(n => n.key)).toEqual(['r.2', 'r.2.0', 'r.2.0.0', 'r.2.1', 'r.2.2']);
  const { x, y, w, h, depth } = node('c').box;
  expect([x + w / 2, y + h / 2, depth]).toEqual([0, 0, 0]);
  expect(branch.nodes.slice(1).every(n => n.box.side === 'right' && n.box.x > x + w)).toBe(true);
  expect(node('c0').box.y).toBeLessThan(node('c1').box.y);
  expect(branch.edges.map(e => e.key)).toEqual(['r.2.0', 'r.2.0.0', 'r.2.1', 'r.2.2']);
});

test('the topic in the center is always expanded, others stay as they are', () => {
  expect(node('c')).toMatchObject({ hiddenCount: 0, canFold: false });
  expect(node('c1')).toMatchObject({ hiddenCount: 1, canFold: true });
  expect(node('c2').canFold).toBe(false);
});

test('floating topics can be shown alone, and the whole map is the usual case', () => {
  expect(buildScene(sheet, measure, 'f0').nodes.map(n => n.topic.title)).toEqual(['f', 'f0']);
  expect(buildScene(sheet, measure)).toMatchObject({ root: 'r' });
  expect(buildScene(sheet, measure, 'r')).toEqual(buildScene(sheet, measure));
});

test('every topic looks the same alone as in the whole map', () => {
  for (const name of ['xmind-2026', 'xmind-zen']) {
    for (const each of openXmind(fixture(name)).sheets) {
      const whole = buildScene(each, measure);
      const styles = new Map(whole.nodes.map(n => [n.key, n.style]));
      for (const { key } of whole.nodes) {
        const shown = buildScene(each, measure, key).nodes.filter(n => styles.has(n.key));
        expect(shown.length).toBeGreaterThan(0);
        for (const n of shown) expect(n.style).toEqual(styles.get(n.key));
      }
    }
  }
});

test('nothing can be dropped outside the branch', () => {
  const { x, y, w, h } = branch.bounds;
  for (const dragged of ['r.2.0', 'r.2.0.0', 'r.2.2']) {
    for (let px = x - 700; px <= x + w + 700; px += 23) {
      for (let py = y - 700; py <= y + h + 700; py += 17) {
        const drop = dropAt(branch, [dragged], { x: px, y: py }, { x: 50, y: 50 });
        if (!drop) continue;
        if (!('parent' in drop.to)) throw new Error('a floating place');
        expect(isWithin(drop.to.parent, 'r.2')).toBe(true);
        expect(topicAt(sheet, drop.to.parent)).toBeDefined();
      }
    }
  }
  const { box } = node('c');
  expect(dropAt(branch, ['r.2.0'], { x: box.x + 2, y: box.y + 1 }, { x: 9, y: 9 })).toMatchObject({ into: 'r.2' });
  expect(dropAt(branch, ['r.2.0'], { x: box.x - 2000, y: 0 }, { x: 9, y: 9 })).toBeNull(); // far away nothing happens
  expect(dropAt(branch, ['r.2'], { x: node('c0').box.x + 5, y: node('c0').box.y + 5 }, { x: 9, y: 9 })).toBeNull();
});

test('arrow keys stay within the branch', () => {
  expect(neighbor(branch, 'r.2', 'left')).toBeNull();
  expect(neighbor(branch, 'r.2', 'right')).toBe('r.2.1');
  expect(neighbor(branch, 'r.2.0', 'left')).toBe('r.2');
});

test('what can be highlighted is what the branch has', () => {
  expect(traitsOn(sheet, 'r.2')).toEqual([{ trait: 'label:x', count: 1 }]);
  expect(traitsOn(sheet, 'r.0')).toEqual([]);
  expect(traitsOn(sheet)).toHaveLength(1);
});

test('a branch shows only the boundaries, summaries and relationships that are all in it', () => {
  const id = (title: string, ...attached: Topic[]): Topic => ({ ...t(title, ...attached), id: title });
  const a = {
    ...id('a', id('a0'), id('a1')),
    boundaries: [{ range: '(0,1)' }],
    summaries: [{ range: '(0,1)', topicId: 'inner' }],
  };
  Object.assign(a.children!, { summary: [id('inner')], callout: [id('call')] });
  const rootTopic: Topic = {
    ...id('root', a, id('b')),
    boundaries: [{ range: '(0,0)' }, { range: '(0,1)' }],
    summaries: [{ range: '(0,1)', topicId: 'outer' }],
  };
  rootTopic.children!.summary = [id('outer')];
  const link = (end1Id: string, end2Id: string) => ({ end1Id, end2Id });
  const mixed: Sheet = { rootTopic, relationships: [link('a', 'b'), link('a0', 'inner'), link('call', 'outer')] };
  const scene = buildScene(mixed, measure, 'r.0');
  expect(scene.nodes.map(({ topic }) => topic.title)).toEqual(['a', 'a0', 'a1', 'inner', 'call']);
  expect(scene.groups.map(({ key }) => key).sort()).toEqual(['boundary:r.0:0', 'summary:r.0:0']);
  expect(scene.relationships.map(({ key }) => key)).toEqual(['relationship:1']);
});
