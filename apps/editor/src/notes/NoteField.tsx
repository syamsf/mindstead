import { cleanAddress, numbersOf, writeNote, type Block, type Marks, type Span } from '@mindmap/core';
import { useEffect, useEffectEvent, useImperativeHandle, useLayoutEffect, useRef, useState, type MouseEvent, type ReactNode, type Ref } from 'react';
import { flushSync } from 'react-dom';
import { IS_MAC } from '../keyboard.ts';
import { newMark, useLastChance } from '../panel/fields.tsx';
import {
  activeKind,
  activeMarks,
  breakLine,
  eraseBack,
  eraseForward,
  indent,
  insert,
  insertBlocks,
  lengthOf,
  selectedBlocks,
  startAt,
  toggleKind,
  toggleMark,
  type NoteState,
  type Point,
} from './model.ts';
import { joined, readHtml, readText } from './read.ts';

interface Props {
  ref: Ref<{ focus: () => void }>;
  blocks: Block[];
  /** Everything changed in one visit to the field has the same `merge` mark. */
  onChange: (blocks: Block[], merge: string) => void;
}

/** A pause this long while typing hands over what is there, so that it gets saved. */
const PAUSE = 1_000;
const MAX_UNDO = 500;

const isBlank = (blocks: Block[]) => blocks.every(({ spans }) => spans.every(({ text }) => text.trim() === ''));
const isSame = (a: Block[], b: Block[]) => a === b || writeNote(a).html === writeNote(b).html;

/**
 * A field for text with simple formatting. The browser never changes it by itself: every key goes to the
 * note, and the field is drawn from that. Only input methods write into it directly, and are read back.
 */
export function NoteField({ ref, blocks, onChange }: Props) {
  const field = useRef<HTMLDivElement>(null);
  const [, setVersion] = useState(0);
  const note = useRef(startAt(blocks));
  /** What the topic has. */
  const kept = useRef(blocks);
  const visit = useRef('');
  const past = useRef<NoteState[]>([]);
  const future = useRef<NoteState[]>([]);
  /** Whether the last change was a letter, which the next one joins as one step to undo. */
  const isTyping = useRef(false);
  const isComposing = useRef(false);
  const pause = useRef<ReturnType<typeof setTimeout>>(undefined);

  useImperativeHandle(ref, () => ({
    focus() {
      field.current!.focus();
      field.current!.scrollIntoView?.({ block: 'nearest' });
    },
  }));

  function draw() {
    drawBlocks(field.current!, note.current.blocks);
    if (document.activeElement === field.current) showSelection(field.current!, note.current);
    setVersion(version => version + 1);
  }

  const commit = useEffectEvent(() => {
    clearTimeout(pause.current);
    if (isSame(kept.current, note.current.blocks)) return;
    kept.current = note.current.blocks;
    onChange(note.current.blocks, visit.current);
  });

  /** At once, because a letter typed before the topic is drawn again would look like it came too late. */
  const onPause = () => flushSync(() => commit());

  /** Goes on from another state of the note, which undo inside the field can take back. */
  function apply(next: NoteState, isLetter = false) {
    if (next.blocks !== note.current.blocks) {
      if (!(isLetter && isTyping.current)) past.current = [...past.current.slice(-MAX_UNDO), note.current];
      future.current = [];
      isTyping.current = isLetter;
      clearTimeout(pause.current);
      pause.current = setTimeout(onPause, PAUSE);
    }
    note.current = next;
    draw();
  }

  function travel(from: typeof past, to: typeof past) {
    const next = from.current.at(-1);
    if (!next) return;
    from.current = from.current.slice(0, -1);
    to.current = [...to.current, note.current];
    note.current = next;
    isTyping.current = false;
    clearTimeout(pause.current);
    pause.current = setTimeout(onPause, PAUSE);
    draw();
  }

  // The note can also change on the map, by an undo there.
  useLayoutEffect(() => {
    kept.current = blocks;
    const isKnown = isSame(blocks, note.current.blocks) || (isBlank(blocks) && isBlank(note.current.blocks));
    if (!isKnown) {
      note.current = startAt(blocks);
      [past.current, future.current] = [[], []];
      clearTimeout(pause.current);
    }
    draw();
  }, [blocks]);

  /** Takes over what is selected in the field now. */
  function readSelection() {
    const selection = getSelection();
    const element = field.current!;
    if (!selection || selection.rangeCount === 0 || document.activeElement !== element) return;
    const range = selection.getRangeAt(0);
    if (!element.contains(range.commonAncestorContainer)) return;
    moveTo(range);
  }
  function moveTo(range: StaticRange) {
    const [from, to] = [pointOf(field.current!, range.startContainer, range.startOffset), pointOf(field.current!, range.endContainer, range.endOffset)];
    const { from: oldFrom, to: oldTo } = note.current;
    if (isSamePoint(from, oldFrom) && isSamePoint(to, oldTo)) return;
    isTyping.current = false;
    note.current = { ...note.current, from, to, marks: null };
  }

  const onBeforeInput = useEffectEvent((event: InputEvent) => {
    if (isComposing.current || event.isComposing || event.inputType === 'insertCompositionText') return;
    event.preventDefault();
    readSelection();
    const { from, to } = note.current;
    const isCollapsed = isSamePoint(from, to);
    const isAtStart = isCollapsed && from.offset === 0;
    const target = event.getTargetRanges?.()[0];
    const text = event.data ?? event.dataTransfer?.getData('text/plain') ?? '';
    switch (event.inputType) {
      case 'insertText':
        return apply(insert(note.current, text), isCollapsed && !/\s/.test(text));
      case 'insertReplacementText': // a corrected word
        if (target) moveTo(target);
        return apply(insert(note.current, text));
      case 'insertParagraph':
      case 'insertLineBreak':
        return apply(breakLine(note.current));
      case 'deleteContentBackward':
        return apply(eraseBack(note.current));
      case 'deleteContentForward':
      case 'deleteContent':
      case 'deleteByCut':
        return apply(eraseForward(note.current));
      case 'formatBold':
        return apply(toggleMark(note.current, 'bold'));
      case 'formatItalic':
        return apply(toggleMark(note.current, 'italic'));
      case 'formatUnderline':
        return apply(toggleMark(note.current, 'underline'));
      case 'formatStrikeThrough':
        return apply(toggleMark(note.current, 'strike'));
      case 'historyUndo':
        return travel(past, future);
      case 'historyRedo':
        return travel(future, past);
      case 'deleteWordBackward':
      case 'deleteSoftLineBackward':
      case 'deleteHardLineBackward':
      case 'deleteWordForward':
      case 'deleteSoftLineForward':
      case 'deleteHardLineForward': {
        const isBack = event.inputType.endsWith('Backward');
        if (isCollapsed && target && !target.collapsed && !(isBack && isAtStart)) moveTo(target);
        return apply((isBack ? eraseBack : eraseForward)(note.current));
      }
    }
  });

  const onKeyDown = useEffectEvent((event: KeyboardEvent) => {
    if (isComposing.current || event.isComposing) return;
    readSelection();
    const isMod = IS_MAC ? event.metaKey && !event.ctrlKey : event.ctrlKey && !event.metaKey;
    const key = event.key.toLowerCase();
    if (key === 'tab' && !isMod && !event.altKey && activeKind(note.current) !== 'line') apply(indent(note.current, event.shiftKey ? -1 : 1));
    else if (!isMod || event.altKey) return;
    else if (key === 'b' || key === 'i' || key === 'u') apply(toggleMark(note.current, ({ b: 'bold', i: 'italic', u: 'underline' } as const)[key]));
    else if (key === 'z') travel(...((event.shiftKey ? [future, past] : [past, future]) as [typeof past, typeof past]));
    else if (key === 'y') travel(future, past);
    else return;
    event.preventDefault();
  });

  const onClipboard = useEffectEvent((event: ClipboardEvent) => {
    const data = event.clipboardData;
    if (!data) return;
    event.preventDefault();
    readSelection();
    if (event.type === 'paste') {
      const { blocks: pasted } = readHtml(data.getData('text/html'));
      const text = data.getData('text/plain');
      if (pasted.length === 0 && text === '') return; // such as a picture, which takes the place of nothing
      return apply(insertBlocks(note.current, pasted.length > 0 ? pasted : readText(text)));
    }
    const { from, to } = note.current;
    if (isSamePoint(from, to)) return;
    const chosen = selectedBlocks(note.current);
    // Part of a line is only text, and not an item of a list.
    const { plain, html } = writeNote(chosen.length === 1 ? chosen.map(block => ({ ...block, kind: 'line' })) : chosen);
    data.setData('text/plain', plain);
    data.setData('text/html', html);
    if (event.type === 'cut') apply(insertBlocks(note.current, []));
  });

  const onComposition = useEffectEvent((event: CompositionEvent) => {
    if (event.type === 'compositionstart') {
      readSelection();
      isComposing.current = true;
      return;
    }
    isComposing.current = false;
    const element = field.current!;
    const range = getSelection()?.rangeCount ? getSelection()!.getRangeAt(0) : null;
    const read = readDrawn(element);
    const at = range && element.contains(range.endContainer) ? pointOf(element, range.endContainer, range.endOffset) : { block: read.length - 1, offset: lengthOf(read.at(-1)!) };
    drawnIn.delete(element); // the browser has changed it
    apply({ blocks: read, from: at, to: at, marks: null });
  });

  const onSelection = useEffectEvent(() => {
    if (isComposing.current || document.activeElement !== field.current) return;
    readSelection();
    setVersion(version => version + 1);
  });

  useLastChance(() => commit());

  useEffect(() => {
    const element = field.current!;
    // React's own version of this event is made up from others, and has no kinds.
    const events: [string, (event: never) => void][] = [
      ['beforeinput', (event: InputEvent) => onBeforeInput(event)],
      ['keydown', (event: KeyboardEvent) => onKeyDown(event)],
      ['compositionstart', (event: CompositionEvent) => onComposition(event)],
      ['compositionend', (event: CompositionEvent) => onComposition(event)],
      ...['copy', 'cut', 'paste'].map((name): [string, (event: never) => void] => [name, (event: ClipboardEvent) => onClipboard(event)]),
    ];
    for (const [name, listener] of events) element.addEventListener(name, listener as EventListener);
    const select = () => onSelection();
    document.addEventListener('selectionchange', select);
    return () => {
      for (const [name, listener] of events) element.removeEventListener(name, listener as EventListener);
      document.removeEventListener('selectionchange', select);
    };
  }, []);

  const last = useRef<() => void>(null);
  useLayoutEffect(() => void (last.current = () => {
    clearTimeout(pause.current);
    if (!isSame(kept.current, note.current.blocks)) onChange(note.current.blocks, visit.current);
  }));
  useLayoutEffect(() => () => last.current!(), []);

  const [marks, kind] = [activeMarks(note.current), activeKind(note.current)];
  const button = (label: string, isOn: boolean, change: (state: NoteState) => NoteState, picture: ReactNode) => (
    <button
      type="button"
      className="small icon"
      aria-label={label}
      title={label}
      aria-pressed={isOn}
      onClick={() => {
        field.current!.focus();
        showSelection(field.current!, note.current);
        apply(change(note.current));
      }}
    >
      {picture}
    </button>
  );
  /** The field keeps the focus, and with it what is selected. */
  const stay = (event: MouseEvent) => {
    event.preventDefault();
    event.stopPropagation();
  };

  return (
    <>
      <div className="row-fields" role="toolbar" aria-label="Formatting" onMouseDown={stay}>
        {button('Bold', marks.bold === true, state => toggleMark(state, 'bold'), <b>B</b>)}
        {button('Italic', marks.italic === true, state => toggleMark(state, 'italic'), <i>I</i>)}
        {button('Underline', marks.underline === true, state => toggleMark(state, 'underline'), <u>U</u>)}
        {button('Strikethrough', marks.strike === true, state => toggleMark(state, 'strike'), <s>S</s>)}
        {button('Bulleted list', kind === 'bullet', state => toggleKind(state, 'bullet'), <ListIcon path="M2 4h.01M2 8h.01M2 12h.01" />)}
        {button('Numbered list', kind === 'number', state => toggleKind(state, 'number'), <ListIcon path="M1.500 2.500 2.500 2v4M1.500 10h1.500l-1.500 3h1.500" />)}
      </div>
      <div
        ref={field}
        className="note-field"
        role="textbox"
        aria-multiline="true"
        aria-label="Note"
        tabIndex={0}
        contentEditable
        suppressContentEditableWarning
        data-empty={isBlank(note.current.blocks) && note.current.blocks.length === 1 && kind === 'line'}
        onFocus={() => (visit.current = newMark())}
        onBlur={() => commit()}
        onClick={event => {
          const href = (event.target as Element).closest('a')?.getAttribute('href');
          const address = href && (IS_MAC ? event.metaKey : event.ctrlKey) ? cleanAddress(href) : null;
          if (address) window.open(address, '_blank', 'noopener,noreferrer');
        }}
      />
    </>
  );
}

const ListIcon = ({ path }: { path: string }) => (
  <svg width="16" height="16" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
    <path d={`${path}M6 4h8M6 8h8M6 12h8`} />
  </svg>
);

/* ---------- between the note and the page ---------- */

const isSamePoint = (a: Point, b: Point) => a.block === b.block && a.offset === b.offset;

/** What each line in a field was drawn from, so that only lines that changed are drawn again. */
const drawnIn = new WeakMap<HTMLElement, { block: Block; number: number }[]>();

function drawBlocks(field: HTMLElement, blocks: Block[]): void {
  const numbers = numbersOf(blocks);
  const before = drawnIn.get(field) ?? [];
  const isUnchanged = (i: number) => before[i]?.block === blocks[i] && before[i]?.number === numbers[i] && field.children[i] !== undefined;
  blocks.forEach((block, i) => {
    if (isUnchanged(i)) return;
    const line = lineFor(block, numbers[i]!);
    if (field.children[i]) field.children[i].replaceWith(line);
    else field.append(line);
  });
  while (field.childNodes.length > blocks.length) field.lastChild!.remove();
  drawnIn.set(field, blocks.map((block, i) => ({ block, number: numbers[i]! })));
}

function lineFor({ kind, level, spans }: Block, number: number): HTMLElement {
  const line = document.createElement('div');
  line.dataset.kind = kind;
  line.dataset.level = String(level);
  if (kind !== 'line') {
    line.dataset.sign = kind === 'bullet' ? '•' : `${number}.`;
    line.style.marginInlineStart = `${18 * (level + 1)}px`;
  }
  line.append(...(spans.length > 0 ? spans.map(spanFor) : [document.createElement('br')]));
  return line;
}

const TAGS = { bold: 'strong', italic: 'em', underline: 'u', strike: 's' } as const;

function spanFor(span: Span): Node {
  let node: Node = document.createTextNode(span.text);
  const wrap = (tag: string) => {
    const element = document.createElement(tag);
    element.append(node);
    node = element;
    return element;
  };
  for (const [mark, tag] of Object.entries(TAGS)) if (span[mark as keyof typeof TAGS]) wrap(tag);
  if (span.href !== undefined) {
    const link = wrap('a') as HTMLAnchorElement;
    link.href = span.href;
    link.title = `${span.href}\n${IS_MAC ? 'Cmd' : 'Ctrl'}+click to open`;
  }
  return node;
}

/** Reads back what an input method has written. */
function readDrawn(field: HTMLElement): Block[] {
  const blocks = [...field.children].map((line): Block => {
    const { kind, level } = (line as HTMLElement).dataset;
    const spans: Span[] = [];
    const walk = (node: Node, marks: Marks) => {
      if (node.nodeType === Node.TEXT_NODE) return void spans.push({ text: (node.nodeValue ?? '').replace(/[\r\n]+/g, ' ').replaceAll('\u00a0', ' '), ...marks });
      const tag = node.nodeName.toLowerCase();
      const mark = Object.entries(TAGS).find(([, other]) => other === tag)?.[0];
      const address = tag === 'a' ? cleanAddress((node as Element).getAttribute('href') ?? '') : null;
      const inner = { ...marks, ...(mark && { [mark]: true }), ...(address && { href: address }) };
      for (const child of node.childNodes) walk(child, inner);
    };
    walk(line, {});
    return { kind: kind === 'bullet' || kind === 'number' ? kind : 'line', level: Number(level ?? 0), spans: joined(spans) };
  });
  return blocks.length > 0 ? blocks : [{ kind: 'line', level: 0, spans: joined([{ text: field.textContent ?? '' }]) }];
}

function pointOf(field: HTMLElement, node: Node, offset: number): Point {
  const lines = [...field.children];
  if (node === field) {
    if (offset < lines.length) return { block: offset, offset: 0 };
    return { block: Math.max(0, lines.length - 1), offset: lines.at(-1)?.textContent?.length ?? 0 };
  }
  const block = Math.max(0, lines.findIndex(line => line.contains(node)));
  const before = document.createRange();
  before.selectNodeContents(lines[block]!);
  before.setEnd(node, offset);
  return { block, offset: before.toString().length };
}

function placeFor(field: HTMLElement, { block, offset }: Point): [Node, number] {
  const line = field.children[block] ?? field;
  const texts = document.createTreeWalker(line, NodeFilter.SHOW_TEXT);
  let left = offset;
  let last: Node | null = null;
  while (texts.nextNode()) {
    last = texts.currentNode;
    const { length } = last.nodeValue!;
    if (left <= length) return [last, left];
    left -= length;
  }
  return last ? [last, last.nodeValue!.length] : [line, 0];
}

function showSelection(field: HTMLElement, { from, to }: NoteState): void {
  const selection = getSelection();
  if (!selection) return;
  const [start, end] = [placeFor(field, from), placeFor(field, to)];
  const range = selection.rangeCount > 0 ? selection.getRangeAt(0) : null;
  const isThere = range?.startContainer === start[0] && range.startOffset === start[1] && range.endContainer === end[0] && range.endOffset === end[1];
  if (!isThere) selection.setBaseAndExtent(...start, ...end);
  // Browsers only bring the cursor into view when they moved it themselves.
  const line = field.children[to.block];
  if (line && isSamePoint(from, to) && field.scrollHeight > field.clientHeight) line.scrollIntoView?.({ block: 'nearest' });
}
