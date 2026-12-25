import { wordsOf } from '@mindmap/core';
import { useEffect, useEffectEvent, useState } from 'react';
import { explain } from './files.ts';
import { AppLink } from './MapCard.tsx';
import { nameOf, topicRoute } from './route.ts';
import type { FoundTopic, InMap, Search, Server } from './server.ts';

/** With fewer characters, nearly every topic would be found. */
const LEAST = 2;

/** The last answer. It may still be that to an earlier text. */
export type TopicSearch = ({ text: string } & (Search | { problem: string })) | null;

/** Whether topics are searched for this text. */
export const isLongEnough = (text: string) => text.length >= LEAST && wordsOf(text).length > 0;

/** Searches the topics of all maps whenever `text` or `round` changes. */
export function useTopicSearch(server: Server, text: string, round: number, onSignedOut: (error: unknown) => boolean): TopicSearch {
  const [answer, setAnswer] = useState<TopicSearch>(null);
  const isSignedOut = useEffectEvent(onSignedOut);
  useEffect(() => {
    if (!isLongEnough(text)) return setAnswer(null);
    let isWanted = true;
    server.search(text).then(
      found => isWanted && setAnswer({ text, ...found }),
      (error: unknown) => {
        if (isWanted && !isSignedOut(error)) setAnswer({ text, problem: explain(error, 'The search') });
      },
    );
    return () => void (isWanted = false);
  }, [server, text, round]);
  return answer;
}

/** The topics that were found, and what is missing. */
export function FoundTopics({ search }: { search: Search | { problem: string } }) {
  if ('problem' in search) return <p className="remark">{`The topics could not be searched. ${search.problem}`}</p>;
  const { found, hasMore, skipped } = search;
  return (
    <>
      {found.length > 0 && (
        <>
          <h2 className="heading">Topics</h2>
          <ul className="results" aria-label="Topics">
            {found.map(topic => (
              <li key={`${topic.path} ${topic.sheet} ${topic.name}`}>
                <AppLink to={topicRoute(topic.path, topic.name, topic.sheet)}>
                  <span className="found-title">{topic.title.trim() || 'Untitled'}</span>
                  <span className="quiet">{whereIs(topic)}</span>
                  {topic.excerpt !== null && <span className="quiet">{describe(topic)}</span>}
                </AppLink>
              </li>
            ))}
          </ul>
        </>
      )}
      {hasMore && <p className="remark">There are more. Type another word to find them.</p>}
      <Skipped paths={skipped} />
    </>
  );
}

export function Skipped({ paths }: { paths: string[] }) {
  return paths.length > 0 && <p className="remark">{`These maps could not be read: ${paths.map(withoutEnding).join(', ')}`}</p>;
}

const withoutEnding = (path: string) => path.replace(/\.xmind$/i, '');

const describe = ({ where, excerpt }: FoundTopic) => (where === 'label' ? `Label: ${excerpt}` : `In the note: “${excerpt}”`);

/** 'Work/Garden › Beds › Site': the map, its sheet if there are several, and what the topic is beneath. */
export function whereIs({ path, sheetTitle, above }: InMap): string {
  const titles = above[0]?.trim() === nameOf(path) ? above.slice(1) : above;
  const last = titles.slice(-3).map(title => title.trim() || 'Untitled');
  return [withoutEnding(path), ...(sheetTitle === null ? [] : [sheetTitle]), ...(titles.length > last.length ? ['…'] : []), ...last].join(' › ');
}
