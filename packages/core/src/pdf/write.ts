import { strToU8, zlibSync } from 'fflate';

/** The objects of a PDF file, which refer to each other by number. */
export class PdfObjects {
  private readonly objects: Uint8Array[][] = [];

  /** Keeps a number for something that others refer to before it is written. */
  reserve(): number {
    return this.objects.push([]);
  }

  add(text: string, number = this.reserve()): number {
    this.objects[number - 1] = [latin(text)];
    return number;
  }

  /** `entries` says what the bytes are. They are compressed, unless they already are. */
  addStream(entries: string, contents: Uint8Array | string, filter: string | null = null): number {
    const bytes = typeof contents === 'string' ? latin(contents) : contents;
    const data = filter === null ? zlibSync(bytes) : bytes;
    const start = `<<${entries}/Filter/${filter ?? 'FlateDecode'}/Length ${data.length}>>stream\n`;
    return this.objects.push([latin(start), data, latin('\nendstream')]);
  }

  /** The finished file. `root` and `info` are the numbers of the objects that a reader starts from. */
  file(root: number, info: number): Uint8Array {
    const parts: Uint8Array[] = [];
    let length = 0;
    const append = (part: Uint8Array) => {
      parts.push(part);
      length += part.length;
    };
    append(new Uint8Array([...latin('%PDF-1.7\n%'), 0xe2, 0xe3, 0xcf, 0xd3, 0x0a])); // the last ones tell that this is no text file
    const places = this.objects.map((object, i) => {
      const place = length;
      [latin(`${i + 1} 0 obj\n`), ...object, latin('\nendobj\n')].forEach(append);
      return place;
    });
    const start = length;
    const table = places.map(place => `${String(place).padStart(10, '0')} 00000 n \n`).join('');
    const count = this.objects.length + 1;
    append(latin(`xref\n0 ${count}\n0000000000 65535 f \n${table}trailer\n<</Size ${count}/Root ${root} 0 R/Info ${info} 0 R>>\nstartxref\n${start}\n%%EOF\n`));

    const file = new Uint8Array(length);
    let at = 0;
    for (const part of parts) {
      file.set(part, at);
      at += part.length;
    }
    return file;
  }
}

const latin = (text: string) => strToU8(text, true);

/** Any text, as PDF has it outside of a drawing. */
export const textString = (text: string) => `<FEFF${utf16(text)}>`;

export function utf16(text: string): string {
  let result = '';
  for (let i = 0; i < text.length; i++) result += text.charCodeAt(i).toString(16).padStart(4, '0');
  return result;
}
