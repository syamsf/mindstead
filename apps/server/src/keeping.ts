/* Which earlier versions of a map stay. Knows nothing of files. */

export interface Kept {
  name: string;
  /** Milliseconds since 1970. */
  time: number;
  size: number;
}

const HOUR = 3_600_000;
const DAY = 24 * HOUR;
/** These stay however old or large they are. */
const NEWEST = 10;
const MOST_BYTES = 1024 ** 3;

const isoStart = (length: number) => (time: number) => new Date(time).toISOString().slice(0, length);
/** The last one of each stays for this long. In UTC, so that no hour comes twice and all servers agree. */
const SPANS = [
  { nameOf: isoStart('2026-12-26T10'.length), age: DAY },
  { nameOf: isoStart('2026-12-26'.length), age: 30 * DAY },
  { nameOf: isoStart('2026-12'.length), age: 365 * DAY },
];

/** The names of the versions that can go. */
export function outdated(kept: Kept[], now: number): string[] {
  const seen = SPANS.map(() => new Set<string>());
  let bytes = 0;
  let isFull = false;
  return kept
    .toSorted((a, b) => b.time - a.time)
    .filter(({ time, size }, index) => {
      // The newest comes first, so whatever is seen first is the last one of its hour, day or month.
      const isWanted = SPANS.map(({ nameOf, age }, i) => {
        const name = nameOf(time);
        const isLast = !seen[i]!.has(name);
        seen[i]!.add(name);
        return isLast && now - time < age;
      }).includes(true);
      if (index >= NEWEST && !isWanted) return true;
      isFull ||= index >= NEWEST && bytes + size > MOST_BYTES;
      if (isFull) return true;
      bytes += size;
      return false;
    })
    .map(({ name }) => name);
}
