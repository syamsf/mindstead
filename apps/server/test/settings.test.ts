import { expect, test } from 'vitest';
import { readSettings } from '../src/settings.ts';

const KEY = 'k'.repeat(24);
const error = (env: NodeJS.ProcessEnv) => { try { readSettings({ MINDMAP_PASSWORD: 'right', ...env }); } catch (e) { return (e as Error).message; } return 'none'; };

test('settings that are left out', () => {
  expect(readSettings({ MINDMAP_PASSWORD: 'right' })).toEqual({ password: 'right', maps: '/maps', port: 3000, agentKey: null, timeZone: null });
  expect(readSettings({ MINDMAP_PASSWORD: 'right', MINDMAP_MAPS: '/x', PORT: '0', MINDMAP_AGENT_KEY: '', MINDMAP_TIME_ZONE: '' })).toMatchObject({ maps: '/x', port: 0, agentKey: null, timeZone: null });
  expect(error({ MINDMAP_PASSWORD: '' })).toMatch(/^Set MINDMAP_PASSWORD/);
});

test('the key for agents', () => {
  expect(readSettings({ MINDMAP_PASSWORD: 'right', MINDMAP_AGENT_KEY: KEY })).toMatchObject({ agentKey: KEY, timeZone: null });
  expect(error({ MINDMAP_AGENT_KEY: 'k'.repeat(23) })).toMatch(/24 characters.*openssl rand -hex 24/);
  expect(error({ MINDMAP_AGENT_KEY: `${KEY} é` })).toMatch(/openssl rand -hex 24/); // could not be sent
});

test('the time zone', () => {
  const inContainer = { MINDMAP_IN_CONTAINER: '1', MINDMAP_AGENT_KEY: KEY };
  expect(readSettings({ MINDMAP_PASSWORD: 'right', ...inContainer, MINDMAP_TIME_ZONE: 'europe/berlin' }).timeZone).toBe('Europe/Berlin');
  expect(error(inContainer)).toMatch(/MINDMAP_TIME_ZONE.*Europe\/Berlin/);
  // An offset means the opposite to the system.
  for (const zone of ['Mars/Base', '+02:00', '../x']) expect(error({ ...inContainer, MINDMAP_TIME_ZONE: zone })).toContain(`"${zone}"`);
  // Without a key, nobody needs it.
  expect(error({ MINDMAP_IN_CONTAINER: '1' })).toBe('none');
  expect(error({ MINDMAP_IN_CONTAINER: '1', MINDMAP_TIME_ZONE: 'Mars/Base' })).toBe('none');
});
