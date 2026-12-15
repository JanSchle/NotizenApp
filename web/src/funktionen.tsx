// Funktionsschalter je Benutzer (Einstellungen → Funktionen). Gespeichert als Einstellung
// „funktionen_aus“ auf dem Server (gilt auf allen Geräten) und in localStorage, damit die
// Oberfläche offline und ohne Flackern stimmt. Die ältere Einstellung „menue_aus“ (Pfade von
// Kanban, Kalender, Dashboards) wird beim ersten Speichern übernommen und gelöscht.

import { useState, useSyncExternalStore } from 'react';
import { FUNKTIONEN, leseAusgeschaltet, type FunktionKey } from '../../shared/funktionen.ts';
import { leseEinstellung, schreibeEinstellung } from './store.ts';

const SPEICHER = 'aufgaben-funktionen-aus';
const ALT = 'aufgaben-menue-aus';

let aus: FunktionKey[] = leseAusgeschaltet(localStorage.getItem(SPEICHER), localStorage.getItem(ALT));
const hoerer = new Set<() => void>();

function setze(neu: FunktionKey[]): void {
  aus = neu;
  localStorage.setItem(SPEICHER, JSON.stringify(neu));
  localStorage.removeItem(ALT);
  for (const h of hoerer) h();
}

/** Lädt die Schalter vom Server (nach der Anmeldung). Fehler (z. B. offline) lassen den lokalen Stand stehen. */
export async function ladeFunktionen(): Promise<void> {
  try {
    const [f, m] = await Promise.all([leseEinstellung('funktionen_aus'), leseEinstellung('menue_aus')]);
    setze(leseAusgeschaltet(f, m));
  } catch {
    /* offline: lokaler Stand gilt */
  }
}

export async function setzeFunktion(key: FunktionKey, an: boolean): Promise<void> {
  const vorher = aus;
  const neu = an ? aus.filter((k) => k !== key) : [...new Set([...aus, key])];
  setze(neu);
  try {
    await schreibeEinstellung('funktionen_aus', neu.length ? JSON.stringify(neu) : null);
    await schreibeEinstellung('menue_aus', null);
  } catch (err) {
    setze(vorher);
    throw err;
  }
}

/** Liste der ausgeschalteten Funktionen (reaktiv). */
export function useAusgeschaltet(): FunktionKey[] {
  return useSyncExternalStore(
    (h) => {
      hoerer.add(h);
      return () => hoerer.delete(h);
    },
    () => aus,
  );
}

/** Ist die Funktion eingeschaltet? (reaktiv, Standard: ja) */
export function useFunktion(key: FunktionKey): boolean {
  return !useAusgeschaltet().includes(key);
}

/** Nicht reaktiv, z. B. in Ereignis-Handlern. */
export const funktionAn = (key: FunktionKey): boolean => !aus.includes(key);

/** Zeigt die Kinder nur, wenn die Funktion eingeschaltet ist. */
export function WennFunktion({ f, children }: { f: FunktionKey; children: React.ReactNode }) {
  return useFunktion(f) ? <>{children}</> : null;
}

/** Abschnitt „Funktionen“ in den Einstellungen: ein Schalter je Funktion, mit Link zur Hilfe. */
export function FunktionenSchalter({ onHilfe }: { onHilfe?: () => void }) {
  const ausgeschaltet = useAusgeschaltet();
  const [fehler, setFehler] = useState<string | null>(null);
  return (
    <div className="funktionen-schalter">
      {FUNKTIONEN.map((f) => (
        <div key={f.key} className="funktion-zeile">
          <label className="schalter">
            <input
              type="checkbox"
              checked={!ausgeschaltet.includes(f.key)}
              onChange={(e) => {
                setFehler(null);
                setzeFunktion(f.key, e.target.checked).catch((err: Error) => setFehler(err.message));
              }}
            />
            <span>
              <strong>{f.name}</strong>
              <span className="hinweis">{f.kurz}</span>
            </span>
          </label>
          <a className="knopf text klein" href={`#/hilfe/${f.hilfe}`} onClick={onHilfe}>
            Hilfe
          </a>
        </div>
      ))}
      {fehler && <p className="fehler">{fehler}</p>}
    </div>
  );
}
