/** Saves two maps in turn, and restores the version before every few times, until it is killed. Used by kill.test.ts. */
import { readFileSync } from 'node:fs';
import { openStore } from '../src/store.ts';

const [root, ...files] = process.argv.slice(2) as [string, string, string];
const maps = files.map(file => new Uint8Array(readFileSync(file)));
const store = await openStore(root);
let { version } = await store.read('Plan.xmind');
console.log('ready');
for (let i = 0; ; i++) {
  version = await store.save('Plan.xmind', maps[i % 2]!, version);
  if (i % 3 === 0) version = await store.restore('Plan.xmind', (await store.versions('Plan.xmind'))[0]!.name, version);
}
