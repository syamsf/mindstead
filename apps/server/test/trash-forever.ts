import { openStore } from '../src/store.ts';

const store = await openStore(process.argv[2]!);
console.log('ready');
for (;;) {
  for (const { name } of await store.trashed()) await store.putBack(name);
  await store.trash('Work/Plan.xmind');
}
