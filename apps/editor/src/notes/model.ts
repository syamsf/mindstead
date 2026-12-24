import { withSoundLevels, type Block, type Marks, type Span } from '@mindmap/core';
import { joined } from './read.ts';

/** A place in a note. `offset` counts UTF-16 units, as browsers do. */
export interface Point {
  block: number;
  offset: number;
}

export interface NoteState {
  blocks: Block[];
  /** The selection, with `from` never after `to`. */
  from: Point;
  to: Point;
  /** How the next letters typed will look, if that was chosen before typing them. */
  marks: Marks | null;
}

const graphemes = new Intl.Segmenter(undefined, { granularity: 'grapheme' });

export const startAt = (blocks: Block[]): NoteState => ({ blocks, from: { block: 0, offset: 0 }, to: { block: 0, offset: 0 }, marks: null });
export const lengthOf = ({ spans }: Block) => spans.reduce((sum, { text }) => sum + text.length, 0);
export const textOf = ({ spans }: Block) => spans.map(({ text }) => text).join('');
const isCollapsed = ({ from, to }: NoteState) => from.block === to.block && from.offset === to.offset;

function cut(spans: Span[], start: number, end = Infinity): Span[] {
  let at = 0;
  return spans.flatMap(span => {
    const piece = span.text.slice(Math.max(0, start - at), Math.max(0, end - at));
    at += span.text.length;
    return piece === '' ? [] : [{ ...span, text: piece }];
  });
}

/** Puts blocks in the place of the selection. The first one goes on the line where it starts. */
export function insertBlocks({ blocks, from, to }: NoteState, added: Block[]): NoteState {
  const [first, last] = [blocks[from.block]!, blocks[to.block]!];
  const [head, tail] = [cut(first.spans, 0, from.offset), cut(last.spans, to.offset)];
  const middle = added.map(block => ({ ...block }));
  if (middle.length === 0) middle.push({ kind: first.kind, level: first.level, spans: [] });
  // An empty line takes on the kind of what is put there, and any other keeps its own.
  if (head.length > 0 || first.kind !== 'line' || added.length === 0) middle[0] = { ...middle[0]!, kind: first.kind, level: first.level };
  middle[0]!.spans = joined([...head, ...middle[0]!.spans]);
  const end = middle.length - 1;
  const at = { block: from.block + end, offset: lengthOf(middle[end]!) };
  middle[end]!.spans = joined([...middle[end]!.spans, ...tail]);
  return { blocks: withSoundLevels(blocks.toSpliced(from.block, to.block - from.block + 1, ...middle)), from: at, to: at, marks: null };
}

/** How text typed here looks: like what is before it, or at the start of a line like what follows. */
function marksAt({ blocks, from, marks }: NoteState): Marks {
  if (marks) return marks;
  const { spans } = blocks[from.block]!;
  const [before, after] = [cut(spans, 0, from.offset).at(-1), cut(spans, from.offset)[0]];
  const { text: _, href, ...looks } = before ?? after ?? { text: '' };
  // Text next to a link does not belong to it.
  return href !== undefined && before?.href === href && after?.href === href ? { ...looks, href } : looks;
}

export function insert(state: NoteState, text: string): NoteState {
  const marks = marksAt(state);
  const lines = text.split(/\r\n|[\r\n\u2028\u2029]/).map((line): Block => ({ kind: 'line', level: 0, spans: joined([{ ...marks, text: line.replaceAll('\t', '    ') }]) }));
  const { kind, level } = state.blocks[state.from.block]!;
  return insertBlocks(state, lines.map(line => ({ ...line, kind, level })));
}

export function breakLine(state: NoteState): NoteState {
  const { block } = state.from;
  const { kind, level, spans } = state.blocks[block]!;
  if (isCollapsed(state) && kind !== 'line' && spans.length === 0) return level > 0 ? indent(state, -1) : toggleKind(state, kind);
  const empty: Block = { kind, level, spans: [] };
  const next = insertBlocks(state, [empty, empty]);
  return { ...next, marks: state.marks };
}

/** Deletes the selection, or what is before it. */
export function eraseBack(state: NoteState): NoteState {
  if (!isCollapsed(state)) return insertBlocks(state, []);
  const { block, offset } = state.from;
  const here = state.blocks[block]!;
  if (offset === 0 && here.kind !== 'line') return here.level > 0 ? indent(state, -1) : toggleKind(state, here.kind);
  if (offset === 0) return block === 0 ? state : insertBlocks({ ...state, from: { block: block - 1, offset: lengthOf(state.blocks[block - 1]!) } }, []);
  const last = [...graphemes.segment(textOf(here).slice(0, offset))].at(-1)!;
  return insertBlocks({ ...state, from: { block, offset: last.index } }, []);
}

/** Deletes the selection, or what follows it. */
export function eraseForward(state: NoteState): NoteState {
  if (!isCollapsed(state)) return insertBlocks(state, []);
  const { block, offset } = state.from;
  const rest = textOf(state.blocks[block]!).slice(offset);
  if (rest === '') return state.blocks[block + 1] ? insertBlocks({ ...state, to: { block: block + 1, offset: 0 } }, []) : state;
  const [first] = graphemes.segment(rest);
  return insertBlocks({ ...state, to: { block, offset: offset + first!.segment.length } }, []);
}

type Mark = 'bold' | 'italic' | 'underline' | 'strike';
const MARKS: Mark[] = ['bold', 'italic', 'underline', 'strike'];

/** The parts of each block that are selected, by the index of the block. */
function selectedSpans({ blocks, from, to }: NoteState): Span[] {
  return blocks.slice(from.block, to.block + 1).flatMap(({ spans }, i) => {
    const isLast = from.block + i === to.block;
    return cut(spans, i === 0 ? from.offset : 0, isLast ? to.offset : Infinity);
  });
}

/** The marks that all of the selected text has, or that the next letters will have. */
export function activeMarks(state: NoteState): Marks {
  const spans = isCollapsed(state) ? [marksAt(state)] : selectedSpans(state);
  return Object.fromEntries(MARKS.filter(mark => spans.length > 0 && spans.every(span => span[mark])).map(mark => [mark, true]));
}

export function toggleMark(state: NoteState, mark: Mark): NoteState {
  const isOn = activeMarks(state)[mark] === true;
  const change = <T extends Marks>({ [mark]: _, ...rest }: T) => ({ ...rest, ...(!isOn && { [mark]: true as const }) });
  if (isCollapsed(state)) return { ...state, marks: change(marksAt(state)) };
  const { from, to } = state;
  const blocks = state.blocks.map((block, i) => {
    if (i < from.block || i > to.block) return block;
    const [start, end] = [i === from.block ? from.offset : 0, i === to.block ? to.offset : Infinity];
    const { spans } = block;
    return { ...block, spans: joined([...cut(spans, 0, start), ...cut(spans, start, end).map(span => change(span) as Span), ...cut(spans, end)]) };
  });
  return { ...state, blocks };
}

const changeSelected = (state: NoteState, change: (block: Block) => Block): NoteState => ({
  ...state,
  blocks: withSoundLevels(state.blocks.map((block, i) => (i < state.from.block || i > state.to.block ? block : change(block)))),
});

/** Makes the selected lines a list, or takes the list away if they are one already. */
export function toggleKind(state: NoteState, kind: 'bullet' | 'number'): NoteState {
  const isOn = activeKind(state) === kind;
  return changeSelected(state, block => (isOn ? { ...block, kind: 'line', level: 0 } : { ...block, kind }));
}

/** The kind all of the selected lines have, or null. */
export function activeKind({ blocks, from, to }: NoteState): Block['kind'] | null {
  const kinds = new Set(blocks.slice(from.block, to.block + 1).map(({ kind }) => kind));
  return kinds.size === 1 ? [...kinds][0]! : null;
}

export function indent(state: NoteState, by: 1 | -1): NoteState {
  return changeSelected(state, block => (block.kind === 'line' ? block : { ...block, level: Math.max(0, block.level + by) }));
}

/** The selected part, for the clipboard. */
export function selectedBlocks({ blocks, from, to }: NoteState): Block[] {
  return blocks.slice(from.block, to.block + 1).map((block, i) => {
    const isLast = from.block + i === to.block;
    return { ...block, spans: cut(block.spans, i === 0 ? from.offset : 0, isLast ? to.offset : Infinity) };
  });
}
