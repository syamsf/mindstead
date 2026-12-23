import type { Drawn } from './draw.ts';

/** SVG text for these shapes. Numbers get at most this many decimals. */
export function toMarkup(shapes: Drawn[], decimals = 2): string {
  function write({ tag, attributes, text, hint, children }: Drawn): string {
    const written = Object.entries(attributes).map(([name, value]) => ` ${nameOf(name)}="${valueOf(name, value)}"`);
    const inside =
      (hint === undefined ? '' : `<title>${escape(hint)}</title>`) +
      (text === undefined ? '' : escape(text)) +
      (children?.map(write).join('') ?? '');
    return `<${tag}${written.join('')}${inside === '' ? '/>' : `>${inside}</${tag}>`}`;
  }
  const factor = 10 ** decimals;
  const round = (value: number) => Math.round(value * factor) / factor + 0; // + 0 turns -0 into 0
  function valueOf(name: string, value: string | number): string {
    if (typeof value === 'number') return String(round(value));
    if (name === 'd' || name === 'transform') return escape(value.replace(/-?\d+\.\d+(?:e-?\d+)?/g, number => String(round(Number(number)))));
    return escape(value);
  }
  return shapes.map(write).join('');
}

/** 'strokeWidth' -> 'stroke-width' */
function nameOf(name: string): string {
  return name === 'xmlSpace' ? 'xml:space' : name.replace(/[A-Z]/g, letter => `-${letter.toLowerCase()}`);
}

const ENTITIES: Record<string, string> = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };

export function escape(text: string): string {
  // SVG is XML, which has no way at all to write most control characters.
  return text
    .toWellFormed()
    .replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\ufffd-\uffff]/g, '')
    .replace(/[&<>"']/g, character => ENTITIES[character]!);
}
