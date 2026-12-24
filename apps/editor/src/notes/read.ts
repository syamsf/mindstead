import { cleanAddress, withSoundLevels, type Block, type Marks, type Span } from '@mindmap/core';

export interface ReadNote {
  blocks: Block[];
  /** Whether something was left out that a changed note would lose. */
  isSimplified: boolean;
}

const EMPTY: Block = { kind: 'line', level: 0, spans: [] };
/** Longer ones would only make the page slow. */
const MAX_LENGTH = 2_000_000;

/** The note of a topic in whatever form the file has it. There is always at least one line. */
export function readNote(notes: unknown): ReadNote {
  const { realHTML, html, plain } = isRecord(notes) ? notes : {};
  const contentOf = (part: unknown) => (isRecord(part) ? part.content : undefined);
  const [real, older, text] = [contentOf(realHTML), contentOf(html), contentOf(plain)];
  let note: ReadNote = { blocks: [], isSimplified: false };
  if (typeof real === 'string') note = readHtml(real);
  if (note.blocks.length === 0 && isRecord(older) && Array.isArray(older.paragraphs)) note = readParagraphs(older.paragraphs);
  if (note.blocks.length === 0 && typeof text === 'string') note = { ...note, blocks: readText(text.replace(/\n$/, '')) };
  return note.blocks.length > 0 ? note : { ...note, blocks: [EMPTY] };
}

export function readText(text: string): Block[] {
  return text.split(/\r\n|[\r\n\u2028\u2029]/).map(line => ({ ...EMPTY, spans: joined([{ text: line.replaceAll('\t', '    ') }]) }));
}

/** What files from XMind Zen have. */
function readParagraphs(paragraphs: unknown[]): ReadNote {
  let isSimplified = false;
  const blocks = paragraphs.map((paragraph): Block => {
    const spans = isRecord(paragraph) && Array.isArray(paragraph.spans) ? paragraph.spans.filter(isRecord) : [];
    return {
      ...EMPTY,
      spans: joined(
        spans.map(({ text, style, ...rest }) => {
          const { marks, isPlain } = marksIn(isRecord(style) && isRecord(style.properties) ? style.properties : {});
          if (!isPlain || Object.keys(rest).some(key => key !== 'id')) isSimplified = true;
          return { text: typeof text === 'string' ? text.replace(/[\r\n]+/g, ' ') : '', ...withMarks({}, marks) };
        }),
      ),
    };
  });
  if (blocks.length > 1 && blocks.at(-1)!.spans.length === 0) blocks.pop(); // the end of the last line, not another one
  return { blocks, isSimplified };
}

/* ---------- HTML ---------- */

const MARKS: Record<string, Marks> = {
  B: { bold: true },
  STRONG: { bold: true },
  I: { italic: true },
  EM: { italic: true },
  U: { underline: true },
  INS: { underline: true },
  S: { strike: true },
  STRIKE: { strike: true },
  DEL: { strike: true },
};
/** These stand on lines of their own. The ones that mean nothing more than that are `PLAIN_BLOCKS`. */
const BLOCKS = new Set('ADDRESS ARTICLE ASIDE BLOCKQUOTE DD DETAILS DIV DL DT FIGCAPTION FIGURE FOOTER H1 H2 H3 H4 H5 H6 HEADER HR LI MAIN NAV OL P PRE SECTION SUMMARY TABLE TR UL'.split(' '));
const PLAIN_BLOCKS = new Set(['DIV', 'P', 'LI', 'OL', 'UL', 'ARTICLE', 'SECTION', 'MAIN']);
const PLAIN = new Set(['A', 'BR', 'SPAN', 'FONT', 'BODY', ...Object.keys(MARKS), ...PLAIN_BLOCKS]);
/** Nothing inside these is meant to be read. */
const SKIPPED = new Set('SCRIPT STYLE TEMPLATE IFRAME OBJECT EMBED NOSCRIPT SVG MATH VIDEO AUDIO CANVAS HEAD TITLE META LINK SELECT TEXTAREA IMG'.split(' '));
const SPACES = /[ \t\n\f\r]/;
const NBSP = '\u00a0';

interface Around {
  marks: Marks;
  list: { kind: 'bullet' | 'number'; level: number } | null;
  /** Whether spaces and line ends count, as in <pre>. */
  isPre: boolean;
}

/**
 * Reads HTML from a map or the clipboard, which nobody can trust. It is only taken apart, in a document that
 * loads and runs nothing. What comes out is text with a few marks.
 */
export function readHtml(html: string): ReadNote {
  const { body } = new DOMParser().parseFromString(html.slice(0, MAX_LENGTH), 'text/html');
  const blocks: Block[] = [];
  let isSimplified = html.length > MAX_LENGTH;
  /** The line being read. An item of a list is there even if nothing is in it. */
  let line: (Block & { isPre: boolean; isItem: boolean }) | null = null;

  const open = ({ list, isPre }: Around) => (line ??= { kind: list?.kind ?? 'line', level: list?.level ?? 0, spans: [], isPre, isItem: false });
  function close() {
    if (!line) return;
    const { kind, level, spans, isPre, isItem } = line;
    const tidy = joined(isPre ? spans : collapsed(spans));
    if (tidy.length > 0 || isItem) blocks.push({ kind, level, spans: tidy });
    line = null;
  }
  function end(around: Around) {
    open(around).isItem = true; // a line that is ended counts, even if it is empty
    close();
  }
  function read(node: Node, around: Around) {
    if (node.nodeType === Node.TEXT_NODE) {
      const text = node.nodeValue ?? '';
      if (!around.isPre) return void open(around).spans.push({ text, ...around.marks });
      for (const [i, part] of text.split(/\r\n|[\r\n]/).entries()) {
        if (i > 0) end(around);
        if (part !== '') open(around).spans.push({ text: part.replaceAll('\t', '    '), ...around.marks });
      }
    } else if (node.nodeType === Node.ELEMENT_NODE) readElement(node as Element, around);
  }
  function readElement(element: Element, around: Around) {
    const tag = element.tagName.toUpperCase();
    if (tag === 'BR') return end(around);
    if (!PLAIN.has(tag)) isSimplified = true;
    if (SKIPPED.has(tag)) return;

    const { marks, isPlain } = marksIn(Object.fromEntries(styleOf(element)));
    if (!isPlain) isSimplified = true;
    const inner: Around = { ...around, isPre: around.isPre || tag === 'PRE', marks: withMarks(withMarks(around.marks, MARKS[tag] ?? {}), marks) };
    if (/^H[1-6]$/.test(tag)) inner.marks = { ...inner.marks, bold: true };
    if (tag === 'A') {
      const address = addressIn(element);
      if (address) inner.marks = { ...inner.marks, href: address };
      else if (element.hasAttribute('href')) isSimplified = true;
    }
    if (tag === 'UL' || tag === 'OL') inner.list = { kind: tag === 'UL' ? 'bullet' : 'number', level: around.list ? around.list.level + 1 : 0 };
    if ((tag === 'TD' || tag === 'TH') && element.previousElementSibling) open(around).spans.push({ text: ' ' });

    const isBlock = BLOCKS.has(tag);
    // The first paragraph in an item is the item itself.
    const isFirstInItem = line !== null && line.isItem && line.spans.every(({ text }) => text.trim() === '') && tag !== 'UL' && tag !== 'OL' && tag !== 'LI';
    if (isBlock && !isFirstInItem) close();
    if (tag === 'LI') open(inner).isItem = true;
    for (const child of element.childNodes) read(child, inner);
    if (isBlock) close();
  }

  for (const child of body.childNodes) read(child, { marks: {}, list: null, isPre: false });
  close();
  return { blocks: withSoundLevels(blocks), isSimplified };
}

/** Only complete addresses, because others would lead somewhere on this server. */
function addressIn(element: Element): string | null {
  const href = element.getAttribute('href') ?? '';
  return /^\s*(https?|mailto|tel):/i.test(href) ? cleanAddress(href) : null;
}

/** Read as text, because the policy of the page keeps browsers from applying some styles. */
function styleOf(element: Element): [string, string][] {
  return (element.getAttribute('style') ?? '').split(';').flatMap(rule => {
    const colon = rule.indexOf(':');
    return colon === -1 ? [] : [[rule.slice(0, colon).trim().toLowerCase(), rule.slice(colon + 1).trim().toLowerCase()] as [string, string]];
  });
}

type StyleMarks = { [mark in 'bold' | 'italic' | 'underline' | 'strike']?: boolean };
/** Styles that show, and that a note cannot have here. */
const LOST = /^(?:fo:|svg:)?(?:color|background(?:-color)?|font-size|font-family|text-align|fill|list-style-image)$/;

/** The marks a style sets or takes away. `isPlain` says whether that is all it does. */
function marksIn(style: Record<string, unknown>): { marks: StyleMarks; isPlain: boolean } {
  const marks: StyleMarks = {};
  let isPlain = true;
  for (const [name, given] of Object.entries(style)) {
    const value = String(given);
    if (/^(fo:)?font-weight$/.test(name)) marks.bold = /^(bold|bolder|[6-9]00)/.test(value);
    else if (/^(fo:)?font-style$/.test(name)) marks.italic = /^(italic|oblique)/.test(value);
    else if (/^(fo:)?text-decoration(-line)?$/.test(name)) {
      if (value.includes('underline')) marks.underline = true;
      if (value.includes('line-through')) marks.strike = true;
    } else if (LOST.test(name)) isPlain = false;
  }
  // A mark that a style takes away has to win over the one around it, but otherwise stays unsaid.
  return { marks, isPlain };
}

function withMarks(marks: Marks, more: StyleMarks | Marks): Marks {
  return Object.fromEntries(Object.entries({ ...marks, ...more }).filter(([, value]) => value)) as Marks;
}

/** Joins spaces the way browsers do, and gives the ones back that had to be written as something else. */
function collapsed(spans: Span[]): Span[] {
  const characters = spans.flatMap(span => [...span.text].map(character => ({ character: SPACES.test(character) ? ' ' : character, span })));
  const kept = characters.filter(({ character }, i) => character !== ' ' || (i > 0 && characters[i - 1]!.character !== ' '));
  while (kept.at(-1)?.character === ' ') kept.pop();
  const isSpace = (i: number) => kept[i] === undefined || kept[i].character === ' ' || kept[i].character === NBSP;
  const result: Span[] = [];
  let before: Span | null = null;
  for (const [i, { character, span }] of kept.entries()) {
    const text = character === NBSP && (isSpace(i - 1) || isSpace(i + 1)) ? ' ' : character;
    if (span === before) result.at(-1)!.text += text;
    else result.push({ ...span, text });
    before = span;
  }
  return result;
}

const looks = ({ bold, italic, underline, strike, href }: Marks) => `${bold} ${italic} ${underline} ${strike} ${href}`;

/** Without empty pieces, and with neighbors that look the same made one. */
export function joined(spans: Span[]): Span[] {
  const result: Span[] = [];
  for (const span of spans) {
    if (span.text === '') continue;
    const last = result.at(-1);
    if (last && looks(last) === looks(span)) result[result.length - 1] = { ...last, text: last.text + span.text };
    else result.push(withMarks({}, span) as Span);
  }
  return result;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}
