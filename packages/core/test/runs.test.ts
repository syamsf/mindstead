import * as fc from 'fast-check';
import { expect, test } from 'vitest';
import { buildScene, drawTopic, highlight, newWorkbook, openXmind, saveXmind, thumbnailSvg, toMarkdown, traitsOn, type MeasureText, type Sheet, type Topic } from '../src/index.ts';
import { resolveStyle, type TopicStyle } from '../src/style/resolve.ts';
import { measureTopic, wrapText } from '../src/text/measure.ts';
import { runsOf, wrapRuns, type Run } from '../src/text/runs.ts';

const measure: MeasureText = (text, font) => [...text].length * font.size * (font.weight >= 600 ? 0.7 : 0.6);
const base: TopicStyle = resolveStyle({}, { sheet: { rootTopic: {} }, parent: null, parentKind: null, kind: 'sub', mainIndex: 0 });
const topic = (title: string, attributedTitle: unknown): Topic => ({ title, attributedTitle }) as Topic;
const looks = (found: Run[] | null) => found?.map(({ text, style }) => [text, Object.fromEntries(Object.entries(style).filter(([name, value]) => value !== base[name as keyof TopicStyle]))]);

test('parts of a title can look different, in both forms that files have', () => {
  const wanted = [['one ', {}], ['two', { textColor: '#ff0000', fontWeight: 700 }], [' three', { fontSize: 20, italic: true, decoration: 'underline' }]];
  const [two, three] = [{ 'fo:color': '#F00', 'fo:font-weight': 'bold' }, { 'fo:font-size': '20pt', 'fo:font-style': 'italic', 'fo:text-decoration': 'underline' }];
  expect(looks(runsOf(topic('one two three', [{ text: 'one ' }, { text: 'two', ...two }, { text: ' three', ...three }]), base))).toEqual(wanted);
  expect(looks(runsOf(topic('one two three', [{ text: 'one ' }, { text: 'two', style: { properties: two } }, { text: ' three', style: { properties: three } }]), base))).toEqual(wanted);
  const [family] = runsOf(topic('x', [{ text: 'x', 'fo:font-family': 'Georgia' }]), base)!;
  expect(family!.style.fontFamily).toContain('"Georgia", ');
});

test('what a part does not say, or says in an odd way, is as in the topic', () => {
  const odd = { 'fo:color': 'url(#a)', 'fo:font-size': 'inherited', 'fo:font-weight': {}, 'fo:font-style': 7, 'fo:text-decoration': 'blink', 'fo:font-family': '"; x' };
  expect(looks(runsOf(topic('ab', [{ text: 'a', ...odd }, { text: 'b', 'fo:color': '#123456' }]), base))).toEqual([['a', {}], ['b', { textColor: '#123456' }]]);
  const [huge] = runsOf(topic('a', [{ text: 'a', 'fo:font-size': '90000pt' }]), base)!;
  expect(huge!.style.fontSize).toBe(200);
  const bold = { ...base, fontWeight: 700, decoration: 'underline' as const };
  expect(runsOf(topic('ab', [{ text: 'a', 'fo:font-weight': '400', 'fo:text-decoration': 'none' }, { text: 'b' }]), bold)!.map(({ style }) => [style.fontWeight, style.decoration])).toEqual([[400, 'none'], [700, 'underline']]);
});

test('parts that do not fit the title are left out', () => {
  const red = { 'fo:color': '#ff0000' };
  for (const parts of [undefined, null, 'x', {}, [], [null], [{ ...red }], [{ text: 5, ...red }], [{ text: 'other', ...red }], [{ text: 'titl', ...red }], [{ text: 'title ', ...red }], [{ text: 'title' }], [{ text: 'ti' }, { text: 'tle' }]]) {
    expect(runsOf(topic('title', parts), base), JSON.stringify(parts)).toBeNull();
  }
  const many = (count: number) => topic('a'.repeat(count), Array.from({ length: count }, (_, i) => ({ text: 'a', ...(i % 2 === 0 && red) })));
  expect(runsOf(many(500), base)).toHaveLength(500);
  expect(runsOf(many(501), base)).toBeNull();
  expect(runsOf({ attributedTitle: [{ text: '', ...red }] } as Topic, base)).toBeNull();
});

test('every kind of line break is the same', () => {
  const parts = [{ text: 'a\r\n', 'fo:color': '#ff0000' }, { text: 'b\rc' }];
  expect(runsOf(topic('a\nb\nc', parts), base)!.map(({ text }) => text)).toEqual(['a\n', 'b\nc']);
  expect(runsOf(topic('a\r\nb\r\nc', [{ text: 'a\nb', 'fo:color': '#ff0000' }, { text: '\nc' }]), base)).toHaveLength(2);
});

const alike = (texts: string[], style: Partial<TopicStyle>[] = []): Run[] => texts.map((text, i) => ({ text, style: { ...base, ...style[i] } }));
const words = fc.string({ unit: fc.constantFrom('a', 'b', ' ', '\n', '\t', '测', '👨‍👩‍👧', 'e\u0301'), minLength: 1, maxLength: 60 }); // an empty title has no parts

test('lines break where they do in a plain title', async () => {
  await fc.assert(
    fc.property(words, fc.array(fc.nat(60), { maxLength: 4 }), fc.integer({ min: 1, max: 200 }), (title, cuts, width) => {
      const at = [0, ...cuts.map(cut => Math.min(cut, title.length)).sort((a, b) => a - b), title.length];
      const texts = at.slice(1).map((end, i) => title.slice(at[i], end));
      const plain = wrapText(title, width, text => measure(text, { family: '', size: base.fontSize, weight: base.fontWeight, italic: false }));
      expect(wrapRuns(alike(texts), width, measure).map(({ pieces }) => pieces.map(({ text }) => text).join(''))).toEqual(plain);
      // Another color changes no widths either. Letters that are seen as one have one color.
      const colored = wrapRuns(alike(texts, texts.map((_, i) => ({ textColor: `#00000${i}` }))), width, measure);
      expect(colored.map(({ pieces }) => pieces.map(({ text }) => text).join(''))).toEqual(plain);
      for (const { pieces } of colored) for (const { text } of pieces) expect(text).not.toMatch(/^[\u0301\u200d]|\u200d$/);
    }),
    { numRuns: 500 },
  );
});

test('a word of two colors can break, and each piece begins where the one before ends', () => {
  const [first, second, ...rest] = wrapRuns(alike(['abcd', 'efgh'], [{ textColor: '#ff0000' }, { fontWeight: 700 }]), 6 * 14 * 0.6, measure);
  expect(first!.pieces.map(({ text, x, style }) => [text, x, style.textColor])).toEqual([['abcd', 0, '#ff0000'], ['e', 4 * 14 * 0.6, base.textColor]]);
  expect(first!.w).toBeCloseTo(4 * 14 * 0.6 + 14 * 0.7);
  expect(second!.pieces.map(({ text }) => text)).toEqual(['fgh']);
  expect(rest).toEqual([]);
});

test('a line is as high as its largest part', () => {
  const lines = wrapRuns(alike(['small ', 'LARGE\n', 'small\n\n', 'x'], [{}, { fontSize: 30 }]), 1000, measure);
  expect(lines.map(({ h }) => h)).toEqual([30 * 1.35, 14 * 1.35, 14 * 1.35, 14 * 1.35]);
});

const RICH = topic('Buy large beans', [{ text: 'Buy ' }, { text: 'large', 'fo:font-size': '28pt', 'fo:color': '#ff0000', 'fo:font-weight': '700' }, { text: ' beans', 'fo:font-style': 'italic' }]);
const PLAIN: Topic = { title: RICH.title };

test('the topic makes room for its title, and everything else moves along', () => {
  const content: Topic = { markers: [{ markerId: 'flag-red' }], notes: { plain: { content: 'a note' } }, notesDisplay: 'block', extensions: [{ provider: 'org.xmind.ui.task', content: { status: 'todo', progress: 0.5 } }] } as Topic;
  const [plain, rich] = [PLAIN, RICH].map(each => measureTopic({ ...each, ...content }, 'sub', base, 1, measure));
  const more = 28 * 1.35 - 14 * 1.35;
  expect(rich!.title.h - plain!.title.h).toBeCloseTo(more);
  expect(rich!.h - plain!.h).toBeGreaterThan(more - 2);
  expect(rich!.title.w).toBeGreaterThanOrEqual((4 * 0.6 * 14) + 5 * 0.7 * 28 + 6 * 0.6 * 14 - 0.001);
  const middle = rich!.title.y + rich!.title.h / 2;
  expect(rich!.icons[0]!.y + 8).toBeCloseTo(middle);
  expect(rich!.note!.y).toBeGreaterThan(rich!.title.y + rich!.title.h);
  expect(rich!.lines).toEqual(plain!.lines);
  expect(plain!.pieces).toBeNull();
});

test('parts are placed for each alignment, all of them on one baseline', () => {
  const lines = topic('aaaaaaaaaa\nbc', [{ text: 'aaaaaaaaaa\n' }, { text: 'b', 'fo:color': '#ff0000' }, { text: 'c' }]);
  for (const [align, share] of [['left', 0], ['center', 0.5], ['right', 1]] as const) {
    const size = measureTopic(lines, 'sub', { ...base, align }, 0, measure);
    const [a, b, c] = size.pieces!;
    const room = size.title.w - 2 * 14 * 0.6;
    expect(b!.x).toBeCloseTo(size.title.x + room * share);
    expect(c!.x).toBeCloseTo(b!.x + 14 * 0.6);
    expect(c!.y).toBe(b!.y);
    expect(b!.y - a!.y).toBeCloseTo(14 * 1.35);
  }
});

const sheetWith = (...attached: Topic[]): Sheet => ({ rootTopic: { title: 'root', children: { attached } } });

test('the drawing has one text, with a place and a look for each part', () => {
  const scene = buildScene(sheetWith({ ...RICH, style: { properties: { 'fo:text-decoration': 'underline' } } }), measure);
  const node = scene.nodes[1]!;
  const texts = drawTopic(node, scene).filter(({ tag }) => tag === 'text');
  expect(texts).toHaveLength(1);
  const [{ attributes, children }] = texts as [(typeof texts)[number]];
  expect(attributes).toMatchObject({ textAnchor: 'start', fontSize: 16, xmlSpace: 'preserve' });
  // A line under all of the text could not be taken away from a part of it.
  expect(attributes).not.toHaveProperty('textDecoration');
  expect(children!.map(({ text }) => text)).toEqual(['Buy ', 'large', ' beans']);
  expect(children![0]!.attributes).toEqual({ x: node.box.x + node.size.pieces![0]!.x, y: node.box.y + node.size.pieces![0]!.y, textDecoration: 'underline' });
  expect(children![1]!.attributes).toMatchObject({ fill: '#ff0000', fontSize: 28, fontWeight: 700 });
  expect(children![2]!.attributes).toMatchObject({ fontStyle: 'italic' });
});

test('elsewhere it is like a plain title', () => {
  const [plain, rich] = [PLAIN, RICH].map(each => sheetWith({ ...each, labels: ['x'] }, { title: 'other' }));
  const faded = (sheet: Sheet) => highlight(buildScene(sheet, measure), traitsOn(sheet).map(({ trait }) => trait))!.faded;
  expect(faded(rich!)).toEqual(faded(plain!));
  const { entries } = newWorkbook('a');
  expect(toMarkdown(rich!, 'r')).toEqual(toMarkdown(plain!, 'r'));
  expect(thumbnailSvg(rich!)).toContain('large');
  expect(openXmind(saveXmind({ sheets: [rich!], entries })).sheets[0]!.rootTopic).toEqual(rich!.rootTopic);
});
