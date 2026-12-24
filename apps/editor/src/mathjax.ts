import { MathJaxMhchemFontExtension } from '@mathjax/mathjax-mhchem-font-extension/js/svg.js';
import { MathJaxTexFont } from '@mathjax/mathjax-tex-font/js/svg.js';
import { liteAdaptor } from '@mathjax/src/js/adaptors/liteAdaptor.js';
import { RegisterHTMLHandler } from '@mathjax/src/js/handlers/html.js';
import '@mathjax/src/js/input/tex/ams/AmsConfiguration.js';
import '@mathjax/src/js/input/tex/base/BaseConfiguration.js';
import '@mathjax/src/js/input/tex/boldsymbol/BoldsymbolConfiguration.js';
import '@mathjax/src/js/input/tex/cancel/CancelConfiguration.js';
import '@mathjax/src/js/input/tex/color/ColorConfiguration.js';
import '@mathjax/src/js/input/tex/mhchem/MhchemConfiguration.js';
import '@mathjax/src/js/input/tex/newcommand/NewcommandConfiguration.js';
import { TeX } from '@mathjax/src/js/input/tex.js';
import { mathjax } from '@mathjax/src/js/mathjax.js';
import { SVG } from '@mathjax/src/js/output/svg.js';
import { BadEquation, type EquationPicture } from './equation.ts';

const adaptor = liteAdaptor();
RegisterHTMLHandler(adaptor);
MathJaxTexFont.addExtension(MathJaxMhchemFontExtension); // the arrows and bonds of \ce

/** Without the ones that can load files, link somewhere or write HTML. */
const PACKAGES = ['base', 'ams', 'newcommand', 'mhchem', 'color', 'boldsymbol', 'cancel'];
const MAX_LENGTH = 10_000;

export function render(latex: string, fontSize: number): EquationPicture {
  if (latex.length > MAX_LENGTH) throw new BadEquation('This equation is too long.');
  // New each time, because definitions in one equation must not change the next.
  const input = new TeX({
    packages: PACKAGES,
    formatError: (_: unknown, error: Error) => {
      throw new BadEquation(error.message);
    },
  });
  const output = new SVG({ fontCache: 'none', fontData: MathJaxTexFont });
  const { document: page } = mathjax;
  const html = adaptor.innerHTML(page.call(mathjax, '', { InputJax: input, OutputJax: output }).convert(latex, { display: true }) as never);
  return asPicture(html, fontSize);
}

/** The bare drawing: black, with a size in pixels, and nothing that only pages have a use for. */
function asPicture(html: string, fontSize: number): EquationPicture {
  const [, box, inside] = /<svg[^>]* viewBox="([^"]*)"[^>]*>(.*)<\/svg>/s.exec(html) ?? [];
  const [, , width, height] = (box ?? '').split(' ').map(Number);
  if (inside === undefined || !width || !height) throw new BadEquation('There is nothing to show yet.');
  const size = (value: number) => Math.round((value / 1000) * fontSize * 100) / 100; // 1000 units are one em
  const [w, h] = [size(width), size(height)];
  const shapes = inside.replace(/ (?:data-[\w-]+|style|class|role|aria-[\w-]+|focusable)="[^"]*"/g, '').replaceAll('currentColor', '#000000');
  return { svg: `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}" viewBox="${box}">${shapes}</svg>`, w, h };
}
