import { childrenOf, detached, piecesOf, summariesOf, type Topic, type What } from '@mindmap/core';
import { useEffect, useMemo, useRef, useState, type FormEvent, type ReactNode } from 'react';
import { Dialog } from './Dialog.tsx';
import { NoFont } from './export/fonts.ts';
import { DoesNotFit, pictureSizes, runExport, type Choices, type Format, type View } from './export/run.ts';
import { download } from './files.ts';

interface Props {
  view: View;
  name: string;
  onClose: () => void;
}

type State =
  | { kind: 'choosing' }
  | { kind: 'busy'; number: number; total: number }
  | { kind: 'too-large'; scale: number; file: string | null; works: number | null }
  | { kind: 'failed'; isOffline: boolean };

const FORMATS: { value: Format; label: string }[] = [
  { value: 'png', label: 'PNG' },
  { value: 'svg', label: 'SVG' },
  { value: 'pdf', label: 'PDF' },
  { value: 'md', label: 'Markdown' },
  { value: 'xmind', label: '.xmind' },
];

export function ExportDialog({ view, name, onClose }: Props) {
  const [choices, setChoices] = useState<Choices>({ what: 'map', format: 'png', scale: 2, isTransparent: false, keepsHighlight: true });
  const [state, setState] = useState<State>({ kind: 'choosing' });
  const running = useRef<AbortController>(null);
  useEffect(() => () => running.current?.abort(), []);

  const choose = (change: Partial<Choices>) => {
    setChoices({ ...choices, ...change });
    setState({ kind: 'choosing' });
  };
  const { what, format, scale } = choices;
  const isBusy = state.kind === 'busy';
  const isPicture = format === 'png' || format === 'svg';
  const isPdf = format === 'pdf';
  const isWhole = view.root === 'r';
  const counts = useMemo(() => {
    const count = (each: What) => piecesOf(view, name, each).length;
    return { selected: count('selected'), branches: count('branches'), sheets: count('sheets') };
  }, [view, name]);
  const leftOut = useMemo(() => inNoBranch(view.workbook.sheets[view.sheetIndex]!.rootTopic), [view]);

  async function run(chosen: Choices) {
    if (running.current) return;
    const controller = new AbortController();
    running.current = controller;
    setChoices(chosen);
    try {
      const onProgress = (number: number, total: number) => setState({ kind: 'busy', number, total });
      const file = await runExport(view, name, chosen, onProgress, controller.signal);
      download(file.bytes, file.name);
      onClose();
    } catch (error) {
      if (controller.signal.aborted) return setState({ kind: 'choosing' });
      if (error instanceof DoesNotFit) return setState({ kind: 'too-large', scale: chosen.scale, file: error.file, works: error.works });
      console.warn('The export failed', error);
      setState({ kind: 'failed', isOffline: error instanceof NoFont });
    } finally {
      running.current = null;
    }
  }
  function onSubmit(event: FormEvent) {
    event.preventDefault();
    void run(choices);
  }
  /** Stops the export, or closes the window if there is none. */
  function onCancel() {
    if (running.current) running.current.abort();
    else onClose();
  }

  const option = (value: What, label: string, count?: number) => (
    <Choice group="what" isChosen={what === value} isDisabled={count === 0} onChoose={() => choose({ what: value })}>
      {label}
      {count ? ` (${value === 'selected' ? filesOf(count, isPdf) : count})` : ''}
    </Choice>
  );
  return (
    <Dialog title="Export" onCancel={onCancel}>
      <form onSubmit={onSubmit}>
        <fieldset disabled={isBusy}>
          <Group label="What" isColumn>
            {option('map', isWhole ? 'This sheet' : 'This branch')}
            {option('selected', 'Selected topics', counts.selected)}
            {isWhole && option('branches', isPdf ? 'One page per main branch' : 'One file per main branch', counts.branches)}
            {isWhole && option('sheets', 'All sheets', counts.sheets)}
            {what === 'branches' && leftOut && <p className="quiet">{leftOut} belong to no branch, so they are {isPdf ? 'on none of the pages' : 'in none of the files'}.</p>}
          </Group>
          <Group label="Format">
            {FORMATS.map(({ value, label }) => (
              <Choice key={value} group="format" isChosen={format === value} onChoose={() => choose({ format: value })}>
                {label}
              </Choice>
            ))}
          </Group>
          {format === 'png' && (
            <Group label="Size">
              {[1, 2, 3].map(value => (
                <Choice key={value} group="scale" isChosen={scale === value} onChoose={() => choose({ scale: value })}>
                  {`${value}x`}
                </Choice>
              ))}
              <Pixels view={view} name={name} what={what} scale={scale} />
            </Group>
          )}
          {(isPicture || (isPdf && view.chosen.length > 0)) && (
            <div className="options">
              {isPicture && (
                <label className="check">
                  <input type="checkbox" checked={choices.isTransparent} onChange={event => choose({ isTransparent: event.target.checked })} />
                  Transparent background
                </label>
              )}
              {view.chosen.length > 0 && (
                <label className="check">
                  <input type="checkbox" checked={choices.keepsHighlight} onChange={event => choose({ keepsHighlight: event.target.checked })} />
                  Keep highlight
                </label>
              )}
            </div>
          )}
        </fieldset>
        {state.kind === 'too-large' && (
          <div className="problem" role="alert">
            <p>{explainSize(state)}</p>
            <div className="dialog-buttons">
              {state.works !== null && (
                <button type="button" onClick={() => void run({ ...choices, scale: state.works! })}>
                  Use {state.works}x
                </button>
              )}
              <button type="button" onClick={() => void run({ ...choices, format: 'svg' })}>
                Use SVG
              </button>
            </div>
          </div>
        )}
        {state.kind === 'failed' && (
          <p className="problem" role="alert">
            That did not work.{' '}
            {state.isOffline ? 'Check the connection and try again.' : 'The browser may be short of memory. Try fewer files, or a smaller size.'}
          </p>
        )}
        <div className="dialog-buttons">
          {isBusy && (
            <span className="quiet progress" role="status">
              {state.total > 1 ? `${state.number} of ${state.total}` : 'Exporting…'}
            </span>
          )}
          <button type="button" onClick={onCancel}>
            Cancel
          </button>
          <button type="submit" className="primary" disabled={isBusy}>
            Export
          </button>
        </div>
      </form>
    </Dialog>
  );
}

/** A PDF has a page for each instead. */
function filesOf(count: number, isPdf: boolean): string {
  if (count === 1) return '1 file';
  return isPdf ? `1 file with ${count} pages` : `${count} files`;
}

/** Which topics are not in any file if there is one for each main branch. */
function inNoBranch(central: Topic): string {
  const kinds = [
    detached(central).length > 0 && 'floating topics',
    summariesOf(central).length > 0 && 'summaries of main branches',
    childrenOf(central).some(({ list }) => list === 'callout') && 'callouts of the central topic',
  ].filter(kind => kind !== false);
  const text = new Intl.ListFormat('en').format(kinds);
  return text.charAt(0).toUpperCase() + text.slice(1);
}

function explainSize({ scale, file, works }: Extract<State, { kind: 'too-large' }>): string {
  const subject = file === null ? 'This map' : `“${file.trim() || 'Untitled'}”`;
  if (works === null) return `${subject} is too large for a picture in this browser. SVG has no such limit.`;
  return `${subject} is too large for a ${scale}x picture in this browser. ${works}x works${file === null ? '' : ' for all files'}.`;
}

function Pixels({ view, name, what, scale }: { view: View; name: string; what: What; scale: number }) {
  const sizes = useMemo(() => pictureSizes(view, name, what), [view, name, what]);
  const pixels = (value: number) => Math.round(value * scale).toLocaleString('en');
  const [w, h] = [Math.max(...sizes.map(size => size.w)), Math.max(...sizes.map(size => size.h))];
  return (
    <span className="quiet pixels">
      {sizes.length > 1 && 'Up to '}
      {`${pixels(w)} × ${pixels(h)} pixels`}
    </span>
  );
}

function Group({ label, isColumn = false, children }: { label: string; isColumn?: boolean; children: ReactNode }) {
  return (
    <div className="options" role="radiogroup" aria-label={label}>
      <span className="options-label">{label}</span>
      <div className={isColumn ? 'options-list column' : 'options-list'}>{children}</div>
    </div>
  );
}

interface ChoiceProps {
  group: string;
  isChosen: boolean;
  isDisabled?: boolean;
  onChoose: () => void;
  children: ReactNode;
}

function Choice({ group, isChosen, isDisabled, onChoose, children }: ChoiceProps) {
  return (
    <label className="check">
      <input type="radio" name={group} checked={isChosen} disabled={isDisabled} onChange={onChoose} />
      <span>{children}</span>
    </label>
  );
}
