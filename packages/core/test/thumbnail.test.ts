import { expect, test } from 'vitest';
import { newWorkbook, openXmind, thumbnailSvg, type Topic } from '../src/index.ts';
import { fixture } from './helpers.ts';

const count = (svg: string, pattern: RegExp) => svg.match(pattern)?.length ?? 0;
/** Every tag is closed, and nothing but known elements appears. */
function expectSound(svg: string) {
  const open: string[] = [];
  for (const [, end, name, attributes, isAlone] of svg.matchAll(/<(\/?)([^\s>/]+)((?:\s[\w:-]+="[^"<]*")*)\s*(\/?)>/g)) {
    expect(['svg', 'g', 'rect', 'ellipse', 'path', 'text', 'tspan', 'title', 'circle']).toContain(name);
    if (end) expect(open.pop()).toBe(name);
    else if (!isAlone) open.push(name!);
    expect(attributes).not.toMatch(/NaN|undefined|null|Infinity/);
  }
  expect(open).toEqual([]);
  expect(count(svg, /</g)).toBe(count(svg, /<\/?(svg|g|rect|ellipse|path|text|tspan|title|circle)[\s>/]/g));
}

test.each([['xmind-2026', 42], ['xmind-zen', null]])('draws every topic of %s', (name, topics) => {
  const svg = thumbnailSvg(openXmind(fixture(name)).sheets[0]!);
  expectSound(svg);
  expect(svg).toMatch(/^<svg xmlns="http:\/\/www.w3.org\/2000\/svg" width="480" height="300" viewBox="/);
  if (topics) expect(count(svg, /data-topic/g)).toBe(topics);
});

test('a small map is not blown up', () => {
  const [, , w, h] = /viewBox="(\S+) (\S+) (\S+) (\S+)"/.exec(thumbnailSvg(newWorkbook('a').sheets[0]!))!.slice(1).map(Number);
  expect([w, h]).toEqual([480, 300]);
});

test('nothing in a file can add markup', () => {
  const evil = '"><script>&\'';
  const rootTopic = { title: evil, style: { properties: { 'svg:fill': evil, 'fo:font-family': evil, 'border-line-color': evil } } };
  const svg = thumbnailSvg({ rootTopic, theme: { map: { properties: { 'svg:fill': evil, 'multi-line-colors': evil } } } });
  expectSound(svg);
  expect(svg).toContain('&quot;&gt;&lt;script&gt;&amp;');
});

test('control characters, which SVG does not allow, are left out', () => {
  expect(thumbnailSvg({ rootTopic: { title: 'a\u0000b\u0008c\ud800d' } })).toMatch(/>abcd</);
});

test('bars take the place of titles too small to read', () => {
  const many = (n: number, children?: () => Topic[]): Topic[] =>
    Array.from({ length: n }, (_, i) => ({ title: `Topic ${i}`, ...(children && { children: { attached: children() } }) }));
  const svg = thumbnailSvg({ rootTopic: { title: 'r', children: { attached: many(9, () => many(10, () => many(10))) } } });
  expect(count(svg, /data-topic/g)).toBe(1000);
  expect(svg).not.toContain('<text');
  expect(count(svg, /opacity="0.3"/g)).toBe(1000);
  expect(svg.length).toBeLessThan(300_000);
});

test('labels and markers appear, but no dates, which depend on the time zone', () => {
  const plan = { provider: 'org.xmind.ui.task', content: { start: 1805043600000, duration: 86400000, progress: 0.4 } };
  const svg = thumbnailSvg({ rootTopic: { title: 'r', labels: ['buy'], markers: [{ markerId: 'priority-1' }], extensions: [plan] } });
  expectSound(svg);
  expect(svg).toContain('>buy</text>');
  expect(svg).toContain('>1</text>');
  expect(svg).toContain('>40%</text>');
  expect(svg).not.toMatch(/2027|1 day/);
});

test('images leave a gray box', () => {
  const svg = thumbnailSvg({ rootTopic: { title: 'r', image: { src: 'xap:resources/a.png', width: 100, height: 50 } } });
  expectSound(svg);
  expect(svg).toContain('width="100" height="50"');
  expect(svg).not.toContain('xap:');
});
