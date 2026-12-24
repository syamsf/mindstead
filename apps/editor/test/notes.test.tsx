import * as fc from 'fast-check';
import { fireEvent, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, expect, test, vi } from 'vitest';
import { openXmind, withSoundLevels, writeNote, type Block, type Span, type Topic } from '@mindmap/core';
import { fixture } from '../../../packages/core/test/helpers.ts';
import * as files from '../src/files.ts';
import { activeMarks, breakLine, eraseBack, indent, insert, insertBlocks, startAt, toggleKind, toggleMark, type NoteState } from '../src/notes/model.ts';
import { readHtml, readNote } from '../src/notes/read.ts';
import { openMap, selected, t, topic } from './helpers.tsx';

afterEach(() => {
  vi.restoreAllMocks();
  localStorage.clear();
});

const line = (text: string, more: Partial<Block> = {}): Block => ({ kind: 'line', level: 0, spans: text === '' ? [] : [{ text }], ...more });
const texts = (blocks: Block[]) => blocks.map(({ spans }) => spans.map(({ text }) => text).join(''));

/* ---------- reading ---------- */

const mark = fc.option(fc.constant(true as const), { nil: undefined });
const span: fc.Arbitrary<Span> = fc
  .record({ text: fc.string({ unit: fc.constantFrom('a', 'b', ' ', ' ', '<', '&', '"', 'ü', '👍', '•'), minLength: 1, maxLength: 6 }), bold: mark, italic: mark, underline: mark, strike: mark, href: fc.option(fc.constantFrom('https://example.com/?a=1&b=2', 'mailto:me@example.com'), { nil: undefined }) })
  .map(all => Object.fromEntries(Object.entries(all).filter(([, value]) => value !== undefined)) as unknown as Span);
const looks = ({ text: _, ...marks }: Span) => JSON.stringify(marks);
const merged = (spans: Span[]) =>
  spans.reduce<Span[]>((list, next) => {
    const last = list.at(-1);
    return last && looks(last) === looks(next) ? [...list.slice(0, -1), { ...last, text: last.text + next.text }] : [...list, next];
  }, []);
const blocks = fc
  .array(fc.record({ kind: fc.constantFrom('line' as const, 'bullet' as const, 'number' as const), level: fc.nat(3), spans: fc.array(span, { maxLength: 4 }).map(merged) }), { minLength: 1, maxLength: 8 })
  .map(withSoundLevels);

test('what is written is read the same', async () => {
  await fc.assert(
    fc.property(blocks, note => {
      expect(readHtml(writeNote(note).html)).toEqual({ blocks: note, isSimplified: false });
    }),
    { numRuns: 500 },
  );
});

test('reads the notes of XMind in all their forms', () => {
  const notes = ['xmind-2026', 'xmind-zen'].flatMap(name => {
    const found: unknown[] = [];
    const walk = (item: Topic) => {
      if (item.notes) found.push(item.notes);
      Object.values(item.children ?? {}).flatMap(list => list ?? []).forEach(walk);
    };
    openXmind(fixture(name)).sheets.forEach(sheet => walk(sheet.rootTopic));
    return found.map(readNote);
  });
  expect(notes).toEqual([
    { blocks: [line('hello'), line('')], isSimplified: false },
    { blocks: [line('hello')], isSimplified: false },
    { blocks: [line('hello'), line('')], isSimplified: false },
    { blocks: [line('note info'), { ...line(''), spans: [{ text: 'new line of note', bold: true }] }], isSimplified: false },
    { blocks: [{ ...line(''), spans: [{ text: 'hello world', bold: true, italic: true, underline: true }] }], isSimplified: false },
  ]);
  expect(readNote({ plain: { content: 'a\nb\n' } }).blocks).toEqual([line('a'), line('b')]);
  expect(readNote(undefined).blocks).toEqual([line('')]);
  expect(readNote({ realHTML: { content: '' }, plain: { content: 'a' } }).blocks).toEqual([line('a')]);
});

test.each([
  ['<img src=x onerror="alert(1)">after', ['after']],
  ['a<script>alert(1)</script>b<style>x{}</style>', ['ab']],
  ['<iframe src="https://example.com">x</iframe>text', ['text']],
  ['<a href="java\nscript:alert(1)">click</a>', ['click']],
  ['<a href="xap:resources/a">file</a>', ['file']],
  ['<h1>Big</h1><p style="color:red">red</p>', ['Big', 'red']],
  ['<table><tr><td>a</td><td>b</td></tr><tr><td>c</td></tr></table>', ['a b', 'c']],
  ['<svg onload="alert(1)"><text>x</text></svg><p>y</p>', ['y']],
])('%s leaves only text', (html, lines) => {
  const { blocks: read, isSimplified } = readHtml(html);
  expect(texts(read)).toEqual(lines);
  expect(isSimplified).toBe(true);
  expect(JSON.stringify(read)).not.toMatch(/href|script|onerror/);
});

test('reads what browsers and other programs write', () => {
  const read = (html: string) => readHtml(html).blocks;
  expect(texts(read('<p>one</p>\n  <p>two <b>three</b>\n four</p>'))).toEqual(['one', 'two three four']);
  expect(texts(read('a<br>b<br><br>'))).toEqual(['a', 'b', '']);
  expect(read('<b style="font-weight:normal"><span style="font-weight:700;font-style:italic">x</span>y</b>')[0]!.spans).toEqual([{ text: 'x', bold: true, italic: true }, { text: 'y' }]);
  expect(read('<ul><li><p>a</p></li><ul><li>b</li></ul></ul>')).toEqual([line('a', { kind: 'bullet' }), line('b', { kind: 'bullet', level: 1 })]);
  expect(texts(read('<pre>a\n  b</pre>'))).toEqual(['a', '  b']);
  expect(read('')).toEqual([]);
});

/* ---------- editing ---------- */

const at = (note: Block[], block: number, offset: number, toBlock = block, to = offset): NoteState => ({ ...startAt(note), from: { block, offset }, to: { block: toBlock, offset: to } });

test('typed text looks like the text before it', () => {
  const note: Block[] = [{ ...line(''), spans: [{ text: 'ab', bold: true }, { text: 'cd' }] }];
  expect(insert(at(note, 0, 2), 'X').blocks[0]!.spans).toEqual([{ text: 'abX', bold: true }, { text: 'cd' }]);
  expect(insert(at(note, 0, 0), 'X').blocks[0]!.spans).toEqual([{ text: 'Xab', bold: true }, { text: 'cd' }]);
  const typed = insert(insert(startAt([line('')]), 'a'), 'b');
  expect(typed).toMatchObject({ blocks: [line('ab')], from: { block: 0, offset: 2 }, to: { block: 0, offset: 2 } });
  const link: Block[] = [{ ...line(''), spans: [{ text: 'ab', href: 'https://x.y' }] }];
  expect(insert(at(link, 0, 2), 'c').blocks[0]!.spans).toEqual([{ text: 'ab', href: 'https://x.y' }, { text: 'c' }]); // after a link, not in it
  expect(insert(at(link, 0, 1), 'c').blocks[0]!.spans).toEqual([{ text: 'acb', href: 'https://x.y' }]);
});

test('typing replaces what is selected, also across lines', () => {
  const note = [line('one', { kind: 'bullet' }), line('two'), line('three')];
  expect(insert(at(note, 0, 1, 2, 3), 'X').blocks).toEqual([line('oXee', { kind: 'bullet' })]);
  expect(eraseBack(at(note, 0, 0, 2, 5)).blocks).toEqual([line('', { kind: 'bullet' })]);
});

test('marks are switched on and off, also before typing', () => {
  const note = [line('abcd'), line('ef')];
  const bold = toggleMark(at(note, 0, 2, 1, 1), 'bold');
  expect(bold.blocks).toEqual([{ ...line(''), spans: [{ text: 'ab' }, { text: 'cd', bold: true }] }, { ...line(''), spans: [{ text: 'e', bold: true }, { text: 'f' }] }]);
  expect(activeMarks(bold)).toEqual({ bold: true });
  expect(toggleMark(bold, 'bold').blocks).toEqual(note);
  const part = { ...bold, to: { block: 1, offset: 2 } };
  expect(activeMarks(part)).toEqual({});
  expect(toggleMark(part, 'bold').blocks[1]!.spans).toEqual([{ text: 'ef', bold: true }]);
  const pending = toggleMark(at(note, 0, 4), 'italic');
  expect(activeMarks(pending)).toEqual({ italic: true });
  expect(insert(pending, 'X').blocks[0]!.spans).toEqual([{ text: 'abcd' }, { text: 'X', italic: true }]);
});

test('Enter goes on with a list, and ends it on an empty item', () => {
  const list = [line('a', { kind: 'bullet' }), line('bc', { kind: 'bullet', level: 1 })];
  const split = breakLine(at(list, 1, 1));
  expect(split.blocks).toEqual([list[0], line('b', { kind: 'bullet', level: 1 }), line('c', { kind: 'bullet', level: 1 })]);
  expect(split.from).toEqual({ block: 2, offset: 0 });
  let state = breakLine(at(list, 1, 2));
  state = breakLine(state);
  expect(state.blocks[2]).toEqual(line('', { kind: 'bullet' }));
  state = breakLine(state);
  expect(state.blocks[2]).toEqual(line(''));
  expect(breakLine(state).blocks).toHaveLength(4);
});

test('Backspace first ends the list, and then joins lines', () => {
  const list = [line('a'), line('b', { kind: 'number' })];
  const ended = eraseBack(at(list, 1, 0));
  expect(ended.blocks).toEqual([line('a'), line('b')]);
  expect(eraseBack(ended)).toMatchObject({ blocks: [line('ab')], from: { block: 0, offset: 1 } });
  expect(eraseBack(at([line('a👍🏽')], 0, 5)).blocks).toEqual([line('a')]); // one visible character
  expect(eraseBack(at([line('')], 0, 0)).blocks).toEqual([line('')]);
});

test('lists and their levels', () => {
  const note = [line('a'), line('b'), line('c')];
  const list = toggleKind(at(note, 0, 0, 2, 1), 'bullet');
  expect(list.blocks.map(({ kind }) => kind)).toEqual(['bullet', 'bullet', 'bullet']);
  expect(toggleKind(list, 'bullet').blocks).toEqual(note);
  expect(toggleKind({ ...list, from: { block: 1, offset: 0 } }, 'number').blocks.map(({ kind }) => kind)).toEqual(['bullet', 'number', 'number']);
  const deeper = indent({ ...list, from: { block: 1, offset: 0 } }, 1);
  expect(deeper.blocks.map(({ level }) => level)).toEqual([0, 1, 1]);
  expect(indent(deeper, 1).blocks.map(({ level }) => level)).toEqual([0, 1, 2]);
  expect(indent(deeper, -1).blocks.map(({ level }) => level)).toEqual([0, 0, 0]);
  expect(indent({ ...list, to: { block: 0, offset: 0 } }, 1).blocks[0]!.level).toBe(0);
});

test('pasted blocks go in between', () => {
  const note = [line('ab')];
  expect(texts(insertBlocks(at(note, 0, 1), [line('X')]).blocks)).toEqual(['aXb']);
  const pasted = insertBlocks(at(note, 0, 1), [line('1', { kind: 'bullet' }), line('2', { kind: 'bullet' })]);
  expect(texts(pasted.blocks)).toEqual(['a1', '2b']);
  expect(pasted.from).toEqual({ block: 1, offset: 1 });
  expect(insertBlocks(startAt([line('')]), [line('1', { kind: 'bullet' })]).blocks).toEqual([line('1', { kind: 'bullet' })]);
  expect(insertBlocks(at(note, 0, 1), []).blocks).toEqual(note);
});

/* ---------- in the panel ---------- */

const panel = () => within(screen.getByRole('complementary', { name: 'Topic options' }));
const field = () => panel().getByRole('textbox', { name: 'Note' });
async function child(index: number): Promise<Topic> {
  const download = vi.spyOn(files, 'download').mockImplementation(() => {});
  fireEvent.click(screen.getByRole('button', { name: 'Download' }));
  await vi.waitFor(() => expect(download).toHaveBeenCalled());
  const [bytes] = download.mock.lastCall!;
  download.mockRestore();
  return openXmind(bytes).sheets[0]!.rootTopic.children!.attached![index]!;
}
const type = (text: string) => field().dispatchEvent(new InputEvent('beforeinput', { inputType: 'insertText', data: text, bubbles: true, cancelable: true }));
const noted = (title: string, content: string): Topic => ({ title, notes: { plain: { content } } });

test('the icon opens the note, whose section and panel may be closed', async () => {
  const user = userEvent.setup();
  localStorage.setItem('sections', '["note"]');
  await openMap(t('root', t('b'), noted('a', 'hello')));
  await user.click(screen.getByRole('button', { name: 'Panel' }));
  await user.click(within(topic('a') as unknown as HTMLElement).getByRole('button', { name: 'Open the note' }));
  expect(selected()).toEqual(['a']);
  expect(field()).toHaveFocus();
  expect(field()).toHaveTextContent('hello');
});

test('a note that is only looked at stays as it is', async () => {
  const user = userEvent.setup();
  await openMap(t('root', { title: 'a', notes: { plain: { content: 'x' }, realHTML: { content: '<p>x</p>' }, ops: 1 } }, t('b')));
  await user.click(topic('a'));
  field().focus();
  await user.click(topic('b'));
  expect(screen.getByRole('button', { name: 'Undo' })).toBeDisabled();
  expect((await child(0)).notes).toEqual({ plain: { content: 'x' }, realHTML: { content: '<p>x</p>' }, ops: 1 });
});

test('a typed note stays with its topic, as one step to undo', async () => {
  const user = userEvent.setup();
  await openMap(t('root', t('a'), t('b')));
  await user.click(topic('a'));
  field().focus();
  type('one');
  type(' two');
  await user.click(topic('b'));
  expect((await child(0)).notes).toMatchObject({ plain: { content: 'one two' } });
  expect(await child(1)).not.toHaveProperty('notes');
  await user.click(screen.getByRole('button', { name: 'Undo' }));
  expect(await child(0)).not.toHaveProperty('notes');
  expect(screen.getByRole('button', { name: 'Undo' })).toBeDisabled();
});

test('an undo on the map also shows in the field', async () => {
  const user = userEvent.setup();
  await openMap(t('root', noted('a', 'old')));
  await user.click(topic('a'));
  field().focus();
  type('new ');
  await user.click(screen.getByRole('button', { name: 'Undo' }));
  expect(field()).toHaveTextContent(/^old$/);
});

test('says when a note holds more than can be shown, and shows notes on the map', async () => {
  const user = userEvent.setup();
  await openMap(t('root', { title: 'a', notes: { realHTML: { content: '<p>text<img src="xap:resources/a.png"></p>' }, plain: { content: 'text' } } }));
  await user.click(topic('a'));
  expect(panel().getByText(/This note has pictures or formatting/)).toBeVisible();
  await user.click(panel().getByRole('checkbox', { name: 'Show on the map' }));
  expect(topic('a')).toHaveTextContent('text');
  expect((await child(0)).notesDisplay).toBe('block');
});

test('pasting something without text leaves the selected text alone', async () => {
  const user = userEvent.setup();
  await openMap(t('root', noted('a', 'old')));
  await user.click(topic('a'));
  field().focus();
  getSelection()!.selectAllChildren(field());
  const paste = (contents: Record<string, string>) =>
    fireEvent.paste(field(), { clipboardData: { files: [], getData: (type: string) => contents[type] ?? '' } });
  paste({});
  paste({ 'text/html': '<img src="x.png">' });
  expect(field()).toHaveTextContent(/^old$/);
  paste({ 'text/plain': 'new' });
  expect(field()).toHaveTextContent(/^new$/);
});
