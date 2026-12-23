import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { onTestFinished } from 'vitest';
import { buildXmind } from '../../../packages/core/test/helpers.ts';

/** An empty folder that is removed after the test. */
export function temporaryFolder(): string {
  const folder = mkdtempSync(join(tmpdir(), 'mindmap-test-'));
  onTestFinished(() => rmSync(folder, { recursive: true, force: true }));
  return folder;
}

/** A small map whose central topic has this title. */
const maps = new Map<string, Uint8Array>();
/** Always the same bytes for the same title, although files contain the time. */
export function mapOf(title: string): Uint8Array {
  const map = maps.get(title) ?? buildXmind([{ title: 'S', rootTopic: { title } }]);
  maps.set(title, map);
  return map;
}
