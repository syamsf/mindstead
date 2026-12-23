import { afterEach, describe, expect, test } from 'vitest';
import { addLabels, removeLabel, setTask, toggleMarker } from '../src/edit/content.ts';
import type { Edit, Sheet, Topic } from '../src/index.ts';
import { taskOf, type Task } from '../src/topic/content.ts';
import { topicAt } from '../src/topic/path.ts';
import { deepFreeze } from './helpers.ts';

const DAY = 86_400_000;
const sheetOf = (...attached: Topic[]): Sheet => deepFreeze({ id: 's', rootTopic: { title: 'root', children: { attached } } });
const first = (edit: Edit | null) => topicAt(edit!.sheet, 'r.0')!;
const markers = (topic: Topic) => (topic.markers as { markerId: string }[]).map(({ markerId }) => markerId);
const PROVIDER = 'org.xmind.ui.task';
const withTask = (content: object, ...others: object[]): Topic => ({ title: 'a', extensions: [{ provider: PROVIDER, content }, ...others] as Topic['extensions'] });
const contentOf = (topic: Topic) => topic.extensions?.find(e => e.provider === PROVIDER)?.content as Record<string, unknown>;

describe('labels', () => {
  test('are added trimmed, once, to every topic', () => {
    const sheet = sheetOf({ title: 'a', labels: ['x'] }, { title: 'b' });
    const edit = addLabels(sheet, ['r.0', 'r.1'], [' buy ', '', 'x', 'buy']);
    expect(first(edit).labels).toEqual(['x', 'buy']);
    expect(topicAt(edit!.sheet, 'r.1')!.labels).toEqual(['buy', 'x']);
    expect(edit!.selection).toEqual(['r.0', 'r.1']);
    expect(addLabels(sheet, ['r.0'], ['x', ' '])).toBeNull();
    expect(addLabels(sheet, ['r.9'], ['x'])).toBeNull();
  });

  test('take the field along when the last one goes', () => {
    const sheet = sheetOf({ title: 'a', labels: ['x', 'y'], z: 1 });
    const one = removeLabel(sheet, ['r.0'], 'x');
    expect(first(one)).toEqual({ title: 'a', labels: ['y'], z: 1 });
    expect(first(removeLabel(one!.sheet, ['r.0'], 'y'))).toEqual({ title: 'a', z: 1 });
    expect(removeLabel(sheet, ['r.0'], 'q')).toBeNull();
  });

  test('replace a field that is not a list', () => {
    expect(first(addLabels(sheetOf({ labels: 'x' } as unknown as Topic), ['r.0'], ['y'])).labels).toEqual(['y']);
  });
});

describe('markers', () => {
  const topic = { title: 'a', markers: [{ markerId: 'arrow-down' }, { markerId: 'priority-1', extra: 5 }, { markerId: 'flag-red' }] };

  test('one of a kind takes the place of the other', () => {
    expect(first(toggleMarker(sheetOf(topic), ['r.0'], 'priority-2')).markers).toEqual([
      { markerId: 'arrow-down' },
      { markerId: 'priority-2', extra: 5 },
      { markerId: 'flag-red' },
    ]);
    expect(markers(first(toggleMarker(sheetOf({ markers: [{ markerId: 'flag-pink' }] }), ['r.0'], 'flag-red')))).toEqual(['flag-red']);
  });

  test('arrows and symbols add up', () => {
    expect(markers(first(toggleMarker(sheetOf(topic), ['r.0'], 'arrow-up')))).toEqual(['arrow-down', 'priority-1', 'flag-red', 'arrow-up']);
  });

  test('come off when every topic has them, and otherwise go onto all', () => {
    const sheet = sheetOf({ title: 'a', markers: [{ markerId: 'flag-red' }] }, { title: 'b' });
    const both = toggleMarker(sheet, ['r.0', 'r.1'], 'flag-red')!;
    expect(both.sheet.rootTopic.children!.attached!.map(markers)).toEqual([['flag-red'], ['flag-red']]);
    const none = toggleMarker(both.sheet, ['r.0', 'r.1'], 'flag-red')!;
    expect(none.sheet.rootTopic.children!.attached).toEqual([{ title: 'a' }, { title: 'b' }]);
    expect(toggleMarker(sheet, [], 'flag-red')).toBeNull();
  });

  test('older spellings count as the same marker', () => {
    expect(first(toggleMarker(sheetOf({ title: 'a', markers: [{ markerId: 'week-web' }] }), ['r.0'], 'week-wed'))).toEqual({ title: 'a' });
  });
});

describe('tasks', () => {
  const zone = process.env.TZ;
  afterEach(() => {
    if (zone === undefined) delete process.env.TZ;
    else process.env.TZ = zone;
  });
  const plan = (start: string | null, due: string | null, progress = 0): Task => ({ kind: 'plan', progress, start, due });
  const set = (topic: Topic, task: Task | null) => setTask(sheetOf(topic), ['r.0'], () => task);

  test.each(['Asia/Jakarta', 'America/New_York'])('a plan is written the way XMind does, in %s', name => {
    process.env.TZ = name;
    const topic = first(set({ title: 'a', extensions: [{ provider: PROVIDER, content: { status: 'todo' } }] }, plan('2027-03-12', '2027-03-15', 0.25)));
    expect(contentOf(topic)).toEqual({
      start: new Date(2027, 2, 12).getTime(),
      due: new Date(2027, 2, 15, 23, 59, 59).getTime(),
      duration: 4 * DAY, // also where clocks change in between, as in New York
      progress: 0.25,
    });
    expect(taskOf(topic)).toEqual(plan('2027-03-12', '2027-03-15', 0.25));
  });

  test('a change of progress touches nothing else', () => {
    const content = { priority: 2, due: 1805068800000, duration: DAY, creator: 'x', progress: 0.4, dependencies: [{ id: 'q' }], odd: { a: 1 } };
    const edit = setTask(sheetOf(withTask(content)), ['r.0'], task => ({ ...(task as Extract<Task, { kind: 'plan' }>), progress: 0.5 }));
    expect(contentOf(first(edit))).toEqual({ ...content, progress: 0.5 });
  });

  test('a new date is written in full, and unknown fields survive', () => {
    const edit = set(withTask({ due: 1805068800000, duration: DAY, creator: 'x' }), plan('2027-03-20', '2027-03-21'));
    expect(contentOf(first(edit))).toEqual({
      start: new Date(2027, 2, 20).getTime(),
      due: new Date(2027, 2, 21, 23, 59, 59).getTime(),
      duration: 2 * DAY,
      creator: 'x',
    });
  });

  test('a plan can have only one of the dates, or none', () => {
    const start = new Date(2027, 2, 20).getTime();
    expect(contentOf(first(set({ title: 'a' }, plan('2027-03-20', null))))).toEqual({ start, progress: 0 });
    const undated = first(set(withTask({ start, duration: DAY, progress: 0 }), plan(null, null)));
    expect(contentOf(undated)).toEqual({ progress: 0 });
    expect(taskOf(undated)).toEqual(plan(null, null));
  });

  test('a checkbox has no dates', () => {
    const edit = set(withTask({ start: 1, due: 2, duration: DAY, progress: 0.5, creator: 'x' }), { kind: 'check', isDone: true });
    expect(contentOf(first(edit))).toEqual({ status: 'done', creator: 'x' });
  });

  test('without a task the extension goes, and others stay in order', () => {
    const others = [{ provider: 'one' }, { provider: 'two' }];
    expect(first(set(withTask({ status: 'todo' }, ...others), null)).extensions).toEqual(others);
    expect(first(set(withTask({ status: 'todo' }), null))).toEqual({ title: 'a' });
    expect(set({ title: 'a' }, null)).toBeNull();
  });

  test('the dates never cross', () => {
    const topic = withTask({ start: new Date(2027, 2, 10).getTime(), due: new Date(2027, 2, 12, 23, 59, 59).getTime() });
    expect(taskOf(first(set(topic, plan('2027-03-10', '2027-03-08'))))).toMatchObject({ start: '2027-03-08', due: '2027-03-08' });
    expect(taskOf(first(set(topic, plan('2027-03-15', '2027-03-12'))))).toMatchObject({ start: '2027-03-15', due: '2027-03-15' });
  });

  test('the same task again is no change', () => {
    expect(setTask(sheetOf(withTask({ status: 'todo' })), ['r.0'], task => task && { ...task })).toBeNull();
    expect(setTask(sheetOf(withTask({ due: 1805068800000, duration: DAY })), ['r.0'], task => task && { ...task })).toBeNull();
  });

  test('progress stays between 0 and 1', () => {
    expect(taskOf(first(set({ title: 'a' }, plan(null, null, 7))))).toMatchObject({ progress: 1 });
  });

  test('an extension without usable content becomes a task', () => {
    const odd = { title: 'a', extensions: [null, { provider: PROVIDER, content: 'x', more: 1 }] } as unknown as Topic;
    expect(first(set(odd, { kind: 'check', isDone: false })).extensions).toEqual([null, { provider: PROVIDER, content: { status: 'todo' }, more: 1 }]);
  });
});
