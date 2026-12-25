import { useEffect, useEffectEvent, useRef, useState, type ReactNode } from 'react';
import { FormDialog } from './Dialog.tsx';
import { explain } from './files.ts';
import { AppLink, describeTime } from './MapCard.tsx';
import { Menu } from './Menu.tsx';
import { Pages } from './Pages.tsx';
import { folderOf, nameOf, type Route } from './route.ts';
import { ServerError, type Server, type Trashed } from './server.ts';

interface Props {
  server: Server;
  onSignedOut: () => void;
}

/** So many are named in the question before the trash is emptied. */
const MOST_NAMES = 10;

const mapsIn = (count: number) => (count === 1 ? '1 map' : `${count.toLocaleString('en')} maps`);
const nameFor = ({ path, isMap }: { path: string; isMap: boolean }) => (isMap ? nameOf(path) : path.slice(path.lastIndexOf('/') + 1));

/** The maps and folders that were deleted. */
export function TrashPage({ server, onSignedOut }: Props) {
  const [trashed, setTrashed] = useState<Trashed[] | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  /** What was put back last. */
  const [back, setBack] = useState<{ from: Trashed; path: string } | null>(null);
  /** What is to be deleted for good, once that is confirmed. The list can be loaded again meanwhile, which changes nothing here. */
  const [asked, setAsked] = useState<{ all: Trashed[] } | { one: Trashed } | null>(null);
  const [isBusy, setIsBusy] = useState(false);
  const lastLoad = useRef(0);

  useEffect(() => {
    document.title = 'Trash';
  }, []);

  function leavesAsSignedOut(error: unknown): boolean {
    const isSignedOut = error instanceof ServerError && error.problem === 'signed-out';
    if (isSignedOut) onSignedOut();
    return isSignedOut;
  }
  async function load() {
    const request = ++lastLoad.current;
    try {
      const loaded = await server.trashed();
      if (request === lastLoad.current) setTrashed(loaded);
    } catch (error) {
      if (request === lastLoad.current && !leavesAsSignedOut(error)) setProblem(explain(error, 'The trash'));
    }
  }
  const loadNow = useEffectEvent(() => void load());
  useEffect(() => {
    loadNow();
    const onVisible = () => {
      if (document.visibilityState === 'visible') loadNow();
    };
    document.addEventListener('visibilitychange', onVisible);
    return () => {
      lastLoad.current++; // whatever is still on its way is no longer wanted
      document.removeEventListener('visibilitychange', onVisible);
    };
  }, []);

  async function putBack(from: Trashed) {
    if (isBusy) return;
    setIsBusy(true);
    setProblem(null);
    setBack(null);
    try {
      setBack({ from, path: await server.putBack(from.name) });
    } catch (error) {
      if (leavesAsSignedOut(error)) return;
      const isBlocked = error instanceof ServerError && error.problem === 'exists';
      setProblem(isBlocked ? `${nameFor(from)} stays in the trash, because there is a file where the folder ${folderOf(from.path)} has to be.` : explain(error, nameFor(from)));
    } finally {
      setIsBusy(false);
    }
    await load();
  }
  async function deleteForGood(all: Trashed[]) {
    try {
      await server.deleteForGood(all.map(({ name }) => name));
    } catch (error) {
      if (!leavesAsSignedOut(error)) throw error;
    }
    setAsked(null);
    setBack(null);
    await load();
  }

  const now = new Date();
  return (
    <div className="app">
      <header className="bar">
        <Pages current="trash" />
        <span className="grow" />
        {trashed && trashed.length > 0 && (
          <button type="button" onClick={() => setAsked({ all: trashed })}>
            Empty trash
          </button>
        )}
      </header>
      {problem && (
        <div className="message problem" role="alert">
          <span>{problem}</span>
          <button
            type="button"
            onClick={() => {
              setProblem(null);
              if (!trashed) void load();
            }}
          >
            {trashed ? 'Dismiss' : 'Try again'}
          </button>
        </div>
      )}
      {back && (
        <div className="message" role="status">
          <span>{describeReturn(back.from, back.path)}</span>
        </div>
      )}
      <main className="home">
        {!trashed && !problem && (
          <p className="remark" role="status">
            Looking into the trash…
          </p>
        )}
        {trashed?.length === 0 && <p className="remark">The trash is empty.</p>}
        {trashed && trashed.length > 0 && (
          <ul className="trashed">
            {trashed.map(each => (
              <li key={each.name}>
                <div>
                  <span className="trashed-name">{nameFor(each)}</span>
                  <span className="quiet">{describe(each, now)}</span>
                </div>
                <button type="button" disabled={isBusy} onClick={() => void putBack(each)}>
                  Put back
                </button>
                <Menu label={`Options for ${nameFor(each)}`} items={[{ label: 'Delete for good', action: () => setAsked({ one: each }) }]} />
              </li>
            ))}
          </ul>
        )}
      </main>
      {asked && (
        <FormDialog
          title={'all' in asked ? 'Empty the trash?' : `Delete ${nameFor(asked.one)} for good?`}
          confirm="Delete for good"
          onConfirm={() => deleteForGood('all' in asked ? asked.all : [asked.one])}
          describe={error => explain(error, 'The trash')}
          onCancel={() => setAsked(null)}
        >
          <p>{'all' in asked ? describeAll(asked.all) : describeOne(asked.one)}</p>
        </FormDialog>
      )}
    </div>
  );
}

function describe({ path, isMap, mapCount, time }: Trashed, now: Date): string {
  const folder = folderOf(path);
  return [!isMap && `Folder with ${mapCount === 0 ? 'no maps' : mapsIn(mapCount)}`, folder !== '' && `From ${folder}`, `Deleted: ${describeTime(time, now)}`].filter(Boolean).join(' · ');
}

/** 'Plan is back in Work.', with links. */
function describeReturn(from: Trashed, path: string): ReactNode {
  const [name, folder] = [nameFor({ path, isMap: from.isMap }), folderOf(path)];
  const to: Route = from.isMap ? { page: 'map', path } : { page: 'home', folder: path };
  const link = <AppLink to={to}>{name}</AppLink>;
  const place = folder === '' ? '' : ` in ${folder}`;
  if (path === from.path) return <>{link} is back{place}.</>;
  return (
    <>
      {nameFor(from)} is back{place} as {link}.
    </>
  );
}

function describeOne({ isMap, mapCount }: Trashed): string {
  if (isMap) return 'The map cannot be brought back after that, nor can its earlier versions.';
  if (mapCount === 0) return 'The folder cannot be brought back after that.';
  return `The folder and ${mapCount === 1 ? 'the map' : `the ${mapsIn(mapCount)}`} in it cannot be brought back after that, nor can their earlier versions.`;
}

function describeAll(all: Trashed[]): string {
  const names = all.slice(0, MOST_NAMES).map(nameFor).join(', ');
  const more = all.length > MOST_NAMES ? ` and ${all.length - MOST_NAMES} more` : '';
  if (all.length === 1) return `This cannot be brought back after that: ${names}`;
  return `${all.length.toLocaleString('en')} maps and folders cannot be brought back after that, nor can their earlier versions: ${names}${more}`;
}
