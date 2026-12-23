import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import { fontCss, parseRange } from '../src/export/fonts.ts';

/** Like the bundled font: one file for each writing system. */
const face = (name: string, range: string, style = 'normal', family = 'Inter Variable') => `
  @font-face { font-family: '${family}'; font-style: ${style}; font-display: swap; font-weight: 100 900;
    src: url(/files/${name}.woff2) format('woff2-variations'); unicode-range: ${range}; }`;
const asked: string[] = [];

beforeEach(() => {
  document.head.innerHTML = `<style>
    .a { color: red }
    ${face('cyrillic', 'U+0301,U+0400-045F')}
    ${face('latin', 'U+0000-00FF, U+0131')}
    ${face('latin-italic', 'U+0000-00FF, U+0131', 'italic')}
    ${face('other', 'U+0000-00FF', 'normal', 'Other')}
  </style>`;
  asked.length = 0;
  vi.stubGlobal('fetch', async (address: string) => {
    asked.push(new URL(address).pathname);
    return new Response(new Uint8Array([1, 2, 3]));
  });
});
afterEach(() => vi.unstubAllGlobals());

test('reads the ranges of letters in a font file', () => {
  expect(parseRange('U+0000-00FF, U+4??, U+131')).toEqual([[0, 0xff], [0x400, 0x4ff], [0x131, 0x131]]);
});

test('Latin text needs one file, and Cyrillic another', async () => {
  const css = await fontCss('Coffee', false);
  expect(asked).toEqual(['/files/latin.woff2']);
  expect(css.match(/@font-face/g)).toHaveLength(1);
  expect(css).toMatch(/font-family:"?Inter Variable"?/);
  expect(css).toMatch(/font-weight:100 900/);
  expect(css).toContain('url(data:font/woff2;base64,AQID)');
  expect(css).not.toMatch(/[<&]/);

  const both = await fontCss('Coffee Кофе', false);
  expect(both.match(/@font-face/g)).toHaveLength(2);
  expect(asked).toEqual(['/files/latin.woff2', '/files/cyrillic.woff2']); // the first is still there
});

test('italic letters come from files of their own, in addition', async () => {
  const css = await fontCss('Coffee', true);
  expect(css.match(/font-style:(\w+)/g)).toEqual(['font-style:normal', 'font-style:italic']);
});

test('a font file that cannot be loaded is an error, and is asked for again', async () => {
  document.head.innerHTML = `<style>${face('broken', 'U+0000-00FF')}</style>`;
  vi.stubGlobal('fetch', async () => new Response('', { status: 500 }));
  await expect(fontCss('a', false)).rejects.toThrow();
  vi.stubGlobal('fetch', async () => new Response(new Uint8Array([9])));
  await expect(fontCss('a', false)).resolves.toContain('base64,CQ==');
});
