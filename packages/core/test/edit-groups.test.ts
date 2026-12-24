import * as fc from 'fast-check';
import { expect, test } from 'vitest';
import {
  addBoundary,
  addChild,
  addLabels,
  addParent,
  addSibling,
  addSummary,
  allTopics,
  buildScene,
  copyTopics,
  deleteTopics,
  dropAt,
  linkToTopic,
  listTopics,
  moveTopics,
  partOf,
  pasteTopics,
  record,
  removeEquation,
  removeImage,
  removeLabel,
  removePart,
  resetStyle,
  setBracketStyle,
  setBranchColor,
  setFolded,
  setImageWidth,
  setLink,
  setNote,
  setPartStyle,
  setPartTitle,
  setTask,
  setTitle,
  setTopicStyle,
  shiftTopic,
  startHistory,
  toggleMarker,
  topicAt,
  undo,
  unfoldTo,
  withEdit,
  type Edit,
  type MeasureText,
  type Sheet,
  type Topic,
  type Workbook,
} from '../src/index.ts';
import { rangeIn } from '../src/topic/groups.ts';
import { deepFreeze } from './helpers.ts';

const measure: MeasureText = (text, font) => [...text].length * font.size * 0.6;
const t = (title: string, ...attached: Topic[]): Topic => ({ id: title, title, ...(attached.length > 0 && { children: { attached } }) });
const sheet: Sheet = deepFreeze({
  rootTopic: {
    ...t('root', t('a', t('a0'), t('a1')), t('b', t('b0'), t('b1')), t('c'), t('d')),
    children: { attached: [t('a', t('a0'), t('a1')), t('b', t('b0'), t('b1')), t('c'), t('d')], detached: [{ ...t('f'), position: { x: 1, y: 2 } }] },
  },
});
/** 'a' and 'b' with a boundary and a summary, which has a subtopic. There is a callout on 'c'. */
const grouped: Sheet = deepFreeze({
  rootTopic: {
    ...t('root'),
    boundaries: [{ id: 'box', range: '(0,1)', title: 'Box' }],
    summaries: [{ id: 'sum!', range: '(0,1)', topicId: 'sum' }],
    children: {
      attached: [t('a'), t('b'), { ...t('c'), children: { callout: [t('call', t('call0'))] } }],
      summary: [t('sum', t('sum0'), t('sum1'))],
    },
  },
  relationships: [
    { id: 'r0', end1Id: 'box', end2Id: 'c', title: 'why' },
    { id: 'r1', end1Id: 'a', end2Id: 'c' },
  ],
});
const lists = (edit: Edit | null, key = 'r') => topicAt(edit!.sheet, key) as Topic & { boundaries?: Record<string, unknown>[]; summaries?: Record<string, unknown>[] };
const ranges = (list: Record<string, unknown>[] | undefined) => list?.map(({ range }) => range);
const outline = (topic: Topic): string => {
  const { attached = [], summary = [], callout = [] } = (topic.children ?? {}) as Record<string, Topic[]>;
  const all = [...attached.map(outline), ...summary.map(each => `}${outline(each)}`), ...callout.map(each => `^${outline(each)}`)];
  return `${topic.title}${all.length > 0 ? `(${all.join(' ')})` : ''}`;
};

test('keys of parts', () => {
  expect(partOf('boundary:r.0.s1:12')).toEqual({ kind: 'boundary', topic: 'r.0.s1', index: 12 });
  expect(partOf('boundary:f3:0')).toEqual({ kind: 'boundary', topic: 'f3', index: 0 });
  expect(partOf('relationship:2')).toEqual({ kind: 'relationship', index: 2 });
  for (const other of ['r', 'r.0', 'boundary:r.0', 'boundary:x:1', 'relationship:', 'summary:r:0', '']) expect(partOf(other)).toBeNull();
});

test('a boundary for each run of topics', () => {
  const edit = addBoundary(sheet, ['r.3', 'r.0', 'r.1']);
  expect(lists(edit).boundaries).toEqual([
    { id: expect.any(String), range: '(0,1)' },
    { id: expect.any(String), range: '(3,3)' },
  ]);
  expect(edit!.selection).toEqual(['boundary:r:1']);
  expect(addBoundary(edit!.sheet, ['r.0', 'r.1'])).toBeNull();
  const more = addBoundary(edit!.sheet, ['r.1', 'r.2', 'r.3', 'r.0']);
  expect(ranges(lists(more).boundaries)).toEqual(['(0,1)', '(3,3)', '(0,3)']);
});

test('a boundary for each parent, and around whole branches', () => {
  const edit = addBoundary(sheet, ['r.0.1', 'r.1.0', 'r.1.1', 'r.2']);
  expect([ranges(lists(edit).boundaries), ranges(lists(edit, 'r.0').boundaries), ranges(lists(edit, 'r.1').boundaries)]).toEqual([['(2,2)'], ['(1,1)'], ['(0,1)']]);
  expect(ranges(lists(addBoundary(sheet, ['r.0.1', 'r.0'])).boundaries)).toEqual(['(0,0)']); // the outer one is enough
  const whole = addBoundary(sheet, ['r', 'f0', 'r.1']);
  expect([ranges(lists(whole).boundaries), ranges(lists(whole, 'f0').boundaries)]).toEqual([['master'], ['master']]);
  expect(addBoundary(whole!.sheet, ['r'])).toBeNull();
  expect(ranges(lists(addBoundary(grouped, ['r.s0']), 'r.s0').boundaries)).toEqual(['master']);
  for (const none of [[], ['r.9'], ['boundary:r:0']]) expect(addBoundary(sheet, none)).toBeNull();
});

test('a summary for each run of topics', () => {
  const edit = addSummary(sheet, ['r.0', 'r.1', 'r.3']);
  const { summaries, children } = lists(edit);
  const topics = children!.summary as Topic[];
  expect(topics).toEqual([{ id: expect.any(String), title: 'Summary' }, { id: expect.any(String), title: 'Summary' }]);
  expect(summaries).toEqual([
    { id: expect.any(String), range: '(0,1)', topicId: topics[0]!.id },
    { id: expect.any(String), range: '(3,3)', topicId: topics[1]!.id },
  ]);
  expect(edit!.selection).toEqual(['r.s0', 'r.s1']);
  expect(addSummary(edit!.sheet, ['r.1', 'r.0'])).toBeNull();
  expect(addSummary(grouped, ['r.2'])!.selection).toEqual(['r.s1']);
  for (const none of [['r'], ['f0'], [], ['r.9'], ['relationship:0']]) expect(addSummary(sheet, none)).toBeNull();
  expect(addSummary(grouped, ['r.s0', 'r.2.c0'])).toBeNull();
});

test('the title of a part', () => {
  expect(lists(setPartTitle(sheetWith('Box'), 'boundary:r:0', 'New\r\n  name ')).boundaries![0]).toMatchObject({ title: 'New name' });
  expect(lists(setPartTitle(sheetWith('Box'), 'boundary:r:0', ' ')).boundaries![0]).not.toHaveProperty('title');
  expect(setPartTitle(sheetWith('Box'), 'boundary:r:0', 'Box')).toBeNull();
  expect(setPartTitle(sheet, 'boundary:r:0', 'x')).toBeNull();
  expect(setPartTitle(grouped, 'relationship:1', 'because')!.sheet.relationships![1]).toEqual({ id: 'r1', end1Id: 'a', end2Id: 'c', title: 'because' });
  expect(setPartTitle(grouped, 'boundary:r:0', 'x')!.selection).toEqual(['boundary:r:0']);
});
const sheetWith = (title: string): Sheet => ({ rootTopic: { ...t('root', t('a')), boundaries: [{ id: 'b', range: '(0,0)', title }] } });

test('the look of a part', () => {
  const styled = setPartStyle(grouped, 'boundary:r:0', { color: '#ff0000', width: 3, dash: 'dot', fill: '#00ff00' })!;
  const properties = () => (lists(styled).boundaries![0]!.style as { properties: object }).properties;
  expect(properties()).toEqual({ 'line-color': '#FF0000', 'line-width': '3pt', 'line-pattern': 'dot', 'svg:fill': '#00FF00', 'fill-pattern': 'solid' });
  const frame = (sheet: Sheet) => buildScene(sheet, measure).groups.find(({ kind }) => kind === 'boundary')!;
  const group = frame(styled.sheet);
  expect(group.style).toMatchObject({ color: '#ff0000', width: 3, dash: 'dot', chosenFill: '#00ff00' });
  expect(group.style.fill).not.toBe('#00ff00'); // only a hint of it is shown
  const bare = setPartStyle(styled.sheet, 'boundary:r:0', { fill: 'none' })!;
  expect(frame(bare.sheet).style).toMatchObject({ fill: null, chosenFill: null });
  const plain = setPartStyle(styled.sheet, 'boundary:r:0', { color: null, width: null, dash: null, fill: null })!;
  expect(plain.sheet).toEqual(grouped);
  expect(frame(grouped).style.chosenFill).toBe('#9aa3ab');
  expect(setPartStyle(grouped, 'boundary:r:0', { color: null })).toBeNull();
  expect(setPartStyle(grouped, 'boundary:r:0', { color: 'nonsense' })).toBeNull();
  expect(setPartStyle(grouped, 'relationship:0', { dash: 'solid' })!.sheet.relationships![0]).toMatchObject({ style: { properties: { 'line-pattern': 'solid' } } });
});

test('the look of a bracket', () => {
  const styled = setBracketStyle(grouped, 'r.s0', { color: '#ff0000', width: 4 })!;
  expect(styled.selection).toEqual(['r.s0']);
  expect(buildScene(styled.sheet, measure).groups.find(({ kind }) => kind === 'summary')!.style).toMatchObject({ color: '#ff0000', width: 4 });
  expect(setBracketStyle(styled.sheet, 'r.s0', { color: null, width: null })!.sheet).toEqual(grouped);
  for (const wrong of ['r.0', 'r.s1', 'r', 'boundary:r:0']) expect(setBracketStyle(grouped, wrong, { width: 4 })).toBeNull();
});

test('removing a part keeps the topics', () => {
  const edit = removePart(grouped, 'boundary:r:0')!;
  expect(lists(edit)).not.toHaveProperty('boundaries');
  expect(outline(edit.sheet.rootTopic)).toBe(outline(grouped.rootTopic));
  expect(edit.sheet.relationships).toEqual([grouped.relationships![1]]); // the other one ended on the boundary
  expect(edit.selection).toEqual([]);
  expect(removePart(grouped, 'relationship:1')!.sheet.relationships).toEqual([grouped.relationships![0]]);
  for (const wrong of ['boundary:r:1', 'relationship:5', 'r.0', 'boundary:r.9:0']) expect(removePart(grouped, wrong)).toBeNull();
});

test('deleting summary topics and callouts', () => {
  const edit = deleteTopics(grouped, ['r.s0'])!;
  expect(outline(edit.sheet.rootTopic)).toBe('root(a b c(^call(call0)))');
  expect(lists(edit)).not.toHaveProperty('summaries');
  expect(lists(edit).children).not.toHaveProperty('summary');
  expect(edit.selection).toEqual(['r']);
  const inside = deleteTopics(grouped, ['r.s0.0'])!;
  expect(outline(inside.sheet.rootTopic)).toBe('root(a b c(^call(call0)) }sum(sum1))');
  expect(inside.selection).toEqual(['r.s0.0']);
  const callout = deleteTopics(grouped, ['r.2.c0'])!;
  expect(topicAt(callout.sheet, 'r.2')).toEqual(t('c'));
  expect(callout.selection).toEqual(['r.2']);
  const all = deleteTopics(grouped, ['r.0', 'r.1', 'r.s0.1'])!;
  expect(outline(all.sheet.rootTopic)).toBe('root(c(^call(call0)))');
  expect(lists(all)).not.toHaveProperty('boundaries');
  expect(lists(all)).not.toHaveProperty('summaries');
});

test('a summary topic stays where it is, but not what is beneath it', () => {
  for (const key of ['r.s0', 'r.2.c0']) {
    for (const where of ['before', 'after'] as const) expect(addSibling(grouped, key, where)).toBeNull();
    expect(addParent(grouped, key)).toBeNull();
    expect(shiftTopic(grouped, key, 1)).toBeNull();
    expect(moveTopics(grouped, [key], { parent: 'r.1', index: 0, joins: 'previous' })).toBeNull();
    expect(moveTopics(grouped, [key], { floating: { [key]: { x: 0, y: 0 } } })).toBeNull();
    expect(outline(addChild(grouped, key)!.sheet.rootTopic)).toContain('Subtopic');
  }
  expect(outline(shiftTopic(grouped, 'r.s0.0', 1)!.sheet.rootTopic)).toContain('}sum(sum1 sum0)');
  expect(outline(addSibling(grouped, 'r.s0.0', 'after')!.sheet.rootTopic)).toContain('}sum(sum0 Subtopic 3 sum1)');
  const out = moveTopics(grouped, ['r.s0.0'], { parent: 'r', index: 3, joins: 'previous' })!;
  expect([outline(out.sheet.rootTopic), out.selection]).toEqual(['root(a b c(^call(call0)) sum0 }sum(sum1))', ['r.3']]);
  const into = moveTopics(grouped, ['r.2'], { parent: 'r.s0', index: 0, joins: 'next' })!;
  expect([outline(into.sheet.rootTopic), into.selection]).toEqual(['root(a b }sum(c(^call(call0)) sum0 sum1))', ['r.s0.0']]);
});

test('topics are not moved into a summary that would go with them', () => {
  const into = { parent: 'r.s0', index: 0, joins: 'next' } as const;
  expect(moveTopics(grouped, ['r.0', 'r.1'], into)).toBeNull();
  expect(moveTopics(grouped, ['r.0', 'r.1'], { ...into, parent: 'r.s0.0' })).toBeNull();
  expect(ranges(lists(moveTopics(grouped, ['r.0'], into)).summaries)).toEqual(['(0,0)']);

  const scene = buildScene({ rootTopic: { ...grouped.rootTopic, structureClass: 'org.xmind.ui.logic.right' } }, measure);
  const { box } = scene.nodes.find(({ key }) => key === 'r.s0')!;
  const point = { x: box.x + box.w / 2, y: box.y + box.h / 2 };
  expect(dropAt(scene, ['r.0', 'r.1'], point, { x: 9, y: 9 })).toBeNull();
  expect(dropAt(scene, ['r.0'], point, { x: 9, y: 9 })).toMatchObject({ into: 'r.s0' });
  const { box: other } = scene.nodes.find(({ key }) => key === 'r.2')!;
  expect(dropAt(scene, ['r.s0'], { x: other.x + 5, y: other.y + other.h / 2 }, { x: 9, y: 9 })).toBeNull();
});

test('a copied summary topic is an ordinary one, and a copied range keeps its groups', () => {
  const workbook: Workbook = { sheets: [grouped], entries: {} };
  const one = pasteTopics(workbook, 0, 'r.0', copyTopics(workbook, 0, ['r.s0']))!;
  expect(outline(one.workbook.sheets[0]!.rootTopic)).toBe('root(a(sum(sum0 sum1)) b c(^call(call0)) }sum(sum0 sum1))');
  const all = pasteTopics(workbook, 0, 'r.0', copyTopics(workbook, 0, ['r']))!;
  const copy = topicAt(all.workbook.sheets[0]!, 'r.0.0')! as Topic & { summaries: { topicId: string }[] };
  expect(outline(copy)).toBe(outline(grouped.rootTopic));
  expect(copy.summaries[0]!.topicId).toBe((copy.children!.summary as Topic[])[0]!.id);
  expect(copy.summaries[0]!.topicId).not.toBe('sum');
  expect(pasteTopics(workbook, 0, 'boundary:r:0', copyTopics(workbook, 0, ['r.0']))).toBeNull();
  expect(copyTopics(workbook, 0, ['boundary:r:0']).topics).toEqual([]);
});

test('summary topics and callouts can be linked to', () => {
  const workbook: Workbook = { sheets: [grouped], entries: {} };
  expect(listTopics(workbook).map(({ key, parent }) => [key, parent])).toEqual([
    ['r', null], ['r.0', 'root'], ['r.1', 'root'], ['r.2', 'root'], ['r.2.c0', 'c'], ['r.2.c0.0', 'call'], ['r.s0', 'root'], ['r.s0.0', 'sum'], ['r.s0.1', 'sum'],
  ]);
  const folded = setFolded({ rootTopic: { ...t('root'), children: { attached: [grouped.rootTopic, { ...t('x', t('y')), children: { attached: [t('y')], callout: [t('z')] } }] } } }, ['r.0', 'r.1'], true)!.sheet;
  expect(topicAt(unfoldTo(folded, 'r.0.s0')!.sheet, 'r.0')).not.toHaveProperty('branch');
  expect(unfoldTo(folded, 'r.1.c0')).toBeNull(); // it can be seen already
});

test('nothing that is meant for topics touches a part', () => {
  const workbook: Workbook = { sheets: [grouped], entries: {} };
  for (const key of ['boundary:r:0', 'relationship:0', 'relationship:99']) {
    const keys = [key];
    const results: Record<string, unknown> = {
      title: setTitle(grouped, key, 'x'),
      child: addChild(grouped, key),
      before: addSibling(grouped, key, 'before'),
      parent: addParent(grouped, key),
      delete: deleteTopics(grouped, keys),
      move: moveTopics(grouped, keys, { parent: 'r.0', index: 0, joins: 'next' }),
      float: moveTopics(grouped, keys, { floating: { [key]: { x: 0, y: 0 } } }),
      shift: shiftTopic(grouped, key, 1),
      fold: setFolded(grouped, keys, true),
      labels: addLabels(grouped, keys, ['x']),
      unlabel: removeLabel(grouped, keys, 'x'),
      marker: toggleMarker(grouped, keys, 'flag-red'),
      task: setTask(grouped, keys, () => ({ kind: 'check', isDone: true })),
      link: setLink(grouped, keys, 'https://example.com'),
      topicLink: linkToTopic(workbook, 0, keys, { sheetIndex: 0, key: 'r.0' }),
      note: setNote(grouped, key, [{ kind: 'paragraph', spans: [{ text: 'x' }] }] as never),
      image: removeImage(grouped, keys),
      width: setImageWidth(grouped, key, 100),
      equation: removeEquation(grouped, keys),
      color: setBranchColor(grouped, keys, '#ff0000'),
      style: setTopicStyle(grouped, keys, { fill: '#ff0000' }),
      reset: resetStyle(grouped, keys),
      boundary: addBoundary(grouped, keys),
      summary: addSummary(grouped, keys),
    };
    expect(Object.entries(results).filter(([, result]) => result !== null)).toEqual([]);
  }
});

/* ---------- random changes ---------- */

const { tree } = fc.letrec<{ tree: Topic }>(tie => ({
  tree: fc
    .record({
      attached: fc.array(tie('tree'), { maxLength: 4, depthIdentifier: 'groups' }),
      callout: fc.array(tie('tree'), { maxLength: 1, depthIdentifier: 'groups' }),
      picks: fc.array(fc.tuple(fc.nat(), fc.nat(), fc.boolean()), { maxLength: 3 }),
    })
    .map(({ attached, callout, picks }): Topic => {
      if (attached.length === 0) return callout.length > 0 ? { children: { callout } } : {};
      const groups = picks.map(([p, q, isSummary]) => {
        const [from, to] = [p % attached.length, q % attached.length].sort((x, y) => x - y);
        return { range: `(${from},${to})`, isSummary };
      });
      const summaries = groups.filter(({ isSummary }) => isSummary).map(({ range }) => ({ range }));
      const boundaries = groups.filter(({ isSummary }) => !isSummary).map(({ range }) => ({ range }));
      return {
        ...(summaries.length > 0 && { summaries }),
        ...(boundaries.length > 0 && { boundaries }),
        children: { attached, ...(callout.length > 0 && { callout }), ...(summaries.length > 0 && { summary: summaries.map(() => ({})) }) },
      };
    }),
}));

/** The same tree with an id on every topic. */
function numbered(root: Topic): Topic {
  let n = 0;
  const visit = (topic: Topic): Topic => {
    const children = Object.entries(topic.children ?? {}).map(([list, topics]) => [list, (topics as Topic[]).map(visit)] as const);
    const summary = children.find(([list]) => list === 'summary')?.[1];
    return {
      ...topic,
      id: `t${n++}`,
      ...(topic.children && { children: Object.fromEntries(children) }),
      ...(summary && { summaries: (topic.summaries as object[]).map((each, i) => ({ ...each, topicId: summary[i]!.id })) }),
    };
  };
  return visit(root);
}

function check({ rootTopic }: Sheet) {
  for (const topic of allTopics({ rootTopic })) {
    const count = topic.children?.attached?.length ?? 0;
    const [summaries, boundaries] = [(topic.summaries ?? []) as Record<string, string>[], (topic.boundaries ?? []) as Record<string, string>[]];
    for (const { range } of [...summaries, ...boundaries]) {
      if (range === 'master') continue;
      const { from, to } = rangeIn(range, count)!;
      expect(range).toBe(`(${from},${to})`);
    }
    const ids = ((topic.children?.summary ?? []) as Topic[]).map(({ id }) => id);
    expect(ids.toSorted()).toEqual(summaries.map(({ topicId }) => topicId).toSorted());
    for (const list of Object.values(topic.children ?? {})) expect((list as unknown[]).length).toBeGreaterThan(0);
  }
}

test('whatever is done, ranges and summaries fit their topics, and undo restores the file', async () => {
  let changes = 0;
  await fc.assert(
    fc.property(tree, fc.array(fc.tuple(fc.nat(9), fc.nat(), fc.nat(), fc.nat()), { minLength: 1, maxLength: 12 }), (root, steps) => {
      const original: Workbook = deepFreeze({ sheets: [{ rootTopic: numbered(root) }], entries: {} });
      const text = JSON.stringify(original.sheets);
      let history = startHistory(original);
      for (const [action, p, q, n] of steps) {
        const { workbook } = history.present;
        const [current] = workbook.sheets as [Sheet];
        const keys = listTopics(workbook).map(({ key }) => key);
        const [a, b] = [keys[p % keys.length]!, keys[q % keys.length]!];
        const count = topicAt(current, b)!.children?.attached?.length ?? 0;
        const place = { parent: b, index: n % (count + 1), joins: 'next' } as const;
        const actions: (() => Edit | null)[] = [
          () => addBoundary(current, [a, b]),
          () => addSummary(current, [a, b]),
          () => deleteTopics(current, [a, b]),
          () => deleteTopics(current, [a]),
          () => moveTopics(current, [a], place),
          () => moveTopics(current, [a, keys[n % keys.length]!], place),
          () => moveTopics(current, [a], { floating: { [a]: { x: 0, y: 0 } } }),
          () => setFolded(current, [a], n % 2 === 0),
          () => addSibling(current, a, 'before'),
          () => null,
        ];
        if (action === 9) {
          const pasted = pasteTopics(workbook, 0, b, copyTopics(workbook, 0, [a]));
          if (pasted) history = record(history, { ...history.present, ...pasted });
        } else {
          const before = new Set(allTopics(current).map(({ id }) => id));
          const edit = actions[action]!();
          if (!edit) continue;
          if (action >= 4 && action <= 6) {
            // Moving topics loses none of them, except summaries of topics that all went elsewhere.
            for (const key of edit.selection) expect(topicAt(edit.sheet, key), key).toBeDefined();
            const moved = action === 5 ? [a, keys[n % keys.length]!] : [a];
            const after = new Set(allTopics(edit.sheet).map(({ id }) => id));
            if (edit.selection.length > 0) for (const key of moved) if (!/[s]\d+/.test(key)) expect(after.has(topicAt(current, key)!.id) && before.size >= after.size).toBe(true);
          }
          history = record(history, withEdit(history.present, edit));
        }
        changes++;
        check(history.present.workbook.sheets[0]!);
      }
      while (history.done > 0) history = undo(history);
      expect(JSON.stringify(history.present.workbook.sheets)).toBe(text);
    }),
    { numRuns: 400 },
  );
  expect(changes).toBeGreaterThan(400);
}, 30_000);
