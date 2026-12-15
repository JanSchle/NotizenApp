import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { App } from './App.tsx';
import { start } from './store.ts';
import './styles.css';

// Darstellung vor dem ersten Rendern setzen (kein Aufblitzen)
const thema = localStorage.getItem('aufgaben-thema') ?? 'auto';
const dunkel = thema === 'dunkel' || (thema === 'auto' && matchMedia('(prefers-color-scheme: dark)').matches);
document.documentElement.dataset.theme = dunkel ? 'dunkel' : 'hell';

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <App />
  </StrictMode>,
);

void start();

// Service Worker nur im gebauten Zustand (im Entwicklungsmodus stört der Cache)
if (import.meta.env.PROD && 'serviceWorker' in navigator) {
  navigator.serviceWorker.register('/sw.js').catch(() => {});
}
