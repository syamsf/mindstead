import { expect, test } from 'vitest';
import { buildScene, highlight, traitsOn, type MeasureText, type Sheet, type Topic, type Trait } from '../src/index.ts';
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
