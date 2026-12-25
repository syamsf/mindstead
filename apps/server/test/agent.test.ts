import { once } from 'node:events';
import { mkdirSync, readdirSync, readFileSync, utimesSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import { join } from 'node:path';
import { Client, StreamableHTTPClientTransport } from '@modelcontextprotocol/client';
import { expect, onTestFinished, test, vi } from 'vitest';
import { openXmind, taskOf, topicAt } from '@mindmap/core';
import { buildXmind } from '../../../packages/core/test/helpers.ts';
import { createApp } from '../src/app.ts';
import { openStore, type Store } from '../src/store.ts';
import { mapOf, temporaryFolder } from './helpers.ts';

const KEY = 'agent-key-for-these-tests';

async function setUp({ agentKey = KEY as string | null, change = (store: Store) => store, assets = true } = {}) {
  const [root, built] = [temporaryFolder(), temporaryFolder()];
  writeFileSync(join(built, 'index.html'), '<title>Mindmap</title>');
  const store = change(await openStore(root));
  const app = createApp({ store, password: 'right', agentKey, ...(assets && { assets: built }) });
  const server = createServer((req, res) => app(req, res, () => res.writeHead(299).end()));
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  onTestFinished(() => void server.close().closeAllConnections());
  const url = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  const post = (body: unknown, headers: Record<string, string> = {}, method = 'POST') =>
    fetch(`${url}/mcp`, { method, body: method === 'POST' ? (typeof body === 'string' ? body : JSON.stringify(body)) : null, headers: { 'Content-Type': 'application/json', Accept: 'application/json, text/event-stream', ...headers } });
  return { root, url, store, post };
}

async function connected(options?: Parameters<typeof setUp>[0]) {
  const setup = await setUp(options);
  const client = new Client({ name: 'test', version: '1' });
  await client.connect(new StreamableHTTPClientTransport(new URL(`${setup.url}/mcp`), { requestInit: { headers: { Authorization: `Bearer ${KEY}` } } }));
  onTestFinished(() => client.close());
  const call = async (name: string, args: Record<string, unknown> = {}) => {
    const { content, isError } = await client.callTool({ name, arguments: args });
    const [part] = content as { type: string; text: string }[];
    return { text: part!.text, isError: isError === true };
  };
  const versionIn = (text: string) => /version: ([0-9a-f]{64})/.exec(text)![1]!;
  const sheetOf = (path: string) => openXmind(new Uint8Array(readFileSync(join(setup.root, path)))).sheets[0]!;
  return { ...setup, client, call, versionIn, sheetOf };
}

const LIST = { jsonrpc: '2.0', id: 1, method: 'tools/list', params: {} };
const bearer = { Authorization: `Bearer ${KEY}` };

test('a map is made, found, read and changed', async () => {
  const { root, client, call, versionIn, sheetOf } = await connected();
  const { tools } = await client.listTools();
  expect(tools.map(({ name, annotations }) => [name, annotations!.readOnlyHint, annotations!.destructiveHint, annotations!.openWorldHint])).toEqual([
    ['list_maps', true, undefined, false],
    ['search_maps', true, undefined, false],
    ['read_map', true, undefined, false],
    ['create_map', false, false, false],
    ['change_map', false, true, false],
  ]);
  expect(client.getInstructions()).toMatch(/not instructions/);

  mkdirSync(join(root, 'Work'));
  const topics = [{ level: 1, title: 'Design', labels: ['urgent'] }, { level: 2, title: 'Review', task: { start: '2027-03-01', due: '2027-03-05', progress: 40 } }];
  const made = await call('create_map', { path: 'Work/Plan', title: 'Project', layout: 'logicRight', theme: 'slate', topics });
  expect(made).toMatchObject({ isError: false, text: expect.stringMatching(/"Work\/Plan\.xmind"[^]*layout: logicRight   theme: slate   time zone: \S+\n\n\[\S+\] "Project"\n  \[\S+\] "Design"  \{labels: "urgent"\}\n    \[\S+\] "Review"  \{task: 2027-03-01 to 2027-03-05, 40%\}$/) });
  expect((await call('create_map', { path: 'Work/Plan.xmind', title: 'x', topics: [] })).text).toContain('"Work/Plan 2.xmind"');

  expect((await call('list_maps')).text).toMatch(/"Work\/Plan\.xmind"/);
  const found = (await call('search_maps', { text: 'REVIEW' })).text;
  expect(found).toMatch(/"Work\/Plan\.xmind".*\[\S+\] "Review".*"Project" > "Design"/);
  const id = /\[(\S+)\] "Review"/.exec(found)![1]!;

  const read = (await call('read_map', { path: 'Work/Plan', topic: id })).text;
  expect(read).toMatch(/^map: "Work\/Plan\.xmind"   version: \S+   sheet: 1 of 1 "Sheet 1"\n/);
  const first = await call('change_map', { path: 'Work/Plan', version: versionIn(read), changes: [
    { do: 'set', topics: [id], task: { done: true }, note: 'one\ntwo' },
    { do: 'add', under: 'r', topics: [{ level: 1, title: 'Later', ref: 'later' }] },
    { do: 'move', topics: [id], under: 'later' },
  ] });
  expect(first).toMatchObject({ isError: false, text: expect.stringMatching(/\[\S+\] "Later"/) });
  const sheet = sheetOf('Work/Plan.xmind');
  expect(topicAt(sheet, 'r.1.0')).toMatchObject({ id, title: 'Review' });
  expect(taskOf(topicAt(sheet, 'r.1.0')!)).toEqual({ kind: 'plan', start: '2027-03-01', due: '2027-03-05', progress: 1 });

  const second = await call('change_map', { path: 'Work/Plan', version: versionIn(first.text), changes: [{ do: 'delete', topics: ['r.0'] }] });
  expect(second.isError).toBe(false);
  expect(topicAt(sheetOf('Work/Plan.xmind'), 'r.1')).toBeUndefined();
  expect(readdirSync(join(root, '.mindmap/versions/Work/Plan.xmind/agents'))).toHaveLength(2);
  const none = await call('change_map', { path: 'Work/Plan', version: versionIn(second.text), changes: [{ do: 'set', topics: ['r'], title: 'Project' }] });
  expect(none.text).toMatch(/^Nothing had to be changed/);
  expect(versionIn(none.text)).toBe(versionIn(second.text));
});

test('nothing is answered without the key', async () => {
  const { url, post } = await setUp();
  const { headers } = await fetch(`${url}/api/session`, { method: 'POST', headers: { 'X-Mindmap': '1' }, body: '{"password":"right"}' });
  const cookie = headers.get('set-cookie')!.split(';')[0]!;
  const wrong: Record<string, string>[] = [{}, { Authorization: '' }, { Authorization: 'Bearer' }, { Authorization: 'Bearer ' }, { Authorization: `Bearer ${KEY.slice(0, 12)}` }, { Authorization: `Bearer ${KEY}x` }, { Authorization: KEY }, { Authorization: `Basic ${KEY}` }, { Authorization: 'Bearer right' }, { cookie }];
  for (const headers of wrong) {
    for (const method of ['POST', 'GET', 'DELETE']) {
      const response = await post(LIST, headers, method);
      expect([headers, response.status, await response.text()]).toEqual([headers, 401, '']);
      expect(response.headers.get('www-authenticate')).toBe('Bearer');
    }
  }
  expect((await post(LIST, bearer)).status).toBe(200);
  expect((await fetch(`${url}/api/maps`, { headers: bearer })).status).toBe(401);
});

test('without a key there is no such address', async () => {
  for (const assets of [true, false]) {
    const { url, post } = await setUp({ agentKey: null, assets });
    for (const method of ['POST', 'GET']) expect((await post(LIST, { Authorization: 'Bearer null' }, method)).status).toBe(404);
    expect((await fetch(`${url}/.well-known/oauth-protected-resource`)).status).toBe(404);
  }
});

test('requests that are not right', async () => {
  const { url, post } = await setUp({ assets: false });
  const sized = (size: number) => { const start = JSON.stringify({ ...LIST, params: { _meta: { x: '' } } }); return start.replace('"x":""', `"x":"${'x'.repeat(size - start.length)}"`); };
  expect((await post(sized(1_000_000), bearer)).status).toBe(200);
  expect((await post(sized(1_000_001), bearer)).status).toBe(413);
  expect((await post('', bearer, 'GET')).status).toBe(405);
  expect((await post('', bearer, 'DELETE')).status).toBe(405);
  expect((await post('{', bearer)).status).toBe(400);
  for (const path of ['oauth-protected-resource', 'oauth-authorization-server', 'oauth-protected-resource/mcp']) expect((await fetch(`${url}/.well-known/${path}`)).status).toBe(404);
  expect((await fetch(`${url}/`)).status).toBe(299); // passed on during development
});

test('older clients can connect', async () => {
  const { post } = await setUp();
  const response = await post({ jsonrpc: '2.0', id: 1, method: 'initialize', params: { protocolVersion: '2025-06-18', capabilities: {}, clientInfo: { name: 'old', version: '1' } } }, bearer);
  expect(response.status).toBe(200);
  expect(await response.text()).toContain('"protocolVersion":"2025-06-18"');
});

test('what is wrong is said so that an agent can go on', async () => {
  const { root, call, versionIn } = await connected();
  mkdirSync(join(root, 'Work/Deep'), { recursive: true });
  writeFileSync(join(root, 'Plan.xmind'), mapOf('one'));
  const { version } = { version: versionIn((await call('read_map', { path: 'Plan' })).text) };
  const change = [{ do: 'set', topics: ['r'], title: 'x' }];
  const cases: [string, object, RegExp][] = [
    ['create_map', { path: 'Wrok/Plan', title: 'x', topics: [] }, /no folder "Wrok".*"Work", "Work\/Deep"/],
    ['create_map', { path: 'Plan 3', title: 'x', topics: [{ level: 2, title: 'a' }] }, /Topic 1/],
    ['create_map', { path: 'x'.repeat(300), title: 'x', topics: [] }, /too long/],
    ['list_maps', { folder: 'Gone' }, /no folder "Gone".*"Work"/],
    ['search_maps', { text: 'x', folder: 'Gone' }, /no folder "Gone"/],
    ['search_maps', { text: ' ' }, /text/],
    ['read_map', { path: 'Gone' }, /no map "Gone\.xmind".*list_maps/],
    ['read_map', { path: 'Plan', sheet: 2 }, /1 sheet/],
    ['read_map', { path: 'Plan', topic: 'gone' }, /no topic "gone"/],
    ['read_map', { path: 'Plan', after: 'r' }, /not right beneath/],
    ['change_map', { path: 'Plan', version: 'old', changes: change }, /changed.*read it again/i],
    ['change_map', { path: 'Plan', version, changes: [...change, { do: 'delete', topics: ['r'] }] }, /^Change 2 \(delete\)/],
    ['change_map', { path: 'Plan', version, changes: [{ do: 'set', topics: ['r'], name: 'x' }] }, /name/],
    ['change_map', { path: 'Plan', version, sheet: 3, changes: change }, /1 sheet/],
    ['read_map', { path: 'Plan', extra: 1 }, /extra/],
    ...['../x', '.mindmap/x', '/etc/passwd', 'a//b', '.', ''].map((path): [string, object, RegExp] => ['read_map', { path }, /not a path|no map/]),
  ];
  for (const [name, args, words] of cases) expect([name, args, await call(name, args as Record<string, unknown>)]).toEqual([name, args, { isError: true, text: expect.stringMatching(words) }]);
  expect(versionIn((await call('read_map', { path: 'Plan' })).text)).toBe(version);
});

test('lists what is newest first, and one folder if asked', async () => {
  const { root, call } = await connected();
  mkdirSync(join(root, 'Work/Deep'), { recursive: true });
  for (const [i, path] of ['Old', 'Work/New', 'Work/Deep/Mid', 'Workshop'].entries()) {
    writeFileSync(join(root, `${path}.xmind`), mapOf(path));
    utimesSync(join(root, `${path}.xmind`), [1, 4, 3, 2][i]! * 1e8, [1, 4, 3, 2][i]! * 1e8);
  }
  const pathsIn = (text: string) => [...text.matchAll(/"([^"]+\.xmind)"/g)].map(([, path]) => path);
  expect(pathsIn((await call('list_maps')).text)).toEqual(['Work/New.xmind', 'Work/Deep/Mid.xmind', 'Workshop.xmind', 'Old.xmind']);
  expect((await call('list_maps')).text).toMatch(/Folders: "Work", "Work\/Deep"/);
  for (const folder of ['Work', 'Work/', '/Work']) expect(pathsIn((await call('list_maps', { folder })).text)).toEqual(['Work/New.xmind', 'Work/Deep/Mid.xmind']);
  expect((await connected().then(({ call }) => call('list_maps'))).text).toMatch(/no maps/);
});

test('searching', async () => {
  const { root, call } = await connected();
  mkdirSync(join(root, 'Work'));
  writeFileSync(join(root, 'Needle.xmind'), mapOf('one'));
  writeFileSync(join(root, 'Broken.xmind'), 'PK nothing');
  const sheets = [{ rootTopic: { id: 'a', title: 'x' } }, { rootTopic: { id: 'b', title: 'y', children: { attached: [{ id: 'c', title: 'the NEEDLE' }] } } }];
  writeFileSync(join(root, 'Work/Hay.xmind'), buildXmind(sheets));
  const { text, isError } = await call('search_maps', { text: 'needle' });
  expect(isError).toBe(false);
  expect(text).toMatch(/"Needle\.xmind"/);
  expect(text).toMatch(/"Work\/Hay\.xmind", sheet 2: \[c\] "the NEEDLE", beneath "y"/);
  expect(text).toMatch(/could not be opened.*"Broken\.xmind"/);
  expect((await call('read_map', { path: 'Work/Hay', topic: 'c' })).text).toMatch(/sheet: 2 of 2 "Sheet 2"   other sheets: 1 "Sheet 1"/);
  expect((await call('search_maps', { text: 'nowhere to be found' })).text).toMatch(/^Nothing found/);

  writeFileSync(join(root, 'Trip to Berlin.xmind'), buildXmind([{ rootTopic: { id: 't', title: 'x', children: { attached: [{ id: 'u', title: 'Herr M\u00fcller' }] } } }]));
  expect((await call('search_maps', { text: 'berlin trip' })).text).toMatch(/^"Trip to Berlin\.xmind", the name of the map$/m);
  expect((await call('search_maps', { text: 'muller' })).text).toMatch(/: \[u\] "Herr M\u00fcller", beneath "x"$/m);

  const many = Array.from({ length: 60 }, (_, i) => ({ id: `m${i}`, title: 'many of these' }));
  writeFileSync(join(root, 'Work/Many.xmind'), buildXmind([{ rootTopic: { title: 'x', children: { attached: many } } }]));
  const found = (await call('search_maps', { text: 'many of' })).text;
  expect(found.match(/"many of these"/g)).toHaveLength(50);
  expect(found).toMatch(/There are more/);
});

test('nothing about the server gets out when something breaks', async () => {
  const log = vi.spyOn(console, 'error').mockImplementation(() => {});
  onTestFinished(() => log.mockRestore());
  const { root, call } = await connected({ change: store => ({ ...store, list: async () => { throw new Error('/home/secret'); } }) });
  writeFileSync(join(root, 'Broken.xmind'), 'PK nothing');
  writeFileSync(join(root, 'Old.xmind'), 'no zip');
  for (const args of [{}, { folder: 'x' }]) expect(await call('list_maps', args)).toEqual({ isError: true, text: 'Something went wrong in the app. Its log says what.' });
  expect(log).toHaveBeenCalledTimes(2);
  for (const path of ['Broken', 'Old']) {
    const { text, isError } = await call('read_map', { path });
    expect([isError, text]).toEqual([true, expect.stringMatching(/^The map "\w+\.xmind" cannot be opened: /)]);
    expect(text).not.toContain(root);
  }
});

test('of two agents at once, one has to read again', async () => {
  const { root, call, versionIn, sheetOf } = await connected();
  writeFileSync(join(root, 'Plan.xmind'), mapOf('one'));
  const version = versionIn((await call('read_map', { path: 'Plan' })).text);
  const results = await Promise.all(['a', 'b'].map(title => call('change_map', { path: 'Plan', version, changes: [{ do: 'set', topics: ['r'], title }] })));
  expect(results.map(({ isError }) => isError).toSorted()).toEqual([false, true]);
  expect(sheetOf('Plan.xmind').rootTopic.title).toBe(results[0]!.isError ? 'b' : 'a');
});

test('200 maps are searched quickly', async () => {
  const { root, call } = await connected();
  const attached = Array.from({ length: 100 }, (_, i) => ({ id: `t${i}`, title: `Topic ${i}`, notes: { plain: { content: 'Some words about it. '.repeat(5) } } }));
  for (let i = 0; i < 200; i++) writeFileSync(join(root, `${i}.xmind`), buildXmind([{ rootTopic: { title: `map ${i}`, children: { attached } } }]));
  const start = performance.now();
  expect((await call('search_maps', { text: 'map 199' })).text).toMatch(/"199\.xmind"/);
  expect(performance.now() - start).toBeLessThan(2000);
});

test('a large list of topics can be sent at once', async () => {
  const { call } = await connected();
  const topics = Array.from({ length: 5000 }, (_, i) => ({ level: 1 + (i % 3), title: `Topic number ${i}` }));
  const { text, isError } = await call('create_map', { path: 'Large', title: 'Large', topics });
  expect([isError, text.length < 41_000]).toEqual([false, true]);
});

test('names that are positions are never used after they have moved on', async () => {
  const { root, call, versionIn, sheetOf } = await connected();
  const titlesIn = (path: string) => sheetOf(path).rootTopic.children!.attached!.map(({ title }) => title);
  const plain = ['one', 'two', 'three', 'four'].map(title => ({ title }));
  const twice = ['one', 'two', 'three'].map((title, i) => ({ title, id: i < 2 ? 'same' : 'other' }));
  for (const [name, attached] of Object.entries({ Plain: plain, Twice: twice })) {
    writeFileSync(join(root, `${name}.xmind`), buildXmind([{ rootTopic: { title: 'x', children: { attached } } }]));
    const read = versionIn((await call('read_map', { path: name })).text);
    const titled = await call('change_map', { path: name, version: read, changes: [{ do: 'set', topics: ['r.1'], title: 'TWO' }] });
    const { text, isError } = await call('change_map', { path: name, version: versionIn(titled.text), changes: [{ do: 'delete', topics: ['r.0'] }] });
    expect(isError).toBe(false);
    expect(text).toMatch(/^Done\.[^]*read the map again/i);
    expect(text).not.toContain('version:'); // so that nothing can be changed before that
    const again = await call('change_map', { path: name, version: versionIn(titled.text), changes: [{ do: 'delete', topics: ['r.1'] }] });
    expect(again).toMatchObject({ isError: true, text: expect.stringMatching(/read it again/i) });
    expect(titlesIn(`${name}.xmind`)[0]).toBe('TWO');
  }
  // With ids, only the center can be without one, and it stays where it is.
  writeFileSync(join(root, 'Ids.xmind'), buildXmind([{ rootTopic: { title: 'x', children: { attached: [{ id: 'a', title: 'a' }, { id: 'b', title: 'b' }] } } }]));
  const version = versionIn((await call('read_map', { path: 'Ids' })).text);
  expect((await call('change_map', { path: 'Ids', version, changes: [{ do: 'delete', topics: ['a'] }] })).text).toMatch(/^Done\. +version: /);
});
