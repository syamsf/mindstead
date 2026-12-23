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
    canvas.getContext('2d')!.drawImage(await load(svg), 0, 0, width, height);
    const blob = await new Promise<Blob | null>(resolve => canvas.toBlob(resolve, 'image/png'));
    if (!blob) throw new TooLarge();
    return new Uint8Array(await blob.arrayBuffer());
  } finally {
    release(canvas);
  }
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

async function load(svg: string): Promise<HTMLImageElement> {
  const address = URL.createObjectURL(new Blob([svg], { type: 'image/svg+xml' }));
  try {
    const image = new Image();
    image.src = address;
    await image.decode();
    return image;
  } finally {
    URL.revokeObjectURL(address);
  }
}
