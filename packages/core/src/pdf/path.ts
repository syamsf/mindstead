/** One step of a path, in absolute numbers. A curve has two control points and an end. */
export type Step = ['m' | 'l', x: number, y: number] | ['c', x1: number, y1: number, x2: number, y2: number, x: number, y: number] | ['h'];

/** How many numbers follow each command. */
const COUNTS: Record<string, number> = { M: 2, L: 2, H: 1, V: 1, C: 6, S: 4, Q: 4, T: 2, A: 7, Z: 0 };

/** The commands of an SVG path as PDF operators. Throws if it is no path. */
export function pathToPdf(d: string): string {
  return stepsOf(d).map(([name, ...numbers]) => [...numbers.map(write), name].join(' ')).join('\n');
}

/** A number as PDF has them, which knows no exponents. */
export function write(value: number): string {
  if (!Number.isFinite(value) || Math.abs(value) > 1e9) throw new Error(`${value} cannot be drawn`);
  return String(Math.round(value * 1000) / 1000 + 0); // + 0 turns -0 into 0
}

export function stepsOf(d: string): Step[] {
  const steps: Step[] = [];
  let [x, y, startX, startY] = [0, 0, 0, 0];
  /** The last control point, for curves that go on smoothly, and what kind of curve it is from. */
  let control: { x: number; y: number; kind: 'cubic' | 'quadratic' } | null = null;

  const curve = (x1: number, y1: number, x2: number, y2: number, toX: number, toY: number) => {
    steps.push(['c', x1, y1, x2, y2, toX, toY]);
    [x, y] = [toX, toY];
  };
  const line = (toX: number, toY: number) => {
    steps.push(['l', toX, toY]);
    [x, y] = [toX, toY];
  };
  const quadratic = (cx: number, cy: number, toX: number, toY: number) => {
    curve(x + (2 / 3) * (cx - x), y + (2 / 3) * (cy - y), toX + (2 / 3) * (cx - toX), toY + (2 / 3) * (cy - toY), toX, toY);
    control = { x: cx, y: cy, kind: 'quadratic' };
  };
  /** The last control point seen from the other side. */
  const mirrored = (kind: 'cubic' | 'quadratic') => (control?.kind === kind ? { x: 2 * x - control.x, y: 2 * y - control.y } : { x, y });

  for (const { command, numbers } of commandsIn(d)) {
    const kind = command.toUpperCase();
    const [dx, dy] = command === kind ? [0, 0] : [x, y];
    const [a, b, c, e, f, g, h] = numbers as [number, number, number, number, number, number, number];
    if (kind !== 'M' && steps.at(-1)?.[0] === 'h') steps.push(['m', x, y]); // SVG goes on from there, PDF wants to be told
    switch (kind) {
      case 'M':
        steps.push(['m', a + dx, b + dy]);
        [x, y, startX, startY] = [a + dx, b + dy, a + dx, b + dy];
        break;
      case 'L':
        line(a + dx, b + dy);
        break;
      case 'H':
        line(a + dx, y);
        break;
      case 'V':
        line(x, a + dy);
        break;
      case 'C':
        curve(a + dx, b + dy, c + dx, e + dy, f + dx, g + dy);
        control = { x: c + dx, y: e + dy, kind: 'cubic' };
        continue;
      case 'S': {
        const first = mirrored('cubic');
        curve(first.x, first.y, a + dx, b + dy, c + dx, e + dy);
        control = { x: a + dx, y: b + dy, kind: 'cubic' };
        continue;
      }
      case 'Q':
        quadratic(a + dx, b + dy, c + dx, e + dy);
        continue;
      case 'T': {
        const point = mirrored('quadratic');
        quadratic(point.x, point.y, a + dx, b + dy);
        continue;
      }
      case 'A':
        if (a === 0 || b === 0) line(g + dx, h + dy);
        else for (const piece of arc(x, y, Math.abs(a), Math.abs(b), c, e === 1, f === 1, g + dx, h + dy)) curve(...piece);
        break;
      case 'Z':
        steps.push(['h']);
        [x, y] = [startX, startY];
    }
    control = null;
  }
  return steps;
}

/** The commands with their numbers, where a repeated one can be left out in the text. */
function* commandsIn(d: string): Generator<{ command: string; numbers: number[] }> {
  let at = 0;
  const take = (pattern: RegExp): string | null => {
    pattern.lastIndex = at;
    const match = pattern.exec(d);
    if (match) at = pattern.lastIndex;
    return match && match[0];
  };
  const fail = () => new Error(`Not a path at ${at}: ${d.slice(0, 200)}`);
  function numbersFor(kind: string): number[] {
    return Array.from({ length: COUNTS[kind]! }, (_, i) => {
      if (i > 0) take(/\s*,?\s*/y);
      const isFlag = kind === 'A' && (i === 3 || i === 4);
      const value = Number(take(isFlag ? /[01]/y : /[-+]?(?:\d+\.?\d*|\.\d+)(?:e[-+]?\d+)?/iy) ?? NaN);
      if (!Number.isFinite(value)) throw fail();
      return value;
    });
  }

  let isFirst = true;
  take(/\s*/y);
  while (at < d.length) {
    let command = take(/[a-z]/iy);
    if (command === null || !(command.toUpperCase() in COUNTS) || (isFirst && command.toUpperCase() !== 'M')) throw fail();
    isFirst = false;
    take(/\s*/y);
    yield { command, numbers: numbersFor(command.toUpperCase()) };
    take(/\s*/y);
    // More pairs after a move are lines.
    command = { M: 'L', m: 'l' }[command] ?? command;
    while (command.toUpperCase() !== 'Z' && at < d.length && !/[a-z]/i.test(d[at]!)) {
      take(/,?\s*/y);
      yield { command, numbers: numbersFor(command.toUpperCase()) };
      take(/\s*/y);
    }
  }
}

type Curve = [x1: number, y1: number, x2: number, y2: number, x: number, y: number];

/** An arc of an ellipse as curves of at most a quarter turn each. See "Elliptical arc implementation notes" in the SVG specification. */
function arc(x0: number, y0: number, givenX: number, givenY: number, degrees: number, isLarge: boolean, isClockwise: boolean, x: number, y: number): Curve[] {
  if (x0 === x && y0 === y) return [];
  const angle = (degrees * Math.PI) / 180;
  const [cos, sin] = [Math.cos(angle), Math.sin(angle)];
  // The start as seen from the middle between both ends, with the ellipse upright.
  const [hx, hy] = [(x0 - x) / 2, (y0 - y) / 2];
  const [px, py] = [cos * hx + sin * hy, cos * hy - sin * hx];
  const grow = Math.max(1, Math.hypot(px / givenX, py / givenY));
  const [rx, ry] = [givenX * grow, givenY * grow];
  // From here on in units in which the ellipse is a circle with a radius of 1.
  const [ux, uy] = [px / rx, py / ry];
  const length = Math.hypot(ux, uy);
  const away = (Math.sqrt(Math.max(0, 1 - length * length)) / length) * (isLarge === isClockwise ? -1 : 1);
  const [cx, cy] = [away * uy, -away * ux];
  const from = Math.atan2(uy - cy, ux - cx);
  let turn = Math.atan2(-uy - cy, -ux - cx) - from;
  if (isClockwise && turn < 0) turn += 2 * Math.PI;
  if (!isClockwise && turn > 0) turn -= 2 * Math.PI;

  const count = Math.max(1, Math.ceil(Math.abs(turn) / (Math.PI / 2) - 1e-9));
  const step = turn / count;
  const reach = (4 / 3) * Math.tan(step / 4);
  const place = (u: number, v: number): [number, number] => {
    const [ex, ey] = [rx * (u + cx), ry * (v + cy)];
    return [cos * ex - sin * ey + (x0 + x) / 2, sin * ex + cos * ey + (y0 + y) / 2];
  };
  return Array.from({ length: count }, (_, i): Curve => {
    const [a, b] = [from + i * step, from + (i + 1) * step];
    const [cosA, sinA, cosB, sinB] = [Math.cos(a), Math.sin(a), Math.cos(b), Math.sin(b)];
    const end: [number, number] = i === count - 1 ? [x, y] : place(cosB, sinB);
    return [...place(cosA - reach * sinA, sinA + reach * cosA), ...place(cosB + reach * sinB, sinB - reach * cosB), ...end];
  });
}
