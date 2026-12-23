import { defineConfig, devices } from '@playwright/test';
import { PASSWORD, SIGNED_IN } from './e2e/helpers.ts';

const port = 4173;
const maps = '.e2e-maps';

export default defineConfig({
  testDir: 'e2e',
  fullyParallel: true,
  forbidOnly: Boolean(process.env.CI),
  use: { baseURL: `http://localhost:${port}`, actionTimeout: 5_000 },
  projects: [
    { name: 'sign in', testMatch: 'sign-in.setup.ts' },
    {
      name: 'chrome',
      use: { ...devices['Desktop Chrome'], channel: 'chrome', storageState: SIGNED_IN },
      dependencies: ['sign in'],
    },
  ],
  webServer: {
    command: `npm run build && rm -rf ${maps} && mkdir ${maps} && node apps/server/src/main.ts`,
    env: { MINDMAP_PASSWORD: PASSWORD, MINDMAP_MAPS: maps, PORT: String(port) },
    url: `http://localhost:${port}/api/health`,
    reuseExistingServer: false,
    timeout: 60_000,
  },
});
