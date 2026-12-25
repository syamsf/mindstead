import { createServer } from 'node:http';
import type { AddressInfo, Socket } from 'node:net';
import { join } from 'node:path';
import { createApp } from './app.ts';
import { readSettings, type Settings } from './settings.ts';
import { openStore } from './store.ts';

const LONGEST_STOP = 8_000; // Docker ends the process after 10 seconds

function giveUp(reason: string): never {
  console.error(reason);
  process.exit(1);
}

let settings: Settings;
try {
  settings = readSettings(process.env);
} catch (error) {
  giveUp((error as Error).message);
}
const { password, maps, port, agentKey, timeZone } = settings;
if (timeZone !== null) process.env.TZ = timeZone; // before anything looks at a date
const store = await openStore(maps).catch((error: Error) => giveUp(`The maps folder ${maps} cannot be used: ${error.message}`));

const assets = join(import.meta.dirname, '../../editor/dist');
let app;
try {
  app = createApp({ store, password, agentKey, assets });
} catch {
  giveUp('The editor has not been built yet. Run: npm run build');
}

// Large maps over a slow connection may take longer than the usual 5 minutes.
const server = createServer({ requestTimeout: 3_600_000 }, app);
server.on('error', error => giveUp(`Cannot listen on port ${port}: ${error.message}`));
server.listen(port, () => {
  console.log(`Mindstead is running on port ${(server.address() as AddressInfo).port}. The maps are in ${maps}.`);
  if (agentKey !== null) console.log(`AI agents can connect at /mcp. The time zone is ${Intl.DateTimeFormat().resolvedOptions().timeZone}.`);
});

/** Browsers open connections ahead of time. Node does not count one as idle before a first request. */
const connections = new Set<Socket>();
server.on('connection', socket => {
  connections.add(socket);
  socket.once('close', () => connections.delete(socket));
});

let isStopping = false;
function stop() {
  if (isStopping) return;
  isStopping = true;
  server.close(() => process.exit(0)); // once running saves are done
  setInterval(() => {
    server.closeIdleConnections();
    for (const socket of connections) if (socket.bytesRead === 0) socket.destroy();
  }, 100);
  setTimeout(() => process.exit(0), LONGEST_STOP);
}
process.on('SIGTERM', stop);
process.on('SIGINT', stop);
