import { mkdirSync } from 'node:fs';
import { join } from 'node:path';
import react from '@vitejs/plugin-react';
import { defineConfig, type Plugin } from 'vite';
import { createApp } from '../server/src/app.ts';
import { openStore } from '../server/src/store.ts';

/** Answers `/api/` and `/mcp` during development, with maps from the folder `dev-maps`. The password is "dev". */
function mapServer(): Plugin {
  return {
    name: 'map-server',
    async configureServer(vite) {
      const maps = process.env.MINDMAP_MAPS ?? join(import.meta.dirname, '../../dev-maps');
      mkdirSync(maps, { recursive: true });
      vite.middlewares.use(createApp({ store: await openStore(maps), password: process.env.MINDMAP_PASSWORD ?? 'dev', agentKey: 'dev-agent-key-for-this-computer' }));
    },
  };
}

export default defineConfig({
  plugins: [react(), mapServer()],
  build: { chunkSizeWarningLimit: 2_000 }, // MathJax, which is only loaded for equations
  resolve: {
    alias: {
      // MathJax imports a font of its own, which equation.ts replaces by a smaller one. It would only make the app larger.
      '#default-font/svg/default.js': join(import.meta.dirname, 'src/noFont.ts'),
    },
  },
});
