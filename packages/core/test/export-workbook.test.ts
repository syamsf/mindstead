import { strFromU8, strToU8 } from 'fflate';
import { expect, test } from 'vitest';
import { keyOfId, linkOf, openXmind, pieceWorkbook, saveXmind, setBranchColor, setTopicStyle, topicAt, type Sheet, type Topic, type Workbook } from '../src/index.ts';
import { styledTopics } from '../src/style/tree.ts';
import { attached, countHidden } from '../src/topic/tree.ts';
import { deepFreeze, fixture } from './helpers.ts';

const branchOf = (workbook: Workbook, root: string, sheetIndex = 0) =>
  openXmind(saveXmind(pieceWorkbook(deepFreeze(workbook), { name: 'x', sheetIndex, root, crop: null })));

/** Compares every topic of the branch before and after, where one line color can be enough. */
function expectSameStyles(before: Sheet, root: string, after: Sheet) {
  const old = styledTopics(before, root, true);
  const now = styledTopics(after, 'r', true);
  expect(now.map(({ topic }) => topic.title)).toEqual(old.map(({ topic }) => topic.title));
  for (const [i, { style }] of now.entries()) {
    const { incomingColor, lineColor, ...rest } = style;
    const want = old[i]!.style;
    expect(rest).toEqual({ ...rest, ...withoutLines(want) });
    if (i === 0) expect(lineColor).toBe(want.lineColor);
    else expect(incomingColor).toBe(want.incomingColor);
  }
}
const withoutLines = ({ incomingColor: _, lineColor: _line, ...rest }: ReturnType<typeof styledTopics>[number]['style']) => rest;

test('every main branch becomes a map that looks the same', () => {
  for (const name of ['xmind-2026', 'xmind-zen']) {
    const workbook = openXmind(fixture(name));
    for (const [sheetIndex, sheet] of workbook.sheets.entries()) {
      for (const i of attached(sheet.rootTopic).keys()) {
        const { sheets } = branchOf(workbook, `r.${i}`, sheetIndex);
        expect(sheets).toHaveLength(1);
        expect(sheets[0]!.rootTopic.structureClass).toBe('org.xmind.ui.logic.right');
        expect(countHidden(sheets[0]!.rootTopic)).toBe(countHidden(topicAt(sheet, `r.${i}`)!));
        expectSameStyles(sheet, `r.${i}`, sheets[0]!);
      }
    }
  }
});

test('styles of its own, deeper branches and floating topics look the same too', () => {
  const workbook = openXmind(fixture('xmind-2026'));
  let [sheet] = workbook.sheets as [Sheet];
  sheet = setBranchColor(sheet, ['r.1.0'], '#123456')!.sheet;
  sheet = setTopicStyle(sheet, ['r.1'], { fill: 'none', shape: 'ellipse', fontSize: 30, lineShape: 'elbow', lineWidth: 5 })!.sheet;
  sheet = setTopicStyle(sheet, ['r.1.0.0'], { fill: '#ffee00', align: 'right' })!.sheet;
  const changed = { ...workbook, sheets: [sheet] };
  for (const root of ['r.1', 'r.1.0', 'r.1.0.1', 'f0']) expectSameStyles(sheet, root, branchOf(changed, root).sheets[0]!);
});

test('topics that look right already get no style', () => {
  const workbook: Workbook = { sheets: [{ rootTopic: { title: 'root', children: { attached: [{ title: 'a', children: { attached: [{ title: 'b', children: { attached: [{ title: 'c', children: { attached: [{ title: 'd' }] } }] } }] } }] } } }], entries: {} };
  const root = branchOf(workbook, 'r.0').sheets[0]!.rootTopic;
  const c = root.children!.attached![0]!.children!.attached![0]!;
  expect(c).not.toHaveProperty('style');
  expect(c.children!.attached![0]).toEqual({ title: 'd' });
});

test('fonts named by the theme stay', () => {
  const font = (name: string) => ({ properties: { 'fo:font-family': name } });
  const workbook: Workbook = {
    sheets: [
      {
        theme: { centralTopic: font('Georgia'), mainTopic: font("'Open Sans', Arial"), subTopic: { properties: {} } },
        rootTopic: { title: 'root', children: { attached: [{ title: 'a', children: { attached: [{ title: 'b' }] } }] } },
      },
    ],
    entries: {},
  };
  const [sheet] = branchOf(workbook, 'r.0').sheets as [Sheet];
  const [a, b] = styledTopics(sheet).map(({ style }) => style.fontFamily) as [string, string];
  expect(a).toMatch(/^"Open Sans", "Arial", "Inter/);
  expect(b).toMatch(/^"Inter Variable",/);
});

const withFiles: Workbook = {
  sheets: [
    {
      id: 's1',
      title: 'One',
      rootTopic: {
        id: 'root',
        title: 'root',
        children: {
          attached: [
            { id: 'a', title: 'a\nb', branch: 'folded', position: { x: 1, y: 2 }, children: { attached: [{ id: 'a0', title: 'a0', image: { src: 'xap:resources/used.png' } }] } },
            { id: 'b', title: 'b', href: 'xap:resources/other.pdf' },
          ],
          detached: [{ id: 'f', title: 'f' }],
        },
      },
      relationships: [
        { id: 'inside', end1Id: 'a', end2Id: 'a0' },
        { id: 'across', end1Id: 'a', end2Id: 'b' },
      ],
    },
    { id: 's2', title: 'Two', rootTopic: { id: 'other', title: 'other' } },
  ],
  entries: {
    'resources/used.png': new Uint8Array([1]),
    'resources/other.pdf': new Uint8Array([2]),
    'Thumbnails/thumbnail.png': new Uint8Array([3]),
    'content.xml': strToU8('<all-of-it/>'),
    'metadata.json': strToU8(JSON.stringify({ creator: { name: 'x' }, activeSheetId: 's2' })),
    'manifest.json': strToU8(JSON.stringify({ 'file-entries': { 'content.json': {}, 'metadata.json': {}, 'resources/used.png': {}, 'resources/other.pdf': {}, 'Thumbnails/thumbnail.png': {} } })),
  },
};
const jsonIn = (workbook: Workbook, name: string) => JSON.parse(strFromU8(workbook.entries[name]!));

test('a branch takes along only what belongs to it', () => {
  const branch = branchOf(withFiles, 'r.0');
  const [sheet] = branch.sheets as [Sheet];
  expect(sheet.title).toBe('a b');
  expect(sheet.rootTopic).toMatchObject({ id: 'a', title: 'a\nb', children: { attached: [{ id: 'a0' }] } });
  expect(sheet.rootTopic).not.toHaveProperty('branch');
  expect(sheet.rootTopic).not.toHaveProperty('position');
  expect(sheet.relationships).toEqual([{ id: 'inside', end1Id: 'a', end2Id: 'a0' }]);
  expect(Object.keys(branch.entries).sort()).toEqual(['manifest.json', 'metadata.json', 'resources/used.png']);
  expect(jsonIn(branch, 'manifest.json')).toEqual({ 'file-entries': { 'content.json': {}, 'metadata.json': {}, 'resources/used.png': {} } });
  expect(jsonIn(branch, 'metadata.json')).toEqual({ creator: { name: 'x' }, activeSheetId: 's1' });
});

test('a whole sheet stays as it is', () => {
  const one = pieceWorkbook(withFiles, { name: 'x', sheetIndex: 0, root: 'r', crop: null });
  expect(one.sheets).toEqual([withFiles.sheets[0]]);
  expect(Object.keys(one.entries)).toContain('resources/other.pdf');
  const two = pieceWorkbook(withFiles, { name: 'x', sheetIndex: 1, root: 'r', crop: null });
  expect(two.sheets).toEqual([withFiles.sheets[1]]);
  expect(Object.keys(two.entries).filter(name => name.startsWith('resources/'))).toEqual([]);
});

test('the selected central topic comes without what floats around it', () => {
  const { sheets } = pieceWorkbook(withFiles, { name: 'x', sheetIndex: 0, root: 'r', crop: 'r' });
  expect((sheets[0]!.rootTopic as Topic).children).toEqual({ attached: withFiles.sheets[0]!.rootTopic.children!.attached });
});

test('a selected topic within a shown branch is what counts', () => {
  const { sheets } = pieceWorkbook(withFiles, { name: 'x', sheetIndex: 0, root: 'r.0', crop: 'r.0.0' });
  expect(sheets[0]!.rootTopic.title).toBe('a0');
});

test('files with unreadable lists of contents can be exported', () => {
  const broken = { ...withFiles, entries: { ...withFiles.entries, 'manifest.json': strToU8('{'), 'metadata.json': strToU8('null') } };
  expect(() => branchOf(broken, 'r.0')).not.toThrow();
});

/** `a` has two topics that are summed up, in a boundary, and a callout. `b` is another branch. */
const rich: Workbook = {
  sheets: [
    {
      id: 's',
      theme: {
        summaryTopic: { properties: { 'svg:fill': '#224466', 'fo:font-size': '20pt' } },
        calloutTopic: { properties: { 'svg:fill': '#ffee00' } },
        level3: { properties: { 'fo:font-weight': '700' } },
      },
      rootTopic: {
        id: 'root',
        title: 'root',
        boundaries: [{ id: 'around', range: '(0,0)' }],
        children: {
          attached: [
            {
              id: 'a',
              title: 'a',
              boundaries: [{ id: 'box', range: '(0,1)', title: 'Box' }],
              summaries: [{ id: 'sum!', range: '(0,1)', topicId: 'sum' }],
              children: {
                attached: [
                  { id: 'a0', title: 'a0', href: 'xmind:#b' },
                  { id: 'a1', title: 'a1', href: 'xmind:#a0', children: { attached: [{ id: 'a10', title: 'a10' }], callout: [{ id: 'deep', title: 'deep' }] } },
                ],
                summary: [{ id: 'sum', title: 'sum', image: { src: 'xap:resources/sum.png' }, children: { attached: [{ id: 'more', title: 'more' }] } }],
                callout: [{ id: 'call', title: 'call', children: { attached: [{ id: 'c0', title: 'c0' }] } }],
              },
            },
            { id: 'b', title: 'b', href: 'xap:resources/b.pdf' },
          ],
        },
      },
      relationships: [
        { id: 'r0', end1Id: 'a0', end2Id: 'box' },
        { id: 'r1', end1Id: 'sum!', end2Id: 'call' },
        { id: 'r2', end1Id: 'a0', end2Id: 'b' },
        { id: 'r3', end1Id: 'around', end2Id: 'a0' },
        { id: 'r4', end1Id: 'a0', end2Id: 'gone' },
      ],
    },
  ],
  entries: { 'resources/sum.png': new Uint8Array([1]), 'resources/b.pdf': new Uint8Array([2]) },
};

test('a branch keeps its boundaries, summaries, callouts and relationships', () => {
  const { sheets, entries } = branchOf(rich, 'r.0');
  const [sheet] = sheets as [Sheet];
  const { rootTopic } = sheet;
  expect(rootTopic).toMatchObject({ boundaries: [{ id: 'box' }], summaries: [{ topicId: 'sum' }], children: { summary: [{ id: 'sum' }], callout: [{ id: 'call' }] } });
  expect((sheet.relationships as Topic[]).map(({ id }) => id)).toEqual(['r0', 'r1']);
  expect(Object.keys(entries)).toEqual(['resources/sum.png']);
  expectSameStyles(rich.sheets[0]!, 'r.0', sheet);
});

test('summary topics and callouts look the same as maps of their own', () => {
  for (const root of ['r.0.s0', 'r.0.c0', 'r.0.1', 'r.0.1.c0']) expectSameStyles(rich.sheets[0]!, root, branchOf(rich, root).sheets[0]!);
});

test('links to topics outside of the branch lead nowhere', () => {
  const [sheet] = branchOf(rich, 'r.0').sheets as [Sheet];
  const linkAt = (key: string) => linkOf(topicAt(sheet, key)!);
  expect(linkAt('r.0')).toEqual({ kind: 'topic', id: 'b' });
  expect(keyOfId(sheet, 'b')).toBeNull();
  expect(keyOfId(sheet, (linkAt('r.1') as { id: string }).id)).toBe('r.0');
});

test('a branch keeps the layout it has in the map', () => {
  const branch = (title: string, structureClass?: string): Topic => ({ title, ...(structureClass && { structureClass }), children: { attached: [{ title: `${title}1` }] } });
  const workbook: Workbook = {
    sheets: [{ rootTopic: { title: 'root', structureClass: 'org.xmind.ui.org-chart.down', children: { attached: [branch('a'), branch('b', 'org.xmind.ui.timeline.vertical'), branch('c', 'org.xmind.ui.logic.left')] } } }],
    entries: {},
  };
  const classOf = (root: string) => branchOf(workbook, root).sheets[0]!.rootTopic.structureClass;
  expect(classOf('r.0')).toBe('org.xmind.ui.org-chart.down');
  expect(classOf('r.0.0')).toBe('org.xmind.ui.org-chart.down');
  expect(classOf('r.1')).toBe('org.xmind.ui.timeline.vertical');
  expect(classOf('r.2')).toBe('org.xmind.ui.logic.right');
});
