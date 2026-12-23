import { afterEach, expect, test, vi } from 'vitest';
import { server } from '../src/server.ts';

afterEach(() => vi.unstubAllGlobals());
const answer = (status: number, body?: unknown, headers: Record<string, string> = {}) =>
  vi.stubGlobal('fetch', vi.fn(async () => new Response(body === undefined ? null : typeof body === 'string' ? body : JSON.stringify(body), { status, headers })));
const problem = (promise: Promise<unknown>) => promise.then(() => 'none', (error: { problem: string }) => error.problem);

test.each([
  [401, { code: 'signed-out' }, 'signed-out'],
  [401, { code: 'wrong-password' }, 'wrong-password'],
  [412, { code: 'conflict' }, 'conflict'],
  [404, { code: 'missing' }, 'missing'],
  [404, '<html>', 'refused'],
  [500, { code: 'failed' }, 'refused'],
  [413, '<html>', 'refused'],
  [502, '<html>', 'offline'],
  [200, '<html>', 'offline'],
  [200, {}, 'refused'],
])('an answer %i with %j means %s', async (status, body, expected) => {
  answer(status, body);
  expect(await problem(server.save('a.xmind', new Uint8Array(1), 'v'))).toBe(expected);
});

test('no answer means offline', async () => {
  vi.stubGlobal('fetch', async () => Promise.reject(new TypeError('Failed to fetch')));
  expect(await problem(server.list())).toBe('offline');
});

test('answers to HEAD have no body to explain them', async () => {
  answer(404);
  expect(await problem(server.versionOf('a.xmind'))).toBe('missing');
  answer(401);
  expect(await problem(server.versionOf('a.xmind'))).toBe('signed-out');
  answer(200, undefined, { 'X-Map-Version': 'v1' });
  expect(await server.versionOf('a.xmind')).toBe('v1');
});

test('says how long to wait', async () => {
  answer(429, { code: 'wait' }, { 'Retry-After': '8' });
  await expect(server.signIn('x')).rejects.toMatchObject({ problem: 'wait', seconds: 8 });
});
