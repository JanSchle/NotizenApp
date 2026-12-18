// Kanban-Ansicht (#/kanban), Konzept Abschnitt 17.1.
// Spalten nach Status-Fluss, Rolle, Person oder Priorität. Ziehen (Pointer Events, auf Touch nach
// langem Drücken) oder „Verschieben nach …“ ändert genau den Wert der Zielspalte.

import './kanban.css';
import { useMemo, useRef, useState } from 'react';
import type { Aufgabe, AufgabeEingabe, Person } from '../../shared/types.ts';
import type { AufgabenFilter, FlussSpalte } from '../../shared/filter.ts';
import { ERLEDIGT_TAGE } from '../../shared/filter.ts';
import { heute } from '../../shared/dates.ts';
import { nachhakDatum } from '../../shared/nachhakfrist.ts';
import { aendere, melde, setzePersonen, useZustand, zustand } from './store.ts';
import { personenVon } from './logik.ts';
import { FokusStern, Zeile, erledigen } from './Aufgaben.tsx';
import { Icon, Leer, RollenBadge, Sheet, SuchAuswahl, frage, normal, rolleKurz, rolleStil, type Treffer } from './ui.tsx';
import { SPALTEN_NACH, berechneSpalten, flussVon, wochenZiel, type Spalte, type SpaltenNach } from './kanban-logik.ts';
import { useZiehen } from './kanban-ziehen.ts';

export type { SpaltenNach } from './kanban-logik.ts';

/** Kompakt (Dashboard): so viele Karten je Spalte, dann „+N weitere“. */
const KOMPAKT_KARTEN = 5;
const SPEICHER_SPALTEN = 'aufgaben-kanban-spalten';

interface Delegation {
  person: number;
  nachhaken: string | null;
}

/** Name einer Aufgabe für Rückfragen, verdeckt bei vertraulichen Aufgaben. */
function nameFuer(a: Aufgabe): string {
  return a.vertraulich && !zustand().vertraulichZeigen ? 'Diese vertrauliche Aufgabe' : `„${a.titel}“`;
}

// ---------- Was ein Ablegen bewirkt ----------

/**
 * Setzt den Wert der Zielspalte an der Aufgabe. Liefert true, wenn etwas geändert wurde.
 * `delegation` fragt nach Person und Nachhaken-Datum (Spalte „Wartet auf“).
 */
async function verschiebe(id: number, ziel: string, nach: SpaltenNach, delegation: (a: Aufgabe) => Promise<Delegation | null>): Promise<boolean> {
  const a = zustand().aufgaben.find((x) => x.id === id);
  if (!a) return false;
  switch (nach) {
    case 'rolle':
      return a.rolle !== ziel && !!(await aendere(id, { rolle: ziel }));
    case 'prio': {
      const p = Number(ziel) as 0 | 1 | 2;
      return a.prio !== p && !!(await aendere(id, { prio: p }));
    }
    case 'person': {
      const ids = personenVon(a);
      // „Ohne Person“ entfernt nur die Hauptperson; sonst kommt die Zielperson nach vorn, die übrigen bleiben
      if (ziel === 'ohne') return ids.length > 0 && !!(await setzePersonen(id, ids.slice(1)));
      const pid = Number(ziel);
      return ids[0] !== pid && !!(await setzePersonen(id, [pid, ...ids.filter((x) => x !== pid)]));
    }
    case 'fluss':
      return verschiebeImFluss(a, ziel as FlussSpalte, delegation);
  }
}

async function verschiebeImFluss(a: Aufgabe, ziel: FlussSpalte, delegation: (a: Aufgabe) => Promise<Delegation | null>): Promise<boolean> {
  const t = heute();
  if (flussVon(a, t) === ziel) return false;

  if (ziel === 'erledigt') return erledigen(a); // mit der bekannten Rückfrage bei offenen Unteraufgaben

  if (ziel === 'wartet') {
    const d = await delegation(a);
    if (!d) return false;
    // status gleich mitsetzen, damit die Karte schon vor der Antwort des Servers in „Wartet auf“ steht
    return !!(await aendere(a.id, { wartet_auf_id: d.person, nachhaken: d.nachhaken, status: 'wartet' }));
  }

  const e: AufgabeEingabe = {};
  if (ziel === 'heute') e.faellig = t;
  else if (ziel === 'woche') {
    const d = wochenZiel(t);
    if (!d) {
      melde('Heute ist Sonntag, diese Woche hat keinen Tag mehr. Bitte „Heute“ wählen oder das Datum im Detail setzen.', 'fehler');
      return false;
    }
    e.faellig = d;
  } else e.faellig = null; // Eingang
  // Top 3 von heute hielte die Karte sonst in „Heute“
  if (ziel !== 'heute' && a.fokus === t) e.fokus = null;

  const z = zustand();
  const an = z.personen.find((p) => p.id === a.wartet_auf_id)?.name ?? 'jemanden';
  if (a.status === 'wartet') {
    const w = await frage('Delegation aufheben?', <p>{nameFuer(a)} wartet auf {an}. Die Aufgabe liegt danach wieder bei dir.</p>, [
      { wert: 'ja', label: 'Delegation aufheben', primaer: true },
    ]);
    if (!w) return false;
    e.wartet_auf_id = null;
    e.status = 'offen';
  } else if (a.status === 'erledigt') {
    e.status = 'offen'; // wieder öffnen
    if (a.wartet_auf_id != null) {
      const w = await frage('Delegation aufheben?', <p>{nameFuer(a)} war an {an} delegiert.</p>, [
        { wert: 'ja', label: 'Delegation aufheben', primaer: true },
        { wert: 'nein', label: `Weiter auf ${an} warten` },
      ]);
      if (!w) return false;
      if (w === 'ja') e.wartet_auf_id = null;
      else e.status = 'wartet';
    }
  }
  return !!(await aendere(a.id, e));
}

// ---------- Board ----------

/** Board ohne Seitenrahmen, auch als Dashboard-Baustein (kompakt) nutzbar. */
export function KanbanBoard({ filter, spaltenNach, kompakt = false }: { filter: AufgabenFilter; spaltenNach: SpaltenNach; kompakt?: boolean }) {
  const { aufgaben, personen, rollen, vertraulichZeigen } = useZustand();
  const t = heute();
  const boardRef = useRef<HTMLDivElement>(null);
  const [aufgeklappt, setAufgeklappt] = useState<string[]>([]);
  const [menue, setMenue] = useState<{ id: number; von: string } | null>(null);
  const [delegieren, setDelegieren] = useState<{ a: Aufgabe; fertig: (d: Delegation | null) => void } | null>(null);

  const spalten = useMemo(
    () => berechneSpalten(aufgaben, filter, spaltenNach, t, { rollen, personen, vertraulichZeigen }),
    [aufgaben, filter, spaltenNach, t, rollen, personen, vertraulichZeigen],
  );

  const delegation = (a: Aufgabe) =>
    new Promise<Delegation | null>((ok) =>
      setDelegieren({
        a,
        fertig: (d) => {
          setDelegieren(null);
          ok(d);
        },
      }),
    );

  const ziehen = useZiehen(boardRef, (id, ziel) => void verschiebe(id, ziel, spaltenNach, delegation));

  const zuSpalte = (schluessel: string) => {
    const el = boardRef.current?.querySelector(`[data-spalte="${CSS.escape(schluessel)}"]`);
    el?.scrollIntoView({ behavior: 'smooth', inline: 'start', block: 'nearest' });
  };

  const menueAufgabe = menue ? aufgaben.find((x) => x.id === menue.id) : undefined;

  return (
    <div className={`kanban ${kompakt ? 'kanban-kompakt' : ''}`}>
      {!kompakt && (
        <nav className="kanban-sprung" aria-label="Zu Spalte springen">
          {spalten.map((s) => (
            <button key={s.schluessel} className="kanban-sprung-knopf" onClick={() => zuSpalte(s.schluessel)}>
              {s.label} <span className="zaehler">{s.aufgaben.length}</span>
            </button>
          ))}
        </nav>
      )}
      <div className={`kanban-board ${ziehen.ziehtId != null ? 'zieht' : ''}`} ref={boardRef}>
        {spalten.map((s) => {
          const offen = !kompakt || aufgeklappt.includes(s.schluessel);
          const sichtbar = offen ? s.aufgaben : s.aufgaben.slice(0, KOMPAKT_KARTEN);
          const rest = s.aufgaben.length - sichtbar.length;
          return (
            <section
              key={s.schluessel}
              className={`kanban-spalte ${ziehen.zielSpalte === s.schluessel && ziehen.ziehtId != null ? 'ziel' : ''}`}
              data-spalte={s.schluessel}
              aria-label={`${s.label}, ${s.aufgaben.length} ${s.aufgaben.length === 1 ? 'Aufgabe' : 'Aufgaben'}`}
            >
              <header className="kanban-spalte-kopf">
                <h2>
                  {s.rolle && <RollenBadge rolle={s.rolle} />}
                  <span>{s.label}</span>
                </h2>
                <span className="zaehler">{s.aufgaben.length}</span>
              </header>
              {spaltenNach === 'fluss' && s.schluessel === 'erledigt' && !kompakt && <p className="kanban-spalte-hinweis leise">letzte {ERLEDIGT_TAGE} Tage</p>}
              {s.aufgaben.length === 0 ? (
                <p className="leer kanban-leer">{s.leer}</p>
              ) : (
                <ul className="kanban-karten">
                  {sichtbar.map((a) => (
                    <li
                      key={a.id}
                      className={`kanban-karte ${ziehen.ziehtId === a.id ? 'gezogen' : ''}`}
                      onPointerDown={(e) => ziehen.start(e, a.id, s.schluessel)}
                      onClickCapture={ziehen.klickNachZiehen}
                    >
                      <ul className="liste">
                        <Zeile
                          a={a}
                          zeigeRolle={spaltenNach !== 'rolle'}
                          aktionen={
                            <div className="kanban-aktionen">
                              <FokusStern a={a} />
                              <button
                                className="icon-knopf leise kanban-menue-knopf"
                                onClick={() => setMenue({ id: a.id, von: s.schluessel })}
                                aria-label="Verschieben nach …"
                                title="Verschieben nach …"
                              >
                                <Icon name="mehr" gross={18} />
                              </button>
                            </div>
                          }
                        />
                      </ul>
                    </li>
                  ))}
                </ul>
              )}
              {rest > 0 && (
                <button className="knopf text klein kanban-weitere" onClick={() => setAufgeklappt([...aufgeklappt, s.schluessel])}>
                  +{rest} weitere
                </button>
              )}
            </section>
          );
        })}
      </div>

      <Sheet offen={!!menueAufgabe && !!menue} onZu={() => setMenue(null)} titel="Verschieben nach …">
        {menueAufgabe && menue && (
          <VerschiebenMenue
            spalten={spalten}
            von={menue.von}
            onWahl={async (ziel) => {
              setMenue(null);
              const label = spalten.find((s) => s.schluessel === ziel)?.label ?? ziel;
              const ok = await verschiebe(menueAufgabe.id, ziel, spaltenNach, delegation);
              // Erledigen meldet sich selbst (mit Rückgängig)
              if (ok && !(spaltenNach === 'fluss' && ziel === 'erledigt')) melde(`Verschoben nach „${label}“`);
            }}
          />
        )}
      </Sheet>

      <Sheet offen={!!delegieren} onZu={() => delegieren?.fertig(null)} titel="Delegieren: wartet auf …">
        {delegieren && <DelegierenFormular a={delegieren.a} onFertig={delegieren.fertig} />}
      </Sheet>
    </div>
  );
}

function VerschiebenMenue({ spalten, von, onWahl }: { spalten: Spalte[]; von: string; onWahl: (ziel: string) => void }) {
  return (
    <ul className="kanban-ziele">
      {spalten.map((s, i) => {
        const hier = s.schluessel === von;
        return (
          <li key={s.schluessel}>
            <button className={`kanban-ziel ${hier ? 'hier' : ''}`} disabled={hier} onClick={() => onWahl(s.schluessel)} autoFocus={i === (von === spalten[0]?.schluessel ? 1 : 0)}>
              {s.rolle && <RollenBadge rolle={s.rolle} />}
              <span className="such-titel">{s.label}</span>
              {hier ? <span className="leise">hier</span> : <span className="zaehler">{s.aufgaben.length}</span>}
            </button>
          </li>
        );
      })}
    </ul>
  );
}

/** Person (Suche über Name und Kürzel) und Nachhaken-Datum, Vorschlag: übliche Frist der Person (Standard +3 Werktage). */
function DelegierenFormular({ a, onFertig }: { a: Aufgabe; onFertig: (d: Delegation | null) => void }) {
  const { personen } = useZustand();
  const [person, setPerson] = useState<Person | null>(null);
  const [nachhaken, setNachhaken] = useState(nachhakDatum(null, heute()));
  const betroffen = personenVon(a);

  const finde = (q: string): Treffer[] => {
    const woerter = normal(q).split(/\s+/).filter(Boolean);
    const nq = normal(q);
    const passt = personen
      .filter((p) => p.aktiv || woerter.length > 0)
      .filter((p) => woerter.every((w) => normal(`${p.name} ${p.kuerzel}`).includes(w)));
    // Ohne Suche zuerst die Personen der Aufgabe; mit Suche Kürzel exakt, dann Name beginnt mit
    const rang = (p: Person) =>
      nq ? (normal(p.kuerzel) === nq ? 0 : normal(p.name).startsWith(nq) ? 1 : 2) : betroffen.includes(p.id) ? 0 : 1;
    passt.sort((x, y) => rang(x) - rang(y) || x.name.localeCompare(y.name, 'de'));
    return passt.map((p) => ({
      key: p.id,
      wahl: () => {
        setPerson(p);
        setNachhaken(nachhakDatum(p, heute()));
      },
      inhalt: (
        <>
          <Icon name="person" gross={16} />
          <span className="such-titel">{p.name}</span>
          <span className="leise">{[p.kuerzel, p.bereich].filter(Boolean).join(' · ')}</span>
          {!p.aktiv && <span className="chip chip-leise">inaktiv</span>}
        </>
      ),
    }));
  };

  return (
    <div className="kanban-delegieren">
      <p className="hinweis">{nameFuer(a)} wird delegiert und steht dann unter „Wartet auf“.</p>
      {person ? (
        <>
          <div className="feld">
            <label>An</label>
            <div className="mit-knopf">
              <span className="chip">
                <Icon name="person" gross={12} /> {person.name}
                {person.kuerzel ? ` · ${person.kuerzel}` : ''}
              </span>
              <button className="knopf text klein" onClick={() => setPerson(null)}>
                Andere Person
              </button>
            </div>
          </div>
          <div className="feld">
            <label htmlFor="kanban-nachhaken">Nachhaken am</label>
            <input id="kanban-nachhaken" type="date" value={nachhaken} onChange={(e) => setNachhaken(e.target.value)} />
          </div>
          <div className="frage-knoepfe kanban-delegieren-knoepfe">
            <button className="knopf primaer" onClick={() => onFertig({ person: person.id, nachhaken: nachhaken || null })} autoFocus>
              Delegieren
            </button>
            <button className="knopf text" onClick={() => onFertig(null)}>
              Abbrechen
            </button>
          </div>
        </>
      ) : (
        <SuchAuswahl label="Person suchen" platzhalter="Name oder Kürzel …" finde={finde} onZu={() => onFertig(null)} leerText="Keine Person gefunden. Neue Personen legst du unter „Personen“ an." />
      )}
    </div>
  );
}

// ---------- Seite mit Schalter und Filterleiste ----------

function gemerkteSpalten(): SpaltenNach {
  try {
    const v = localStorage.getItem(SPEICHER_SPALTEN);
    return SPALTEN_NACH.some((s) => s.id === v) ? (v as SpaltenNach) : 'fluss';
  } catch {
    return 'fluss';
  }
}

export function KanbanSeite() {
  const { aufgaben, personen, rollen, vertraulichZeigen } = useZustand();
  const [nach, setNach] = useState<SpaltenNach>(gemerkteSpalten);
  const [rolle, setRolle] = useState<string | null>(null);
  const [person, setPerson] = useState<number | null>(null);
  const [tag, setTag] = useState<string | null>(null);
  const [ohneUnter, setOhneUnter] = useState(false);
  const [suche, setSuche] = useState('');

  const waehle = (n: SpaltenNach) => {
    setNach(n);
    try {
      localStorage.setItem(SPEICHER_SPALTEN, n);
    } catch {
      /* ohne Speicher gilt die Wahl nur bis zum Neuladen */
    }
  };

  const filter = useMemo<AufgabenFilter>(
    () => ({
      ...(rolle ? { rollen: [rolle] } : {}),
      ...(person != null ? { personen: [person] } : {}),
      ...(tag ? { tags: [tag] } : {}),
      ...(ohneUnter ? { unteraufgaben: 'ohne' as const } : {}),
      ...(suche.trim() ? { suche: suche.trim() } : {}),
    }),
    [rolle, person, tag, ohneUnter, suche],
  );
  const gefiltert = Object.keys(filter).length > 0;

  // Auswahl nur aus Personen und Tags, die im Board vorkommen; Tags verdeckter Aufgaben nicht verraten
  const imBoard = aufgaben.filter((a) => a.status === 'offen' || a.status === 'wartet' || a.status === 'erledigt');
  const personenIds = new Set(imBoard.flatMap((a) => [...personenVon(a), ...(a.wartet_auf_id != null ? [a.wartet_auf_id] : [])]));
  if (person != null) personenIds.add(person);
  const personenWahl = personen.filter((p) => personenIds.has(p.id)).sort((x, y) => x.name.localeCompare(y.name, 'de'));
  const tags = [...new Set(imBoard.filter((a) => !a.vertraulich || vertraulichZeigen).flatMap((a) => a.tags)), ...(tag ? [tag] : [])]
    .filter((x, i, l) => l.indexOf(x) === i)
    .sort((x, y) => x.localeCompare(y, 'de'));

  const zuruecksetzen = () => {
    setRolle(null);
    setPerson(null);
    setTag(null);
    setOhneUnter(false);
    setSuche('');
  };

  return (
    <div className="ansicht kanban-seite">
      <header className="ansicht-kopf">
        <div>
          <h1>Kanban</h1>
          <p className="leise">Karte in eine andere Spalte ziehen, auf dem iPhone lange drücken. Oder über ⋯ verschieben.</p>
        </div>
      </header>

      <div className="kanban-schalter" role="group" aria-label="Spalten nach">
        <span className="kanban-schalter-label">Spalten nach</span>
        <div className="segmente">
          {SPALTEN_NACH.map((s) => (
            <button key={s.id} className={`segment ${nach === s.id ? 'an' : ''}`} aria-pressed={nach === s.id} onClick={() => waehle(s.id)}>
              {s.label}
            </button>
          ))}
        </div>
      </div>

      <div className="suchfeld kanban-suche">
        <Icon name="lupe" />
        <input value={suche} onChange={(e) => setSuche(e.target.value)} placeholder="Titel oder Notiz …" aria-label="Aufgaben im Board durchsuchen" type="search" />
      </div>

      <div className="filter kanban-filter">
        {rollen.length > 0 && (
          <div className="segmente" role="group" aria-label="Rolle">
            {rollen.map((r) => (
              <button
                key={r.code}
                className={`segment ${rolle === r.code ? 'an' : ''}`}
                aria-pressed={rolle === r.code}
                onClick={() => setRolle(rolle === r.code ? null : r.code)}
                title={rolleKurz(r.code)}
              >
                <b style={rolleStil(r.code)}>{r.code}</b>
              </button>
            ))}
          </div>
        )}
        <select className="kanban-auswahl" value={person ?? ''} onChange={(e) => setPerson(e.target.value ? Number(e.target.value) : null)} aria-label="Person">
          <option value="">Alle Personen</option>
          {personenWahl.map((p) => (
            <option key={p.id} value={p.id}>
              {p.name}
            </option>
          ))}
        </select>
        <select className="kanban-auswahl" value={tag ?? ''} onChange={(e) => setTag(e.target.value || null)} aria-label="Tag">
          <option value="">Alle Tags</option>
          {tags.map((x) => (
            <option key={x} value={x}>
              #{x}
            </option>
          ))}
        </select>
        <button className={`segment ${ohneUnter ? 'an' : ''}`} aria-pressed={ohneUnter} onClick={() => setOhneUnter(!ohneUnter)}>
          <Icon name="unter" gross={14} /> Unteraufgaben ausblenden
        </button>
        {gefiltert && (
          <button className="knopf text klein" onClick={zuruecksetzen}>
            Filter zurücksetzen
          </button>
        )}
      </div>

      {suche.trim() && !vertraulichZeigen && aufgaben.some((a) => a.vertraulich) && (
        <p className="hinweis">Vertrauliche Aufgaben werden nicht durchsucht. Mit dem Auge oben rechts auch sie.</p>
      )}
      {aufgaben.length === 0 ? <Leer>Noch keine Aufgaben.</Leer> : <KanbanBoard filter={filter} spaltenNach={nach} />}
    </div>
  );
}
