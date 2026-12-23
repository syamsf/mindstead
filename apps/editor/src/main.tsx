import '@fontsource-variable/inter/wght.css';
import '@fontsource-variable/inter/wght-italic.css';
import './app.css';
import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { App } from './App.tsx';
import { createBrowserMeasure, loadFonts } from './browserMeasure.ts';

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <App measure={createBrowserMeasure()} loadFonts={loadFonts} />
  </StrictMode>,
);
