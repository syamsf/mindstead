import { newId } from '../edit/id.ts';
import type { Edit } from '../edit/topics.ts';
import type { Sheet, StyleRef } from '../xmind/types.ts';
import { readableOn } from './color.ts';
import { plainLineColor, propertiesOf, type LineShape, type Shape } from './resolve.ts';

type Properties = Record<string, string>;

export interface Theme {
  id: string;
  name: string;
  /** What it says about the map, each kind of topic, and what is around and between topics. */
  theme: Record<string, { properties: Properties }>;
}

interface Look {
  background: string;
  center: { fill: string; shape: Shape };
  /** A color as `fill` is the same for all branches. */
  main: { fill: 'branch' | 'none' | string; shape: Shape };
  sub: { fill: 'tint' | 'none'; shape: Shape };
  lines: LineShape;
  branches: string;
  /** Of what stands apart from the branches: brackets, summaries and callouts. */
  ink: string;
  /** Of floating topics. */
  soft: string;
  /** Of boundaries and relationships. */
  quiet: string;
}

const shaped = (shape: Shape) => ({ 'shape-class': `org.xmind.topicShape.${shape}` });
const text = (size: number, weight: number, align = 'left') => ({ 'fo:font-size': `${size}pt`, 'fo:font-weight': String(weight), 'fo:text-align': align });
const filled = (color: string) => ({ 'svg:fill': color, 'fill-pattern': 'solid' });
const outlined = (width: number) => ({ 'fill-pattern': 'none', 'border-line-width': `${width}pt` });

type Entries = Record<string, Properties>;

/** XMind writes colors in capitals. */
const write = (color: string) => color.toUpperCase();

function entriesFrom({ background, center, main, sub, lines, branches, ink, soft, quiet }: Look): Entries {
  const line = { 'line-class': `org.xmind.branchConnection.${lines}` };
  const mainFill = main.fill === 'none' ? outlined(2) : main.fill === 'branch' ? filled('inherited') : { ...filled(main.fill), 'border-line-width': '1.5pt' };
  return {
    map: { 'svg:fill': background, 'multi-line-colors': branches },
    centralTopic: { ...shaped(center.shape), ...line, ...filled(center.fill), ...text(24, 600, 'center'), 'line-width': '3pt' },
    mainTopic: { ...shaped(main.shape), ...line, ...mainFill, ...text(16, 600), 'line-width': '2pt' },
    subTopic: { ...shaped(sub.shape), ...line, 'fill-pattern': sub.fill === 'tint' ? 'solid' : 'none', ...text(14, 400) },
    floatingTopic: { ...shaped(main.shape), ...line, ...filled(soft), ...text(16, 600), 'line-width': '2pt' },
    summaryTopic: { ...shaped(main.shape === 'rect' ? 'rect' : 'roundedRect'), ...line, ...outlined(1.5), ...text(14, 400), 'border-line-color': ink },
    calloutTopic: { ...shaped('roundedRect'), ...line, ...filled(ink), ...text(12, 400) },
    boundary: { 'line-color': quiet, 'line-width': '1.5pt', 'line-pattern': 'dash' },
    summary: { 'line-color': ink, 'line-width': '2pt', 'line-pattern': 'solid' },
    relationship: { 'line-color': quiet, 'line-width': '2pt', 'line-pattern': 'dash' },
  };
}

/**
 * Whatever a theme does not say, XMind takes from one of its own, where titles are white or black whatever is behind them
 * and most topics have a border. "inherited" makes it choose a color that goes with the rest, as this app does. But for what
 * stands apart from the branches it chooses a color of one of them, so those colors are named.
 */
function completed(entries: Entries, { background, ink, soft }: Look): Entries {
  const textBehind: Record<string, string> = { floatingTopic: soft, summaryTopic: background, calloutTopic: ink, relationship: background };
  const textColor = (kind: string) => (textBehind[kind] === undefined ? 'inherited' : write(readableOn(textBehind[kind])));
  const complete = (kind: string, own: Properties): Properties => {
    if (kind === 'boundary' || kind === 'relationship') return { 'fo:color': textColor(kind), ...own };
    if (!kind.endsWith('Topic')) return own;
    // An underline is the border, and as thick as the line that leads to it.
    const border: Properties = own['shape-class'] === shaped('underline')['shape-class'] ? {} : { 'border-line-width': '0pt' };
    const fill = { 'svg:fill': kind === 'summaryTopic' ? ink : 'inherited' };
    const line: Properties = kind === 'floatingTopic' ? { 'line-color': write(plainLineColor(background)) } : {};
    return { 'fo:color': textColor(kind), ...fill, ...line, 'border-line-color': 'inherited', ...border, ...own };
  };
  return Object.fromEntries(Object.entries(entries).map(([kind, own]) => [kind, complete(kind, own)]));
}

/** What each theme said before it was complete. Maps from then still have it. */
const BEFORE = new Map<string, Entries>();

function theme(name: string, look: Look): Theme {
  const [id, entries] = [name.toLowerCase(), entriesFrom(look)];
  BEFORE.set(id, entries);
  return { id, name, theme: Object.fromEntries(Object.entries(completed(entries, look)).map(([kind, properties]) => [kind, { properties }])) };
}

export const THEMES: readonly Theme[] = [
  theme('Classic', {
    background: '#FFFFFF',
    center: { fill: '#1D2329', shape: 'roundedRect' },
    main: { fill: 'branch', shape: 'roundedRect' },
    sub: { fill: 'none', shape: 'underline' },
    lines: 'curve',
    branches: '#2F6FED #0E8476 #E5793A #8E5BD6 #D33772 #657F01',
    ink: '#1D2329',
    soft: '#E3E7EA',
    quiet: '#9AA3AB',
  }),
  theme('Paper', {
    background: '#FBF7EF',
    center: { fill: '#3B3228', shape: 'rect' },
    main: { fill: 'none', shape: 'rect' },
    sub: { fill: 'none', shape: 'roundedRect' },
    lines: 'roundedElbow',
    branches: '#B5533C #C98A2B #6F8F3A #3E7F78 #55689E #93527A',
    ink: '#3B3228',
    soft: '#EDE4D3',
    quiet: '#A89B86',
  }),
  theme('Slate', {
    background: '#1F2630',
    center: { fill: '#F2F5F8', shape: 'roundedRect' },
    main: { fill: 'branch', shape: 'roundedRect' },
    sub: { fill: 'none', shape: 'underline' },
    lines: 'curve',
    branches: '#FF8A73 #FFC15E #9FDC7C #5FD4C4 #7FB2FF #D79BFF',
    ink: '#F2F5F8',
    soft: '#3A4656',
    quiet: '#8D9AAB',
  }),
  theme('Meadow', {
    background: '#F4F9F1',
    center: { fill: '#2F5D3A', shape: 'ellipse' },
    main: { fill: '#E0EFD8', shape: 'roundedRect' },
    sub: { fill: 'none', shape: 'underline' },
    lines: 'curve',
    branches: '#4C8C4A #8AA62F #C79A1E #2F8F83 #5B7FB0 #A2603F',
    ink: '#2F5D3A',
    soft: '#D3E6C9',
    quiet: '#8FA58A',
  }),
  theme('Harbor', {
    background: '#FFFFFF',
    center: { fill: '#12395B', shape: 'rect' },
    main: { fill: 'branch', shape: 'rect' },
    sub: { fill: 'tint', shape: 'rect' },
    lines: 'elbow',
    branches: '#1F6F9F #16828A #358367 #5A6FB8 #8060A8 #B0567F',
    ink: '#12395B',
    soft: '#DCE8F1',
    quiet: '#8CA3B5',
  }),
  theme('Ember', {
    background: '#FFF8F3',
    center: { fill: '#7A1F12', shape: 'roundedRect' },
    main: { fill: 'branch', shape: 'roundedRect' },
    sub: { fill: 'none', shape: 'roundedRect' },
    lines: 'straight',
    branches: '#D2401F #E57A27 #D99A0B #A8432F #8C2F55 #5F4A42',
    ink: '#7A1F12',
    soft: '#F8DFCF',
    quiet: '#B79A8B',
  }),
  theme('Mono', {
    background: '#FFFFFF',
    center: { fill: '#000000', shape: 'rect' },
    main: { fill: 'none', shape: 'rect' },
    sub: { fill: 'none', shape: 'underline' },
    lines: 'elbow',
    branches: '#1D2329',
    ink: '#000000',
    soft: '#E6E6E6',
    quiet: '#9E9E9E',
  }),
  theme('Candy', {
    background: '#FFFAFD',
    center: { fill: '#5B2A86', shape: 'ellipse' },
    main: { fill: 'branch', shape: 'ellipse' },
    sub: { fill: 'tint', shape: 'roundedRect' },
    lines: 'curve',
    branches: '#DD286A #F08A3C #D3A900 #2FAB7A #499CE3 #9355DF',
    ink: '#5B2A86',
    soft: '#F3DDF0',
    quiet: '#B79BC4',
  }),
];

/** The theme as a file has it. */
export function themeEntries(id: string): Record<string, StyleRef> | null {
  const found = THEMES.find(each => each.id === id);
  return found ? Object.fromEntries(Object.entries(found.theme).map(([kind, { properties }]) => [kind, { id: newId(), properties }])) : null;
}

/** What only the old theme can have. The two ids name themes of XMind. */
const ONLY_OLD = ['level3', 'skeletonThemeId', 'colorThemeId'];

/** Topics keep the looks of their own. The sheet's own background goes, because it was chosen for another theme. */
export function setTheme(sheet: Sheet, id: string): Edit | null {
  const [chosen, entries] = [THEMES.find(each => each.id === id), themeEntries(id)];
  const { 'svg:fill': background, ...others } = propertiesOf(sheet.style);
  if (!chosen || !entries || (background === undefined && themeOf(sheet) === id && isComplete(sheet, chosen))) return null;
  const kept = Object.fromEntries(Object.entries(sheet.theme ?? {}).filter(([name]) => !ONLY_OLD.includes(name)));
  const { style, ...bare } = sheet;
  const ownStyle = Object.keys(others).length > 0 || (style && background === undefined) ? { style: { ...style, properties: others } as StyleRef } : {};
  return { sheet: { ...bare, ...ownStyle, theme: { ...kept, ...entries } }, selection: [] };
}

const isSame = (a: Record<string, unknown>, b: Properties) => Object.keys(a).length === Object.keys(b).length && Object.entries(b).every(([name, value]) => a[name] === value);
const says = (sheet: Sheet, entries: Entries) => Object.entries(entries).every(([kind, properties]) => isSame(propertiesOf(sheet.theme?.[kind]), properties));

const isComplete = (sheet: Sheet, { theme: entries }: Theme) => says(sheet, Object.fromEntries(Object.entries(entries).map(([kind, { properties }]) => [kind, properties])));

/** The theme a sheet has, by what it says and not by a mark in the file. */
export function themeOf(sheet: Sheet): string | null {
  if (sheet.theme?.level3 !== undefined) return null;
  return THEMES.find(each => isComplete(sheet, each) || says(sheet, BEFORE.get(each.id)!))?.id ?? null;
}
