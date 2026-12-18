// Menü der App: Standardreihenfolge und eigene Reihenfolge je Benutzer (Einstellungen → Menü).
// Gespeichert als Einstellung „menue_reihenfolge“ auf dem Server (gilt auf allen Geräten) und in
// localStorage, damit das Menü offline und ohne Flackern stimmt. Die ersten vier sichtbaren Punkte
// stehen auf dem iPhone in der unteren Leiste, der Rest unter „Mehr“.

import { useState, useSyncExternalStore } from 'react';
import { leseMenueReihenfolge, MENUE_EINSTELLUNG, ordneMenue, verschiebeMenue } from '../../shared/menue.ts';
import { leseEinstellung, schreibeEinstellung } from './store.ts';
import { Icon } from './ui.tsx';
import { useAusgeschaltet } from './funktionen.tsx';
import { FUNKTIONEN } from '../../shared/funktionen.ts';

export interface MenuePunkt {
  pfad: string;
  name: string;
  icon: string;
}

/** Standardreihenfolge; Kanban, Kalender, Dashboards und weitere lassen sich in den Einstellungen ausschalten. */
export const NAV: MenuePunkt[] = [
  { pfad: '/heute', name: 'Heute', icon: 'heute' },
  { pfad: '/kanban', name: 'Kanban', icon: 'kanban' },
  { pfad: '/kalender', name: 'Kalender', icon: 'kalender' },
  { pfad: '/dashboards', name: 'Dashboards', icon: 'dashboard' },
  { pfad: '/termine', name: 'Termine', icon: 'uhr' },
  { pfad: '/vorhaben', name: 'Vorhaben', icon: 'vorhaben' },
  { pfad: '/entscheidungen', name: 'Entscheidungen', icon: 'entscheidung' },
  { pfad: '/zielkarten', name: 'Zielkarten', icon: 'ziel' },
  { pfad: '/wartet', name: 'Wartet auf', icon: 'warten' },
  { pfad: '/team', name: 'Team', icon: 'team' },
  { pfad: '/sichten', name: 'Sichten', icon: 'sichten' },
  { pfad: '/rollen', name: 'Rollen', icon: 'rollen' },
  { pfad: '/personen', name: 'Personen', icon: 'personen' },
  { pfad: '/woche', name: 'Woche', icon: 'woche' },
];
const STANDARD = NAV.map((n) => n.pfad);
/** so viele sichtbare Punkte stehen auf dem iPhone unten, der Rest unter „Mehr“ */
export const MOBIL_PLAETZE = 4;

const SPEICHER = 'aufgaben-menue-reihenfolge';
let gespeichert: string[] | null = leseMenueReihenfolge(localStorage.getItem(SPEICHER), STANDARD);
const hoerer = new Set<() => void>();

function setze(neu: string[] | null): void {
  gespeichert = neu;
  if (neu) localStorage.setItem(SPEICHER, JSON.stringify(neu));
  else localStorage.removeItem(SPEICHER);
  for (const h of hoerer) h();
}

/** Lädt die Reihenfolge vom Server (nach der Anmeldung). Fehler (z. B. offline) lassen den lokalen Stand stehen. */
export async function ladeMenue(): Promise<void> {
  try {
    setze(leseMenueReihenfolge(await leseEinstellung(MENUE_EINSTELLUNG), STANDARD));
  } catch {
    /* offline: lokaler Stand gilt */
  }
}

async function speichere(neu: string[] | null): Promise<void> {
  const vorher = gespeichert;
  setze(neu);
  try {
    await schreibeEinstellung(MENUE_EINSTELLUNG, neu ? JSON.stringify(neu) : null);
  } catch (e) {
    setze(vorher);
    throw e;
  }
}

/** alle Menüpunkte in der Reihenfolge des Benutzers (auch ausgeschaltete) */
export function useMenue(): MenuePunkt[] {
  const g = useSyncExternalStore(
    (h) => {
      hoerer.add(h);
      return () => hoerer.delete(h);
    },
    () => gespeichert,
  );
  return ordneMenue(STANDARD, g).map((p) => NAV.find((n) => n.pfad === p)!);
}

/** sichtbare Menüpunkte in der Reihenfolge des Benutzers; mobil = steht auf dem iPhone unten */
export function useSichtbaresMenue(): (MenuePunkt & { mobil: boolean })[] {
  const alle = useMenue();
  const aus = useAusgeschaltet();
  // Menüpunkte ausgeschalteter Funktionen verschwinden
  const ausPfade = FUNKTIONEN.filter((f) => f.pfad && aus.includes(f.key)).map((f) => f.pfad);
  return alle.filter((n) => !ausPfade.includes(n.pfad)).map((n, i) => ({ ...n, mobil: i < MOBIL_PLAETZE }));
}

/** Einstellungen → Menü: Reihenfolge der sichtbaren Punkte mit Pfeilen ändern */
export function MenueReihenfolge() {
  const alle = useMenue();
  const sichtbar = useSichtbaresMenue();
  const [fehler, setFehler] = useState('');
  const pfade = sichtbar.map((n) => n.pfad);
  const schiebe = (pfad: string, richtung: -1 | 1) => {
    setFehler('');
    speichere(verschiebeMenue(alle.map((n) => n.pfad), pfade, pfad, richtung)).catch((e: Error) => setFehler(e.message));
  };
  return (
    <div className="menue-reihenfolge">
      <ol>
        {sichtbar.map((n, i) => (
          <li key={n.pfad} className="menue-zeile">
            <Icon name={n.icon} gross={18} />
            <span className="menue-name">{n.name}</span>
            {i < MOBIL_PLAETZE && <span className="chip chip-leise">iPhone unten</span>}
            <span className="menue-pfeile">
              <button className="icon-knopf klein" onClick={() => schiebe(n.pfad, -1)} disabled={i === 0} aria-label={`${n.name} nach oben`} title="nach oben">
                ↑
              </button>
              <button
                className="icon-knopf klein"
                onClick={() => schiebe(n.pfad, 1)}
                disabled={i === sichtbar.length - 1}
                aria-label={`${n.name} nach unten`}
                title="nach unten"
              >
                ↓
              </button>
            </span>
          </li>
        ))}
      </ol>
      {gespeichert && (
        <button className="knopf text klein" onClick={() => speichere(null).catch((e: Error) => setFehler(e.message))}>
          Standardreihenfolge wiederherstellen
        </button>
      )}
      {fehler && <p className="fehler">{fehler}</p>}
    </div>
  );
}
