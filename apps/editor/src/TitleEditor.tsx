import { groupTitleBox, measureTopic, type MeasureText, type Rect, type SceneGroup, type SceneNode, type TopicSize } from '@mindmap/core';
import { useRef, type ClipboardEvent, type CSSProperties, type KeyboardEvent, type Ref } from 'react';
import { commandFor, IS_MAC, type Command } from './keyboard.ts';
import type { Viewport } from './viewport.ts';

interface Props {
  ref: Ref<HTMLTextAreaElement>;
  /** The topic or boundary whose title would be typed, if one is selected. */
  titled: SceneNode | SceneGroup | null;
  viewport: Viewport;
  measure: MeasureText;
  background: string;
  /** The title so far, or null while none is being typed. The field itself holds the real text. */
  draft: string | null;
  onDraft: (title: string) => void;
  onCommit: () => void;
  onCancel: () => void;
  /** Key presses while no title is being typed. */
  onCommand: (command: Command) => void;
  /** Copy, cut and paste while no title is being typed. */
  onClipboard: (event: ClipboardEvent) => void;
}

/** Between the text and icons or a card beside it, in pixels of the map. */
const CLEAR = 2;

/** On a touch screen the keyboard should come up for typing only, not for every selected topic. */
const HIDES_KEYBOARD = navigator.maxTouchPoints > 0 && window.matchMedia?.('(pointer: coarse)').matches;

/**
 * The field that receives everything typed on the map. It always has the focus, and is
 * invisible until the first letter arrives. Because that letter goes into a field that
 * was already there, input methods work and nothing typed quickly is lost.
 */
export function TitleEditor({ ref, titled, viewport, measure, background, draft, onDraft, onCommit, onCancel, onCommand, onClipboard }: Props) {
  const isTyping = draft !== null;
  const clipboard = isTyping ? undefined : onClipboard;

  /** Whether an input method started this title, so that giving up on it is giving up on the title. */
  const isStartedByMethod = useRef(false);

  function onKeyDown(event: KeyboardEvent) {
    // 229 marks keys an input method is using, also where isComposing is already false.
    if (event.nativeEvent.isComposing || event.keyCode === 229) return;
    if (isTyping) {
      const isDone = event.key === 'Tab' || (event.key === 'Enter' && !event.shiftKey);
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
      ref={ref}
      className="title-field"
      data-typing={isTyping}
      aria-label="Topic text"
      rows={1}
      autoComplete="off"
      inputMode={HIDES_KEYBOARD && !isTyping ? 'none' : undefined}
      readOnly={!titled}
      style={titled ? fieldStyle(titled, viewport, measure, background, draft) : undefined}
      onKeyDown={onKeyDown}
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
  const size = measureTopic({ ...node.topic, title: shown }, node.kind, node.style, node.flags.length, measure, () => image ?? null);
  const { box } = node;
  const w = Math.max(box.w, size.w);
  const h = Math.max(box.h, size.h);
  const isCentered = node.kind === 'central' || node.kind === 'floating';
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

/** Where the field is on the map, for a topic or anything else with a title. */
export function titleArea(titled: SceneNode | SceneGroup, measure: MeasureText, title: string): Rect {
  return 'box' in titled ? fieldBox(titled, measure, title) : groupTitleBox(titled, title, measure);
}

function fieldStyle(titled: SceneNode | SceneGroup, viewport: Viewport, measure: MeasureText, background: string, draft: string | null): CSSProperties {
  return 'box' in titled ? topicFieldStyle(titled, viewport, measure, background, draft) : tabStyle(titled, viewport, measure, draft);
}

const placedAt = ({ x, y }: Rect, { x: left, y: top, scale }: Viewport) => `translate(${x * scale + left}px, ${y * scale + top}px) scale(${scale})`;

function tabStyle(group: SceneGroup, viewport: Viewport, measure: MeasureText, draft: string | null): CSSProperties {
  const { color, textColor, fontFamily, fontSize, fontWeight } = group.style;
  const box = groupTitleBox(group, draft ?? '', measure);
  return {
    width: box.w,
    height: box.h,
    transform: placedAt(box, viewport),
    color: textColor,
    background: color,
    fontFamily,
    fontSize,
    fontWeight,
    lineHeight: `${box.h}px`,
    textAlign: 'center',
    whiteSpace: 'pre',
  };
}

function topicFieldStyle(node: SceneNode, viewport: Viewport, measure: MeasureText, background: string, draft: string | null): CSSProperties {
  const { style } = node;
  const box = fieldBox(node, measure, draft ?? '');
  const { w, h, size, pad } = box;
  return {
    width: w,
    height: h,
    transform: placedAt(box, viewport),
    // One pixel less than the topic has, so that rounding never wraps a line that just fits.
    padding: `${pad.top}px ${pad.right - 1}px ${pad.bottom}px ${pad.left - 1}px`,
    color: style.textColor,
    background: style.fill ?? background,
    fontFamily: style.fontFamily,
    fontSize: style.fontSize,
    fontWeight: style.fontWeight,
    fontStyle: style.italic ? 'italic' : 'normal',
    textDecoration: style.decoration,
    textAlign: style.align,
    lineHeight: `${size.lineHeight}px`,
  };
}
