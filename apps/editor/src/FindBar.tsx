import type { Found, TopicText } from '@mindmap/core';
import type { KeyboardEvent, MouseEvent, Ref } from 'react';

interface Props {
  ref: Ref<HTMLInputElement>;
  text: string;
  count: number;
  /** Which of the matches is selected, from 1, or 0 for none. */
  number: number;
  onText: (text: string) => void;
  onGo: (direction: 1 | -1) => void;
  onClose: () => void;
}

/** The field for finding topics, which lies over the map. */
export function FindBar({ ref, text, count, number, onText, onGo, onClose }: Props) {
  function onKeyDown(event: KeyboardEvent) {
    if (event.nativeEvent.isComposing || event.keyCode === 229) return;
    if (event.key === 'Enter') onGo(event.shiftKey ? -1 : 1);
    else if (event.key === 'Escape') onClose();
    else return;
    event.preventDefault();
  }
  /** The buttons leave the focus where it is, or the keyboard of a phone would go away. */
  function onMouseDown(event: MouseEvent) {
    event.stopPropagation();
    if (!(event.target instanceof HTMLInputElement)) event.preventDefault();
  }
  const button = (label: string, icon: string, action: () => void, isEnabled = true) => (
    <button type="button" aria-label={label} title={label} disabled={!isEnabled} onClick={action}>
      <svg width="14" height="14" viewBox="0 0 14 14" aria-hidden="true">
        <path d={icon} fill="none" stroke="currentColor" strokeWidth="1.6" />
      </svg>
    </button>
  );
  return (
    <div className="find" role="search" onMouseDown={onMouseDown}>
      <input ref={ref} type="search" aria-label="Find in this map" placeholder="Find" autoComplete="off" enterKeyHint="next" value={text} onChange={event => onText(event.target.value)} onKeyDown={onKeyDown} />
      <span className="quiet" role="status">
        {text.trim() === '' ? '' : count === 0 ? 'Nothing found' : number > 0 ? `${number} of ${count}` : `${count} found`}
      </span>
      {button('Previous', 'M3 9l4-4 4 4', () => onGo(-1), count > 0)}
      {button('Next', 'M3 5l4 4 4-4', () => onGo(1), count > 0)}
      {button('Close', 'M3 3l8 8M11 3l-8 8', onClose)}
    </div>
  );
}

/** Where in the list the topic is that is selected. Without one, just before the first topic of the sheet in view. */
function placeAmong(texts: TopicText[], sheetIndex: number, key: string | undefined): number {
  const at = texts.findIndex(text => text.sheetIndex === sheetIndex && text.key === key);
  return at !== -1 ? at : texts.findIndex(text => text.sheetIndex === sheetIndex) - 0.5;
}

/** The match before or after the selected topic, around the end. */
export function matchBeside(texts: TopicText[], matches: Found[], sheetIndex: number, key: string | undefined, direction: 1 | -1): Found | null {
  const from = placeAmong(texts, sheetIndex, key);
  const places = new Map(texts.map((text, i) => [`${text.sheetIndex} ${text.key}`, i]));
  const isBeyond = (match: Found) => (places.get(`${match.sheetIndex} ${match.key}`)! - from) * direction > 0;
  return (direction === 1 ? (matches.find(isBeyond) ?? matches[0]) : (matches.findLast(isBeyond) ?? matches.at(-1))) ?? null;
}
