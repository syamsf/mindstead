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

/** Every function throws a ServerError when it does not work. */
export interface Server {
  signIn(password: string): Promise<void>;
  signOut(): Promise<void>;
  list(): Promise<Library>;
  open(path: string): Promise<{ bytes: Uint8Array; version: string }>;
  versionOf(path: string): Promise<string>;
  /** Replaces the map if it is still at version `base`. Gives the new version. */
  save(path: string, bytes: Uint8Array, base: string): Promise<string>;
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

const PATIENCE = 30_000;

async function send(method: string, url: string, body?: Uint8Array | object, headers: Record<string, string> = {}): Promise<Response> {
  const isBinary = body instanceof Uint8Array;
  // Made outside the try, so that a mistake here cannot pass for a missing connection.
  const request: RequestInit = {
    method,
    headers: { 'X-Mindmap': '1', ...headers },
    body: isBinary ? new Blob([body as Uint8Array<ArrayBuffer>]) : body && JSON.stringify(body),
    cache: 'no-store',
    signal: AbortSignal.timeout(PATIENCE + (isBinary ? Math.ceil(body.length / 1000) : 0)), // a second more per megabyte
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
  // Answers to HEAD have no body.
  const known = method === 'HEAD' ? { 401: 'signed-out', 404: 'missing' }[status] : undefined;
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

const isText = (value: unknown) => typeof value === 'string' && value !== '';
const versionIn = (response: Response) => read(Promise.resolve(response.headers.get('X-Map-Version') ?? ''), isText);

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
  async open(path) {
    const response = await send('GET', mapUrl(path));
    const version = await versionIn(response);
    return { bytes: new Uint8Array(await read(response.arrayBuffer(), () => true)), version };
  },
  versionOf: async path => versionIn(await send('HEAD', mapUrl(path))),
  async save(path, bytes, base) {
    const response = await send('PUT', mapUrl(path), bytes, { 'X-Map-Version': base });
    return (await read(response.json() as Promise<{ version: string }>, value => isText(value?.version))).version;
  },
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
