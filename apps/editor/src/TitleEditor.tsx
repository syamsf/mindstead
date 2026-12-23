import { FLAG_WIDTH, measureTopic, type MeasureText, type Rect, type SceneNode, type TopicSize } from '@mindmap/core';
import { useRef, type ClipboardEvent, type CSSProperties, type KeyboardEvent, type Ref } from 'react';
import { commandFor, IS_MAC, type Command } from './keyboard.ts';
import type { Viewport } from './viewport.ts';

interface Props {
  ref: Ref<HTMLTextAreaElement>;
  /** The topic whose title would be typed, if one is selected. */
  node: SceneNode | null;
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

/** On a touch screen the keyboard should come up for typing only, not for every selected topic. */
const HIDES_KEYBOARD = navigator.maxTouchPoints > 0 && window.matchMedia?.('(pointer: coarse)').matches;

/**
 * The field that receives everything typed on the map. It always has the focus, and is
 * invisible until the first letter arrives. Because that letter goes into a field that
 * was already there, input methods work and nothing typed quickly is lost.
 */
export function TitleEditor({ ref, node, viewport, measure, background, draft, onDraft, onCommit, onCancel, onCommand, onClipboard }: Props) {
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
      readOnly={!node}
      style={node ? fieldStyle(node, viewport, measure, background, draft) : undefined}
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

/** Where the field is on the map: over its topic, and growing with the text the way the topic will. */
export function fieldBox(node: SceneNode, measure: MeasureText, title: string): Rect & { size: TopicSize } {
  const size = measureTopic({ ...node.topic, title }, node.kind, node.style, node.flags.length, measure);
  const { box } = node;
  const w = Math.max(box.w, size.w);
  const h = Math.max(box.h, size.h);
  const isCentered = node.kind === 'central' || node.kind === 'floating';
  const x = isCentered ? box.x + (box.w - w) / 2 : box.side === 'left' ? box.x + box.w - w : box.x;
  return { x, y: box.y + (box.h - h) / 2, w, h, size };
}

function fieldStyle(node: SceneNode, viewport: Viewport, measure: MeasureText, background: string, draft: string | null): CSSProperties {
  const { style, flags } = node;
  const { x, y, w, h, size } = fieldBox(node, measure, draft ?? '');
  const padY = (h - size.lines.length * size.lineHeight) / 2;
  // One pixel less than the topic has, so that rounding never wraps a line that just fits.
  const padX = size.padX - 1;
  return {
    width: w,
    height: h,
    transform: `translate(${x * viewport.scale + viewport.x}px, ${y * viewport.scale + viewport.y}px) scale(${viewport.scale})`,
    padding: `${padY}px ${padX + flags.length * FLAG_WIDTH}px ${padY}px ${padX}px`,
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
