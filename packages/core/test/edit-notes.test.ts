import { expect, test } from 'vitest';
import type { Sheet, Topic } from '../src/index.ts';
import { plainNote, setNote, showNote, writeNote, type Block } from '../src/edit/notes.ts';
import { buildScene } from '../src/scene/build.ts';
import { drawTopic } from '../src/scene/draw.ts';
import { deepFreeze } from './helpers.ts';

const line = (text: string, more: Partial<Block> = {}): Block => ({ kind: 'line', level: 0, spans: text === '' ? [] : [{ text }], ...more });
const sheetOf = (topic: Topic): Sheet => deepFreeze({ rootTopic: { title: 'root', children: { attached: [topic] } } });
const child = (sheet: Sheet) => sheet.rootTopic.children!.attached![0]!;

test('writes notes the way XMind does, as text and as simple HTML', () => {
  const blocks: Block[] = [
    { kind: 'line', level: 0, spans: [{ text: 'a <b> & ' }, { text: 'bold', bold: true, italic: true }] },
    line(''),
    line('one', { kind: 'bullet' }),
    line('deeper', { kind: 'number', level: 1 }),
    line('second', { kind: 'number', level: 1 }),
    line('two', { kind: 'bullet' }),
    { kind: 'line', level: 0, spans: [{ text: 'site', href: 'https://example.com/?a="1"&b' }] },
    line(' two  spaces '),
  ];
  const { sheet } = setNote(sheetOf({ title: 'a' }), 'r.0', blocks)!;
  expect(child(sheet).notes).toEqual({
    plain: { content: 'a <b> & bold\n\n• one\n  1. deeper\n  2. second\n• two\nsite\n two  spaces ' },
    realHTML: {
      content:
        '<div>a &lt;b&gt; &amp; <strong><em>bold</em></strong></div><div><br></div>' +
        '<ul><li>one<ol><li>deeper</li><li>second</li></ol></li><li>two</li></ul>' +
        '<div><a href="https://example.com/?a=%221%22&amp;b">site</a></div><div>&nbsp;two &nbsp;spaces&nbsp;</div>',
    },
  });
  expect(plainNote(child(sheet))).toContain('• one');
});

test('older twins of a changed note go, and an empty note goes altogether', () => {
  const old = { title: 'a', notes: { plain: { content: 'x' }, ops: { ops: [] }, html: { content: {} }, other: 1 }, notesDisplay: 'block' };
  const sheet = sheetOf(old);
  const changed = setNote(sheet, 'r.0', [line('y')])!.sheet;
  expect(child(changed).notes).toEqual({ plain: { content: 'y' }, realHTML: { content: '<div>y</div>' }, other: 1 });
  expect(setNote(changed, 'r.0', [line('y')])).toBeNull();
  expect(child(setNote(sheet, 'r.0', [line(''), line('  ')])!.sheet)).toEqual({ title: 'a' });
  expect(setNote(sheetOf({ title: 'a' }), 'r.0', [line('')])).toBeNull();
  expect(setNote(sheet, 'r.7', [line('y')])).toBeNull();
});

test('nothing unsafe is ever written', () => {
  const { html } = writeNote([{ kind: 'line', level: 0, spans: [{ text: '<script>\u0000\u0007', href: 'java\nscript:alert(1)' }] }]);
  expect(html).toBe('<div>&lt;script&gt;</div>');
});

test('levels never skip one', () => {
  const { html } = writeNote([line('a', { kind: 'bullet', level: 5 }), line('b', { kind: 'bullet', level: 9 }), line('c', { level: 3 })]);
  expect(html).toBe('<ul><li>a<ul><li>b</li></ul></li></ul><div>c</div>');
});

test('the text of a note comes from whatever form the file has', () => {
  const paragraphs = [{ spans: [{ text: 'one' }, { text: ' two' }] }, { spans: [{ text: 'three' }] }];
  expect(plainNote({ notes: { html: { content: { paragraphs } } } })).toBe('one two\nthree');
  expect(plainNote({ notes: { plain: { content: 'x\r\n\n' } } })).toBe('x');
  expect(plainNote({ notes: { plain: { content: 5 }, realHTML: 'x' } })).toBe('');
  expect(plainNote({})).toBe('');
});

test('a note can be shown on the map, where the topic grows with it', () => {
  const measure = (text: string) => text.length * 10;
  const text = Array.from({ length: 30 }, (_, i) => `line ${i}`).join('\n');
  const sheet = sheetOf({ title: 'a', notes: { plain: { content: text } } });
  const shown = showNote(sheet, ['r.0'], true)!.sheet;
  expect(child(shown).notesDisplay).toBe('block');
  const [before, after] = [sheet, shown].map(s => buildScene(s, measure).nodes.find(node => node.key === 'r.0')!) as [any, any];
  expect(before.flags).toContain('note');
  expect(after.flags).not.toContain('note');
  expect(after.size.note.lines).toHaveLength(12);
  expect(after.size.note.lines.at(-1)).toBe('line 11…');
  expect(after.box.h).toBeGreaterThan(before.box.h + 11 * 12);
  const drawn = JSON.stringify(drawTopic(after, { background: '#ffffff' }));
  expect(drawn).toContain('line 3');
  expect(drawTopic(after, { background: '#ffffff' }).find(shape => shape.tag === 'text')!.children![0]!.text).toBe('a'); // the title is still the first text
  expect(child(showNote(shown, ['r.0'], false)!.sheet)).not.toHaveProperty('notesDisplay');
  expect(showNote(sheet, ['r.0'], false)).toBeNull();
  expect(showNote(sheetOf({ title: 'a' }), ['r.0'], true)).toBeNull(); // nothing to show
});

test('items of a shown note keep their indent', () => {
  const sheet = sheetOf({ title: 'a', notes: { plain: { content: '• a\n  • b' } }, notesDisplay: 'block' });
  const node = buildScene(sheet, text => text.length * 6).nodes.find(({ key }) => key === 'r.0')!;
  expect(JSON.stringify(drawTopic(node, { background: '#ffffff' }))).toContain('\u00a0\u00a0• b');
});

test('long lines of a shown note are wrapped', () => {
  const sheet = sheetOf({ title: 'a', notes: { plain: { content: 'word '.repeat(60) } }, notesDisplay: 'block' });
  const node = buildScene(sheet, text => text.length * 6).nodes.find(({ key }) => key === 'r.0')!;
  expect(node.size.note!.lines.length).toBeGreaterThan(3);
  expect(node.size.w).toBeLessThan(400);
});
