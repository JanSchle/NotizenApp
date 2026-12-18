// Zusagen je Teilnehmer: nach dem Gespräch je Person ein kopierfertiger Text mit genau ihren Punkten
// (neu Delegiertes, vertagte Themen, Entscheidungen, auf Wunsch übrige offene Delegationen).
// Der Text entsteht in shared/zusagen.ts; vertrauliche Titel nur bei geöffnetem Auge.

import { useState } from 'react';
import type { Person } from '../../shared/types.ts';
import { heute } from '../../shared/dates.ts';
import type { Gespraech } from '../../shared/nachhaken.ts';
import { alleZusagenText, zusagenJeTeilnehmer } from '../../shared/zusagen.ts';
import { useZustand } from './store.ts';
import { kopiere } from './Nachhaken.tsx';
import { Icon } from './ui.tsx';
import './zusagen.css';

export function ZusagenJeTeilnehmer({ g, p }: { g: Gespraech; p: Person }) {
  const { personen, aufgaben, benutzer, vertraulichZeigen } = useZustand();
  const [offene, setOffene] = useState(true);
  if (!g.protokoll) return null;
  const zusagen = zusagenJeTeilnehmer({
    protokoll: g.protokoll,
    person: p,
    personen,
    aufgaben,
    beginn: g.beginn,
    absender: benutzer?.anzeigename || benutzer?.name || '',
    heute: heute(),
    offeneMitnehmen: offene,
    vertraulichZeigen,
  });

  return (
    <section className="abschnitt zusagen">
      <h3>
        Zusagen je Teilnehmer
        <span className="zaehler">{zusagen.length}</span>
      </h3>
      <p className="hinweis">Je Person ein Text mit genau ihren Punkten, z. B. für Teams oder Outlook.</p>
      <div className="zusagen-werkzeuge">
        <label className="zusagen-schalter">
          <input type="checkbox" checked={offene} onChange={(e) => setOffene(e.target.checked)} /> Übrige offene delegierte Aufgaben mitnehmen
        </label>
        {zusagen.length > 1 && (
          <button className="knopf klein" onClick={() => void kopiere(alleZusagenText(zusagen), 'Alle Texte kopiert')}>
            <Icon name="kopie" gross={14} /> Alle kopieren
          </button>
        )}
      </div>
      {zusagen.length === 0 ? (
        <p className="leer">Für keinen Teilnehmer gibt es Punkte.</p>
      ) : (
        <ul className="zusagen-liste">
          {zusagen.map((z) => (
            <li key={z.person.id} className="zusagen-person">
              <div className="zusagen-kopf">
                <b>{z.person.name}</b>
                <span className="leise">
                  {[
                    z.neu.length && `${z.neu.length} neu`,
                    z.themen.length && `${z.themen.length} vorgemerkt`,
                    z.entscheidungen.length && `${z.entscheidungen.length} Entscheidung${z.entscheidungen.length === 1 ? '' : 'en'}`,
                    z.offen.length && `${z.offen.length} offen`,
                  ]
                    .filter(Boolean)
                    .join(' · ')}
                </span>
                <button className="knopf klein primaer" onClick={() => void kopiere(z.text, `Text für ${z.person.name} kopiert`)}>
                  <Icon name="kopie" gross={14} /> Kopieren
                </button>
              </div>
              <textarea readOnly value={z.text} rows={Math.min(18, z.text.split('\n').length + 1)} aria-label={`Text für ${z.person.name}`} />
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
