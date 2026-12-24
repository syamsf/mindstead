import { expect, test } from 'vitest';
import { buildScene, drawBadge, drawEdge, drawTopic, type Drawn, type MeasureText, type Sheet, type Topic } from '../src/index.ts';
import { toMarkup } from '../src/scene/svg.ts';

const measure: MeasureText = (text, font) => [...text].length * font.size * 0.6;
const sceneOf = (rootTopic: Topic, rest: Partial<Sheet> = {}) => buildScene({ rootTopic, ...rest }, measure);
const styled = (title: string, properties: Record<string, string>, more: Topic = {}): Topic => ({ title, style: { properties }, ...more });
const drawingOf = (topic: Topic, key = 'r') => {
  const scene = sceneOf(topic);
  const node = scene.nodes.find(n => n.key === key)!;
  return { node, shapes: drawTopic(node, scene) };
};
const flat = (shapes: Drawn[]): Drawn[] => shapes.flatMap(shape => [shape, ...flat(shape.children ?? [])]);

test('draws the outline first, then the title', () => {
  const { node, shapes } = drawingOf(styled('one\ntwo', { 'svg:fill': '#aabbcc', 'fo:color': '#112233', 'border-line-width': '2pt', 'border-line-color': '#445566' }));
  const { x, y, w, h } = node.box;
  expect(shapes[0]).toEqual({ tag: 'rect', attributes: { x, y, width: w, height: h, rx: 8, fill: '#aabbcc', stroke: '#445566', strokeWidth: 2 } });
  expect(shapes[1]).toMatchObject({ tag: 'text', attributes: { fill: '#112233', fontSize: 24, fontWeight: 600, textAnchor: 'middle' } });
  const [one, two] = shapes[1]!.children!;
  expect([one!.text, two!.text]).toEqual(['one', 'two']);
  expect(one!.attributes.x).toBeCloseTo(0);
  expect(Number(two!.attributes.y) - Number(one!.attributes.y)).toBeCloseTo(24 * 1.35);
});

test('each shape has its own outline, and an unfilled one covers nothing', () => {
  const shapeOf = (name: string) => drawingOf(styled('a', { 'shape-class': `org.xmind.topicShape.${name}`, 'fill-pattern': 'none' })).shapes[0]!;
  expect(shapeOf('ellipse')).toMatchObject({ tag: 'ellipse', attributes: { cx: 0, cy: 0, fill: 'none' } });
  expect(shapeOf('rect').attributes).toMatchObject({ rx: 0, fill: 'none' });
  expect(shapeOf('underline')).toMatchObject({ tag: 'path', attributes: { fill: 'none' } });
});

test('titles are aligned within the room beside the flags', () => {
  for (const [align, anchor] of [['left', 'start'], ['center', 'middle'], ['right', 'end']] as const) {
    const { node, shapes } = drawingOf(styled('a title', { 'fo:text-align': align }, { href: 'https://example.com' }));
    const text = shapes.find(shape => shape.tag === 'text')!;
    expect(text.attributes.textAnchor).toBe(anchor);
    const left = node.box.x + node.size.padX;
    const right = node.box.x + node.box.w - node.size.padX - 18;
    expect(text.children![0]!.attributes.x).toBeCloseTo({ left, center: (left + right) / 2, right }[align]);
    expect(shapes.at(-1)).toMatchObject({ tag: 'g', hint: 'Has a link' });
  }
});

test('the badge says how many topics are hidden', () => {
  const folded: Topic = { title: 'a', branch: 'folded', children: { attached: [{ title: 'b' }, { title: 'c' }] } };
  const scene = sceneOf({ title: 'root', children: { attached: [folded] } });
  const [root, node] = scene.nodes;
  expect(drawBadge(root!, scene)).toEqual([]);
  const badge = drawBadge(node!, scene);
  expect(badge.map(shape => shape.tag)).toEqual(['rect', 'text']);
  expect(badge[1]!.text).toBe('+2');
  expect(badge[0]!.attributes.fill).toBe('#ffffff');
  const filled = drawBadge(node!, scene, true);
  expect(filled[0]!.attributes.fill).toBe(node!.style.lineColor);
  expect(filled[1]!.attributes.fill).toBe('#ffffff');
});

test('lines keep the color and width of the branch', () => {
  const scene = sceneOf({ title: 'root', children: { attached: [{ title: 'a' }] } });
  expect(drawEdge(scene.edges[0]!)).toEqual({ tag: 'path', attributes: { d: scene.edges[0]!.d, stroke: '#d9534a', strokeWidth: 3, fill: 'none' } });
});

test('writes attributes the way SVG spells them, with short numbers', () => {
  expect(toMarkup([{ tag: 'rect', attributes: { strokeWidth: 1.23456, x: -0.001 } }])).toBe('<rect stroke-width="1.23" x="0"/>');
  expect(toMarkup([{ tag: 'path', attributes: { d: 'M1.23456 2C3.999 1 2 3 4 5' } }], 1)).toBe('<path d="M1.2 2C4 1 2 3 4 5"/>');
  expect(toMarkup([{ tag: 'text', attributes: { xmlSpace: 'preserve' }, text: ' 1.23456' }])).toBe('<text xml:space="preserve"> 1.23456</text>');
});

test('nothing in a title or a hint can add markup', () => {
  const evil = '<script>"\'&\u0000\u0008\ud800x';
  const written = toMarkup([{ tag: 'g', attributes: { fontFamily: evil }, hint: evil, children: [{ tag: 'text', attributes: {}, text: evil }] }]);
  const safe = '&lt;script&gt;&quot;&#39;&amp;x';
  expect(written).toBe(`<g font-family="${safe}"><title>${safe}</title><text>${safe}</text></g>`);
  expect(toMarkup(drawingOf({ title: evil }).shapes)).not.toContain('<script');
});

test('no shape has a number that is not one', () => {
  const scene = sceneOf({ title: 'root', children: { attached: [{ title: '' }, { title: 'x', branch: 'folded', children: { attached: [{}] } }] } });
  for (const node of scene.nodes) {
    for (const { attributes } of flat([...drawTopic(node, scene), ...drawBadge(node, scene)])) {
      for (const value of Object.values(attributes)) expect(String(value)).not.toMatch(/NaN|undefined|null|Infinity/);
    }
  }
});

const PLAN = { provider: 'org.xmind.ui.task', content: { start: new Date(2027, 2, 15).getTime(), duration: 4 * 86400000, progress: 0.25 } };
const texts = (shapes: Drawn[]) => flat(shapes).flatMap(shape => (shape.text === undefined ? [] : [shape.text]));

test('markers, checkbox and labels are drawn after the title', () => {
  const topic: Topic = {
    title: 'a',
    markers: [{ markerId: 'priority-1' }],
    labels: ['x'.repeat(80), 'b'],
    extensions: [{ provider: 'org.xmind.ui.task', content: { status: 'done' } }],
  };
  const { shapes } = drawingOf(topic);
  expect(shapes.findIndex(shape => shape.tag === 'text')).toBe(1); // the first text is the title
  expect(shapes.filter(shape => shape.tag === 'text')).toHaveLength(1);
  const hints = flat(shapes).flatMap(shape => shape.hint ?? []);
  expect(hints).toEqual(['Done', 'Priority 1', 'x'.repeat(80), 'b']);
  expect(texts(shapes)).toEqual(['a', '1', expect.stringMatching(/^x+…$/), 'b']);
});

test('a plan without a fill is drawn on a white card', () => {
  const sub: Topic = { title: 'plan', extensions: [PLAN] };
  const scene = sceneOf({ title: 'root', children: { attached: [{ title: 'main', children: { attached: [sub] } }] } });
  const node = scene.nodes.at(-1)!;
  const shapes = drawTopic(node, scene);
  expect(shapes[0]).toMatchObject({ tag: 'rect', attributes: { fill: '#ffffff', stroke: '#dfe3e6', strokeWidth: 1, rx: 8 } });
  expect(texts(shapes)).toEqual(['plan', '25%', 'Mar 15, 2027 – Mar 18, 2027', '4 days']);
  // The line leads to the middle of the card, not to an underline that is no longer there.
  expect(scene.edges.at(-1)!.d).toMatch(new RegExp(`${node.box.x} ${node.box.y + node.box.h / 2}$|H${node.box.x}$`));
  const own = drawingOf({ title: 'plan', extensions: [PLAN] }).shapes;
  expect(own[0]!.attributes.fill).toBe('#1d2329');
});

test('cards and labels can be read on a dark sheet', () => {
  const sub: Topic = { title: 'plan', extensions: [PLAN], labels: ['x'] };
  const scene = sceneOf({ title: 'root', children: { attached: [{ title: 'main', children: { attached: [sub] } }] } }, { style: { properties: { 'svg:fill': '#101820' } } });
  const [card, ...rest] = drawTopic(scene.nodes.at(-1)!, scene);
  expect(card!.attributes.fill).not.toBe('#ffffff');
  const label = flat(rest).find(shape => shape.text === 'x')!;
  expect(label.attributes.fill).not.toBe('#5b6670');
});

const image = (more: object = {}): Topic => ({ title: 'a', image: { src: 'xap:resources/p.png', width: 60, height: 40, ...more } });

test('an image is drawn in its place, or a gray box where it cannot be had', () => {
  const { node, shapes } = drawingOf(image());
  const { rect } = node.size.image!;
  const place = { x: node.box.x + rect.x, y: node.box.y + rect.y, width: 60, height: 40 };
  const drawn = shapes.find(shape => shape.tag === 'image')!;
  expect(drawn.attributes).toEqual({ href: 'xap:resources/p.png', ...place });
  expect(toMarkup([drawn], 2, href => (href === 'xap:resources/p.png' ? 'data:image/png;base64,AA==' : null))).toContain('href="data:image/png;base64,AA=="');
  for (const markup of [toMarkup([drawn]), toMarkup([drawn], 2, () => null)]) {
    expect(markup).not.toMatch(/<image|xap:/);
    expect(markup).toContain('<rect');
  }
});

test('an equation stays readable on a dark topic', () => {
  const on = (fill: string, isMathJaxImage: boolean) => {
    const { shapes, node } = drawingOf({ ...image({ isMathJaxImage }), style: { properties: { 'svg:fill': fill } } });
    const before = shapes[shapes.findIndex(shape => shape.tag === 'image') - 1]!;
    return { plate: before.attributes.fill === '#ffffff' ? before.attributes : null, image: node.size.image!.rect, box: node.box };
  };
  const { plate, image: rect, box } = on('#223a5e', true);
  expect(plate).toMatchObject({ x: box.x + rect.x - 4, y: box.y + rect.y - 4, width: 68, height: 48, rx: 4 });
  expect(on('#ffeecc', true).plate).toBeNull();
  expect(on('#223a5e', false).plate).toBeNull();
});
