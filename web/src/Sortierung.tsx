// Umschaltbare Sortierung für Aufgabenlisten. Standard ist überall „Datum“ (vom nächsten zum am
// weitesten entfernten, ohne Datum zuletzt); die Wahl wird je Liste auf dem Gerät gemerkt.

import { useState } from 'react';
import { SORTIERUNGEN, type Sortierung } from '../../shared/logik.ts';

const KEY = 'aufgaben-sortierung:';

export function useSortierung(liste: string, standard: Sortierung = 'datum'): [Sortierung, (s: Sortierung) => void] {
  const [wert, setWert] = useState<Sortierung>(() => {
    const v = localStorage.getItem(KEY + liste);
    return SORTIERUNGEN.some((s) => s.wert === v) ? (v as Sortierung) : standard;
  });
  return [
    wert,
    (s: Sortierung) => {
      localStorage.setItem(KEY + liste, s);
      setWert(s);
    },
  ];
}

/** Kleine Auswahl „Sortieren: …“; `nur` schränkt die angebotenen Sortierungen ein. */
export function SortierWahl({ wert, onWahl, nur }: { wert: Sortierung; onWahl: (s: Sortierung) => void; nur?: Sortierung[] }) {
  const optionen = SORTIERUNGEN.filter((s) => !nur || nur.includes(s.wert));
  return (
    <label className="sortier-wahl">
      <span>Sortieren</span>
      <select value={wert} onChange={(e) => onWahl(e.target.value as Sortierung)} aria-label="Sortierung">
        {optionen.map((s) => (
          <option key={s.wert} value={s.wert}>
            {s.label}
          </option>
        ))}
      </select>
    </label>
  );
}
