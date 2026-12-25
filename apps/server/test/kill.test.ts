import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { expect, test } from 'vitest';
import { buildXmind } from '../../../packages/core/test/helpers.ts';
import { openStore } from '../src/store.ts';
import { temporaryFolder } from './helpers.ts';

const big = (title: string) => {
  const noise = Uint8Array.from({ length: 20_000_000 }, (_, i) => (i * 2_654_435_761 + title.charCodeAt(0)) >>> 24);
  return buildXmind([{ rootTopic: { title } }], { 'resources/noise.bin': noise });
};

test('a server killed at any moment leaves a complete map', { timeout: 60_000 }, async () => {
  const [root, elsewhere] = [temporaryFolder(), temporaryFolder()];
  const versions = ['a', 'b'].map(big);
  const files = versions.map((bytes, i) => {
    const file = join(elsewhere, `${i}.xmind`);
    writeFileSync(file, bytes);
    return file;
  });
  writeFileSync(join(root, 'Plan.xmind'), versions[0]!);

  let interrupted = 0;
  for (let round = 0; round < 15; round++) {
    const child = spawn(process.execPath, [join(import.meta.dirname, 'save-forever.ts'), root, ...files], { stdio: ['ignore', 'pipe', 'inherit'] });
    await once(child.stdout, 'data');
    await new Promise(resolve => setTimeout(resolve, 20 + Math.random() * 200));
    child.kill('SIGKILL');
    await once(child, 'exit');

    const left = readdirSync(root).filter(name => name.endsWith('.mindmap-tmp')).length;
    interrupted += left;
    const now = readFileSync(join(root, 'Plan.xmind'));
    expect(versions.some(bytes => now.equals(bytes))).toBe(true);
    const store = await openStore(root);
    expect(readdirSync(root).sort()).toEqual(['.mindmap', 'Plan.xmind']);
    for (const { size } of await store.versions('Plan.xmind')) expect(versions.map(bytes => bytes.length)).toContain(size);
  }
  expect(interrupted).toBeGreaterThan(0); // otherwise this showed nothing
});

test('a server killed while it deletes and puts back has the map in exactly one place', { timeout: 60_000 }, async () => {
  const root = temporaryFolder();
  const bytes = buildXmind([{ rootTopic: { title: 'a' } }]);
  let store = await openStore(root);
  await store.createFolder('Work');
  const { version } = await store.create('Work/Plan.xmind', bytes);
  const next = buildXmind([{ rootTopic: { title: 'b' } }]);
  await store.save('Work/Plan.xmind', next, version);
  const seen = { maps: 0, trash: 0 };
  for (let round = 0; round < 30; round++) {
    const child = spawn(process.execPath, [join(import.meta.dirname, 'trash-forever.ts'), root], { stdio: ['ignore', 'pipe', 'inherit'] });
    await once(child.stdout, 'data');
    await new Promise(resolve => setTimeout(resolve, Math.random() * 60));
    child.kill('SIGKILL');
    await once(child, 'exit');
    store = await openStore(root);
    const trashed = await store.trashed();
    const { maps } = await store.list();
    expect([...trashed, ...maps].map(({ path }) => path)).toEqual(['Work/Plan.xmind']);
    const [name] = trashed.map(each => each.name);
    seen[name === undefined ? 'maps' : 'trash']++;
    const place = join(root, ...(name === undefined ? [] : ['.mindmap', 'trash', name]), 'Work/Plan.xmind');
    expect(new Uint8Array(readFileSync(place))).toEqual(next);
  }
  expect(Math.min(seen.maps, seen.trash)).toBeGreaterThan(0); // otherwise this showed nothing
});
