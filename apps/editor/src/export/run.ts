import {
  cropScene,
  fileNames,
  highlight,
  piecesOf,
  pieceWorkbook,
  saveXmind,
  sceneSize,
  sceneSvg,
  toMarkdown,
  traitsOn,
  withManifest,
  zipFiles,
  type Highlight,
  type Piece,
  type Scene,
  type Trait,
  type What,
  type Workbook,
} from '@mindmap/core';
import type { Pictures } from '../pictures.ts';
import type { SceneOf } from '../scenes.ts';
import { fontCss } from './fonts.ts';
import { toPdf } from './pdf.ts';
import { canMake, largestScale, toPng, TooLarge } from './png.ts';

export type Format = 'png' | 'svg' | 'pdf' | 'md' | 'xmind';

export interface Choices {
  what: What;
  format: Format;
  /** For PNG: how many pixels each pixel of the map at 100% gets. */
  scale: number;
  isTransparent: boolean;
  keepsHighlight: boolean;
}

/** What is open and how it is shown. */
export interface View {
  workbook: Workbook;
  sheetIndex: number;
  root: string;
  selection: string[];
  /** What is highlighted by, see `Trait`. */
  chosen: Trait[];
  sceneOf: SceneOf;
  pictures: Pictures;
}

/** This browser cannot make a PNG in the size asked for. */
export class DoesNotFit extends Error {
  /** The name of the file, if there are several. */
  readonly file: string | null;
  /** The largest size below it that works for every file, or null. */
  readonly works: number | null;

  constructor(file: string | null, works: number | null) {
    super();
    this.file = file;
    this.works = works;
  }
}

const PREVIEW = 'Thumbnails/thumbnail.png';
const PREVIEW_SIZE = 800;

/** Calls `onProgress` before each file with its number and how many there are. */
export async function runExport(
  view: View,
  name: string,
  choices: Choices,
  onProgress: (number: number, total: number) => void,
  signal: AbortSignal,
): Promise<{ name: string; bytes: Uint8Array }> {
  const { what, format, scale } = choices;
  const progress = async (number: number, total: number) => {
    onProgress(number, total);
    await new Promise(resolve => setTimeout(resolve)); // shows the progress, and lets a click on Cancel through
    signal.throwIfAborted();
  };
  if (format === 'pdf') {
    const pieces = piecesOf(view, name, what);
    const title = pieces.length === 1 ? pieces[0]!.name : name;
    const pages = pieces.map(piece => {
      const { scene, faded } = sceneFor(view, piece);
      return { scene, faded: choices.keepsHighlight ? faded : null };
    });
    const bytes = await toPdf(pages, title, view.pictures, number => progress(number, pages.length));
    signal.throwIfAborted();
    return { name: fileNames([title], 'pdf')[0]!, bytes };
  }
  const pieces = isWholeFile(choices) ? [null] : piecesOf(view, name, what);
  if (format === 'png') assertAllFit(view, pieces as Piece[], scale);

  const names = fileNames(pieces.map(piece => piece?.name ?? name), format);
  const files: Record<string, Uint8Array> = {};
  for (const [i, piece] of pieces.entries()) {
    await progress(i + 1, pieces.length);
    try {
      files[names[i]!] = await makeFile(view, piece, choices);
    } catch (error) {
      if (!(error instanceof TooLarge) || !piece) throw error;
      console.warn('A picture could not be made', error);
      const { w, h } = sceneSize(sceneFor(view, piece).scene);
      throw new DoesNotFit(pieces.length > 1 ? piece.name : null, largestScale(w, h, scale));
    }
    signal.throwIfAborted();
  }
  if (names.length === 1) return { name: names[0]!, bytes: files[names[0]!]! };
  return { name: fileNames([name], 'zip')[0]!, bytes: zipFiles(files) };
}

/** An .xmind file can hold all sheets. */
export const isWholeFile = ({ what, format }: Pick<Choices, 'what' | 'format'>) => what === 'sheets' && format === 'xmind';

async function makeFile(view: View, piece: Piece | null, { format, scale, isTransparent, keepsHighlight }: Choices): Promise<Uint8Array> {
  if (piece === null) return saveXmind(await withPreview(view.workbook, view.sceneOf, view.pictures));
  const sheet = view.workbook.sheets[piece.sheetIndex]!;
  switch (format) {
    case 'xmind':
      return saveXmind(await withPreview(pieceWorkbook(view.workbook, piece), view.sceneOf, view.pictures));
    case 'md':
      return new TextEncoder().encode(toMarkdown(sheet, piece.crop ?? piece.root));
    default: {
      const { scene, faded } = sceneFor(view, piece);
      const picture = await pictureOf(scene, view.pictures, { isTransparent, highlight: keepsHighlight ? faded : null });
      return format === 'svg' ? new TextEncoder().encode(picture.svg) : toPng(picture, scale);
    }
  }
}

/** The piece as on the screen, but one without any match is not faded. */
function sceneFor({ workbook, chosen, sceneOf }: View, { sheetIndex, root, crop }: Piece): { scene: Scene; faded: Highlight | null } {
  const sheet = workbook.sheets[sheetIndex]!;
  const scene = sceneOf(sheet, root);
  const present = chosen.length > 0 ? traitsOn(sheet, crop ?? root).map(({ trait }) => trait) : [];
  const faded = highlight(scene, chosen.filter(trait => present.includes(trait)));
  return { scene: crop === null ? scene : cropScene(scene, crop), faded };
}

async function pictureOf(scene: Scene, pictures: Pictures, options: { isTransparent?: boolean; highlight?: Highlight | null } = {}) {
  const { svg } = sceneSvg(scene, options);
  // The whole file is a little more than the text in it, but all the rest is plain Latin.
  const css = await fontCss(svg, scene.nodes.some(({ style, size }) => style.italic || size.pieces?.some(({ run }) => run.style.italic)));
  return sceneSvg(scene, { ...options, css, addressOf: await pictures.dataUrlsIn(scene) });
}

/** Before anything is made, so that nobody waits for eleven files to learn that the twelfth is too large. */
function assertAllFit(view: View, pieces: Piece[], scale: number): void {
  const tooLarge = pieces.flatMap(piece => {
    const { w, h } = sceneSize(sceneFor(view, piece).scene);
    return canMake(w, h, scale) ? [] : [{ name: piece.name, works: largestScale(w, h, scale) }];
  });
  if (tooLarge.length === 0) return;
  const works = tooLarge.map(piece => piece.works);
  const smallest = works.includes(null) ? null : Math.min(...(works as number[]));
  throw new DoesNotFit(pieces.length > 1 ? tooLarge[0]!.name : null, smallest);
}

/** The size in pixels of each picture at 1x. */
export function pictureSizes(view: View, name: string, what: What): { w: number; h: number }[] {
  return piecesOf(view, name, what).map(piece => sceneSize(sceneFor(view, piece).scene));
}

/** The map with a new picture of its first sheet, which file managers and XMind show. Without one, it keeps the old picture. */
export async function withPreview(workbook: Workbook, sceneOf: SceneOf, pictures: Pictures): Promise<Workbook> {
  try {
    const picture = await pictureOf(sceneOf(workbook.sheets[0]!), pictures);
    const bytes = await toPng(picture, Math.min(1, PREVIEW_SIZE / picture.w, PREVIEW_SIZE / picture.h));
    const entries = { ...workbook.entries, [PREVIEW]: bytes };
    return { ...workbook, entries: withManifest(entries, [PREVIEW]) };
  } catch (error) {
    console.warn('The preview picture could not be made', error);
    return workbook;
  }
}
