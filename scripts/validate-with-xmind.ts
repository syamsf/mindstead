/**
 * Opens and saves each sample through our own code, then asks XMind's official CLI whether
 * the copy is valid. The CLI rejects some genuine older files, so the rule is: no new errors.
 */
import { spawnSync } from 'node:child_process';
import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { openXmind, saveXmind } from '../packages/core/src/index.ts';

const SAMPLES = ['xmind-2026', 'xmind-zen'];

function countErrors(path: string): number {
  const { stdout, stderr } = spawnSync('xmind', ['validate', path, '--quiet'], { encoding: 'utf8', timeout: 30_000 });
  const count = /(\d+) errors?/.exec(stdout + stderr)?.[1];
  if (count === undefined) throw new Error(`xmind validate gave no result for ${path}:\n${stdout}${stderr}`);
  return Number(count);
}

if (spawnSync('xmind', ['--version']).error) {
  console.log('Skipped: the xmind command is not installed.');
  process.exit(0);
}

const folder = mkdtempSync(join(tmpdir(), 'mindmap-validate-'));
let failed = false;
for (const name of SAMPLES) {
  const original = join(import.meta.dirname, '../packages/core/test/fixtures', `${name}.xmind`);
  const copy = join(folder, `${name}.xmind`);
  writeFileSync(copy, saveXmind(openXmind(new Uint8Array(readFileSync(original)))));
  const [before, after] = [countErrors(original), countErrors(copy)];
  const ok = after <= before;
  failed ||= !ok;
  console.log(`${ok ? 'ok  ' : 'FAIL'} ${name}: ${before} errors before, ${after} after`);
}
process.exit(failed ? 1 : 0);
