import type { Rect } from '@mindmap/core';

/** Where the map sits on screen: screen position = map position * scale + offset. */
export interface Viewport {
  scale: number;
  x: number;
  y: number;
}

const MIN_SCALE = 0.02;
const MAX_SCALE = 4;

/** Shows all of `bounds`, centered. Small maps keep their natural size. */
export function fit(bounds: Rect, screen: { w: number; h: number }, padding = 40): Viewport {
  const room = Math.min((screen.w - 2 * padding) / bounds.w, (screen.h - 2 * padding) / bounds.h);
  const scale = Math.min(1, Math.max(MIN_SCALE, room));
  return {
    scale,
    x: screen.w / 2 - (bounds.x + bounds.w / 2) * scale,
    y: screen.h / 2 - (bounds.y + bounds.h / 2) * scale,
  };
}

/** Zooms by `factor` while the map stays put under `point`, a screen position. */
export function zoomAt(v: Viewport, point: { x: number; y: number }, factor: number): Viewport {
  const scale = Math.min(MAX_SCALE, Math.max(MIN_SCALE, v.scale * factor));
  const applied = scale / v.scale;
  return { scale, x: point.x - (point.x - v.x) * applied, y: point.y - (point.y - v.y) * applied };
}

export function pan(v: Viewport, dx: number, dy: number): Viewport {
  return { ...v, x: v.x + dx, y: v.y + dy };
}

/** Moves the map just enough to show `box`, or its top left corner if it is too large. Something covers the topmost `top` pixels. */
export function reveal(v: Viewport, box: Rect, screen: { w: number; h: number }, padding = 24, top = 0): Viewport {
  function correction(start: number, size: number, offset: number, room: number): number {
    const from = start * v.scale + offset - padding;
    const to = (start + size) * v.scale + offset + padding;
    const past = Math.max(0, to - room);
    return from - past < 0 ? -from : -past;
  }
  const dx = correction(box.x, box.w, v.x, screen.w);
  const dy = correction(box.y, box.h, v.y - top, screen.h - top);
  return dx === 0 && dy === 0 ? v : pan(v, dx, dy);
}

/** The map position shown at a screen position. */
export function toMap(v: Viewport, point: { x: number; y: number }): { x: number; y: number } {
  return { x: (point.x - v.x) / v.scale, y: (point.y - v.y) / v.scale };
}
