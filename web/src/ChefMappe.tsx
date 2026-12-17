// Chef-Mappe: Themen für den Chef nach Entscheiden lassen, Eskalieren und Informieren.
// Die Kategorie steht am Thema (Feld mappe); im Personen-Detail erscheinen die Themen gruppiert,
// mit „Mappe kopieren“ als Text (z. B. für die Einladung zum Jour fixe).

import type { Aufgabe, Mappe, Person } from '../../shared/types.ts';
import { MAPPEN } from '../../shared/types.ts';
import { heute } from '../../shared/dates.ts';
import { mappeGruppen, mappeText, MAPPEN_REIHENFOLGE } from '../../shared/nachhaken.ts';
import { aendere, useZustand } from './store.ts';
import { betrifftPerson, istAktiv, sortiere } from './logik.ts';
import { Liste } from './Aufgaben.tsx';
import { Abschnitt, Icon } from './ui.tsx';
import { kopiere } from './Nachhaken.tsx';
import { MappeEntscheidungen } from './Entscheidungen.tsx';
import './gespraech.css';

/** Feld „Chef-Mappe“ im Aufgaben-Detail (nur bei Themen). */
export function MappeFeld({ a }: { a: Aufgabe }) {
  if (a.art !== 'thema') return null;
  return (
    <div className="feld">
      <label htmlFor="d-mappe">Chef-Mappe</label>
      <select id="d-mappe" value={a.mappe ?? ''} onChange={(e) => void aendere(a.id, { mappe: (e.target.value || null) as Mappe | null })}>
        <option value="">keine</option>
        {MAPPEN_REIHENFOLGE.map((m) => (
          <option key={m} value={m}>
            {MAPPEN[m]}
          </option>
        ))}
      </select>
    </div>
  );
}

/** Abschnitt im Personen-Detail (beim Chef oder wenn Themen der Person eine Kategorie haben). */
export function ChefMappeAbschnitt({ p }: { p: Person }) {
  const { aufgaben } = useZustand();
  const themen = sortiere(aufgaben.filter((a) => istAktiv(a) && a.art === 'thema' && betrifftPerson(a, p.id)));
  const mitMappe = themen.filter((a) => a.mappe);
  if (p.beziehung !== 'chef' && !mitMappe.length) return null;
  const gruppen = mappeGruppen(mitMappe);

  const kopieren = () => {
    const n = mitMappe.filter((a) => a.vertraulich).length;
    void kopiere(mappeText(p.name, mitMappe, heute()), n ? `Mappe kopiert, enthält ${n === 1 ? 'ein vertrauliches Thema' : `${n} vertrauliche Themen`}` : 'Mappe kopiert');
  };

  return (
    <Abschnitt
      titel="Chef-Mappe"
      anzahl={mitMappe.length}
      hinweis={!mitMappe.length ? 'Im Thema unter „Chef-Mappe“ wählen: Entscheiden lassen, Eskalieren oder Informieren.' : undefined}
    >
      {gruppen.map((g) => (
        <div key={g.mappe} className="mappe-gruppe">
          <h4 className="gruppen-titel">
            {g.titel} <span className="zaehler">{g.themen.length}</span>
          </h4>
          <Liste aufgaben={g.themen} />
          {g.mappe === 'entscheiden' && <MappeEntscheidungen themen={g.themen} person={p} />}
        </div>
      ))}
      {mitMappe.length > 0 && (
        <button className="knopf" onClick={kopieren}>
          <Icon name="kopie" gross={16} /> Mappe kopieren
        </button>
      )}
    </Abschnitt>
  );
}
