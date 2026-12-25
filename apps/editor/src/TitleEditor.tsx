import { groupTitleBox, measureTopic, relationshipTitleBox, type MeasureText, type Rect, type SceneGroup, type SceneNode, type SceneRelationship, type TopicSize } from '@mindmap/core';
import { useEffect, useEffectEvent, useImperativeHandle, useRef, type ClipboardEvent, type CSSProperties, type KeyboardEvent, type Ref } from 'react';
import { commandFor, IS_MAC, type Command } from './keyboard.ts';
import type { Viewport } from './viewport.ts';

/** Start the next line, go back to the one before, or move this one in or out. */
export type LineStep = 'next' | 'back' | 'in' | 'out';
export type Titled = SceneNode | SceneGroup | SceneRelationship;

interface Props {
  ref: Ref<HTMLTextAreaElement>;
  /** What has the title that would be typed, if something is selected. */
  titled: Titled | null;
  viewport: Viewport;
  /** Where the title is, if not on the map. */
  place?: CSSProperties;
  measure: MeasureText;
  background: string;
  /** The title so far, or null while none is being typed. The field itself holds the real text. */
  draft: string | null;
  onDraft: (title: string) => void;
  onCommit: () => void;
  onCancel: () => void;
  /** Key presses while no title is being typed. */
  onCommand: (command: Command) => void;
  /** Given where titles are lines of a list. Enter then goes on to the next one, and Backspace in an empty one goes back. */
  onLine?: (step: LineStep) => void;
  /** While nothing can be changed, all keys are for others. */
  isOff?: boolean;
  /** How large its text is at least, whatever its topic has. Smaller text makes iPhones zoom the page. */
  leastSize?: number;
  /** Copy, cut and paste while no title is being typed. */
  onClipboard: (event: ClipboardEvent) => void;
}

/** Between the text and icons or a card beside it, in pixels of the map. */
const CLEAR = 2;

const LINE_END = /^\r?\n$/;

/** On a touch screen the keyboard should come up for typing only, not for every selected topic. */
export const HIDES_KEYBOARD = navigator.maxTouchPoints > 0 && window.matchMedia?.('(pointer: coarse)').matches;

/**
 * The field that receives everything typed on the map. It always has the focus, and is
 * invisible until the first letter arrives. Because that letter goes into a field that
 * was already there, input methods work and nothing typed quickly is lost.
 */
export function TitleEditor({ ref, titled, viewport, place, measure, background, draft, onDraft, onCommit, onCancel, onCommand, onLine, onClipboard, isOff = false, leastSize = 0 }: Props) {
  const isTyping = draft !== null;
  const clipboard = isTyping ? undefined : onClipboard;
  const own = useRef<HTMLTextAreaElement>(null);
  useImperativeHandle(ref, () => own.current!);

  /** Whether an input method started this title, so that giving up on it is giving up on the title. */
  const isStartedByMethod = useRef(false);

  /** Phones can say Shift is down when they only mean to write a capital letter next. A real key is pressed first. */
  const isShiftHeld = useRef(false);
  /** Whether the key being pressed adds a line to the title. */
  const isLineBreak = useRef(false);

  // On phones, keys can arrive as nothing but what they are about to do to the text. React has no event for that.
  const onBeforeInput = useEffectEvent((event: InputEvent) => {
    if (!onLine || !isTyping || event.isComposing) return;
    // Some keyboards write a line end as if it was a letter.
    const isEnter = event.inputType === 'insertLineBreak' || event.inputType === 'insertParagraph' || (event.inputType === 'insertText' && LINE_END.test(event.data ?? ''));
    const step = isEnter && !isLineBreak.current ? 'next' : event.inputType === 'deleteContentBackward' && own.current!.value === '' ? 'back' : null;
    if (!step) return;
    event.preventDefault();
    onLine(step);
  });
  useEffect(() => {
    const field = own.current!;
    const listener = (event: InputEvent) => onBeforeInput(event);
    field.addEventListener('beforeinput', listener);
    return () => field.removeEventListener('beforeinput', listener);
  }, []);

  /** An input method can end a word and its line at once. By then the line end is in the text, just before the cursor. */
  function onWord(field: HTMLTextAreaElement, word: string) {
    if (!onLine || !word.endsWith('\n')) return;
    const end = field.selectionEnd;
    if (field.value[end - 1] !== '\n') return;
    field.setRangeText('', end - 1, end, 'end');
    onLine('next');
  }

  function onKeyDown(event: KeyboardEvent) {
    if (event.key === 'Shift') isShiftHeld.current = true;
    isLineBreak.current = event.key === 'Enter' && event.shiftKey && isShiftHeld.current;
    if (isOff) return;
    // 229 marks keys an input method is using, also where isComposing is already false.
    if (event.nativeEvent.isComposing || event.keyCode === 229) return;
    if (onLine && event.key === 'Tab') {
      event.preventDefault();
      return onLine(event.shiftKey ? 'out' : 'in');
    }
    if (isTyping) {
      const step = !onLine ? null : event.key === 'Enter' && !isLineBreak.current ? 'next' : event.key === 'Backspace' && own.current!.value === '' ? 'back' : null;
      if (step) {
        event.preventDefault();
        return onLine!(step);
      }
      const isDone = event.key === 'Tab' || (event.key === 'Enter' && !isLineBreak.current);
      if (!isDone && event.key !== 'Escape') return;
      event.preventDefault();
      if (isDone) onCommit();
      else onCancel();
      return;
    }
    const command = commandFor(event, IS_MAC);
    // Space is for moving the map, and no form of Enter should start a title with an empty line.
    if (command || event.key === ' ' || event.key === 'Enter') event.preventDefault();
    if (command) onCommand(command);
  }

  return (
    <textarea
      ref={own}
      className="title-field"
      data-typing={isTyping}
      aria-label="Topic text"
      rows={1}
      autoComplete="off"
      enterKeyHint={onLine ? 'enter' : 'done'}
      inputMode={HIDES_KEYBOARD ? (isTyping ? 'text' : 'none') : undefined}
      readOnly={!titled}
      style={place ?? (titled ? fieldStyle(titled, viewport, measure, background, draft, leastSize) : undefined)}
      onKeyDown={onKeyDown}
      onKeyUp={event => event.key === 'Shift' && (isShiftHeld.current = false)}
      onCopy={clipboard}
      onCut={clipboard}
      onPaste={clipboard}
      onCompositionStart={event => {
        isStartedByMethod.current = !isTyping;
        onDraft(event.currentTarget.value);
      }}
      onCompositionEnd={event => {
        if (isStartedByMethod.current && event.currentTarget.value === '') onCancel();
        isStartedByMethod.current = false;
        onWord(event.currentTarget, event.data);
      }}
      onInput={event => {
        if (isTyping || event.currentTarget.value !== '') onDraft(event.currentTarget.value);
      }}
      onBlur={event => {
        // When the whole window loses the focus, the field is still the active element.
        if (document.activeElement !== event.currentTarget) onCommit();
      }}
    />
  );
}

interface FieldBox extends Rect {
  size: TopicSize;
  /** From the field's edges to the text. */
  pad: { top: number; right: number; bottom: number; left: number };
}

/**
 * Where the field is on the map: over its topic, and growing with the text the way the topic will.
 * It leaves out the sides that have icons or a card, so that they stay in view.
 */
export function fieldBox(node: SceneNode, measure: MeasureText, title: string): FieldBox {
  const image = node.size.image?.rect;
  // Beneath an image, an empty title takes no room, but the field needs some.
  const shown = image && title === '' ? ' ' : title;
  // Everything typed looks the same, also where parts of the title do not.
  const size = measureTopic({ ...node.topic, title: shown, attributedTitle: undefined }, node.kind, node.style, node.flags.length, measure, () => image ?? null);
  const { box } = node;
  const w = Math.max(box.w, size.w);
  const h = Math.max(box.h, size.h);
  const isCentered = box.isCentered || node.kind === 'central' || node.kind === 'floating';
  const x = isCentered ? box.x + (box.w - w) / 2 : box.side === 'left' ? box.x + box.w - w : box.x;
  // An image stays where it is, and the title under it.
  const y = image ? box.y + image.y - size.image!.rect.y : box.y + (box.h - h) / 2;

  // A topic keeps its place while its title gets shorter, so there can be more room than the text needs.
  const text = { ...size.title, y: size.title.y + (image ? 0 : (h - size.h) / 2), w: size.title.w + w - size.w };
  const pad = {
    top: image ? CLEAR : text.y,
    right: node.flags.length > 0 ? CLEAR : w - text.x - text.w,
    bottom: size.card || size.note || image ? CLEAR : h - text.y - text.h,
    left: size.icons.length > 0 ? CLEAR : text.x,
  };
  return {
    x: x + text.x - pad.left,
    y: y + text.y - pad.top,
    w: text.w + pad.left + pad.right,
    h: text.h + pad.top + pad.bottom,
    size,
    pad,
  };
}

/** Where the field is on the map. */
export function titleArea(titled: Titled, measure: MeasureText, title: string): Rect {
  if ('box' in titled) return fieldBox(titled, measure, title);
  return 'rect' in titled ? groupTitleBox(titled, title, measure) : relationshipTitleBox(titled, title, measure);
}

function fieldStyle(titled: Titled, viewport: Viewport, measure: MeasureText, background: string, draft: string | null, leastSize: number): CSSProperties {
  // Larger, and shown smaller by the same factor, which looks the same.
  const factor = Math.max(1, leastSize / titled.style.fontSize);
  const place = (box: Rect) => placedAt(box, viewport, factor);
  return 'box' in titled ? topicFieldStyle(titled, place, measure, background, draft, factor) : labelStyle(titled, place, measure, background, draft, factor);
}

const placedAt = ({ x, y }: Rect, { x: left, y: top, scale }: Viewport, factor: number) =>
  `translate(${x * scale + left}px, ${y * scale + top}px) scale(${scale / factor})`;

/** The tab of a boundary has one line, and the title of a relationship as many as it needs. */
function labelStyle(titled: SceneGroup | SceneRelationship, place: (box: Rect) => string, measure: MeasureText, background: string, draft: string | null, factor: number): CSSProperties {
  const { color, textColor, fontFamily, fontSize, fontWeight } = titled.style;
  const isTab = 'rect' in titled;
  // A new line that is still empty would not count, and the field needs room for it.
  const box = titleArea(titled, measure, isTab ? (draft ?? '') : (draft ?? '').replace(/(?<=^|\n)(?=\n|$)/g, '.'));
  return {
    width: box.w * factor,
    height: box.h * factor,
    transform: place(box),
    color: textColor,
    background: isTab ? color : background,
    fontFamily,
    fontSize: fontSize * factor,
    fontWeight,
    lineHeight: isTab ? `${box.h * factor}px` : 1.35,
    padding: isTab ? undefined : `${2 * factor}px 0`,
    textAlign: 'center',
    whiteSpace: isTab ? 'pre' : 'pre-wrap',
  };
}

function topicFieldStyle(node: SceneNode, place: (box: Rect) => string, measure: MeasureText, background: string, draft: string | null, factor: number): CSSProperties {
  const { style } = node;
  const box = fieldBox(node, measure, draft ?? '');
  const { w, h, size, pad } = box;
  return {
    width: w * factor,
    height: h * factor,
    transform: place(box),
    // One pixel less than the topic has, so that rounding never wraps a line that just fits.
    padding: [pad.top, pad.right - 1, pad.bottom, pad.left - 1].map(side => `${side * factor}px`).join(' '),
    color: style.textColor,
    background: style.fill ?? background,
    fontFamily: style.fontFamily,
    fontSize: style.fontSize * factor,
    fontWeight: style.fontWeight,
    fontStyle: style.italic ? 'italic' : 'normal',
    textDecoration: style.decoration,
    textAlign: style.align,
    lineHeight: `${size.lineHeight * factor}px`,
  };
}
