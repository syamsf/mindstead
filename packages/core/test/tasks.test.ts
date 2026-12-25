import { strFromU8, unzipSync } from 'fflate';
import { expect, test } from 'vitest';
import { changeTask, doneTask, openTasks, openXmind, saveXmind, taskContentOf, topicAt, type Topic, type Workbook } from '../src/index.ts';
import { buildXmind, deepFreeze } from './helpers.ts';

const task = (content: object, provider = 'org.xmind.ui.task') => ({ extensions: [{ provider, content }] });
const t = (title: string, more: Topic = {}, ...attached: Topic[]): Topic => ({ title, ...more, ...(attached.length > 0 && { children: { attached } }) });
const book = (...roots: Topic[]): Workbook => deepFreeze({ sheets: roots.map(rootTopic => ({ title: 'S', rootTopic })), entries: {} });
const [START, DUE] = [Date.UTC(2027, 2, 14, 17), Date.UTC(2027, 2, 16, 17)];

test('open tasks are those that are not done, wherever they are', () => {
  const root = t(
    'root',
    { id: 'r', ...task({ status: 'todo' }) },
    t('folded', { id: 'f', branch: 'folded' }, t('plan', { id: 'p', ...task({ start: START, due: DUE, progress: 0.4, by: 'me' }) })),
    t('done', task({ status: 'done' })),
    t('all of it', task({ due: DUE, progress: 1 })),
    t('no progress', task({ due: DUE, duration: 86_400_000 })),
    t('something else', task({ status: 'todo' }, 'other')),
    t('nothing', task({})),
    t('strange', task({ status: 5, due: 'soon', progress: null })),
  );
  root.children!.summary = [t('sum', task({ progress: 0 }))];
  expect(openTasks(book(root, t('two', {}, t('there', task({ status: 'todo' })))))).toEqual([
    { sheetIndex: 0, key: 'r', name: 'r', title: 'root', above: [], task: { status: 'todo' } },
    { sheetIndex: 0, key: 'r.0.0', name: 'p', title: 'plan', above: ['root', 'folded'], task: { start: START, due: DUE, progress: 0.4 } },
    { sheetIndex: 0, key: 'r.3', name: 'r.3', title: 'no progress', above: ['root'], task: { due: DUE, duration: 86_400_000 } },
    { sheetIndex: 0, key: 'r.s0', name: 'r.s0', title: 'sum', above: ['root'], task: { progress: 0 } },
    { sheetIndex: 1, key: 'r.0', name: 'r.0', title: 'there', above: ['two'], task: { status: 'todo' } },
  ]);
});

test.each<[string, object, object]>([
  ['a checkbox', { status: 'todo', by: 'me' }, { status: 'done', by: 'me' }],
  ['a plan', { by: 'me', progress: 0.25, due: DUE, start: START }, { by: 'me', progress: 1, due: DUE, start: START }],
  ['a plan without progress', { start: START, status: null, by: 'me' }, { start: START, status: null, by: 'me', progress: 1 }],
  ['a plan with a status', { status: 'todo', due: DUE }, { status: 'todo', due: DUE, progress: 1 }],
])('ticking %s and taking it back leaves the file as it was', (_, before, after) => {
  const bytes = buildXmind([{ title: 'S', rootTopic: t('root', {}, t('a', { extensions: [{ provider: 'other' }, { more: 1, provider: 'org.xmind.ui.task', content: before }], z: 1 } as Topic)) }]);
  const content = (workbook: Workbook) => strFromU8(unzipSync(saveXmind(workbook))['content.json']!);
  const workbook = openXmind(bytes);
  const [sheet] = workbook.sheets;
  const from = taskContentOf(topicAt(sheet!, 'r.0')!)!;
  const to = doneTask(from);
  const ticked = changeTask(sheet!, 'r.0', 'a', from, to)!;
  expect(topicAt(ticked.sheet, 'r.0')!.extensions![1]!.content).toEqual(after);
  expect(openTasks({ sheets: [ticked.sheet], entries: {} })).toEqual([]);
  const back = changeTask(ticked.sheet, 'r.0', 'a', to, from)!;
  expect(content({ ...workbook, sheets: [back.sheet] })).toBe(content(workbook));
});

test('a topic that is not what it was is left alone', () => {
  const from = { due: DUE, progress: 0.5 };
  const change = (topic: Topic, key = 'r.0') => changeTask(book(t('root', {}, topic)).sheets[0]!, key, 'a', from, { ...from, progress: 1 });
  expect(change(t('a', task(from)))).not.toBeNull();
  expect(change(t('b', task(from)))).toBeNull();
  expect(change(t('a', task({ due: DUE + 1, progress: 0.5 })))).toBeNull();
  expect(change(t('a', task({ due: DUE, progress: 0.6 })))).toBeNull();
  expect(change(t('a', task({ ...from, start: START })))).toBeNull();
  expect(change(t('a'))).toBeNull();
  expect(change(t('a', task(from)), 'r.1')).toBeNull();
});
