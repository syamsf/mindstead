import type { Scene, SceneGroup } from './build.ts';
import type { Drawn } from './draw.ts';
import { fade, type Highlight } from './highlight.ts';

const CORNER = 8;
export const DASHES = { solid: null, dash: '6 4', dot: '1.5 4' };

/** All boundaries, which belong beneath everything else. First the fills, so that none covers the line of another. */
export function drawBack({ groups }: Pick<Scene, 'groups'>, highlight: Highlight | null = null, isReadable: (fontSize: number) => boolean = () => true): Drawn[] {
  const boundaries = groups.filter(({ kind }) => kind === 'boundary');
  return [
    ...boundaries.flatMap(({ key, rect, style }) => fade(highlight, key, style.fill === null ? [] : [frame(rect, { fill: style.fill })])),
    ...boundaries.flatMap(group =>
      fade(highlight, group.key, [
        ...(group.style.width > 0 ? [frame(group.rect, { fill: 'none', ...stroke(group) })] : []),
        ...drawTab(group, isReadable(group.style.fontSize)),
      ]),
    ),
  ];
}

const frame = ({ x, y, w, h }: SceneGroup['rect'], attributes: Drawn['attributes']): Drawn => ({
  tag: 'rect',
  attributes: { x, y, width: w, height: h, rx: CORNER, ...attributes },
});

function stroke({ style }: SceneGroup): Drawn['attributes'] {
  const dash = DASHES[style.dash];
  return { stroke: style.color, strokeWidth: style.width, ...(dash !== null && { strokeDasharray: dash }), ...(style.dash === 'dot' && { strokeLinecap: 'round' }) };
}

/** The title of a boundary, on its upper left. */
function drawTab({ title, text, style }: SceneGroup, isReadable: boolean): Drawn[] {
  if (!title) return [];
  const { x, y, w, h } = title;
  const { textColor: fill, fontFamily, fontSize, fontWeight } = style;
  const tab: Drawn = { tag: 'path', attributes: { d: `M${x} ${y + h}V${y + 4}Q${x} ${y} ${x + 4} ${y}H${x + w - 4}Q${x + w} ${y} ${x + w} ${y + 4}V${y + h}Z`, fill: style.color } };
  if (!isReadable) return [tab];
  return [tab, { tag: 'text', attributes: { x: x + w / 2, y: y + h / 2 + fontSize * 0.36, textAnchor: 'middle', fontFamily, fontSize, fontWeight, fill }, text }];
}

/** The brackets of all summaries. */
export function drawBrackets({ groups }: Pick<Scene, 'groups'>, highlight: Highlight | null = null): Drawn[] {
  return groups.flatMap(group => {
    if (group.kind !== 'summary' || group.style.width === 0) return [];
    return fade(highlight, group.key, [{ tag: 'path', attributes: { d: bracket(group), fill: 'none', ...stroke(group) } }]);
  });
}

/** From the topics that are summed up, on one side, to the middle of the other. */
function bracket({ rect: { x, y, w, h }, side, style }: SceneGroup): string {
  const [from, to] = side === 'right' ? [x, x + w] : [x + w, x];
  const spine = (from + to) / 2;
  const [middle, bottom] = [y + h / 2, y + h];
  if (style.shape === 'square') return `M${from} ${y}H${spine}V${bottom}H${from}M${spine} ${middle}H${to}`;
  const curve = Math.min(10, h / 4);
  return `M${from} ${y}Q${spine} ${y} ${spine} ${y + curve}V${middle - curve}Q${spine} ${middle} ${to} ${middle}Q${spine} ${middle} ${spine} ${middle + curve}V${bottom - curve}Q${spine} ${bottom} ${from} ${bottom}`;
}
