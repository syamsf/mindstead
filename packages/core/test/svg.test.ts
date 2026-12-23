import { expect, test } from 'vitest';
import { buildScene, highlight, sceneSvg, type MeasureText, type Sheet, type Topic } from '../src/index.ts';

const measure: MeasureText = (text, font) => [...text].length * font.size * 0.6;
const t = (title: string, more: Partial<Topic> = {}, ...attached: Topic[]): Topic => ({ title, ...more, ...(attached.length > 0 && { children: { attached } }) });
const sceneOf = (rootTopic: Topic, more: Partial<Sheet> = {}) => buildScene({ rootTopic, ...more }, measure);
const count = (svg: string, pattern: RegExp) => svg.match(pattern)?.length ?? 0;

test('the picture is the map with a margin around it, in whole pixels', () => {
  const scene = sceneOf(t('root', {}, t('a'), t('b')));
  const { svg, w, h } = sceneSvg(scene);
  const [x, y, width, height] = /viewBox="(\S+) (\S+) (\S+) (\S+)"/.exec(svg)!.slice(1).map(Number) as [number, number, number, number];
  expect([width, height]).toEqual([w, h]);
  for (const value of [x, y, w, h]) expect(Number.isInteger(value)).toBe(true);
  expect(svg.startsWith(`<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}"`)).toBe(true);
  const { bounds } = scene;
  for (const margin of [bounds.x - x, bounds.y - y, x + w - bounds.x - bounds.w, y + h - bounds.y - bounds.h]) {
    expect(margin).toBeGreaterThanOrEqual(20);
    expect(margin).toBeLessThan(21);
  }
});

test('the background can be left out', () => {
  const scene = sceneOf(t('root'), { theme: { map: { properties: { 'svg:fill': '#102030' } } } });
  expect(count(sceneSvg(scene).svg, /fill="#102030"/g)).toBe(1);
  expect(sceneSvg(scene, { isTransparent: true }).svg).not.toContain('#102030');
});

test('highlighting looks like on the screen', () => {
  const shut = { ...t('shut', {}, t('hidden', { labels: ['x'] })), branch: 'folded' };
  const scene = sceneOf(t('root', {}, t('a', { labels: ['x'] }), t('b'), shut));
  expect(sceneSvg(scene).svg).not.toContain('opacity="0.2"');
  const { svg } = sceneSvg(scene, { highlight: highlight(scene, ['label:x']) });
  const faded = [...svg.matchAll(/<g opacity="0\.2">(.*?)<\/g>(?=<g|<\/svg>|<rect|<path|<text)/g)].map(([, inside]) => inside);
  // The lines to "b" and "shut", then the topics "root", "b" and "shut" without its badge.
  expect(count(svg, /opacity="0.2"/g)).toBe(5);
  expect(faded.join('')).not.toContain('>+1<');
  expect(svg).toContain('>+1</text>');
});

test('nothing in a file can add markup, addresses or style rules', () => {
  const evil = '"><script>url(https://evil.example/)</script><style>@import \'x\'';
  const properties = Object.fromEntries(
    ['svg:fill', 'fo:color', 'line-color', 'border-line-color', 'fo:font-family', 'border-line-width', 'shape-class', 'fo:font-style'].map(name => [name, evil]),
  );
  const topic = t(evil, { labels: [evil], markers: [{ markerId: evil }], style: { properties } });
  const { svg } = sceneSvg(sceneOf({ ...topic, children: { attached: [topic] } }, { theme: { map: { properties } }, style: { properties } }));
  expect(svg).not.toMatch(/<script|<style|<image|href/);
  for (const [, attributes] of svg.matchAll(/<\w+((?:\s[\w:-]+="[^"<]*")*)\s*\/?>/g)) expect(attributes).not.toMatch(/url\(|https?:(?!\/\/www\.w3\.org)|\son\w+=/);
  expect(count(svg, /</g)).toBe(count(svg, /<\/?(svg|g|rect|ellipse|path|text|tspan|title|circle)[\s>/]/g));
});

test('style rules for fonts go in as they are', () => {
  const { svg } = sceneSvg(sceneOf(t('root')), { css: '@font-face{src:url("data:font/woff2;base64,AA==")}' });
  expect(svg).toContain('<style>@font-face{src:url("data:font/woff2;base64,AA==")}</style>');
});
