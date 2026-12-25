import { LIGHT_TEXT, mix, readableOn } from '../style/color.ts';
import { FALLBACK_FONTS } from '../style/resolve.ts';
import { BADGE } from '../layout/tree.ts';
import { BASELINE, CARD_FONT, FLAG_WIDTH, ICON_SIZE, LABEL_FONT, NOTE_FONT, type TopicSize } from '../text/measure.ts';
import type { ContentFlag } from '../topic/tree.ts';
import type { Rect, Scene, SceneEdge, SceneNode } from './build.ts';
import { isOnCard, joinY } from './edge.ts';
import { drawBack, drawBrackets, drawTabs } from './groups.ts';
import { fade, type Highlight } from './highlight.ts';
import { drawCheck, drawMarker } from './icons.ts';
import { drawFront } from './relationship.ts';

/** One shape of a drawing. Attributes have the names React uses, such as `strokeWidth`. An `image` names its file as the map does, 'xap:resources/a.png'. */
export interface Drawn {
  tag: 'rect' | 'ellipse' | 'circle' | 'path' | 'text' | 'tspan' | 'g' | 'image';
  attributes: Record<string, string | number>;
  text?: string;
  /** Shown while the mouse rests on the shape. */
  hint?: string;
  children?: Drawn[];
}

export { drawBack, drawBrackets, drawFront, drawTabs };

const INK = '#1d2329';
const CORNER = 8;
export const BADGE_LINE = 1.5;

/** Original line drawings on a 14 x 14 grid, with what each one means. */
const FLAGS: Record<ContentFlag, { hint: string; path: string }> = {
  note: { hint: 'Has a note', path: 'M2 4h10M2 7h10M2 10h6' },
  link: { hint: 'Has a link', path: 'M6 3H3v8h8V8M8 2.5h3.5V6M11.5 2.5L6.5 7.5' },
  attachment: { hint: 'Has an attached file', path: 'M10 5v5a3 3 0 0 1-6 0V4a2 2 0 0 1 4 0v5.5' },
  relationship: { hint: 'Is connected to a topic that is not shown', path: 'M2 10Q7 1 12 8M12 8l-.5-3.500M12 8L8.700 7' },
  audio: { hint: 'Has an audio note', path: 'M5 6V4a2 2 0 0 1 4 0v2a2 2 0 0 1-4 0M3 6.500a4 4 0 0 0 8 0M7 10.500V13' },
};

type Surroundings = Pick<Scene, 'background'>;
const isDark = ({ background }: Surroundings) => readableOn(background) === LIGHT_TEXT;
const inkOn = (scene: Surroundings) => (isDark(scene) ? LIGHT_TEXT : INK);

/** Everything on the map, without what only the editor shows. */
export function drawScene(scene: Scene, highlight: Highlight | null = null): Drawn[] {
  const topics = scene.nodes.flatMap(node => {
    const [topic, isHolding] = [drawTopic(node, scene), highlight?.holding.has(node.key) ?? false];
    const badge = drawBadge(node, scene, isHolding);
    return isHolding ? [...fade(highlight, node.key, topic), ...badge] : fade(highlight, node.key, [...topic, ...badge]);
  });
  const edges = scene.edges.flatMap(edge => fade(highlight, edge.key, [drawEdge(edge)]));
  return [...drawBack(scene, highlight), ...edges, ...drawTabs(scene, highlight), ...drawBrackets(scene, highlight), ...topics, ...drawFront(scene, highlight)];
}

/**
 * A topic with everything on it, without the badge beside it. Its title is the first text.
 * Small pictures leave out dates, because they are drawn where the time zone can be another one.
 */
export function drawTopic(node: SceneNode, scene: Surroundings, hasDates = true): Drawn[] {
  return [
    ...drawOutline(node, scene),
    ...drawImage(node, scene),
    ...drawTitle(node),
    ...drawIcons(node),
    ...drawNote(node, scene),
    ...drawCard(node, scene, hasDates),
    ...drawFlags(node),
    ...drawLabels(node, scene),
  ];
}

export function drawOutline(node: SceneNode, scene: Surroundings): Drawn[] {
  const { box, style } = node;
  const { x, y, w, h } = box;
  const isCard = isOnCard(node);
  const shape = isCard && style.shape === 'underline' ? 'roundedRect' : style.shape;
  const fill = isCard ? cardFill(scene) : (style.fill ?? 'none');
  let border: Drawn['attributes'] = style.borderWidth > 0 ? { stroke: style.borderColor, strokeWidth: style.borderWidth } : {};
  if (isCard && (style.shape === 'underline' || style.borderWidth === 0)) border = { stroke: cardBorder(scene), strokeWidth: 1 };
  const rect: Drawn = { tag: 'rect', attributes: { x, y, width: w, height: h, rx: shape === 'roundedRect' ? CORNER : 0, fill } };
  const pointer = drawPointer(node);
  switch (shape) {
    case 'underline': {
      const line: Drawn = { tag: 'path', attributes: { d: `M${x} ${y + h}H${x + w}`, fill: 'none', ...border } };
      return style.fill === null ? [...pointer, line] : [...pointer, rect, line];
    }
    case 'ellipse':
      return [...pointer, { tag: 'ellipse', attributes: { cx: x + w / 2, cy: y + h / 2, rx: w / 2, ry: h / 2, fill, ...border } }];
    default:
      return [...pointer, { ...rect, attributes: { ...rect.attributes, ...border } }];
  }
}

/** From a callout to what it is about. */
function drawPointer({ box, style, pointer }: SceneNode): Drawn[] {
  if (!pointer) return [];
  const half = Math.min(5, box.w / 2);
  const top = box.y + box.h * (style.shape === 'ellipse' ? 0.8 : 1) - 1;
  const d = `M${pointer.x - half} ${top}L${pointer.x + half} ${top}L${pointer.x} ${pointer.y}Z`;
  return [{ tag: 'path', attributes: { d, fill: style.fill ?? style.borderColor } }];
}

const cardFill = (scene: Surroundings) => (isDark(scene) ? mix('#ffffff', scene.background, 0.1) : '#ffffff');
const cardBorder = (scene: Surroundings) => (isDark(scene) ? mix('#ffffff', scene.background, 0.25) : '#dfe3e6');

export function drawTitle(node: SceneNode): Drawn[] {
  const { box, size, style } = node;
  if (size.pieces) return drawPieces(node, size.pieces);
  const left = box.x + size.title.x;
  const x = { left, center: left + size.title.w / 2, right: left + size.title.w }[style.align];
  const first = box.y + size.title.y + size.lineHeight / 2 + style.fontSize * BASELINE;
  return [
    {
      tag: 'text',
      attributes: {
        fontFamily: style.fontFamily,
        fontSize: style.fontSize,
        fontWeight: style.fontWeight,
        ...(style.italic && { fontStyle: 'italic' }),
        ...(style.decoration !== 'none' && { textDecoration: style.decoration }),
        fill: style.textColor,
        textAnchor: { left: 'start', center: 'middle', right: 'end' }[style.align],
        xmlSpace: 'preserve',
      },
      children: size.lines.map((text, i) => ({ tag: 'tspan', attributes: { x, y: first + i * size.lineHeight }, text })),
    },
  ];
}

/** A title whose parts look different. Every part says where it is, so that all programs agree. */
function drawPieces({ box, style }: SceneNode, pieces: NonNullable<TopicSize['pieces']>): Drawn[] {
  const { fontFamily, fontSize, fontWeight, italic, textColor } = style;
  const parts = pieces.map(({ x, y, run: { text, style: own } }): Drawn => ({
    tag: 'tspan',
    attributes: {
      x: box.x + x,
      y: box.y + y,
      ...(own.textColor !== textColor && { fill: own.textColor }),
      ...(own.fontFamily !== fontFamily && { fontFamily: own.fontFamily }),
      ...(own.fontSize !== fontSize && { fontSize: own.fontSize }),
      ...(own.fontWeight !== fontWeight && { fontWeight: own.fontWeight }),
      ...(own.italic !== italic && { fontStyle: own.italic ? 'italic' : 'normal' }),
      // Always here, because a part cannot take away a line under the whole text.
      ...(own.decoration !== 'none' && { textDecoration: own.decoration }),
    },
    text,
  }));
  return [{ tag: 'text', attributes: { fontFamily, fontSize, fontWeight, ...(italic && { fontStyle: 'italic' }), fill: textColor, textAnchor: 'start', xmlSpace: 'preserve' }, children: parts }];
}

const PLATE = 4;

function drawImage({ box, size, style }: SceneNode, scene: Surroundings): Drawn[] {
  if (!size.image) return [];
  const { name, rect, isEquation } = size.image;
  const [x, y] = [box.x + rect.x, box.y + rect.y];
  const place = { x, y, width: rect.w, height: rect.h };
  const image: Drawn[] = name === null ? missingImage(place) : [{ tag: 'image', attributes: { href: `xap:${name}`, ...place } }];
  // Equations are black, whatever they are on.
  if (!isEquation || readableOn(style.fill ?? scene.background) !== LIGHT_TEXT) return image;
  const plate = { x: x - PLATE, y: y - PLATE, width: rect.w + 2 * PLATE, height: rect.h + 2 * PLATE };
  return [{ tag: 'rect', attributes: { ...plate, rx: PLATE, fill: '#ffffff' } }, ...image];
}

/** A gray box in the place of a picture that cannot be shown. */
export function missingImage({ x, y, width, height }: Drawn['attributes']): Drawn[] {
  const [left, top, w, h] = [x, y, width, height].map(Number) as [number, number, number, number];
  const scale = Math.min(w, h, 60) / 28;
  const icon = {
    d: 'M2 3h10v8H2zM2 10l3-3 2 2 2-2 3 3M9 5.2v.1',
    transform: `translate(${left + w / 2 - 7 * scale} ${top + h / 2 - 7 * scale}) scale(${scale})`,
    fill: 'none',
    stroke: '#9aa3ab',
    strokeWidth: 0.9,
    strokeLinejoin: 'round',
  };
  return [group([{ tag: 'rect', attributes: { x: left, y: top, width: w, height: h, rx: 4, fill: '#e8ebee' } }, { tag: 'path', attributes: icon }])];
}

function drawIcons({ box, size }: SceneNode): Drawn[] {
  return size.icons.flatMap(({ kind, id, x, y }) =>
    kind === 'check' ? drawCheck(id === 'done', box.x + x, box.y + y) : drawMarker(id, box.x + x, box.y + y, ICON_SIZE),
  );
}

/** One line of the app's own text, centered on `y`. */
function note(text: string, x: number, y: number, fontSize: number, fill: string, textAnchor = 'start'): Drawn {
  return { tag: 'text', attributes: { x, y: y + fontSize * 0.36, textAnchor, fontFamily: FALLBACK_FONTS, fontSize, fill }, text };
}

/** In a group, because the title is the only text directly on a topic. */
const group = (children: Drawn[], hint?: string): Drawn => ({ tag: 'g', attributes: {}, ...(hint !== undefined && { hint }), children });

function drawNote({ box, size, style }: SceneNode, scene: Surroundings): Drawn[] {
  if (!size.note) return [];
  const { lines, x, y, lineHeight } = size.note;
  const color = mix(style.textColor, style.fill ?? scene.background, 0.85);
  return [group(lines.map((text, i) => note(text.replace(/^ +/, spaces => '\u00a0'.repeat(spaces.length)), box.x + x, box.y + y + i * lineHeight, NOTE_FONT, color)))];
}

function drawCard({ box, size, style }: SceneNode, scene: Surroundings, hasDates: boolean): Drawn[] {
  if (!size.card) return [];
  const { bar, percent, dates, days, daysWidth, y } = size.card;
  const base = style.fill ?? cardFill(scene);
  const shade = (strength: number) => mix(style.textColor, base, strength);
  const place = { x: box.x + bar.x, y: box.y + bar.y, height: bar.h, rx: bar.h / 2 };
  const left = box.x + bar.x;
  const right = box.x + box.w - bar.x;
  const middle = box.y + y;
  const progress = Number.parseInt(percent) / 100;
  const shapes: Drawn[] = [{ tag: 'rect', attributes: { ...place, width: bar.w, fill: shade(0.15) } }];
  if (progress > 0) shapes.push({ tag: 'rect', attributes: { ...place, width: Math.max(bar.h, bar.w * progress), fill: shade(0.6) } });
  shapes.push(note(percent, right, box.y + bar.y + bar.h / 2, CARD_FONT, shade(0.85), 'end'));
  if (hasDates && dates !== null) shapes.push(note(dates, left, middle, CARD_FONT, shade(0.85)));
  if (hasDates && days !== null) {
    shapes.push(
      { tag: 'rect', attributes: { x: right - daysWidth, y: middle - 8, width: daysWidth, height: 16, rx: 8, fill: shade(0.1) } },
      note(days, right - daysWidth / 2, middle, CARD_FONT, shade(0.85), 'middle'),
    );
  }
  return [group(shapes)];
}

function drawLabels({ box, size }: SceneNode, scene: Surroundings): Drawn[] {
  const [border, color] = isDark(scene) ? [mix('#ffffff', scene.background, 0.35), mix('#ffffff', scene.background, 0.75)] : ['#c9d0d6', '#5b6670'];
  return size.labels.map(({ label, text, rect }) => {
    const [x, y] = [box.x + rect.x, box.y + rect.y];
    const outline: Drawn = {
      tag: 'rect',
      attributes: { x: x + 0.5, y: y + 0.5, width: rect.w - 1, height: rect.h - 1, rx: 4, fill: scene.background, stroke: border, strokeWidth: 1 },
    };
    return group([outline, note(text, x + rect.w / 2, y + rect.h / 2, LABEL_FONT, color, 'middle')], label);
  });
}

const FLAG_SIZE = 14;

/** Where the icon for this content is, or null if the topic has none. */
export function flagBox({ box, size, flags }: Pick<SceneNode, 'box' | 'size' | 'flags'>, flag: ContentFlag): Rect | null {
  const at = flags.indexOf(flag);
  if (at === -1) return null;
  const left = box.x + box.w - size.padX - flags.length * FLAG_WIDTH;
  return { x: left + at * FLAG_WIDTH + 4, y: box.y + size.title.y + size.title.h / 2 - FLAG_SIZE / 2, w: FLAG_SIZE, h: FLAG_SIZE };
}

function drawFlags(node: SceneNode): Drawn[] {
  const { style, flags } = node;
  return flags.map(flag => drawFlag(flag, flagBox(node, flag)!, style.textColor));
}

/** The icon for something a topic has, with its top left corner at x, y. */
export function drawFlag(flag: ContentFlag, { x, y }: { x: number; y: number }, color: string): Drawn {
  return {
    tag: 'g',
    attributes: { transform: `translate(${x} ${y})`, opacity: 0.75 },
    hint: FLAGS[flag].hint,
    children: [
      { tag: 'rect', attributes: { width: FLAG_SIZE, height: FLAG_SIZE, fill: 'none', pointerEvents: 'all' } }, // the hint shows between the lines too
      { tag: 'path', attributes: { d: FLAGS[flag].path, fill: 'none', stroke: color, strokeWidth: 1.3, strokeLinecap: 'round', strokeLinejoin: 'round' } },
    ],
  };
}

/** How wide the badge of a topic is that hides this many. */
export const badgeWidth = (hiddenCount: number) => Math.max(28, 8 + 6.5 * `+${hiddenCount}`.length);

/** Where the badge or button of a topic goes: at the side where its subtopics are or would be. */
export function badgeBox(node: Pick<SceneNode, 'box' | 'size' | 'style' | 'hiddenCount'>): Rect {
  const { box, size, hiddenCount } = node;
  const [w, h] = [hiddenCount > 0 ? badgeWidth(hiddenCount) : BADGE.height, BADGE.height];
  const isRight = box.side === 'right';
  if (box.flow === 'row' || box.flow === 'list') {
    const x = box.flow === 'row' ? box.x + (box.w - w) / 2 : isRight ? box.x : box.x + box.w - w;
    return { x, y: box.y + box.h + size.below + BADGE.gap, w, h };
  }
  return { x: isRight ? box.x + box.w + BADGE.gap : box.x - BADGE.gap - w, y: joinY(node) - h / 2, w, h };
}

/** "+3" beside a collapsed topic. */
export function drawBadge(node: SceneNode, scene: Surroundings, isFilled = false): Drawn[] {
  if (node.hiddenCount === 0) return [];
  const { x, y, w, h } = badgeBox(node);
  const color = node.style.lineColor;
  const text = {
    x: x + w / 2,
    y: y + h / 2 + 4,
    textAnchor: 'middle',
    fontFamily: FALLBACK_FONTS,
    fontSize: 11,
    fill: isFilled ? readableOn(color) : inkOn(scene),
  };
  return [
    badgeOutline(node, isFilled ? color : scene.background),
    { tag: 'text', attributes: text, text: `+${node.hiddenCount}` },
  ];
}

/** The button for collapsing a topic. Only the editor shows it. */
export function drawCollapse(node: SceneNode, scene: Surroundings): Drawn[] {
  const { x, y, w, h } = badgeBox(node);
  const minus = { d: `M${x + w / 2 - 4} ${y + h / 2}h8`, stroke: inkOn(scene), strokeWidth: BADGE_LINE };
  return [badgeOutline(node, scene.background), { tag: 'path', attributes: minus }];
}

function badgeOutline(node: SceneNode, fill: string): Drawn {
  const { x, y, w, h } = badgeBox(node);
  return {
    tag: 'rect',
    attributes: { x, y, width: w, height: h, rx: h / 2, fill, stroke: node.style.lineColor, strokeWidth: BADGE_LINE },
  };
}

export function drawEdge({ d, color, width }: SceneEdge): Drawn {
  return { tag: 'path', attributes: { d, stroke: color, strokeWidth: width, fill: 'none' } };
}
