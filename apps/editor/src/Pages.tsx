import type { ReactNode } from 'react';
import { AppLink } from './MapCard.tsx';
import type { Route } from './route.ts';

type Page = 'home' | 'due' | 'trash';

const PAGES: { page: Page; title: string; to: Route }[] = [
  { page: 'home', title: 'Maps', to: { page: 'home', folder: '' } },
  { page: 'due', title: 'Due', to: { page: 'due' } },
  { page: 'trash', title: 'Trash', to: { page: 'trash' } },
];

/** The heading of a page, among links to the others. `due` is how many tasks are late or for today. */
export function Pages({ current, due = 0 }: { current: Page; due?: number }): ReactNode {
  return (
    <nav className="pages" aria-label="Pages">
      {PAGES.map(({ page, title, to }) =>
        page === current ? (
          <h1 key={page} className="title">
            {title}
          </h1>
        ) : (
          <AppLink key={page} to={to}>
            {page === 'due' && due > 0 ? `${title} (${due})` : title}
          </AppLink>
        ),
      )}
    </nav>
  );
}
