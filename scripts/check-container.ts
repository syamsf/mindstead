/** Builds the image, and checks that it works, survives a restart, and stops quickly. Needs Docker. */
import { strict as assert } from 'node:assert';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, statSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { newWorkbook, saveXmind } from '../packages/core/src/index.ts';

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
  const restrictions = ['--read-only', '--cap-drop', 'ALL', '--security-opt', 'no-new-privileges', '--user', '1000:1000'];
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
  assert.equal(statSync(join(folder, 'Plan.xmind')).uid, 1000);
  step('saves a map that belongs to user 1000');

  docker('restart', name);
  await untilHealthy();
  const opened = await fetch(`${address()}/api/map?path=Plan.xmind`, { headers: { cookie } });
  assert.equal(opened.status, 200);
  assert.deepEqual(new Uint8Array(await opened.arrayBuffer()), map);
  step('keeps the map and the session over a restart');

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
