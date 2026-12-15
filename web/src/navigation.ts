// Einfaches Hash-Routing (#/heute, #/rollen/S, #/personen/3 …).

import { useSyncExternalStore } from 'react';

export function navigiere(pfad: string): void {
  location.hash = pfad;
  window.scrollTo({ top: 0 });
}

function aktuell(): string {
  return location.hash.replace(/^#/, '') || '/heute';
}

export function usePfad(): string {
  return useSyncExternalStore(
    (h) => {
      window.addEventListener('hashchange', h);
      return () => window.removeEventListener('hashchange', h);
    },
    aktuell,
  );
}
