import { expect, test } from 'vitest';
import { buildScene, openXmind, type MeasureText, type Sheet, type Topic } from '../src/index.ts';
import { neighbor, type Direction } from '../src/layout/navigate.ts';
import { fixture } from './helpers.ts';

const measure: MeasureText = (text, font) => [...text].length * font.size * 0.6;
const t = (title: string, ...attached: Topic[]): Topic => ({ title, children: { attached } });
const sceneOf = (rootTopic: Topic) => buildScene({ rootTopic }, measure);

// Right, top to bottom: a(a0 a1), b(b0). Left, top to bottom: d, c(c0).
const clockwise = sceneOf({
  ...t('root', t('a', t('a0'), t('a1')), t('b', t('b0')), t('c', t('c0'), t('c1')), t('d')),
  structureClass: 'org.xmind.ui.map.clockwise',
});
const titleOf = (scene: typeof clockwise, key: string | null) => scene.nodes.find(n => n.key === key)?.topic.title ?? null;
const go = (scene: typeof clockwise, from: string, direction: Direction) =>
  titleOf(scene, neighbor(scene, scene.nodes.find(n => n.topic.title === from)!.key, direction));

test('left and right follow the branches', () => {
  expect(go(clockwise, 'a0', 'left')).toBe('a');
  expect(go(clockwise, 'a', 'left')).toBe('root');
  expect(go(clockwise, 'b', 'right')).toBe('b0');
  expect(['a0', 'a1']).toContain(go(clockwise, 'a', 'right'));
  expect(go(clockwise, 'c0', 'right')).toBe('c');
  expect(go(clockwise, 'c', 'right')).toBe('root');
  expect(['c0', 'c1']).toContain(go(clockwise, 'c', 'left'));
  expect(['a', 'b']).toContain(go(clockwise, 'root', 'right'));
  expect(['c', 'd']).toContain(go(clockwise, 'root', 'left'));
});

test('up and down move through a column, across parents', () => {
  expect(go(clockwise, 'a', 'down')).toBe('b');
  expect(go(clockwise, 'a1', 'down')).toBe('b0');
  expect(go(clockwise, 'b0', 'up')).toBe('a1');
  expect(go(clockwise, 'd', 'down')).toBe('c');
  expect(go(clockwise, 'c', 'up')).toBe('d');
});

test('collapsed topics are not entered', () => {
  const scene = sceneOf(t('root', { ...t('a', t('hidden')), branch: 'folded' }));
  expect(go(scene, 'a', 'right')).toBeNull();
});

test('floating topics are reached by where they are', () => {
  const scene = sceneOf({ title: 'root', children: { detached: [{ title: 'below', position: { x: 0, y: 200 } }, { title: 'aside', position: { x: 600, y: 200 } }] } });
  expect(go(scene, 'root', 'down')).toBe('below');
  expect(go(scene, 'below', 'right')).toBe('aside');
  expect(go(scene, 'aside', 'left')).toBe('below');
  expect(go(scene, 'below', 'up')).toBe('root');
  expect(go(scene, 'root', 'up')).toBeNull();
});

test('every arrow from every topic leads to a topic or nowhere', () => {
  for (const name of ['xmind-2026', 'xmind-zen']) {
    for (const sheet of openXmind(fixture(name)).sheets as Sheet[]) {
      const scene = buildScene(sheet, measure);
      const keys = new Set(scene.nodes.map(n => n.key));
      for (const key of keys) {
        for (const direction of ['up', 'down', 'left', 'right'] as const) {
          const next = neighbor(scene, key, direction);
          expect(next === null || (keys.has(next) && next !== key)).toBe(true);
        }
      }
    }
  }
  expect(neighbor(clockwise, 'r.99', 'up')).toBeNull();
});
