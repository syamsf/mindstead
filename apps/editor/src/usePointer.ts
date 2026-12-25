import { canMove, dropAt, outermost, partOf, type Drop, type Place, type Rect, type Scene, type Topic } from '@mindmap/core';
import { useEffect, useEffectEvent, useLayoutEffect, useRef, useState, type MouseEvent, type PointerEvent, type RefObject } from 'react';
import { createGestures, type Meaning, type Point } from './gestures.ts';
import { pan, toMap, zoomAt, type Viewport } from './viewport.ts';

const DRAG_THRESHOLD = 4;
const EDGE = 24;
const SCROLL_SPEED = 0.6; // pixels per millisecond

/** How far from a button a finger still presses it, in pixels of the screen. */
const REACH = 12;

/** What a drag in progress shows on the map, in map positions. */
export type DragPicture =
  | { kind: 'box'; rect: Rect }
  | { kind: 'topics'; keys: string[]; moved: Point; drop: Drop | null };

interface Gesture {
  pointerId: number;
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
  /** The map as it was at the press. A key can still change it until the drag begins, and with it the keys of topics. */
  scene: Scene;
}

interface Options {
  view: RefObject<SVGSVGElement | null>;
  scene: Scene;
  selection: string[];
  viewport: Viewport;
  isTyping: boolean;
  /** The map can only be moved, and what is pressed is only told to `onSelect`. */
  isFixed: boolean;
  onViewport: (update: (v: Viewport) => Viewport) => void;
  onSelect: (keys: string[]) => void;
  onMove: (keys: string[], to: Place) => void;
  onEditTitle: (key: string) => void;
  onAddFloating: (center: Point) => void;
  /** Called for every press on the map that is not a drag, except on buttons. */
  onTap?: () => void;
  /** The topic a relationship starts at, while the other one is being chosen. */
  relatingFrom: string | null;
  /** The key of the other topic, or null to give up. */
  onRelate: (key: string | null) => void;
}

/** Selecting, moving the map and dragging topics, with a mouse, a pen or a finger. */
export function usePointer({ view, scene, selection, viewport, isTyping, isFixed, relatingFrom, ...on }: Options) {
  const gesture = useRef<Gesture | null>(null);
  const [picture, setPicture] = useState<DragPicture | null>(null);
  const [isSpaceHeld, setIsSpaceHeld] = useState(false);
  /** Where the mouse is on the map while a topic is being chosen. */
  const [aim, setAim] = useState<Point | null>(null);
  useEffect(() => setAim(null), [relatingFrom]);

  /** What was under the first finger when it touched the screen. */
  const touched = useRef<Touched>({ key: null, part: null, button: null });
  /** Whether a second tap soon after this one would mean something of its own. */
  const isPlainTap = useRef(false);

  const position = (event: { clientX: number; clientY: number }): Point => {
    const { left, top } = view.current!.getBoundingClientRect();
    return { x: event.clientX - left, y: event.clientY - top };
  };

  function select(keys: string[]) {
    if (keys.length !== selection.length || keys.some((key, i) => key !== selection[i])) on.onSelect(keys);
  }

  const onMeaning = useEffectEvent((meaning: Meaning): boolean => {
    const { key, part, button } = touched.current;
    if (meaning.kind === 'pan') {
      on.onViewport(v => pan(v, meaning.dx, meaning.dy));
    } else if (meaning.kind === 'zoom') {
      on.onViewport(v => zoomAt(pan(v, meaning.dx, meaning.dy), meaning.center, meaning.factor));
    } else if (meaning.kind === 'hold') {
      return pickUp(meaning.at);
    } else if (relatingFrom !== null) {
      isPlainTap.current = false;
      on.onRelate(key);
    } else if (button) {
      isPlainTap.current = false;
      button.dispatchEvent(new window.MouseEvent('click', { bubbles: true }));
    } else if (isFixed) {
      if (key !== null) on.onSelect([key]);
    } else if (meaning.kind === 'again' && isPlainTap.current) {
      open(key ?? part, meaning.at);
    } else {
      isPlainTap.current = true;
      const pressed = key ?? part;
      on.onTap?.();
      select(pressed === null ? [] : [pressed]);
    }
    return false;
  });
  const [fingers] = useState(() => createGestures(meaning => onMeaning(meaning)));
  useEffect(() => fingers.cancel, [fingers]);

  useEffect(() => {
    const element = view.current!;
    // Otherwise a tap would arrive a second time, as a click. React's onTouchStart is passive and cannot prevent that.
    const prevent = (event: TouchEvent) => event.preventDefault();
    element.addEventListener('touchstart', prevent, { passive: false });
    return () => element.removeEventListener('touchstart', prevent);
  }, [view]);

  /** A finger that rests on a topic takes it along from then on. */
  function pickUp(at: Point): boolean {
    const { key, pointerId = -1 } = touched.current;
    if (key === null || key === scene.root || !canMove(key) || relatingFrom !== null || isFixed) return false;
    const next = selection.includes(key) ? selection : [key];
    const keys = outermost(next.filter(other => other !== scene.root && canMove(other)));
    gesture.current = {
      pointerId,
      kind: 'topics',
      key,
      isAdding: false,
      selection: next,
      keys,
      start: at,
      last: at,
      from: toMap(viewport, at),
      isDragging: false,
      clickSelection: [key],
      scene,
    };
    navigator.vibrate?.(15);
    setPicture({ kind: 'topics', keys, moved: { x: 0, y: 0 }, drop: null });
    select(next);
    return true;
  }

  const touchOf = (event: PointerEvent) => ({ id: event.pointerId, ...position(event), at: event.timeStamp });

  function onFingerDown(event: PointerEvent) {
    if (event.isPrimary || !fingers.isDown()) {
      const key = topicKeyOf(event.target);
      const box = (event.target as Element).closest('[data-key]')?.querySelector('.hit')?.getBoundingClientRect();
      touched.current = { pointerId: event.pointerId, key, part: partKeyOf(event.target), button: buttonNear(view.current!, event, box) };
    }
    // What was touched can go away before the finger does.
    view.current!.setPointerCapture(event.pointerId);
    fingers.down(touchOf(event));
  }

  function onPointerDown(event: PointerEvent) {
    if (event.pointerType === 'touch') return onFingerDown(event);
    if (!event.isPrimary || event.button > 1 || isButton(event.target)) return;
    const key = topicKeyOf(event.target);
    const part = partKeyOf(event.target);
    const isAdding = event.shiftKey || event.ctrlKey || event.metaKey;
    const at = position(event);
    /** Other things can only be selected alone. */
    const topics = selection.filter(other => partOf(other) === null);
    const next: Gesture = {
      pointerId: event.pointerId,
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
      scene,
    };
    gesture.current = next;
    if (isSpaceHeld || event.button === 1) {
      next.kind = 'pan';
    } else if (isFixed) {
      next.kind = 'pan';
      if (key !== null) next.clickSelection = [key];
    } else if (relatingFrom !== null) {
      return on.onRelate(key);
    } else if (part !== null) {
      if (selection.length !== 1 || selection[0] !== part) next.selection = [part];
    } else if (key === null) {
      next.kind = 'box';
      if (isAdding) return next.selection === selection ? undefined : on.onSelect(next.selection);
      next.selection = [];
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
    if (event.pointerType === 'touch') fingers.move(touchOf(event));
    else if (relatingFrom !== null) setAim(toMap(viewport, position(event)));
    const current = gesture.current;
    if (!current || event.pointerId !== current.pointerId || current.kind === 'none') return;
    if (event.buttons === 0) return cancel(); // let go where no event could reach us
    const at = position(event);
    if (!current.isDragging) {
      if (Math.hypot(at.x - current.start.x, at.y - current.start.y) <= DRAG_THRESHOLD) return;
      if (current.kind === 'topics') {
        current.keys = keysNow(current.keys, current.scene, scene);
        if (current.keys.length === 0) return cancel();
      }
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
    if (event.pointerType === 'touch') fingers.up(touchOf(event));
    const current = gesture.current;
    if (!current || event.pointerId !== current.pointerId) return;
    gesture.current = null;
    setPicture(null);
    if (!current.isDragging) {
      on.onTap?.();
      if (current.clickSelection) on.onSelect(keysNow(current.clickSelection, current.scene, scene));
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

  function onPointerCancel() {
    fingers.cancel();
    cancel();
  }

  function onDoubleClick(event: MouseEvent) {
    if (isSpaceHeld || isFixed || isButton(event.target)) return;
    open(topicKeyOf(event.target) ?? partKeyOf(event.target), position(event));
  }

  /** Starts typing the title of something, or of a new topic where there is nothing. */
  function open(key: string | null, at: Point) {
    if (key === null) on.onAddFloating(toMap(viewport, at));
    else on.onEditTitle(key);
  }

  const onKeyDown = useEffectEvent((event: KeyboardEvent) => {
    const current = gesture.current;
    if (current?.isDragging && current.kind !== 'pan') {
      event.preventDefault();
      event.stopPropagation(); // no other key does anything in the middle of a drag
      if (event.key === 'Escape') cancel();
    } else if (event.key === ' ' && !isTyping && !isFixed && event.target instanceof HTMLTextAreaElement) {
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

  return { picture, aim, isSpaceHeld, handlers: { onPointerDown, onPointerMove, onPointerUp, onPointerCancel, onDoubleClick } };
}

const BUTTONS = '[role="button"], [role="checkbox"]';
const isButton = (target: EventTarget) => (target as Element).closest(BUTTONS) !== null;
const topicKeyOf = (target: EventTarget) => (target as Element).closest('[data-key]')?.getAttribute('data-key') ?? null;
const partKeyOf = (target: EventTarget) => (target as Element).closest('[data-part]')?.getAttribute('data-part') ?? null;

interface Touched {
  pointerId?: number;
  key: string | null;
  part: string | null;
  button: Element | null;
}

/**
 * The button that a finger means, which covers more than a button does. Within a topic, it has to be nearer
 * than the middle of that topic, or topics seen from far away could not be selected.
 */
function buttonNear(view: Element, { target, clientX: x, clientY: y }: PointerEvent, topic: DOMRect | undefined): Element | null {
  const direct = (target as Element).closest(BUTTONS);
  if (direct) return direct;
  let reach = REACH;
  if (topic) reach = Math.min(reach, Math.hypot(x - topic.x - topic.width / 2, y - topic.y - topic.height / 2));
  let nearest: Element | null = null;
  for (const button of view.querySelectorAll(BUTTONS)) {
    const { left, right, top, bottom } = button.getBoundingClientRect();
    const distance = Math.hypot(Math.max(left - x, 0, x - right), Math.max(top - y, 0, y - bottom));
    if (distance < reach) [nearest, reach] = [button, distance];
  }
  return nearest;
}

/** The keys that these topics of an earlier scene have by now. Those that are gone are left out. */
function keysNow(keys: string[], before: Scene, now: Scene): string[] {
  if (before === now) return keys;
  const topics = new Map(before.nodes.map(({ key, topic }) => [key, topic]));
  const byTopic = new Map(now.nodes.map(({ key, topic }) => [topic, key]));
  const byId = new Map(now.nodes.flatMap(({ key, topic }) => (typeof topic.id === 'string' ? [[topic.id, key] as const] : [])));
  const find = (topic: Topic | undefined) => topic && (byTopic.get(topic) ?? (typeof topic.id === 'string' ? byId.get(topic.id) : undefined));
  return keys.flatMap(key => find(topics.get(key)) ?? []);
}

function between(a: Point, b: Point): Rect {
  return { x: Math.min(a.x, b.x), y: Math.min(a.y, b.y), w: Math.abs(a.x - b.x), h: Math.abs(a.y - b.y) };
}

function overlap(a: Rect, b: Rect): boolean {
  return a.x <= b.x + b.w && b.x <= a.x + a.w && a.y <= b.y + b.h && b.y <= a.y + a.h;
}
