import { expect, test } from 'vitest';
import type { Topic } from '@mindmap/core';
import { answer, coveredIn, pick, repeatMissed, reviewKeys, show, startReview, type Review } from '../src/review.ts';
import { t } from './helpers.tsx';

const KEYS = ['a', 'b', 'c'];
const know = (review: Review) => answer(show(review), 'known');
const miss = (review: Review) => answer(show(review), 'missed');

test('the order is a topic, then what is beneath it, without the one it starts at', () => {
  const rootTopic: Topic = t('root', t('a', t('a1', t('a11')), t('a2')), t('b'));
  rootTopic.children!.detached = [t('floating', t('beneath'))];
  rootTopic.children!.attached![0]!.children!.callout = [t('call')];
  expect(reviewKeys({ rootTopic }, 'r')).toEqual(['r.0', 'r.0.0', 'r.0.0.0', 'r.0.1', 'r.0.c0', 'r.1']);
  expect(reviewKeys({ rootTopic }, 'r.0')).toEqual(['r.0.0', 'r.0.0.0', 'r.0.1', 'r.0.c0']);
  expect(reviewKeys({ rootTopic }, 'f0')).toEqual(['f0.0']);
  expect(reviewKeys({ rootTopic }, 'r.1')).toEqual([]);
});

test('each one is shown, then answered, until none is left', () => {
  let review = startReview(KEYS);
  expect([review.at, review.isShown, [...coveredIn(review)]]).toEqual(['a', false, KEYS]);
  expect(answer(review, 'known')).toBe(review); // nobody can know what is not shown yet
  review = show(review);
  expect([review.at, review.isShown, [...coveredIn(review)]]).toEqual(['a', true, ['b', 'c']]);
  expect(show(review)).toBe(review);
  review = miss(know(review));
  expect([review.at, review.isShown, [...coveredIn(review)]]).toEqual(['c', false, ['c']]);
  review = know(review);
  expect([review.at, coveredIn(review).size, [...review.answers.values()]]).toEqual([null, 0, ['known', 'missed', 'known']]);
  expect([show(review), answer(review, 'known')]).toEqual([review, review]);
});

test('another covered one can be chosen, and those left out come later', () => {
  let review = pick(startReview(KEYS), 'c');
  expect(review.at).toBe('c');
  review = know(review);
  expect(review.at).toBe('a');
  expect(pick(review, 'c')).toBe(review); // it is not covered any more
  expect(pick(review, 'x')).toBe(review);
  // One that was shown and not answered is covered again.
  review = pick(show(review), 'b');
  expect([review.at, review.isShown, [...coveredIn(review)]]).toEqual(['b', false, ['a', 'b']]);
  expect(know(know(review)).at).toBeNull();
});

test('the missed ones can be repeated while the others stay as they are', () => {
  const ended = know(miss(know(startReview(KEYS))));
  let again = repeatMissed(ended);
  expect([again.round, again.at, [...coveredIn(again)], again.all]).toEqual([['b'], 'b', ['b'], KEYS]);
  again = know(again);
  expect([again.at, [...again.answers.values()].filter(result => result === 'known').length]).toEqual([null, 3]);
  expect(repeatMissed(again)).toBe(again);
});
