import { readdirSync, readFileSync } from 'node:fs';
import type { IncomingMessage, ServerResponse } from 'node:http';
import { basename, extname, join } from 'node:path';
import { gzipSync } from 'node:zlib';
import { createAgentHandler } from './agent.ts';
import { readBody, Refusal } from './http.ts';
import { createLibrary } from './library.ts';
import { createSessions, SESSION_DAYS } from './session.ts';
import { StoreError, type Store, type StoreErrorCode } from './store.ts';
import { tick, tickFrom } from './tick.ts';

const MAX_MAP_BYTES = 1024 ** 3;
const MAX_JSON_BYTES = 10_000;
/** Emptying the trash names everything in it. */
const MAX_NAMES_BYTES = 1_000_000;
/** A tick names the topic by its whole title. */
const MAX_TICK_BYTES = 1_000_000;
const MOST_FOUND = 50;
const COOKIE = 'mindmap_session';
const FOR_GOOD = 'max-age=31536000, immutable';

const PAGE_POLICY =
  "default-src 'self'; img-src 'self' data: blob:; style-src 'self' 'unsafe-inline'; font-src 'self' data:; " +
  "object-src 'none'; base-uri 'none'; frame-ancestors 'none'";
const PICTURE_POLICY = "default-src 'none'; style-src 'unsafe-inline'";

const STATUS: Record<StoreErrorCode, number> = { 'bad-path': 400, 'too-long': 400, 'not-a-map': 400, missing: 404, exists: 409, conflict: 412 };

interface Options {
  store: Store;
  password: string;
  /** With this key, AI agents can connect at `/mcp`. */
  agentKey?: string | null;
  /** The folder with the built editor. Without it, only what is not the editor is answered, and the rest is passed on. */
  assets?: string;
  now?: () => Date;
}

export type Handler = (req: IncomingMessage, res: ServerResponse, next?: () => void) => void;

export function createApp({ store, password, agentKey, assets, now = () => new Date() }: Options): Handler {
  const sessions = createSessions(password, now);
  const library = createLibrary(store);
  const answerAgent = agentKey ? createAgentHandler({ store, library, key: agentKey }) : null;
  const files = assets === undefined ? null : loadAssets(assets);

  async function answer(req: IncomingMessage, res: ServerResponse, url: URL): Promise<void> {
    const isReading = req.method === 'GET' || req.method === 'HEAD';
    // Browsers let no other site send this header. Cookies alone would not do, because everything else
    // on the same host counts as the same site.
    if (!isReading && req.headers['x-mindmap'] === undefined) throw new Refusal(403, 'forbidden');

    const setCookie = (token: string, seconds: number) => {
      const isSecure = req.headers['x-forwarded-proto'] === 'https';
      res.setHeader('Set-Cookie', `${COOKIE}=${token}; HttpOnly; SameSite=Strict; Path=/; Max-Age=${seconds}${isSecure ? '; Secure' : ''}`);
    };
    const startSession = () => setCookie(sessions.issue(), SESSION_DAYS * 86_400);
    const path = url.searchParams.get('path') ?? '';
    const route = `${req.method} ${url.pathname}`;

    if (route === 'GET /api/health') return done(res);
    if (route === 'POST /api/session') {
      const result = sessions.signIn((await readJson(req, 'password')).password);
      if (result === 'wrong') throw new Refusal(401, 'wrong-password');
      if (result !== 'welcome') {
        res.setHeader('Retry-After', result.wait);
        throw new Refusal(429, 'wait');
      }
      startSession();
      return done(res);
    }
    const session = sessions.check(cookieIn(req));
    if (!session) throw new Refusal(401, 'signed-out');
    if (route === 'DELETE /api/session') {
      setCookie('', 0);
      return done(res);
    }
    if (session === 'ageing') startSession();

    switch (route) {
      case 'GET /api/maps':
        return json(res, await store.list());
      case 'GET /api/search': {
        const { found, skipped } = await library.search(url.searchParams.get('text') ?? '');
        return json(res, { found: found.slice(0, MOST_FOUND), hasMore: found.length > MOST_FOUND, skipped });
      }
      case 'GET /api/tasks':
        return json(res, await library.tasks());
      case 'POST /api/task':
        return json(res, await tick(store, tickFrom(await readObject(req, MAX_TICK_BYTES))));
      case 'GET /api/map':
      case 'HEAD /api/map': {
        // Open maps ask for the version every few seconds.
        const map = req.method === 'GET' ? await store.read(path) : null;
        const { version, size } = map ? { version: map.version, size: map.bytes.length } : await store.versionOf(path);
        res.setHeader('X-Map-Version', version);
        return file(res, basename(path), size, map?.bytes);
      }
      case 'PUT /api/map':
      case 'PATCH /api/map': {
        const base = req.headers['x-map-version'];
        if (typeof base !== 'string') throw new Refusal(428, 'version-needed');
        const save = req.method === 'PUT' ? store.save : store.update;
        return json(res, { version: await save(path, await readBody(req, MAX_MAP_BYTES), base) });
      }
      case 'POST /api/map':
        return json(res, await store.create(path, await readBody(req, MAX_MAP_BYTES)));
      case 'DELETE /api/map':
        await store.trash(path);
        return done(res);
      case 'GET /api/trash':
        return json(res, { trashed: await store.trashed() });
      case 'POST /api/trash/restore':
        return json(res, { path: await store.putBack((await readJson(req, 'name')).name) });
      case 'POST /api/trash/delete': {
        const { names } = await readObject(req, MAX_NAMES_BYTES);
        if (!Array.isArray(names) || !names.every(name => typeof name === 'string')) throw new Refusal(400, 'bad-request');
        await store.deleteForGood(names);
        return done(res);
      }
      case 'POST /api/duplicate':
        return json(res, { path: await store.duplicate((await readJson(req, 'path')).path) });
      case 'POST /api/folder':
        await store.createFolder((await readJson(req, 'path')).path);
        return done(res);
      case 'POST /api/move': {
        const { from, to } = await readJson(req, 'from', 'to');
        await store.move(from, to);
        return done(res);
      }
      case 'GET /api/versions':
        return json(res, { versions: await store.versions(path) });
      case 'GET /api/version': {
        const name = url.searchParams.get('name') ?? '';
        const bytes = await store.readVersion(path, name);
        return file(res, `${basename(path, extname(path))} ${basename(name)}`, bytes.length, bytes);
      }
      case 'POST /api/restore': {
        const { path: map, name, version } = await readJson(req, 'path', 'name', 'version');
        return json(res, { version: await store.restore(map, name, version) });
      }
      case 'POST /api/version-copy': {
        const { path: map, name, to } = await readJson(req, 'path', 'name', 'to');
        return json(res, { path: await store.copyVersion(map, name, to) });
      }
      case 'GET /api/thumbnail': {
        const picture = await store.thumbnail(path, () => !res.destroyed);
        if (picture === null) return;
        res.setHeader('Content-Type', 'image/svg+xml');
        res.setHeader('Content-Security-Policy', PICTURE_POLICY);
        res.setHeader('Cache-Control', `private, ${FOR_GOOD}`);
        return void res.end(picture);
      }
      default:
        throw new Refusal(404, 'unknown');
    }
  }

  function serveApp(req: IncomingMessage, res: ServerResponse, pathname: string): void {
    const file = files!.get(pathname) ?? (pathname.startsWith('/assets/') ? undefined : files!.get('/index.html'));
    if (!file || (req.method !== 'GET' && req.method !== 'HEAD')) throw new Refusal(404, 'unknown');
    res.setHeader('Content-Type', file.type);
    res.setHeader('Content-Security-Policy', PAGE_POLICY);
    res.setHeader('Cache-Control', pathname.startsWith('/assets/') ? `public, ${FOR_GOOD}` : 'no-cache');
    res.setHeader('Vary', 'Accept-Encoding');
    if (file.zipped && /\bgzip\b/.test(req.headers['accept-encoding'] ?? '')) {
      res.setHeader('Content-Encoding', 'gzip');
      res.end(file.zipped);
    } else {
      res.end(file.contents);
    }
  }

  return (req, res, next) => {
    const url = parseUrl(req.url);
    const isApi = url !== null && url.pathname.startsWith('/api/');
    const isAgent = url?.pathname === '/mcp';
    // Agents look here for a way to sign in. They would take the page of the editor for one.
    const isElsewhere = url !== null && url.pathname.startsWith('/.well-known/');
    if (!isApi && !isAgent && !isElsewhere && !files && next) return next();
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Referrer-Policy', 'same-origin');
    void (async () => {
      try {
        if (!url) throw new Refusal(400, 'bad-request');
        if (isElsewhere || (isAgent && !answerAgent)) throw new Refusal(404, 'unknown');
        if (!isApi && !isAgent && files) return serveApp(req, res, url.pathname);
        res.setHeader('Cache-Control', 'no-store');
        res.setHeader('X-Mindmap', '1'); // shows that the answer is ours, and not from a proxy
        await (isAgent ? answerAgent!(req, res) : answer(req, res, url));
      } catch (error) {
        refuse(req, res, error);
      }
    })();
  };
}

function refuse(req: IncomingMessage, res: ServerResponse, error: unknown): void {
  if (req.destroyed && !req.complete) return; // the browser went away in the middle
  const isKnown = error instanceof Refusal || error instanceof StoreError;
  if (!isKnown) console.error(`${req.method} ${req.url}`, error);
  if (res.headersSent) return void res.destroy();
  res.statusCode = error instanceof Refusal ? error.status : error instanceof StoreError ? STATUS[error.code] : 500;
  json(res, { code: isKnown ? error.code : 'failed' });
}

function done(res: ServerResponse): void {
  res.statusCode = 204;
  res.end();
}

function json(res: ServerResponse, value: unknown): void {
  res.setHeader('Content-Type', 'application/json');
  res.end(JSON.stringify(value));
}

/** A file to save. Without `bytes`, only what there is to know about it. */
function file(res: ServerResponse, name: string, size: number, bytes?: Uint8Array): void {
  res.setHeader('Content-Type', 'application/octet-stream');
  res.setHeader('Content-Disposition', `attachment; filename*=UTF-8''${encodeName(name)}`);
  res.setHeader('Content-Length', size);
  res.end(bytes);
}

function parseUrl(url = '/'): URL | null {
  // Not `new URL(url, base)`, for which '//x/y' is a path on another host.
  return URL.parse(`http://localhost${url.startsWith('/') ? '' : '/'}${url}`);
}

function cookieIn(req: IncomingMessage): string {
  const cookies = (req.headers.cookie ?? '').split(';').map(cookie => cookie.trim());
  return cookies.find(cookie => cookie.startsWith(`${COOKIE}=`))?.slice(COOKIE.length + 1) ?? '';
}

async function readObject(req: IncomingMessage, limit: number): Promise<Record<string, unknown>> {
  const body = await readBody(req, limit);
  try {
    return (JSON.parse(new TextDecoder().decode(body)) ?? {}) as Record<string, unknown>;
  } catch {
    throw new Refusal(400, 'bad-request');
  }
}

/** Reads a JSON object in which each of these fields is a text. */
async function readJson<K extends string>(req: IncomingMessage, ...fields: K[]): Promise<Record<K, string>> {
  const object = await readObject(req, MAX_JSON_BYTES);
  if (!fields.every(field => typeof object[field] === 'string')) throw new Refusal(400, 'bad-request');
  return object as Record<K, string>;
}

const encodeName = (name: string) =>
  encodeURIComponent(name.toWellFormed()).replace(/['()*]/g, character => `%${character.charCodeAt(0).toString(16).toUpperCase()}`);

/* ---------- the editor's own files ---------- */

interface Asset {
  type: string;
  contents: Buffer;
  zipped: Buffer | null;
}

const TYPES: Record<string, string> = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.woff2': 'font/woff2',
  '.webmanifest': 'application/manifest+json',
};

/** Reads every file once, so that no path from a request ever reaches the disk. */
function loadAssets(folder: string): Map<string, Asset> {
  const files = new Map<string, Asset>();
  for (const entry of readdirSync(folder, { recursive: true, withFileTypes: true })) {
    if (!entry.isFile()) continue;
    const place = join(entry.parentPath, entry.name);
    const contents = readFileSync(place);
    const type = TYPES[extname(entry.name)] ?? 'application/octet-stream';
    files.set(place.slice(folder.length), { type, contents, zipped: /^text|svg/.test(type) ? gzipSync(contents) : null });
  }
  if (!files.has('/index.html')) throw new Error(`No index.html in ${folder}`);
  return files;
}
