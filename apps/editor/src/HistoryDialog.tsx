import { nameWith, openXmind, type Workbook } from '@mindmap/core';
import { useEffect, useEffectEvent, useState, type ReactNode } from 'react';
import { flushSync } from 'react-dom';
import { Dialog, FormDialog, useAction } from './Dialog.tsx';
import type { EditorHandle } from './Editor.tsx';
import { explain } from './files.ts';
import type { Fonts } from './MapPage.tsx';
import { AppLink } from './MapCard.tsx';
import { Menu } from './Menu.tsx';
import { createPictures, type Pictures } from './pictures.ts';
import { folderOf, goUp, inFolder, nameOf, navigate } from './route.ts';
import { createScenes, type SceneOf } from './scenes.ts';
import { ServerError, versionUrl, type Server, type VersionInfo } from './server.ts';
import { useScreen } from './useScreen.ts';
import { VersionView, type VersionPart } from './VersionView.tsx';

interface Props extends Omit<Fonts, 'onFontsLoaded'> {
  server: Server;
  path: string;
  /** The name of the version to show, or true for the list. */
  shown: true | string;
  /** The open map as it is now. */
  current: () => Workbook;
  onPutBack: EditorHandle['putBack'];
  /** Makes the open map what it was. When that is done, or there is something else to answer, this closes. */
  onRestore: (version: VersionInfo, before: Workbook) => Promise<void>;
  /** Saves what is not saved yet, before another map is opened. */
  beforeLeaving: () => Promise<void>;
  onSignedOut: () => void;
}

const DAY_AND_TIME = new Intl.DateTimeFormat('en-GB', { day: 'numeric', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' });
/** '3 Dec 2026, 14:05', where this device is. */
export const spokenTime = (time: number) => DAY_AND_TIME.format(time);
/** '2026-12-03 14.05', for the name of a file. */
function writtenTime(time: number): string {
  const date = new Date(time);
  const two = (value: number) => String(value).padStart(2, '0');
  return `${date.getFullYear()}-${two(date.getMonth() + 1)}-${two(date.getDate())} ${two(date.getHours())}.${two(date.getMinutes())}`;
}

/** The earlier versions of the open map, over it. */
export function HistoryDialog({ server, path, shown, onSignedOut, ...rest }: Props) {
  const [versions, setVersions] = useState<VersionInfo[] | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  /** Goes up with each try. */
  const [round, setRound] = useState(0);
  const report = useEffectEvent((error: unknown) => {
    if (error instanceof ServerError && error.problem === 'signed-out') onSignedOut();
    setProblem(explain(error, nameOf(path)));
  });
  useEffect(() => {
    let isWanted = true;
    setProblem(null);
    server.versions(path).then(
      found => isWanted && setVersions(found),
      (error: unknown) => isWanted && report(error),
    );
    return () => void (isWanted = false);
  }, [server, path, round]);

  const map = { page: 'map', path } as const;
  const version = shown === true ? undefined : versions?.find(({ name }) => name === shown);
  if (version) return <Version key={version.name} server={server} path={path} version={version} onSignedOut={onSignedOut} {...rest} />;

  const isList = shown === true;
  const onBack = () => goUp(isList ? map : { ...map, history: true });
  return (
    <Dialog className="history" title={isList ? `History of ${nameOf(path)}` : 'An earlier version'} onCancel={onBack} heading={title => <Bar title={title} back={isList ? 'Close' : 'All versions'} onBack={onBack} />}>
      <div className="versions" aria-busy={versions === null && problem === null}>
        {problem !== null && <Problem text={problem} action={<TryAgain onClick={() => setRound(n => n + 1)} />} />}
        {!isList && versions && <Problem text="This version is no longer there." />}
        {isList && versions?.length === 0 && <p>No earlier versions yet. The first is kept when you change the map again after an hour.</p>}
        {isList && versions && versions.length > 0 && (
          <ul>
            {versions.map(({ name, time, isByAgent }) => (
              <li key={name}>
                <AppLink to={{ ...map, history: name }}>
                  <time dateTime={new Date(time).toISOString()}>{spokenTime(time)}</time>
                  {isByAgent && <small className="quiet">Before a change by an agent</small>}
                </AppLink>
              </li>
            ))}
          </ul>
        )}
      </div>
    </Dialog>
  );
}

const Bar = ({ title, back, onBack, children }: { title: ReactNode; back: string; onBack: () => void; children?: ReactNode }) => (
  <div className="bar">
    <button type="button" aria-label={back} title={back} onClick={onBack}>
      <svg width="18" height="18" viewBox="0 0 18 18" aria-hidden="true">
        <path d={back === 'Close' ? 'M4 4l10 10M14 4 4 14' : 'M11 4 6 9l5 5'} fill="none" stroke="currentColor" strokeWidth="2" />
      </svg>
    </button>
    {title}
    <span className="grow" />
    {children}
  </div>
);

const TryAgain = ({ onClick }: { onClick: () => void }) => (
  <button type="button" onClick={onClick}>
    Try again
  </button>
);
const Problem = ({ text, action }: { text: string; action?: ReactNode }) => (
  <div className="version-problem">
    <p role="alert">{text}</p>
    {action}
  </div>
);

interface OpenVersion {
  workbook: Workbook;
  pictures: Pictures;
  sceneOf: SceneOf;
}
/** `isFile` says whether it is the file that is wrong, and not only the way to it. */
interface Trouble {
  text: string;
  isFile: boolean;
}

const PARTS: { part: VersionPart; label: string }[] = [
  { part: 'changes', label: 'Changes' },
  { part: 'map', label: 'Map' },
  { part: 'outline', label: 'Outline' },
];

interface VersionProps extends Omit<Props, 'shown'> {
  version: VersionInfo;
}

function Version({ server, path, version, current, onPutBack, onRestore, beforeLeaving, onSignedOut, measure, loadFonts }: VersionProps) {
  const { name, time } = version;
  const { isPhone } = useScreen();
  const [open, setOpen] = useState<OpenVersion | null>(null);
  const [trouble, setTrouble] = useState<Trouble | null>(null);
  const [round, setRound] = useState(0);
  const [now, setNow] = useState(current);
  const [part, setPart] = useState<VersionPart>('changes');
  const [isAsking, setIsAsking] = useState(false);
  /** What there is to say about the last topic that was put back. */
  const [remark, setRemark] = useState<string | null>(null);
  const { isBusy, problem, run } = useAction(error => explainAll(error));

  function explainAll(error: unknown): string {
    if (error instanceof ServerError && error.problem === 'signed-out') onSignedOut();
    return explain(error, 'This version');
  }
  async function load(): Promise<OpenVersion> {
    const workbook = openXmind(await server.openVersion(path, name));
    await loadFonts(JSON.stringify(workbook.sheets));
    const pictures = createPictures(workbook.entries);
    const sceneOf = createScenes(measure, pictures.sizeOf);
    workbook.sheets.forEach(sheet => sceneOf(sheet)); // so that contents that cannot be drawn are a problem now, not later
    return { workbook, pictures, sceneOf };
  }
  const start = useEffectEvent((isWanted: () => boolean) => {
    setTrouble(null);
    load().then(
      opened => isWanted() && setOpen(opened),
      (error: unknown) => {
        if (!isWanted()) return;
        if (!(error instanceof ServerError)) console.warn('An earlier version cannot be opened', error);
        setTrouble({ text: explainAll(error), isFile: !(error instanceof ServerError) });
      },
    );
  });
  useEffect(() => {
    let isWanted = true;
    start(() => isWanted);
    return () => void (isWanted = false);
  }, [round]);
  const pictures = open?.pictures;
  useEffect(() => {
    pictures?.keep();
    return () => pictures?.close();
  }, [pictures]);

  async function openAsCopy() {
    const copy = await server.copyVersion(path, name, inFolder(folderOf(path), nameWith(nameOf(path), ` ${writtenTime(time)}`, '.xmind')));
    await beforeLeaving();
    navigate({ page: 'map', path: copy });
  }

  async function restore() {
    await onRestore(version, open!.workbook);
    flushSync(() => setIsAsking(false)); // one after the other, or the focus would not find its way back to the map
    goUp({ page: 'map', path });
  }

  const copyLabel = 'Open as a copy';
  const goBack = () => goUp({ page: 'map', path, history: true });
  const shownPart = part === 'changes' && !isPhone ? 'map' : part;
  return (
    <>
      <Dialog
        className="history"
        title={spokenTime(time)}
        onCancel={goBack}
        heading={title => (
          <Bar title={title} back="All versions" onBack={goBack}>
            {open && (
              <>
                <div className="view-switch" role="group" aria-label="View">
                  {PARTS.filter(({ part }) => isPhone || part !== 'changes').map(({ part: each, label }) => (
                    <button key={each} type="button" aria-pressed={shownPart === each} onClick={() => setPart(each)}>
                      {label}
                    </button>
                  ))}
                </div>
                {!isPhone && (
                  <button type="button" disabled={isBusy} onClick={() => void run(openAsCopy)}>
                    {copyLabel}
                  </button>
                )}
                <button type="button" className="primary" onClick={() => setIsAsking(true)}>
                  Restore
                </button>
                {isPhone && <Menu label="More" items={[{ label: copyLabel, action: () => void run(openAsCopy), isEnabled: !isBusy }]} />}
              </>
            )}
          </Bar>
        )}
      >
        {problem !== null && <Problem text={problem} />}
        {remark !== null && (
          <div className="message" role="status">
            {remark}
          </div>
        )}
        {trouble && (
          <Problem
            text={trouble.text}
            action={
              trouble.isFile ? (
                <a className="button" href={versionUrl(path, name)} download="">
                  Download it
                </a>
              ) : (
                <TryAgain onClick={() => setRound(n => n + 1)} />
              )
            }
          />
        )}
        {open ? (
          <VersionView
            before={open.workbook}
            pictures={open.pictures}
            sceneOf={open.sceneOf}
            now={now}
            part={part}
            isPhone={isPhone}
            onPutBack={what => {
              setRemark(onPutBack(open.workbook, what));
              setNow(current());
            }}
          />
        ) : (
          !trouble && <div className="version" aria-busy="true" />
        )}
      </Dialog>
      {isAsking && open && (
        <FormDialog
          title={`Restore the version of ${spokenTime(time)}?`}
          confirm="Restore"
          onConfirm={restore}
          describe={explainAll}
          onCancel={() => setIsAsking(false)}
        >
          <p>The whole map becomes what it was then. What it is now is kept as a version too.</p>
        </FormDialog>
      )}
    </>
  );
}
