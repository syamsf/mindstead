import { useState } from 'react';
import type { Drafts } from './drafts.ts';
import { DuePage } from './DuePage.tsx';
import { Home } from './Home.tsx';
import { MapPage, type Fonts } from './MapPage.tsx';
import { useRoute } from './route.ts';
import type { Server } from './server.ts';
import { SignInPage } from './SignIn.tsx';
import { TrashPage } from './TrashPage.tsx';
import { useScreenStyles } from './useScreen.ts';

interface Props extends Fonts {
  server: Server;
  drafts: Drafts;
}

export function App({ server, drafts, ...fonts }: Props) {
  const route = useRoute();
  useScreenStyles();
  // Only the server knows whether the session is good, and says so with the first answer.
  const [isSignedOut, setIsSignedOut] = useState(false);
  const onSignedOut = () => setIsSignedOut(true);

  if (isSignedOut) return <SignInPage server={server} onSignIn={() => setIsSignedOut(false)} />;
  if (route.page === 'map') return <MapPage key={route.path} server={server} drafts={drafts} path={route.path} topic={route.topic} history={route.history} onSignedOut={onSignedOut} {...fonts} />;
  if (route.page === 'due') return <DuePage server={server} onSignedOut={onSignedOut} />;
  if (route.page === 'trash') return <TrashPage server={server} onSignedOut={onSignedOut} />;
  return <Home server={server} drafts={drafts} folder={route.folder} find={route.find ?? ''} onSignedOut={onSignedOut} />;
}
