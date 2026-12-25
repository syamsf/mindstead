import { spawn } from 'node:child_process';
import { createHash } from 'node:crypto';
import { once } from 'node:events';
import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { createServer, request as rawRequest } from 'node:http';
import { connect, type AddressInfo } from 'node:net';
import { join } from 'node:path';
import { expect, onTestFinished, test } from 'vitest';
import { openXmind, updateOf, type Topic } from '@mindmap/core';
import { buildXmind, fixture } from '../../../packages/core/test/helpers.ts';
import { createApp } from '../src/app.ts';
import type { DueTask } from '../src/library.ts';
import { openStore } from '../src/store.ts';
import { mapOf, temporaryFolder } from './helpers.ts';

async function setUp() {
  const [root, assets] = [temporaryFolder(), temporaryFolder()];
  mkdirSync(join(assets, 'assets'));
  writeFileSync(join(assets, 'index.html'), '<title>Mindmap</title>');
  writeFileSync(join(assets, 'assets/app-1.js'), 'let a;'.repeat(500));
  writeFileSync(join(assets, 'manifest.webmanifest'), '{}');
  writeFileSync(join(root, 'Plan.xmind'), mapOf('one'));
  const clock = { now: new Date() };
  const now = () => clock.now;
  const store = await openStore(root, now);
  const start = async (password = 'right') => {
    const server = createServer(createApp({ store, password, assets, now }));
    server.listen(0, '127.0.0.1');
    await once(server, 'listening');
    onTestFinished(() => void server.close().closeAllConnections());
    return (server.address() as AddressInfo).port;
  };
  const port = await start();
  const url = `http://127.0.0.1:${port}`;
  let cookie = '';
  const call = (method: string, path: string, body?: RequestInit['body'] | object, headers: Record<string, string> = {}, base = url) =>
    fetch(base + path, {
      method,
      body: body && body.constructor === Object ? JSON.stringify(body) : ((body ?? null) as RequestInit['body']),
      headers: { ...(cookie && { cookie }), ...(method !== 'GET' && { 'X-Mindmap': '1' }), ...headers },
    });
  const signIn = async (password = 'right') => {
    const response = await call('POST', '/api/session', { password });
    cookie = response.headers.get('set-cookie')?.split(';')[0] ?? cookie;
    return response;
  };
  return { root, clock, port, url, call, signIn, start, setCookie: (value: string) => (cookie = value), getCookie: () => cookie };
}
const at = (path: string) => `/api/map?path=${encodeURIComponent(path)}`;
const blob = (title: string) => new Blob([new Uint8Array(mapOf(title))]);

const CHANGES: [string, string, object | null][] = [
  ['PUT', at('Plan.xmind'), null],
  ['PATCH', at('Plan.xmind'), null],
  ['POST', at('New.xmind'), null],
  ['DELETE', at('Plan.xmind'), null],
  ['POST', '/api/duplicate', { path: 'Plan.xmind' }],
  ['POST', '/api/folder', { path: 'Work' }],
  ['POST', '/api/move', { from: 'Plan.xmind', to: 'x.xmind' }],
  ['POST', '/api/task', { path: 'Plan.xmind' }],
  ['POST', '/api/restore', { path: 'Plan.xmind', name: 'x', version: 'x' }],
  ['POST', '/api/version-copy', { path: 'Plan.xmind', name: 'x', to: 'x.xmind' }],
  ['POST', '/api/trash/restore', { name: 'x' }],
  ['POST', '/api/trash/delete', { names: ['x'] }],
];

test('nothing is answered without the password', async () => {
  const { call, signIn, setCookie, getCookie, clock, root, start } = await setUp();
  const refused = async () => {
    for (const [method, path, body] of [...CHANGES, ['GET', '/api/maps', null], ['GET', at('Plan.xmind'), null], ['HEAD', at('Plan.xmind'), null], ['GET', '/api/thumbnail?path=Plan.xmind', null], ['GET', '/api/tasks', null], ['GET', '/api/versions?path=Plan.xmind', null], ['GET', '/api/version?path=Plan.xmind&name=x', null], ['GET', '/api/trash', null], ['GET', '/api/x', null]] as const) {
      expect((await call(method, path, body)).status, `${method} ${path}`).toBe(401);
    }
  };
  await refused();
  setCookie('mindmap_session=1.2');
  await refused();
  expect((await signIn('wrong')).status).toBe(401);
  await refused();
  expect((await call('GET', '/api/health')).status).toBe(204);

  expect((await signIn()).status).toBe(204);
  expect((await call('GET', '/api/maps')).status).toBe(200);
  const other = `http://127.0.0.1:${await start('changed')}`;
  expect((await call('GET', '/api/maps', null, {}, other)).status).toBe(401);
  const again = `http://127.0.0.1:${await start()}`;
  expect((await call('GET', '/api/maps', null, { cookie: `other=1; ${getCookie()}; more=2` }, again)).status).toBe(200);
  clock.now = new Date(clock.now.getTime() + 91 * 86_400_000);
  await refused();
  expect(readdirSync(root).sort()).toEqual(['.mindmap', 'Plan.xmind']);
});

test('the cookie is safe, renewed after a day, and removed on sign-out', async () => {
  const { call, signIn, clock } = await setUp();
  const first = (await signIn()).headers.get('set-cookie')!;
  expect(first).toMatch(/^mindmap_session=\d+\.[0-9a-f]{64}; HttpOnly; SameSite=Strict; Path=\/; Max-Age=7776000$/);
  const secure = await call('POST', '/api/session', { password: 'right' }, { 'X-Forwarded-Proto': 'https' });
  expect(secure.headers.get('set-cookie')).toMatch(/; Secure$/);
  expect((await call('GET', '/api/maps')).headers.get('set-cookie')).toBeNull();
  clock.now = new Date(clock.now.getTime() + 2 * 86_400_000);
  expect((await call('GET', '/api/maps')).headers.get('set-cookie')).toMatch(/^mindmap_session=\d/);
  const out = await call('DELETE', '/api/session');
  expect([out.status, out.headers.get('set-cookie')]).toEqual([204, expect.stringMatching(/^mindmap_session=; .*Max-Age=0/)]);
});

test('too many wrong passwords have to wait', async () => {
  const { signIn } = await setUp();
  for (let i = 0; i < 5; i++) expect((await signIn('wrong')).status).toBe(401);
  const response = await signIn();
  expect([response.status, response.headers.get('retry-after'), await response.json()]).toEqual([429, '1', { code: 'wait' }]);
});

test('other sites cannot change anything', async () => {
  const { call, signIn, root, getCookie, url } = await setUp();
  await signIn();
  for (const [method, path, body] of [...CHANGES, ['POST', '/api/session', { password: 'right' }], ['DELETE', '/api/session', null]] as const) {
    const response = await fetch(url + path, { method, headers: { cookie: getCookie() }, ...(body && { body: JSON.stringify(body) }) });
    expect(response.status, `${method} ${path}`).toBe(403);
  }
  expect(readdirSync(root).sort()).toEqual(['.mindmap', 'Plan.xmind']);
  const preflight = await call('OPTIONS', '/api/maps', null, { origin: 'http://evil.test' });
  expect(preflight.headers.get('access-control-allow-origin')).toBeNull();
});

test.each(['Plan.xmind', 'v1.2 100% #1? a+b&c.xmind', 'Cafe\u0301 🚀.xmind'])('works with maps called %s', async name => {
  const { call, signIn, root } = await setUp();
  await signIn();
  writeFileSync(join(root, name), mapOf('one'));

  const got = await call('GET', at(name));
  expect(new Uint8Array(await got.arrayBuffer())).toEqual(mapOf('one'));
  expect(got.headers.get('content-type')).toBe('application/octet-stream');
  const disposition = got.headers.get('content-disposition')!;
  expect(decodeURIComponent(/^attachment; filename\*=UTF-8''([\w%.~!-]+)$/.exec(disposition)![1]!)).toBe(name);
  const version = got.headers.get('x-map-version')!;
  const head = await call('HEAD', at(name));
  expect([head.status, head.headers.get('x-map-version')]).toEqual([200, version]);

  expect((await call('PUT', at(name), blob('two'))).status).toBe(428);
  const saved = await call('PUT', at(name), blob('two'), { 'X-Map-Version': version });
  expect(saved.status).toBe(200);
  const next = ((await saved.json()) as { version: string }).version;
  expect((await call('HEAD', at(name))).headers.get('x-map-version')).toBe(next);
  const late = await call('PUT', at(name), blob('three'), { 'X-Map-Version': version });
  expect([late.status, await late.json()]).toEqual([412, { code: 'conflict' }]);
  expect(readFileSync(join(root, name))).toEqual(Buffer.from(mapOf('two')));

  const { maps } = (await (await call('GET', '/api/maps')).json()) as { maps: { path: string }[] };
  expect(maps.map(map => map.path)).toContain(name);
  const picture = await call('GET', `/api/thumbnail?path=${encodeURIComponent(name)}&v=1`);
  expect(picture.headers.get('content-type')).toBe('image/svg+xml');
  expect(picture.headers.get('cache-control')).toBe('private, max-age=31536000, immutable');
  expect(await picture.text()).toContain('>two</tspan>');

  expect(await (await call('POST', at(name), blob('new'))).json()).toMatchObject({ path: name.replace('.xmind', ' 2.xmind') });
  expect(await (await call('POST', '/api/duplicate', { path: name })).json()).toEqual({ path: name.replace('.xmind', ' copy.xmind') });
  expect((await call('POST', '/api/folder', { path: 'Work' })).status).toBe(204);
  expect((await call('POST', '/api/move', { from: name, to: `Work/${name}` })).status).toBe(204);
  expect((await call('DELETE', at(`Work/${name}`))).status).toBe(204);
  expect((await call('DELETE', at('Work'))).status).toBe(204);
  expect(readdirSync(root)).not.toContain('Work');
});

test('takes updates under the same rules as whole files', async () => {
  const { call, signIn, root } = await setUp();
  await signIn();
  writeFileSync(join(root, 'Plan.xmind'), fixture('xmind-2026'));
  const version = (await call('HEAD', at('Plan.xmind'))).headers.get('x-map-version')!;
  const saved = openXmind(fixture('xmind-2026'));
  const next = { ...saved, sheets: [{ rootTopic: { title: 'new' } }] };
  const update = new Blob([updateOf(next, saved)! as Uint8Array<ArrayBuffer>]);
  expect((await call('PATCH', at('Plan.xmind'), update)).status).toBe(428);
  const answer = await call('PATCH', at('Plan.xmind'), update, { 'X-Map-Version': version });
  expect(answer.status).toBe(200);
  const now = (await call('HEAD', at('Plan.xmind'))).headers.get('x-map-version');
  expect(await answer.json()).toEqual({ version: now });
  expect(openXmind(new Uint8Array(readFileSync(join(root, 'Plan.xmind'))))).toEqual(next);
  expect((await call('PATCH', at('Plan.xmind'), update, { 'X-Map-Version': version })).status).toBe(412);
});

test('explains what went wrong', async () => {
  const { call, signIn, root } = await setUp();
  await signIn();
  writeFileSync(join(root, 'old.xmind'), fixture('xmind-8'));
  const answer = async (response: Promise<Response>) => {
    const { status, body } = await response.then(async r => ({ status: r.status, body: (await r.json()) as unknown }));
    return [status, (body as { code: string }).code];
  };
  expect(await answer(call('GET', at('No.xmind')))).toEqual([404, 'missing']);
  expect(await answer(call('GET', '/api/map'))).toEqual([400, 'bad-path']);
  expect(await answer(call('GET', at('../x.xmind')))).toEqual([400, 'bad-path']);
  expect(await answer(call('POST', at('x.xmind'), 'junk'))).toEqual([400, 'not-a-map']);
  expect(await answer(call('GET', '/api/thumbnail?path=old.xmind'))).toEqual([400, 'not-a-map']);
  expect(await answer(call('POST', '/api/move', { from: 'Plan.xmind', to: 'old.xmind' }))).toEqual([409, 'exists']);
  for (const body of ['{', '[]', '{"from":1,"to":{}}', 'null']) expect(await answer(call('POST', '/api/move', body))).toEqual([400, 'bad-request']);
  expect(await answer(call('POST', '/api/session', { password: 5 }))).toEqual([400, 'bad-request']);
  expect(await answer(call('POST', '/api/folder', { path: 'x'.repeat(20_000) }))).toEqual([413, 'too-large']);
  expect(await answer(call('GET', '/api/nothing'))).toEqual([404, 'unknown']);
});

test('a save that is cut off changes nothing', async () => {
  const { call, signIn, port, root, getCookie } = await setUp();
  await signIn();
  const version = (await call('HEAD', at('Plan.xmind'))).headers.get('x-map-version')!;
  const before = readFileSync(join(root, 'Plan.xmind'));
  const bytes = mapOf('two');
  const request = rawRequest({ port, method: 'PUT', path: at('Plan.xmind'), headers: { cookie: getCookie(), 'X-Mindmap': '1', 'X-Map-Version': version, 'Content-Length': bytes.length } });
  request.on('error', () => {});
  request.write(bytes.subarray(0, -10));
  await new Promise(resolve => setTimeout(resolve, 100));
  request.destroy();
  await new Promise(resolve => setTimeout(resolve, 100));
  expect(readFileSync(join(root, 'Plan.xmind'))).toEqual(before);
  expect(readdirSync(root).sort()).toEqual(['.mindmap', 'Plan.xmind']);
});

test('serves the app and nothing else', async () => {
  const { port, call } = await setUp();
  const page = await call('GET', '/map/Work/v1.2%20x');
  expect(await page.text()).toBe('<title>Mindmap</title>');
  expect(page.headers.get('cache-control')).toBe('no-cache');
  expect(page.headers.get('content-security-policy')).toContain("default-src 'self'");
  expect(page.headers.get('x-content-type-options')).toBe('nosniff');
  const script = await call('GET', '/assets/app-1.js');
  expect(script.headers.get('content-type')).toBe('text/javascript; charset=utf-8');
  expect(script.headers.get('cache-control')).toBe('public, max-age=31536000, immutable');
  expect(script.headers.get('content-encoding')).toBe('gzip');
  expect(await script.text()).toBe('let a;'.repeat(500));
  expect((await call('GET', '/assets/gone.js')).status).toBe(404);
  expect((await call('GET', '/manifest.webmanifest')).headers.get('content-type')).toBe('application/manifest+json');
  expect((await call('POST', '/')).status).toBe(404);

  /** Unlike fetch, this sends the path exactly as it is. */
  const raw = (path: string) =>
    new Promise<string>(resolve => {
      const socket = connect(port, '127.0.0.1', () => socket.write(`GET ${path} HTTP/1.1\r\nHost: x\r\nConnection: close\r\n\r\n`));
      let text = '';
      socket.on('data', chunk => (text += chunk)).on('close', () => resolve(text));
    });
  for (const path of ['/api/../../etc/passwd', '/assets/..%2f..%2fpackage.json', '/../package.json', '//etc/passwd', '/%', '/assets/%00', 'http://[/', '*']) {
    const answer = await raw(path);
    expect(answer, path).toMatch(/^HTTP\/1.1 (200|400|401|404) /);
    expect(answer).not.toMatch(/root:|"dependencies"/);
  }
});

test('the other parts of the answer are safe too', async () => {
  const { call, signIn } = await setUp();
  await signIn();
  const picture = await call('GET', '/api/thumbnail?path=Plan.xmind');
  expect(picture.headers.get('content-security-policy')).toBe("default-src 'none'; style-src 'unsafe-inline'");
  const map = await call('GET', at('Plan.xmind'));
  expect(map.headers.get('x-content-type-options')).toBe('nosniff');
  expect(map.headers.get('cache-control')).toBe('no-store');
});

const main = join(import.meta.dirname, '../src/main.ts');
function run(env: Record<string, string>) {
  const child = spawn(process.execPath, [main], { env: { PATH: process.env.PATH, PORT: '0', ...env }, stdio: 'pipe' });
  onTestFinished(() => void child.kill('SIGKILL'));
  let output = '';
  child.stdout.on('data', chunk => (output += chunk));
  child.stderr.on('data', chunk => (output += chunk));
  return { child, output: () => output, exit: once(child, 'exit').then(([code]) => code as number) };
}

test('says why it cannot start', async () => {
  const noPassword = run({ MINDMAP_MAPS: temporaryFolder() });
  expect(await noPassword.exit).toBe(1);
  expect(noPassword.output()).toBe('Set MINDMAP_PASSWORD to the password you want to sign in with.\n');
  const noFolder = run({ MINDMAP_PASSWORD: 'right', MINDMAP_MAPS: '/does/not/exist' });
  expect(await noFolder.exit).toBe(1);
  expect(noFolder.output()).toMatch(/^The maps folder \/does\/not\/exist cannot be used: .*\n$/);
});

test('finishes a running save before it stops', async () => {
  const root = temporaryFolder();
  writeFileSync(join(root, 'Plan.xmind'), mapOf('one'));
  const { child, exit, output } = run({ MINDMAP_PASSWORD: 'right', MINDMAP_MAPS: root });
  await expect.poll(output).toMatch(/port \d+/);
  const port = Number(/port (\d+)/.exec(output())![1]);
  const headers = { 'X-Mindmap': '1' };
  const cookie = (await fetch(`http://127.0.0.1:${port}/api/session`, { method: 'POST', headers, body: '{"password":"right"}' })).headers.get('set-cookie')!.split(';')[0]!;
  const version = (await fetch(`http://127.0.0.1:${port}${at('Plan.xmind')}`, { headers: { cookie } })).headers.get('x-map-version')!;
  const bytes = mapOf('two');
  const request = rawRequest({ port, method: 'PUT', path: at('Plan.xmind'), headers: { ...headers, cookie, 'X-Map-Version': version, 'Content-Length': bytes.length } });
  request.write(bytes.subarray(0, 50));
  await new Promise(resolve => setTimeout(resolve, 100));
  child.kill('SIGTERM');
  await new Promise(resolve => setTimeout(resolve, 200));
  request.end(bytes.subarray(50));
  const [response] = await once(request, 'response');
  expect(response.statusCode).toBe(200);
  response.resume();
  expect(await exit).toBe(0);
  expect(readFileSync(join(root, 'Plan.xmind'))).toEqual(Buffer.from(bytes));
});

test('does not wait for a connection that nothing was sent over, as browsers open them', async () => {
  const { child, exit, output } = run({ MINDMAP_PASSWORD: 'right', MINDMAP_MAPS: temporaryFolder() });
  await expect.poll(output).toMatch(/port \d+/);
  const unused = connect(Number(/port (\d+)/.exec(output())![1]));
  onTestFinished(() => void unused.destroy());
  await once(unused, 'connect');
  await new Promise(resolve => setTimeout(resolve, 100));
  const start = Date.now();
  child.kill('SIGTERM');
  expect(await exit).toBe(0);
  expect(Date.now() - start).toBeLessThan(2000);
}, 15_000);

test('topics are found in all maps', async () => {
  const { root, call, signIn } = await setUp();
  const search = (text: string) => call('GET', `/api/search?text=${encodeURIComponent(text)}`);
  expect((await search('one')).status).toBe(401);
  await signIn();
  const attached = Array.from({ length: 60 }, (_, i) => ({ id: `m${i}`, title: `M\u00fcller & #${i}` }));
  writeFileSync(join(root, 'Many.xmind'), buildXmind([{ rootTopic: { title: 'root', children: { attached } } }]));
  writeFileSync(join(root, 'Broken.xmind'), 'PK nothing');
  const one = await (await search('muller & #59')).json();
  expect(one).toEqual({ found: [expect.objectContaining({ path: 'Many.xmind', name: 'm59', above: ['root'] })], hasMore: false, skipped: ['Broken.xmind'] });
  const many = (await (await search('MULLER')).json()) as { found: unknown[]; hasMore: boolean };
  expect([many.found.length, many.hasMore]).toEqual([50, true]);
  for (const text of ['', ' ']) expect(await (await search(text)).json()).toMatchObject({ found: [], hasMore: false });
});

const DUE = Date.UTC(2027, 2, 14, 17);
const task = (content: object): Topic => ({ extensions: [{ provider: 'org.xmind.ui.task', content }] });
const OFFER = { id: 'offer', title: 'Send the offer', ...task({ due: DUE, progress: 0.4, by: 'me' }) };
const CALL = { title: 'Call', ...task({ status: 'todo' }) };

/** A map with a task that has an id, and one that has none. */
async function withTasks() {
  const all = await setUp();
  const { root, call, signIn } = all;
  const put = (attached: Topic[], other: Topic[] = []) =>
    writeFileSync(join(root, 'Plan.xmind'), buildXmind([{ title: 'S', rootTopic: { title: 'Plan', children: { attached } } }, { title: 'T', rootTopic: { title: 'Two', children: { attached: other } } }]));
  put([OFFER, CALL]);
  await signIn();
  const listed = async (): Promise<DueTask[]> => ((await (await call('GET', '/api/tasks')).json()) as { tasks: DueTask[] }).tasks;
  const tick = async ({ path, version, sheet, name, title, task: from }: DueTask, more: object = {}): Promise<[number, { before: string; version: string }]> => {
    const to = from.due === undefined ? { ...from, status: 'done' } : { ...from, progress: 1 };
    const response = await call('POST', '/api/task', { path, version, sheet, name, title, from, to, ...more });
    return [response.status, (await response.json()) as { before: string; version: string }];
  };
  const now = () => new Uint8Array(readFileSync(join(root, 'Plan.xmind')));
  const topics = (sheet = 0) => openXmind(now()).sheets[sheet]!.rootTopic.children!.attached!;
  return { ...all, put, listed, tick, now, topics };
}

test('tasks are listed and ticked off, and can be taken back', async () => {
  const { root, listed, tick, topics, now } = await withTasks();
  const before = topics();
  const [offer, plumber] = await listed();
  expect([offer, plumber]).toMatchObject([
    { path: 'Plan.xmind', sheet: 1, sheetTitle: 'S', name: 'offer', title: 'Send the offer', above: ['Plan'], task: { due: DUE, progress: 0.4 } },
    { name: 'r.1', title: 'Call', task: { status: 'todo' } },
  ]);
  const [status, { before: old, version }] = await tick(offer!);
  expect([status, old]).toEqual([200, offer!.version]);
  expect(version).toBe(createHash('sha256').update(now()).digest('hex'));
  expect(topics()[0]).toEqual({ ...OFFER, ...task({ due: DUE, progress: 1, by: 'me' }) });
  expect((await listed()).map(({ title }) => title)).toEqual(['Call']);
  expect(readdirSync(join(root, '.mindmap/versions/Plan.xmind'))).toHaveLength(1);
  expect(existsSync(join(root, '.mindmap/versions/Plan.xmind/agents'))).toBe(false);

  // One without an id has only its place, which another change could have given to another topic.
  const kept = now();
  expect(await tick(plumber!)).toEqual([412, { code: 'conflict' }]);
  expect(now()).toEqual(kept);
  expect((await tick({ ...plumber!, version }))[0]).toBe(200);
  expect((await tick(offer!, { from: { due: DUE, progress: 1 }, to: offer!.task }))[0]).toBe(200);
  expect(topics()).toEqual([before[0], { ...CALL, ...task({ status: 'done' }) }]);
});

test('ticking keeps what others changed, and two at once are both saved', async () => {
  const { put, listed, tick, topics } = await withTasks();
  const other = { id: 'other', title: 'Other', ...task({ status: 'todo' }) };
  put([OFFER, other]);
  const [offer, second] = await listed();
  put([{ title: 'new, by an agent' }, other, OFFER]);
  const answers = await Promise.all([tick(offer!), tick(second!)]);
  expect(answers.map(([status]) => status)).toEqual([200, 200]);
  expect(answers[1]![1].before).toBe(answers[0]![1].version);
  expect(topics()).toEqual([{ title: 'new, by an agent' }, { ...other, ...task({ status: 'done' }) }, { ...OFFER, ...task({ due: DUE, progress: 1, by: 'me' }) }]);
});

test('a task that is not what it was is not ticked', async () => {
  const { root, put, listed, tick, now, call } = await withTasks();
  const [offer] = await listed();
  const cases: [string, () => void][] = [
    ['title', () => put([{ ...OFFER, title: 'Send the bill' }])],
    ['date', () => put([{ ...OFFER, ...task({ due: DUE + 1, progress: 0.4 }) }])],
    ['done', () => put([{ ...OFFER, ...task({ due: DUE, progress: 1 }) }])],
    ['no task', () => put([{ id: 'offer', title: 'Send the offer' }])],
    ['gone', () => put([CALL])],
    ['on another sheet', () => put([], [OFFER])],
  ];
  for (const [name, change] of cases) {
    change();
    const before = now();
    expect(await tick(offer!), name).toEqual([412, { code: 'conflict' }]);
    expect(now()).toEqual(before);
  }
  writeFileSync(join(root, 'Plan.xmind'), 'PK nothing');
  expect(await tick(offer!)).toEqual([400, { code: 'not-a-map' }]);
  await call('DELETE', at('Plan.xmind'));
  expect(await tick(offer!)).toEqual([404, { code: 'missing' }]);
});

test('only ticking is possible', async () => {
  const { listed, tick, now, put } = await withTasks();
  const [offer] = await listed();
  const before = now();
  const from = offer!.task;
  const wrong: object[] = [
    { to: { ...from, due: DUE + 1 } },
    { to: { progress: 1 } },
    { to: { ...from, start: 5 } },
    { to: { ...from, progress: 2 } },
    { to: { ...from, progress: -1 } },
    { to: { ...from, progress: '1' } },
    { to: { ...from, status: 'x' } },
    { to: { ...from, by: 'you' } },
    { to: null },
    { from: [] },
    { from: undefined },
    { sheet: 0 },
    { sheet: 1.5 },
    { sheet: '1' },
    { name: 5 },
    { title: null },
    { version: undefined },
  ];
  for (const more of wrong) expect(await tick(offer!, more), JSON.stringify(more)).toEqual([400, { code: 'bad-request' }]);
  expect(await tick(offer!, { sheet: 9 })).toEqual([412, { code: 'conflict' }]);
  expect(now()).toEqual(before);

  const title = 'ä'.repeat(100_000);
  put([{ ...OFFER, title }]);
  expect((await tick((await listed())[0]!))[0]).toBe(200);
  expect((await tick(offer!, { title: 'x'.repeat(1_000_000) }))[0]).toBe(413);
});

test('lists earlier versions, and gives them back', async () => {
  const { call, signIn, clock } = await setUp();
  await signIn();
  clock.now = new Date('2026-12-23T10:00:00Z');
  const base = (await call('GET', at('Plan.xmind'))).headers.get('x-map-version')!;
  const { version } = (await (await call('PUT', at('Plan.xmind'), blob('two'), { 'X-Map-Version': base })).json()) as { version: string };
  const name = '2026-12-23T10-00-00.000Z.xmind';
  const listed = await call('GET', '/api/versions?path=Plan.xmind');
  expect(await listed.json()).toEqual({ versions: [{ name, time: clock.now.getTime(), size: mapOf('one').length, isByAgent: false }] });

  const read = await call('GET', `/api/version?path=Plan.xmind&name=${name}`);
  expect(new Uint8Array(await read.arrayBuffer())).toEqual(mapOf('one'));
  expect(read.headers.get('content-type')).toBe('application/octet-stream');
  expect(read.headers.get('content-disposition')).toBe(`attachment; filename*=UTF-8''Plan%20${name}`);
  expect(read.headers.get('cache-control')).toBe('no-store');

  const copy = await call('POST', '/api/version-copy', { path: 'Plan.xmind', name, to: 'Plan.xmind' });
  expect(await copy.json()).toEqual({ path: 'Plan 2.xmind' });

  const answers = async (response: Response) => [response.status, await response.json()];
  expect(await answers(await call('POST', '/api/restore', { path: 'Plan.xmind', name, version: base }))).toEqual([412, { code: 'conflict' }]);
  expect(await answers(await call('POST', '/api/restore', { path: 'Plan.xmind', name }))).toEqual([400, { code: 'bad-request' }]);
  expect(await answers(await call('POST', '/api/restore', { path: 'Plan.xmind', name, version }))).toEqual([200, { version: base }]);
  expect(new Uint8Array(await (await call('GET', at('Plan.xmind'))).arrayBuffer())).toEqual(mapOf('one'));

  const gone = name.replace('2026', '2025');
  for (const [method, path, body] of [
    ['GET', '/api/versions?path=No.xmind', null],
    ['GET', `/api/version?path=Plan.xmind&name=${gone}`, null],
    ['POST', '/api/restore', { path: 'Plan.xmind', name: gone, version: base }],
    ['POST', '/api/version-copy', { path: 'Plan.xmind', name: gone, to: 'x.xmind' }],
  ] as const) expect((await call(method, path, body)).status, path).toBe(404);
  expect((await call('GET', '/api/version?path=Plan.xmind&name=../../x.xmind')).status).toBe(400);
});

test('the trash can be looked at, taken from and emptied', async () => {
  const { call, signIn } = await setUp();
  await signIn();
  const answers = async (response: Response) => [response.status, response.status === 204 ? null : await response.json()];
  expect(await answers(await call('GET', '/api/trash'))).toEqual([200, { trashed: [] }]);
  await call('DELETE', at('Plan.xmind'));
  const list = async () => ((await (await call('GET', '/api/trash')).json()) as { trashed: { name: string; path: string }[] }).trashed;
  const [first] = await list();
  expect(first).toMatchObject({ path: 'Plan.xmind', isMap: true, mapCount: 1 });
  expect(await answers(await call('POST', '/api/trash/restore', { name: first!.name }))).toEqual([200, { path: 'Plan.xmind' }]);
  expect(await answers(await call('POST', '/api/trash/restore', { name: first!.name }))).toEqual([404, { code: 'missing' }]);
  expect(await answers(await call('POST', '/api/trash/restore', { name: '../versions' }))).toEqual([400, { code: 'bad-path' }]);
  await call('DELETE', at('Plan.xmind'));
  for (const names of ['x', [1], undefined, {}]) expect(await answers(await call('POST', '/api/trash/delete', { names }))).toEqual([400, { code: 'bad-request' }]);
  expect(await answers(await call('POST', '/api/trash/delete', { names: ['..'] }))).toEqual([400, { code: 'bad-path' }]);
  expect(await list()).toHaveLength(1);
  expect(await answers(await call('POST', '/api/trash/delete', { names: (await list()).map(({ name }) => name) }))).toEqual([204, null]);
  expect(await list()).toEqual([]);
});
