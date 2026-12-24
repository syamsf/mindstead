import { drawScene, type Drawn, type Scene } from '../src/index.ts';
import { contrast } from '../src/style/color.ts';

export interface Contrast {
  what: string;
  ratio: number;
  fontSize: number;
}

const NONE = [undefined, 'none'];

/** The corners of what a path reaches. Its curves stay within them. */
function reach(d: string) {
  const [xs, ys]: [number[], number[]] = [[], []];
  for (const [, command, numbers] of d.matchAll(/([MLHVCQ])([^MLHVCQZ]*)/g)) {
    const values = numbers!.trim().split(/[\s,]+/).map(Number);
    values.forEach((value, i) => (command === 'V' || (command !== 'H' && i % 2 === 1) ? ys : xs).push(value));
  }
  return [Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys)] as const;
}

function areaOf({ tag, attributes: a }: Drawn) {
  const n = (name: string) => Number(a[name] ?? 0);
  if (tag === 'rect') return [n('x'), n('y'), n('x') + n('width'), n('y') + n('height')] as const;
  if (tag === 'ellipse') return [n('cx') - n('rx'), n('cy') - n('ry'), n('cx') + n('rx'), n('cy') + n('ry')] as const;
  return tag === 'path' ? reach(String(a.d)) : null;
}

/** How well each text on the map stands out from what was drawn beneath it. Icons, which are moved into place, bring their own ground. */
export function textContrasts(scene: Scene): Contrast[] {
  const found: Contrast[] = [];
  const painted: { area: readonly [number, number, number, number]; fill: string }[] = [];
  const paint = (shapes: Drawn[]) => {
    for (const shape of shapes) {
      const { tag, attributes: a, children = [] } = shape;
      if (a.transform !== undefined) continue;
      if (tag === 'text') {
        const first = children[0] ?? shape;
        const [x, y, fontSize] = [Number(first.attributes.x), Number(first.attributes.y) - Number(a.fontSize) * 0.36, Number(a.fontSize)];
        const under = painted.findLast(({ area: [l, t, r, b] }) => x >= l && x <= r && y >= t && y <= b)?.fill ?? scene.background;
        found.push({ what: first.text ?? '', ratio: contrast(String(a.fill), under), fontSize });
        continue;
      }
      const area = areaOf(shape);
      if (area && !NONE.includes(a.fill as string)) painted.push({ area, fill: String(a.fill) });
      paint(children);
    }
  };
  paint(drawScene(scene));
  return found;
}

/** How well each line, bracket and frame stands out from the background. */
export function lineContrasts({ background, edges, groups, relationships, nodes }: Scene): Contrast[] {
  const lines = [
    ...edges.map(({ key, color }) => ({ what: `line to ${key}`, color })),
    ...[...groups, ...relationships].map(({ key, style }) => ({ what: key, color: style.color })),
    ...nodes.filter(({ style }) => style.fill === null && style.borderWidth > 0).map(({ key, style }) => ({ what: `border of ${key}`, color: style.borderColor })),
  ];
  return lines.map(({ what, color }) => ({ what, ratio: contrast(color, background), fontSize: 0 }));
}
