import { expect, test } from 'vitest';
import { createSessions } from '../src/session.ts';

const DAY = 86_400_000;
function setUp(password = 'right') {
  const clock = { now: new Date('2026-12-23T10:00:00Z') };
  const later = (ms: number) => (clock.now = new Date(clock.now.getTime() + ms));
  return { clock, later, sessions: createSessions(password, () => clock.now) };
}

test('a session lasts 90 days and is renewed after one', () => {
  const { sessions, later } = setUp();
  const token = sessions.issue();
  expect(sessions.check(token)).toBe('valid');
  later(2 * DAY);
  expect(sessions.check(token)).toBe('ageing');
  later(87 * DAY);
  expect(sessions.check(token)).toBe('ageing');
  later(2 * DAY);
  expect(sessions.check(token)).toBeNull();
});

test('sessions survive a restart, but not a new password', () => {
  const token = setUp().sessions.issue();
  expect(setUp().sessions.check(token)).toBe('valid');
  expect(setUp('new').sessions.check(token)).toBeNull();
});

test('made-up sessions are refused', () => {
  const { sessions } = setUp();
  const [expiry, signature] = sessions.issue().split('.') as [string, string];
  const flipped = (signature[0] === 'a' ? 'b' : 'a') + signature.slice(1);
  for (const bad of ['', '.', 'x', `${Number(expiry) + 1}.${signature}`, `${expiry}.${flipped}`, `${expiry}.`, `${expiry}.${signature}0`, `${expiry}.é`]) {
    expect(sessions.check(bad)).toBeNull();
  }
});

test('waits get longer, up to a minute', () => {
  const { sessions, later } = setUp();
  for (let i = 0; i < 4; i++) sessions.signIn('wrong');
  const waits = Array.from({ length: 8 }, () => {
    expect(sessions.signIn('wrong')).toBe('wrong');
    const { wait } = sessions.signIn('right') as { wait: number };
    later(wait * 1000);
    return wait;
  });
  expect(waits).toEqual([1, 2, 4, 8, 16, 32, 60, 60]);
});

test('the first wait comes after 5 wrong passwords in a row', () => {
  const { sessions, later } = setUp();
  for (let i = 0; i < 4; i++) sessions.signIn('wrong');
  expect(sessions.signIn('right')).toBe('welcome');
  for (let i = 0; i < 5; i++) expect(sessions.signIn('wrong')).toBe('wrong');
  expect(sessions.signIn('right')).toEqual({ wait: 1 });
  later(1000);
  expect(sessions.signIn('wrong')).toBe('wrong');
  expect(sessions.signIn('right')).toEqual({ wait: 2 });
  later(2000);
  expect(sessions.signIn('right')).toBe('welcome');
});
