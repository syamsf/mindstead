import {
  addSheet,
  deleteSheet,
  duplicateSheet,
  moveSheet,
  renameSheet,
  sheetTitle,
  type Moment,
  type Sheet,
} from '@mindmap/core';
import { useEffect, useLayoutEffect, useRef, useState, type KeyboardEvent, type PointerEvent } from 'react';
import { Menu } from './Menu.tsx';

const DRAG_THRESHOLD = 4;

interface Props {
  sheets: Sheet[];
  current: number;
  onShow: (index: number) => void;
  onEdit: (change: (moment: Moment) => Moment | null) => void;
  /** Gives the focus back to the map. */
  onDone: () => void;
}

export function SheetTabs({ sheets, current, onShow, onEdit, onDone }: Props) {
  const [renaming, setRenaming] = useState<number | null>(null);
  const strip = useRef<HTMLDivElement>(null);
  const drag = useRef<{ index: number; startX: number; isDragging: boolean } | null>(null);
  /** While a tab is dragged, the position in front of which it would land. */
  const [gap, setGap] = useState<number | null>(null);

  useLayoutEffect(() => {
    strip.current!.querySelector('[aria-selected="true"]')?.scrollIntoView?.({ block: 'nearest', inline: 'nearest' });
  }, [current, sheets.length]);

  function endRename(index: number, title: string | null) {
    setRenaming(null);
    if (title !== null) onEdit(moment => renameSheet(moment, index, title));
  }

  function gapAt(x: number): number {
    const middles = [...strip.current!.querySelectorAll('.tab-item')].map(item => {
      const { left, width } = item.getBoundingClientRect();
      return left + width / 2;
    });
    return middles.filter(middle => middle < x).length;
  }
  function onPointerDown(event: PointerEvent, index: number) {
    // Fingers scroll the tabs. The menu moves them.
    drag.current = event.button === 0 && event.pointerType !== 'touch' ? { index, startX: event.clientX, isDragging: false } : null;
  }
  function onPointerMove(event: PointerEvent) {
    if (!drag.current || event.buttons === 0) return;
    if (!drag.current.isDragging) {
      if (Math.abs(event.clientX - drag.current.startX) <= DRAG_THRESHOLD) return;
      drag.current.isDragging = true;
      event.currentTarget.setPointerCapture(event.pointerId);
    }
    setGap(gapAt(event.clientX));
  }
  function onPointerUp(event: PointerEvent) {
    setGap(null);
    if (!drag.current?.isDragging) return;
    const from = drag.current.index;
    const to = gapAt(event.clientX);
    onEdit(moment => moveSheet(moment, from, to > from ? to - 1 : to));
  }
  function onClick(index: number) {
    // The end of a drag is also a click, by which time the tabs have changed places.
    if (!drag.current?.isDragging) onShow(index);
    drag.current = null;
  }

  return (
    <div className="tabs" ref={strip}>
      <div role="tablist" aria-label="Sheets" className="tab-list">
        {sheets.map((sheet, i) => {
          const title = sheetTitle(sheet, i);
          const mark = gap === i ? 'before' : gap === sheets.length && i === sheets.length - 1 ? 'after' : undefined;
          return (
            <div key={i} role="presentation" className="tab-item" data-drop={mark}>
              {renaming === i ? (
                <NameField title={title} onEnd={name => endRename(i, name)} onDone={onDone} />
              ) : (
                <button
                  type="button"
                  role="tab"
                  aria-selected={i === current}
                  onPointerDown={event => onPointerDown(event, i)}
                  onPointerMove={onPointerMove}
                  onPointerUp={onPointerUp}
                  onPointerCancel={() => {
                    drag.current = null;
                    setGap(null);
                  }}
                  onClick={() => onClick(i)}
                  onDoubleClick={() => setRenaming(i)}
                >
                  {title}
                </button>
              )}
              {i === current && renaming !== i && (
                <SheetMenu index={i} count={sheets.length} onRename={() => setRenaming(i)} onEdit={onEdit} onDone={onDone} />
              )}
            </div>
          );
        })}
      </div>
      <button type="button" onClick={() => onEdit(addSheet)}>
        + Sheet
      </button>
    </div>
  );
}

function NameField({ title, onEnd, onDone }: { title: string; onEnd: (name: string | null) => void; onDone: () => void }) {
  const input = useRef<HTMLInputElement>(null);
  useEffect(() => {
    input.current!.focus();
    input.current!.select();
  }, []);

  const hasEnded = useRef(false); // taking the focus away after Enter or Escape is not a second end
  function end(name: string | null) {
    if (hasEnded.current) return;
    hasEnded.current = true;
    onEnd(name);
  }

  function onKeyDown(event: KeyboardEvent<HTMLInputElement>) {
    if (event.nativeEvent.isComposing || event.keyCode === 229) return;
    if (event.key !== 'Enter' && event.key !== 'Escape') return;
    event.preventDefault();
    end(event.key === 'Enter' ? event.currentTarget.value : null);
    onDone();
  }

  return (
    <input
      ref={input}
      className="tab-name"
      aria-label="Sheet name"
      defaultValue={title}
      onKeyDown={onKeyDown}
      onBlur={event => {
        if (document.activeElement !== event.currentTarget) end(event.currentTarget.value);
      }}
    />
  );
}

interface MenuProps extends Pick<Props, 'onEdit' | 'onDone'> {
  index: number;
  count: number;
  onRename: () => void;
}

function SheetMenu({ index, count, onRename, onEdit, onDone }: MenuProps) {
  return (
    <Menu
      label="Sheet options"
      icon="up"
      onDone={onDone}
      items={[
        { label: 'Rename', action: onRename },
        { label: 'Duplicate', action: () => onEdit(moment => duplicateSheet(moment, index)) },
        { label: 'Move left', action: () => onEdit(moment => moveSheet(moment, index, index - 1)), isEnabled: index > 0 },
        { label: 'Move right', action: () => onEdit(moment => moveSheet(moment, index, index + 1)), isEnabled: index < count - 1 },
        { label: 'Delete', action: () => onEdit(moment => deleteSheet(moment, index)), isEnabled: count > 1 },
      ]}
    />
  );
}
