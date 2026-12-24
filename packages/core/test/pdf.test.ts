import { getDocument, OPS, VerbosityLevel } from 'pdfjs-dist/legacy/build/pdf.mjs';
import { strFromU8, unzlibSync } from 'fflate';
import { expect, test } from 'vitest';
import {
  buildScene,
  highlight,
  MARKER_GROUPS,
  openXmind,
  pdfFile,
  sceneSize,
  TEXT_PICTURE,
  textPictures,
  type Drawn,
  type GlyphsOf,
  type MeasureText,
  type PdfPage,
  type PdfPicture,
  type Rect,
  type Scene,
  type Sheet,
  type Topic,
} from '../src/index.ts';
import { drawScene } from '../src/scene/draw.ts';
import { fixture } from './helpers.ts';

const WIDE = 0.6;
const measure: MeasureText = (text, font) => [...text].length * font.size * WIDE;
/** Every letter is a box. "fi" is one letter, as in many fonts, and Chinese ones are missing. */
const glyphsOf: GlyphsOf = text => {
  if (/\p{sc=Han}/u.test(text)) return null;
  return [...text.matchAll(/fi|./gsu)].map(([letter]) => ({ id: letter, d: letter === ' ' ? '' : 'M50 0V700H550V0Z', advance: [...letter].length * WIDE * 1000, text: letter }));
};
const noPictures = () => null;
const text = (content: string, more: Drawn['attributes'] = {}): Drawn => ({
  tag: 'text',
  attributes: { x: 100, y: 50, fontFamily: 'Inter', fontSize: 20, fill: '#000000', ...more },
  text: content,
});
const page = (shapes: Drawn[], view: Partial<Rect> = {}, background: string | null = null): PdfPage => ({ shapes, view: { x: 0, y: 0, w: 1000, h: 600, ...view }, background });
const fileOf = (shapes: Drawn[], pictureOf: (key: string) => PdfPicture | null = noPictures) => pdfFile([page(shapes)], 'T', glyphsOf, pictureOf);

async function read(bytes: Uint8Array) {
  const task = getDocument({ data: bytes.slice(), verbosity: VerbosityLevel.ERRORS });
  const document = await task.promise;
  const pages = [];
  for (let i = 1; i <= document.numPages; i++) {
    const page = await document.getPage(i);
    const { items } = await page.getTextContent({ disableNormalization: true });
    const { fnArray, argsArray } = await page.getOperatorList();
    pages.push({ view: page.view, userUnit: page.userUnit, items: items.filter(item => 'str' in item), fnArray, argsArray });
  }
  const { info } = await document.getMetadata();
  await task.destroy();
  return { pages, info: info as Record<string, unknown> };
}
const stringIn = (items: { str: string }[]) => items.map(({ str }) => str).join('');

test('text comes back exactly, in the order it is drawn', async () => {
  const lines = ['Größe (12%) \\ fi AVA → é', 'second <line>', '𝒜 & 5'];
  const { pages } = await read(fileOf(lines.map((line, i) => text(line, { y: 50 + 40 * i }))));
  expect(stringIn(pages[0]!.items)).toBe(lines.join(''));
});

test('text is where it is on the map, whatever it is aligned by', async () => {
  const width = 5 * WIDE * 20;
  for (const [textAnchor, left] of [['start', 100], ['middle', 100 - width / 2], ['end', 100 - width]] as const) {
    const { pages } = await read(pdfFile([page([text('Hello', { textAnchor })], { x: -30, y: -10 })], 'T', glyphsOf, noPictures));
    const [item] = pages[0]!.items;
    const [, , , , x, y] = item!.transform as number[];
    expect(x! / 0.75 - 30).toBeCloseTo(left, 0);
    expect(600 - y! / 0.75 - 10).toBeCloseTo(50, 0);
    expect(Math.abs(item!.width / 0.75 - width)).toBeLessThan(0.5);
  }
});

test('lines of a title each have their own place', async () => {
  const lines = ['one', 'and two'].map((line, i): Drawn => ({ tag: 'tspan', attributes: { x: 10, y: 20 + 30 * i }, text: line }));
  const { pages } = await read(fileOf([{ tag: 'text', attributes: { fontFamily: 'Inter', fontSize: 20, fill: '#000000' }, children: lines }]));
  const starts = pages[0]!.items.filter(({ str }) => str.trim()).map(({ transform }) => Math.round(600 - transform[5]! / 0.75));
  expect(new Set(starts)).toEqual(new Set([20, 50]));
});

test('letters with their own distances keep them, and marks stay on their letters', async () => {
  const special: GlyphsOf = () => [
    { id: 'A', d: 'M0 0H600V700Z', advance: 550, text: 'A' },
    { id: 'V', d: 'M0 0H600V700Z', advance: 600, text: 'V' },
    { id: 'A', d: 'M0 0H600V700Z', advance: 650, text: 'A' },
    { id: 'e', d: 'M0 0H500V500Z', advance: 500, text: 'e\u0301' },
    { id: 'mark', d: 'M-300 600H-200V700Z', advance: 0, text: '' },
    { id: 'end', d: '', advance: 200, text: '.' },
  ];
  const { pages } = await read(pdfFile([page([text('AVAe\u0301.')])], 'T', special, noPictures));
  expect(stringIn(pages[0]!.items)).toBe('AVAe\u0301.');
  const width = pages[0]!.items.reduce((sum, item) => sum + item.width, 0);
  expect(width / 0.75).toBeCloseTo((2500 * 20) / 1000, 0);
});

test('more letters than fit into one font come back too', async () => {
  const letters = Array.from({ length: 700 }, (_, i) => String.fromCodePoint(0xac00 + i)).join('');
  const { pages } = await read(fileOf([text(letters, { x: 0, fontSize: 1 }), text(letters, { x: 0, y: 90, fontSize: 1, fontWeight: 700 })]));
  expect(stringIn(pages[0]!.items)).toBe(letters + letters);
});

test('spaces are kept only where the drawing says so', () => {
  const shown: string[] = [];
  const noting: GlyphsOf = (text, font) => (shown.push(text), glyphsOf(text, font));
  pdfFile([page([text(' a  b\n'), text('c \t d', { xmlSpace: 'preserve' }), text('  ')])], 'T', noting, noPictures);
  expect(shown).toEqual(['a b', 'c   d']);
});

test('a page is as large as the map, in points', async () => {
  const { pages } = await read(pdfFile([page([]), page([], { w: 40_000, h: 300 }), page([], { w: 10.4, h: 9 })], 'T', glyphsOf, noPictures));
  expect(pages.map(({ view }) => view.slice(2))[0]).toEqual([750, 450]);
  const [, wide] = pages;
  expect(wide!.userUnit).toBeGreaterThan(2);
  expect(wide!.view[2]).toBeLessThanOrEqual(14_400);
  expect(wide!.view[2]! * wide!.userUnit).toBeCloseTo(30_000, 0);
  expect(wide!.view[3]! * wide!.userUnit).toBeCloseTo(225, 0);
  expect(pages[2]!.view[2]).toBeCloseTo(7.8);
});

test('the title of the map is the only thing the file says about itself', async () => {
  for (const title of ['a) (b \\ 名', '', '😀\r\n)>>']) {
    const bytes = pdfFile([page([])], title, glyphsOf, noPictures);
    const { info } = await read(bytes);
    expect(info.Title ?? '').toBe(title);
    for (const name of ['Producer', 'Creator', 'Author', 'CreationDate', 'ModDate']) expect(info[name]).toBeUndefined();
    expect(strFromU8(bytes, true)).not.toMatch(/\/(Producer|Creator|Author|CreationDate|ModDate|Metadata)/);
  }
});

const image = (key: string, w = 40, h = 40): Drawn => ({ tag: 'image', attributes: { href: key, x: 10, y: 20, width: w, height: h } });

test('pictures are placed whole, and missing ones are gray boxes', async () => {
  const rgba = new Uint8Array([255, 0, 0, 255, 0, 255, 0, 128]);
  const jpeg = new Uint8Array([0xff, 0xd8, 0xff, 0xd9]);
  const pictures: Record<string, PdfPicture> = { 'xap:a': { w: 2, h: 1, rgba }, 'xap:b': { w: 100, h: 50, jpeg } };
  const bytes = fileOf([image('xap:a'), image('xap:b'), image('xap:a'), image('xap:gone')], key => pictures[key] ?? null);
  const file = strFromU8(bytes, true);
  expect(file.match(/\/Subtype\/Image/g)).toHaveLength(3); // the first with its transparency, once
  expect(file).toContain('/DCTDecode');
  const content = streamsIn(bytes).find(stream => stream.includes(' Do'))!;
  // As wide as its place, and in the middle of its height.
  expect(content).toMatch(/40 0 0 -20 10 50 cm/);
  expect(content).toContain('0.91 0.922 0.933 rg');
  const { pages } = await read(fileOf([image('xap:a')], key => pictures[key] ?? null));
  expect(pages[0]!.fnArray).toContain(OPS.paintImageXObject);
});

/** The contents of all compressed streams that are text. */
function streamsIn(bytes: Uint8Array): string[] {
  const file = strFromU8(bytes, true);
  return [...file.matchAll(/<<([^]*?)>>\s*stream\n/g)].flatMap(({ index, 0: start, 1: entries }) => {
    const length = Number(/\/Length (\d+)/.exec(entries!)?.[1]);
    if (!entries!.includes('FlateDecode')) return [];
    const from = index + start.length;
    return [strFromU8(unzlibSync(bytes.subarray(from, from + length)), true)];
  });
}

test('writing that the font lacks is handed out and comes in as a picture', async () => {
  const shapes: Drawn[] = [
    text('plain'),
    text('名前', { fontWeight: 700, textAnchor: 'middle' }),
    { tag: 'g', attributes: { opacity: 0.2 }, children: [text('名前', { fontWeight: 700, y: 90 }), text('名前', { fontWeight: 400 })] },
  ];
  const needed = textPictures(shapes, glyphsOf);
  expect(needed.map(({ text, font, fill }) => [text, font, fill])).toEqual([
    ['名前', { family: 'Inter', size: 20, weight: 700, italic: false }, '#000000'],
    ['名前', { family: 'Inter', size: 20, weight: 400, italic: false }, '#000000'],
  ]);
  expect(new Set(needed.map(({ key }) => key)).size).toBe(2);

  // 40 wide, with some room around the letters.
  const { above, below, aside } = TEXT_PICTURE;
  const [w, h] = [40 + 2 * aside * 20, (above + below) * 20];
  const picture = { w: w * 4, h: h * 4, rgba: new Uint8Array(w * 4 * h * 4 * 4) };
  const bytes = pdfFile([page(shapes)], 'T', glyphsOf, key => (needed.some(each => each.key === key) ? picture : null));
  const content = streamsIn(bytes).join('\n');
  expect(content).toContain(`${w} 0 0 -${h} ${100 - w / 2} ${50 + below * 20} cm`);
  expect((await read(bytes)).pages[0]!.items.map(({ str }) => str)).toContain('plain');
  expect(() => pdfFile([page(shapes)], 'T', glyphsOf, noPictures)).toThrow(/名前/);
});

test('faded parts are see-through as a whole', async () => {
  const box: Drawn = { tag: 'rect', attributes: { x: 0, y: 0, width: 10, height: 10, fill: '#ff0000' } };
  const bytes = fileOf([{ tag: 'g', attributes: { opacity: 0.2, transform: 'translate(5 6) scale(2)' }, children: [box, box] }]);
  const file = strFromU8(bytes, true);
  expect(file).toMatch(/\/ca 0\.2/);
  expect(file).toContain('/S/Transparency');
  const { pages } = await read(bytes);
  expect(pages[0]!.fnArray).toContain(OPS.paintFormXObjectBegin);
});

const only = (file: Uint8Array) => streamsIn(file)[0]!;

test('writes outlines, colors and lines', () => {
  const line = { tag: 'path', attributes: { d: 'M0 0H9', fill: 'none', stroke: '#336699', strokeWidth: 2, strokeDasharray: '6 4', strokeLinecap: 'round', strokeLinejoin: 'round' } } as const;
  const content = only(fileOf([line]));
  expect(content).toMatch(/0\.2 0\.4 0\.6 RG/);
  expect(content).toMatch(/2 w/);
  expect(content).toMatch(/\[6 4\] 0 d/);
  expect(content).toMatch(/1 J/);
  expect(content).toMatch(/1 j/);
  expect(content).toMatch(/9 0 l\nS/);
  // Without a width there is no line. PDF would draw the thinnest one possible.
  expect(only(fileOf([{ ...line, attributes: { ...line.attributes, strokeWidth: 0 } }]))).not.toMatch(/\bS\b/);
  // What a group says goes for everything in it.
  const inGroup = only(fileOf([{ tag: 'g', attributes: { fill: '#ff0000', stroke: 'none' }, children: [{ tag: 'path', attributes: { d: 'M0 0H9V9Z' } }] }]));
  expect(inGroup).toMatch(/1 0 0 rg/);
  // What does not say is black.
  expect(only(fileOf([{ tag: 'circle', attributes: { cx: 5, cy: 5, r: 5 } }]))).toMatch(/0 0 0 rg/);
});

test('refuses what it does not know, so that nothing goes missing unseen', () => {
  const shape = (tag: string, attributes: Drawn['attributes']) => ({ tag, attributes }) as Drawn;
  for (const wrong of [
    shape('polygon', { points: '1 1' }),
    shape('rect', { x: 0, y: 0, width: 1, height: 1, skew: 5 }),
    shape('rect', { x: 0, y: 0, width: 1, height: 1, fill: 'url(#a)' }),
    shape('path', { d: 'M0 0H1', stroke: '#000000', strokeLinecap: 'square-ish' }),
    shape('g', { transform: 'rotate(5)' }),
    shape('rect', { x: NaN, y: 0, width: 1, height: 1 }),
  ]) {
    expect(() => fileOf([wrong]), JSON.stringify(wrong)).toThrow();
  }
});

/** One of everything that a map can hold. */
function everything(background: string): Sheet {
  const t = (title: string, more: Topic = {}, ...attached: Topic[]): Topic => ({ id: title, title, ...more, ...(attached.length > 0 && { children: { attached } }) });
  const style = (properties: object) => ({ style: { properties } }) as Topic;
  const markers = MARKER_GROUPS.flatMap(group => group.markers).map(({ id }) => t(id, { markers: [{ markerId: id }] }));
  const task = (content: object): Topic => ({ extensions: [{ provider: 'org.xmind.ui.task', content }] });
  const a = t(
    'a',
    {},
    ...['roundedRect', 'rect', 'ellipse', 'underline'].map(shape => t(shape, style({ 'shape-class': `org.xmind.topicShape.${shape}`, 'border-line-width': '2pt', 'border-line-color': '#ff0000' }))),
    ...['underline', 'line-through'].map(value => t(`${value}!`, style({ 'fo:text-decoration': value, 'fo:font-style': 'italic', 'fo:text-align': 'right' }))),
    t('content', { href: 'https://example.com', labels: ['one', 'two'], notes: { plain: { content: 'note' } }, markers: [{ markerId: 'my-own' }] }),
    t('shown', { notes: { plain: { content: ' a\nb' } }, notesDisplay: 'block' } as Topic),
    t('check', task({ status: 'done' })),
    t('plan', task({ start: 1_800_000_000_000, due: 1_800_500_000_000, progress: 0.4 })),
    t('image', { image: { src: 'xap:resources/a.png' } }),
    t('lost', { image: { src: 'xap:resources/gone.png' } }),
    t('equation', { image: { src: 'xap:resources/a.svg', isMathJaxImage: true } as never }),
    t('folded', { branch: 'folded' }, t('hidden')),
  );
  const dashed = (word: string) => style({ 'line-pattern': word });
  Object.assign(a, {
    boundaries: [{ id: 'box', range: '(0,1)', title: 'Box', ...dashed('dot') }, { range: 'master' }],
    summaries: [{ range: '(0,1)', topicId: 'sum' }, { range: '(2,3)', topicId: 'sum2', ...style({ 'shape-class': 'org.xmind.summaryShape.square' }) }],
  });
  Object.assign(a.children!, { summary: [t('sum'), t('sum2')], callout: [t('call')] });
  const rootTopic = { ...t('root', {}, a, t('markers', {}, ...markers)), structureClass: 'org.xmind.ui.map.unbalanced' };
  const relationships = [{ end1Id: 'a', end2Id: 'markers', title: 'two\nlines' }, { end1Id: 'box', end2Id: 'sum', ...dashed('solid') }];
  return { rootTopic, relationships, ...style({ 'svg:fill': background }) } as Sheet;
}

test('everything on a map can be drawn', async () => {
  const scenes: Scene[] = [
    ...['xmind-2026', 'xmind-zen'].flatMap(name => openXmind(fixture(name)).sheets.map(sheet => buildScene(sheet, measure))),
    ...['#ffffff', '#101418'].map(color => buildScene(everything(color), measure, 'r', name => (name.includes('gone') ? null : { w: 40, h: 30 }))),
  ];
  const rgba = new Uint8Array(4);
  const pictureOf = (key: string): PdfPicture | null => (key.includes('gone') ? null : { w: 1, h: 1, rgba });
  for (const scene of scenes) {
    for (const faded of [null, highlight(scene, ['label:one'])]) {
      const bytes = pdfFile([{ shapes: drawScene(scene, faded), view: sceneSize(scene), background: scene.background }], 'T', glyphsOf, pictureOf);
      expect(streamsIn(bytes).join('\n')).not.toMatch(/NaN|undefined|Infinity|\de[-+]?\d/);
      const { pages } = await read(bytes);
      const found = stringIn(pages[0]!.items).replace(/\s/g, '');
      for (const node of scene.nodes) for (const line of node.size.lines) if (glyphsOf(line, null!)) expect(found).toContain(line.replace(/\s/g, ''));
    }
  }
});
