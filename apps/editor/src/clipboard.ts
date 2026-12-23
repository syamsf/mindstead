import { isSafeResourceName, parseKeeping, textToTopics, topicsToText, type Clip, type Topic } from '@mindmap/core';

/** Read by this app only, in any tab. Other programs get the plain text. */
export const CLIP_TYPE = 'application/x-mindmap-topics';
const MAX_RESOURCE_BYTES = 10_000_000;

/** Files that would take the clipboard past its limit are left out. */
export function writeClip(data: DataTransfer, { topics, relationships, resources }: Clip): void {
  let room = MAX_RESOURCE_BYTES;
  const encoded: Record<string, string> = {};
  for (const [name, bytes] of Object.entries(resources)) {
    if (bytes.length > room) continue;
    room -= bytes.length;
    encoded[name] = toBase64(bytes);
  }
  data.setData('text/plain', topicsToText(topics));
  data.setData(CLIP_TYPE, JSON.stringify({ topics, relationships, resources: encoded }));
}

/** The topics on the clipboard, from this app or made from text. Any page can write there, so nothing is taken on trust. */
export function readClip(data: DataTransfer): Clip | null {
  const own = parseClip(data.getData(CLIP_TYPE));
  if (own) return own;
  const topics = textToTopics(data.getData('text/plain'));
  return topics.length > 0 ? { topics, relationships: [], resources: {} } : null;
}

function parseClip(text: string): Clip | null {
  let value: unknown;
  try {
    value = parseKeeping(text);
  } catch {
    return null;
  }
  if (!isRecord(value) || !Array.isArray(value.topics)) return null;
  const topics = value.topics.filter(isRecord) as Topic[];
  if (topics.length === 0) return null;
  const resources: Clip['resources'] = {};
  for (const [name, encoded] of Object.entries(isRecord(value.resources) ? value.resources : {})) {
    const bytes = isSafeResourceName(name) && fromBase64(encoded);
    if (bytes) resources[name] = bytes;
  }
  return { topics, relationships: Array.isArray(value.relationships) ? value.relationships : [], resources };
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function toBase64(bytes: Uint8Array): string {
  let binary = '';
  // In pieces, because a call can only take so many arguments.
  for (let i = 0; i < bytes.length; i += 0x8000) binary += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(binary);
}

function fromBase64(text: unknown): Uint8Array | null {
  if (typeof text !== 'string') return null;
  try {
    return Uint8Array.from(atob(text), character => character.charCodeAt(0));
  } catch {
    return null;
  }
}
