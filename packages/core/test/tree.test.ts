import { expect, test } from 'vitest';
import { openXmind, type Topic } from '../src/index.ts';
import { attached, contentFlags, countDescendants, isFolded } from '../src/topic/tree.ts';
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
  expect(countDescendants({ children: { attached: [{ children: { attached: [{}] } }, {}] } })).toBe(3);
});

test('flags contents that are not drawn yet', () => {
  const sheet = openXmind(fixture('xmind-2026')).sheets[0]!;
  const byTitle = (title: string) => find(sheet.rootTopic, t => t.title === title)!;
  expect(contentFlags(byTitle('note'), sheet)).toEqual(['note']);
  // Labels, markers and tasks are drawn in full.
  expect(contentFlags(byTitle('label'), sheet)).toEqual([]);
  expect(contentFlags(byTitle('marker'), sheet)).toEqual([]);
  expect(contentFlags(byTitle('0.jpeg'), sheet)).toEqual([]); // images are drawn as well
  expect(contentFlags(byTitle('to url'), sheet)).toEqual(['link']);
  expect(contentFlags(byTitle('c'), sheet)).toEqual(['summary']);
  expect(contentFlags(byTitle('</>{}[]*+-'), sheet)).toEqual(['relationship']);
  expect(contentFlags(byTitle('d'), sheet)).toEqual([]);
});

test('flags contents missing from the sample', () => {
  const sheet = { rootTopic: {} };
  const task = { provider: 'org.xmind.ui.task', content: { status: 'todo' } };
  expect(contentFlags({ href: 'xap:resources/a.txt' }, sheet)).toEqual(['attachment']);
  expect(contentFlags({ extensions: [task] }, sheet)).toEqual([]);
  expect(contentFlags({ extensions: [{ provider: 'org.xmind.ui.audionotes' }] }, sheet)).toEqual(['audio']);
  expect(contentFlags({ boundaries: [{ range: 'master' }] }, sheet)).toEqual(['boundary']);
  expect(contentFlags({ children: { callout: [{ title: 'x' }] } }, sheet)).toEqual(['callout']);
  const equation = { extensions: [{ provider: 'org.xmind.ui.mathJax' }] };
  expect(contentFlags(equation, sheet)).toEqual(['equation']); // unless there is a picture of it
  expect(contentFlags({ ...equation, image: { src: 'xap:resources/e.svg', isMathJaxImage: true } }, sheet)).toEqual([]);
});

test('ignores empty and malformed contents', () => {
  const topic = { labels: [], markers: null, notes: {}, href: 5, extensions: [null], boundaries: 'x' } as unknown as Topic;
  expect(contentFlags(topic, { rootTopic: {}, relationships: [null] })).toEqual([]);
});
