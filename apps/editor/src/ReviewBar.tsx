import { useEffect, useEffectEvent } from 'react';
import { answer, countOf, repeatMissed, show, startReview, type Review } from './review.ts';

interface Props {
  review: Review;
  onChange: (review: Review) => void;
  onFit: () => void;
  onClose: () => void;
}

/** Takes the place of what is beneath the map while topics are reviewed, and listens to the keyboard. */
export function ReviewBar({ review, onChange, onFit, onClose }: Props) {
  const { all, round, answers, at, isShown } = review;
  const missed = countOf(review, 'missed');

  const onKey = useEffectEvent((event: KeyboardEvent) => {
    if (event.ctrlKey || event.altKey || event.metaKey || document.querySelector('dialog[open]')) return;
    const isForButton = (event.key === 'Enter' || event.key === ' ') && (event.target as Element).closest?.('button') != null;
    if (isForButton) return;
    const next = { ' ': show, Enter: (now: Review) => answer(now, 'known'), Backspace: (now: Review) => answer(now, 'missed') }[event.key];
    if (!next && event.key !== 'Escape') return;
    event.preventDefault();
    if (event.repeat) return;
    if (next) onChange(next(review));
    else onClose();
  });
  useEffect(() => {
    const listener = (event: KeyboardEvent) => onKey(event);
    window.addEventListener('keydown', listener);
    return () => window.removeEventListener('keydown', listener);
  }, []);

  const button = (label: string, action: () => void, { hint, isPrimary = false }: { hint?: string; isPrimary?: boolean } = {}) => (
    <button key={label} type="button" className={isPrimary ? 'primary' : undefined} title={hint} onClick={action}>
      {label}
    </button>
  );
  const number = round.filter(key => answers.has(key)).length + 1;
  return (
    <footer className="bar review">
      <span role="status">{at === null ? `${countOf(review, 'known')} of ${all.length} known` : `${number} of ${round.length}`}</span>
      <span className="answers">
        {at !== null && !isShown && button('Show', () => onChange(show(review)), { hint: 'Space', isPrimary: true })}
        {at !== null && isShown && button('Knew it', () => onChange(answer(review, 'known')), { hint: 'Enter', isPrimary: true })}
        {at !== null && isShown && button('Missed it', () => onChange(answer(review, 'missed')), { hint: 'Backspace' })}
        {at === null && missed > 0 && button(`Repeat the ${missed} missed`, () => onChange(repeatMissed(review)), { isPrimary: true })}
        {at === null && button('Start again', () => onChange(startReview(all)))}
      </span>
      {button('Fit', onFit)}
      {button(at === null ? 'Close' : 'End review', onClose, { hint: 'Escape' })}
    </footer>
  );
}
