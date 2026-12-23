import { expect, test } from '@playwright/test';
import { PASSWORD, SIGNED_IN } from './helpers.ts';

test('sign in once for all tests', async ({ request }) => {
  const response = await request.post('/api/session', { data: { password: PASSWORD }, headers: { 'X-Mindmap': '1' } });
  expect(response.status()).toBe(204);
  await request.storageState({ path: SIGNED_IN });
});
