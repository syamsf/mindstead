import { useState } from 'react';
import { Home } from './Home.tsx';
import { MapPage, type Fonts } from './MapPage.tsx';
import { useRoute } from './route.ts';
import type { Server } from './server.ts';
import { SignInPage } from './SignIn.tsx';

interface Props extends Fonts {
  server: Server;
}

export function App({ server, ...fonts }: Props) {
  const route = useRoute();
  // Only the server knows whether the session is good, and says so with the first answer.
  const [isSignedOut, setIsSignedOut] = useState(false);
  const onSignedOut = () => setIsSignedOut(true);

  if (isSignedOut) return <SignInPage server={server} onSignIn={() => setIsSignedOut(false)} />;
  if (route.page === 'map') return <MapPage key={route.path} server={server} path={route.path} onSignedOut={onSignedOut} {...fonts} />;
  return <Home server={server} folder={route.folder} onSignedOut={onSignedOut} />;
}
