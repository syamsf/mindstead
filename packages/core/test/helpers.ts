import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { strToU8, zipSync } from 'fflate';
import { MARKER_GROUPS } from '../src/topic/markers.ts';
import type { Sheet, Topic } from '../src/xmind/types.ts';

export function fixture(name: string): Uint8Array {
  return new Uint8Array(readFileSync(join(import.meta.dirname, 'fixtures', `${name}.xmind`)));
}

/** Zips `sheets` as content.json, plus any extra files. */
export function buildXmind(sheets: unknown, extra: Record<string, Uint8Array> = {}): Uint8Array {
  // A zip holds the time it was made. With always the same one, the same map always gives the same bytes.
  return zipSync({ 'content.json': strToU8(JSON.stringify(sheets)), ...extra }, { mtime: new Date(2026, 0, 1) });
}

/** Makes any later change to `value` throw. */
export function deepFreeze<T>(value: T): T {
  // Bytes cannot be frozen, and are never edited in place anyway.
  if (typeof value !== 'object' || value === null || Object.isFrozen(value) || ArrayBuffer.isView(value)) return value;
  Object.freeze(value);
  Object.values(value).forEach(deepFreeze);
  return value;
}

/** Rewrites the end of a zip the way zip64 writers do: the real numbers move to a record of their own. */
export function asZip64(bytes: Uint8Array): Uint8Array {
  const end = bytes.length - 22;
  const old = new DataView(bytes.buffer, bytes.byteOffset + end, 22);
  const out = new Uint8Array(end + 56 + 20 + 22);
  out.set(bytes.subarray(0, end));
  out.set(bytes.subarray(end), end + 76);
  const view = new DataView(out.buffer);
  view.setUint32(end, 0x06064b50, true);
  view.setUint32(end + 32, old.getUint16(8, true), true);
  view.setUint32(end + 48, old.getUint32(16, true), true);
  view.setUint32(end + 56, 0x07064b50, true);
  view.setUint32(end + 64, end, true);
  view.setUint16(end + 76 + 8, 0xffff, true);
  view.setUint32(end + 76 + 16, 0xffffffff, true);
  return out;
}

/** Zips a file under this name, marked as not being UTF-8. */
export function unmarkedName(name: Uint8Array): Uint8Array {
  const zip = zipSync({ 'content.json': strToU8('[{"rootTopic":{}}]'), ['x'.repeat(name.length)]: strToU8('data') });
  const at = (from: number) => zip.findIndex((_, i) => i >= from && zip.subarray(i, i + name.length).every(byte => byte === 120));
  for (let i = at(0); i !== -1; i = at(i + name.length)) zip.set(name, i);
  return zip;
}

/** The beginning of a PNG file, which says how large it is. */
export function png(w: number, h: number): Uint8Array {
  const start = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 13, 0x49, 0x48, 0x44, 0x52, 0, 0, 0, 0, 0, 0, 0, 0, 8, 6, 0, 0, 0]);
  const view = new DataView(start.buffer);
  view.setUint32(16, w);
  view.setUint32(20, h);
  return start;
}

/** The part of a JPEG file that says how a camera was held. */
export function exif(orientation: number): Uint8Array {
  const tiff = [0x49, 0x49, 42, 0, 8, 0, 0, 0, 2, 0, 0x0f, 1, 2, 0, 1, 0, 0, 0, 0, 0, 0, 0, 0x12, 1, 3, 0, 1, 0, 0, 0, orientation, 0, 0, 0, 0, 0, 0, 0];
  return new Uint8Array([0xff, 0xe1, 0, tiff.length + 8, 0x45, 0x78, 0x69, 0x66, 0, 0, ...tiff]);
}

/** One of everything that a map can hold. Its images are resources/a.png, b.jpg and a.svg, and resources/gone.png is missing. */
export function everything(background: string): Sheet {
  const t = (title: string, more: Topic = {}, ...attached: Topic[]): Topic => ({ id: title, title, ...more, ...(attached.length > 0 && { children: { attached } }) });
  const style = (properties: object) => ({ style: { properties } }) as Topic;
  const markers = MARKER_GROUPS.flatMap(group => group.markers).map(({ id }) => t(id, { markers: [{ markerId: id }] }));
  const task = (content: object): Topic => ({ extensions: [{ provider: 'org.xmind.ui.task', content }] });
  const a = t(
    'a',
    {},
    ...['roundedRect', 'rect', 'ellipse', 'underline'].map(shape => t(shape, style({ 'shape-class': `org.xmind.topicShape.${shape}`, 'border-line-width': '2pt', 'border-line-color': '#ff0000' }))),
    ...['underline', 'line-through'].map(value => t(`${value}!`, style({ 'fo:text-decoration': value, 'fo:font-style': 'italic', 'fo:text-align': 'right' }))),
    t('content', { href: 'https://example.com', labels: ['one', 'two'], notes: { plain: { content: 'note' } }, markers: [{ markerId: 'my-own' }] }),
    t('shown', { notes: { plain: { content: ' a\nb' } }, notesDisplay: 'block' } as Topic),
    t('check', task({ status: 'done' })),
    t('plan', task({ start: 1_800_000_000_000, due: 1_800_500_000_000, progress: 0.4 })),
    t('image', { image: { src: 'xap:resources/a.png' } }),
    t('photo', { image: { src: 'xap:resources/b.jpg' } }),
    t('lost', { image: { src: 'xap:resources/gone.png' } }),
    t('equation', { image: { src: 'xap:resources/a.svg', isMathJaxImage: true } as never, extensions: [{ provider: 'org.xmind.ui.mathJax', content: { content: 'E = mc^2' } }] }),
    t('two looks', { attributedTitle: [{ text: 'two ' }, { text: 'looks', 'fo:font-size': '20pt', 'fo:font-weight': '700', 'fo:font-style': 'italic' }] }),
    t('folded', { branch: 'folded' }, t('hidden')),
  );
  const dashed = (word: string) => style({ 'line-pattern': word });
  Object.assign(a, {
    boundaries: [{ id: 'box', range: '(0,1)', title: 'Box', ...dashed('dot') }, { range: 'master' }],
    summaries: [{ range: '(0,1)', topicId: 'sum' }, { range: '(2,3)', topicId: 'sum2', ...style({ 'shape-class': 'org.xmind.summaryShape.square' }) }],
  });
  Object.assign(a.children!, { summary: [t('sum'), t('sum2')], callout: [t('call')] });
  const rootTopic = { ...t('root', {}, a, t('markers', {}, ...markers)), structureClass: 'org.xmind.ui.map.unbalanced' };
  const relationships = [{ end1Id: 'a', end2Id: 'markers', title: 'two\nlines' }, { end1Id: 'box', end2Id: 'sum', ...dashed('solid') }];
  return { rootTopic, relationships, ...style({ 'svg:fill': background }) } as Sheet;
}
