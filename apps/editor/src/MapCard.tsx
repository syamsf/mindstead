import { useState, type MouseEvent, type ReactNode } from 'react';
import { Menu, type MenuItem } from './Menu.tsx';
import { addressOf, folderOf, nameOf, navigate, type Route } from './route.ts';
import { thumbnailUrl, type MapInfo } from './server.ts';

/** A link within the app. With Ctrl or the middle button it opens a new tab, like any link. */
export function AppLink({ to, className, children }: { to: Route; className?: string; children: ReactNode }) {
  function onClick(event: MouseEvent) {
    if (event.button !== 0 || event.ctrlKey || event.metaKey || event.shiftKey || event.altKey) return;
    event.preventDefault();
    navigate(to);
  }
  return (
    <a href={addressOf(to)} className={className} onClick={onClick}>
      {children}
    </a>
  );
}

interface Props {
  map: MapInfo;
  now: Date;
  /** For search results, which come from everywhere. */
  isFolderShown: boolean;
  items: MenuItem[];
}

export function MapCard({ map, now, isFolderShown, items }: Props) {
  const name = nameOf(map.path);
  const folder = folderOf(map.path);
  const picture = thumbnailUrl(map);
  /** The address of a picture that could not be loaded, for instance because the file cannot be read. */
  const [failed, setFailed] = useState<string | null>(null);
  return (
    <li className="card">
      <AppLink to={{ page: 'map', path: map.path }}>
        <span className="picture">
          {failed === picture ? (
            <span className="quiet">No preview</span>
          ) : (
            <img src={picture} alt="" loading="lazy" decoding="async" width={480} height={300} onError={() => setFailed(picture)} />
          )}
        </span>
        <span className="card-name" title={name}>
          {name}
        </span>
        <span className="quiet">
          {isFolderShown && folder !== '' && `${folder} · `}
          <time dateTime={new Date(map.modified).toISOString()}>{describeTime(map.modified, now)}</time>
        </span>
      </AppLink>
      <Menu label={`Options for ${name}`} items={items} />
    </li>
  );
}

/** 'Today, 14:05', 'Yesterday' or '3 Dec 2026' */
export function describeTime(time: number, now: Date): string {
  const date = new Date(time);
  const daysAgo = (days: number) => new Date(now.getFullYear(), now.getMonth(), now.getDate() - days).toDateString();
  if (date.toDateString() === daysAgo(0)) {
    return `Today, ${date.toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' })}`;
  }
  if (date.toDateString() === daysAgo(1)) return 'Yesterday';
  return date.toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' });
}
