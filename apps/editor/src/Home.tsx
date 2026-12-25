import { newWorkbook, openXmind, saveXmind, simplified, wordsOf } from '@mindmap/core';
import { Fragment, useEffect, useEffectEvent, useRef, useState, type DragEvent, type ReactNode } from 'react';
import { FormDialog, NameField } from './Dialog.tsx';
import type { Drafts } from './drafts.ts';
import { countDue, useToday } from './due.ts';
import { explain, readFile } from './files.ts';
import { FoundTopics, isLongEnough, useTopicSearch } from './FoundTopics.tsx';
import { Leftovers } from './Leftovers.tsx';
import { AppLink, MapCard } from './MapCard.tsx';
import { Menu, type MenuItem } from './Menu.tsx';
import { folderOf, inFolder, nameOf, navigate } from './route.ts';
import { downloadUrl, ServerError, type DueTask, type Library, type MapInfo, type Server } from './server.ts';
import { useScreen } from './useScreen.ts';

interface Props {
  server: Server;
  drafts: Drafts;
  /** The folder being looked at, or '' for the top. */
  folder: string;
  /** What to search for, from the address. */
  find: string;
  onSignedOut: () => void;
}

/** How long typing has to pause before the maps are searched, in milliseconds. */
const PAUSE = 250;

type Question =
  | { about: 'new-map' }
  | { about: 'new-folder' }
  | { about: 'rename' | 'move' | 'delete'; path: string; isMap: boolean };

export function Home({ server, drafts, folder, find, onSignedOut }: Props) {
  const [library, setLibrary] = useState<Library | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const [progress, setProgress] = useState<string | null>(null);
  const [query, setQuery] = useState(find);
  /** The text for which topics are searched. It follows the query after a moment. */
  const [asked, setAsked] = useState(find.trim());
  /** Goes up when the page comes back into view. */
  const [round, setRound] = useState(0);
  const [tasks, setTasks] = useState<DueTask[]>([]);
  const today = useToday();
  const [question, setQuestion] = useState<Question | null>(null);
  const fileInput = useRef<HTMLInputElement>(null);
  const lastLoad = useRef(0);
  const { isPhone } = useScreen();

  useEffect(() => {
    document.title = folder === '' ? 'Maps' : nameOf(folder);
  }, [folder]);

  /** What the address says, as far as this page knows. */
  const written = useRef(find);
  /** Not with every letter, because browsers limit how often an address may change. */
  function writeAddress() {
    if (query === written.current) return;
    written.current = query;
    navigate({ page: 'home', folder, find: query }, { isReplacing: true });
  }
  const onPause = useEffectEvent(() => {
    setAsked(query.trim());
    writeAddress();
  });
  useEffect(() => {
    const timer = setTimeout(() => onPause(), PAUSE);
    return () => clearTimeout(timer);
  }, [query]);
  useEffect(() => {
    if (find === written.current) return; // or it was changed by going back, or by a link
    written.current = find;
    setQuery(find);
    setAsked(find.trim());
  }, [folder, find]);

  function leavesAsSignedOut(error: unknown): boolean {
    const isSignedOut = error instanceof ServerError && error.problem === 'signed-out';
    if (isSignedOut) onSignedOut();
    return isSignedOut;
  }
  const answer = useTopicSearch(server, asked, round, leavesAsSignedOut);

  function report(error: unknown, name: string) {
    if (!leavesAsSignedOut(error)) setProblem(explain(error, name));
  }

  async function load() {
    const request = ++lastLoad.current;
    try {
      const loaded = await server.list();
      if (request === lastLoad.current) setLibrary(loaded);
    } catch (error) {
      if (request === lastLoad.current) report(error, 'The list of maps');
    }
  }
  const loadNow = useEffectEvent(() => void load());
  useEffect(() => {
    loadNow();
    const onVisible = () => {
      if (document.visibilityState !== 'visible') return;
      loadNow();
      setRound(n => n + 1);
    };
    document.addEventListener('visibilitychange', onVisible);
    return () => {
      lastLoad.current++; // whatever is still on its way is no longer wanted
      document.removeEventListener('visibilitychange', onVisible);
    };
  }, []);

  useEffect(() => {
    let isWanted = true;
    // Without them, the link still leads to the page that says what is wrong.
    server.tasks().then(
      loaded => isWanted && setTasks(loaded.tasks),
      () => isWanted && setTasks([]),
    );
    return () => void (isWanted = false);
  }, [server, round]);
  const dueNow = countDue(tasks, today);

  /** For actions without a dialog. */
  async function run(name: string, action: () => Promise<unknown>) {
    setProblem(null);
    try {
      await action();
    } catch (error) {
      report(error, name);
    }
    await load();
  }

  async function upload(files: File[]) {
    if (files.length === 0) return;
    setProblem(null);
    setProgress(files.length === 1 ? `Uploading ${files[0]!.name}…` : `Uploading ${files.length} maps…`);
    const problems: string[] = [];
    for (const file of files) {
      try {
        const bytes = await readFile(file);
        openXmind(bytes); // only what can be opened again belongs here
        await server.create(inFolder(folder, file.name), bytes);
      } catch (error) {
        if (error instanceof ServerError && error.problem === 'signed-out') return onSignedOut();
        problems.push(explain(error, file.name));
      }
    }
    setProgress(null);
    if (problems.length > 0) setProblem(problems.join('\n'));
    await load();
  }
  function onDrop(event: DragEvent) {
    event.preventDefault();
    void upload([...event.dataTransfer.files]);
  }

  function optionsFor(path: string, isMap: boolean): MenuItem[] {
    const ask = (about: 'rename' | 'move' | 'delete') => () => setQuestion({ about, path, isMap });
    const onlyMaps = [
      { label: 'History', action: () => navigate({ page: 'map', path, history: true }) },
      { label: 'Duplicate', action: () => void run(nameOf(path), () => server.duplicate(path)) },
      { label: 'Download', action: () => follow(downloadUrl(path)) },
    ];
    return [
      { label: 'Rename', action: ask('rename') },
      { label: 'Move', action: ask('move') },
      ...(isMap ? onlyMaps : []),
      { label: 'Delete', action: ask('delete') },
    ];
  }

  const chooseFiles = () => fileInput.current!.click();
  const nameFolder = () => setQuestion({ about: 'new-folder' });
  const rest: MenuItem[] = [
    { label: 'Upload', action: chooseFiles },
    { label: 'New folder', action: nameFolder },
  ];

  const text = query.trim();
  const isSearching = text !== '';
  const topics = isLongEnough(text) ? answer : null;
  const isLooking = isLongEnough(text) && answer?.text !== text;
  const isNothingFound = !isLooking && (topics === null || ('found' in topics && topics.found.length === 0));
  const { folders, maps } = isSearching ? search(library, query) : contentsOf(library, folder);
  const now = new Date();

  return (
    <div className="app" onDragOver={event => event.preventDefault()} onDrop={onDrop} onClickCapture={writeAddress}>
      <header className="bar">
        <nav className="pages" aria-label="Pages">
          <h1 className="title">Maps</h1>
          <AppLink to={{ page: 'due' }}>{dueNow > 0 ? `Due (${dueNow})` : 'Due'}</AppLink>
        </nav>
        <input
          type="search"
          className="search"
          placeholder="Search maps"
          aria-label="Search maps"
          value={query}
          onChange={event => setQuery(event.target.value)}
        />
        <span className="grow" />
        <input
          ref={fileInput}
          type="file"
          accept=".xmind"
          multiple
          aria-label="Upload maps"
          className="visually-hidden"
          tabIndex={-1}
          onChange={event => {
            void upload([...(event.target.files ?? [])]);
            event.target.value = ''; // so the same file can be chosen again
          }}
        />
        {!isPhone &&
          rest.map(({ label, action }) => (
            <button key={label} type="button" onClick={action}>
              {label}
            </button>
          ))}
        <button type="button" className="primary" onClick={() => setQuestion({ about: 'new-map' })}>
          New map
        </button>
        <Menu label="More" items={[...(isPhone ? rest : []), { label: 'Sign out', action: () => void run('Signing out', () => server.signOut()) }]} />
      </header>
      <Leftovers server={server} drafts={drafts} onSignedOut={onSignedOut} onSent={() => void load()} />
      {problem && (
        <div className="message problem" role="alert">
          <span>{problem}</span>
          <button type="button" onClick={() => setProblem(null)}>
            Dismiss
          </button>
        </div>
      )}
      {progress && (
        <div className="message" role="status">
          {progress}
        </div>
      )}
      <main className="home">
        {folder !== '' && !isSearching && <Trail folder={folder} />}
        {folders.length > 0 && (
          <ul className="folders" aria-label="Folders">
            {folders.map(path => (
              <li key={path} className="folder">
                <AppLink to={{ page: 'home', folder: path }}>{nameOf(path)}</AppLink>
                <Menu label={`Options for ${nameOf(path)}`} items={optionsFor(path, false)} />
              </li>
            ))}
          </ul>
        )}
        {isSearching && maps.length > 0 && <h2 className="heading">Maps</h2>}
        {maps.length > 0 && (
          <ul className="cards" aria-label="Maps">
            {maps.map(map => (
              <MapCard key={map.path} map={map} now={now} isFolderShown={isSearching} items={optionsFor(map.path, true)} />
            ))}
          </ul>
        )}
        {library && maps.length === 0 && (isSearching ? isNothingFound : folders.length === 0) && (
          <p className={isSearching ? 'remark' : 'empty'}>
            {!isSearching ? 'No maps here yet. Make a new one, or drop .xmind files here.' : topics ? `Nothing found for “${text}”.` : `No map is called “${text}”.`}
          </p>
        )}
        {topics && <FoundTopics search={topics} />}
        {isLooking && (
          <p className="remark" role="status">
            Looking into the maps…
          </p>
        )}
      </main>
      {question && library && (
        <QuestionDialog
          question={question}
          library={library}
          folder={folder}
          server={server}
          onSignedOut={onSignedOut}
          onClose={() => setQuestion(null)}
          onDone={() => {
            setQuestion(null);
            void load();
          }}
        />
      )}
    </div>
  );
}

/** 'Maps / Work / Clients', where every part but the last leads there. */
function Trail({ folder }: { folder: string }) {
  const parts = folder.split('/');
  return (
    <nav className="trail" aria-label="Folders above">
      <AppLink to={{ page: 'home', folder: '' }}>Maps</AppLink>
      {parts.map((part, i) => {
        const path = parts.slice(0, i + 1).join('/');
        const isLast = i === parts.length - 1;
        return (
          <Fragment key={path}>
            <span className="quiet">/</span>
            {isLast ? <strong>{part}</strong> : <AppLink to={{ page: 'home', folder: path }}>{part}</AppLink>}
          </Fragment>
        );
      })}
    </nav>
  );
}

interface QuestionProps {
  question: Question;
  library: Library;
  folder: string;
  server: Server;
  onSignedOut: () => void;
  onClose: () => void;
  onDone: () => void;
}

function QuestionDialog({ question, library, folder, server, onSignedOut, onClose, onDone }: QuestionProps) {
  const nameIn = (data: FormData) => String(data.get('name')).trim();
  /** The same, unless it has a slash, which would quietly mean another folder. */
  const newNameIn = (data: FormData) => {
    const name = nameIn(data);
    if (name.includes('/')) throw new ServerError('refused', { reason: 'bad-path' });
    return name;
  };

  function dialog(title: string, confirm: string, act: (data: FormData) => Promise<unknown>, children: ReactNode, about = nameIn) {
    async function onConfirm(data: FormData) {
      try {
        await act(data);
      } catch (error) {
        if (!(error instanceof ServerError && error.problem === 'signed-out')) throw error;
        onSignedOut();
      }
      onDone();
    }
    return (
      <FormDialog title={title} confirm={confirm} onConfirm={onConfirm} describe={(error, data) => explain(error, about(data))} onCancel={onClose}>
        {children}
      </FormDialog>
    );
  }

  if (question.about === 'new-map') {
    const create = async (data: FormData) => {
      const name = newNameIn(data);
      const { path } = await server.create(inFolder(folder, `${name}.xmind`), saveXmind(newWorkbook(name)));
      navigate({ page: 'map', path });
    };
    return dialog('New map', 'Create', create, <NameField />);
  }
  if (question.about === 'new-folder') {
    return dialog('New folder', 'Create', data => server.createFolder(inFolder(folder, newNameIn(data))), <NameField />);
  }

  const { path, isMap } = question;
  const name = nameOf(path);
  const ending = isMap ? path.slice(path.lastIndexOf('.')) : '';
  if (question.about === 'rename') {
    const rename = (data: FormData) => server.move(path, inFolder(folderOf(path), newNameIn(data) + ending));
    return dialog(`Rename ${name}`, 'Rename', rename, <NameField initial={name} />);
  }
  if (question.about === 'move') {
    // A folder cannot go into itself.
    const targets = ['', ...library.folders.toSorted(byName)].filter(target => isMap || (target !== path && !target.startsWith(`${path}/`)));
    const file = path.slice(path.lastIndexOf('/') + 1);
    const move = (data: FormData) => server.move(path, inFolder(String(data.get('folder')), file));
    return dialog(
      `Move ${name}`,
      'Move',
      move,
      <label className="field">
        To folder
        <select name="folder" defaultValue={folderOf(path)}>
          {targets.map(target => (
            <option key={target} value={target}>
              {target === '' ? 'Maps' : target.replaceAll('/', ' / ')}
            </option>
          ))}
        </select>
      </label>,
      () => name,
    );
  }
  const count = isMap ? 0 : library.maps.filter(map => map.path.startsWith(`${path}/`)).length;
  const contents = count === 0 ? 'The folder goes' : `The folder and ${count === 1 ? 'the map' : `the ${count} maps`} in it go`;
  return dialog(
    `Delete ${name}?`,
    'Delete',
    () => server.trash(path),
    <p>{isMap ? 'The map goes' : contents} to the trash folder on the server, and can be brought back from there.</p>,
    () => name,
  );
}

/** Starts a download without leaving the page. */
function follow(url: string): void {
  const link = document.createElement('a');
  link.href = url;
  link.download = '';
  link.click();
}

const byName = (a: string, b: string) => a.localeCompare(b, 'en', { numeric: true });
const newestFirst = (a: MapInfo, b: MapInfo) => b.modified - a.modified || byName(a.path, b.path);

function contentsOf(library: Library | null, folder: string): Library {
  if (!library) return { folders: [], maps: [] };
  return {
    folders: library.folders.filter(path => folderOf(path) === folder).sort(byName),
    maps: library.maps.filter(map => folderOf(map.path) === folder).sort(newestFirst),
  };
}

function search(library: Library | null, query: string): Library {
  const words = wordsOf(query);
  const isFound = ({ path }: MapInfo) => words.length > 0 && words.every(word => simplified(nameOf(path)).includes(word));
  const maps = (library?.maps ?? []).filter(isFound);
  return { folders: [], maps: maps.sort(newestFirst) };
}
