// Abnahme: Was ein Mitarbeiter als erledigt meldet (über seinen Zugang für Tools oder die Zuweisung in der
// App), bleibt in den Listen und ist auffällig markiert, bis du es abnimmst oder zurückgibst.
// Funktion „abnahme“ (Standard an), Server: server/alltag/abnahme.ts.

import { useState } from 'react';
import type { Aufgabe } from '../../shared/types.ts';
import { gibZurueck, nimmAb, useZustand } from './store.ts';
import { Icon } from './ui.tsx';
import { useFunktion } from './funktionen.tsx';
import { frageNachweis } from './Zielnachweis.tsx';
import './abnahme.css';

/** offen oder wartend und von einem Mitarbeiter als erledigt gemeldet */
export const istGemeldet = (a: Aufgabe): boolean => !!a.gemeldet_at && (a.status === 'offen' || a.status === 'wartet');

const tagText = (iso: string) => new Date(iso).toLocaleDateString('de-DE');

/** Abnehmen; danach wie beim Abhaken die Frage nach dem Nachweis für eine Zielkarte */
export async function abnehmen(a: Aufgabe): Promise<boolean> {
  const ok = await nimmAb(a);
  if (ok) void frageNachweis(a.id);
  return ok;
}

function useName() {
  const { personen } = useZustand();
  return (id: number | null) => (id == null ? null : (personen.find((p) => p.id === id)?.name ?? null));
}

/** Chip in jeder Aufgabenzeile */
export function AbnahmeChip({ a }: { a: Aufgabe }) {
  const an = useFunktion('abnahme');
  const name = useName();
  if (!an || !istGemeldet(a)) return null;
  const von = name(a.gemeldet_person);
  return (
    <span className="chip chip-gemeldet" title={`Als erledigt gemeldet${von ? ` von ${von}` : ''} am ${tagText(a.gemeldet_at!)}. Abnehmen oder zurückgeben.`}>
      <Icon name="check" gross={12} /> erledigt gemeldet{von ? ` · ${von}` : ''}
    </span>
  );
}

/** Kasten in der Detailansicht mit Abnehmen und Zurückgeben */
export function AbnahmeBox({ a, onFertig }: { a: Aufgabe; onFertig?: () => void }) {
  const an = useFunktion('abnahme');
  const name = useName();
  const [zurueck, setZurueck] = useState(false);
  const [grund, setGrund] = useState('');
  const [laeuft, setLaeuft] = useState(false);
  if (!an || !istGemeldet(a)) return null;
  const von = name(a.gemeldet_person);
  const fertig = async (f: () => Promise<boolean>) => {
    setLaeuft(true);
    const ok = await f();
    setLaeuft(false);
    if (ok) onFertig?.();
  };
  return (
    <div className="abnahme-box" role="note">
      <Icon name="check" gross={18} />
      <div className="abnahme-inhalt">
        <p>
          <b>Erledigt gemeldet</b>
          {von ? ` von ${von}` : ''} am {tagText(a.gemeldet_at!)}. Prüfe das Ergebnis und nimm die Aufgabe ab, oder gib sie mit einem Hinweis zurück.
        </p>
        {zurueck ? (
          <form
            className="abnahme-zurueck"
            onSubmit={(e) => {
              e.preventDefault();
              void fertig(() => gibZurueck(a, grund.trim()));
            }}
          >
            <textarea value={grund} onChange={(e) => setGrund(e.target.value)} rows={2} maxLength={2000} placeholder="Was fehlt noch? (steht im Verlauf, bei Kollegen in der App auch bei ihnen)" autoFocus />
            <div className="abnahme-knoepfe">
              <button className="knopf" type="submit" disabled={laeuft}>
                Zurückgeben
              </button>
              <button className="knopf text" type="button" onClick={() => setZurueck(false)}>
                Abbrechen
              </button>
            </div>
          </form>
        ) : (
          <div className="abnahme-knoepfe">
            <button className="knopf primaer" onClick={() => void fertig(() => abnehmen(a))} disabled={laeuft}>
              <Icon name="check" gross={16} /> Abnehmen
            </button>
            <button className="knopf" onClick={() => setZurueck(true)} disabled={laeuft}>
              Zurückgeben …
            </button>
          </div>
        )}
      </div>
    </div>
  );
}
