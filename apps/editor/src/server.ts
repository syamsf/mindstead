import type { TaskContent } from '@mindmap/core';

/** The kinds of trouble that call for different reactions. */
export type Problem =
  | 'offline'
  | 'signed-out'
  | 'wrong-password'
  | 'wait'
  | 'conflict'
  | 'missing'
  | 'exists'
  | 'refused';

export class ServerError extends Error {
  readonly problem: Problem;
  /** The server's own word for it. */
  readonly reason: string;
  /** For 'wait': how long. */
  readonly seconds: number;

  constructor(problem: Problem, { reason = problem as string, seconds = 0 } = {}, options?: ErrorOptions) {
    super(reason, options);
    this.name = 'ServerError';
    this.problem = problem;
    this.reason = reason;
    this.seconds = seconds;
  }
}

export interface MapInfo {
  /** Relative to the maps folder, such as 'Work/Plan.xmind'. */
  path: string;
  /** Milliseconds since 1970. */
  modified: number;
  size: number;
}

export interface Library {
  folders: string[];
  maps: MapInfo[];
}

/** Where a topic is among all maps. */
export interface InMap {
  path: string;
  /** From 1. */
  sheet: number;
  /** Null if the map has only this one. */
  sheetTitle: string | null;
  /** Its id, or its position if it has none of its own. */
  name: string;
  title: string;
  /** The titles of the topics above it, the outermost first. */
  above: string[];
}

export interface FoundTopic extends InMap {
  where: 'title' | 'label' | 'note';
  /** The label, or a part of the note. */
  excerpt: string | null;
}

export interface Search {
  found: FoundTopic[];
  /** Whether there are more than these. */
  hasMore: boolean;
  /** The maps that could not be read. */
  skipped: string[];
}

/** A task that is not done, in this version of its map. */
export interface DueTask extends InMap {
  version: string;
  task: TaskContent;
}

/** Every function throws a ServerError when it does not work. */
export interface Server {
  signIn(password: string): Promise<void>;
  signOut(): Promise<void>;
  list(): Promise<Library>;
  /** Finds topics in all maps, see `findIn`. */
  search(text: string): Promise<Search>;
  /** The tasks of all maps that are not done, and the maps that could not be read. */
  tasks(): Promise<{ tasks: DueTask[]; skipped: string[] }>;
  /** Says how far a task is, if it is still as given. The map may have changed otherwise. Gives its versions before and after. */
  tick(task: DueTask, to: TaskContent): Promise<{ before: string; version: string }>;
  open(path: string): Promise<{ bytes: Uint8Array; version: string }>;
  versionOf(path: string): Promise<string>;
  /** Replaces the map if it is still at version `base`. Gives the new version. */
  save(path: string, bytes: Uint8Array, base: string): Promise<string>;
  /** The same with only what changed since `base`, see `updateOf`. */
  update(path: string, update: Uint8Array, base: string): Promise<string>;
  /** Adds a map. The path has a number added if the name was taken. */
  create(path: string, bytes: Uint8Array): Promise<{ path: string; version: string }>;
  duplicate(path: string): Promise<string>;
  createFolder(path: string): Promise<void>;
  move(from: string, to: string): Promise<void>;
  /** Moves a map or a folder to the trash. */
  trash(path: string): Promise<void>;
}

const mapUrl = (path: string) => `/api/map?path=${encodeURIComponent(path)}`;
export const downloadUrl = mapUrl;
/** The address changes with the map, so the browser may keep the picture for good. */
export const thumbnailUrl = ({ path, modified, size }: MapInfo) =>
  `/api/thumbnail?path=${encodeURIComponent(path)}&v=${modified}-${size}`;

/** How long nothing may happen before the server counts as away. */
const PATIENCE = 30_000;
/** The browser does not say how an upload is going, so this allows for a slow connection: half a minute per megabyte. */
const SLOWEST_UPLOAD = 1_000_000 / 30_000; // bytes per millisecond

interface Options {
  headers?: Record<string, string>;
  signal?: AbortSignal;
}

async function send(method: string, url: string, body?: Uint8Array | object, { headers, signal }: Options = {}): Promise<Response> {
  const isBinary = body instanceof Uint8Array;
  // Made outside the try, so that a mistake here cannot pass for a missing connection.
  const request: RequestInit = {
    method,
    headers: { 'X-Mindmap': '1', ...headers },
    body: isBinary ? new Blob([body as Uint8Array<ArrayBuffer>]) : body && JSON.stringify(body),
    cache: 'no-store',
    signal: signal ?? AbortSignal.timeout(PATIENCE + (isBinary ? Math.ceil(body.length / SLOWEST_UPLOAD) : 0)),
  };
  let response: Response;
  try {
    response = await fetch(url, request);
  } catch (cause) {
    throw new ServerError('offline', {}, { cause });
  }
  if (!response.ok) throw await problemIn(response, method);
  return response;
}

async function problemIn(response: Response, method: string): Promise<ServerError> {
  const { status } = response;
  // These come from a proxy whose server is away.
  if (status === 502 || status === 503 || status === 504) return new ServerError('offline');
  const { code } = (await response.json().catch(() => ({}))) as { code?: unknown };
  // Answers to HEAD have no body. Without the header they come from a proxy, and say nothing about the map.
  const known = method === 'HEAD' && response.headers.has('X-Mindmap') ? { 401: 'signed-out', 404: 'missing' }[status] : undefined;
  const reason = typeof code === 'string' ? code : (known ?? `error ${status}`);
  switch (reason) {
    case 'signed-out':
    case 'wrong-password':
    case 'conflict':
    case 'missing':
    case 'exists':
      return new ServerError(reason);
    case 'wait':
      return new ServerError('wait', { seconds: Number(response.headers.get('Retry-After')) || 1 });
    default:
      return new ServerError('refused', { reason });
  }
}

/** Reads a whole answer. A connection can still break, or something else can answer, after a good start. */
async function read<T>(reading: Promise<T>, isComplete: (value: T) => boolean): Promise<T> {
  let value: T;
  try {
    value = await reading;
  } catch (cause) {
    throw new ServerError('offline', {}, { cause });
  }
  if (!isComplete(value)) throw new ServerError('refused', { reason: 'an answer that makes no sense' });
  return value;
}

/** Like `AbortSignal.timeout`, but starts again with each `renew`. */
function createPatience() {
  const controller = new AbortController();
  let timer: ReturnType<typeof setTimeout>;
  const renew = () => {
    clearTimeout(timer);
    timer = setTimeout(() => controller.abort(new DOMException('Nothing arrived any more', 'TimeoutError')), PATIENCE);
  };
  renew();
  return { signal: controller.signal, renew, stop: () => clearTimeout(timer) };
}

/** The whole body. Calls `onProgress` whenever a part of it has arrived. */
async function collect(response: Response, onProgress: () => void): Promise<Uint8Array> {
  const parts: Uint8Array[] = [];
  let length = 0;
  const reader = response.body?.getReader();
  for (let next = await reader?.read(); next && !next.done; next = await reader!.read()) {
    onProgress();
    parts.push(next.value);
    length += next.value.length;
  }
  const whole = new Uint8Array(length);
  let at = 0;
  for (const part of parts) {
    whole.set(part, at);
    at += part.length;
  }
  return whole;
}

const isText = (value: unknown) => typeof value === 'string' && value !== '';
const versionIn = (response: Response) => read(Promise.resolve(response.headers.get('X-Map-Version') ?? ''), isText);

async function sendMap(method: string, path: string, bytes: Uint8Array, base: string): Promise<string> {
  const response = await send(method, mapUrl(path), bytes, { headers: { 'X-Map-Version': base } });
  return (await read(response.json() as Promise<{ version: string }>, value => isText(value?.version))).version;
}

export const server: Server = {
  async signIn(password) {
    await send('POST', '/api/session', { password });
  },
  async signOut() {
    await send('DELETE', '/api/session');
  },
  async list() {
    const response = await send('GET', '/api/maps');
    return read(response.json() as Promise<Library>, value => Array.isArray(value?.maps) && Array.isArray(value.folders));
  },
  async search(text) {
    const response = await send('GET', `/api/search?${new URLSearchParams({ text })}`);
    return read(response.json() as Promise<Search>, value => Array.isArray(value?.found) && Array.isArray(value.skipped));
  },
  async tasks() {
    const response = await send('GET', '/api/tasks');
    return read(response.json() as ReturnType<Server['tasks']>, value => Array.isArray(value?.tasks) && Array.isArray(value.skipped));
  },
  async tick({ path, version, sheet, name, title, task: from }, to) {
    const response = await send('POST', '/api/task', { path, version, sheet, name, title, from, to });
    return read(response.json() as ReturnType<Server['tick']>, value => isText(value?.before) && isText(value.version));
  },
  async open(path) {
    const patience = createPatience();
    try {
      const response = await send('GET', mapUrl(path), undefined, { signal: patience.signal });
      const version = await versionIn(response);
      return { bytes: await read(collect(response, patience.renew), () => true), version };
    } finally {
      patience.stop();
    }
  },
  versionOf: async path => versionIn(await send('HEAD', mapUrl(path))),
  save: (path, bytes, base) => sendMap('PUT', path, bytes, base),
  update: (path, update, base) => sendMap('PATCH', path, update, base),
  async create(path, bytes) {
    const response = await send('POST', mapUrl(path), bytes);
    return read(response.json() as Promise<{ path: string; version: string }>, value => isText(value?.path) && isText(value.version));
  },
  async duplicate(path) {
    const response = await send('POST', '/api/duplicate', { path });
    return (await read(response.json() as Promise<{ path: string }>, value => isText(value?.path))).path;
  },
  async createFolder(path) {
    await send('POST', '/api/folder', { path });
  },
  async move(from, to) {
    await send('POST', '/api/move', { from, to });
  },
  async trash(path) {
    await send('DELETE', mapUrl(path));
  },
};
