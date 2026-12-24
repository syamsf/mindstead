export interface Point {
  x: number;
  y: number;
}

export interface Touch extends Point {
  id: number;
  /** When it was, in milliseconds. */
  at: number;
}

export type Meaning =
  | { kind: 'pan'; dx: number; dy: number }
  /** First everything moved by `dx` and `dy`, which brought it to `center`. */
  | { kind: 'zoom'; center: Point; factor: number; dx: number; dy: number }
  | { kind: 'tap' | 'again' | 'hold'; at: Point };

export interface Gestures {
  down: (touch: Touch) => void;
  move: (touch: Touch) => void;
  up: (touch: Touch) => void;
  cancel: () => void;
  /** Whether any finger is on the screen. */
  isDown: () => boolean;
}

const HOLD = 500;
const SLOP = 10;
const [AGAIN_TIME, AGAIN_DISTANCE] = [350, 24];

const distance = (a: Point, b: Point) => Math.hypot(a.x - b.x, a.y - b.y);

/**
 * Says what fingers mean. `on` can take a hold by returning true, and then follows the finger itself:
 * nothing else is told until all fingers are lifted.
 */
export function createGestures(on: (meaning: Meaning) => boolean | void): Gestures {
  /** The fingers on the screen, in the order they came. */
  const fingers = new Map<number, Point>();
  let state: 'pressed' | 'moving' | 'taken' = 'pressed';
  let start: Point = { x: 0, y: 0 };
  let timer: ReturnType<typeof setTimeout> | undefined;
  let lastTap: Touch | null = null;

  function cancel() {
    clearTimeout(timer);
    fingers.clear();
    lastTap = null;
  }

  function onHold() {
    if (on({ kind: 'hold', at: start })) state = 'taken';
  }

  return {
    down({ id, x, y }) {
      clearTimeout(timer);
      fingers.set(id, { x, y });
      if (fingers.size === 1) {
        state = 'pressed';
        start = { x, y };
        timer = setTimeout(onHold, HOLD);
      } else if (state !== 'taken') {
        state = 'moving';
        lastTap = null;
      }
    },

    move({ id, x, y }) {
      const before = fingers.get(id);
      if (!before || state === 'taken') return;
      const [one, other] = fingers.keys();
      if (other !== undefined) {
        const still = fingers.get(id === one ? other : one!)!;
        fingers.set(id, { x, y });
        if (id !== one && id !== other) return;
        const factor = Math.max(1, distance({ x, y }, still)) / Math.max(1, distance(before, still));
        on({ kind: 'zoom', center: { x: (x + still.x) / 2, y: (y + still.y) / 2 }, factor, dx: (x - before.x) / 2, dy: (y - before.y) / 2 });
        return;
      }
      if (state === 'pressed') {
        if (distance({ x, y }, start) <= SLOP) return;
        clearTimeout(timer);
        state = 'moving';
        lastTap = null;
      }
      fingers.set(id, { x, y });
      on({ kind: 'pan', dx: x - before.x, dy: y - before.y });
    },

    up({ id, at }) {
      if (!fingers.delete(id)) return;
      clearTimeout(timer);
      if (state !== 'pressed') return;
      const isAgain = lastTap !== null && at - lastTap.at <= AGAIN_TIME && distance(start, lastTap) <= AGAIN_DISTANCE;
      lastTap = isAgain ? null : { id, ...start, at };
      on({ kind: isAgain ? 'again' : 'tap', at: start });
    },

    cancel,
    isDown: () => fingers.size > 0,
  };
}
