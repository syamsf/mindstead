/** Runs inside the page, to reach the parts that make pictures without clicking through the app. */
import { buildScene, sceneSvg, type Sheet, type SvgOptions } from '../packages/core/src/index.ts';
import { createBrowserMeasure, loadFonts } from '../apps/editor/src/browserMeasure.ts';
import { fontCss } from '../apps/editor/src/export/fonts.ts';
import { createPictures } from '../apps/editor/src/pictures.ts';
import { largestScale, toPng, TooLarge } from '../apps/editor/src/export/png.ts';

export interface Pixels {
  width: number;
  height: number;
  corner: number[];
  last: number[];
}

async function pixelsOf(png: Uint8Array) {
  const image = await createImageBitmap(new Blob([new Uint8Array(png)], { type: 'image/png' }));
  const canvas = new OffscreenCanvas(image.width, image.height);
  const context = canvas.getContext('2d')!;
  context.drawImage(image, 0, 0);
  return context.getImageData(0, 0, image.width, image.height);
}

/** A sheet, and the files of its map as base64. */
export interface Input {
  sheet: Sheet;
  files: Record<string, string>;
}

export const pictures = {
  async make({ sheet, files }: Input, options: SvgOptions = {}) {
    await loadFonts(JSON.stringify(sheet));
    const entries = Object.entries(files).map(([name, text]) => [name, Uint8Array.from(atob(text), letter => letter.charCodeAt(0))] as const);
    const images = createPictures(Object.fromEntries(entries));
    const scene = buildScene(sheet, createBrowserMeasure(), 'r', images.sizeOf);
    const plain = sceneSvg(scene, options);
    return sceneSvg(scene, { ...options, css: await fontCss(plain.svg, false), addressOf: await images.dataUrlsIn(scene) });
  },
  async firstPixel(png: string) {
    return [...(await pixelsOf(Uint8Array.from(atob(png), letter => letter.charCodeAt(0)))).data.slice(0, 4)];
  },
  async sizeAt(sheet: Input, scale: number, options: SvgOptions = {}) {
    const picture = await pictures.make(sheet, options);
    const { width, height, data } = await pixelsOf(await toPng(picture, scale));
    return { w: picture.w, h: picture.h, width, height, corner: [...data.slice(0, 4)], last: [...data.slice(-4)] };
  },
  /**
   * The share of pixels that differ clearly from a screenshot, given as base64, whose top left corner is at `x`, `y` of the picture.
   * A pixel higher or lower is no difference, since letters go to whole pixels and may be exactly between two.
   */
  async difference(sheet: Input, screenshot: string) {
    const ours = await pixelsOf(await toPng(await pictures.make(sheet), 1));
    const screen = await pixelsOf(Uint8Array.from(atob(screenshot), letter => letter.charCodeAt(0)));
    if (ours.width !== screen.width || ours.height !== screen.height) return `${ours.width}x${ours.height}, not ${screen.width}x${screen.height}`;
    // Not by color, because screens smooth letters with colored edges.
    const brightness = (data: Uint8ClampedArray, i: number) => 0.299 * data[i]! + 0.587 * data[i + 1]! + 0.114 * data[i + 2]!;
    const [a, b] = [ours, screen].map(({ data }) => Float32Array.from({ length: data.length / 4 }, (_, i) => brightness(data, i * 4))) as [Float32Array, Float32Array];
    const isNear = (value: number, others: Float32Array, i: number) =>
      [i, i - ours.width, i + ours.width].some(at => Math.abs(value - (others[at] ?? Infinity)) <= 40);
    let different = 0;
    for (let i = 0; i < a.length; i++) if (!isNear(a[i]!, b, i) || !isNear(b[i]!, a, i)) different++;
    return different / a.length;
  },
  /** The share of pixels in this color. */
  async shareOf(sheet: Input, color: number[]) {
    const { data, width, height } = await pixelsOf(await toPng(await pictures.make(sheet), 1));
    let count = 0;
    for (let i = 0; i < data.length; i += 4) if (color.every((value, part) => Math.abs(data[i + part]! - value) < 10)) count++;
    return count / (width * height);
  },
  /** How many pixels of the first picture that this page makes are not as in a later one. */
  async lateInFirst(sheet: Input) {
    const picture = await pictures.make(sheet);
    const first = await pixelsOf(await toPng(picture, 1));
    for (let i = 0; i < 3; i++) {
      await toPng(picture, 1);
      await new Promise(resolve => setTimeout(resolve, 100)); // whatever is late has arrived by then
    }
    const last = await pixelsOf(await toPng(picture, 1));
    return first.data.filter((value, i) => Math.abs(value - last.data[i]!) > 40).length;
  },
  async outcome(w: number, h: number, scale: number) {
    const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}" viewBox="0 0 ${w} ${h}"><rect width="${w}" height="${h}" fill="#f00"/></svg>`;
    try {
      const { width, height, data } = await pixelsOf(await toPng({ svg, w, h }, scale));
      return { width, height, last: [...data.slice(-4)] };
    } catch (error) {
      return error instanceof TooLarge ? 'too large' : String(error);
    }
  },
  largestScale,
};
Object.assign(globalThis, { pictures });
