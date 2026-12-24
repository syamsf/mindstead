import { expect, test } from 'vitest';
import { buildScene, FADED, highlight, traitsOn, type Drawn, type MeasureText, type Sheet, type Topic, type Trait } from '../src/index.ts';
import { drawScene } from '../src/scene/draw.ts';
import { deepFreeze } from './helpers.ts';

const measure: MeasureText = (text, font) => [...text].length * font.size * 0.6;
const t = (title: string, more: Partial<Topic> = {}, ...attached: Topic[]): Topic => ({
  title,
  ...more,
  ...(attached.length > 0 && { children: { attached } }),
});
const task = (content: object): Partial<Topic> => ({ extensions: [{ provider: 'org.xmind.ui.task', content }] });
const markers = (...ids: string[]): Partial<Topic> => ({ markers: ids.map(markerId => ({ markerId })) });
const sheetOf = (...topics: Topic[]): Sheet => deepFreeze({ rootTopic: t('root', {}, ...topics) });
const namesOf = (sheet: Sheet, traits: Trait[]) => {
  const scene = buildScene(sheet, measure);
  const found = highlight(scene, traits)!;
  const titles = (keys: Set<string>) => scene.nodes.filter(node => keys.has(node.key)).map(node => node.topic.title);
  return { faded: titles(found.faded), holding: titles(found.holding) };
};

test('lists what the topics of a sheet have: tasks, markers in the order of the picker, labels by name', () => {
  const sheet = sheetOf(
    t('a', { labels: ['survey', 'Buy'], ...markers('flag-red', 'priority-2') }),
    t('b', { labels: ['buy'], ...task({ status: 'done' }) }),
    t('c', { branch: 'folded' }, t('hidden', { labels: ['survey'], ...task({ status: 'todo' }), ...markers('priority-1', 'my-own', 'priority-2') })),
  );
  expect(traitsOn(sheet)).toEqual([
    { trait: 'task:todo', count: 1 },
    { trait: 'task:done', count: 1 },
    { trait: 'marker:priority-1', count: 1 },
    { trait: 'marker:priority-2', count: 2 },
    { trait: 'marker:flag-red', count: 1 },
    { trait: 'marker:my-own', count: 1 },
    { trait: 'label:buy', count: 1 },
    { trait: 'label:Buy', count: 1 },
    { trait: 'label:survey', count: 2 },
  ]);
  expect(traitsOn(sheetOf(t('a')))).toEqual([]);
});

test('floating topics count too', () => {
  const sheet: Sheet = { rootTopic: { title: 'root', children: { detached: [t('f', { labels: ['x'] })] } } };
  expect(traitsOn(sheet)).toEqual([{ trait: 'label:x', count: 1 }]);
});

test('a planned task is to do at 0%, done at 100%, and doing in between', () => {
  const planned = (progress: number) => t('a', task({ start: 1_800_000_000_000, progress }));
  const traitOf = (topic: Topic) => traitsOn(sheetOf(topic)).map(({ trait }) => trait);
  expect(traitOf(planned(0))).toEqual(['task:todo']);
  expect(traitOf(planned(0.01))).toEqual(['task:doing']);
  expect(traitOf(planned(0.99))).toEqual(['task:doing']);
  expect(traitOf(planned(1))).toEqual(['task:done']);
});

test('one marker with two names in files is one trait', () => {
  const sheet = sheetOf(t('a', markers('week-web')), t('b', markers('week-wed')));
  expect(traitsOn(sheet)).toEqual([{ trait: 'marker:week-wed', count: 2 }]);
  expect(namesOf(sheet, ['marker:week-wed']).faded).toEqual(['root']);
});

test('two traits fade only the topics that have neither', () => {
  const sheet = sheetOf(t('a', { labels: ['x'] }), t('b', markers('star-red')), t('c'), t('d', { labels: ['x', 'y'] }));
  expect(namesOf(sheet, ['label:x', 'marker:star-red']).faded).toEqual(['root', 'c']);
  expect(highlight(buildScene(sheet, measure), [])).toBeNull();
});

test('labels are never mistaken for anything else', () => {
  const sheet = sheetOf(t('a', { labels: ['task:done', 'constructor'] }), t('b', task({ status: 'done' })));
  expect(namesOf(sheet, ['task:done']).faded).toEqual(['root', 'a']);
  expect(namesOf(sheet, ['label:task:done']).faded).toEqual(['root', 'b']);
  expect(namesOf(sheet, ['label:constructor']).faded).toEqual(['root', 'b']);
  expect(namesOf(sheet, ['label:toString']).faded).toEqual(['root', 'a', 'b']);
});

test('a collapsed topic tells whether there is a match beneath it', () => {
  const x = { labels: ['x'] };
  const sheet = sheetOf(
    t('with', { branch: 'folded' }, t('between', {}, t('deep', x))),
    t('both', { branch: 'folded', ...x }, t('one', x)),
    t('itself', { branch: 'folded', ...x }, t('two')),
    t('without', { branch: 'folded' }, t('three')),
    t('open', {}, t('four', x)),
  );
  expect(namesOf(sheet, ['label:x'])).toEqual({ faded: ['root', 'with', 'without', 'open'], holding: ['with', 'both'] });
});

/** `p` has the topics a, b and c, a summary of a and b, a boundary around b and c, and a callout. */
const grouped = (more: Record<string, Partial<Topic>> = {}): Sheet => {
  const topic = (id: string, ...attached: Topic[]) => t(id, { id, ...more[id] }, ...attached);
  const p = {
    ...topic('p', topic('a'), topic('b'), topic('c', topic('c0'))),
    boundaries: [{ range: '(1,2)', title: 'Box' }],
    summaries: [{ range: '(0,1)', topicId: 'sum' }],
  };
  Object.assign(p.children!, { summary: [topic('sum')], callout: [topic('call')] });
  return deepFreeze({
    rootTopic: { ...t('root', {}, p, topic('q')), structureClass: 'org.xmind.ui.logic.right' },
    relationships: [{ end1Id: 'q', end2Id: 'a' }, { end1Id: 'a', end2Id: 'b' }],
  });
};
const x: Partial<Topic> = { labels: ['x'] };
const fadedParts = (sheet: Sheet) => [...highlight(buildScene(sheet, measure), ['label:x'])!.faded].filter(key => key.includes(':')).sort();

test('summary topics and callouts are found too', () => {
  const sheet = grouped({ sum: markers('star-red'), call: task({ status: 'done' }) });
  expect(traitsOn(sheet).map(({ trait }) => trait)).toEqual(['task:done', 'marker:star-red']);
  expect(namesOf(sheet, ['marker:star-red']).faded).not.toContain('sum');
  expect(namesOf(sheet, ['task:done']).faded).toEqual(expect.arrayContaining(['p', 'sum']));
  expect(namesOf(sheet, ['task:done']).faded).not.toContain('call');
});

test('a group fades when all its topics do, a relationship when either end does', () => {
  const all = ['boundary:r.0:0', 'relationship:0', 'relationship:1', 'summary:r.0:0'];
  const without = (...keys: string[]) => all.filter(key => !keys.includes(key));
  expect(fadedParts(grouped({ q: x }))).toEqual(all);
  expect(fadedParts(grouped({ a: x }))).toEqual(without('summary:r.0:0'));
  expect(fadedParts(grouped({ a: x, b: x }))).toEqual(without('boundary:r.0:0', 'summary:r.0:0', 'relationship:1'));
  expect(fadedParts(grouped({ c0: x }))).toEqual(without('boundary:r.0:0'));
  expect(fadedParts(grouped({ sum: x }))).toEqual(without('summary:r.0:0'));
  expect(fadedParts(grouped({ p: x }))).toEqual(all);
});

test('a boundary around a topic with everything beneath it fades with all of them', () => {
  const sheet = (more: Partial<Topic>): Sheet => ({ rootTopic: t('root', {}, { ...t('p', {}, t('a', more)), boundaries: [{ range: 'master' }] }) });
  expect(fadedParts(sheet({}))).toEqual(['boundary:r.0:0']);
  expect(fadedParts(sheet(x))).toEqual([]);
});

test('a relationship that ends on a boundary fades with it', () => {
  const sheet = (more: Record<string, Partial<Topic>>) => {
    const { rootTopic } = structuredClone(grouped(more));
    (rootTopic.children!.attached![0]!.boundaries as Topic[])[0]!.id = 'box';
    return { rootTopic, relationships: [{ end1Id: 'q', end2Id: 'box' }] };
  };
  expect(fadedParts(sheet({ q: x }))).toContain('relationship:0');
  expect(fadedParts(sheet({ q: x, c: x }))).not.toContain('relationship:0');
});

test('faded groups and relationships are drawn faded', () => {
  const scene = buildScene(grouped({ a: x, b: x }), measure);
  const fadedShapes = (traits: Trait[]) => drawScene(scene, highlight(scene, traits)).filter(({ attributes }) => attributes.opacity === FADED);
  const textIn = (shapes: Drawn[]) => JSON.stringify(shapes);
  expect(textIn(fadedShapes(['label:x']))).not.toContain('Box');
  expect(textIn(fadedShapes(['label:other']))).toContain('Box');
  const lineOf = (index: number) => scene.relationships[index]!.d;
  expect(textIn(fadedShapes(['label:x']))).toContain(lineOf(0));
  expect(textIn(fadedShapes(['label:x']))).not.toContain(lineOf(1));
});
