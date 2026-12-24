import { expect, test } from 'vitest';
import { openXmind, type Topic } from '../src/index.ts';
import { attached, contentFlags, countHidden, isFolded } from '../src/topic/tree.ts';
import { styledTopics } from '../src/style/tree.ts';
import { listTopics } from '../src/topic/links.ts';
import { fixture } from './helpers.ts';

function find(topic: Topic, matches: (t: Topic) => boolean): Topic | undefined {
  if (matches(topic)) return topic;
  for (const child of attached(topic)) {
    const found = find(child, matches);
    if (found) return found;
  }
  return undefined;
}

test('reads children whatever their form', () => {
  expect(attached({ children: null })).toEqual([]);
  expect(attached({})).toEqual([]);
  expect(attached({ children: { attached: [null, { title: 'a' }] as unknown as Topic[] } })).toEqual([{ title: 'a' }]);
});

test('knows which topics are collapsed', () => {
  expect(isFolded({ branch: 'folded', children: { attached: [{}] } })).toBe(true);
  expect(isFolded({ branch: 'folded' })).toBe(false);
  expect(isFolded({ children: { attached: [{}] } })).toBe(false);
});

test('counts everything beneath a topic', () => {
  expect(countHidden({ children: { attached: [{ children: { attached: [{}] } }, {}] } })).toBe(3);
});

test('flags contents that are not drawn yet', () => {
  const sheet = openXmind(fixture('xmind-2026')).sheets[0]!;
  const byTitle = (title: string) => find(sheet.rootTopic, t => t.title === title)!;
  expect(contentFlags(byTitle('note'))).toEqual(['note']);
  // Labels, markers and tasks are drawn in full.
  expect(contentFlags(byTitle('label'))).toEqual([]);
  expect(contentFlags(byTitle('marker'))).toEqual([]);
  expect(contentFlags(byTitle('0.jpeg'))).toEqual([]); // images are drawn as well
  expect(contentFlags(byTitle('to url'))).toEqual(['link']);
  expect(contentFlags(byTitle('c'))).toEqual([]); // its summary is drawn
  expect(contentFlags(byTitle('</>{}[]*+-'))).toEqual([]); // the other end is shown
  expect(contentFlags(byTitle('d'), true)).toEqual(['relationship']);
  expect(contentFlags(byTitle('d'))).toEqual([]);
});

test('flags contents missing from the sample', () => {
  const task = { provider: 'org.xmind.ui.task', content: { status: 'todo' } };
  expect(contentFlags({ href: 'xap:resources/a.txt' })).toEqual(['attachment']);
  expect(contentFlags({ extensions: [task] })).toEqual([]);
  expect(contentFlags({ extensions: [{ provider: 'org.xmind.ui.audionotes' }] })).toEqual(['audio']);
  expect(contentFlags({ boundaries: [{ range: 'master' }] })).toEqual([]);
  expect(contentFlags({ children: { callout: [{ title: 'x' }] } })).toEqual([]);
  const equation = { extensions: [{ provider: 'org.xmind.ui.mathJax', content: { content: 'x' } }] };
  expect(contentFlags(equation)).toEqual([]); // its picture is drawn, or else its text
});

test('ignores empty and malformed contents', () => {
  const topic = { labels: [], markers: null, notes: {}, href: 5, extensions: [null], boundaries: 'x' } as unknown as Topic;
  expect(contentFlags(topic)).toEqual([]);
});

test('a chain of 5,000 topics is counted, listed and styled', () => {
  let topic: Topic = { id: 'last', title: 'last' };
  for (let i = 0; i < 5_000; i++) topic = { title: String(i), children: { attached: [topic] } };
  expect(countHidden(topic)).toBe(5_000);
  expect(styledTopics({ rootTopic: topic })).toHaveLength(5_001);
  expect(listTopics({ sheets: [{ rootTopic: topic }], entries: {} }).at(-1)).toMatchObject({ id: 'last', parent: '0' });
});
