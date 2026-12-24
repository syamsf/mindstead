import { dataUrlOf } from '../pictures.ts';

export interface Picture {
  svg: string;
  /** Size in pixels at 1x. */
  w: number;
  h: number;
}

/** The browser cannot make a picture of this size. */
export class TooLarge extends Error {}

const SCALES = [3, 2, 1, 0.5, 0.25];

export async function toPng(picture: Picture, scale: number): Promise<Uint8Array> {
  const [width, height] = [pixels(picture.w, scale), pixels(picture.h, scale)];
  const canvas = usableCanvas(width, height);
  if (!canvas) throw new TooLarge();
  try {
    // With its full size in the file, the picture is drawn sharp instead of being enlarged.
    const svg = picture.svg.replace(/ width="\d+" height="\d+"/, ` width="${width}" height="${height}"`);
    const context = canvas.getContext('2d')!;
    const [inside] = await Promise.all([loadPicturesIn(svg), loadFontsIn(svg)]);
    context.drawImage(await load(withMark(svg, scale)), 0, 0, width, height);
    inside.length = 0; // until here they had to stay in memory
    if (context.getImageData(width - 1, height - 1, 1, 1).data[3] === 0) throw new TooLarge();
    // Around the topics there is only background, so this hides the mark.
    context.putImageData(context.getImageData(width - 4, height - 4, 2, 2), width - 2, height - 2);
    const blob = await new Promise<Blob | null>(resolve => canvas.toBlob(resolve, 'image/png'));
    if (!blob) throw new TooLarge();
    return new Uint8Array(await blob.arrayBuffer());
  } catch (cause) {
    // A browser short of memory can fail at any of these steps, each with an error of its own.
    const isForbidden = cause instanceof DOMException && cause.name === 'SecurityError';
    throw cause instanceof TooLarge || isForbidden ? cause : new TooLarge('The picture could not be made', { cause });
  } finally {
    release(canvas);
  }
}

/** Puts a dot into the last corner. A canvas that has lost its contents does not show it. */
function withMark(svg: string, scale: number): string {
  const [x, y, w, h] = /viewBox="([^"]*)"/.exec(svg)![1]!.split(' ').map(Number) as [number, number, number, number];
  const size = 1 / scale;
  return svg.replace(/<\/svg>$/, `<rect x="${x + w - size}" y="${y + h - size}" width="${size}" height="${size}"/></svg>`);
}

/** The largest size below `below` that this browser can make, or null if there is none. */
export function largestScale(w: number, h: number, below: number): number | null {
  return SCALES.find(scale => scale < below && canMake(w, h, scale)) ?? null;
}

export function canMake(w: number, h: number, scale: number): boolean {
  const canvas = usableCanvas(pixels(w, scale), pixels(h, scale));
  if (canvas) release(canvas);
  return canvas !== null;
}

const pixels = (size: number, scale: number) => Math.max(1, Math.round(size * scale));

/** Browsers do not say when a canvas is too large. It just stays empty, so this draws in its last corner and looks. */
function usableCanvas(width: number, height: number): HTMLCanvasElement | null {
  const canvas = document.createElement('canvas');
  try {
    canvas.width = width;
    canvas.height = height;
    const context = canvas.getContext('2d')!;
    context.fillRect(width - 1, height - 1, 1, 1);
    if (context.getImageData(width - 1, height - 1, 1, 1).data[3] === 255) {
      context.clearRect(0, 0, width, height);
      return canvas;
    }
  } catch {
    // Some browsers do throw.
  }
  release(canvas);
  return null;
}

/** Frees the memory now, which can be a gigabyte, and not whenever the browser gets to it. */
function release(canvas: HTMLCanvasElement): void {
  canvas.width = 0;
  canvas.height = 0;
}

/** Pictures with nothing but one letter of a font. Each keeps its font in memory. */
const samples = new Map<string, Promise<unknown>>();

/**
 * A picture counts as loaded once the first font in it is. Letters from any other would be missing, unless the
 * browser knows that font already, from a picture in which it is the only one.
 */
async function loadFontsIn(svg: string): Promise<void> {
  const rules = svg.match(/@font-face\{[^}]*\}/g) ?? [];
  await Promise.all(
    rules.map(rule => {
      let sample = samples.get(rule);
      if (!sample) {
        const from = parseInt(/unicode-range:\s*U\+([0-9a-f]+)/i.exec(rule)?.[1] ?? '0', 16);
        const [family, style] = [/font-family:([^;]*)/.exec(rule)?.[1] ?? '', /font-style:([^;]*)/.exec(rule)?.[1] ?? 'normal'];
        const letter = Math.max(from, 0x41); // the Latin one starts with control characters
        sample = load(`<svg xmlns="http://www.w3.org/2000/svg" width="9" height="9"><style>${rule}text{font-family:${family};font-style:${style}}</style><text>&#${letter};</text></svg>`);
        samples.set(rule, sample);
        sample.catch(() => samples.delete(rule));
      }
      return sample;
    }),
  );
}

/**
 * Firefox counts a picture as loaded without waiting for the pictures inside it, and would leave them out.
 * Those that the page itself has loaded are there at once. One that is broken stays out.
 */
async function loadPicturesIn(svg: string): Promise<HTMLImageElement[]> {
  const addresses = new Set(Array.from(svg.matchAll(/<image [^>]*href="(data:[^"]*)"/g), found => found[1]!));
  return Promise.all(
    Array.from(addresses, async address => {
      const image = new Image();
      image.src = address;
      await image.decode().catch(() => {});
      return image;
    }),
  );
}

async function load(svg: string): Promise<HTMLImageElement> {
  const blob = new Blob([svg], { type: 'image/svg+xml' });
  // With a web page inside an SVG image, Chrome lets nobody read the picture, unless its address holds it all.
  const address = svg.includes('data:image/svg+xml') ? await dataUrlOf(blob) : URL.createObjectURL(blob);
  try {
    const image = new Image();
    image.src = address;
    await image.decode();
    return image;
  } finally {
    URL.revokeObjectURL(address);
  }
}
