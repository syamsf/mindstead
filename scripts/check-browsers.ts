/**
 * Runs the browser tests in Firefox, and in WebKit, which Safari is made of. Needs Docker, because both need parts of a
 * certain Linux. Words after the command choose tests, as with Playwright: npm run check:browsers -- clipboard notes
 */
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { createWriteStream, mkdirSync, mkdtempSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { finished } from 'node:stream/promises';

const project = join(import.meta.dirname, '..');
const { version } = JSON.parse(readFileSync(join(project, 'node_modules/@playwright/test/package.json'), 'utf8')) as { version: string };
const image = `mcr.microsoft.com/playwright:v${version}-noble`; // its browsers fit only this version
const results = mkdtempSync(join(tmpdir(), 'mindmap-browsers-'));
const chosen = process.argv.slice(2);

/** The project can only be read there, so the container works on a copy, without the maps and passwords that are kept here. */
const inContainer = `
  mkdir -p /tmp/home /tmp/work
  cd /project && tar -c --exclude=./.git --exclude=./dev-maps --exclude=./maps --exclude='./.env*' --exclude=./.e2e-maps --exclude=./test-results . | tar -x -C /tmp/work
  cd /tmp/work && npx playwright test --workers=2 --reporter=list --output=/results/files "$@"
`;

async function check(browser: string): Promise<boolean> {
  const folder = join(results, browser);
  mkdirSync(folder);
  const user = `${process.getuid!()}:${process.getgid!()}`;
  const limits = ['--rm', '--init', '--network', 'none', '--cap-drop', 'ALL', '--user', user, '--shm-size', '1g'];
  const settings = ['--env', 'HOME=/tmp/home', '--env', 'OTHER_BROWSERS=1', '--volume', `${project}:/project:ro`, '--volume', `${folder}:/results`];
  const args = ['run', ...limits, ...settings, image, 'bash', '-ec', inContainer, 'bash', `--project=${browser}`, ...chosen];
  const child = spawn('docker', args, { stdio: ['ignore', 'pipe', 'pipe'] });
  const log = createWriteStream(join(folder, 'log.txt'));
  child.stdout.pipe(log, { end: false });
  child.stderr.pipe(log, { end: false });
  const [code] = (await once(child, 'close')) as [number];
  log.end();
  await finished(log);
  const lines = readFileSync(join(folder, 'log.txt'), 'utf8').split('\n');
  const failed = lines.findLastIndex(line => /^\s+\d+ failed/.test(line));
  const summary = lines.slice(failed === -1 ? -5 : failed).filter(line => line.trim() !== '');
  console.log(`${code === 0 ? '✓' : '✗'} ${browser}\n${summary.join('\n')}`);
  return code === 0;
}

const passed = await Promise.all(['firefox', 'webkit'].map(check));
console.log(`Everything about it is in ${results}`);
if (passed.includes(false)) process.exitCode = 1;
