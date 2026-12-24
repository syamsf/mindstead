import { defineConfig, devices } from '@playwright/test';
import { PASSWORD, SIGNED_IN } from './e2e/helpers.ts';

const port = 4173;
const maps = '.e2e-maps';
/** Started by scripts/check-browsers.ts, in a container that has them. */
const others = process.env.OTHER_BROWSERS ? [devices['Desktop Firefox'], devices['Desktop Safari']] : [];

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
      testIgnore: ['speed.spec.ts', 'phone.spec.ts'],
    },
    {
      name: 'phone',
      testMatch: 'phone.spec.ts',
      use: { ...devices['Pixel 7'], channel: 'chrome', viewport: { width: 390, height: 844 }, screen: { width: 390, height: 844 }, storageState: SIGNED_IN },
      dependencies: ['sign in'],
    },
    {
      // Afterwards and one by one, so that nothing else slows them down.
      name: 'speed',
      testMatch: 'speed.spec.ts',
      use: { ...devices['Desktop Chrome'], channel: 'chrome', storageState: SIGNED_IN },
      dependencies: ['chrome'],
      fullyParallel: false,
      retries: 2, // other programs can disturb a measurement, but what is really too slow fails every time
    },
    ...others.map(device => ({
      name: device.defaultBrowserType,
      use: { ...device, storageState: SIGNED_IN },
      dependencies: ['sign in'],
      testIgnore: ['speed.spec.ts', 'phone.spec.ts', 'touch.spec.ts'], // fingers can only be imitated in Chrome
    })),
  ],
  webServer: {
    command: `npm run build && rm -rf ${maps} && mkdir ${maps} && node apps/server/src/main.ts`,
    env: { MINDMAP_PASSWORD: PASSWORD, MINDMAP_MAPS: maps, PORT: String(port) },
    url: `http://localhost:${port}/api/health`,
    reuseExistingServer: false,
    timeout: 60_000,
  },
});
