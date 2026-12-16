// Regeltermine (z. B. Weekly mittwochs 13:00) als eigener Bereich „Termine“: anlegen, bearbeiten,
// je Woche anpassen, löschen. Auf „Heute“ stehen die Termine des Tages mit Agenda, Start des
// Gesprächsmodus und einem Knopf, der den Termin von Hand von der Seite nimmt.

import { useState } from 'react';
import { heute, plusTage, wochenStart } from '../../shared/dates.ts';
import { istRunde, type Person, type Termin } from '../../shared/types.ts';
import { mitAbweichung, naechsterTermin, regelText, terminInWoche, WOCHENTAGE, type Regeltermin } from '../../shared/termin.ts';
import { aendereTermin, legeTerminAn, loescheTermin, useZustand } from './store.ts';
import { Abschnitt, frage, Icon, Leer, Sheet } from './ui.tsx';
import { navigiere } from './navigation.ts';
import './termine.css';

const TAG = new Intl.DateTimeFormat('de-DE', { weekday: 'short', day: '2-digit', month: '2-digit' });
export const terminDatum = (iso: string) => TAG.format(new Date(`${iso}T12:00:00`));

/** Anzeigename: eigener Titel, sonst Name der Person bzw. Runde. */
export function terminName(t: Pick<Termin, 'titel' | 'person_id'>, personen: Pick<Person, 'id' | 'name'>[]): string {
  return t.titel || personen.find((p) => p.id === t.person_id)?.name || 'Termin';
}

/** Art des Termins je nach Person: Weekly/Runde, Jour fixe (Chef), 1:1 (Mitarbeiter). */
function art(p: Person | undefined): string {
  if (!p) return '';
  if (istRunde(p)) return 'Runde';
  if (p.beziehung === 'chef') return 'Jour fixe';
  if (p.beziehung === 'mitarbeiter') return '1:1';
  return '';
}

// ---------- Bereich „Termine“ ----------

export function TermineSeite() {
  const { termine, personen } = useZustand();
  const [bearbeiten, setBearbeiten] = useState<Termin | 'neu' | null>(null);
  const aktiv = termine.filter((t) => t.aktiv);
  const pausiert = termine.filter((t) => !t.aktiv);
  return (
    <div className="ansicht">
      <header className="ansicht-kopf">
        <div>
          <h1>Termine</h1>
          <p className="leise">Regeltermine wie Weekly, Jour fixe oder 1:1. Einzelne Wochen lassen sich verschieben oder streichen.</p>
        </div>
        <button className="knopf primaer" onClick={() => setBearbeiten('neu')}>
          <Icon name="plus" gross={16} /> Termin
        </button>
      </header>

      <Abschnitt titel="Regeltermine" anzahl={aktiv.length}>
        {aktiv.length ? aktiv.map((t) => <TerminKarte key={t.id} t={t} onBearbeiten={() => setBearbeiten(t)} />) : <Leer>Noch keine Regeltermine.</Leer>}
      </Abschnitt>
      {pausiert.length > 0 && (
        <Abschnitt titel="Pausiert" anzahl={pausiert.length}>
          {pausiert.map((t) => (
            <TerminKarte key={t.id} t={t} onBearbeiten={() => setBearbeiten(t)} />
          ))}
        </Abschnitt>
      )}

      <Sheet offen={bearbeiten !== null} onZu={() => setBearbeiten(null)} titel={bearbeiten === 'neu' ? 'Neuer Regeltermin' : 'Regeltermin bearbeiten'}>
        {bearbeiten !== null && (
          <TerminFormular
            t={bearbeiten === 'neu' ? null : bearbeiten}
            personen={personen}
            onFertig={() => setBearbeiten(null)}
          />
        )}
      </Sheet>
    </div>
  );
}

function TerminFormular({ t, personen, onFertig }: { t: Termin | null; personen: Person[]; onFertig: () => void }) {
  const [titel, setTitel] = useState(t?.titel ?? '');
  const [person, setPerson] = useState<number | null>(t?.person_id ?? null);
  const [wochentag, setWochentag] = useState(t?.regel.wochentag ?? 3);
  const [uhrzeit, setUhrzeit] = useState(t?.regel.uhrzeit ?? '13:00');
  const [zwei, setZwei] = useState(t?.regel.alle === 2);
  // Runden zuerst, dann Personen alphabetisch
  const auswahl = personen
    .filter((p) => p.aktiv || p.id === person)
    .sort((a, b) => Number(istRunde(b)) - Number(istRunde(a)) || a.name.localeCompare(b.name, 'de'));
  const speichern = async () => {
    if (!titel.trim() && person == null) return;
    const regel: Regeltermin = {
      wochentag,
      uhrzeit,
      ...(zwei ? { alle: 2, ab: t?.regel.ab ?? wochenStart(heute()) } : {}),
      ...(t?.regel.abweichungen ? { abweichungen: t.regel.abweichungen } : {}),
    };
    const ok = t ? await aendereTermin(t.id, { titel: titel.trim(), person_id: person, regel }) : await legeTerminAn({ titel: titel.trim(), person_id: person, regel });
    if (ok) onFertig();
  };
  return (
    <form
      className="formular"
      onSubmit={(e) => {
        e.preventDefault();
        void speichern();
      }}
    >
      <div className="feld">
        <label htmlFor="t-person">Mit Person oder Runde (für Agenda und Gesprächsmodus)</label>
        <select id="t-person" value={person ?? ''} onChange={(e) => setPerson(e.target.value ? Number(e.target.value) : null)}>
          <option value="">ohne</option>
          {auswahl.map((p) => (
            <option key={p.id} value={p.id}>
              {istRunde(p) ? `${p.name} (Runde)` : p.name}
            </option>
          ))}
        </select>
      </div>
      <div className="feld">
        <label htmlFor="t-titel">Titel {person != null ? '(optional, sonst Name der Person)' : ''}</label>
        <input id="t-titel" value={titel} onChange={(e) => setTitel(e.target.value)} placeholder="z. B. Weekly Führungskräfte" maxLength={100} />
      </div>
      <div className="feld-reihe umbruch">
        <div className="feld">
          <label htmlFor="t-tag">Wochentag</label>
          <select id="t-tag" value={wochentag} onChange={(e) => setWochentag(Number(e.target.value))}>
            {WOCHENTAGE.slice(1).map((n, i) => (
              <option key={n} value={i + 1}>
                {n}
              </option>
            ))}
          </select>
        </div>
        <div className="feld termin-zeit">
          <label htmlFor="t-zeit">Uhrzeit</label>
          <input id="t-zeit" type="time" value={uhrzeit} onChange={(e) => e.target.value && setUhrzeit(e.target.value)} required />
        </div>
        <label className="schalter termin-rhythmus">
          <input type="checkbox" checked={zwei} onChange={(e) => setZwei(e.target.checked)} />
          <span>alle 2 Wochen</span>
        </label>
      </div>
      {!titel.trim() && person == null && <p className="hinweis">Bitte einen Titel oder eine Person wählen.</p>}
      <div className="knopf-gruppe umbruch">
        <button className="knopf primaer" type="submit" disabled={!titel.trim() && person == null}>
          Speichern
        </button>
        {t && (
          <>
            <button type="button" className="knopf" onClick={() => void aendereTermin(t.id, { aktiv: !t.aktiv }).then((x) => x && onFertig())}>
              {t.aktiv ? 'Pausieren' : 'Wieder aktivieren'}
            </button>
            <button
              type="button"
              className="knopf text"
              onClick={async () => {
                const w = await frage('Regeltermin löschen', <p>„{terminName(t, personen)}“ löschen? Person, Runde und Themen bleiben.</p>, [
                  { wert: 'loeschen', label: 'Löschen', primaer: true },
                  { wert: 'nein', label: 'Abbrechen' },
                ]);
                if (w === 'loeschen' && (await loescheTermin(t.id))) onFertig();
              }}
            >
              <Icon name="papierkorb" gross={14} /> Löschen
            </button>
          </>
        )}
      </div>
    </form>
  );
}

/** Karte eines Regeltermins: Regel, nächstes Vorkommen, Woche anpassen, bearbeiten, Agenda und Start. */
export function TerminKarte({ t, onBearbeiten }: { t: Termin; onBearbeiten?: () => void }) {
  const { personen } = useZustand();
  const [woche, setWoche] = useState(false);
  const tag = heute();
  const n = t.aktiv ? naechsterTermin(t.regel, tag) : null;
  const p = personen.find((x) => x.id === t.person_id);
  return (
    <div className={`termin-karte ${t.aktiv ? '' : 'termin-pausiert'}`}>
      <div className="termin-text">
        <strong>
          <Icon name="uhr" gross={16} /> {terminName(t, personen)}
        </strong>
        <span className="leise">
          {regelText(t.regel)}
          {art(p) ? ` · ${art(p)}` : ''}
          {!t.aktiv ? ' · pausiert' : n ? ` · nächster: ${terminDatum(n.datum)}, ${n.uhrzeit}${n.abweichend ? ' (verschoben)' : ''}` : ' · in den nächsten Wochen keiner'}
        </span>
      </div>
      <div className="knopf-gruppe">
        {t.aktiv && (
          <button className="knopf klein" onClick={() => setWoche(true)}>
            Woche anpassen
          </button>
        )}
        {p && (
          <button className="knopf klein" onClick={() => navigiere(`/personen/${p.id}`)}>
            Agenda
          </button>
        )}
        {onBearbeiten && (
          <button className="icon-knopf" onClick={onBearbeiten} aria-label="Termin bearbeiten" title="Bearbeiten">
            <Icon name="stift" gross={16} />
          </button>
        )}
      </div>
      <Sheet offen={woche} onZu={() => setWoche(false)} titel={`${terminName(t, personen)}: eine Woche anpassen`}>
        {woche && <WocheAnpassen t={t} start={n?.datum ?? tag} onFertig={() => setWoche(false)} />}
      </Sheet>
    </div>
  );
}

function WocheAnpassen({ t, start, onFertig }: { t: Termin; start: string; onFertig: () => void }) {
  const r = t.regel;
  const [woche, setWoche] = useState(wochenStart(start));
  const jetzt = terminInWoche(r, woche);
  const regelTag = plusTage(woche, r.wochentag - 1);
  const [datum, setDatum] = useState(jetzt?.datum ?? regelTag);
  const [uhrzeit, setUhrzeit] = useState(jetzt?.uhrzeit ?? r.uhrzeit);
  const abweichung = r.abweichungen?.[woche];
  const speichere = async (neu: Regeltermin) => {
    if (await aendereTermin(t.id, { regel: neu })) onFertig();
  };
  const wechsleWoche = (w: string) => {
    setWoche(w);
    const x = terminInWoche(r, w);
    setDatum(x?.datum ?? plusTage(w, r.wochentag - 1));
    setUhrzeit(x?.uhrzeit ?? r.uhrzeit);
  };
  return (
    <div className="formular">
      <p className="hinweis">Die Regel ({regelText(r)}) bleibt. Die Änderung gilt nur für die gewählte Woche.</p>
      <div className="knopf-gruppe umbruch woche-wahl">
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
              datum === regelTag && uhrzeit === r.uhrzeit
                ? mitAbweichung(r, woche, null)
                : mitAbweichung(r, woche, { ...(datum !== regelTag ? { datum } : {}), ...(uhrzeit !== r.uhrzeit ? { uhrzeit } : {}) }),
            )
          }
        >
          Speichern
        </button>
        <button className="knopf" onClick={() => void speichere(mitAbweichung(r, woche, { ausfall: true }))}>
          Fällt diese Woche aus
        </button>
        {abweichung && (
          <button className="knopf text" onClick={() => void speichere(mitAbweichung(r, woche, null))}>
            Wie üblich ({WOCHENTAGE[r.wochentag]} {r.uhrzeit})
          </button>
        )}
      </div>
    </div>
  );
}

// ---------- „Heute“ ----------

/** Termine des Tages mit Agenda-Zahl, Start des Gesprächsmodus und „von Heute entfernen“ (von Hand). */
export function HeuteTermine() {
  const { termine, personen, aufgaben } = useZustand();
  const tag = heute();
  const liste = termine
    .filter((t) => t.aktiv && t.ausgeblendet_am !== tag)
    .map((t) => ({ t, x: naechsterTermin(t.regel, tag) }))
    .filter((e) => e.x?.datum === tag)
    .sort((a, b) => a.x!.uhrzeit.localeCompare(b.x!.uhrzeit));
  const entfernt = termine.filter((t) => t.aktiv && t.ausgeblendet_am === tag && naechsterTermin(t.regel, tag)?.datum === tag);
  if (!liste.length && !entfernt.length) return null;
  return (
    <Abschnitt titel="Termine heute" anzahl={liste.length}>
      {liste.map(({ t, x }) => {
        const p = personen.find((y) => y.id === t.person_id);
        const themen = p ? aufgaben.filter((a) => a.art === 'thema' && (a.status === 'offen' || a.status === 'wartet') && a.personen.includes(p.id)).length : 0;
        return (
          <div key={t.id} className="termin-karte">
            <div className="termin-text">
              <strong>
                {x!.uhrzeit} {terminName(t, personen)}
              </strong>
              <span className="leise">
                {p ? ` · ${themen} ${themen === 1 ? 'Thema' : 'Themen'}` : ''}
                {x!.abweichend ? ' · verschoben' : ''}
              </span>
            </div>
            <div className="knopf-gruppe">
              {p && (
                <>
                  <button className="knopf klein" onClick={() => navigiere(`/personen/${p.id}`)}>
                    Agenda
                  </button>
                  <button className="knopf klein primaer" onClick={() => navigiere(`/gespraech/${p.id}`)}>
                    Starten
                  </button>
                </>
              )}
              <button
                className="icon-knopf"
                onClick={() => void aendereTermin(t.id, { ausgeblendet_am: tag })}
                aria-label="Von Heute entfernen"
                title="Von Heute entfernen (z. B. wenn der Termin vorbei ist)"
              >
                <Icon name="x" gross={16} />
              </button>
            </div>
          </div>
        );
      })}
      {entfernt.length > 0 && (
        <p className="hinweis">
          {entfernt.length === 1 ? '1 Termin' : `${entfernt.length} Termine`} heute entfernt ·{' '}
          <button className="knopf text klein" onClick={() => entfernt.forEach((t) => void aendereTermin(t.id, { ausgeblendet_am: null }))}>
            wieder zeigen
          </button>
        </p>
      )}
    </Abschnitt>
  );
}
