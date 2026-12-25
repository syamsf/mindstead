import type { Highlight, OutlineRow } from '@mindmap/core';
import { useImperativeHandle, useLayoutEffect, useRef, useState, type CSSProperties, type MouseEvent, type ReactNode, type Ref } from 'react';
import { useToday } from './due.ts';
import type { LinkState } from './links.ts';
import { OutlineLine, type LineActions } from './OutlineLine.tsx';

export interface Pick {
  /** With Shift, Ctrl or Cmd, for several lines. */
  isAdding: boolean;
  isTouch: boolean;
  isDouble: boolean;
}

export interface OutlineHandle {
  /** Scrolls until this line can be seen, below `covered` pixels that something lies over. */
  reveal(key: string, covered?: number): void;
  toTop(): void;
}

interface Props extends LineActions {
  ref?: Ref<OutlineHandle>;
  rows: OutlineRow[];
  selection: string[];
  highlight: Highlight | null;
  found: ReadonlySet<string>;
  target: string | null;
  links: ReadonlyMap<string, LinkState>;
  /** Only to look at. */
  isFixed: boolean;
  /** The line whose title is being typed, and what it is by now. */
  typing: { key: string; title: string } | null;
  onPick: (key: string, how: Pick) => void;
  /** A press beside the lines. */
  onLeave: () => void;
  /** Gets the place of the last selected title, for the field that receives what is typed. */
  children?: (place: CSSProperties | undefined) => ReactNode;
}

const MARGIN = 6;
const NOWHERE = { left: 0, top: 0, width: 0, height: 0 };

/** The sheet as an indented list, one line for each topic. */
export function OutlineView({ ref, rows, selection, highlight, found, target, links, isFixed, typing, onPick, onLeave, children, ...actions }: Props) {
  const view = useRef<HTMLDivElement>(null);
  const isTouch = useRef(false);
  const today = useToday();
  const last = selection.at(-1);
  const [place, setPlace] = useState(NOWHERE);

  const lineAt = (key: string) => view.current!.querySelector<HTMLElement>(`[data-key="${key}"]`);
  useImperativeHandle(ref, () => ({
    reveal(key, covered = 0) {
      const line = lineAt(key)?.getBoundingClientRect();
      if (!line) return;
      const { top, height } = view.current!.getBoundingClientRect();
      const [above, below] = [top + covered + MARGIN - line.top, line.bottom - (top + height - MARGIN)];
      if (above > 0) view.current!.scrollTop -= above;
      else if (below > 0) view.current!.scrollTop += Math.min(below, -above); // the beginning matters more than the end
    },
    toTop: () => void (view.current!.scrollTop = 0),
  }));

  const measure = () => {
    const title = last === undefined ? null : lineAt(last)?.querySelector<HTMLElement>('.line-title');
    if (!title) return;
    const [box, frame] = [title.getBoundingClientRect(), view.current!.getBoundingClientRect()];
    const next = { left: box.left - frame.left, top: box.top - frame.top + view.current!.scrollTop, width: box.width, height: box.height };
    setPlace(before => ((Object.keys(next) as (keyof typeof next)[]).every(side => before[side] === next[side]) ? before : next));
  };
  useLayoutEffect(measure);
  const latest = useRef(measure);
  useLayoutEffect(() => void (latest.current = measure));
  useLayoutEffect(() => {
    if (typeof ResizeObserver === 'undefined') return;
    const observer = new ResizeObserver(() => latest.current());
    observer.observe(view.current!);
    return () => observer.disconnect();
  }, []);

  function onClick(event: MouseEvent, isDouble = false) {
    const target = event.target as Element;
    if (target.closest('button, textarea')) return;
    const key = target.closest('[data-key]')?.getAttribute('data-key');
    if (key == null) return onLeave();
    onPick(key, { isAdding: event.shiftKey || event.ctrlKey || event.metaKey, isTouch: isTouch.current, isDouble });
  }

  const chosen = new Set(selection);
  return (
    <div
      ref={view}
      className="outline"
      onPointerDown={event => void (isTouch.current = event.pointerType === 'touch')}
      onClick={onClick}
      onDoubleClick={event => !isTouch.current && onClick(event, true)}
    >
      <div role="tree" aria-label="Outline" aria-multiselectable="true">
        {rows.map(row => (
          <OutlineLine
            key={row.key}
            row={row}
            today={today}
            isSelected={chosen.has(row.key)}
            isFound={found.has(row.key)}
            isTarget={target === row.key}
            isDimmed={highlight !== null && highlight.faded.has(row.key) && !highlight.holding.has(row.key)}
            isFixed={isFixed}
            link={links.get(row.key) ?? null}
            typed={typing?.key === row.key ? typing.title : null}
            {...actions}
          />
        ))}
      </div>
      {children?.(place)}
    </div>
  );
}
