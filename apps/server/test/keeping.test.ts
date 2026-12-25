import { expect, test } from 'vitest';
import { outdated, type Kept } from '../src/keeping.ts';

const [HOUR, DAY, MB] = [3_600_000, 86_400_000, 1024 ** 2];
const NOW = Date.parse('2026-12-26T10:30:00Z');
const at = (time: number, size = 1): Kept => ({ name: new Date(time).toISOString(), time, size });
/** What stays, oldest first, as '2026-12-26T10:00'. */
const staying = (kept: Kept[], now = NOW) => {
  const gone = new Set(outdated(kept, now));
  return kept.filter(({ name }) => !gone.has(name)).map(({ name }) => name).sort();
};
const every = (step: number, count: number, end = NOW) => Array.from({ length: count }, (_, i) => at(end - i * step)).reverse();

test('one for each hour of the last day, and the last of each day before that', () => {
  const kept = every(HOUR, 72); // 23 December, 11:30 to 26 December, 10:30
  const left = staying(kept);
  expect(left.slice(-24)).toEqual(kept.slice(-24).map(({ name }) => name));
  expect(left.slice(0, -24)).toEqual(['2026-12-23T23:30:00.000Z', '2026-12-24T23:30:00.000Z']);
});

test('one for each of the last 30 days, and the last of each month of the last year', () => {
  const left = staying(every(DAY, 400));
  expect(left).toHaveLength(11 + 30);
  expect(left.at(-30)).toBe('2026-11-27T10:30:00.000Z');
  // The last one of November is among the 30.
  expect(left.slice(0, 11).map(name => name.slice(0, 10))).toEqual([
    '2025-12-31', '2026-01-31', '2026-02-28', '2026-03-31', '2026-04-30', '2026-05-31', '2026-06-30', '2026-07-31', '2026-08-31', '2026-09-30', '2026-10-31',
  ]);
});

test('after a year they go, but never the 10 newest', () => {
  const monthly = Array.from({ length: 24 }, (_, i) => at(Date.UTC(2026, 11 - i, 15)));
  expect(staying(monthly)).toHaveLength(12);
  expect(staying(monthly, Date.UTC(2036, 0, 1))).toEqual(monthly.slice(0, 10).map(({ name }) => name).sort());
});

test('the oldest go when all together take more than 1 GB, but never the 10 newest', () => {
  const of = (count: number, size: number) => Array.from({ length: count }, (_, i) => at(NOW - i * HOUR, size * MB));
  expect(outdated(of(12, 200), NOW)).toEqual([at(NOW - 10 * HOUR).name, at(NOW - 11 * HOUR).name]);
  expect(outdated(of(10, 200), NOW)).toEqual([]);
  expect(outdated(of(16, 64), NOW)).toEqual([]); // 1 GB exactly
  expect(outdated(of(17, 64), NOW)).toEqual([at(NOW - 16 * HOUR).name]);
  const small = [...of(11, 100), at(NOW - 11 * HOUR, 1)];
  expect(outdated(small, NOW)).toEqual([small[10]!.name, small[11]!.name]); // not an older one instead
});

test('thinning again and again leaves the same as thinning once', () => {
  let seed = 7;
  const random = () => (seed = (seed * 16_807) % 2_147_483_647) / 2_147_483_647;
  const times = Array.from({ length: 5000 }, () => NOW - Math.floor(random() ** 2 * 730 * DAY)).sort((a, b) => a - b);
  const all = [...new Set(times)].map(time => at(time));
  let kept: Kept[] = [];
  for (const next of all) {
    const gone = new Set(outdated([...kept, next], next.time));
    kept = [...kept, next].filter(({ name }) => !gone.has(name));
  }
  expect(staying(kept)).toEqual(staying(all));
  expect(kept.length).toBeLessThan(80);
});

test('two in the same hour both stay while they are among the 10 newest', () => {
  const pair = [at(NOW - 5 * 60_000), at(NOW - 60_000)];
  expect(outdated(pair, NOW)).toEqual([]);
  const later = [...pair, ...every(HOUR, 9, NOW + 9 * HOUR)];
  expect(outdated(later, NOW + 9 * HOUR)).toEqual([pair[0]!.name]);
});

test('one from the future, after the clock was set back, does no harm', () => {
  expect(outdated([at(NOW + DAY), at(NOW)], NOW)).toEqual([]);
});
