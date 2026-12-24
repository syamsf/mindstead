import { imageSize, imageType, type AddressOf, type ImageSizeOf, type ImageType, type Scene, type Size, type Workbook } from '@mindmap/core';

/** The images in a map. Pages can only show them from an address, which this makes. */
export interface Pictures {
  /** Takes in the files the map has now. Files it no longer has are still known, because an undo can bring them back. */
  use(entries: Workbook['entries']): void;
  /** For a name as in the zip. */
  sizeOf: ImageSizeOf;
  /** For an address as in the map, 'xap:resources/a.png'. Good until `close`. */
  urlOf: AddressOf;
  /** The file at such an address, or null if it is no picture. */
  bytesOf(href: string): Uint8Array | null;
  /** The whole picture as an address, for files that have to stand alone. */
  dataUrlOf(href: string): Promise<string | null>;
  /** The addresses of every picture in this scene, ready for an exported file. */
  dataUrlsIn(scene: Scene): Promise<AddressOf>;
  /** Frees the memory, a little later. */
  close(): void;
  /** Takes back `close`. React closes and opens everything once more while developing. */
  keep(): void;
}

const MIME: Record<ImageType, string> = {
  png: 'image/png',
  jpeg: 'image/jpeg',
  gif: 'image/gif',
  webp: 'image/webp',
  svg: 'image/svg+xml',
};
const CLOSING_TIME = 1_000;

interface Known {
  bytes: Uint8Array;
  /** Null for a file that is no picture. */
  type: string | null;
  size: Size | null;
  url: string | null;
}

/** An address that holds the whole file. */
export function dataUrlOf(blob: Blob): Promise<string> {
  const reader = new FileReader();
  return new Promise((resolve, reject) => {
    reader.onload = () => resolve(reader.result as string);
    reader.onerror = () => reject(reader.error);
    reader.readAsDataURL(blob);
  });
}

export function createPictures(entries: Workbook['entries']): Pictures {
  const files = new Map<string, Uint8Array>();
  const known = new Map<string, Known>();
  let closing: ReturnType<typeof setTimeout> | undefined;

  function find(name: string): Known | null {
    const bytes = files.get(name);
    if (!bytes) return null;
    let picture = known.get(name);
    if (picture?.bytes !== bytes) {
      const type = imageType(bytes);
      picture = { bytes, type: type && MIME[type], size: imageSize(bytes), url: null };
      known.set(name, picture);
    }
    return picture;
  }
  /** Only files in the map have addresses. Nothing is ever loaded from elsewhere. */
  const findAt = (href: string) => (href.startsWith('xap:') ? find(href.slice(4)) : null);

  const pictures: Pictures = {
    use(now) {
      for (const [name, bytes] of Object.entries(now)) files.set(name, bytes);
    },
    sizeOf: name => find(name)?.size ?? null,
    urlOf(href) {
      const picture = findAt(href);
      if (!picture?.type) return null;
      picture.url ??= URL.createObjectURL(new Blob([picture.bytes as Uint8Array<ArrayBuffer>], { type: picture.type }));
      return picture.url;
    },
    bytesOf(href) {
      const picture = findAt(href);
      return picture?.type ? picture.bytes : null;
    },
    async dataUrlOf(href) {
      const picture = findAt(href);
      if (!picture?.type) return null;
      return dataUrlOf(new Blob([picture.bytes as Uint8Array<ArrayBuffer>], { type: picture.type }));
    },
    async dataUrlsIn(scene) {
      const names = new Set(scene.nodes.flatMap(({ size }) => (size.image?.name ? [`xap:${size.image.name}`] : [])));
      const urls = new Map<string, string | null>();
      for (const href of names) urls.set(href, await pictures.dataUrlOf(href));
      return href => urls.get(href) ?? null;
    },
    close() {
      closing = setTimeout(() => {
        for (const { url } of known.values()) if (url) URL.revokeObjectURL(url);
        known.clear();
      }, CLOSING_TIME);
    },
    keep: () => clearTimeout(closing),
  };
  pictures.use(entries);
  return pictures;
}
