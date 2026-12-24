import { expect, test } from 'vitest';
import type { Sheet, Topic } from '../src/index.ts';
import { newId } from '../src/edit/id.ts';
import { addChild, addFloating, addParent, addSibling, setFolded, setTitle, type Edit } from '../src/edit/topics.ts';
import { topicAt } from '../src/topic/path.ts';
import { deepFreeze } from './helpers.ts';

const leaf = (title: string): Topic => ({ id: title, title });
const sheet: Sheet = deepFreeze({
  id: 'sheet',
  rootTopic: {
    title: 'root',
    children: {
      attached: [{ ...leaf('a'), notes: { plain: { content: 'n' } }, children: { attached: [leaf('a0'), leaf('a1')] } }, leaf('b')],
      detached: [{ ...leaf('f'), position: { x: 10, y: 20 }, children: { attached: [leaf('f0')] } }],
    },
  },
});
const titles = (s: Sheet, key: string) => (topicAt(s, key)?.children?.attached ?? []).map(t => t.title);
const selected = (edit: Edit | null) => topicAt(edit!.sheet, edit!.selection[0]!)!;

test('changes a title and its rich twin, nothing else', () => {
  const plain = setTitle(sheet, 'r.0', 'A')!;
  expect(selected(plain)).toEqual({ ...topicAt(sheet, 'r.0'), title: 'A' });
  expect(selected(plain).notes).toBe(topicAt(sheet, 'r.0')!.notes);
  expect(plain.selection).toEqual(['r.0']);

  const rich: Sheet = deepFreeze({ rootTopic: { title: 'x y', attributedTitle: [{ text: 'x ' }, { text: 'y', 'fo:color': '#f00' }] } });
  expect(setTitle(rich, 'r', 'new')!.sheet.rootTopic).toEqual({ title: 'new', attributedTitle: [{ text: 'new' }] });
});

test('a title that was only looked at keeps its formatting, whatever its line breaks are', () => {
  const rich: Sheet = deepFreeze({ rootTopic: { title: 'x\r\ny', attributedTitle: [{ text: 'x\r\n', 'fo:color': '#f00' }, { text: 'y' }] } });
  expect(setTitle(rich, 'r', 'x\ny')).toBeNull(); // as text fields give it back
  expect(setTitle(rich, 'r', 'x\nyz')!.sheet.rootTopic).toEqual({ title: 'x\nyz', attributedTitle: [{ text: 'x\nyz' }] });
});

test('a placeholder title stops being one once it is edited', () => {
  const fresh: Sheet = deepFreeze({ rootTopic: { title: 'Topic', titleUnedited: true } });
  expect(setTitle(fresh, 'r', 'Mine')!.sheet.rootTopic).toEqual({ title: 'Mine' });
});

test('nothing to change gives null', () => {
  expect(setTitle(sheet, 'r.0', 'a')).toBeNull();
  expect(setTitle({ rootTopic: {} }, 'r', '')).toBeNull();
  expect(setTitle(sheet, 'r.9', 'x')).toBeNull();
  for (const result of [addChild(sheet, 'r.9'), addSibling(sheet, 'r.9', 'after'), addParent(sheet, 'r.9')]) expect(result).toBeNull();
  expect(addParent(sheet, 'r')).toBeNull();
});

test('adds a subtopic at the end', () => {
  const edit = addChild(sheet, 'r.0')!;
  expect(titles(edit.sheet, 'r.0')).toEqual(['a0', 'a1', 'Subtopic 3']);
  expect(edit.selection).toEqual(['r.0.2']);
  expect(selected(edit)).toEqual({ id: expect.stringMatching(/^[0-9a-f-]{36}$/), title: 'Subtopic 3' });
  expect(titles(addChild(sheet, 'r')!.sheet, 'r')).toEqual(['a', 'b', 'Main topic 3']);
  expect(titles(addChild(sheet, 'r.1')!.sheet, 'r.1')).toEqual(['Subtopic 1']);
  expect(titles(addChild(sheet, 'f0')!.sheet, 'f0')).toEqual(['f0', 'Subtopic 2']);
  expect(titles(addChild({ rootTopic: { children: null } }, 'r')!.sheet, 'r')).toEqual(['Main topic 1']);
});

test('adding to a collapsed topic expands it', () => {
  const folded = setFolded(sheet, ['r.0'], true)!.sheet;
  expect(topicAt(addChild(folded, 'r.0')!.sheet, 'r.0')).not.toHaveProperty('branch');
});

test('adds a topic before or after', () => {
  expect(titles(addSibling(sheet, 'r.0.0', 'after')!.sheet, 'r.0')).toEqual(['a0', 'Subtopic 3', 'a1']);
  const before = addSibling(sheet, 'r.0', 'before')!;
  expect(titles(before.sheet, 'r')).toEqual(['Main topic 3', 'a', 'b']);
  expect(before.selection).toEqual(['r.0']);
  expect(titles(addSibling(sheet, 'r', 'after')!.sheet, 'r')).toHaveLength(3);
  expect(titles(addSibling(sheet, 'f0', 'before')!.sheet, 'f0')).toEqual(['f0', 'Subtopic 2']);
});

test('adds a parent in the same place', () => {
  const edit = addParent(sheet, 'r.0.1')!;
  expect(titles(edit.sheet, 'r.0')).toEqual(['a0', 'Subtopic 3']);
  expect(titles(edit.sheet, 'r.0.1')).toEqual(['a1']);
  expect(edit.selection).toEqual(['r.0.1']);
  expect(topicAt(edit.sheet, 'r.0.1.0')).toBe(topicAt(sheet, 'r.0.1'));

  const floating = addParent(sheet, 'f0')!;
  expect(selected(floating)).toMatchObject({ title: 'Floating topic', position: { x: 10, y: 20 } });
  expect(topicAt(floating.sheet, 'f0.0')).toEqual({ ...leaf('f'), children: { attached: [leaf('f0')] } });
});

test('adds a floating topic', () => {
  const edit = addFloating(sheet, { x: 5, y: -6 });
  expect(edit.selection).toEqual(['f1']);
  expect(selected(edit)).toMatchObject({ title: 'Floating topic', position: { x: 5, y: -6 } });
  expect(addFloating({ rootTopic: {} }, { x: 0, y: 0 }).selection).toEqual(['f0']);
});

test('collapses and expands topics that have subtopics', () => {
  const folded = setFolded(sheet, ['r', 'r.0', 'r.1', 'f0'], true)!;
  expect(['r', 'r.0', 'r.1', 'f0'].map(key => topicAt(folded.sheet, key)!.branch)).toEqual([undefined, 'folded', undefined, 'folded']);
  expect(folded.selection).toEqual(['r', 'r.0', 'r.1', 'f0']);
  expect(setFolded(folded.sheet, ['r.0', 'f0'], false)!.sheet).toEqual(sheet);
  expect(setFolded(sheet, ['r.0'], false)).toBeNull();
  expect(setFolded(sheet, ['r.1'], true)).toBeNull();
  const foldedRoot: Sheet = { rootTopic: { branch: 'folded', children: { attached: [{}] } } };
  expect(setFolded(foldedRoot, ['r'], false)!.sheet.rootTopic).not.toHaveProperty('branch');
});

test('collapsing a topic takes the topics it hides out of the selection', () => {
  expect(setFolded(sheet, ['r', 'r.0.1', 'r.0', 'r.1'], true)!.selection).toEqual(['r', 'r.0', 'r.1']);
});

const unbalanced = (content: string, structureClass = 'org.xmind.ui.map.unbalanced'): Sheet =>
  deepFreeze({
    rootTopic: {
      structureClass,
      extensions: [{ provider: 'other' }, { provider: 'org.xmind.ui.map.unbalanced', content: [{ name: 'right-number', content }] }],
      children: { attached: ['a', 'b', 'c', 'd'].map(leaf) },
    },
  });
const rightNumber = (edit: Edit | null) =>
  (edit!.sheet.rootTopic.extensions![1]!.content as { name: string; content: unknown }[])[0]!.content;

test('new main topics join the side of the topic they were added to', () => {
  expect(rightNumber(addSibling(unbalanced('2'), 'r.1', 'after'))).toBe('3');
  expect(rightNumber(addSibling(unbalanced('2'), 'r.2', 'before'))).toBe('2');
  expect(rightNumber(addSibling(unbalanced('2'), 'r.0', 'before'))).toBe('3');
  expect(rightNumber(addSibling(unbalanced('2'), 'r.3', 'after'))).toBe('2');
  expect(rightNumber(addChild(unbalanced('2'), 'r'))).toBe('2');
  expect(rightNumber(addChild(unbalanced('4'), 'r'))).toBe('5');
  expect(rightNumber(addChild(unbalanced('2'), 'r.0'))).toBe('2');
  expect(rightNumber(addSibling(unbalanced('-1'), 'r.0', 'before'))).toBe('-1');
  expect(rightNumber(addSibling(unbalanced('2', 'org.xmind.ui.map.clockwise'), 'r.0', 'before'))).toBe('2');
});

test('ids are unique UUIDs', () => {
  const ids = Array.from({ length: 1000 }, newId);
  expect(new Set(ids).size).toBe(1000);
  for (const id of ids) expect(id).toMatch(/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/);
});
