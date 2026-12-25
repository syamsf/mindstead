import { isWithin, listTopics, type Sheet } from '@mindmap/core';

/** Going through topics that are covered, and saying of each whether one knew it. Nothing of this is kept. */
export interface Review {
  /** The keys of all topics of this review, in reading order. */
  all: string[];
  /** Those of this round. */
  round: string[];
  answers: ReadonlyMap<string, 'known' | 'missed'>;
  /** The next one, or null at the end. */
  at: string | null;
  /** Whether that one is uncovered already. */
  isShown: boolean;
}

/** Each topic beneath `start`, followed by what is beneath it. */
export function reviewKeys(sheet: Sheet, start: string): string[] {
  return listTopics({ sheets: [sheet], entries: {} }).flatMap(({ key }) => (key !== start && isWithin(key, start) ? [key] : []));
}

export function startReview(keys: string[]): Review {
  return { all: keys, round: keys, answers: new Map(), at: keys[0] ?? null, isShown: false };
}

export function show(review: Review): Review {
  return review.at === null || review.isShown ? review : { ...review, isShown: true };
}

/** Goes on to the next one without an answer, around the end. */
export function answer(review: Review, result: 'known' | 'missed'): Review {
  const { round, at, isShown } = review;
  if (at === null || !isShown) return review;
  const answers = new Map(review.answers).set(at, result);
  const place = round.indexOf(at);
  const next = [...round.slice(place + 1), ...round.slice(0, place)].find(key => !answers.has(key));
  return { ...review, answers, at: next ?? null, isShown: false };
}

/** Goes on with another one that is covered. */
export function pick(review: Review, key: string): Review {
  return key !== review.at && coveredIn(review).has(key) ? { ...review, at: key, isShown: false } : review;
}

export const countOf = ({ all, answers }: Review, result: 'known' | 'missed') => all.filter(key => answers.get(key) === result).length;

/** Another round with those that were missed, while the others stay uncovered. */
export function repeatMissed(review: Review): Review {
  const round = review.all.filter(key => review.answers.get(key) === 'missed');
  if (round.length === 0) return review;
  const answers = new Map([...review.answers].filter(([, result]) => result === 'known'));
  return { ...review, round, answers, at: round[0]!, isShown: false };
}

export function coveredIn({ round, answers, at, isShown }: Review): Set<string> {
  return new Set(round.filter(key => !answers.has(key) && !(key === at && isShown)));
}
