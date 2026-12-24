import { expect, test, vi } from 'vitest';
import { BadEquation, renderEquation } from '../src/equation.ts';

const tagsIn = (svg: string) => new Set([...svg.matchAll(/<([a-z]+)/gi)].map(([, tag]) => tag));

test.each(['E = mc^2', '\\begin{pmatrix}a&b\\\\c&d\\end{pmatrix}', '\\int_0^\\infty e^{-x^2}\\,dx = \\frac{\\sqrt{\\pi}}{2}', '\\ce{H2O + CO2 -> X}', '\\text{Größe}', '\\color{red}{x} + \\boldsymbol{y}'])(
  '%s becomes a picture of simple shapes',
  async latex => {
    const { svg, w, h } = await renderEquation(latex);
    expect([...tagsIn(svg)].filter(tag => !['svg', 'g', 'path', 'rect', 'text'].includes(tag!))).toEqual([]);
    expect(svg).toMatch(new RegExp(`^<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}" viewBox="`));
    expect(svg).not.toMatch(/data-|style=|href|currentColor/);
    const { documentElement } = new DOMParser().parseFromString(svg, 'image/svg+xml');
    expect(documentElement.nodeName).toBe('svg');
  },
);

test.each(['A -> B', 'A <=> B', 'A <=>> B', 'A ->[a][b] B', 'A <-> B', 'A-B=C#D', 'A~B', 'A~-B'])('the chemistry signs of %s are drawn', async signs => {
  const warn = vi.spyOn(console, 'warn');
  const { svg } = await renderEquation(`\\ce{${signs}}`);
  expect(svg).not.toContain('<text');
  expect(warn).not.toHaveBeenCalled();
});

test('has the size of text around it', async () => {
  const { w, h } = await renderEquation('E = mc^2');
  expect(w).toBeGreaterThan(55);
  expect(w).toBeLessThan(70);
  expect(h).toBeGreaterThan(12);
  expect(h).toBeLessThan(22);
  const larger = await renderEquation('E = mc^2', 32);
  expect(larger.w / w).toBeCloseTo(2, 1);
});

test('says what is wrong', async () => {
  await expect(renderEquation('\\frac{a')).rejects.toThrow('Missing close brace');
  for (const refused of ['\\href{https://example.com}{x}', '\\require{html}', '\\includegraphics{x}', '\\unicode{65}', '\\style{color:red}{x}']) {
    await expect(renderEquation(refused)).rejects.toThrow(BadEquation);
  }
});

test('a definition that never ends stops soon, and does not live on', async () => {
  await renderEquation('x');
  const start = performance.now();
  await expect(renderEquation('\\def\\a{\\a\\a}\\a')).rejects.toThrow(BadEquation);
  expect(performance.now() - start).toBeLessThan(1000);
  await renderEquation('\\def\\mine{x}\\mine');
  await expect(renderEquation('\\mine')).rejects.toThrow(BadEquation); // or a map would look different elsewhere
});
