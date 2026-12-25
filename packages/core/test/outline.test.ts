import { expect, test } from 'vitest';
import { isWithin, listTopics, openXmind, outlineRows, topicAt, unfoldAll, type Sheet, type Topic } from '../src/index.ts';
import { fixture } from './helpers.ts';

const t = (title: string, ...attached: Topic[]): Topic => ({ id: title, title, ...(attached.length > 0 && { children: { attached } }) });
const rows = (sheet: Sheet, root?: string) => outlineRows(sheet, root).map(({ key, depth }) => [key, depth]);

const garden: Sheet = {
  rootTopic: {
    ...t('garden'),
    children: {
      attached: [{ ...t('beds', t('site')), children: { attached: [t('site')], callout: [t('sunny')] } }, t('tools'), t('later')],
      summary: [t('all of it'), t('nobody refers to it')],
      detached: [t('idea', t('more'))],
    },
    summaries: [{ id: 's', range: '(0,1)', topicId: 'all of it' }],
  },
};

test('lists topics in the order they are read', () => {
  expect(rows(garden)).toEqual([['r', 0], ['r.0', 1], ['r.0.c0', 2], ['r.0.0', 2], ['r.1', 1], ['r.s0', 1], ['r.2', 1], ['r.s1', 1], ['f0', 0], ['f0.0', 1]]);
  expect(outlineRows(garden).map(({ kind }) => kind)).toEqual(['topic', 'topic', 'callout', 'topic', 'topic', 'summary', 'topic', 'topic', 'floating', 'topic']);
  expect(outlineRows(garden).filter(({ canFold }) => canFold).map(({ key }) => key)).toEqual(['r.0', 'f0']);
});

test('hides what is collapsed, but not its callouts', () => {
  const beds = { ...garden.rootTopic.children!.attached![0]!, branch: 'folded' };
  const folded = { rootTopic: { ...garden.rootTopic, children: { ...garden.rootTopic.children, attached: [beds, t('tools')] } } };
  expect(rows(folded).slice(0, 4)).toEqual([['r', 0], ['r.0', 1], ['r.0.c0', 2], ['r.1', 1]]);
  expect(outlineRows(folded)[1]).toMatchObject({ hiddenCount: 1, canFold: true });
});

test('one branch is shown alone, and is open', () => {
  const beds = { ...garden.rootTopic.children!.attached![0]!, branch: 'folded' };
  const folded = { rootTopic: { ...garden.rootTopic, children: { ...garden.rootTopic.children, attached: [beds, t('tools')] } } };
  for (const sheet of [garden, folded]) {
    expect(rows(sheet, 'r.0')).toEqual([['r.0', 0], ['r.0.c0', 1], ['r.0.0', 1]]);
    expect(outlineRows(sheet, 'r.0')[0]).toMatchObject({ hiddenCount: 0, canFold: false });
  }
  expect(rows(garden, 'f0')).toEqual([['f0', 0], ['f0.0', 1]]);
  expect(rows(garden, 'r.9')).toEqual([]);
});

test('skips what is no topic, and keeps the positions of the others', () => {
  const odd = { rootTopic: { title: 'r', children: { attached: [null, t('a'), 'text', t('b')], detached: [7, t('f')] } } } as unknown as Sheet;
  expect(rows(odd)).toEqual([['r', 0], ['r.1', 1], ['r.3', 1], ['f1', 0]]);
});

test('a summary is listed even if the last of its topics is no topic', () => {
  const odd = { rootTopic: { title: 'r', children: { attached: [t('a'), null, t('b')], summary: [t('s')] }, summaries: [{ range: '(0,1)', topicId: 's' }] } } as unknown as Sheet;
  expect(rows(odd)).toEqual([['r', 0], ['r.0', 1], ['r.s0', 1], ['r.2', 1]]);
});

test('a very deep map is listed quickly', () => {
  let topic = t('end');
  for (let i = 0; i < 5_000; i++) topic = { title: String(i), children: { attached: [topic] } };
  const start = performance.now();
  expect(outlineRows({ rootTopic: topic })).toHaveLength(5_001);
  expect(performance.now() - start).toBeLessThan(1_000);
});

test.each(['xmind-2026', 'xmind-zen'])('has every topic of %s once', name => {
  const { sheets } = openXmind(fixture(name));
  for (const sheet of sheets) {
    const open = ['r', ...listTopics({ sheets: [sheet], entries: {} }).flatMap(({ key }) => (/^f\d+$/.test(key) ? [key] : []))].reduce(unfoldAll, sheet);
    const listed = listTopics({ sheets: [open], entries: {} });
    const outline = outlineRows(open);
    expect(outline.map(({ key }) => key).sort()).toEqual(listed.map(({ key }) => key).sort());
    for (const { key, topic } of outline) expect(topicAt(open, key)).toBe(topic);
    // Whatever is beneath a topic comes right after it.
    for (const [i, { key }] of outline.entries()) {
      const count = outline.filter(other => isWithin(other.key, key)).length;
      expect(outline.slice(i, i + count).every(other => isWithin(other.key, key)) || key === 'r').toBe(true);
    }
  }
});
