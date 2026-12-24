import { canMove, dropAt, outermost, partOf, type Drop, type Place, type Rect, type Scene } from '@mindmap/core';
import { useEffect, useEffectEvent, useLayoutEffect, useRef, useState, type MouseEvent, type PointerEvent, type RefObject } from 'react';
import { pan, toMap, type Viewport } from './viewport.ts';

const DRAG_THRESHOLD = 4;
const EDGE = 24;
const SCROLL_SPEED = 0.6; // pixels per millisecond

interface Point {
  x: number;
  y: number;
}

/** What a drag in progress shows on the map, in map positions. */
export type DragPicture =
  | { kind: 'box'; rect: Rect }
  | { kind: 'topics'; keys: string[]; moved: Point; drop: Drop | null };

interface Gesture {
  kind: 'pan' | 'box' | 'topics' | 'none';
  /** The topic that was pressed, if any. */
  key: string | null;
  isAdding: boolean;
  /** The selection right after the press. */
  selection: string[];
  /** The topics being dragged. */
  keys: string[];
  /** Screen positions within the map view. */
  start: Point;
  last: Point;
  /** Where on the map the press was. */
  from: Point;
  /** Whether the pointer has moved far enough to be a drag rather than a click. */
  isDragging: boolean;
  /** What a release without a drag selects. */
  clickSelection: string[] | null;
}

interface Options {
  view: RefObject<SVGSVGElement | null>;
  scene: Scene;
  selection: string[];
  viewport: Viewport;
  isTyping: boolean;
  onViewport: (update: (v: Viewport) => Viewport) => void;
  onSelect: (keys: string[]) => void;
  onMove: (keys: string[], to: Place) => void;
  onEditTitle: (key: string) => void;
  onAddFloating: (center: Point) => void;
  /** The topic a relationship starts at, while the other one is being chosen. */
  relatingFrom: string | null;
  /** The key of the other topic, or null to give up. */
  onRelate: (key: string | null) => void;
}

/** Selecting, moving the map and dragging topics, with a mouse, a pen or a finger. */
export function usePointer({ view, scene, selection, viewport, isTyping, relatingFrom, ...on }: Options) {
  const gesture = useRef<Gesture | null>(null);
  const [picture, setPicture] = useState<DragPicture | null>(null);
  const [isSpaceHeld, setIsSpaceHeld] = useState(false);
  /** Where the mouse is on the map while a topic is being chosen. */
  const [aim, setAim] = useState<Point | null>(null);
  useEffect(() => setAim(null), [relatingFrom]);

  const position = (event: { clientX: number; clientY: number }): Point => {
    const { left, top } = view.current!.getBoundingClientRect();
    return { x: event.clientX - left, y: event.clientY - top };
  };

  function onPointerDown(event: PointerEvent) {
    if (!event.isPrimary || event.button > 1 || isButton(event.target)) return;
    const key = topicKeyOf(event.target);
    const part = partKeyOf(event.target);
    const isAdding = event.shiftKey || event.ctrlKey || event.metaKey;
    const at = position(event);
    /** Other things can only be selected alone. */
    const topics = selection.filter(other => partOf(other) === null);
    const next: Gesture = {
      kind: 'none',
      key,
      isAdding,
      selection: topics.length < selection.length && isAdding ? topics : selection,
      keys: [],
      start: at,
      last: at,
      from: toMap(viewport, at),
      isDragging: false,
      clickSelection: null,
    };
    gesture.current = next;
    if (isSpaceHeld || event.button === 1) {
      next.kind = 'pan';
    } else if (relatingFrom !== null) {
      return on.onRelate(key);
    } else if (part !== null) {
      if (event.pointerType === 'touch') next.kind = 'pan';
      if (selection.length !== 1 || selection[0] !== part) next.selection = [part];
    } else if (key === null) {
      next.kind = event.pointerType === 'touch' ? 'pan' : 'box';
      if (isAdding) return next.selection === selection ? undefined : on.onSelect(next.selection);
      if (next.kind === 'pan') next.clickSelection = [];
      else next.selection = [];
    } else {
      const isSelected = selection.includes(key);
      if (isAdding) next.selection = isSelected ? topics.filter(other => other !== key) : [...topics, key];
      else if (isSelected) next.clickSelection = [key]; // a drag takes the whole selection along
      else next.selection = [key];
      next.keys = outermost(next.selection.filter(other => other !== scene.root && canMove(other)));
      if (key === scene.root) next.kind = 'pan';
      else if (next.selection.includes(key) && canMove(key)) next.kind = 'topics';
    }
    if (next.selection !== selection) on.onSelect(next.selection);
  }

  function onPointerMove(event: PointerEvent) {
    if (relatingFrom !== null) setAim(toMap(viewport, position(event)));
    const current = gesture.current;
    if (!current || !event.isPrimary || current.kind === 'none') return;
    if (event.buttons === 0) return cancel(); // let go where no event could reach us
    const at = position(event);
    if (!current.isDragging) {
      if (Math.hypot(at.x - current.start.x, at.y - current.start.y) <= DRAG_THRESHOLD) return;
      current.isDragging = true;
      // Not earlier, because capturing takes click events away from what was pressed.
      view.current!.setPointerCapture(event.pointerId);
      if (current.kind !== 'pan') scrollNearEdges(current);
    }
    const [dx, dy] = [at.x - current.last.x, at.y - current.last.y];
    current.last = at;
    if (current.kind === 'pan') on.onViewport(v => pan(v, dx, dy));
    else draw();
  }

  /** Works out what the drag means where the pointer is now. */
  function draw() {
    const current = gesture.current;
    if (!current?.isDragging) return;
    const at = toMap(viewport, current.last);
    if (current.kind === 'box') {
      const rect = between(current.from, at);
      const touched = scene.nodes.filter(node => overlap(node.box, rect)).map(node => node.key);
      const next = current.isAdding ? [...new Set([...current.selection, ...touched])] : touched;
      if (next.length !== selection.length || next.some((key, i) => key !== selection[i])) on.onSelect(next);
      setPicture({ kind: 'box', rect });
    } else if (current.kind === 'topics') {
      const moved = { x: at.x - current.from.x, y: at.y - current.from.y };
      setPicture({ kind: 'topics', keys: current.keys, moved, drop: dropFor(current, at) });
    }
  }
  const redraw = useEffectEvent(draw);
  // The map can also move beneath a pointer that is standing still.
  useLayoutEffect(() => redraw(), [viewport]);

  function dropFor({ keys, from }: Gesture, at: Point): Drop | null {
    return dropAt(scene, keys, at, { x: at.x - from.x, y: at.y - from.y });
  }

  function scrollNearEdges(current: Gesture) {
    let before = performance.now();
    function step(now: number) {
      if (gesture.current !== current || !view.current) return;
      const distance = Math.min(now - before, 50) * SCROLL_SPEED;
      before = now;
      const { width, height } = view.current.getBoundingClientRect();
      const towards = (at: number, size: number) => (at < EDGE ? distance : at > size - EDGE ? -distance : 0);
      const [dx, dy] = [towards(current.last.x, width), towards(current.last.y, height)];
      if (dx !== 0 || dy !== 0) on.onViewport(v => pan(v, dx, dy));
      requestAnimationFrame(step);
    }
    requestAnimationFrame(step);
  }

  function onPointerUp(event: PointerEvent) {
    const current = gesture.current;
    if (!current || !event.isPrimary) return;
    gesture.current = null;
    setPicture(null);
    if (!current.isDragging) {
      if (current.clickSelection) on.onSelect(current.clickSelection);
    } else if (current.kind === 'topics') {
      // Not from the picture, which may be a moment behind the pointer.
      const drop = dropFor(current, toMap(viewport, position(event)));
      if (drop) on.onMove(current.keys, drop.to);
    }
  }

  function cancel() {
    gesture.current = null;
    setPicture(null);
  }

  function onDoubleClick(event: MouseEvent) {
    if (isSpaceHeld || isButton(event.target)) return;
    const key = topicKeyOf(event.target) ?? partKeyOf(event.target);
    if (key === null) on.onAddFloating(toMap(viewport, position(event)));
    else on.onEditTitle(key);
  }

  const onKeyDown = useEffectEvent((event: KeyboardEvent) => {
    const current = gesture.current;
    if (current?.isDragging && current.kind !== 'pan') {
      event.preventDefault();
      event.stopPropagation(); // no other key does anything in the middle of a drag
      if (event.key === 'Escape') cancel();
    } else if (event.key === ' ' && !isTyping && event.target instanceof HTMLTextAreaElement) {
      setIsSpaceHeld(true);
    }
  });
  useEffect(() => {
    const down = (event: KeyboardEvent) => onKeyDown(event);
    const up = (event: KeyboardEvent) => event.key === ' ' && setIsSpaceHeld(false);
    const leave = () => setIsSpaceHeld(false);
    window.addEventListener('keydown', down, { capture: true });
    window.addEventListener('keyup', up);
    window.addEventListener('blur', leave);
    return () => {
      window.removeEventListener('keydown', down, { capture: true });
      window.removeEventListener('keyup', up);
      window.removeEventListener('blur', leave);
    };
  }, []);

  return { picture, aim, isSpaceHeld, handlers: { onPointerDown, onPointerMove, onPointerUp, onPointerCancel: cancel, onDoubleClick } };
}

const isButton = (target: EventTarget) => (target as Element).closest('[role="button"], [role="checkbox"]') !== null;
const topicKeyOf = (target: EventTarget) => (target as Element).closest('[data-key]')?.getAttribute('data-key') ?? null;
const partKeyOf = (target: EventTarget) => (target as Element).closest('[data-part]')?.getAttribute('data-part') ?? null;

function between(a: Point, b: Point): Rect {
  return { x: Math.min(a.x, b.x), y: Math.min(a.y, b.y), w: Math.abs(a.x - b.x), h: Math.abs(a.y - b.y) };
}

function overlap(a: Rect, b: Rect): boolean {
  return a.x <= b.x + b.w && b.x <= a.x + a.w && a.y <= b.y + b.h && b.y <= a.y + a.h;
}
