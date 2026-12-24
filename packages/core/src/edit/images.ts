import { imageSize, imageType, type ImageType } from '../image/size.ts';
import { EQUATION_PROVIDER, imageOf, resourceIn } from '../topic/content.ts';
import { replaceTopic, rawChildren, topicAt } from '../topic/path.ts';
import { titleOf } from '../topic/tree.ts';
import { naturalSize } from '../text/measure.ts';
import { isObject } from '../xmind/guards.ts';
import { addResources, extensionOf } from '../xmind/resources.ts';
import type { Extension, Sheet, Topic, Workbook } from '../xmind/types.ts';
import { onOneLine } from './clip.ts';
import { changeTopics } from './content.ts';
import { newId } from './id.ts';
import { insertFloating, insertTopics, type Edit } from './topics.ts';

/** The result of an edit that also changes the files in the map. */
export interface FileEdit {
  workbook: Workbook;
  selection: string[];
}

const EXTENSIONS: Record<ImageType, string> = { png: '.png', jpeg: '.jpg', gif: '.gif', webp: '.webp', svg: '.svg' };
const [MIN_WIDTH, MAX_WIDTH] = [16, 1200];
/** Between the centers of topics that are added in one go. */
const FLOATING_STEP = 60;

/** Null if this is no picture. */
export function setImage(workbook: Workbook, sheetIndex: number, key: string, bytes: Uint8Array): FileEdit | null {
  const sheet = workbook.sheets[sheetIndex];
  const added = pictureFor(workbook, bytes);
  if (!sheet || !topicAt(sheet, key) || !added) return null;
  const next = replaceTopic(sheet, key, topic => ({ ...withoutImage(topic), image: added.image }));
  return { workbook: { ...workbook, sheets: workbook.sheets.with(sheetIndex, next), entries: added.entries }, selection: [key] };
}

export function setImageWidth(sheet: Sheet, key: string, width: number): Edit | null {
  const w = Math.round(Math.min(MAX_WIDTH, Math.max(MIN_WIDTH, width)));
  return changeTopics(sheet, [key], topic => {
    const old = imageOf(topic);
    if (!old || old.width === w) return topic;
    const { height: _, ...image } = topic.image as Record<string, unknown>;
    // Without both sides in the file, the other one follows from the picture itself.
    const height = old.width !== null && old.height !== null ? { height: Math.max(1, Math.round((w * old.height) / old.width)) } : {};
    return { ...topic, image: { ...image, width: w, ...height } };
  });
}

export function removeImage(sheet: Sheet, keys: string[]): Edit | null {
  return changeTopics(sheet, keys, topic => (imageOf(topic) ? withoutImage(topic) : topic));
}

/** Without its picture. An equation is nothing without its own. */
export function withoutImage({ image, ...topic }: Topic): Topic {
  return isObject(image) && image.isMathJaxImage === true ? withoutEquation(topic) : topic;
}

export function withoutEquation(topic: Topic): Topic {
  const { extensions, ...rest } = topic;
  if (!Array.isArray(extensions)) return topic;
  const others = (extensions as Extension[]).filter(extension => !isObject(extension) || extension.provider !== EQUATION_PROVIDER);
  return others.length > 0 ? { ...rest, extensions: others } : rest;
}

function pictureFor({ entries }: Workbook, bytes: Uint8Array) {
  const type = imageType(bytes);
  if (!type) return null;
  const name = `resources/${newId()}${EXTENSIONS[type]}`;
  const size = imageSize(bytes);
  const { w, h } = naturalSize(size);
  const image = { src: `xap:${name}`, ...(size && { width: Math.round(w), height: Math.max(1, Math.round(h)) }) };
  return { image, entries: addResources(entries, { [name]: bytes }).entries };
}

export interface NewFile {
  name: string;
  bytes: Uint8Array;
  /** Whether to show it, if it is a picture. Otherwise it is an attachment like any other. */
  isShown?: boolean;
}

/** Adds a topic for each file, beneath the topic at this key, or floating around this position. */
export function attachFiles(workbook: Workbook, sheetIndex: number, to: string | { x: number; y: number }, files: NewFile[]): FileEdit | null {
  const sheet = workbook.sheets[sheetIndex];
  const parent = sheet && (typeof to === 'string' ? topicAt(sheet, to) : sheet.rootTopic);
  if (!parent || files.length === 0) return null;
  let map = workbook;
  const topics = files.map(({ name, bytes, isShown }): Topic => {
    const picture = isShown ? pictureFor(map, bytes) : null;
    if (picture) {
      map = { ...map, entries: picture.entries };
      return { id: newId(), title: '', image: picture.image };
    }
    const resource = `resources/${newId()}${extensionOf(name).toLowerCase()}`;
    map = { ...map, entries: addResources(map.entries, { [resource]: bytes }).entries };
    return { id: newId(), title: onOneLine(name), href: `xap:${resource}` };
  });
  const { sheet: next, selection } =
    typeof to === 'string'
      ? insertTopics(sheet, to, rawChildren(parent).length, topics, 'previous')
      : insertFloating(sheet, topics.map((topic, i) => ({ ...topic, position: { x: to.x, y: to.y + i * FLOATING_STEP } })));
  return { workbook: { ...map, sheets: map.sheets.with(sheetIndex, next) }, selection };
}

export interface Attachment {
  /** Its path in the zip. */
  resource: string;
  /** What to call it outside the map. */
  name: string;
  /** Null if the map lacks the file. */
  bytes: Uint8Array | null;
}

export function attachmentOf(topic: Topic, entries: Workbook['entries']): Attachment | null {
  const resource = typeof topic.href === 'string' ? resourceIn(topic.href) : null;
  if (resource === null) return null;
  const extension = extensionOf(resource);
  const title = onOneLine(titleOf(topic)).trim() || resource.slice(resource.lastIndexOf('/') + 1);
  const name = title.toLowerCase().endsWith(extension.toLowerCase()) ? title : title + extension;
  return { resource, name, bytes: entries[resource] ?? null };
}
