import { createHash, createHmac, scryptSync, timingSafeEqual } from 'node:crypto';

const DAY = 86_400_000;
export const SESSION_DAYS = 90;
const FREE_TRIES = 5;
const LONGEST_WAIT = 60;

export interface Sessions {
  signIn(password: string): 'welcome' | 'wrong' | { wait: number };
  /** A new token for the cookie. */
  issue(): string;
  /** 'ageing' ones are still good, but should be replaced. */
  check(token: string): 'valid' | 'ageing' | null;
}

/**
 * Sessions are signed instead of stored: a token is its own end date and a signature made with the password.
 * So they survive a restart, and end when the password changes.
 */
export function createSessions(password: string, now: () => Date): Sessions {
  // Slow on purpose, so that a stolen token is of no use for finding out the password.
  const key = scryptSync(password, 'mindmap session', 32, { cost: 2 ** 16, maxmem: 2 ** 27 });
  const sign = (expiry: string) => createHmac('sha256', key).update(expiry).digest('hex');
  let failures = 0;
  let closedUntil = 0;

  return {
    signIn(attempt) {
      const time = now().getTime();
      if (time < closedUntil) return { wait: Math.ceil((closedUntil - time) / 1000) };
      if (isSame(attempt, password)) {
        failures = 0;
        return 'welcome';
      }
      failures++;
      if (failures >= FREE_TRIES) closedUntil = time + Math.min(LONGEST_WAIT, 2 ** (failures - FREE_TRIES)) * 1000;
      return 'wrong';
    },
    issue() {
      const expiry = String(now().getTime() + SESSION_DAYS * DAY);
      return `${expiry}.${sign(expiry)}`;
    },
    check(token) {
      const [expiry = '', signature = ''] = token.split('.', 2);
      if (!isSame(signature, sign(expiry))) return null;
      const left = Number(expiry) - now().getTime();
      if (!(left > 0)) return null;
      return left < (SESSION_DAYS - 1) * DAY ? 'ageing' : 'valid';
    },
  };
}

/** Compares without giving away, through the time it takes, how much was right. */
export function isSame(a: string, b: string): boolean {
  const digest = (text: string) => createHash('sha256').update(text).digest();
  return timingSafeEqual(digest(a), digest(b));
}
