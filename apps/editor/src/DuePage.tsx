import { doneTask, taskIn, type Day } from '@mindmap/core';
import { useEffect, useEffectEvent, useRef, useState } from 'react';
import { dayOf, grouped, useToday, type Group } from './due.ts';
import { explain } from './files.ts';
import { Skipped, whereIs } from './FoundTopics.tsx';
import { AppLink } from './MapCard.tsx';
import { nameOf, topicRoute } from './route.ts';
import { ServerError, type DueTask, type Server } from './server.ts';

/** `task` is what it was before it was ticked off. */
interface Line extends DueTask {
  /** As it is shown. */
  isDone: boolean;
  /** As the server has it, as far as this page knows. */
  isSaved: boolean;
}

interface Props {
  server: Server;
  onSignedOut: () => void;
}

const HEADINGS: Record<Group, string> = { late: 'Late', today: 'Today', week: 'Next 7 days', later: 'Later', undated: 'Without a date' };
const CHANGED = 'This task has changed meanwhile, so nothing was saved. This is the list as it is now.';

const notTicked = (titles: string[]) => `Changed meanwhile, so not ticked off: ${titles.map(title => title.trim() || 'Untitled').join(', ')}. This is the list as it is now.`;

const idOf = ({ path, sheet, name }: DueTask) => `${path}\n${sheet}\n${name}`;
const isSame = (a: DueTask, b: DueTask) => idOf(a) === idOf(b) && a.title === b.title && JSON.stringify(a.task) === JSON.stringify(b.task);

/** The lines that were loaded, and those that were ticked off here, where they have been. */
function withDone(loaded: Line[], before: Line[]): Line[] {
  const all = [...loaded];
  const placeOf = (line: Line | undefined) => (line ? all.findIndex(other => idOf(other) === idOf(line)) : -1);
  for (const [i, line] of before.entries()) {
    if (!line.isSaved || placeOf(line) !== -1) continue;
    const above = before.slice(0, i).findLast(other => placeOf(other) !== -1);
    all.splice(placeOf(above) + 1, 0, line);
  }
  return all;
}

/** The tasks of all maps that are not done, by day. */
export function DuePage({ server, onSignedOut }: Props) {
  const [lines, setLines] = useState<Line[] | null>(null);
  const [skipped, setSkipped] = useState<string[]>([]);
  const [problem, setProblem] = useState<string | null>(null);
  const [opened, setOpened] = useState<Group[]>([]);
  const today = useToday();
  /** The same as the state, for what goes on between two times of drawing. */
  const latest = useRef<Line[] | null>(null);
  const isGone = useRef(false);
  /** Everything that is sent goes one after another, because each tick needs the version that the one before has made. */
  const turn = useRef<Promise<unknown>>(Promise.resolve());

  useEffect(() => {
    document.title = 'Due';
  }, []);

  function show(next: Line[] | null) {
    latest.current = next;
    setLines(next);
  }
  function inTurn(act: () => Promise<void>) {
    turn.current = turn.current.then(act).catch(error => console.error('What is due', error));
  }

  function report(error: unknown, name: string) {
    if (isGone.current) return;
    if (error instanceof ServerError && error.problem === 'signed-out') onSignedOut();
    else setProblem(error instanceof ServerError && error.problem === 'conflict' ? CHANGED : explain(error, name));
  }

  /** `failed` are the titles of tasks that could not be ticked off a moment ago. */
  async function load(failed: string[] = []): Promise<boolean> {
    if (isGone.current) return false;
    try {
      const { tasks, skipped } = await server.tasks();
      const before = latest.current ?? [];
      const loaded = tasks.map((task): Line => ({ ...task, isDone: before.some(line => isSame(line, task) && line.isDone && !line.isSaved), isSaved: false }));
      const dropped = before.filter(line => line.isDone && !line.isSaved && !tasks.some(task => isSame(line, task)));
      show(withDone(loaded, before));
      setSkipped(skipped);
      if (dropped.length > 0) setProblem(notTicked([...failed, ...dropped.map(({ title }) => title)]));
      return true;
    } catch (error) {
      report(error, 'The list of tasks');
      return false;
    }
  }

  const loadInTurn = useEffectEvent(() =>
    inTurn(async () => {
      const isFirst = latest.current === null;
      if ((await load()) && isFirst) setProblem(null);
    }),
  );
  useEffect(() => {
    isGone.current = false;
    loadInTurn();
    const onVisible = () => {
      if (document.visibilityState === 'visible') loadInTurn();
    };
    const onLeave = (event: BeforeUnloadEvent) => {
      if (latest.current?.some(line => line.isDone !== line.isSaved)) event.preventDefault();
    };
    document.addEventListener('visibilitychange', onVisible);
    window.addEventListener('beforeunload', onLeave);
    return () => {
      isGone.current = true;
      window.removeEventListener('beforeunload', onLeave);
      document.removeEventListener('visibilitychange', onVisible);
    };
  }, []);

  function toggle(id: string) {
    setProblem(null);
    show(latest.current!.map(line => (idOf(line) === id ? { ...line, isDone: !line.isDone } : line)));
    inTurn(() => save(id));
  }

  /** Brings a task on the server to what is shown here. */
  async function save(id: string) {
    const line = latest.current?.find(each => idOf(each) === id);
    if (!line || line.isDone === line.isSaved) return;
    const { isDone, task } = line;
    const [from, to] = isDone ? [task, doneTask(task)] : [doneTask(task), task];
    try {
      const { before, version } = await server.tick({ ...line, task: from }, to);
      show(
        latest.current!.map(each => {
          const now = each.path === line.path && each.version === before ? { ...each, version } : each;
          return idOf(each) === id ? { ...now, isSaved: isDone } : now;
        }),
      );
    } catch (error) {
      const isOut = error instanceof ServerError && (error.problem === 'conflict' || error.problem === 'missing');
      // What cannot be taken back any more is no longer of interest. If it is still open, it is in the list that comes.
      show(latest.current!.flatMap(each => (idOf(each) !== id ? [each] : isOut && line.isSaved ? [] : [{ ...each, isDone: line.isSaved }])));
      report(error, nameOf(line.path));
      // It may have been saved although the answer was lost.
      if (!(error instanceof ServerError && error.problem === 'signed-out')) await load(isOut && isDone ? [line.title] : []);
    }
  }

  const groups = grouped(lines ?? [], today);
  return (
    <div className="app">
      <header className="bar">
        <nav className="pages" aria-label="Pages">
          <AppLink to={{ page: 'home', folder: '' }}>Maps</AppLink>
          <h1 className="title">Due</h1>
        </nav>
      </header>
      {problem && (
        <div className="message problem" role="alert">
          <span>{problem}</span>
          <button type="button" onClick={lines ? () => setProblem(null) : () => loadInTurn()}>
            {lines ? 'Dismiss' : 'Try again'}
          </button>
        </div>
      )}
      <main className="home">
        {!lines && !problem && (
          <p className="remark" role="status">
            Looking into the maps…
          </p>
        )}
        {lines?.length === 0 && <p className="remark">Nothing to do. Tasks from all your maps appear here.</p>}
        {(Object.keys(HEADINGS) as Group[]).map(group => {
          const members = groups[group];
          if (members.length === 0) return null;
          const left = members.filter(line => !line.isDone).length;
          const heading = HEADINGS[group] + (left > 0 ? ` (${left})` : '');
          const canOpen = group === 'later' || group === 'undated';
          const isOpen = !canOpen || opened.includes(group);
          return (
            <section key={group} className="due" data-group={group}>
              <h2 className="heading">
                {canOpen ? (
                  <button type="button" aria-expanded={isOpen} onClick={() => setOpened(isOpen ? opened.filter(other => other !== group) : [...opened, group])}>
                    {heading}
                  </button>
                ) : (
                  heading
                )}
              </h2>
              {isOpen && (
                <ul>
                  {members.map(line => (
                    <TaskLine key={idOf(line)} line={line} today={today} onToggle={() => toggle(idOf(line))} />
                  ))}
                </ul>
              )}
            </section>
          );
        })}
        <Skipped paths={skipped} />
      </main>
    </div>
  );
}

function TaskLine({ line, today, onToggle }: { line: Line; today: Day; onToggle: () => void }) {
  const title = line.title.trim() || 'Untitled';
  const task = taskIn(line.task)!;
  const day = dayOf(task);
  const isStart = task.kind === 'plan' && task.due === null;
  const progress = task.kind === 'plan' ? Math.round(task.progress * 100) : 0;
  return (
    <li className={line.isDone ? 'task done' : 'task'}>
      <label className="tick">
        <input type="checkbox" aria-label={title} checked={line.isDone} onChange={onToggle} />
      </label>
      <AppLink to={topicRoute(line.path, line.name, line.sheet)}>{title}</AppLink>
      {progress > 0 && !line.isDone && <span className="quiet">{`${progress}%`}</span>}
      {day !== null && <time className="quiet" dateTime={day}>{`${isStart ? 'from ' : ''}${spoken(day, today)}`}</time>}
      <span className="quiet where">{whereIs(line)}</span>
    </li>
  );
}

/** '3 Mar', with the year if it is another one. */
function spoken(day: Day, today: Day): string {
  const isThisYear = day.slice(0, 4) === today.slice(0, 4);
  return new Date(`${day}T00:00Z`).toLocaleDateString('en-GB', { timeZone: 'UTC', day: 'numeric', month: 'short', ...(!isThisYear && { year: 'numeric' }) });
}
