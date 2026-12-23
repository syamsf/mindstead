import { spawn, type ChildProcess } from 'node:child_process';
import { once } from 'node:events';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { expect, test as base, type Page } from '@playwright/test';

export interface OwnServer {
  url: string;
  folder: string;
  password: string;
  stop(): Promise<void>;
  /** On the same port and with the same maps. */
  start(password?: string): Promise<void>;
}

/** Tests that stop the server, or change files behind its back, get one of their own. */
export const test = base.extend<{ own: OwnServer }>({
  own: async ({}, use) => {
    const folder = mkdtempSync(join(tmpdir(), 'mindmap-e2e-'));
    let child: ChildProcess;
    let port = '0';
    const own: OwnServer = {
      url: '',
      folder,
      password: 'own',
      async stop() {
        if (child.exitCode !== null) return;
        child.kill();
        await once(child, 'exit');
      },
      async start(password = own.password) {
        own.password = password;
        const env = { PATH: process.env.PATH, MINDMAP_PASSWORD: password, MINDMAP_MAPS: folder, PORT: port };
        child = spawn(process.execPath, ['apps/server/src/main.ts'], { env, stdio: ['ignore', 'pipe', 'inherit'] });
        const [line] = (await once(child.stdout!, 'data')) as [Buffer];
        port = /port (\d+)/.exec(String(line))![1]!;
        own.url = `http://localhost:${port}`;
      },
    };
    await own.start();
    await use(own);
    await own.stop();
    rmSync(folder, { recursive: true, force: true });
  },
});

export async function signIn(page: Page, own: { url: string; password: string }) {
  await page.goto(own.url);
  await page.getByLabel('Password').fill(own.password);
  await page.keyboard.press('Enter');
  await expect(page.getByRole('button', { name: 'New map' })).toBeVisible();
}
