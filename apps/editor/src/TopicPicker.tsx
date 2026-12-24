import { listTopics, sheetTitle, type ListedTopic, type Workbook } from '@mindmap/core';
import { useEffect, useId, useMemo, useRef, useState, type KeyboardEvent } from 'react';
import { Dialog } from './Dialog.tsx';

/** More would only make the list slow. Typing finds the rest. */
const MOST = 200;

interface Props {
  workbook: Workbook;
  /** Whether a topic is offered. */
  isOffered: (topic: ListedTopic) => boolean;
  onChoose: (topic: ListedTopic) => void;
  onCancel: () => void;
}

const simplified = (text: string) => text.normalize('NFC').toLowerCase();

/** Finds a topic on any sheet by its text. */
export function TopicPicker({ workbook, isOffered, onChoose, onCancel }: Props) {
  const listId = useId();
  const search = useRef<HTMLInputElement>(null);
  const list = useRef<HTMLUListElement>(null);
  const [text, setText] = useState('');
  const [at, setAt] = useState(0);
  const all = useMemo(() => listTopics(workbook).filter(isOffered).map(topic => ({ topic, found: simplified(topic.title) })), [workbook]);
  const words = simplified(text).split(/\s+/).filter(Boolean);
  const matching = all.filter(({ found }) => words.every(word => found.includes(word)));
  const shown = matching.slice(0, MOST).map(({ topic }) => topic);

  useEffect(() => void search.current!.focus(), []);
  useEffect(() => {
    // Not given back: Chrome answers with a promise, which React would take for a way to clean up.
    list.current?.querySelector('[aria-selected="true"]')?.scrollIntoView?.({ block: 'nearest' });
  }, [at, text]);

  function onKeyDown(event: KeyboardEvent) {
    if (event.nativeEvent.isComposing) return;
    const step = { ArrowDown: 1, ArrowUp: -1 }[event.key];
    if (step && shown.length > 0) setAt((at + step + shown.length) % shown.length);
    else if (event.key === 'Enter' && shown[at]) onChoose(shown[at]);
    else return;
    event.preventDefault();
  }

  return (
    <Dialog title="Link to a topic" onCancel={onCancel}>
      <div className="picker">
        <input
          ref={search}
          type="text"
          role="combobox"
          aria-label="Find a topic"
          aria-expanded="true"
          aria-controls={listId}
          aria-activedescendant={shown[at] ? `${listId}-${at}` : undefined}
          placeholder="Find a topic"
          autoComplete="off"
          value={text}
          onChange={event => {
            setText(event.target.value);
            setAt(0);
          }}
          onKeyDown={onKeyDown}
        />
        <ul ref={list} id={listId} role="listbox" aria-label="Topics to link to">
          {shown.map((topic, i) => (
            <li key={`${topic.sheetIndex} ${topic.key}`} id={`${listId}-${i}`} role="option" aria-selected={i === at} onClick={() => onChoose(topic)}>
              <span className="one-line">{topic.title.trim() || 'Untitled'}</span>
              <small className="quiet one-line">{whereIs(topic, workbook)}</small>
            </li>
          ))}
        </ul>
        {shown.length === 0 && <p className="quiet">No topic has this text.</p>}
        {matching.length > MOST && <p className="quiet">{`${(matching.length - MOST).toLocaleString('en')} more. Type to find them.`}</p>}
      </div>
      <div className="dialog-buttons">
        <button type="button" onClick={onCancel}>
          Cancel
        </button>
      </div>
    </Dialog>
  );
}

function whereIs({ sheetIndex, parent }: ListedTopic, { sheets }: Workbook): string {
  const sheet = sheets.length > 1 ? [sheetTitle(sheets[sheetIndex]!, sheetIndex)] : [];
  return [...sheet, ...(parent?.trim() ? [parent] : [])].join(' › ');
}
