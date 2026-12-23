import '@fontsource-variable/inter/wght.css';
import '@fontsource-variable/inter/wght-italic.css';
import './app.css';
import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { App } from './App.tsx';
import { createBrowserMeasure, loadFonts, onFontsLoaded } from './browserMeasure.ts';
import { openDrafts } from './drafts.ts';
import { server } from './server.ts';

const measure = createBrowserMeasure();
const drafts = openDrafts();

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <App server={server} drafts={drafts} measure={measure} loadFonts={loadFonts} onFontsLoaded={onFontsLoaded} />
  </StrictMode>,
);
