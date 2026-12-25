import type { IncomingMessage, ServerResponse } from 'node:http';
import { Readable } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import type { ReadableStream } from 'node:stream/web';
import {
  AgentError,
  applyChanges,
  comparable,
  counted,
  createWorkbook,
  findText,
  namesIn,
  openSheets,
  openXmind,
  outlineOf,
  quoted,
  saveXmind,
  sheetTitle,
  XmindError,
  type Sheet,
  type XmindErrorCode,
} from '@mindmap/core';
import { createMcpHandler, McpServer } from '@modelcontextprotocol/server';
import type { z } from 'zod';
import { INSTRUCTIONS, TOOLS } from './agentSchema.ts';
import { readBody } from './http.ts';
import { isMapName } from './names.ts';
import { isSame } from './session.ts';
import { StoreError, type MapInfo, type Store } from './store.ts';

const MAX_REQUEST_BYTES = 1_000_000;
const MAX_ANSWER = 40_000;
const MOST_FOUND = 50;

type Input<Name extends keyof typeof TOOLS> = z.infer<(typeof TOOLS)[Name]['inputSchema']>;
type Answer = { content: { type: 'text'; text: string }[]; isError?: true };

/** Answers `/mcp`, through which AI agents work with the maps. Each request stands alone. */
export function createAgentHandler({ store, key }: { store: Store; key: string }): (req: IncomingMessage, res: ServerResponse) => Promise<void> {
  const tools = createTools(store);
  const handler = createMcpHandler(
    () => {
      const server = new McpServer({ name: 'mindmap', version: '1.0.0' }, { instructions: INSTRUCTIONS });
      server.registerTool('list_maps', TOOLS.list_maps, input => answered('list_maps', () => tools.list(input)));
      server.registerTool('search_maps', TOOLS.search_maps, input => answered('search_maps', () => tools.search(input)));
      server.registerTool('read_map', TOOLS.read_map, input => answered('read_map', () => tools.read(input)));
      server.registerTool('create_map', TOOLS.create_map, input => answered('create_map', () => tools.create(input)));
      server.registerTool('change_map', TOOLS.change_map, input => answered('change_map', () => tools.change(input)));
      return server;
    },
    { maxSubscriptions: 0 }, // there is nothing to wait for, and open streams would hold up a restart
  );

  return async (req, res) => {
    // The key is looked at before anything else, so that nobody without it can keep the app busy.
    const [, given] = /^Bearer (\S+)$/i.exec(req.headers.authorization ?? '') ?? [];
    if (given === undefined || !isSame(given, key)) {
      res.writeHead(401, { 'WWW-Authenticate': 'Bearer', 'Content-Length': 0 }).end();
      return;
    }
    const body = await readBody(req, MAX_REQUEST_BYTES);
    const leaving = new AbortController();
    res.on('close', () => leaving.abort());
    const response = await handler.fetch(
      new Request('http://localhost/mcp', { method: req.method!, headers: headersFor(req), signal: leaving.signal, ...(body.length > 0 && { body }) }),
    );
    res.writeHead(response.status, Object.fromEntries(response.headers));
    if (!response.body) return void res.end();
    await pipeline(Readable.fromWeb(response.body as ReadableStream), res).catch(error => {
      if (!leaving.signal.aborted) throw error;
    });
  };
}

/** Only what the protocol is about. The key and cookies are nobody else's business. */
function headersFor({ headers }: IncomingMessage): Headers {
  const kept = Object.entries(headers).filter(([name]) => ['accept', 'content-type', 'last-event-id'].includes(name) || name.startsWith('mcp-'));
  return new Headers(kept.map(([name, value]): [string, string] => [name, String(value)]));
}

/* ---------- answers ---------- */

/** The library would pass on the text of any error, which could say something about the server. */
async function answered(tool: string, act: () => Promise<string>): Promise<Answer> {
  try {
    return { content: [{ type: 'text', text: await act() }] };
  } catch (error) {
    if (!(error instanceof AgentError)) console.error(`/mcp ${tool}`, error);
    const text = error instanceof AgentError ? error.message : 'Something went wrong in the app. Its log says what.';
    return { content: [{ type: 'text', text }], isError: true };
  }
}

const UNREADABLE: Record<XmindErrorCode, string> = {
  'not-xmind': 'it is no .xmind file.',
  legacy: 'it was made with XMind 8 or earlier.',
  encrypted: 'it has a password.',
  damaged: 'the file is damaged.',
  'too-large': 'it is too large.',
  'unsafe-path': 'the file is not safe.',
};

/** Says in words what is wrong with a map or its path. */
async function withMap<T>(path: string, act: () => T | Promise<T>): Promise<T> {
  try {
    return await act();
  } catch (error) {
    if (error instanceof XmindError) throw new AgentError(`The map ${quoted(path)} cannot be opened: ${UNREADABLE[error.code]}`);
    if (!(error instanceof StoreError)) throw error;
    switch (error.code) {
      case 'bad-path':
        throw new AgentError(`${quoted(path)} is not a path that a map can have.`);
      case 'too-long':
        throw new AgentError('The name of the map is too long.');
      case 'missing':
        throw new AgentError(`There is no map ${quoted(path)}. list_maps and search_maps show those there are.`);
      case 'conflict':
        throw new AgentError(`The map ${quoted(path)} has changed since you read it, so nothing was written. Read it again, and send the changes with the new version.`);
      default:
        throw error;
    }
  }
}

/* ---------- the tools ---------- */

function createTools(store: Store) {
  const timeZone = Intl.DateTimeFormat().resolvedOptions().timeZone;

  /** What is in a folder, or everywhere, newest first. */
  async function listed(wanted: string | undefined): Promise<{ folders: string[]; maps: MapInfo[] }> {
    const { folders, maps } = await store.list();
    const folder = trimmed(wanted ?? '');
    if (folder !== '' && !folders.includes(folder)) throw noFolder(folder, folders);
    const isHere = (path: string) => folder === '' || path.startsWith(`${folder}/`);
    return { folders: folders.filter(isHere).toSorted(), maps: maps.filter(({ path }) => isHere(path)).toSorted((a, b) => b.modified - a.modified) };
  }

  function sheetAt(sheets: Sheet[], number: number): number {
    if (number > sheets.length) throw new AgentError(`The map has only ${counted(sheets.length, 'sheet')}.`);
    return number - 1;
  }

  function described(path: string, version: string, sheets: Sheet[], sheetIndex: number, options: { key?: string; after?: string } = {}): string {
    const title = (index: number) => shortened(sheetTitle(sheets[index]!, index));
    const others = sheets.flatMap((_, i) => (i === sheetIndex ? [] : [`${i + 1} ${title(i)}`]));
    const more = others.length > 20 ? ` and ${others.length - 20} more` : '';
    const head = `map: ${quoted(path)}   version: ${version}   sheet: ${sheetIndex + 1} of ${sheets.length} ${title(sheetIndex)}${others.length > 0 ? `   other sheets: ${others.slice(0, 20).join(', ')}${more}` : ''}\n`;
    return head + outlineOf({ sheets, entries: {} }, sheetIndex, { ...options, timeZone, limit: MAX_ANSWER - head.length });
  }

  return {
    async list({ folder }: Input<'list_maps'>): Promise<string> {
      const { folders, maps } = await listed(folder);
      const time = new Intl.DateTimeFormat('sv', { dateStyle: 'short', timeStyle: 'short' }); // 2027-03-15 09:30
      const lines = maps.map(({ path, size, modified }) => `${quoted(path)}   ${Math.ceil(size / 1024).toLocaleString('en-US')} KB   changed ${time.format(modified)}`);
      return [
        maps.length === 0 ? 'There are no maps here.' : `${counted(maps.length, 'map')}, newest first, times in ${timeZone}:`,
        ...withinLimit(lines, 'maps. Ask for one folder to see them'),
        ...(folders.length > 0 ? [`Folders: ${withinLimit(folders.map(quoted), 'folders', MAX_ANSWER / 8).join(', ')}`] : []),
      ].join('\n');
    },

    async search({ text, folder }: Input<'search_maps'>): Promise<string> {
      const wanted = comparable(text.trim());
      if (wanted === '') throw new AgentError('There has to be a text to look for.');
      const { maps } = await listed(folder);
      const [found, skipped] = [[] as string[], [] as string[]];
      for (const { path } of maps) if (comparable(path.slice(path.lastIndexOf('/') + 1).replace(/\.xmind$/i, '')).includes(wanted)) found.push(`${quoted(path)}, the name of the map`);
      for (const { path } of maps) {
        if (found.length > MOST_FOUND) break;
        try {
          const sheets = openSheets((await store.read(path)).bytes);
          for (const { sheetIndex, name, title, above, where } of findText({ sheets, entries: {} }, text)) {
            const beneath = above.length === 0 ? '' : `, beneath ${above.length > 4 ? '… > ' : ''}${above.slice(-4).map(shortened).join(' > ')}`;
            found.push(`${quoted(path)}, sheet ${sheetIndex + 1}: [${name}] ${shortened(title)}${where === 'title' ? '' : ` in its ${where}`}${beneath}`);
          }
        } catch (error) {
          if (error instanceof StoreError && error.code === 'missing') continue; // gone since it was listed
          if (!(error instanceof XmindError)) console.error(`/mcp search_maps ${path}`, error);
          skipped.push(quoted(path));
        }
      }
      return [
        ...(found.length === 0 ? ['Nothing found.'] : withinLimit(found.slice(0, MOST_FOUND), 'places')),
        ...(found.length > MOST_FOUND ? ['There are more places. Look for a longer text, or in one folder.'] : []),
        ...(skipped.length > 0 ? [`Maps that could not be opened: ${withinLimit(skipped, 'maps', MAX_ANSWER / 8).join(', ')}`] : []),
      ].join('\n');
    },

    async read({ path: wanted, sheet, topic, after }: Input<'read_map'>): Promise<string> {
      const path = mapPath(wanted);
      return withMap(path, async () => {
        const { bytes, version } = await store.read(path);
        const sheets = openSheets(bytes);
        let sheetIndex = sheetAt(sheets, sheet ?? 1);
        const names = namesIn({ sheets, entries: {} }, sheetIndex);
        const find = (name: string): string => {
          const place = names.placeOf(name);
          if (!place) throw new AgentError(`There is no topic ${quoted(name)} in this map, or more than one has this id.`);
          if (place.sheetIndex !== sheetIndex && sheet !== undefined) throw new AgentError(`The topic ${quoted(name)} is on sheet ${place.sheetIndex + 1}.`);
          sheetIndex = place.sheetIndex; // ids are found on every sheet, so nobody has to say which
          return place.key;
        };
        const options = { ...(topic !== undefined && { key: find(topic) }), ...(after !== undefined && { after: find(after) }) };
        return described(path, version, sheets, sheetIndex, options);
      });
    },

    async create({ path: wanted, title, topics, layout, theme }: Input<'create_map'>): Promise<string> {
      const path = mapPath(wanted);
      const workbook = createWorkbook({ title, topics, ...(layout && { layout }), ...(theme !== undefined && { theme }) });
      const folder = path.slice(0, Math.max(0, path.lastIndexOf('/')));
      const { folders } = await store.list();
      if (folder !== '' && !folders.includes(folder)) throw noFolder(folder, folders);
      const made = await withMap(path, () => store.create(path, saveXmind(workbook)));
      return described(made.path, made.version, workbook.sheets, 0);
    },

    async change({ path: wanted, version, sheet = 1, changes }: Input<'change_map'>): Promise<string> {
      const path = mapPath(wanted);
      const { version: next, result } = await withMap(path, () =>
        store.change(path, version, bytes => {
          const workbook = openXmind(bytes);
          const result = applyChanges(workbook, sheetAt(workbook.sheets, sheet), changes);
          return { bytes: result.workbook === workbook ? bytes : saveXmind(result.workbook), result };
        }),
      );
      if (next === version) return `Nothing had to be changed.   version: ${next}`;
      const { added, alsoGone, isRenamed } = result;
      return [
        // Without the version, nothing can be changed by names that mean other topics now.
        isRenamed ? 'Done. Topics named by position, such as "r.0", have other names now. Read the map again before you change more.' : `Done.   version: ${next}`,
        ...(added.length > 0 ? ['Added:', ...withinLimit(added.map(({ name, title }) => `[${name}] ${shortened(title)}`), 'topics. Read the map to see them')] : []),
        ...(alsoGone.length > 0 ? [`These went along: ${withinLimit(alsoGone, 'things', MAX_ANSWER / 8).join(', ')}`] : []),
      ].join('\n');
    },
  };
}

const trimmed = (path: string) => path.trim().replace(/^\/+|\/+$/g, '');
function mapPath(wanted: string): string {
  const path = wanted.trim();
  return isMapName(path) ? path : `${path}.xmind`;
}

function noFolder(folder: string, folders: string[]): AgentError {
  const there = folders.length === 0 ? 'There are no folders yet.' : `There are ${withinLimit(folders.toSorted().map(quoted), 'folders', MAX_ANSWER / 8).join(', ')}.`;
  return new AgentError(`There is no folder ${quoted(folder)}. ${there} Agents cannot make folders.`);
}

const shortened = (text: string) => (text.length > 100 ? `${quoted(text.slice(0, 100).toWellFormed())}…` : quoted(text));

/** As many as fit into an answer, with a last one that says how many are missing. */
function withinLimit(lines: string[], what: string, limit = MAX_ANSWER * 0.8): string[] {
  let length = 0;
  const end = lines.findIndex(line => (length += line.length + 2) > limit);
  return end === -1 ? lines : [...lines.slice(0, end), `and ${(lines.length - end).toLocaleString('en-US')} more ${what}`];
}
