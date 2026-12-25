import { attachmentOf, contentFlags, drawCheck, drawFlag, ICON_SIZE, imageOf, labelsOf, markersOf, shownNote, taskOf, titleOf, type ContentFlag, type Day, type OutlineRow } from '@mindmap/core';
import { memo, use, type ReactNode } from 'react';
import { dayOf, spoken } from './due.ts';
import type { LinkState } from './links.ts';
import { MarkerIcon } from './panel/MarkerPicker.tsx';
import { PictureAddress, Shapes } from './Shapes.tsx';

/** What can be done with a line. These must stay the same functions, or every line is drawn again. */
export interface LineActions {
  onFold: (key: string, isFolded: boolean) => void;
  onTick: (key: string) => void;
  onFlag: (key: string, flag: ContentFlag) => void;
}

interface Props extends LineActions {
  row: OutlineRow;
  today: Day;
  isSelected: boolean;
  /** One of those that were found, for example. */
  isFound: boolean;
  /** Where files would go if they were let go now. */
  isTarget: boolean;
  /** Not among the highlighted topics. */
  isDimmed: boolean;
  /** Without what changes the map or opens the panel. */
  isFixed: boolean;
  link: LinkState | null;
  /** The title being typed over this line, which has to have the same height. */
  typed: string | null;
}

/** Deeper lines are not indented any further, or there would be no room for their titles. */
const DEEPEST = 8;
const FLAG = 14;

export const OutlineLine = memo(function OutlineLine({ row, today, isSelected, isFound, isTarget, isDimmed, isFixed, link, typed, onFold, onTick, onFlag }: Props) {
  const { key, topic, depth, kind, hiddenCount, canFold } = row;
  const title = titleOf(topic);
  const task = taskOf(topic);
  const day = task && dayOf(task);
  const progress = task?.kind === 'plan' ? Math.round(task.progress * 100) : null;
  const note = shownNote(topic);
  const image = imageOf(topic);
  const flags = contentFlags(topic);
  const isFolded = hiddenCount > 0;
  const classes = ['line', isFound && 'found', isTarget && 'target', isDimmed && 'dimmed', depth === 0 && 'top'].filter(Boolean).join(' ');

  const flagButton = (flag: ContentFlag, label: string, isBroken = false) => (
    <button key={flag} type="button" className={isBroken ? 'icon broken-link' : 'icon'} aria-label={label} title={label} onClick={() => onFlag(key, flag)}>
      <FlagIcon flag={flag} />
    </button>
  );
  return (
    <div role="treeitem" data-key={key} data-kind={kind} aria-level={depth + 1} aria-selected={isSelected} aria-expanded={canFold ? !isFolded : undefined} className={classes} style={{ '--depth': Math.min(depth, DEEPEST) } as object}>
      {canFold && !isFixed ? (
        <button type="button" className="fold-line" aria-label={isFolded ? `Show ${hiddenCount} hidden ${hiddenCount === 1 ? 'topic' : 'topics'}` : 'Collapse'} onClick={() => onFold(key, !isFolded)}>
          <svg width="12" height="12" viewBox="0 0 12 12" aria-hidden="true">
            <path d={isFolded ? 'M4 2l4 4-4 4' : 'M2 4l4 4 4-4'} fill="none" stroke="currentColor" strokeWidth="1.6" />
          </svg>
        </button>
      ) : (
        <span className="fold-line" />
      )}
      <div className="line-body">
        {task?.kind === 'check' && <Check isDone={task.isDone} onTick={isFixed ? null : () => onTick(key)} />}
        {markersOf(topic).map(id => (
          <MarkerIcon key={id} id={id} />
        ))}
        {image && <Small address={image.name === null ? null : `xap:${image.name}`} />}
        <span className="line-title">{typed === null ? title : typed + (typed === '' || typed.endsWith('\n') ? '\u200b' : '')}</span>
        {isFolded && <span className="count">{hiddenCount}</span>}
        {progress !== null && progress > 0 && <span className="quiet">{`${progress}%`}</span>}
        {day != null && (
          <time className="quiet" dateTime={day}>
            {`${task?.kind === 'plan' && task.due === null ? 'from ' : ''}${spoken(day, today)}`}
          </time>
        )}
        {labelsOf(topic).map((label, i) => (
          <span key={i} className="line-label">
            {label}
          </span>
        ))}
        {!isFixed && (flags.includes('note') || note !== '') && flagButton('note', 'Open the note')}
        {flags.includes('attachment') && flagButton('attachment', `Save the file ${attachmentOf(topic, {})?.name}`)}
        {link && flagButton('link', link.label, link.isBroken)}
        {flags.includes('audio') && <FlagIcon flag="audio" />}
        {note !== '' && <span className="line-note">{note}</span>}
      </div>
    </div>
  );
}, looksTheSame);

function looksTheSame(a: Props, b: Props): boolean {
  const isSameRow = a.row === b.row || (Object.keys(a.row) as (keyof OutlineRow)[]).every(field => a.row[field] === b.row[field]);
  const isSameLink = a.link?.label === b.link?.label && a.link?.isBroken === b.link?.isBroken;
  return isSameRow && isSameLink && (Object.keys(a) as (keyof Props)[]).every(name => name === 'row' || name === 'link' || a[name] === b[name]);
}

function Check({ isDone, onTick }: { isDone: boolean; onTick: (() => void) | null }): ReactNode {
  const icon = (
    <svg width={ICON_SIZE} height={ICON_SIZE} viewBox="0 0 16 16" aria-hidden="true">
      <Shapes shapes={[drawCheck(isDone, 0, 0)]} />
    </svg>
  );
  if (!onTick) return icon;
  return (
    <button type="button" role="checkbox" aria-label="Done" aria-checked={isDone} className="icon" onClick={onTick}>
      {icon}
    </button>
  );
}

const FlagIcon = ({ flag }: { flag: ContentFlag }) => (
  <svg width={FLAG} height={FLAG} viewBox={`0 0 ${FLAG} ${FLAG}`} aria-hidden="true">
    <Shapes shapes={[drawFlag(flag, { x: 0, y: 0 }, 'currentColor')]} />
  </svg>
);

function Small({ address }: { address: string | null }) {
  const urlOf = use(PictureAddress);
  const url = address === null ? null : urlOf(address);
  return url === null ? null : <img className="line-picture" src={url} alt="" draggable={false} />;
}
