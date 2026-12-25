import { expect, test } from 'vitest';
import { buildScene, coverScene, isWithin, labelsOf, listTopics, markersOf, openXmind, plainNote, sceneSvg, titleOf, unfoldAll, type MeasureText, type Sheet, type Topic } from '../src/index.ts';
import { deepFreeze, fixture } from './helpers.ts';

const measure: MeasureText = (text, font) => [...text].length * font.size * 0.6;
const DAY = 86_400_000;
const task = (content: object) => ({ provider: 'org.xmind.ui.task', content });
const t = (title: string, more: Topic = {}, ...attached: Topic[]): Topic => ({ title, ...more, ...(attached.length > 0 && { children: { attached } }) });

/** Every kind of content, always on a topic beneath the center. */
const EVERYTHING = {
  title: 'S',
  relationships: [{ id: 'line', end1Id: 'one', end2Id: 'two', title: 'secret line' }],
  rootTopic: {
    title: 'Center',
    children: {
      attached: [
        t('secret one', { id: 'one', labels: ['secret label'], markers: [{ markerId: 'priority-1' }], notes: { plain: { content: 'secret note' } }, notesDisplay: 'block', href: 'https://secret.example/' } as Topic, t('secret three')),
        t('secret two', { id: 'two', image: { src: 'xap:resources/secret.png', width: 50, height: 40 }, extensions: [task({ start: Date.UTC(2031, 4, 5, 12), due: Date.UTC(2031, 4, 5, 12) + 3 * DAY, progress: 0.37 })] }),
        t('secret four', { href: 'xap:resources/secret.pdf', extensions: [task({ status: 'done' })], notes: { plain: { content: 'hidden secret' } } }),
        t('secret five', { attributedTitle: [{ text: 'secret ' }, { text: 'five', 'fo:color': '#ff0000' }], branch: 'folded' } as Topic, t('secret six')),
        t('open', { id: 'open' }, t('secret seven')),
      ],
      callout: [t('secret callout')],
      summary: [t('secret sum', { id: 'sum' })],
    },
    boundaries: [{ id: 'b', range: '(0,1)', title: 'secret group' }],
    summaries: [{ id: 's', range: '(2,3)', topicId: 'sum' }],
  },
} as unknown as Sheet;

/** Every text anywhere in a value, without the names of fields. */
const textsIn = (value: unknown): string[] => (typeof value === 'string' ? [value] : typeof value === 'object' && value !== null ? Object.values(value).flatMap(textsIn) : []);

const allBut = (sheet: Sheet, ...open: string[]) => new Set(buildScene(sheet, measure).nodes.map(({ key }) => key).filter(key => !open.includes(key)));

test('covered topics keep their place and say nothing about what they hold', () => {
  const sheet = deepFreeze(EVERYTHING);
  const scene = deepFreeze(buildScene(sheet, measure));
  const covered = coverScene(scene, allBut(sheet, 'r', 'r.4'), true);
  expect(covered.nodes.map(({ key, box }) => [key, box])).toEqual(scene.nodes.map(({ key, box }) => [key, box]));
  expect([covered.edges, covered.bounds, covered.root]).toEqual([scene.edges, scene.bounds, scene.root]);
  expect(covered.groups.map(({ rect, title, text }) => [rect, title, text])).toEqual(scene.groups.map(({ rect }) => [rect, null, '']));
  for (const text of [JSON.stringify(covered), sceneSvg(covered).svg]) {
    expect(text).toContain('Center');
    expect(text).toContain('open');
    expect(text).not.toMatch(/secret|2031|May|37%|priority|#ff0000/);
  }
});

test('without covered topics everything is there, and the titles of groups too once they may be seen', () => {
  const scene = buildScene(EVERYTHING, measure);
  expect(sceneSvg(coverScene(scene, new Set(), false)).svg).toBe(sceneSvg(scene).svg);
  const { groups, relationships } = coverScene(scene, new Set(['r.0']), false);
  expect([groups, relationships]).toEqual([scene.groups, scene.relationships]);
});

test.each(['xmind-2026', 'xmind-zen'])('nothing of %s can be read while it is covered', name => {
  for (const sheet of openXmind(fixture(name)).sheets) {
    const scene = buildScene(sheet, measure);
    const { nodes: [center] } = scene;
    const own = JSON.stringify({ ...center!.topic, children: undefined });
    const covered = coverScene(scene, allBut(sheet, 'r'), true);
    const text = textsIn(covered).join('\n') + sceneSvg(covered).svg;
    for (const { key, topic } of listTopics({ sheets: [sheet], entries: {} })) {
      if (key === 'r') continue;
      const contents = [titleOf(topic), ...labelsOf(topic), ...markersOf(topic), plainNote(topic), String(topic.href ?? '')].filter(each => each.trim().length > 4 && !own.includes(each));
      for (const each of contents) expect(text).not.toContain(each);
    }
    expect(covered.nodes.map(({ box }) => box)).toEqual(scene.nodes.map(({ box }) => box));
  }
});

test('expanding everything beneath a topic changes nothing else', () => {
  const folded = (title: string, ...attached: Topic[]): Topic => ({ ...t(title, { id: title }, ...attached), branch: 'folded' });
  const sheet = deepFreeze<Sheet>({ rootTopic: t('root', {}, folded('a', folded('b', t('c')), t('d')), folded('e', t('f'))) });
  const open = unfoldAll(sheet, 'r.0');
  expect(open.rootTopic).toEqual(t('root', {}, t('a', { id: 'a' }, t('b', { id: 'b' }, t('c')), t('d')), folded('e', t('f'))));
  expect(unfoldAll(open, 'r.0')).toBe(open);
  expect(buildScene(unfoldAll(sheet, 'r'), measure).nodes.every(({ hiddenCount }) => hiddenCount === 0)).toBe(true);
  expect(buildScene(open, measure).nodes.filter(({ key }) => isWithin(key, 'r.0'))).toHaveLength(4);
});
