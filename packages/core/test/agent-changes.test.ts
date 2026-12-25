import * as fc from 'fast-check';
import { expect, test } from 'vitest';
import {
  AgentError, allTopics, applyChanges, buildScene, createWorkbook, keyOfId, labelsOf, layoutAt, linkOf, markersOf, openXmind, outlineOf, plainNote, relationshipsOf, saveXmind, taskOf, themeOf, THEMES, topicAt,
  type Change, type Contents, type LayoutName, type MeasureText, type Sheet, type Topic, type Workbook,
} from '../src/index.ts';
import { listTopics } from '../src/topic/links.ts';
import { deepFreeze, fixture } from './helpers.ts';

const measure: MeasureText = (text, font) => [...text].length * font.size * 0.6;
const t = (id: string, more: Topic = {}, ...attached: Topic[]): Topic => ({ id, title: id, ...more, ...(attached.length > 0 && { children: { attached } }) });

function sample(): Workbook {
  const root = t('root', { odd: { kept: [1] } },
    t('a', {}, t('a1', { labels: ['old'], markers: [{ markerId: 'priority-1', note: 'kept' }, { markerId: 'my-own' }] }), t('a2'), t('a3', { href: 'https://example.com', notes: { plain: { content: 'so' }, realHTML: { content: '<b>so</b>' } } })),
    t('b', {}, t('b1', { href: 'xap:resources/x.pdf' }), t('b2')),
    t('c'),
  );
  Object.assign(root.children!, { detached: [t('f', { position: { x: 1, y: 2 } }, t('f1'))], callout: [t('note', {}, t('note1'))] });
  const a = root.children!.attached![0]!;
  Object.assign(a, { boundaries: [{ id: 'box', range: '(0,1)', title: 'Box' }], summaries: [{ range: '(1,2)', topicId: 'sum' }] });
  a.children!.summary = [t('sum', {}, t('sum1'))];
  const sheet: Sheet = { id: 'one', rootTopic: root, relationships: [{ id: 'rel', end1Id: 'a1', end2Id: 'c', title: 'needs' }] };
  return deepFreeze({ sheets: [sheet, { id: 'two', rootTopic: t('root2', {}, { title: 'no id' }, t('there')) }], entries: { 'resources/x.pdf': new Uint8Array([1]) } });
}
const run = (changes: Change[], workbook = sample()) => applyChanges(workbook, 0, changes);
const rootOf = ({ workbook }: { workbook: Workbook }) => workbook.sheets[0]!.rootTopic;
const byId = (result: { workbook: Workbook }, id: string) => topicAt(result.workbook.sheets[0]!, keyOfId(result.workbook.sheets[0]!, id) ?? 'none');
const idsBeneath = (topic: Topic | undefined) => topic?.children?.attached?.map(({ id }) => id) ?? [];
const set = (topic: string, contents: Contents) => byId(run([{ do: 'set', topics: [topic], ...contents }]), topic)!;
const error = (changes: Change[], workbook?: Workbook) => {
  try { run(changes, workbook); } catch (e) { if (e instanceof AgentError) return e.message; throw e; }
  return 'none';
};

test('only what is named is different', () => {
  const before = sample();
  const result = run([{ do: 'set', topics: ['a2'], title: 'New\nname' }]);
  const expected = structuredClone(before);
  expected.sheets[0]!.rootTopic.children!.attached![0]!.children!.attached![1]!.title = 'New\nname';
  expect(result.workbook).toEqual(expected);
  expect(JSON.stringify(result.workbook.sheets)).toBe(JSON.stringify(expected.sheets));
  expect(result).toMatchObject({ added: [], alsoGone: [] });
  expect(run([{ do: 'set', topics: ['a2'], title: 'a2' }], before).workbook).toBe(before);
});

test('setting each field, and taking it away', () => {
  expect(plainNote(set('a2', { note: 'one\r\n\ntwo\tx\n' }))).toBe('one\n\ntwo    x');
  expect(set('a3', { note: null }).notes).toBeUndefined();
  expect(set('a3', { note: 'so' }).notes).toEqual(byId({ workbook: sample() }, 'a3')!.notes);
  expect(set('a3', { note: 'other' }).notes).toMatchObject({ realHTML: { content: '<div>other</div>' } });
  expect(set('a1', { labels: ['new', ' old ', 'new'] }).labels).toEqual(['new', 'old']);
  expect(set('a1', { labels: null }).labels).toBeUndefined();
  expect(set('a1', { markers: ['my-own', 'priority-2', 'flag-red'] }).markers).toEqual([{ markerId: 'priority-2', note: 'kept' }, { markerId: 'my-own' }, { markerId: 'flag-red' }]);
  expect(set('a1', { markers: ['flag-red'] }).markers).toEqual([{ markerId: 'flag-red' }]);
  expect(set('a1', { markers: [] }).markers).toBeUndefined();
  expect(linkOf(set('a2', { link: 'example.org/x' }))).toEqual({ kind: 'web', address: 'https://example.org/x' });
  expect(linkOf(set('a2', { link: 'c' }))).toEqual({ kind: 'topic', id: 'c' });
  expect(linkOf(set('a2', { link: 'there' }))).toEqual({ kind: 'topic', id: 'there' });
  expect(linkOf(set('a2', { link: 'r.0.0' }))).toEqual({ kind: 'topic', id: 'a1' });
  expect(set('a3', { link: null }).href).toBeUndefined();
  expect(set('a2', { color: '#12abcd' }).style!.properties).toEqual({ 'line-color': '#12ABCD' });
  expect(set('a', { folded: true }).branch).toBe('folded');
  expect(run([{ do: 'set', topics: ['a'], folded: true }, { do: 'set', topics: ['a'], folded: false }]).workbook).toEqual(sample());
  expect(run([{ do: 'set', topics: ['a2', 'c', 'a2'], labels: ['x'] }]).workbook.sheets[0]!.rootTopic.children!.attached![2]!.labels).toEqual(['x']);
  expect(labelsOf(set('sum', { labels: ['x'] }))).toEqual(['x']);
  expect(set('note', { title: 'called' }).title).toBe('called');
});

test('tasks keep what is not named', () => {
  const after = (...tasks: Contents['task'][]) => taskOf(byId(run(tasks.map((task): Change => ({ do: 'set', topics: ['c'], task: task! }))), 'c')!);
  const plan = { start: '2027-03-01', due: '2027-03-05', progress: 40 };
  expect(after({ done: false })).toEqual({ kind: 'check', isDone: false });
  expect(after(plan)).toEqual({ kind: 'plan', start: '2027-03-01', due: '2027-03-05', progress: 0.4 });
  expect(after(plan, { progress: 60 })).toEqual({ kind: 'plan', start: '2027-03-01', due: '2027-03-05', progress: 0.6 });
  expect(after(plan, { start: null })).toEqual({ kind: 'plan', start: null, due: '2027-03-05', progress: 0.4 });
  expect(after(plan, { done: true })).toEqual({ kind: 'plan', start: '2027-03-01', due: '2027-03-05', progress: 1 });
  expect(after(plan, { done: true }, { done: false })).toEqual({ kind: 'plan', start: '2027-03-01', due: '2027-03-05', progress: 0 });
  expect(after(plan, null)).toBeNull();
  expect(after({ start: null })).toBeNull();
  expect(error([{ do: 'set', topics: ['c'], task: plan }, { do: 'set', topics: ['c'], task: { due: '2027-02-01' } }])).toMatch(/^Change 2 \(set\): "c": .*2027-03-01 is after 2027-02-01/);
});

test('adding topics', () => {
  const result = run([
    { do: 'add', under: 'root', before: 'b', topics: [{ level: 1, title: 'new', ref: 'n', folded: true, link: 'deep' }, { level: 2, title: 'deep', ref: 'deep', task: { done: true }, color: '#ff0000' }] },
    { do: 'add', under: 'note', topics: [{ level: 1, title: 'end' }] },
    { do: 'set', topics: ['deep'], labels: ['later'] },
    { do: 'move', topics: ['c'], under: 'n' },
    { do: 'set', topics: ['c'], link: 'n' },
  ]);
  const added = rootOf(result).children!.attached![1]!;
  expect(added).toMatchObject({ title: 'new', children: { attached: [{ title: 'deep', labels: ['later'] }, { id: 'c', href: `xmind:#${added.id}` }] } });
  expect(added.href).toBe(`xmind:#${added.children!.attached![0]!.id}`);
  expect(result.added).toEqual([{ name: added.id, title: 'new' }, { name: added.children!.attached![0]!.id, title: 'deep' }, { name: expect.any(String), title: 'end' }]);
  expect(idsBeneath(rootOf(result)).length).toBe(3);
  expect(rootOf(result).children!.callout![0]!.children!.attached!.map(({ title }) => title)).toEqual(['note1', 'end']);
  expect(byId(result, 'a')!.boundaries).toEqual(byId({ workbook: sample() }, 'a')!.boundaries);
});

test('names mean the map as it was read', () => {
  const result = run([{ do: 'delete', topics: ['r.0'] }, { do: 'set', topics: ['r.1'], title: 'was b' }, { do: 'move', topics: ['r.2'], under: 'r.1.0' }, { do: 'set', topics: ['r.2'], title: 'was c' }]);
  expect(byId(result, 'b')!.title).toBe('was b');
  expect(byId(result, 'b1')!.children!.attached![0]).toMatchObject({ id: 'c', title: 'was c' });
});

test('moving topics', () => {
  expect(idsBeneath(rootOf(run([{ do: 'move', topics: ['c', 'a2'], under: 'root', before: 'b' }])))).toEqual(['a', 'a2', 'c', 'b']); // in the order of the map
  expect(idsBeneath(byId(run([{ do: 'move', topics: ['f', 'a', 'a1'], under: 'b' }]), 'b'))).toEqual(['b1', 'b2', 'a', 'f']);
  const floating = run([{ do: 'move', topics: ['f'], under: 'c' }]);
  expect(rootOf(floating).children!.detached).toBeUndefined();
  expect(byId(floating, 'f')!.position).toBeUndefined();
  const before = sample();
  expect(run([{ do: 'move', topics: ['c'], under: 'root' }], before).workbook).toBe(before);
});

test('what goes along is named', () => {
  expect(run([{ do: 'delete', topics: ['a1'] }]).alsoGone).toEqual(['relationship "needs"']);
  expect(run([{ do: 'delete', topics: ['a1', 'a2'] }]).alsoGone).toEqual(['boundary "Box"', 'relationship "needs"']);
  expect(run([{ do: 'move', topics: ['a2', 'a3'], under: 'c' }]).alsoGone).toEqual(['summary "sum"']);
  const all = run([{ do: 'delete', topics: ['a'] }]);
  expect(all.alsoGone).toEqual(['relationship "needs"']);
  expect(relationshipsOf(all.workbook.sheets[0]!)).toEqual([]);
  expect(Object.keys(run([{ do: 'delete', topics: ['b'] }]).workbook.entries)).toEqual([]);
});

test('layouts and themes', () => {
  const { workbook } = run([{ do: 'arrange', layout: 'timeline', theme: 'slate' }, { do: 'arrange', topic: 'a', layout: 'org' }, { do: 'arrange', topic: 'b', layout: 'tree' }, { do: 'arrange', topic: 'b', layout: null }]);
  const sheet = workbook.sheets[0]!;
  expect([layoutAt(sheet, 'r')!.name, layoutAt(sheet, 'r.0')!.name, layoutAt(sheet, 'r.1')!.isOwn, themeOf(sheet)]).toEqual(['timeline', 'org', false, 'slate']);
});

test('what is not possible is refused, and says which change it was', () => {
  const ok: Change = { do: 'set', topics: ['c'], labels: ['x'] };
  const cases: [Change, RegExp][] = [
    [{ do: 'set', topics: ['gone'], title: 'x' }, /^Change 2 \(set\): there is no topic "gone".*[Rr]ead the map again/],
    [{ do: 'set', topics: ['there'], title: 'x' }, /sheet 2/],
    [{ do: 'set', topics: [], title: 'x' }, /names no topic/],
    [{ do: 'set', topics: ['a'] }, /nothing to set/],
    [{ do: 'set', topics: ['root'], color: '#ff0000' }, /center.*color/],
    [{ do: 'set', topics: ['root'], folded: true }, /center.*folded/],
    [{ do: 'set', topics: ['c'], folded: true }, /nothing beneath/],
    [{ do: 'set', topics: ['b1'], link: 'https://x.org' }, /attached file/],
    [{ do: 'set', topics: ['b1'], link: null }, /attached file/],
    [{ do: 'set', topics: ['c'], link: 'sketches' }, /neither/],
    [{ do: 'set', topics: ['c'], link: 'r.7' }, /neither/],
    [{ do: 'set', topics: ['c'], link: 'javascript:alert(1)' }, /neither/],
    [{ do: 'set', topics: ['c'], markers: ['nope'] }, /"c": there is no marker "nope"/],
    [{ do: 'move', topics: ['root'], under: 'a' }, /center/],
    [{ do: 'move', topics: ['sum'], under: 'b' }, /summary/],
    [{ do: 'move', topics: ['note'], under: 'b' }, /callout/],
    [{ do: 'move', topics: ['a'], under: 'a1' }, /beneath itself/],
    [{ do: 'move', topics: ['a'], under: 'a' }, /beneath itself/],
    [{ do: 'move', topics: ['a2', 'a3'], under: 'sum1' }, /summary/],
    [{ do: 'move', topics: ['a1'], under: 'b', before: 'c' }, /"c" is not right beneath "b"/],
    [{ do: 'move', topics: ['a1', 'b2'], under: 'b', before: 'b2' }, /moved as well/],
    [{ do: 'delete', topics: ['root'] }, /center/],
    [{ do: 'delete', topics: ['sum'] }, /summary/],
    [{ do: 'add', under: 'a', before: 'sum', topics: [{ level: 1, title: 'x' }] }, /"sum" is not right beneath/],
    [{ do: 'add', under: 'a', topics: [{ level: 2, title: 'x' }] }, /^Change 2 \(add\): Topic 1 \("x"\)/],
    [{ do: 'add', under: 'a', topics: [{ level: 1, title: 'x' }, { level: 1, title: 'y', link: 'zz' }] }, /^Change 2 \(add\): Topic 2 \("y"\): .*neither/],
    [{ do: 'add', under: 'a', topics: [{ level: 1, title: 'x', ref: 'c' }] }, /ref "c"/],
    [{ do: 'arrange' }, /layout or a theme/],
    [{ do: 'arrange', layout: null }, /needs a layout/],
    [{ do: 'arrange', theme: 'pink' }, /classic/],
  ];
  for (const [change, words] of cases) expect([change, error([ok, change])]).toEqual([change, expect.stringMatching(words)]);
  expect(error([])).toMatch(/no changes/i);
  expect(error([{ do: 'delete', topics: ['a'] }, { do: 'set', topics: ['a1'], title: 'x' }])).toMatch(/^Change 2 \(set\): .*"a1".*no longer there/);
  expect(error([{ do: 'set', topics: ['later'], title: 'x' }, { do: 'add', under: 'a', topics: [{ level: 1, title: 'x', ref: 'later' }] }])).toMatch(/^Change 1/);
  expect(error([{ do: 'add', under: 'a', topics: [{ level: 1, title: 'x', ref: 'n' }] }, { do: 'add', under: 'a', topics: [{ level: 1, title: 'x', ref: 'n' }] }])).toMatch(/^Change 2 .*ref "n"/);
  const twice = { ...sample(), sheets: [{ rootTopic: t('root', {}, t('x'), t('x'), t('y')) }] };
  expect(error([{ do: 'set', topics: ['y'], link: 'r.1' }], twice)).toMatch(/same id/);
  expect(outlineOf(run([{ do: 'set', topics: ['y'], link: 'r.0' }], twice).workbook, 0, { timeZone: 'UTC' })).toContain('{link: [r.0]}');
  expect(run([{ do: 'set', topics: ['r.1'], title: 'second' }], twice).workbook.sheets[0]!.rootTopic.children!.attached!.map(({ title }) => title)).toEqual(['x', 'second', 'y']);
});

test('a link gives a topic without an id one, also on another sheet', () => {
  const book = { ...sample(), sheets: [{ rootTopic: t('root', {}, t('y'), { title: 'none' }) }] };
  const result = run([{ do: 'set', topics: ['y'], link: 'r.1' }], book);
  const [y, none] = rootOf(result).children!.attached!;
  expect(y!.href).toBe(`xmind:#${none!.id}`);
});

test('a new map', () => {
  const layouts: LayoutName[] = ['balanced', 'logicRight', 'logicLeft', 'org', 'tree', 'timeline', 'fishbone'];
  const all: Contents = { note: 'n', labels: ['l'], markers: ['priority-1', 'flag-red'], task: { due: '2027-03-01' }, link: 'https://example.com', color: '#123456' };
  for (const [i, layout] of layouts.entries()) {
    const theme = THEMES[i % THEMES.length]!.id;
    const workbook = openXmind(saveXmind(createWorkbook({ title: 'Center', layout, theme, topics: [{ level: 1, title: 'a', ...all, ref: 'a', folded: true }, { level: 2, title: 'b', link: 'a' }] })));
    const sheet = workbook.sheets[0]!;
    expect([sheet.rootTopic.title, layoutAt(sheet, 'r')!.name, themeOf(sheet)]).toEqual(['Center', layout, theme]);
    const a = topicAt(sheet, 'r.0')!;
    expect([plainNote(a), labelsOf(a), markersOf(a), taskOf(a), a.branch]).toEqual(['n', ['l'], ['priority-1', 'flag-red'], { kind: 'plan', start: null, due: '2027-03-01', progress: 0 }, 'folded']);
    expect(topicAt(sheet, 'r.0.0')!.href).toBe(`xmind:#${a.id}`);
  }
  expect(createWorkbook({ title: 'x', topics: [] }).sheets[0]!.rootTopic.title).toBe('x');
  expect(() => createWorkbook({ title: 'x', topics: [{ level: 1, title: 'a', labels: [''] }] })).toThrow(/^Topic 1 \("a"\): a label/);
});

/* ---------- random lists of changes ---------- */

const range = fc.tuple(fc.nat(3), fc.nat(3)).map(([a, b]) => `(${Math.min(a, b)},${Math.max(a, b)})`);
const { tree } = fc.letrec<{ tree: Topic }>(tie => ({
  tree: fc.record({
    title: fc.constantFrom('a', 'b'),
    id: fc.constantFrom(undefined, undefined, 'same', 'r.0', ...Array.from({ length: 20 }, (_, i) => `id${i}`)),
    attached: fc.array(tie('tree'), { maxLength: 4, depthIdentifier: 'n' }),
    boundaries: fc.array(range, { maxLength: 2 }),
    summary: fc.option(fc.tuple(range, tie('tree')), { freq: 3, depthIdentifier: 'n' }),
    callout: fc.array(tie('tree'), { maxLength: 1, depthIdentifier: 'n' }),
    more: fc.constantFrom({}, {}, { branch: 'folded' }, { href: 'xap:resources/x.pdf' }, { labels: ['l'] }, { odd: null }, { style: { properties: { 'line-color': '#FF0000' } } }) as fc.Arbitrary<Topic>,
  }).map(({ title, id, attached, boundaries, summary, callout, more }): Topic => {
    const [span, topic] = summary ?? [];
    return {
      ...more, title, ...(id !== undefined && { id }),
      ...(boundaries.length > 0 && { boundaries: boundaries.map(each => ({ range: each })) }),
      ...(topic && { summaries: [{ range: span, topicId: topic.id }] }),
      children: { attached, callout, ...(topic && { summary: [topic] }) },
    };
  }),
}));
const layouts = fc.constantFrom<LayoutName>('balanced', 'org', 'timeline', 'fishbone', 'logicLeft');
const pick = fc.nat(40);
const contents: fc.Arbitrary<Contents> = fc.record({
  title: fc.constantFrom('new', ''), note: fc.constantFrom(null, 'n\nm'), labels: fc.constantFrom(null, ['x', 'y']), markers: fc.constantFrom(null, ['priority-3']), task: fc.constantFrom(null, { done: true }, { due: '2027-01-01' }, { progress: 50 }),
  color: fc.constantFrom(null, '#00FF00'), link: fc.constantFrom(null, 'https://a.org', 'ref0', 'id3'), folded: fc.boolean(),
}, { requiredKeys: [] });
type Rough = { do: Change['do']; topics: number[]; under: number; before: number | null; contents: Contents; layout: LayoutName; levels: number[] };
const rough: fc.Arbitrary<Rough> = fc.record({
  do: fc.constantFrom<Change['do']>('add', 'set', 'set', 'move', 'move', 'delete', 'arrange'), topics: fc.array(pick, { minLength: 1, maxLength: 3 }), under: pick, before: fc.option(pick, { freq: 3 }), contents, layout: layouts, levels: fc.array(fc.constantFrom(1, 1, 2), { minLength: 1, maxLength: 3 }),
});

test('any list of changes gives a sound map or changes nothing', async () => {
  const counts = { done: 0, refused: 0 };
  await fc.assert(
    fc.property(tree, fc.array(tree, { maxLength: 2 }), fc.array(rough, { minLength: 1, maxLength: 20 }), fc.boolean(), (root, detached, list, isLenient) => {
      const sheet: Sheet = { rootTopic: { ...root, children: { ...root.children, detached } }, relationships: [{ end1Id: 'id1', end2Id: 'id2' }, { end1Id: 'id3', end2Id: 'id4' }] };
      const workbook: Workbook = deepFreeze({ sheets: [sheet], entries: { 'resources/x.pdf': new Uint8Array([1]) } });
      const keys = listTopics(workbook).map(({ key }) => key);
      const at = (n: number) => keys[n % keys.length]!;
      const made = list.map(({ do: kind, topics, under, before, contents, layout, levels }, i): Change => {
        const place = { under: at(under), ...(before !== null && { before: at(before) }) };
        if (kind === 'add') return { do: 'add', ...place, topics: levels.map((level, n) => ({ level: n === 0 ? 1 : level, title: 'added', ...(n === 0 && { ref: `ref${i}` }) })) };
        if (kind === 'set') return { do: 'set', topics: topics.map(at), ...contents };
        if (kind === 'move') return { do: 'move', topics: topics.map(at), ...place };
        if (kind === 'delete') return { do: 'delete', topics: topics.slice(0, 1).map(at) };
        return { do: 'arrange', layout, topic: at(under) };
      });
      // Long lists nearly always have something impossible, so often only what is possible so far is taken.
      let changes = made;
      if (isLenient) {
        changes = [];
        for (const change of made) if (error([...changes, change], workbook) === 'none') changes.push(change);
        if (changes.length === 0) return;
      }
      let result;
      try {
        result = applyChanges(workbook, 0, changes);
      } catch (e) {
        if (!(e instanceof AgentError)) throw e;
        expect(e.message).toMatch(/^Change \d+ \(\w+\): /);
        counts.refused++;
        return;
      }
      counts.done++;
      const after = result.workbook.sheets[0]!;
      expect(openXmind(saveXmind(result.workbook)).sheets).toEqual(JSON.parse(JSON.stringify(result.workbook.sheets)));
      buildScene(after, measure);
      for (const topic of allTopics(after)) expect(Object.getOwnPropertySymbols(topic)).toEqual([]);
      outlineOf(result.workbook, 0, { timeZone: 'UTC' });

      const own = ({ children: _, boundaries: _b, summaries: _s, ...rest }: Topic) => JSON.stringify(rest);
      const named = new Set(changes.flatMap(change => [...('topics' in change && change.do !== 'add' ? change.topics as string[] : []), ...('under' in change ? [change.under] : []), ...('link' in change && change.link === 'id3' ? ['id3'] : []), ...(change.do === 'arrange' ? [change.topic!] : [])]));
      const isNamed = (key: string) => [...named].some(name => key === name || key.startsWith(`${name}.`));
      const left = allTopics(after).map(own);
      const isMoving = changes.some(change => change.do === 'move' || change.do === 'delete');
      for (const { key } of listTopics(workbook)) {
        if (isNamed(key) || (isMoving && key.includes('.s'))) continue;
        const found = left.indexOf(own(topicAt(sheet, key)!));
        expect([key, found >= 0]).toEqual([key, true]);
        left.splice(found, 1);
      }
    }),
    { numRuns: Number(process.env.MAPS ?? 200) },
  );
  expect(Math.min(...Object.values(counts))).toBeGreaterThan(50);
}, 60_000);

test('maps from files can be changed', () => {
  for (const name of ['xmind-2026', 'xmind-zen']) {
    const workbook = openXmind(fixture(name));
    const { added } = applyChanges(workbook, 0, [{ do: 'add', under: 'r', topics: [{ level: 1, title: 'x' }] }, { do: 'set', topics: ['r.0'], labels: ['x'] }]);
    expect(added).toHaveLength(1);
  }
});
