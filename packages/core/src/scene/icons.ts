import { FALLBACK_FONTS } from '../style/resolve.ts';
import { mix } from '../style/color.ts';
import { canonicalMarker, markerName } from '../topic/markers.ts';
import type { Drawn } from './draw.ts';
import { LUCIDE } from './lucide.ts';

/*
 * Drawings for markers, on a 16 x 16 grid. They are this project's own, not XMind's: simple shapes for
 * most, and Lucide's outlines for arrows and symbols.
 */

const COLORS: Record<string, string> = {
  red: '#d9433b',
  orange: '#e8862e',
  yellow: '#deae1b',
  green: '#3a9e5c',
  blue: '#3b82d0',
  purple: '#8a5cc7',
  gray: '#8a949c',
  grey: '#8a949c',
  'dark-blue': '#27408b',
  'dark-green': '#1f6b45',
  'dark-gray': '#4a545c',
  'dark-purple': '#55308f',
};
const INK = '#3d2c08';
const WHITE = '#ffffff';
const PRIORITY_COLORS = ['#d9433b', '#e8862e', '#c99a10', '#3a9e5c', '#1f8a9c', '#3b82d0', '#8a5cc7', '#c2508f', '#6b767f'];
const PARTS: Record<string, number> = { start: 0, oct: 1, quarter: 2, '3oct': 3, half: 4, '5oct': 5, '3quar': 6, '7oct': 7 };

type Attributes = Drawn['attributes'];
const path = (d: string, attributes: Attributes): Drawn => ({ tag: 'path', attributes: { d, ...attributes } });
const circle = (cx: number, cy: number, r: number, attributes: Attributes): Drawn => ({ tag: 'circle', attributes: { cx, cy, r, ...attributes } });
const line = (d: string, stroke: string, strokeWidth: number): Drawn =>
  path(d, { fill: 'none', stroke, strokeWidth, strokeLinecap: 'round', strokeLinejoin: 'round' });
const plate = (fill: string): Drawn => ({ tag: 'rect', attributes: { width: 16, height: 16, rx: 3.5, fill } });
const letters = (text: string, fontSize: number): Drawn => ({
  tag: 'text',
  attributes: { x: 8, y: 8 + fontSize * 0.36, textAnchor: 'middle', fontFamily: FALLBACK_FONTS, fontSize, fontWeight: 700, fill: WHITE },
  text,
});
const glyph = (name: keyof typeof LUCIDE, color: string, size: number, width = 2.2): Drawn => ({
  tag: 'g',
  attributes: { transform: `translate(${8 - size / 2} ${8 - size / 2}) scale(${size / 24})` },
  children: [line(LUCIDE[name], color, width)],
});

const STAR = Array.from({ length: 10 }, (_, i) => {
  const [radius, angle] = [i % 2 === 0 ? 7.8 : 3.4, (i * Math.PI) / 5];
  return `${(8 + radius * Math.sin(angle)).toFixed(2)} ${(8.6 - radius * Math.cos(angle)).toFixed(2)}`;
});
const WHOLE_STAR = `M${STAR.join('L')}z`;
const LEFT_HALF_OF_STAR = `M${[STAR[0], ...STAR.slice(5)].join('L')}z`;

const THINGS: Record<string, (color: string) => Drawn[]> = {
  flag: color => [path('M4 2h10l-2.6 3.7L14 9.400H4z', { fill: color }), line('M3.500 1.500v13', color, 1.6)],
  star: color => [path(WHOLE_STAR, { fill: color })],
  'half-star': color => [path(LEFT_HALF_OF_STAR, { fill: color }), path(WHOLE_STAR, { fill: 'none', stroke: color, strokeWidth: 1.2, strokeLinejoin: 'round' })],
  people: color => [circle(8, 4.6, 3.4, { fill: color }), path('M1.500 15c0-3.900 2.700-6 6.500-6s6.500 2.100 6.500 6z', { fill: color })],
  tag: color => [
    path('M1.500 3a1.500 1.500 0 0 1 1.500-1.500h5L14.700 8.200a1.500 1.500 0 0 1 0 2.100l-4.400 4.400a1.500 1.500 0 0 1-2.100 0L1.500 8z', { fill: color }),
    circle(5, 5, 1.4, { fill: WHITE }),
  ],
};

const FACE = '#f5c63c';
const EYES = [circle(5.4, 6.4, 1.1, { fill: INK }), circle(10.6, 6.4, 1.1, { fill: INK })];
const SMILE = line('M4.600 9.700q3.400 3.400 6.800 0', INK, 1.3);
const FROWN = line('M5 11.600q3-2.800 6 0', INK, 1.3);
const GRIN = path('M4 8.800h8q-.3 4.200-4 4.200t-4-4.200z', { fill: INK });
const TEAR = '#3b82d0';
const HEART = 'l-1.700-1.700a1.080 1.080 0 0 1 1.700-1.400a1.080 1.080 0 0 1 1.700 1.400z';
const FACES: Record<string, Drawn[]> = {
  smile: [...EYES, SMILE],
  laugh: [line('M4 6.700q1.300-1.700 2.600 0M9.400 6.700q1.300-1.700 2.600 0', INK, 1.2), GRIN],
  'cry-laugh': [
    line('M4.400 6.500q1.200-1.600 2.400 0M9.200 6.500q1.200-1.600 2.400 0', INK, 1.2),
    GRIN,
    circle(2.3, 8.4, 1.7, { fill: TEAR }),
    circle(13.7, 8.4, 1.7, { fill: TEAR }),
  ],
  love: [path(`M5.200 8.200${HEART}M10.800 8.200${HEART}`, { fill: COLORS.red!, stroke: COLORS.red!, strokeWidth: 0.8 }), SMILE],
  adore: [
    ...[5.1, 10.9].map(x => ({
      tag: 'g' as const,
      attributes: { transform: `translate(${x - 2.7} 3.4) scale(0.34)` },
      children: [path(WHOLE_STAR, { fill: '#b3541e' })],
    })),
    GRIN,
  ],
  embarrass: [...EYES, circle(3.4, 9.2, 1.5, { fill: '#ee7f6d' }), circle(12.6, 9.2, 1.5, { fill: '#ee7f6d' }), line('M6 10.800q2 1.200 4 0', INK, 1.2)],
  think: [...EYES, line('M9 3.900q1.700-1.300 3.200 0M5.500 11.400l4.500-1', INK, 1.2)],
  boring: [line('M3.900 6.500h3M9.100 6.500h3M5.300 11h5.400', INK, 1.3)],
  surprise: [...EYES, circle(8, 11, 1.9, { fill: INK })],
  sad: [...EYES, FROWN],
  upset: [line('M4 5.500l2.600 1.700M4 7.200h2.600M12 5.500L9.400 7.200M9.400 7.200H12', INK, 1.1), line('M4.800 11.300q1-1.600 2.100 0t2.100 0t2.100 0', INK, 1.2)],
  cry: [...EYES, FROWN, path('M4.500 8.300q-2 3.100 0 4q2-.9 0-4z', { fill: TEAR })],
  angry: [...EYES, line('M3.600 3.900l3.200 1.500M12.400 3.900L9.200 5.400', INK, 1.3), FROWN],
  devil: [...EYES, line('M3.900 3.900l2.700 1.200M12.100 3.900L9.400 5.100', INK, 1.2), SMILE],
};

const ARROW = 'arrow-';
const GLYPHS: Record<string, keyof typeof LUCIDE> = {
  'arrow-left': 'arrow-left',
  'arrow-right': 'arrow-right',
  'arrow-up': 'arrow-up',
  'arrow-down': 'arrow-down',
  'arrow-left-right': 'arrow-left-right',
  'arrow-up-down': 'arrow-up-down',
  'arrow-up-left': 'arrow-up-left',
  'arrow-up-right': 'arrow-up-right',
  'arrow-down-left': 'arrow-down-left',
  'arrow-down-right': 'arrow-down-right',
  'arrow-refresh': 'refresh-cw',
  'c_simbol-plus': 'plus',
  'c_simbol-minus': 'minus',
  'c_simbol-right': 'check',
  'c_simbol-wrong': 'x',
  'c_simbol-question': 'question-mark',
  'c_simbol-exclam': 'exclamation-mark',
  'c_simbol-info': 'info',
  'c_simbol-pause': 'pause',
  c_symbol_like: 'thumbs-up',
  c_symbol_dislike: 'thumbs-down',
  c_symbol_trophy: 'trophy',
  c_symbol_medals: 'medal',
  c_symbol_money: 'banknote',
  c_symbol_shopping_cart: 'shopping-cart',
  c_symbol_pie_chart: 'chart-pie',
  c_symbol_bar_chart: 'chart-column',
  c_symbol_line_graph: 'chart-line',
  c_symbol_contact: 'contact-round',
  c_symbol_telephone: 'phone',
  c_symbol_lock: 'lock',
  c_symbol_pen: 'pen',
  c_symbol_hourglass: 'hourglass',
  c_symbol_thermometer: 'thermometer',
  c_symbol_flight: 'plane',
  c_symbol_exercise: 'dumbbell',
  c_symbol_music: 'eighth-notes',
  c_symbol_drink: 'cup-soda',
  c_symbol_quote: 'quote',
  'symbol-plus': 'plus',
  'symbol-minus': 'minus',
  'symbol-divide': 'divide',
  'symbol-equality': 'equal',
  'symbol-not-equality': 'equal-not',
  'symbol-right': 'check',
  'symbol-wrong': 'x',
  'symbol-question': 'question-mark',
  'symbol-exclam': 'exclamation-mark',
  'symbol-info': 'info',
  'symbol-attention': 'triangle-exclamation-point',
  'symbol-no-entry': 'ban',
  'symbol-pause': 'pause',
  'symbol-idea': 'lightbulb',
  'symbol-lightning': 'zap',
  'symbol-pin': 'pin',
  'symbol-image': 'image',
  'symbol-code': 'code',
  'symbol-comment': 'message-circle',
  'symbol-notice': 'bell',
  'symbol-share': 'share-2',
  'symbol-rss': 'rss',
  'symbol-run': 'person-running',
  'symbol-entertainment': 'clapperboard',
  'symbol-diamond': 'diamond',
  'symbol-unlock': 'lock-open',
  'symbol-about': 'badge-info',
  'other-calendar': 'calendar',
  'other-clock': 'clock',
  'other-email': 'mail',
  'other-phone': 'phone',
  'other-phone2': 'smartphone',
  'other-fax': 'printer',
  'other-chat': 'messages-square',
  'other-people': 'users-round',
  'other-people2': 'users',
  'other-social': 'user-round-plus',
  'other-businesscard': 'id-card',
  'other-note': 'sticky-note',
  'other-lightbulb': 'lightbulb',
  'other-coffee-cup': 'coffee',
  'other-bomb': 'bomb',
  'other-lock': 'lock',
  'other-unlock': 'lock-open',
  'other-yes': 'check',
  'other-no': 'x',
  'other-question': 'question-mark',
  'other-exclam': 'exclamation-mark',
};

const GRAY = '#4a545c';
const COLORED: Record<string, string> = {
  'c_simbol-plus': '#3a9e5c',
  'c_simbol-right': '#3a9e5c',
  'c_simbol-minus': '#d9433b',
  'c_simbol-wrong': '#d9433b',
  'c_simbol-exclam': '#e8862e',
  'c_simbol-pause': '#e8862e',
  c_symbol_dislike: '#d9433b',
  c_symbol_thermometer: '#d9433b',
  c_symbol_like: '#e8862e',
  c_symbol_trophy: '#c99a10',
  c_symbol_medals: '#c99a10',
  c_symbol_money: '#3a9e5c',
  c_symbol_line_graph: '#3a9e5c',
  c_symbol_exercise: '#8a5cc7',
  c_symbol_music: '#8a5cc7',
  c_symbol_drink: '#8a5cc7',
};
const OTHERS = '#2f6fb3';

/** The shapes of a marker, or null for one this app has no picture for. */
function shapesOf(id: string): Drawn[] | null {
  const [, kind, detail] = /^(half-star|[a-z]+)-(.+)$/.exec(id) ?? [];
  if (kind !== undefined && detail !== undefined) {
    if (Object.hasOwn(THINGS, kind)) return Object.hasOwn(COLORS, detail) ? THINGS[kind]!(COLORS[detail]!) : null;
    const isKnown = markerName(id) !== id;
    if (kind === 'priority') return isKnown ? [circle(8, 8, 7.8, { fill: PRIORITY_COLORS[Number(detail) - 1]! }), letters(detail, 10.5)] : null;
    if (kind === 'task') return isKnown ? drawProgress(detail) : null;
    if (kind === 'smiley' && Object.hasOwn(FACES, detail)) return drawFace(detail);
    if (kind === 'week') return isKnown ? [plate('#3b82d0'), letters(markerName(id).slice(0, 2), 8.5)] : null;
    if (kind === 'month') return isKnown ? [plate('#b84a7f'), letters(markerName(id).slice(0, 3), 7.2)] : null;
  }
  if (id === 'symbol-100') return [plate(GRAY), letters('100', 7.6)];
  if (id === 'c_symbol_apostrophe') return [circle(8, 8, 8, { fill: COLORS.blue! }), path('M6.500 4h3.400v3.600q0 3.200-3 4.200q1.200-1.700 1.100-4.200H6.500z', { fill: WHITE })];
  if (id === 'c_symbol_heart' || id === 'c_symbol_broken_heart') {
    const crack = id === 'c_symbol_heart' ? [] : [line('M12.400 4.800L10 9l3.500 2.500L10.500 15l2 5', COLORS.red!, 2.4)];
    const heart = { ...glyph('heart', WHITE, 12), children: [path(LUCIDE.heart, { fill: WHITE }), ...crack] };
    return [circle(8, 8, 8, { fill: COLORS.red! }), heart];
  }
  if (!Object.hasOwn(GLYPHS, id)) return null;
  const name = GLYPHS[id]!;
  if (id.startsWith('c_')) return [circle(8, 8, 8, { fill: COLORED[id] ?? COLORS.blue! }), glyph(name, WHITE, 11, 2.6)];
  if (id.startsWith(ARROW)) return [plate(COLORS.blue!), glyph(name, WHITE, 13, 2.8)];
  const color = id.startsWith('symbol-') ? GRAY : OTHERS;
  return [plate(mix(color, WHITE, 0.16)), glyph(name, color, 13)];
}

function drawFace(name: string): Drawn[] {
  const isDevil = name === 'devil';
  const horns = isDevil ? [path('M1.800.5q-.4 3 1.800 4.500l2-2.500zM14.200.5q.4 3-1.800 4.500l-2-2.500z', { fill: '#8a5cc7' })] : [];
  return [...horns, circle(8, 8.2, 7.7, { fill: isDevil ? '#a983dd' : FACE }), ...FACES[name]!];
}

/** A pie that fills up clockwise. */
function drawProgress(name: string): Drawn[] {
  const color = COLORS.green!;
  if (name === 'done') return [circle(8, 8, 7.8, { fill: color }), line('M4.700 8.300l2.300 2.300l4.400-4.900', WHITE, 1.8)];
  const ring = (stroke: string) => circle(8, 8, 7, { fill: WHITE, stroke, strokeWidth: 1.6 });
  if (name === 'pause') return [ring(COLORS.gray!), line('M6.200 5.700v4.600M9.800 5.700v4.600', COLORS.gray!, 1.8)];
  const part = PARTS[name]! / 8;
  if (part === 0) return [ring(color)];
  const [x, y] = [8 + 4.8 * Math.sin(2 * Math.PI * part), 8 - 4.8 * Math.cos(2 * Math.PI * part)];
  return [ring(color), path(`M8 8V3.200A4.800 4.800 0 ${part > 0.5 ? 1 : 0} 1 ${x.toFixed(2)} ${y.toFixed(2)}z`, { fill: color })];
}

const UNKNOWN: Drawn[] = [
  path('M8 .8L15.200 8L8 15.200L.8 8z', { fill: '#eef1f2', stroke: '#8a949c', strokeWidth: 1.2, strokeLinejoin: 'round' }),
  circle(8, 8, 1.8, { fill: '#8a949c' }),
];

/** A marker with its top left corner at x, y. */
export function drawMarker(id: string, x: number, y: number, size: number): Drawn[] {
  const scale = size === 16 ? '' : ` scale(${size / 16})`;
  return [
    {
      tag: 'g',
      attributes: { transform: `translate(${x} ${y})${scale}` },
      hint: markerName(id),
      children: shapesOf(canonicalMarker(id)) ?? UNKNOWN,
    },
  ];
}

/** The checkbox of a simple task. */
export function drawCheck(isDone: boolean, x: number, y: number): Drawn {
  const green = COLORS.green!;
  const box: Attributes = { x: 1.5, y: 1.5, width: 13, height: 13, rx: 3.5, fill: isDone ? green : WHITE, stroke: isDone ? green : '#5b6670', strokeWidth: 1.5 };
  return {
    tag: 'g',
    attributes: { transform: `translate(${x} ${y})` },
    hint: isDone ? 'Done' : 'To do',
    children: [{ tag: 'rect', attributes: box }, ...(isDone ? [line('M4.800 8.300l2.200 2.200l4.200-4.700', WHITE, 1.7)] : [])],
  };
}
