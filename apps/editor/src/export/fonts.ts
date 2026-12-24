/** The letters for a picture could not be loaded from the server. */
export class NoFont extends Error {}

const FAMILY = 'Inter Variable';

interface Face {
  isItalic: boolean;
  weight: string;
  address: string;
  range: string;
}

/**
 * The parts of the bundled font that `text` needs, as style rules with the font files inside. A picture
 * cannot load files, so it has to bring them. `isItalic` adds the italic letters.
 */
export async function fontCss(text: string, isItalic: boolean): Promise<string> {
  const letters = new Set([...text].map(letter => letter.codePointAt(0)!));
  const needed = bundledFaces().filter(face => {
    const ranges = parseRange(face.range);
    return (isItalic || !face.isItalic) && [...letters].some(letter => ranges.some(([from, to]) => letter >= from && letter <= to));
  });
  const rules = needed.map(async ({ isItalic: slanted, weight, address, range }) => {
    const source = `url(${await dataUrl(address)}) format("woff2")`;
    return `@font-face{font-family:"${FAMILY}";font-style:${slanted ? 'italic' : 'normal'};font-weight:${weight};src:${source};unicode-range:${range}}`;
  });
  return (await Promise.all(rules)).join('');
}

/** What the page's own style sheets say about the font. */
function bundledFaces(): Face[] {
  const sheets = [...document.styleSheets].filter(({ href }) => href === null || new URL(href).origin === location.origin);
  return sheets.flatMap(sheet =>
    [...sheet.cssRules].flatMap(rule => {
      if (!rule.cssText.startsWith('@font-face')) return [];
      const { style } = rule as CSSFontFaceRule;
      const value = (name: string) => style.getPropertyValue(name).trim();
      const address = /url\(\s*["']?([^"')]+)/.exec(value('src'))?.[1];
      if (value('font-family').replace(/["']/g, '') !== FAMILY || !address) return [];
      return [
        {
          isItalic: value('font-style') === 'italic',
          weight: value('font-weight') || '100 900',
          address: new URL(address, sheet.href ?? document.baseURI).href,
          range: value('unicode-range') || 'U+0-10FFFF',
        },
      ];
    }),
  );
}

/** 'U+0-FF, U+4??' -> [[0, 0xff], [0x400, 0x4ff]] */
export function parseRange(text: string): [number, number][] {
  return [...text.matchAll(/U\+([0-9a-f?]+)(?:-([0-9a-f]+))?/gi)].map(([, from, to]) => [
    parseInt(from!.replaceAll('?', '0'), 16),
    parseInt(to ?? from!.replaceAll('?', 'f'), 16),
  ]);
}

const loaded = new Map<string, Promise<string>>();

function dataUrl(address: string): Promise<string> {
  let result = loaded.get(address);
  if (!result) {
    result = load(address);
    loaded.set(address, result);
    result.catch(() => loaded.delete(address)); // so that the next export tries again
  }
  return result;
}

async function load(address: string): Promise<string> {
  const bytes = await fetchBytes(address).catch(cause => {
    throw new NoFont(`The font file ${address} could not be loaded`, { cause });
  });
  let binary = '';
  for (let i = 0; i < bytes.length; i += 0x8000) binary += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return `data:font/woff2;base64,${btoa(binary)}`;
}

async function fetchBytes(address: string): Promise<Uint8Array> {
  const response = await fetch(address);
  if (!response.ok) throw new Error(`The server answered ${response.status}`);
  return new Uint8Array(await response.arrayBuffer());
}
