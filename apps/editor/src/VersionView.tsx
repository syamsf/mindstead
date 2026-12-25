import { attachmentOf, compareWorkbooks, linkOf, outlineRows, parentKey, sheetTitle, topicAt, unfoldAll, type Aspect, type ContentFlag, type MapChange, type TopicPlace, type Workbook } from '@mindmap/core';
import { useCallback, useId, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { download } from './files.ts';
import { linkState } from './links.ts';
import { MapView } from './MapView.tsx';
import { OutlineView } from './OutlineView.tsx';
import type { Pictures } from './pictures.ts';
import type { SceneOf } from './scenes.ts';
import { PictureAddress } from './Shapes.tsx';
import { fit, type Viewport } from './viewport.ts';

export type VersionPart = 'changes' | 'map' | 'outline';

interface Props {
  before: Workbook;
  pictures: Pictures;
  sceneOf: SceneOf;
  /** The map as it is now. */
  now: Workbook;
  /** What to show. In a wide window the changes are always there as well. */
  part: VersionPart;
  isPhone: boolean;
  onPutBack: (what: TopicPlace | { sheetIndex: number }) => void;
}

/** More would only make the list slow. */
const MOST = 200;
const PHONE_MARGIN = 14;
const NOTHING: string[] = [];
const ignore = () => {};

/** An earlier version of a map, only to look at, and what is different by now. */
export function VersionView({ before, pictures, sceneOf, now, part, isPhone, onPutBack }: Props) {
  const { changes, isOtherwiseDifferent } = useMemo(() => compareWorkbooks(before, now), [before, now]);
  // At first the sheet where something is different.
  const [sheetIndex, setSheetIndex] = useState(() => Math.max(0, ...changes.flatMap(change => placeBefore(change)?.sheetIndex ?? []).slice(0, 1)));
  return (
    <div className="version">
      {(!isPhone || part === 'changes') && <Changes changes={changes} isOtherwiseDifferent={isOtherwiseDifferent} now={now} before={before} onPutBack={onPutBack} />}
      {(!isPhone || part !== 'changes') && (
        <div className="version-sheet">
          {before.sheets.length > 1 && (
            <select aria-label="Sheet" value={sheetIndex} onChange={event => setSheetIndex(Number(event.target.value))}>
              {before.sheets.map((sheet, i) => (
                <option key={i} value={i}>
                  {sheetTitle(sheet, i)}
                </option>
              ))}
            </select>
          )}
          <PictureAddress value={pictures.urlOf}>
            <OldSheet key={sheetIndex} before={before} sheetIndex={sheetIndex} changes={changes} sceneOf={sceneOf} isOutline={part === 'outline'} isPhone={isPhone} />
          </PictureAddress>
        </div>
      )}
    </div>
  );
}

/* ---------- what is different ---------- */

const ASPECTS: Record<Aspect, string> = {
  title: 'title',
  note: 'note',
  labels: 'labels',
  markers: 'markers',
  task: 'task',
  link: 'link',
  picture: 'picture',
  look: 'look',
  place: 'place',
};
const GROUPS: { title: string; kinds: MapChange['kind'][] }[] = [
  { title: 'Added', kinds: ['sheet-added', 'added'] },
  { title: 'Changed', kinds: ['changed'] },
  { title: 'Deleted', kinds: ['sheet-deleted', 'deleted'] },
];
const amount = (count: number) => count.toLocaleString('en');

interface ChangesProps extends Pick<Props, 'before' | 'now' | 'onPutBack'> {
  changes: MapChange[];
  isOtherwiseDifferent: boolean;
}

function Changes({ changes, isOtherwiseDifferent, before, now, onPutBack }: ChangesProps) {
  const id = useId();
  return (
    <section className="changes" aria-label="Changes">
      {changes.length > 0 && <p className="quiet">What is different by now:</p>}
      {changes.length === 0 && <p>No topic was added, changed or deleted since then.</p>}
      {changes.length === 0 && isOtherwiseDifferent && <p>Only the order or the look of the sheet differs.</p>}
      {GROUPS.map(({ title, kinds }) => {
        const own = changes.filter(({ kind }) => kinds.includes(kind));
        if (own.length === 0) return null;
        return (
          <div key={title}>
            <h3 id={`${id}-${title}`}>{`${title} (${amount(own.length)})`}</h3>
            <ul aria-labelledby={`${id}-${title}`}>
              {own.slice(0, MOST).map(change => (
                <Line key={nameOf(change)} change={change} sheets={(change.kind === 'deleted' ? before : now).sheets} onPutBack={onPutBack} />
              ))}
            </ul>
            {own.length > MOST && <p className="quiet">{`${amount(own.length - MOST)} more`}</p>}
          </div>
        );
      })}
    </section>
  );
}

/** Different for each change of a comparison. */
function nameOf(change: MapChange): string {
  if ('sheetIndex' in change) return `${change.kind} ${change.sheetIndex}`;
  const { sheetIndex, key } = change.kind === 'changed' ? change.after : change.place;
  return `${change.kind} ${sheetIndex} ${key}`;
}

function Line({ change, sheets, onPutBack }: { change: MapChange; sheets: Workbook['sheets']; onPutBack: Props['onPutBack'] }) {
  const id = useId();
  const what = change.kind === 'deleted' ? change.place : change.kind === 'sheet-deleted' ? { sheetIndex: change.sheetIndex } : null;
  return (
    <li>
      <div className="change">
        <span id={id} className="change-title">
          {change.title.trim() || 'Untitled'}
        </span>
        {describe(change).map(text => (
          <small key={text}>{text}</small>
        ))}
        {'above' in change && <small className="quiet one-line">{whereIs(change, sheets)}</small>}
      </div>
      {what && (
        <button type="button" aria-describedby={id} onClick={() => onPutBack(what)}>
          Put back
        </button>
      )}
    </li>
  );
}

function describe(change: MapChange): string[] {
  if ('sheetIndex' in change) return [`Sheet with ${amount(change.count)} ${change.count === 1 ? 'topic' : 'topics'}`];
  if (change.kind !== 'changed') return change.count > 0 ? [`and ${amount(change.count)} beneath it`] : [];
  const others = new Intl.ListFormat('en').format(change.aspects.filter(aspect => aspect !== 'title').map(aspect => ASPECTS[aspect]));
  return [...(change.oldTitle === null ? [] : [`Was “${change.oldTitle.trim() || 'Untitled'}”`]), ...(others ? [others.charAt(0).toUpperCase() + others.slice(1)] : [])];
}

function whereIs(change: Exclude<MapChange, { sheetIndex: number }>, sheets: Workbook['sheets']): string {
  const { sheetIndex } = change.kind === 'changed' ? change.after : change.place;
  const sheet = sheets.length > 1 ? [sheetTitle(sheets[sheetIndex]!, sheetIndex)] : [];
  return [...sheet, ...change.above.map(title => title.trim() || 'Untitled')].join(' › ');
}

/* ---------- the sheet as it was ---------- */

const placeBefore = (change: MapChange): TopicPlace | null => (change.kind === 'changed' ? change.before : change.kind === 'deleted' ? change.place : null);

interface SheetProps extends Pick<Props, 'before' | 'sceneOf' | 'isPhone'> {
  sheetIndex: number;
  changes: MapChange[];
  isOutline: boolean;
}

function OldSheet({ before, sheetIndex, changes, sceneOf, isOutline, isPhone }: SheetProps): ReactNode {
  // Nothing can be expanded here, and nothing should be overlooked.
  const sheet = useMemo(() => unfoldAll(before.sheets[sheetIndex]!, 'r'), [before, sheetIndex]);
  const scene = useMemo(() => sceneOf(sheet), [sceneOf, sheet]);
  const rows = useMemo(() => (isOutline ? outlineRows(sheet, 'r') : []), [isOutline, sheet]);
  const marked = useMemo(() => markedIn(changes, sheetIndex, scene.nodes.map(({ key }) => key)), [changes, sheetIndex, scene]);
  const links = useMemo(
    // A link to another topic would lead away from here.
    () => new Map(scene.nodes.flatMap(({ key, topic }) => (linkOf(topic) && linkOf(topic)!.kind !== 'topic' ? [[key, linkState(topic, () => undefined)!] as const] : []))),
    [scene],
  );
  const onFlag = useCallback(
    (key: string, flag: ContentFlag) => {
      const topic = topicAt(sheet, key);
      const link = topic && linkOf(topic);
      const file = topic && attachmentOf(topic, before.entries);
      if (flag === 'link' && link?.kind === 'web') window.open(link.address, '_blank', 'noopener,noreferrer');
      if (flag === 'attachment' && file?.bytes) download(file.bytes, file.name);
    },
    [sheet, before],
  );

  const canvas = useRef<HTMLDivElement>(null);
  const [viewport, setViewport] = useState<Viewport>({ scale: 1, x: 0, y: 0 });
  useLayoutEffect(() => {
    if (isOutline) return;
    const { width, height } = canvas.current!.getBoundingClientRect();
    setViewport(fit(scene.bounds, { w: width, h: height }, isPhone ? PHONE_MARGIN : undefined));
  }, [scene, isOutline, isPhone]);

  const shared = { selection: NOTHING, highlight: null, target: null, links, isFixed: true, onFold: ignore, onTick: ignore, onFlag };
  return (
    <div ref={canvas} className="canvas">
      {isOutline ? (
        <OutlineView {...shared} rows={rows} found={marked} typing={null} onPick={ignore} onLeave={ignore} />
      ) : (
        <MapView
          {...shared}
          scene={scene}
          outlined={marked}
          viewport={viewport}
          isTyping={false}
          onViewport={setViewport}
          onSelect={ignore}
          onMove={ignore}
          onEditTitle={ignore}
          onAddFloating={ignore}
          relatingFrom={null}
          onRelate={ignore}
        />
      )}
    </div>
  );
}

/** Those of the topics that were changed or deleted since. What moved elsewhere before the topic above it was deleted is still there. */
function markedIn(changes: MapChange[], sheetIndex: number, keys: string[]): ReadonlySet<string> {
  const isGone = new Map<string, boolean>();
  for (const change of changes) {
    const place = placeBefore(change);
    if (place?.sheetIndex !== sheetIndex) continue;
    if (change.kind === 'deleted') isGone.set(place.key, true);
    else if (change.kind === 'changed' && change.aspects.includes('place')) isGone.set(place.key, false);
  }
  const changed = new Set(changes.flatMap(change => (change.kind === 'changed' && change.before.sheetIndex === sheetIndex ? [change.before.key] : [])));
  return new Set(
    keys.filter(key => {
      if (changed.has(key)) return true;
      for (let at: string | null = key; at !== null; at = parentKey(at)) if (isGone.has(at)) return isGone.get(at);
      return false;
    }),
  );
}
