// Regeltermin einer Person oder Runde (z. B. Weekly mittwochs 13:00): Eingabe im Personen-Formular,
// Karte im Personen-Detail mit „diese Woche verschieben / fällt aus“ und Anzeige der heutigen Termine auf „Heute“.

import { useState } from 'react';
import { heute, plusTage, wochenStart } from '../../shared/dates.ts';
import { istRunde, type Person } from '../../shared/types.ts';
import { mitAbweichung, naechsterTermin, regelText, terminInWoche, WOCHENTAGE, type Regeltermin } from '../../shared/termin.ts';
import { aenderePerson, useZustand } from './store.ts';
import { Abschnitt, Icon, Sheet } from './ui.tsx';
import { navigiere } from './navigation.ts';

const TAG = new Intl.DateTimeFormat('de-DE', { weekday: 'short', day: '2-digit', month: '2-digit' });
export const terminDatum = (iso: string) => TAG.format(new Date(`${iso}T12:00:00`));

/** Name des Termins je nach Person: Weekly/Runde, Jour fixe (Chef), 1:1 (Mitarbeiter), sonst Termin. */
export function terminName(p: Person): string {
  if (istRunde(p)) return /weekly/i.test(p.name) ? 'Weekly' : 'Runde';
  if (p.beziehung === 'chef') return 'Jour fixe';
  if (p.beziehung === 'mitarbeiter') return '1:1';
  return 'Termin';
}

/** Felder im Personen-Formular: Wochentag (oder keiner), Uhrzeit, alle 2 Wochen. */
export function TerminFelder({ wert, setWert }: { wert: Regeltermin | null; setWert: (t: Regeltermin | null) => void }) {
  const [uhrzeit, setUhrzeit] = useState(wert?.uhrzeit ?? '13:00');
  return (
    <div className="feld-reihe umbruch">
      <div className="feld">
        <label htmlFor="p-termin-tag">Regeltermin</label>
        <select
          id="p-termin-tag"
          value={wert?.wochentag ?? 0}
          onChange={(e) => {
            const tag = Number(e.target.value);
            setWert(tag ? { ...(wert ?? {}), wochentag: tag, uhrzeit } : null);
          }}
        >
          <option value={0}>keiner</option>
          {WOCHENTAGE.slice(1).map((n, i) => (
            <option key={n} value={i + 1}>
              {n}
            </option>
          ))}
        </select>
      </div>
      {wert && (
        <>
          <div className="feld termin-zeit">
            <label htmlFor="p-termin-zeit">Uhrzeit</label>
            <input
              id="p-termin-zeit"
              type="time"
              value={uhrzeit}
              onChange={(e) => {
                setUhrzeit(e.target.value);
                if (e.target.value) setWert({ ...wert, uhrzeit: e.target.value });
              }}
            />
          </div>
          <label className="schalter termin-rhythmus">
            <input
              type="checkbox"
              checked={wert.alle === 2}
              onChange={(e) => setWert(e.target.checked ? { ...wert, alle: 2, ab: wert.ab ?? wochenStart(heute()) } : { wochentag: wert.wochentag, uhrzeit: wert.uhrzeit, abweichungen: wert.abweichungen })}
            />
            <span>alle 2 Wochen</span>
          </label>
        </>
      )}
    </div>
  );
}

/** Karte im Personen-Detail: Regel, nächster Termin, für eine Woche verschieben oder ausfallen lassen. */
export function TerminKarte({ p }: { p: Person }) {
  const t = p.termin;
  const [offen, setOffen] = useState(false);
  if (!t) return null;
  const tag = heute();
  const n = naechsterTermin(t, tag);
  const name = terminName(p);
  return (
    <div className="termin-karte">
      <div>
        <strong>
          <Icon name="kalender" gross={16} /> {name} {regelText(t)}
        </strong>
        <span className="leise">
          {n ? ` · nächster: ${terminDatum(n.datum)}, ${n.uhrzeit}${n.abweichend ? ' (verschoben)' : ''}` : ' · in den nächsten Wochen keiner'}
        </span>
      </div>
      <button className="knopf klein" onClick={() => setOffen(true)}>
        Woche anpassen
      </button>
      <Sheet offen={offen} onZu={() => setOffen(false)} titel={`${name}: eine Woche anpassen`}>
        {offen && <WocheAnpassen p={p} t={t} start={n?.datum ?? tag} onFertig={() => setOffen(false)} />}
      </Sheet>
    </div>
  );
}

function WocheAnpassen({ p, t, start, onFertig }: { p: Person; t: Regeltermin; start: string; onFertig: () => void }) {
  const [woche, setWoche] = useState(wochenStart(start));
  const jetzt = terminInWoche(t, woche);
  const regel = plusTage(woche, t.wochentag - 1);
  const [datum, setDatum] = useState(jetzt?.datum ?? regel);
  const [uhrzeit, setUhrzeit] = useState(jetzt?.uhrzeit ?? t.uhrzeit);
  const abweichung = t.abweichungen?.[woche];
  const speichere = async (neu: Regeltermin) => {
    await aenderePerson(p.id, { termin: neu });
    onFertig();
  };
  const wechsleWoche = (w: string) => {
    setWoche(w);
    const x = terminInWoche(t, w);
    setDatum(x?.datum ?? plusTage(w, t.wochentag - 1));
    setUhrzeit(x?.uhrzeit ?? t.uhrzeit);
  };
  return (
    <div className="formular">
      <p className="hinweis">Die Regel ({regelText(t)}) bleibt. Die Änderung gilt nur für die gewählte Woche.</p>
      <div className="knopf-gruppe umbruch">
        <button className="knopf klein" onClick={() => wechsleWoche(plusTage(woche, -7))} aria-label="Woche davor">
          ‹
        </button>
        <span>
          Woche ab {terminDatum(woche)}
          {abweichung ? (abweichung.ausfall ? ' · fällt aus' : ' · verschoben') : ''}
        </span>
        <button className="knopf klein" onClick={() => wechsleWoche(plusTage(woche, 7))} aria-label="Woche danach">
          ›
        </button>
      </div>
      <div className="feld-reihe">
        <div className="feld">
          <label htmlFor="w-datum">Tag</label>
          <input id="w-datum" type="date" min={woche} max={plusTage(woche, 6)} value={datum} onChange={(e) => e.target.value && setDatum(e.target.value)} />
        </div>
        <div className="feld termin-zeit">
          <label htmlFor="w-zeit">Uhrzeit</label>
          <input id="w-zeit" type="time" value={uhrzeit} onChange={(e) => e.target.value && setUhrzeit(e.target.value)} />
        </div>
      </div>
      <div className="knopf-gruppe umbruch">
        <button
          className="knopf primaer"
          onClick={() =>
            void speichere(
              datum === regel && uhrzeit === t.uhrzeit
                ? mitAbweichung(t, woche, null)
                : mitAbweichung(t, woche, { ...(datum !== regel ? { datum } : {}), ...(uhrzeit !== t.uhrzeit ? { uhrzeit } : {}) }),
            )
          }
        >
          Speichern
        </button>
        <button className="knopf" onClick={() => void speichere(mitAbweichung(t, woche, { ausfall: true }))}>
          Fällt diese Woche aus
        </button>
        {abweichung && (
          <button className="knopf text" onClick={() => void speichere(mitAbweichung(t, woche, null))}>
            Wie üblich ({WOCHENTAGE[t.wochentag]} {t.uhrzeit})
          </button>
        )}
      </div>
    </div>
  );
}

/** „Heute“: Termine des Tages mit Agenda-Zahl und Start des Gesprächsmodus. */
export function HeuteTermine() {
  const { personen, aufgaben } = useZustand();
  const tag = heute();
  const liste = personen
    .filter((p) => p.aktiv && p.termin)
    .map((p) => ({ p, x: naechsterTermin(p.termin!, tag) }))
    .filter((e) => e.x?.datum === tag)
    .sort((a, b) => a.x!.uhrzeit.localeCompare(b.x!.uhrzeit));
  if (!liste.length) return null;
  return (
    <Abschnitt titel="Termine heute" anzahl={liste.length}>
      {liste.map(({ p, x }) => {
        const themen = aufgaben.filter((a) => a.art === 'thema' && (a.status === 'offen' || a.status === 'wartet') && a.personen.includes(p.id)).length;
        return (
          <div key={p.id} className="termin-karte">
            <div>
              <strong>
                {x!.uhrzeit} {terminName(p)} {terminName(p) === p.name ? '' : `· ${p.name}`}
              </strong>
              <span className="leise">
                {' '}
                · {themen} {themen === 1 ? 'Thema' : 'Themen'}
                {x!.abweichend ? ' · verschoben' : ''}
              </span>
            </div>
            <div className="knopf-gruppe">
              <button className="knopf klein" onClick={() => navigiere(`/personen/${p.id}`)}>
                Agenda
              </button>
              <button className="knopf klein primaer" onClick={() => navigiere(`/gespraech/${p.id}`)}>
                Starten
              </button>
            </div>
          </div>
        );
      })}
    </Abschnitt>
  );
}
