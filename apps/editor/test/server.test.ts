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
  const ours = { 'X-Mindmap': '1' };
  answer(404, undefined, ours);
  expect(await problem(server.versionOf('a.xmind'))).toBe('missing');
  answer(404); // from a proxy whose server is away
  expect(await problem(server.versionOf('a.xmind'))).toBe('refused');
  answer(401, undefined, ours);
  expect(await problem(server.versionOf('a.xmind'))).toBe('signed-out');
  answer(200, undefined, { 'X-Map-Version': 'v1' });
  expect(await server.versionOf('a.xmind')).toBe('v1');
});

test('says how long to wait', async () => {
  answer(429, { code: 'wait' }, { 'Retry-After': '8' });
  await expect(server.signIn('x')).rejects.toMatchObject({ problem: 'wait', seconds: 8 });
});

test('a slow download goes on as long as something arrives', async () => {
  vi.useFakeTimers();
  let isStalled = false;
  vi.stubGlobal('fetch', async (_: string, { signal }: RequestInit) => {
    let sent = 0;
    const body = new ReadableStream<Uint8Array>({
      async pull(controller) {
        await new Promise<void>((resolve, reject) => {
          signal!.addEventListener('abort', () => reject(signal!.reason));
          if (!isStalled) setTimeout(resolve, 20_000);
        });
        if (sent++ === 5) controller.close();
        else controller.enqueue(new Uint8Array([sent, sent]));
      },
    });
    return new Response(body, { headers: { 'X-Map-Version': 'v1' } });
  });
  const opened = server.open('a.xmind');
  await vi.advanceTimersByTimeAsync(130_000);
  expect(await opened).toEqual({ bytes: new Uint8Array([1, 1, 2, 2, 3, 3, 4, 4, 5, 5]), version: 'v1' });
  isStalled = true;
  const stalled = problem(server.open('a.xmind'));
  await vi.advanceTimersByTimeAsync(31_000);
  expect(await stalled).toBe('offline');
  vi.useRealTimers();
});

test('a search is sent as it was typed, and its answer has to make sense', async () => {
  answer(200, { found: [], hasMore: false, skipped: [] });
  expect(await server.search('a&b=c #ü')).toEqual({ found: [], hasMore: false, skipped: [] });
  const [address] = vi.mocked(fetch).mock.lastCall!;
  expect(new URL(String(address), 'http://x').searchParams.get('text')).toBe('a&b=c #ü');
  answer(200, {});
  expect(await problem(server.search('x'))).toBe('refused');
});

test('a tick says which task is meant, and what it was', async () => {
  const task = { path: 'Plan.xmind', version: 'v1', sheet: 2, sheetTitle: 'S', name: 'a', title: 'A', above: ['x'], task: { due: 5, progress: 0.4 } };
  answer(200, { before: 'v2', version: 'v3' });
  expect(await server.tick(task, { due: 5, progress: 1 })).toEqual({ before: 'v2', version: 'v3' });
  const [address, request] = vi.mocked(fetch).mock.lastCall!;
  expect([address, request!.method]).toEqual(['/api/task', 'POST']);
  expect(JSON.parse(String(request!.body))).toEqual({ path: 'Plan.xmind', version: 'v1', sheet: 2, name: 'a', title: 'A', from: { due: 5, progress: 0.4 }, to: { due: 5, progress: 1 } });
  answer(200, { tasks: [task], skipped: [] });
  expect(await server.tasks()).toEqual({ tasks: [task], skipped: [] });
  answer(200, {});
  expect([await problem(server.tasks()), await problem(server.tick(task, {}))]).toEqual(['refused', 'refused']);
});

test('earlier versions', async () => {
  const listed = { versions: [{ name: 'a.xmind', time: 1, size: 2, isByAgent: false }] };
  answer(200, listed);
  expect(await server.versions('Work/a&b.xmind')).toEqual(listed.versions);
  expect(vi.mocked(fetch).mock.calls[0]![0]).toBe('/api/versions?path=Work%2Fa%26b.xmind');
  answer(200, {});
  expect(await problem(server.versions('a.xmind'))).toBe('refused');
  answer(200, 'bytes');
  expect(new TextDecoder().decode(await server.openVersion('a.xmind', 'before-agents/x.xmind'))).toBe('bytes');
  expect(vi.mocked(fetch).mock.calls[0]![0]).toBe('/api/version?path=a.xmind&name=before-agents%2Fx.xmind');
  answer(200, { version: 'v2' });
  expect(await server.restore('a.xmind', 'x.xmind', 'v1')).toBe('v2');
  expect(vi.mocked(fetch).mock.calls[0]![1]!.body).toBe(JSON.stringify({ path: 'a.xmind', name: 'x.xmind', version: 'v1' }));
  answer(200, { path: 'b 2.xmind' });
  expect(await server.copyVersion('a.xmind', 'x.xmind', 'b.xmind')).toBe('b 2.xmind');
  expect(vi.mocked(fetch).mock.calls[0]![1]!.body).toBe(JSON.stringify({ path: 'a.xmind', name: 'x.xmind', to: 'b.xmind' }));
  answer(200, {});
  expect(await problem(server.restore('a.xmind', 'x.xmind', 'v1'))).toBe('refused');
});

test('the trash', async () => {
  const listed = { trashed: [{ name: 'x', path: 'a.xmind', isMap: true, time: 1, mapCount: 1 }] };
  answer(200, listed);
  expect(await server.trashed()).toEqual(listed.trashed);
  answer(200, {});
  expect(await problem(server.trashed())).toBe('refused');
  answer(200, { path: 'a 2.xmind' });
  expect(await server.putBack('x')).toBe('a 2.xmind');
  expect(vi.mocked(fetch).mock.calls[0]).toMatchObject(['/api/trash/restore', { method: 'POST', body: '{"name":"x"}' }]);
  answer(204);
  await server.deleteForGood(['x', 'y']);
  expect(vi.mocked(fetch).mock.calls[0]).toMatchObject(['/api/trash/delete', { method: 'POST', body: '{"names":["x","y"]}' }]);
});
