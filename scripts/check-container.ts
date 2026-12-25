/** Builds the image, and checks that it works, survives a restart, and stops quickly. Needs Docker. */
import { strict as assert } from 'node:assert';
import { execFileSync, spawnSync } from 'node:child_process';
import { existsSync, mkdtempSync, readFileSync, rmSync, statSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Client, StreamableHTTPClientTransport } from '@modelcontextprotocol/client';
import { newWorkbook, openXmind, saveXmind } from '../packages/core/src/index.ts';

const name = `mindmap-check-${process.pid}`;
const password = 'for the check';
const folder = mkdtempSync(join(tmpdir(), `${name}-`));
const docker = (...args: string[]) => execFileSync('docker', args, { encoding: 'utf8', stdio: ['ignore', 'pipe', 'inherit'] }).trim();
const headers = { 'X-Mindmap': '1' };
const step = (text: string) => console.log(`✓ ${text}`);

/** Docker may give the container another port when it starts again. */
const address = () => `http://localhost:${docker('port', name, '3000').split('\n')[0]!.split(':').at(-1)}`;

async function untilHealthy() {
  const end = Date.now() + 20_000;
  while (docker('inspect', '--format', '{{.State.Health.Status}}', name) !== 'healthy') {
    if (Date.now() > end) throw new Error(`Not healthy after 20 seconds:\n${docker('logs', name)}`);
    await new Promise(resolve => setTimeout(resolve, 250));
  }
}

try {
  docker('build', '--quiet', '--tag', name, '.');
  step('builds');

  // The same restrictions as in compose.yaml. Its health check would only look every 30 seconds.
  const restrictions = ['--read-only', '--cap-drop', 'ALL', '--security-opt', 'no-new-privileges', '--user', `${process.getuid!()}:${process.getgid!()}`];
  const settings = ['--env', `MINDMAP_PASSWORD=${password}`, '--volume', `${folder}:/maps`, '--publish', '127.0.0.1::3000'];
  docker('run', '--detach', '--name', name, '--health-interval', '1s', ...restrictions, ...settings, name);
  await untilHealthy();
  step('is healthy');

  const page = await (await fetch(address())).text();
  assert.match(page, /<div id="root">/);
  assert.equal((await fetch(`${address()}/api/maps`)).status, 401);
  const signedIn = await fetch(`${address()}/api/session`, { method: 'POST', headers, body: JSON.stringify({ password }) });
  assert.equal(signedIn.ok, true);
  const cookie = signedIn.headers.get('set-cookie')!.split(';')[0]!;
  step('serves the page and signs in');

  const map = saveXmind(newWorkbook('Plan'));
  const created = await fetch(`${address()}/api/map?path=Plan.xmind`, { method: 'POST', headers: { ...headers, cookie }, body: new Uint8Array(map) });
  assert.equal(created.status, 200);
  assert.deepEqual(new Uint8Array(readFileSync(join(folder, 'Plan.xmind'))), map);
  assert.equal(statSync(join(folder, 'Plan.xmind')).uid, process.getuid!());
  step('saves a map that belongs to the user it runs as');

  docker('restart', name);
  await untilHealthy();
  const opened = await fetch(`${address()}/api/map?path=Plan.xmind`, { headers: { cookie } });
  assert.equal(opened.status, 200);
  assert.deepEqual(new Uint8Array(await opened.arrayBuffer()), map);
  step('keeps the map and the session over a restart');

  assert.equal((await fetch(`${address()}/mcp`, { method: 'POST' })).status, 404);
  docker('rm', '--force', name);
  const key = 'a-key-for-the-check-of-the-container';
  const agentKey = ['--env', `MINDMAP_AGENT_KEY=${key}`];
  const refused = spawnSync('docker', ['run', '--rm', '--name', name, ...restrictions, ...settings, ...agentKey, name], { encoding: 'utf8', timeout: 20_000 });
  assert.equal(refused.status, 1);
  assert.match(refused.stderr, /MINDMAP_TIME_ZONE/);
  step('asks for a time zone when there is a key for agents');

  docker('run', '--detach', '--name', name, '--health-interval', '1s', ...restrictions, ...settings, ...agentKey, '--env', 'MINDMAP_TIME_ZONE=America/New_York', name);
  await untilHealthy();
  const agent = new Client({ name: 'check', version: '1' });
  const requestInit = { headers: { Authorization: `Bearer ${key}` } };
  await agent.connect(new StreamableHTTPClientTransport(new URL(`${address()}/mcp`), { requestInit }));
  const topics = [{ level: 1, title: 'Build', task: { start: '2027-03-01', due: '2027-03-05' } }];
  const made = await agent.callTool({ name: 'create_map', arguments: { path: 'From an agent', title: 'Project', topics } });
  await agent.close();
  assert.ok(!made.isError, JSON.stringify(made.content));
  const [build] = openXmind(new Uint8Array(readFileSync(join(folder, 'From an agent.xmind')))).sheets[0]!.rootTopic.children!.attached!;
  // Midnight in New York is 5:00 in UTC, and a task is due at the last second of its day.
  assert.match(JSON.stringify(build), new RegExp(`${Date.UTC(2027, 2, 1, 5)}.*${Date.UTC(2027, 2, 6, 4, 59, 59)}`));
  step('lets an agent make a map, with days as they are in New York, west of the zone of the container');

  const signedInAgain = await fetch(`${address()}/api/session`, { method: 'POST', headers, body: JSON.stringify({ password }) });
  const withCookie = { headers: { cookie: signedInAgain.headers.get('set-cookie')!.split(';')[0]! } };
  const { found } = await (await fetch(`${address()}/api/search?text=BUILD`, withCookie)).json();
  assert.deepEqual(found.map((each: { path: string; title: string }) => [each.path, each.title]), [['From an agent.xmind', 'Build']]);
  const { tasks, skipped } = await (await fetch(`${address()}/api/tasks`, withCookie)).json();
  assert.deepEqual(tasks.map((each: { path: string; title: string }) => [each.path, each.title]), [['From an agent.xmind', 'Build']]);
  assert.match(JSON.stringify(tasks[0].task), new RegExp(`${Date.UTC(2027, 2, 1, 5)}.*${Date.UTC(2027, 2, 6, 4, 59, 59)}`));
  assert.deepEqual(skipped, []);
  step('finds the topic of the agent, and lists its task with the same days');

  const send = (method: string, path: string, body: BodyInit, more: Record<string, string> = {}) =>
    fetch(`${address()}${path}`, { method, headers: { ...headers, ...withCookie.headers, ...more }, body });
  const plan = '/api/map?path=Plan.xmind';
  const onDisk = () => new Uint8Array(readFileSync(join(folder, 'Plan.xmind')));
  const versionsOf = async () => (await (await fetch(`${address()}/api/versions?path=Plan.xmind`, withCookie)).json()).versions;
  const base = (await fetch(`${address()}${plan}`, withCookie)).headers.get('x-map-version')!;
  const next = saveXmind(newWorkbook('Another plan'));
  const saved = await send('PUT', plan, new Uint8Array(next), { 'X-Map-Version': base });
  assert.equal(saved.status, 200);
  const { version } = await saved.json();
  const [kept, ...others] = await versionsOf();
  assert.deepEqual(others, []);
  const restored = await send('POST', '/api/restore', JSON.stringify({ path: 'Plan.xmind', name: kept.name, version }));
  assert.equal(restored.status, 200);
  assert.deepEqual(onDisk(), map);
  assert.equal((await versionsOf()).length, 2);
  step('keeps an earlier version, and gives it back');

  assert.equal((await send('DELETE', plan, '')).status, 204);
  assert.equal(existsSync(join(folder, 'Plan.xmind')), false);
  const { trashed } = await (await fetch(`${address()}/api/trash`, withCookie)).json();
  assert.deepEqual(trashed.map((each: { path: string }) => each.path), ['Plan.xmind']);
  const putBack = await send('POST', '/api/trash/restore', JSON.stringify({ name: trashed[0].name }));
  assert.deepEqual(await putBack.json(), { path: 'Plan.xmind' });
  assert.deepEqual(onDisk(), map);
  assert.equal((await versionsOf()).length, 2);
  step('puts a deleted map back from the trash, with its earlier versions');

  const start = Date.now();
  docker('stop', name);
  const seconds = (Date.now() - start) / 1000;
  assert.ok(seconds < 5, `Stopping took ${seconds} seconds`);
  assert.equal(docker('inspect', '--format', '{{.State.ExitCode}}', name), '0');
  step(`stops in ${seconds.toFixed(1)} s`);
} finally {
  for (const args of [['rm', '--force', name], ['image', 'rm', name]]) {
    try {
      docker(...args);
    } catch {} // it was never made
  }
  rmSync(folder, { recursive: true, force: true });
}
