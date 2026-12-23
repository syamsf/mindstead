import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import { join } from 'node:path';
import { createApp } from './app.ts';
import { openStore } from './store.ts';

const LONGEST_STOP = 8_000; // Docker ends the process after 10 seconds

const { MINDMAP_PASSWORD: password, MINDMAP_MAPS: maps = '/maps', PORT = '3000' } = process.env;

function giveUp(reason: string): never {
  console.error(reason);
  process.exit(1);
}

if (!password) giveUp('Set MINDMAP_PASSWORD to the password you want to sign in with.');
const store = await openStore(maps).catch((error: Error) => giveUp(`The maps folder ${maps} cannot be used: ${error.message}`));

const assets = join(import.meta.dirname, '../../editor/dist');
let app;
try {
  app = createApp({ store, password, assets });
} catch {
  giveUp('The editor has not been built yet. Run: npm run build');
}

// Large maps over a slow connection may take longer than the usual 5 minutes.
const server = createServer({ requestTimeout: 3_600_000 }, app);
server.on('error', error => giveUp(`Cannot listen on port ${PORT}: ${error.message}`));
server.listen(Number(PORT), () => {
  console.log(`Mindmap is running on port ${(server.address() as AddressInfo).port}. The maps are in ${maps}.`);
});

let isStopping = false;
function stop() {
  if (isStopping) return;
  isStopping = true;
  server.close(() => process.exit(0)); // once running saves are done
  setInterval(() => server.closeIdleConnections(), 100);
  setTimeout(() => process.exit(0), LONGEST_STOP);
}
process.on('SIGTERM', stop);
process.on('SIGINT', stop);
