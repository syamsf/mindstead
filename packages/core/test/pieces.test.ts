import { unzipSync } from 'fflate';
import { expect, test } from 'vitest';
import { buildScene, cropScene, fileNames, piecesOf, pieceWorkbook, zipFiles, type MeasureText, type Topic, type Workbook } from '../src/index.ts';

const measure: MeasureText = (text, font) => [...text].length * font.size * 0.6;
const t = (title: string, ...attached: Topic[]): Topic => ({ title, ...(attached.length > 0 && { children: { attached } }) });
const rootTopic: Topic = {
  title: 'root',
  children: { attached: [t('a', t('a0', t('a00')), t('a1')), null as never, t('b')], detached: [{ ...t('f', t('f0')), position: { x: 0, y: 500 } }] },
};
const workbook: Workbook = { sheets: [{ title: 'One', rootTopic }, { rootTopic: t('other') }], entries: {} };
const view = (selection: string[] = [], root = 'r') => ({ workbook, sheetIndex: 0, root, selection });

test('the whole map is one piece, or the branch that is shown', () => {
  expect(piecesOf(view(), 'Plan', 'map')).toEqual([{ name: 'Plan', sheetIndex: 0, root: 'r', crop: null }]);
  expect(piecesOf(view([], 'r.0'), 'Plan', 'map')).toEqual([{ name: 'a', sheetIndex: 0, root: 'r.0', crop: null }]);
});

test('each selected topic is a piece, without those beneath another one', () => {
  expect(piecesOf(view(['r.0.0.0', 'r.2', 'r.0.0']), 'Plan', 'selected')).toEqual([
    { name: 'a0', sheetIndex: 0, root: 'r', crop: 'r.0.0' },
    { name: 'b', sheetIndex: 0, root: 'r', crop: 'r.2' },
  ]);
  expect(piecesOf(view(['r.0.0'], 'r.0'), 'Plan', 'selected')).toEqual([{ name: 'a0', sheetIndex: 0, root: 'r.0', crop: 'r.0.0' }]);
  expect(piecesOf(view(), 'Plan', 'selected')).toEqual([]);
});

test('each main branch is a piece with that branch in the center', () => {
  expect(piecesOf(view(), 'Plan', 'branches')).toEqual([
    { name: 'a', sheetIndex: 0, root: 'r.0', crop: null },
    { name: 'b', sheetIndex: 0, root: 'r.2', crop: null },
  ]);
  expect(piecesOf({ ...view(), sheetIndex: 1 }, 'Plan', 'branches')).toEqual([]);
});

test('each sheet is a piece', () => {
  expect(piecesOf(view(['r.0'], 'r.0'), 'Plan', 'sheets')).toEqual([
    { name: 'One', sheetIndex: 0, root: 'r', crop: null },
    { name: 'Sheet 2', sheetIndex: 1, root: 'r', crop: null },
  ]);
});

test('a cropped scene has one topic and what is beneath it, where it was', () => {
  const scene = buildScene(workbook.sheets[0]!, measure);
  const cropped = cropScene(scene, 'r.0');
  expect(cropped.nodes.map(node => node.key)).toEqual(['r.0', 'r.0.0', 'r.0.0.0', 'r.0.1']);
  expect(cropped.nodes).toEqual(scene.nodes.filter(node => node.key.startsWith('r.0')));
  expect(cropped.edges.map(edge => edge.key)).toEqual(['r.0.0', 'r.0.0.0', 'r.0.1']);
  const boxes = cropped.nodes.map(node => node.box);
  const [left, right] = [Math.min(...boxes.map(box => box.x)), Math.max(...boxes.map(box => box.x + box.w))];
  expect(Math.abs(cropped.bounds.x - left)).toBeLessThanOrEqual(1); // half a line around them
  expect(Math.abs(cropped.bounds.x + cropped.bounds.w - right)).toBeLessThanOrEqual(1);
  expect(cropped.background).toBe(scene.background);
  // The central topic itself comes without the topics that float around it.
  expect(cropScene(scene, 'r').nodes.map(node => node.key)).toEqual(scene.nodes.map(node => node.key).filter(key => !key.startsWith('f')));
});

test('file names are safe on every system and all different', () => {
  const titles = ['a/b', 'Plan', 'plan', '', 'x\ny', 'é'.repeat(300), '..', 'CON'];
  const names = fileNames(titles, 'png');
  expect(names).toHaveLength(8);
  expect(new Set(names.map(name => name.toLowerCase())).size).toBe(8);
  for (const name of names) {
    expect(name).toMatch(/^[^/\\:*?"<>|\u0000-\u001f\u007f]+\.png$/);
    expect(new TextEncoder().encode(name).length).toBeLessThanOrEqual(120);
    expect(name).not.toMatch(/^(\.|con\.)|[ .]\.png$/i);
  }
  expect(names.slice(0, 5)).toEqual(['a b.png', 'Plan.png', 'plan 2.png', 'Untitled.png', 'x y.png']);
  expect(names[6]).toBe('Untitled 2.png');
});

test('a numbered name never meets another title, and long ones stay short', () => {
  expect(fileNames(['a', 'a 2', 'a', 'A'], 'md')).toEqual(['a.md', 'a 2.md', 'a 3.md', 'A 4.md']);
  const long = fileNames(Array.from({ length: 12 }, () => '😀'.repeat(100)), 'xmind');
  expect(new Set(long).size).toBe(12);
  for (const name of long) {
    expect(new TextEncoder().encode(name).length).toBeLessThanOrEqual(120);
    expect(name.isWellFormed()).toBe(true);
  }
  expect(fileNames(['😀👨‍👩‍👧 family', 'evil\u202egnp.exe', 'half \ud83d'], 'svg')).toEqual(['😀👨‍👩‍👧 family.svg', 'evilgnp.exe.svg', 'half.svg']);
});

test('several files become one zip', () => {
  const files = { 'größe.md': new Uint8Array([1, 2]), 'b.png': new Uint8Array([3]) };
  expect(unzipSync(zipFiles(files))).toEqual(files);
});

test('a title that is not text counts as none', () => {
  const rootTopic = { title: 'root', children: { attached: [{ title: 2027 as unknown as string }] } };
  const workbook = { sheets: [{ title: 'S', rootTopic }], entries: {} };
  const [piece] = piecesOf({ workbook, sheetIndex: 0, root: 'r', selection: [] }, 'map', 'branches');
  expect(piece!.name).toBe('');
  expect(pieceWorkbook(workbook, piece!).sheets[0]).toMatchObject({ title: 'S', rootTopic: { title: 2027 } });
});

test('a cropped scene has a summary only with all it sums up', () => {
  const id = (title: string, ...attached: Topic[]): Topic => ({ ...t(title, ...attached), id: title });
  const p: Topic = { ...id('p', id('a', id('a0')), id('b')), summaries: [{ range: '(0,1)', topicId: 'sum' }], boundaries: [{ range: '(0,0)' }] };
  p.children!.summary = [id('sum', id('more'))];
  const scene = buildScene({ rootTopic: t('root', p), relationships: [{ end1Id: 'a', end2Id: 'a0' }, { end1Id: 'a', end2Id: 'sum' }] }, measure);
  const kept = (key: string) => {
    const { groups, relationships } = cropScene(scene, key);
    return [...groups, ...relationships].map(each => each.key).sort();
  };
  expect(kept('r.0')).toEqual(['boundary:r.0:0', 'relationship:0', 'relationship:1', 'summary:r.0:0']);
  expect(kept('r.0.0')).toEqual(['relationship:0']);
  expect(kept('r.0.s0')).toEqual([]);
  expect(cropScene(scene, 'r.0.s0').nodes.map(({ topic }) => topic.title)).toEqual(['sum', 'more']);
});

test('topics shown like main branches are pieces like them', () => {
  const rootTopic: Topic = { title: 'root', children: { attached: [t('a')], summary: [t('lost')] } };
  const pieces = piecesOf({ workbook: { sheets: [{ rootTopic }], entries: {} }, sheetIndex: 0, root: 'r', selection: [] }, 'Plan', 'branches');
  expect(pieces.map(({ name, root }) => [name, root])).toEqual([['a', 'r.0'], ['lost', 'r.s0']]);
});
