// Wochenplanung: geführte 15 Minuten in fünf Schritten, im Stil des Tagesabschlusses (Rituale.tsx).
// Planungstag Montag (plant die laufende Woche) oder Freitag (plant die nächste), Einstellung alltag:planung_tag.
// Erledigte Planungen stehen in alltag:wochenplanung (Woche → Zeitpunkt), siehe shared/liegengeblieben.ts.

import './wochenplanung.css';
import { useEffect, useState, type ReactNode } from 'react';
import type { Aufgabe, Person } from '../../shared/types.ts';
import { istRunde } from '../../shared/types.ts';
import { ausIso, datumText, heute, plusTage, plusWerktage, wochenStart } from '../../shared/dates.ts';
import { naechsterWochentag } from '../../shared/wiederholung.ts';
import { nachhakDatum } from '../../shared/nachhakfrist.ts';
import {
  MAX_ZIEL_FOKUS,
  PLANUNG_KEY,
  PLANUNG_TAG_KEY,
  PLANUNG_WEG_KEY,
  ZIEL_FOKUS_KEY,
  ersterTag,
  liegengeblieben,
  mitPlanung,
  planungTag,
  planungen,
  planungsWoche,
  planungsZeitraum,
  zeigePlanungHinweis,
  zielFokus,
  type PlanungTag,
} from '../../shared/liegengeblieben.ts';
import { aendere, leseEinstellung, melde, schliesseAb, schreibeEinstellung, useZustand } from './store.ts';
import { betrifftPerson, blockierteNachHinten, istAktiv, naechsterWerktag, sortiere, sortiereNachhaken } from './logik.ts';
import { FokusStern, Liste, Zeile, erledigen } from './Aufgaben.tsx';
import { NachhakenKnoepfe } from './Ansichten.tsx';
import { Wochenziele } from './Rituale.tsx';
import { LiegenTageWahl, LiegengebliebenLeer, LiegengebliebenListe, useLiegenTage } from './Liegengeblieben.tsx';
import { useFunktion } from './funktionen.tsx';
import { Abschnitt, Icon, Leer, rolleKurz, rollenCodes, rolleStil } from './ui.tsx';

// ---------- Stand der Planung (Einstellungen) ----------

interface Stand {
  pt: PlanungTag;
  /** Rohwert von alltag:wochenplanung */
  roh: string | null;
  /** Woche, für die der Hinweis auf „Heute“ weggeklickt wurde */
  weg: string | null;
}

/** Lädt Planungstag, erledigte Planungen und Wegklick; null, solange es lädt. Offline: Standardwerte. */
function useStand(): [Stand | null, (s: Stand) => void] {
  const [s, setS] = useState<Stand | null>(null);
  useEffect(() => {
    let aktiv = true;
    Promise.all([leseEinstellung(PLANUNG_TAG_KEY), leseEinstellung(PLANUNG_KEY), leseEinstellung(PLANUNG_WEG_KEY)])
      .then(([pt, roh, weg]) => aktiv && setS({ pt: planungTag(pt), roh, weg }))
      .catch(() => aktiv && setS({ pt: 'mo', roh: null, weg: null }));
    return () => {
      aktiv = false;
    };
  }, []);
  return [s, setS];
}

const zeitText = (iso: string) => new Date(iso).toLocaleString('de-DE', { weekday: 'short', day: 'numeric', month: 'numeric', hour: '2-digit', minute: '2-digit' });
const kw = (woche: string) => woche.slice(-2).replace(/^0/, '');
const gross = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);

// ---------- Hinweis auf „Heute“ ----------

/** Karte auf „Heute“ am Planungstag und am Tag danach, solange die Planung der Woche fehlt. Für die Woche wegklickbar. */
export function WochenplanungHinweis() {
  const [s, setS] = useStand();
  const t = heute();
  if (!s || !zeigePlanungHinweis(t, s.pt)) return null;
  const woche = planungsWoche(t, s.pt);
  if (planungen(s.roh)[woche] || s.weg === woche) return null;
  const wegklicken = () => {
    setS({ ...s, weg: woche });
    schreibeEinstellung(PLANUNG_WEG_KEY, woche).catch(() => {});
  };
  return (
    <section className="abschnitt abschnitt-akzent wp-hinweis" aria-label="Wochenplanung">
      <p>
        <b>Wochenplanung (15 Min.) für KW {kw(woche)}</b>
        <br />
        <span className="leise">Überfälliges entscheiden, Delegiertes durchsehen, Ziele und Top 3 setzen.</span>
      </p>
      <div className="knopf-gruppe">
        <button className="knopf text" onClick={wegklicken}>
          Diese Woche nicht
        </button>
        <a className="knopf primaer" href="#/wochenplanung">
          Starten
        </a>
      </div>
    </section>
  );
}

// ---------- Schritt 1: Überfälliges entscheiden ----------

type Zaehle = (art: keyof Protokoll) => void;

interface Protokoll {
  terminiert: number;
  delegiert: number;
  verworfen: number;
  erledigt: number;
  nachgehakt: number;
}
const LEER: Protokoll = { terminiert: 0, delegiert: 0, verworfen: 0, erledigt: 0, nachgehakt: 0 };

function UeberfaelligAktionen({ a, freitag, zaehle }: { a: Aufgabe; freitag: string; zaehle: Zaehle }) {
  const { personen } = useZustand();
  const t = heute();
  const [laeuft, setLaeuft] = useState(false);
  const [datum, setDatum] = useState('');
  const morgen = naechsterWerktag(t);
  const naechsteWoche = plusTage(wochenStart(t), 7);
  const los = async (fn: () => Promise<unknown>, art: keyof Protokoll) => {
    setLaeuft(true);
    try {
      if (await fn()) zaehle(art);
    } finally {
      setLaeuft(false);
    }
  };
  const termin = (d: string) => los(() => aendere(a.id, { faellig: d }), 'terminiert');
  const waehlbar = personen.filter((p) => p.aktiv && !istRunde(p)).sort((x, y) => x.name.localeCompare(y.name, 'de'));
  return (
    <div className="wp-aktionen" role="group" aria-label="Entscheiden">
      <button className="knopf klein" disabled={laeuft} onClick={() => termin(morgen)}>
        {gross(datumText(morgen, t))}
      </button>
      {freitag !== morgen && (
        <button className="knopf klein" disabled={laeuft} onClick={() => termin(freitag)}>
          {gross(datumText(freitag, t))}
        </button>
      )}
      <button className="knopf klein" disabled={laeuft} title={`Montag, ${datumText(naechsteWoche, t)}`} onClick={() => termin(naechsteWoche)}>
        Nächste Woche
      </button>
      <input type="date" min={t} aria-label="Anderes Datum" disabled={laeuft} value={datum} onChange={(e) => setDatum(e.target.value)} />
      {datum && (
        <button className="knopf klein primaer" disabled={laeuft} onClick={() => termin(datum)}>
          Setzen
        </button>
      )}
      <select
        aria-label="Delegieren an"
        value=""
        disabled={laeuft}
        onChange={(e) => {
          const id = Number(e.target.value);
          if (id) los(() => aendere(a.id, { wartet_auf_id: id, status: 'wartet', nachhaken: nachhakDatum(waehlbar.find((p) => p.id === id), t) }), 'delegiert');
        }}
      >
        <option value="">Delegieren an …</option>
        {waehlbar.map((p) => (
          <option key={p.id} value={p.id}>
            {p.name}
          </option>
        ))}
      </select>
      <button className="knopf klein" disabled={laeuft} onClick={() => los(() => erledigen(a), 'erledigt')}>
        Erledigt
      </button>
      <button className="knopf klein text" disabled={laeuft} onClick={() => los(() => schliesseAb(a, 'verworfen'), 'verworfen')}>
        Verwerfen
      </button>
    </div>
  );
}

// ---------- Schritt 2: Wartet auf ----------

function WartetNachPerson({ zaehle }: { zaehle: Zaehle }) {
  const { aufgaben, personen } = useZustand();
  const t = heute();
  const wartend = sortiereNachhaken(aufgaben.filter((a) => a.status === 'wartet'));
  if (!wartend.length) return <Leer>Nichts delegiert, auf das du wartest.</Leer>;
  const gruppen = new Map<number, Aufgabe[]>();
  for (const a of wartend) gruppen.set(a.wartet_auf_id ?? 0, [...(gruppen.get(a.wartet_auf_id ?? 0) ?? []), a]);
  const faellig = (a: Aufgabe) => !!a.nachhaken && a.nachhaken <= t;
  // Personen mit fälligem Nachhaken zuerst
  const reihe = [...gruppen.entries()].sort((x, y) => y[1].filter(faellig).length - x[1].filter(faellig).length);
  return (
    <>
      {reihe.map(([pid, liste]) => {
        const p = personen.find((x) => x.id === pid);
        const n = liste.filter(faellig).length;
        return (
          <div key={pid} className="wp-person">
            <div className="wp-person-kopf">
              <h4>{p ? <a href={`#/personen/${p.id}`}>{p.name}</a> : 'Ohne Person'}</h4>
              <span className="zaehler">{liste.length}</span>
              {n > 0 && <span className="chip chip-warn">{n} nachhaken</span>}
            </div>
            <Liste
              aufgaben={liste}
              zeigeRolle={false}
              aktionen={(a) => (
                <span onClickCapture={() => zaehle('nachgehakt')}>
                  <NachhakenKnoepfe a={a} />
                </span>
              )}
            />
          </div>
        );
      })}
    </>
  );
}

// ---------- Schritt 5: Woche vorbereiten ----------

function gespraechArt(p: Person): string {
  if (istRunde(p)) return 'Runde';
  if (p.beziehung === 'chef') return 'Jour fixe';
  if (p.beziehung === 'mitarbeiter') return '1:1';
  return 'Gespräch';
}

function Gespraeche() {
  const { aufgaben, personen } = useZustand();
  const gespraechAn = useFunktion('gespraech');
  const themen = aufgaben.filter((a) => istAktiv(a) && a.art === 'thema');
  const mit = personen
    .filter((p) => themen.some((a) => betrifftPerson(a, p.id)))
    .map((p) => ({ p, n: themen.filter((a) => betrifftPerson(a, p.id)).length }))
    .sort((x, y) => y.n - x.n || x.p.name.localeCompare(y.p.name, 'de'));
  if (!mit.length) return <Leer>Keine offenen Gesprächsthemen.</Leer>;
  return (
    <ul className="wp-gespraeche">
      {mit.map(({ p, n }) => (
        <li key={p.id}>
          <span className="wp-name">{p.name}</span>
          <span className="chip chip-leise">{gespraechArt(p)}</span>
          <span className="leise">
            {n} Thema{n === 1 ? '' : 'en'}
          </span>
          <a className="knopf klein" href={`#/personen/${p.id}`}>
            Agenda
          </a>
          {gespraechAn && (
            <a className="knopf klein text" href={`#/gespraech/${p.id}`}>
              Gespräch
            </a>
          )}
        </li>
      ))}
    </ul>
  );
}

function TopDrei({ tag }: { tag: string }) {
  const { aufgaben } = useZustand();
  const [alle, setAlle] = useState(false);
  const t = heute();
  const gewaehlt = aufgaben.filter((a) => a.fokus === tag && istAktiv(a)).length;
  const kandidaten = blockierteNachHinten(sortiere(aufgaben.filter((a) => a.status === 'offen')), aufgaben);
  return (
    <Abschnitt titel={`Top 3 für ${datumText(tag, t)}`} anzahl={gewaehlt} akzent hinweis={`Was muss ${datumText(tag, t)} auf jeden Fall passieren? Höchstens drei, Stern antippen. (${gewaehlt}/3 gewählt)`}>
      {kandidaten.length ? (
        <>
          <Liste aufgaben={alle ? kandidaten : kandidaten.slice(0, 12)} aktionen={(a) => <FokusStern a={a} tag={tag} />} />
          {kandidaten.length > 12 && (
            <button className="knopf text" onClick={() => setAlle(!alle)}>
              {alle ? 'Weniger zeigen' : `Alle ${kandidaten.length} zeigen`}
            </button>
          )}
        </>
      ) : (
        <Leer>Keine offenen Aufgaben.</Leer>
      )}
    </Abschnitt>
  );
}

// ---------- Zusammenfassung ----------

function Zusammenfassung({ woche, von, bis, erster, protokoll, liegenAnzahl, onNochmal }: {
  woche: string;
  von: string;
  bis: string;
  erster: string;
  protokoll: Protokoll;
  liegenAnzahl: number | null;
  onNochmal: () => void;
}) {
  const { aufgaben } = useZustand();
  const t = heute();
  const [ziele, setZiele] = useState<{ code: string; text: string; schwerpunkt: boolean }[] | null>(null);
  useEffect(() => {
    const codes = rollenCodes();
    Promise.all([leseEinstellung(ZIEL_FOKUS_KEY), ...codes.map((c) => leseEinstellung(`wochenziel:${woche}:${c}`))])
      .then(([f, ...werte]) => {
        const fokus = zielFokus(f, woche);
        setZiele(codes.map((code, i) => ({ code, text: werte[i] ?? '', schwerpunkt: fokus.includes(code) })).filter((z) => z.text));
      })
      .catch(() => setZiele([]));
  }, [woche]);

  const top = sortiere(aufgaben.filter((a) => a.fokus === erster && istAktiv(a)));
  const faellig = aufgaben.filter((a) => istAktiv(a) && a.faellig && a.faellig >= von && a.faellig <= bis).length;
  const nochUeberfaellig = aufgaben.filter((a) => a.status === 'offen' && a.faellig && a.faellig < t).length;
  const nachhaken = aufgaben.filter((a) => a.status === 'wartet' && a.nachhaken && a.nachhaken <= t).length;
  const entschieden: string[] = [];
  if (protokoll.terminiert) entschieden.push(`${protokoll.terminiert} neu terminiert`);
  if (protokoll.delegiert) entschieden.push(`${protokoll.delegiert} delegiert`);
  if (protokoll.erledigt) entschieden.push(`${protokoll.erledigt} erledigt`);
  if (protokoll.verworfen) entschieden.push(`${protokoll.verworfen} verworfen`);
  if (protokoll.nachgehakt) entschieden.push(`${protokoll.nachgehakt}× nachgehakt`);
  const schwerpunkte = (ziele ?? []).filter((z) => z.schwerpunkt);
  const zeigeZiele = schwerpunkte.length ? schwerpunkte : (ziele ?? []);

  return (
    <div className="ritual">
      <p className="wp-erledigt">
        <Icon name="check" gross={16} /> Wochenplanung KW {kw(woche)} gemacht.
      </p>
      <ul className="wp-zusammenfassung">
        <li>
          <b>Entschieden:</b> {entschieden.length ? entschieden.join(', ') : 'nichts geändert'}
          {nochUeberfaellig > 0 && <span className="leise"> · noch {nochUeberfaellig} überfällig</span>}
          {nachhaken > 0 && <span className="leise"> · {nachhaken}× heute nachhaken</span>}
        </li>
        {liegenAnzahl !== null && (
          <li>
            <b>Liegengeblieben:</b> {liegenAnzahl ? `noch ${liegenAnzahl}` : 'nichts mehr'}
          </li>
        )}
        <li>
          <b>{schwerpunkte.length ? 'Schwerpunkte' : 'Ziele'}:</b>{' '}
          {ziele === null ? '…' : zeigeZiele.length ? '' : 'keine eingetragen'}
          {zeigeZiele.length > 0 && (
            <ul className="wp-ziel-liste">
              {zeigeZiele.map((z) => (
                <li key={z.code}>
                  <b style={rolleStil(z.code)} className="wp-rolle">
                    {z.code}
                  </b>{' '}
                  {rolleKurz(z.code)}: {z.text}
                </li>
              ))}
            </ul>
          )}
        </li>
        <li>
          <b>In KW {kw(woche)} fällig:</b> {faellig} Aufgabe{faellig === 1 ? '' : 'n'}
        </li>
      </ul>
      <Abschnitt titel={`Top 3 für ${datumText(erster, t)}`} anzahl={top.length}>
        {top.length ? <Liste aufgaben={top} /> : <Leer>Noch keine gewählt.</Leer>}
      </Abschnitt>
      <p className="hinweis">
        Freitag dann der Rückblick: <a href="#/woche">Woche</a> öffnen, Erledigtes ansehen und das Wichtigste je Rolle für die nächste Woche festlegen.
      </p>
      <div className="detail-fuss">
        <button className="knopf" onClick={onNochmal}>
          Noch einmal durchgehen
        </button>
        <a className="knopf primaer" href="#/heute">
          Zu „Heute“
        </a>
      </div>
    </div>
  );
}

// ---------- Seite ----------

/** Seite #/wochenplanung */
export function Wochenplanung() {
  const { aufgaben } = useZustand();
  const liegenAn = useFunktion('liegengeblieben');
  const [s, setS] = useStand();
  const [tage, setTage] = useLiegenTage();
  const [schritt, setSchritt] = useState(0);
  const [fertig, setFertig] = useState(false);
  const [protokoll, setProtokoll] = useState<Protokoll>(LEER);
  const zaehle: Zaehle = (art) => setProtokoll((p) => ({ ...p, [art]: p[art] + 1 }));
  const t = heute();

  if (!s) return <div className="ansicht"><Leer>lädt …</Leer></div>;

  const woche = planungsWoche(t, s.pt);
  const { von, bis } = planungsZeitraum(t, s.pt);
  const erster = ersterTag(t, s.pt);
  const freitag = plusTage(von, 4) >= t ? plusTage(von, 4) : naechsterWochentag(t, 5);
  const erledigtAm = planungen(s.roh)[woche];

  const ueberfaellig = blockierteNachHinten(sortiere(aufgaben.filter((a) => a.status === 'offen' && a.faellig && a.faellig < t)), aufgaben);
  const liegen = liegenAn && tage !== null ? liegengeblieben(aufgaben, t, tage) : [];
  const inWoche = aufgaben
    .filter((a) => istAktiv(a) && a.faellig && a.faellig >= von && a.faellig <= bis)
    .sort((x, y) => (x.faellig ?? '').localeCompare(y.faellig ?? '') || y.prio - x.prio || x.id - y.id);

  const waehlePt = (pt: PlanungTag) => {
    if (pt === s.pt) return;
    setS({ ...s, pt });
    schreibeEinstellung(PLANUNG_TAG_KEY, pt === 'mo' ? null : pt).catch((err) => {
      setS(s);
      melde((err as Error).message, 'fehler');
    });
  };

  const schritte: { titel: string; inhalt: ReactNode }[] = [
    {
      titel: 'Überfälliges',
      inhalt: (
        <>
          <p className="hinweis">
            Je Aufgabe eine Entscheidung: neu terminieren, abgeben, erledigt oder verwerfen. Ehrlich sein: Was seit Wochen schiebt, ist oft keine Aufgabe mehr.
          </p>
          {ueberfaellig.length ? (
            <ul className="liste wp-liste">
              {ueberfaellig.map((a) => (
                <Zeile key={a.id} a={a} aktionen={<UeberfaelligAktionen a={a} freitag={freitag} zaehle={zaehle} />} />
              ))}
            </ul>
          ) : (
            <Leer>Nichts überfällig.</Leer>
          )}
        </>
      ),
    },
    {
      titel: 'Wartet auf',
      inhalt: (
        <>
          <p className="hinweis">
            Delegiertes je Person. Wo das Nachhaken fällig ist: kurz per Teams oder Mail nachfragen, dann „+3 WT“. Was länger als 14 Tage hängt, gehört ins nächste 1:1.
          </p>
          <WartetNachPerson zaehle={zaehle} />
        </>
      ),
    },
    ...(liegenAn
      ? [
          {
            titel: 'Liegengebliebenes',
            inhalt: (
              <>
                <p className="hinweis">Offene Aufgaben, an denen sich lange nichts getan hat. Erledigen, einplanen, abgeben, verwerfen oder später noch mal fragen.</p>
                {tage === null ? (
                  <Leer>lädt …</Leer>
                ) : (
                  <>
                    {liegen.length ? <LiegengebliebenListe aufgaben={liegen} /> : <LiegengebliebenLeer tage={tage} />}
                    <div className="wp-fuss">
                      <LiegenTageWahl tage={tage} onWahl={setTage} />
                    </div>
                  </>
                )}
              </>
            ),
          },
        ]
      : []),
    {
      titel: 'Wochenziele',
      inhalt: (
        <>
          <p className="hinweis">
            Je Rolle die eine Sache, die in KW {kw(woche)} zählt. Nicht jede Rolle braucht diese Woche ein Ziel. Markiere höchstens {MAX_ZIEL_FOKUS} mit dem Stern als Schwerpunkt.
          </p>
          <Wochenziele woche={woche} schwerpunktWaehlen />
        </>
      ),
    },
    {
      titel: 'Woche vorbereiten',
      inhalt: (
        <>
          <Abschnitt titel={`Fällig in KW ${kw(woche)}`} anzahl={inWoche.length} hinweis={inWoche.length > 12 ? 'Viel für eine Woche mit vielen Terminen. Was lässt sich verschieben oder abgeben?' : undefined}>
            {inWoche.length ? <Liste aufgaben={inWoche} /> : <Leer>Nichts mit Fälligkeit in dieser Woche.</Leer>}
          </Abschnitt>
          <Abschnitt titel="Gespräche mit offenen Themen" hinweis="1:1, Jour fixe und Runden: Agenda vorher ansehen, dann geht das Gespräch schneller.">
            <Gespraeche />
          </Abschnitt>
          <TopDrei tag={erster} />
        </>
      ),
    },
  ];
  const aktuell = Math.min(schritt, schritte.length - 1);

  const abschliessen = async () => {
    const neu = mitPlanung(s.roh, woche, new Date().toISOString());
    try {
      await schreibeEinstellung(PLANUNG_KEY, neu);
      setS({ ...s, roh: neu });
    } catch (err) {
      melde(`Nicht gespeichert: ${(err as Error).message}`, 'fehler');
    }
    setFertig(true);
    window.scrollTo?.(0, 0);
  };

  const fmt = (iso: string) => ausIso(iso).toLocaleDateString('de-DE', { day: 'numeric', month: 'short' });

  return (
    <div className="ansicht">
      <header className="ansicht-kopf">
        <div>
          <h1>Wochenplanung KW {kw(woche)}</h1>
          <p className="leise">
            {fmt(von)} – {fmt(bis)} · etwa 15 Minuten
          </p>
        </div>
      </header>

      <div className="wp-kopf-info">
        <div className="segmente" role="radiogroup" aria-label="Planungstag">
          <button role="radio" aria-checked={s.pt === 'mo'} className={`segment ${s.pt === 'mo' ? 'an' : ''}`} onClick={() => waehlePt('mo')}>
            Montags: diese Woche
          </button>
          <button role="radio" aria-checked={s.pt === 'fr'} className={`segment ${s.pt === 'fr' ? 'an' : ''}`} onClick={() => waehlePt('fr')}>
            Freitags: nächste Woche
          </button>
        </div>
        {erledigtAm && !fertig && <span className="wp-erledigt">Erledigt {zeitText(erledigtAm)}</span>}
      </div>

      {fertig ? (
        <Zusammenfassung
          woche={woche}
          von={von}
          bis={bis}
          erster={erster}
          protokoll={protokoll}
          liegenAnzahl={liegenAn ? liegen.length : null}
          onNochmal={() => {
            setFertig(false);
            setSchritt(0);
          }}
        />
      ) : (
        <div className="ritual">
          <ol className="schritte">
            {schritte.map((x, i) => (
              <li key={x.titel} className={i === aktuell ? 'an' : i < aktuell ? 'fertig' : ''}>
                <button onClick={() => setSchritt(i)}>
                  <span className="nr">{i < aktuell ? <Icon name="check" gross={14} /> : i + 1}</span>
                  <span className="schritt-titel">{x.titel}</span>
                </button>
              </li>
            ))}
          </ol>
          <div className="schritt-inhalt">{schritte[aktuell].inhalt}</div>
          <div className="detail-fuss">
            {aktuell > 0 && (
              <button className="knopf" onClick={() => setSchritt(aktuell - 1)}>
                Zurück
              </button>
            )}
            {aktuell < schritte.length - 1 ? (
              <button className="knopf primaer" onClick={() => setSchritt(aktuell + 1)}>
                Weiter
              </button>
            ) : (
              <button className="knopf primaer" onClick={abschliessen}>
                <Icon name="check" gross={16} /> Planung abschließen
              </button>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
