// Modul „Zielkarten“ (Ausbaustufe 1): Übersicht Personen × Ziele, Zielkarte als eine Seite
// (Kopf mit Summen, Ziele mit Vereinbarung links und Stand rechts, Nachweise, Verlauf) und der
// Abschnitt im Personen-Detail. Alles ist vertraulich: Inhalte werden nur bei eingeschaltetem
// Augen-Schalter geladen und gezeigt, sonst steht nur ein Hinweis da (sicher beim Bildschirmteilen).
// Gerechnet wird auf dem Server (shared/zielkarten.ts), hier wird nur angezeigt.

import { useCallback, useEffect, useState, type FormEvent, type ReactNode } from 'react';
import { heute } from '../../shared/dates.ts';
import { istRunde, type Person } from '../../shared/types.ts';
import {
  AMPEL_SYMBOL,
  AMPEL_TEXT,
  ANLASS_TEXT,
  ART_MANUELL,
  HERKUNFT_TEXT,
  istVon,
  MAX_ZIELE,
  prozent,
  STANDARD_STAMMDATEN,
  STATUS_TEXT,
  STUFEN,
  type Ampel,
  type Anlass,
  type Herkunft,
  type KartenStatus,
  type Nachweis,
  type Stammdaten,
  type Stufe,
  type Ziel,
  type ZielErgebnis,
  type Zielkarte,
  type Zieltyp,
  type ZielVerlauf,
} from '../../shared/zielkarten.ts';
import { laden as ladeAlles, melde, useZustand, zeigeVertrauliches } from './store.ts';
import { useFunktion } from './funktionen.tsx';
import { navigiere } from './navigation.ts';
import { oeffneAufgabe } from './Aufgaben.tsx';
import { Abschnitt, frage, Icon, Leer, Sheet } from './ui.tsx';
import {
  abschliessen,
  aendereKarte,
  aendereZiel,
  bestaetigeNachweis,
  erfasseNachweis,
  excelPfad,
  ladeKarte,
  ladeStammdaten,
  ladeUebersicht,
  legeKarteAn,
  legeVerlaufAn,
  legeZielAn,
  lehneNachweisAb,
  loescheKarte,
  loescheNachweis,
  loescheVerlauf,
  loescheZiel,
  vereinbaren,
  zuruecksetzen,
  type UebersichtKarte,
  type ZielFelder,
  type ZielkarteDetail,
} from './zielkarten-api.ts';
import './zielkarten.css';

// ---------- Hilfen ----------

/** 2027-01-31 → 31.01.2027; leer → „–“ */
export const deDatum = (iso: string | null | undefined): string => (iso ? `${iso.slice(8, 10)}.${iso.slice(5, 7)}.${iso.slice(0, 4)}` : '–');
const kurzDatum = (iso: string) => `${iso.slice(8, 10)}.${iso.slice(5, 7)}.`;

/** Standardjahr: im Dezember das nächste Jahr (Zielvereinbarung), sonst das laufende. */
export function standardJahr(jetzt = new Date()): number {
  return jetzt.getMonth() === 11 ? jetzt.getFullYear() + 1 : jetzt.getFullYear();
}

/** Prozent ohne Nachkommastelle, wenn glatt (100 %), sonst mit einer (12,5 %). */
export function pz(x: number | null): string {
  if (x === null) return '–';
  const glatt = Math.abs(x * 100 - Math.round(x * 100)) < 1e-6;
  return prozent(x, glatt ? 0 : 1);
}

export function zahlText(x: number | null | undefined): string {
  if (x === null || x === undefined || Number.isNaN(x)) return '–';
  return x.toLocaleString('de-DE', { maximumFractionDigits: 2 });
}

/** „12,5“ → 12.5; leer → null; ungültig → NaN */
function leseZahl(s: string): number | null {
  const t = s.trim().replace(/\s/g, '').replace(',', '.');
  if (!t) return null;
  const n = Number(t);
  return Number.isFinite(n) ? n : Number.NaN;
}

export const zieltypText = (t: Zieltyp) => (t === 'menge' ? 'Menge' : 'Stufe');
export const stufeText = (s: Stufe | null) => (s ? (STUFEN.find((x) => x.schluessel === s)?.bezeichnung ?? s) : '–');
const kartenJahr = (k: Pick<Zielkarte, 'zeitraum_von' | 'zeitraum_bis'>) =>
  k.zeitraum_von.slice(0, 4) === k.zeitraum_bis.slice(0, 4) ? k.zeitraum_von.slice(0, 4) : `${deDatum(k.zeitraum_von)}–${deDatum(k.zeitraum_bis)}`;
const fehler = (err: unknown) => melde((err as Error).message, 'fehler');

export const FELD_TEXT: Record<string, string> = {
  bereich: 'Bereich',
  ziel: 'Ziel',
  messgroesse_nachweis: 'Messgröße und Nachweis',
  zieltyp: 'Zieltyp',
  zielwert: 'Zielwert',
  einheit: 'Einheit',
  stichtag: 'Stichtag',
  gewicht: 'Gewicht',
  stufe_120: '120 % – übertroffen',
  stufe_100: '100 % – erfüllt',
  stufe_50: '50 % – teilweise',
  abnahme_durch: 'Abnahme durch',
  kommentar: 'Kommentar',
  ist_manuell: 'Ist manuell',
  bewertete_stufe: 'Bewertete Stufe',
  einschaetzung: 'Einschätzung',
};

/** Alt- und Neuwerte einer Zielanpassung lesbar machen. */
export function wertText(feld: string, v: unknown): string {
  if (v === null || v === undefined || v === '') return '–';
  if (feld === 'gewicht' && typeof v === 'number') return pz(v);
  if (feld === 'stichtag' && typeof v === 'string' && /^\d{4}-\d\d-\d\d$/.test(v)) return deDatum(v);
  if (feld === 'zieltyp' && (v === 'menge' || v === 'stufe')) return zieltypText(v);
  if (feld === 'bewertete_stufe' && typeof v === 'string') return stufeText(v as Stufe);
  if (feld === 'einschaetzung' && (v === 'gruen' || v === 'gelb' || v === 'rot')) return AMPEL_TEXT[v];
  if (typeof v === 'number') return zahlText(v);
  if (typeof v === 'object') return JSON.stringify(v);
  return String(v);
}

/** Ampel immer mit Symbol und Text, nie nur über die Farbe. */
export function AmpelMarke({ a, titel }: { a: Ampel | null; titel?: string }) {
  if (!a)
    return (
      <span className="zk-ampel zk-ampel-keine" title={titel ?? 'noch keine Ampel'}>
        –
      </span>
    );
  return (
    <span className={`zk-ampel zk-ampel-${a}`} title={titel}>
      <span aria-hidden="true">{AMPEL_SYMBOL[a]}</span> {AMPEL_TEXT[a]}
    </span>
  );
}

export function AmpelZaehlung({ z }: { z: Record<Ampel, number> }) {
  return (
    <span className="zk-zaehlung" aria-label={`${z.gruen} grün, ${z.gelb} gelb, ${z.rot} rot`}>
      {(['gruen', 'gelb', 'rot'] as const).map((a) => (
        <span key={a} className={`zk-zaehl zk-text-${a}`} title={AMPEL_TEXT[a]} aria-hidden="true">
          {AMPEL_SYMBOL[a]} {z[a]}
        </span>
      ))}
    </span>
  );
}

function StatusChip({ s }: { s: KartenStatus }) {
  return <span className={`chip zk-status zk-status-${s}`}>{STATUS_TEXT[s]}</span>;
}

function HerkunftChip({ h, bestaetigt }: { h: Herkunft; bestaetigt?: boolean | null }) {
  if (h === 'ki_vorschlag') return <span className="chip zk-chip-ki">{bestaetigt === true ? 'KI-Vorschlag, bestätigt' : 'KI – ungeprüft'}</span>;
  return <span className="chip zk-chip-fakt">{HERKUNFT_TEXT[h]}</span>;
}

export function GewichtsPruefung({ summe }: { summe: number }) {
  const diff = Math.round((1 - summe) * 10000) / 10000;
  if (diff === 0)
    return (
      <span className="zk-pruefung zk-pruefung-ok">
        <Icon name="check" gross={14} /> Gewichte ergeben 100 %
      </span>
    );
  return (
    <span className="zk-pruefung zk-pruefung-warn" role="status">
      Gewichte ergeben {pz(summe)}: {diff > 0 ? `es fehlen ${pz(diff)}` : `${pz(-diff)} zu viel`}
    </span>
  );
}

const istLink = (s: string) => /^https?:\/\//i.test(s.trim());
export function Fundstelle({ f }: { f: string }) {
  if (!f) return null;
  // Nachweis beim Abhaken: „Aufgabe #123“ führt zurück zur Aufgabe
  const aufgabe = /^Aufgabe #(\d+)$/.exec(f.trim());
  if (aufgabe)
    return (
      <button type="button" className="knopf text klein zk-link" onClick={() => oeffneAufgabe(Number(aufgabe[1]))}>
        {f.trim()}
      </button>
    );
  return istLink(f) ? (
    <a href={f.trim()} target="_blank" rel="noopener noreferrer" className="zk-link">
      {f.trim().replace(/^https?:\/\//i, '').slice(0, 60)}
    </a>
  ) : (
    <span>{f}</span>
  );
}

// ---------- Schutz und Schalter ----------

/** Hinweis statt Inhalt, solange der Augen-Schalter aus ist. */
export function ZielkartenVerdeckt({ kurz = false }: { kurz?: boolean }) {
  return (
    <div className="zk-verdeckt">
      <Icon name="schloss" gross={18} />
      <div>
        <p>
          <b>Zielkarten sind vertraulich.</b>
          {!kurz && ' Inhalte erscheinen erst, wenn du sie einblendest. So bleibt nichts sichtbar, wenn du deinen Bildschirm teilst.'}
        </p>
        <button className="knopf klein" onClick={() => zeigeVertrauliches(true)}>
          <Icon name="auge" gross={16} /> Vertrauliches zeigen
        </button>
      </div>
    </div>
  );
}

export function ZielkartenAus() {
  return (
    <div className="ansicht">
      <Leer>Zielkarten sind ausgeschaltet. Einschalten unter Einstellungen → Funktionen.</Leer>
    </div>
  );
}

// ---------- Rückfrage mit Grund ----------

interface GrundFrage {
  titel: string;
  text: ReactNode;
  knopf: string;
  antwort: (g: string | null) => void;
}
let setzeGrund: (g: GrundFrage | null) => void = () => {};

/** Fragt nach einem Grund (Pflicht). null = abgebrochen. Liegt über offenen Sheets. */
function fragGrund(titel: string, text: ReactNode, knopf = 'Speichern'): Promise<string | null> {
  return new Promise((ok) => setzeGrund({ titel, text, knopf, antwort: ok }));
}

function GrundHost() {
  const [f, setF] = useState<GrundFrage | null>(null);
  const [grund, setGrund] = useState('');
  useEffect(() => {
    setzeGrund = (g) => {
      setGrund('');
      setF(g);
    };
    return () => {
      setzeGrund = () => {};
    };
  }, []);
  useEffect(() => {
    if (!f) return;
    const taste = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return;
      e.stopPropagation();
      f.antwort(null);
      setF(null);
    };
    window.addEventListener('keydown', taste, true);
    return () => window.removeEventListener('keydown', taste, true);
  }, [f]);
  if (!f) return null;
  const antworte = (g: string | null) => {
    f.antwort(g);
    setF(null);
  };
  return (
    <div className="sheet-hintergrund frage-hintergrund" onMouseDown={(e) => e.target === e.currentTarget && antworte(null)}>
      <div className="sheet frage" role="alertdialog" aria-modal="true" aria-label={f.titel}>
        <div className="sheet-kopf">
          <h2>{f.titel}</h2>
        </div>
        <form
          className="sheet-inhalt"
          onSubmit={(e) => {
            e.preventDefault();
            if (grund.trim()) antworte(grund.trim());
          }}
        >
          <div className="frage-text">{f.text}</div>
          <div className="feld">
            <label htmlFor="zk-grund">Grund</label>
            <textarea id="zk-grund" rows={3} value={grund} maxLength={1000} autoFocus onChange={(e) => setGrund(e.target.value)} />
          </div>
          <div className="frage-knoepfe">
            <button className="knopf primaer" type="submit" disabled={!grund.trim()}>
              {f.knopf}
            </button>
            <button type="button" className="knopf text" onClick={() => antworte(null)}>
              Abbrechen
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}

// ---------- Übersicht #/zielkarten ----------

export function ZielkartenSeite() {
  const an = useFunktion('zielkarten');
  const { vertraulichZeigen } = useZustand();
  if (!an) return <ZielkartenAus />;
  return (
    <div className="ansicht zk-seite">
      {vertraulichZeigen ? (
        <Uebersicht />
      ) : (
        <>
          <header className="ansicht-kopf">
            <div>
              <h1>Zielkarten</h1>
              <p className="leise">Zielvereinbarungen je Mitarbeiter mit Nachweisen, Ampel und Verlauf</p>
            </div>
          </header>
          <ZielkartenVerdeckt />
        </>
      )}
    </div>
  );
}

function Uebersicht() {
  const { personen } = useZustand();
  const [jahr, setJahr] = useState(standardJahr);
  const [karten, setKarten] = useState<UebersichtKarte[] | null>(null);
  const [neu, setNeu] = useState<{ person?: number } | null>(null);
  useEffect(() => {
    setKarten(null);
    ladeUebersicht({ jahr })
      .then((u) => setKarten([...u.karten].sort((a, b) => a.person.name.localeCompare(b.person.name, 'de'))))
      .catch((err) => {
        setKarten([]);
        fehler(err);
      });
  }, [jahr]);

  const aktuell = new Date().getFullYear();
  const jahre = [...new Set([aktuell - 1, aktuell, aktuell + 1, jahr])].sort((a, b) => a - b);
  const ohne = karten
    ? personen.filter((p) => p.aktiv && p.beziehung === 'mitarbeiter' && !istRunde(p) && !karten.some((k) => k.person.id === p.id)).sort((a, b) => a.name.localeCompare(b.name, 'de'))
    : [];

  return (
    <>
      <header className="ansicht-kopf">
        <div>
          <h1>Zielkarten {jahr}</h1>
          <p className="leise">Personen × Ziele mit Ampel, Erreichung, offenen Nachweisen und nahen Stichtagen</p>
        </div>
        <button className="knopf primaer" onClick={() => setNeu({})}>
          <Icon name="plus" gross={16} /> Zielkarte
        </button>
      </header>

      <div className="segmente zk-jahre" role="group" aria-label="Jahr">
        {jahre.map((j) => (
          <button key={j} className={`segment ${jahr === j ? 'an' : ''}`} onClick={() => setJahr(j)} aria-pressed={jahr === j}>
            {j}
          </button>
        ))}
      </div>

      {karten === null ? (
        <p className="leise" aria-busy="true">
          Lädt …
        </p>
      ) : karten.length === 0 ? (
        <Leer>Für {jahr} gibt es noch keine Zielkarten.</Leer>
      ) : (
        <>
          <Matrix karten={karten} />
          <MatrixListe karten={karten} />
        </>
      )}

      {ohne.length > 0 && (
        <Abschnitt titel={`Noch ohne Zielkarte ${jahr}`} anzahl={ohne.length}>
          <div className="knopf-gruppe umbruch">
            {ohne.map((p) => (
              <button key={p.id} className="knopf klein" onClick={() => setNeu({ person: p.id })}>
                <Icon name="plus" gross={14} /> {p.name}
              </button>
            ))}
          </div>
        </Abschnitt>
      )}

      <Sheet offen={neu !== null} onZu={() => setNeu(null)} titel="Neue Zielkarte">
        {neu && <NeueKarteFormular jahr={jahr} personId={neu.person} />}
      </Sheet>
    </>
  );
}

const zielNr = Array.from({ length: MAX_ZIELE }, (_, i) => i + 1);
const zielZelle = (k: UebersichtKarte, nr: number) => {
  const z = k.ziele.find((x) => x.nr === nr);
  return z ? { z, e: k.ergebnis.ziele.find((r) => r.ziel_id === z.id) } : null;
};
const gesamtVon = (k: UebersichtKarte) => (k.karte.status === 'abgeschlossen' && k.karte.ergebnis_gesamt !== null ? k.karte.ergebnis_gesamt : k.ergebnis.gesamtzielerreichung);

function Stichtage({ k }: { k: UebersichtKarte }) {
  if (!k.stichtage_30.length) return <span className="leise">–</span>;
  return (
    <span className="zk-stichtage">
      {k.stichtage_30.map((s) => (
        <span key={s.ziel_id} className="chip chip-leise zk-stichtag" title={`Ziel ${s.nr}: ${s.ziel}`}>
          Z{s.nr} · {kurzDatum(s.stichtag)}
        </span>
      ))}
    </span>
  );
}

function Matrix({ karten }: { karten: UebersichtKarte[] }) {
  return (
    <div className="zk-matrix-rahmen">
      <table className="zk-matrix">
        <thead>
          <tr>
            <th scope="col">Person</th>
            {zielNr.map((n) => (
              <th key={n} scope="col" className="zk-mitte" title={`Ziel ${n}`}>
                {n}
              </th>
            ))}
            <th scope="col" className="zk-rechts" title="Zielerreichung der bisher bewerteten Ziele">
              Erreichung bisher
            </th>
            <th scope="col" className="zk-rechts" title="Gesamtzielerreichung, offene Ziele zählen 0 %">
              Gesamt
            </th>
            <th scope="col" className="zk-rechts">
              Unbestätigt
            </th>
            <th scope="col">Stichtage 30 Tage</th>
            <th scope="col">Status</th>
          </tr>
        </thead>
        <tbody>
          {karten.map((k) => (
            <tr key={k.karte.id} className="zk-matrix-zeile" onClick={() => navigiere(`/zielkarten/${k.karte.id}`)}>
              <th scope="row">
                <a href={`#/zielkarten/${k.karte.id}`} onClick={(e) => e.stopPropagation()}>
                  {k.person.name}
                </a>
              </th>
              {zielNr.map((n) => {
                const c = zielZelle(k, n);
                if (!c) return <td key={n} className="zk-zelle zk-zelle-leer" />;
                const a = c.e?.ampel ?? null;
                return (
                  <td key={n} className={`zk-zelle zk-zelle-${a ?? 'keine'}`} title={`Ziel ${n}: ${c.z.ziel}${a ? ` · ${AMPEL_TEXT[a]}` : ' · noch keine Ampel'}`}>
                    <AmpelMarke a={a} titel={`Ziel ${n}: ${c.z.ziel}`} />
                  </td>
                );
              })}
              <td className="zk-rechts">{pz(k.ergebnis.zielerreichung_bewertet)}</td>
              <td className="zk-rechts">{pz(gesamtVon(k))}</td>
              <td className={`zk-rechts ${k.ergebnis.unbestaetigt ? 'zk-offen-zahl' : ''}`}>{k.ergebnis.unbestaetigt || '–'}</td>
              <td>
                <Stichtage k={k} />
              </td>
              <td>
                <StatusChip s={k.karte.status} />
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

/** Schmale Bildschirme: dieselben Werte als Liste. */
function MatrixListe({ karten }: { karten: UebersichtKarte[] }) {
  return (
    <ul className="zk-matrix-liste">
      {karten.map((k) => (
        <li key={k.karte.id}>
          <a className="zk-listen-karte" href={`#/zielkarten/${k.karte.id}`}>
            <span className="zk-listen-kopf">
              <b>{k.person.name}</b>
              <StatusChip s={k.karte.status} />
            </span>
            <span className="zk-listen-ziele">
              {[...k.ziele]
                .sort((a, b) => a.nr - b.nr)
                .map((z) => {
                  const a = k.ergebnis.ziele.find((r) => r.ziel_id === z.id)?.ampel ?? null;
                  return (
                    <span key={z.id} className={`zk-listen-ziel zk-zelle-${a ?? 'keine'}`} title={z.ziel}>
                      {z.nr} <AmpelMarke a={a} />
                    </span>
                  );
                })}
            </span>
            <span className="leise">
              bisher {pz(k.ergebnis.zielerreichung_bewertet)} · gesamt {pz(gesamtVon(k))}
              {k.ergebnis.unbestaetigt ? ` · ${k.ergebnis.unbestaetigt} unbestätigt` : ''}
            </span>
            {k.stichtage_30.length > 0 && <Stichtage k={k} />}
          </a>
        </li>
      ))}
    </ul>
  );
}

function NeueKarteFormular({ jahr: startJahr, personId }: { jahr: number; personId?: number }) {
  const { personen, benutzer } = useZustand();
  const auswahl = personen.filter((p) => p.beziehung === 'mitarbeiter' && !istRunde(p) && (p.aktiv || p.id === personId)).sort((a, b) => a.name.localeCompare(b.name, 'de'));
  const [person, setPerson] = useState<number | ''>(personId ?? '');
  const p = auswahl.find((x) => x.id === person);
  const [jahr, setJahr] = useState(String(startJahr));
  const [funktion, setFunktion] = useState('');
  const [abteilung, setAbteilung] = useState(p?.bereich ?? '');
  const [fk, setFk] = useState(benutzer?.anzeigename || benutzer?.name || '');
  const [bib, setBib] = useState<number[]>([]);
  const [stamm, setStamm] = useState<Stammdaten | null>(null);
  const [laeuft, setLaeuft] = useState(false);
  useEffect(() => {
    ladeStammdaten()
      .then(setStamm)
      .catch(() => setStamm(STANDARD_STAMMDATEN));
  }, []);
  const jahrOk = /^\d{4}$/.test(jahr);
  const speichern = async (e: FormEvent) => {
    e.preventDefault();
    if (person === '' || !jahrOk) return;
    setLaeuft(true);
    try {
      const d = await legeKarteAn({ person_id: person, jahr: Number(jahr), funktion: funktion.trim(), abteilung: abteilung.trim(), fuehrungskraft: fk.trim(), bibliothek: bib.length ? bib : undefined });
      melde('Zielkarte angelegt');
      navigiere(`/zielkarten/${d.karte.id}`);
    } catch (err) {
      fehler(err);
    } finally {
      setLaeuft(false);
    }
  };
  return (
    <form className="formular" onSubmit={speichern}>
      <div className="feld">
        <label htmlFor="zk-person">Person (Mitarbeiter)</label>
        <select
          id="zk-person"
          value={person}
          onChange={(e) => {
            const id = e.target.value ? Number(e.target.value) : '';
            setPerson(id);
            const neu = auswahl.find((x) => x.id === id);
            if (neu && !abteilung) setAbteilung(neu.bereich);
          }}
          required
        >
          <option value="">bitte wählen</option>
          {auswahl.map((x) => (
            <option key={x.id} value={x.id}>
              {x.name}
            </option>
          ))}
        </select>
        {auswahl.length === 0 && <p className="hinweis">Zielkarten gibt es nur für Personen mit der Beziehung „Mitarbeiter“. Lege sie unter Personen an.</p>}
      </div>
      <div className="feld-reihe umbruch">
        <div className="feld zk-feld-jahr">
          <label htmlFor="zk-jahr">Jahr</label>
          <input id="zk-jahr" inputMode="numeric" maxLength={4} value={jahr} onChange={(e) => setJahr(e.target.value.replace(/\D/g, ''))} required />
        </div>
        <div className="feld">
          <label htmlFor="zk-funktion">Funktion</label>
          <input id="zk-funktion" value={funktion} maxLength={200} placeholder="z. B. Abteilungsleitung" onChange={(e) => setFunktion(e.target.value)} />
        </div>
      </div>
      <div className="feld-reihe umbruch">
        <div className="feld">
          <label htmlFor="zk-abteilung">Abteilung</label>
          <input id="zk-abteilung" value={abteilung} maxLength={200} onChange={(e) => setAbteilung(e.target.value)} />
        </div>
        <div className="feld">
          <label htmlFor="zk-fk">Führungskraft</label>
          <input id="zk-fk" value={fk} maxLength={200} onChange={(e) => setFk(e.target.value)} />
        </div>
      </div>
      {stamm && stamm.zielbibliothek.length > 0 && (
        <fieldset className="zk-bibliothek">
          <legend>Ziele aus der Bibliothek übernehmen (optional)</legend>
          {stamm.zielbibliothek.map((b, i) => (
            <label key={i} className="schalter">
              <input type="checkbox" checked={bib.includes(i)} disabled={!bib.includes(i) && bib.length >= MAX_ZIELE} onChange={(e) => setBib(e.target.checked ? [...bib, i] : bib.filter((x) => x !== i))} />
              <span>
                {b.ziel}
                <span className="leise">
                  {' '}
                  · {b.bereich} · {zieltypText(b.zieltyp)}
                  {b.zielwert_beispiel ? ` · z. B. ${b.zielwert_beispiel}` : ''}
                </span>
              </span>
            </label>
          ))}
        </fieldset>
      )}
      <button className="knopf primaer" type="submit" disabled={person === '' || !jahrOk || laeuft}>
        Zielkarte anlegen
      </button>
    </form>
  );
}

// ---------- Zielkarte #/zielkarten/<id> ----------

export function ZielkarteSeite({ id }: { id: number }) {
  const an = useFunktion('zielkarten');
  const { vertraulichZeigen } = useZustand();
  if (!an) return <ZielkartenAus />;
  return (
    <div className="ansicht zk-seite">
      <button className="knopf text zurueck" onClick={() => navigiere('/zielkarten')}>
        <Icon name="zurueck" gross={16} /> Zielkarten
      </button>
      {vertraulichZeigen ? <ZielkarteInhalt key={id} id={id} /> : <ZielkartenVerdeckt />}
      <GrundHost />
    </div>
  );
}

type Ausfuehren = (f: () => Promise<unknown>, meldung?: string) => Promise<boolean>;

function ZielkarteInhalt({ id }: { id: number }) {
  const [d, setD] = useState<ZielkarteDetail | null>(null);
  const [ladeFehler, setLadeFehler] = useState('');
  /** Vorschau eines anderen Stichtags (nicht gespeichert); null = Stand der Karte */
  const [stand, setStand] = useState<string | null>(null);
  const [stamm, setStamm] = useState<Stammdaten>(STANDARD_STAMMDATEN);
  const [zielBearbeiten, setZielBearbeiten] = useState<Ziel | 'neu' | null>(null);
  const [kopfBearbeiten, setKopfBearbeiten] = useState(false);

  const laden = useCallback(async () => {
    try {
      setD(await ladeKarte(id, stand));
      setLadeFehler('');
    } catch (err) {
      setLadeFehler((err as Error).message);
    }
  }, [id, stand]);
  useEffect(() => {
    void laden();
  }, [laden]);
  useEffect(() => {
    ladeStammdaten()
      .then(setStamm)
      .catch(() => {});
  }, []);

  const ausfuehren: Ausfuehren = async (f, meldung) => {
    try {
      await f();
      if (meldung) melde(meldung);
      await laden();
      return true;
    } catch (err) {
      fehler(err);
      return false;
    }
  };

  if (!d) return ladeFehler ? <Leer>{ladeFehler}</Leer> : <p className="leise" aria-busy="true">Lädt …</p>;

  const k = d.karte;
  const gesperrt = k.status === 'abgeschlossen';
  const ziele = [...d.ziele].sort((a, b) => a.nr - b.nr);
  const ergebnisVon = (z: Ziel) => d.ergebnis.ziele.find((r) => r.ziel_id === z.id);
  const kannVereinbaren = d.ergebnis.gewichte_ok && ziele.length > 0;
  const jahr = kartenJahr(k);
  const offeneStufen = ziele.filter((z) => z.zieltyp === 'stufe' && !z.bewertete_stufe).length;

  const vereinbarenKlick = async () => {
    const w = await frage('Zielkarte vereinbaren', <p>Die {ziele.length} Ziele gelten damit als vereinbart (heute). Spätere Änderungen an Zielwert, Stichtag, Gewicht oder Stufen brauchen einen Grund und stehen im Verlauf.</p>, [
      { wert: 'ja', label: 'Vereinbaren', primaer: true },
    ]);
    if (w === 'ja') await ausfuehren(() => vereinbaren(k.id), 'Zielkarte vereinbart');
  };
  const abschliessenKlick = async () => {
    const w = await frage(
      'Zielkarte abschließen',
      <>
        <p>
          Die Gesamtzielerreichung von {pz(d.ergebnis.gesamtzielerreichung)} wird festgeschrieben, in der Personalakte entsteht ein Eintrag. Danach ist die Karte nur noch lesbar.
        </p>
        {offeneStufen > 0 && <p className="zk-warntext">{offeneStufen === 1 ? 'Ein Stufenziel ist' : `${offeneStufen} Stufenziele sind`} noch nicht bewertet und zählen mit 0 %.</p>}
      </>,
      [{ wert: 'ja', label: 'Abschließen', primaer: true }],
    );
    if (w === 'ja') await ausfuehren(() => abschliessen(k.id), 'Zielkarte abgeschlossen');
  };
  const zuruecksetzenKlick = async () => {
    const ziel = k.status === 'abgeschlossen' ? 'vereinbart' : 'Entwurf';
    const w = await frage('Zielkarte zurücksetzen', <p>Die Zielkarte geht zurück auf „{ziel}“. Das steht mit Grund im Verlauf.</p>, [{ wert: 'ja', label: 'Weiter', primaer: true }]);
    if (w !== 'ja') return;
    const grund = await fragGrund('Grund für das Zurücksetzen', <p>Zurück auf „{ziel}“.</p>, 'Zurücksetzen');
    if (grund) await ausfuehren(() => zuruecksetzen(k.id, grund), `Zielkarte auf „${ziel}“ zurückgesetzt`);
  };
  const loeschenKlick = async () => {
    const w = await frage('Zielkarte löschen', <p>Zielkarte {jahr} von {d.person.name} mit allen Zielen, Nachweisen und dem Verlauf endgültig löschen?</p>, [
      { wert: 'ja', label: 'Endgültig löschen', primaer: true },
    ]);
    if (w !== 'ja') return;
    try {
      await loescheKarte(k.id);
      melde('Zielkarte gelöscht');
      navigiere('/zielkarten');
    } catch (err) {
      fehler(err);
    }
  };
  const zielLoeschen = async (z: Ziel) => {
    if (k.status === 'entwurf') {
      const w = await frage('Ziel löschen', <p>Ziel {z.nr} „{z.ziel}“ mit seinen Nachweisen löschen?</p>, [{ wert: 'ja', label: 'Löschen', primaer: true }]);
      if (w === 'ja') await ausfuehren(() => loescheZiel(z.id), 'Ziel gelöscht');
      return;
    }
    const grund = await fragGrund(`Ziel ${z.nr} löschen`, <p>„{z.ziel}“ ist vereinbart. Das Löschen steht mit Grund im Verlauf.</p>, 'Löschen');
    if (grund) await ausfuehren(() => loescheZiel(z.id, grund), 'Ziel gelöscht');
  };

  const standGespeichert = k.stand_per;
  return (
    <>
      <header className="ansicht-kopf zk-kopf">
        <div>
          <h1>
            Zielkarte {jahr} · {d.person.name}
          </h1>
          <p className="leise zk-kopf-zeile">
            <StatusChip s={k.status} />
            {k.vereinbart_am && <span>vereinbart am {deDatum(k.vereinbart_am)}</span>}
            {k.abgeschlossen_am && <span>abgeschlossen am {deDatum(k.abgeschlossen_am)}</span>}
          </p>
        </div>
        <div className="knopf-gruppe umbruch zk-aktionen">
          {k.status === 'entwurf' && (
            <button className="knopf primaer" onClick={vereinbarenKlick} disabled={!kannVereinbaren} title={kannVereinbaren ? 'Zielkarte vereinbaren' : 'Erst bei Gewichten = 100 % möglich'}>
              <Icon name="check" gross={16} /> Vereinbaren
            </button>
          )}
          {k.status === 'vereinbart' && (
            <button className="knopf primaer" onClick={abschliessenKlick}>
              <Icon name="check" gross={16} /> Abschließen
            </button>
          )}
          {k.status !== 'entwurf' && (
            <button className="knopf" onClick={zuruecksetzenKlick}>
              Zurücksetzen
            </button>
          )}
          <a className="knopf" href={excelPfad(k.id)} download>
            <Icon name="herunter" gross={16} /> Excel
          </a>
          <button className="knopf" onClick={() => navigiere(`/zielkarten/${k.id}/druck`)}>
            Drucken / PDF
          </button>
          <button className="knopf text gefahr-leise" onClick={loeschenKlick}>
            <Icon name="papierkorb" gross={14} /> Löschen
          </button>
        </div>
      </header>
      {k.status === 'entwurf' && !kannVereinbaren && (
        <p className="hinweis warnung">{ziele.length ? `Vereinbaren geht erst, wenn die Gewichte genau 100 % ergeben (jetzt ${pz(d.ergebnis.summe_gewichte)}).` : 'Lege zuerst Ziele an. Vereinbaren geht erst bei Gewichten von genau 100 %.'}</p>
      )}

      <div className="zk-kopf-raster">
        <section className="zk-kasten">
          <div className="zk-kasten-kopf">
            <h4>Angaben</h4>
            {!gesperrt && (
              <button className="icon-knopf leise" onClick={() => setKopfBearbeiten(true)} aria-label="Angaben bearbeiten" title="Bearbeiten">
                <Icon name="stift" gross={16} />
              </button>
            )}
          </div>
          <dl className="zk-dl">
            <dt>Name</dt>
            <dd>
              <a href={`#/personen/${d.person.id}`}>{d.person.name}</a>
            </dd>
            <dt>Funktion</dt>
            <dd>{k.funktion || '–'}</dd>
            <dt>Abteilung</dt>
            <dd>{k.abteilung || '–'}</dd>
            <dt>Führungskraft</dt>
            <dd>{k.fuehrungskraft || '–'}</dd>
            <dt>Zeitraum</dt>
            <dd>
              {deDatum(k.zeitraum_von)} – {deDatum(k.zeitraum_bis)}
            </dd>
            <dt>
              <label htmlFor="zk-stand">Stand per</label>
            </dt>
            <dd>
              <div className="zk-stand-zeile">
                <input id="zk-stand" type="date" value={d.stand} onChange={(e) => e.target.value && setStand(e.target.value)} />
                {stand !== null && stand !== standGespeichert && !gesperrt && (
                  <button className="knopf klein" onClick={() => void ausfuehren(() => aendereKarte(k.id, { stand_per: stand }), 'Stand gespeichert').then((ok) => ok && setStand(null))}>
                    Speichern
                  </button>
                )}
                {(stand !== null || standGespeichert !== null) && (
                  <button
                    className="knopf klein text"
                    onClick={() => {
                      if (standGespeichert !== null && !gesperrt) void ausfuehren(() => aendereKarte(k.id, { stand_per: null }), 'Stand: heute').then(() => setStand(null));
                      else setStand(null);
                    }}
                  >
                    {standGespeichert !== null && !gesperrt ? 'auf heute' : 'zurück'}
                  </button>
                )}
              </div>
              <span className="leise zk-klein">{stand !== null && stand !== standGespeichert ? 'Vorschau, noch nicht gespeichert. ' : ''}Steuert die zeitanteilige Ampel.</span>
            </dd>
            <dt>Vereinbart am</dt>
            <dd>{deDatum(k.vereinbart_am)}</dd>
          </dl>
        </section>
        <section className="zk-kasten">
          <div className="zk-kasten-kopf">
            <h4>Summen</h4>
          </div>
          <dl className="zk-dl">
            <dt>Summe Gewichte</dt>
            <dd>
              {pz(d.ergebnis.summe_gewichte)} <GewichtsPruefung summe={d.ergebnis.summe_gewichte} />
            </dd>
            <dt>Erreichung der bisher bewerteten Ziele</dt>
            <dd className="zk-gross">{pz(d.ergebnis.zielerreichung_bewertet)}</dd>
            <dt>Gesamtzielerreichung (offene Ziele 0 %)</dt>
            <dd className="zk-gross">{pz(d.ergebnis.gesamtzielerreichung)}</dd>
            {gesperrt && k.ergebnis_gesamt !== null && (
              <>
                <dt>Festgeschrieben beim Abschluss</dt>
                <dd className="zk-gross">{pz(k.ergebnis_gesamt)}</dd>
              </>
            )}
            <dt>Ampel grün / gelb / rot</dt>
            <dd>
              <AmpelZaehlung z={d.ergebnis.ampel_zaehlung} />
            </dd>
            <dt>Unbestätigte Nachweise</dt>
            <dd className={d.ergebnis.unbestaetigt ? 'zk-offen-zahl' : ''}>{d.ergebnis.unbestaetigt}</dd>
          </dl>
        </section>
      </div>

      <Abschnitt titel="Ziele" anzahl={ziele.length}>
        {ziele.length === 0 && <Leer>Noch keine Ziele. Lege bis zu {MAX_ZIELE} Ziele an, leer oder aus der Zielbibliothek.</Leer>}
        {ziele.map((z) => (
          <ZielKarte
            key={z.id}
            z={z}
            e={ergebnisVon(z)}
            nachweise={d.nachweise.filter((n) => n.ziel_id === z.id)}
            karte={k}
            stamm={stamm}
            gesperrt={gesperrt}
            ausfuehren={ausfuehren}
            onBearbeiten={() => setZielBearbeiten(z)}
            onLoeschen={() => void zielLoeschen(z)}
          />
        ))}
        {!gesperrt && (
          <div className="knopf-gruppe umbruch">
            <button className="knopf" onClick={() => setZielBearbeiten('neu')} disabled={ziele.length >= MAX_ZIELE}>
              <Icon name="plus" gross={16} /> Ziel
            </button>
            {ziele.length >= MAX_ZIELE && <span className="leise">Höchstens {MAX_ZIELE} Ziele.</span>}
          </div>
        )}
      </Abschnitt>

      <VerlaufAbschnitt d={d} ziele={ziele} gesperrt={gesperrt} ausfuehren={ausfuehren} />

      <Sheet offen={zielBearbeiten !== null} onZu={() => setZielBearbeiten(null)} titel={zielBearbeiten === 'neu' ? 'Neues Ziel' : `Ziel ${zielBearbeiten?.nr ?? ''} bearbeiten`} breit>
        {zielBearbeiten !== null && (
          <ZielFormular
            karte={k}
            ziel={zielBearbeiten === 'neu' ? null : zielBearbeiten}
            ziele={ziele}
            stamm={stamm}
            ausfuehren={ausfuehren}
            onFertig={() => setZielBearbeiten(null)}
          />
        )}
      </Sheet>
      <Sheet offen={kopfBearbeiten} onZu={() => setKopfBearbeiten(false)} titel="Angaben bearbeiten">
        {kopfBearbeiten && <KopfFormular k={k} ausfuehren={ausfuehren} onFertig={() => setKopfBearbeiten(false)} />}
      </Sheet>
    </>
  );
}

function KopfFormular({ k, ausfuehren, onFertig }: { k: Zielkarte; ausfuehren: Ausfuehren; onFertig: () => void }) {
  const [funktion, setFunktion] = useState(k.funktion);
  const [abteilung, setAbteilung] = useState(k.abteilung);
  const [fk, setFk] = useState(k.fuehrungskraft);
  const [von, setVon] = useState(k.zeitraum_von);
  const [bis, setBis] = useState(k.zeitraum_bis);
  const entwurf = k.status === 'entwurf';
  const speichern = async (e: FormEvent) => {
    e.preventDefault();
    const daten = {
      funktion: funktion.trim(),
      abteilung: abteilung.trim(),
      fuehrungskraft: fk.trim(),
      ...(entwurf && (von !== k.zeitraum_von || bis !== k.zeitraum_bis) ? { zeitraum_von: von, zeitraum_bis: bis } : {}),
    };
    if (await ausfuehren(() => aendereKarte(k.id, daten), 'Angaben gespeichert')) onFertig();
  };
  return (
    <form className="formular" onSubmit={speichern}>
      <div className="feld">
        <label htmlFor="zk-k-funktion">Funktion</label>
        <input id="zk-k-funktion" value={funktion} maxLength={200} onChange={(e) => setFunktion(e.target.value)} />
      </div>
      <div className="feld">
        <label htmlFor="zk-k-abteilung">Abteilung</label>
        <input id="zk-k-abteilung" value={abteilung} maxLength={200} onChange={(e) => setAbteilung(e.target.value)} />
      </div>
      <div className="feld">
        <label htmlFor="zk-k-fk">Führungskraft</label>
        <input id="zk-k-fk" value={fk} maxLength={200} onChange={(e) => setFk(e.target.value)} />
      </div>
      <div className="feld-reihe umbruch">
        <div className="feld">
          <label htmlFor="zk-k-von">Zeitraum von</label>
          <input id="zk-k-von" type="date" value={von} disabled={!entwurf} onChange={(e) => e.target.value && setVon(e.target.value)} />
        </div>
        <div className="feld">
          <label htmlFor="zk-k-bis">Zeitraum bis</label>
          <input id="zk-k-bis" type="date" value={bis} min={von} disabled={!entwurf} onChange={(e) => e.target.value && setBis(e.target.value)} />
        </div>
      </div>
      {!entwurf && <p className="hinweis">Den Zeitraum kannst du nur im Entwurf ändern.</p>}
      <button className="knopf primaer" type="submit" disabled={entwurf && bis < von}>
        Speichern
      </button>
    </form>
  );
}

// ---------- Ein Ziel: Vereinbarung links, Stand rechts, darunter Nachweise ----------

function ZielKarte({
  z,
  e,
  nachweise,
  karte,
  stamm,
  gesperrt,
  ausfuehren,
  onBearbeiten,
  onLoeschen,
}: {
  z: Ziel;
  e: ZielErgebnis | undefined;
  nachweise: Nachweis[];
  karte: Zielkarte;
  stamm: Stammdaten;
  gesperrt: boolean;
  ausfuehren: Ausfuehren;
  onBearbeiten: () => void;
  onLoeschen: () => void;
}) {
  const a = e?.ampel ?? null;
  const menge = z.zieltyp === 'menge';
  const ausNachweisen = istVon({ ...z, ist_manuell: null }, nachweise);
  const stufenDa = !!(z.stufe_120 || z.stufe_100 || z.stufe_50);
  return (
    <article className={`zk-ziel zk-rand-${a ?? 'keine'}`} aria-label={`Ziel ${z.nr}: ${z.ziel}`}>
      <header className="zk-ziel-kopf">
        <span className="zk-nr" aria-hidden="true">
          {z.nr}
        </span>
        <div className="zk-ziel-titel">
          <b>{z.ziel || 'Ziel ohne Titel'}</b>
          <span className="leise">
            {z.bereich || 'ohne Bereich'} · {zieltypText(z.zieltyp)} · Gewicht {pz(z.gewicht)}
          </span>
        </div>
        <AmpelMarke a={a} />
        {!gesperrt && (
          <span className="zk-ziel-knoepfe">
            <button className="icon-knopf" onClick={onBearbeiten} aria-label={`Ziel ${z.nr} bearbeiten`} title="Bearbeiten">
              <Icon name="stift" gross={16} />
            </button>
            <button className="icon-knopf" onClick={onLoeschen} aria-label={`Ziel ${z.nr} löschen`} title="Löschen">
              <Icon name="papierkorb" gross={16} />
            </button>
          </span>
        )}
      </header>
      <div className="zk-ziel-spalten">
        <section className="zk-vereinbarung">
          <h4>Vereinbarung</h4>
          <dl className="zk-dl">
            <dt>Messgröße und Nachweis</dt>
            <dd>{z.messgroesse_nachweis || '–'}</dd>
            {menge && (
              <>
                <dt>Zielwert</dt>
                <dd>
                  {zahlText(z.zielwert)} {z.einheit}
                </dd>
              </>
            )}
            <dt>Stichtag</dt>
            <dd>{deDatum(z.stichtag)}</dd>
            {(stufenDa || !menge) && (
              <>
                <dt>120 % – übertroffen, wenn …</dt>
                <dd>{z.stufe_120 || '–'}</dd>
                <dt>100 % – erfüllt, wenn …</dt>
                <dd>{z.stufe_100 || '–'}</dd>
                <dt>50 % – teilweise, wenn …</dt>
                <dd>{z.stufe_50 || '–'}</dd>
              </>
            )}
            <dt>Abnahme durch</dt>
            <dd>{z.abnahme_durch || '–'}</dd>
            {z.kommentar && (
              <>
                <dt>Kommentar</dt>
                <dd className="zk-vorbruch">{z.kommentar}</dd>
              </>
            )}
          </dl>
        </section>
        <section className="zk-stand">
          <h4>Stand</h4>
          <dl className="zk-dl">
            {menge ? (
              <>
                <dt>Ist aus Nachweisen</dt>
                <dd>
                  {zahlText(ausNachweisen)} {z.einheit}
                </dd>
                <dt>
                  <label htmlFor={`zk-ist-${z.id}`}>Ist manuell</label>
                </dt>
                <dd>
                  <IstManuell key={String(z.ist_manuell)} z={z} gesperrt={gesperrt} ausfuehren={ausfuehren} />
                </dd>
                <dt>Ist</dt>
                <dd>
                  <b>
                    {zahlText(e?.ist)} {z.einheit}
                  </b>
                  {z.ist_manuell !== null && <span className="leise"> (manuell)</span>}
                </dd>
              </>
            ) : (
              <>
                <dt>
                  <label htmlFor={`zk-stufe-${z.id}`}>Bewertete Stufe</label>
                </dt>
                <dd>
                  <select
                    id={`zk-stufe-${z.id}`}
                    value={z.bewertete_stufe ?? ''}
                    disabled={gesperrt}
                    onChange={(ev) => void ausfuehren(() => aendereZiel(z.id, { bewertete_stufe: (ev.target.value || null) as Stufe | null }), 'Bewertung gespeichert')}
                  >
                    <option value="">noch nicht bewertet</option>
                    {STUFEN.map((s) => (
                      <option key={s.schluessel} value={s.schluessel}>
                        {s.bezeichnung}
                      </option>
                    ))}
                  </select>
                </dd>
                <dt>
                  <label htmlFor={`zk-einsch-${z.id}`}>Einschätzung (unterjährig)</label>
                </dt>
                <dd>
                  <select
                    id={`zk-einsch-${z.id}`}
                    value={z.einschaetzung ?? ''}
                    disabled={gesperrt}
                    onChange={(ev) => void ausfuehren(() => aendereZiel(z.id, { einschaetzung: (ev.target.value || null) as Ampel | null }), 'Einschätzung gespeichert')}
                  >
                    <option value="">keine</option>
                    {(['gruen', 'gelb', 'rot'] as const).map((x) => (
                      <option key={x} value={x}>
                        {AMPEL_SYMBOL[x]} {AMPEL_TEXT[x]}
                      </option>
                    ))}
                  </select>
                  {z.bewertete_stufe && z.einschaetzung && <span className="leise zk-klein"> Die Ampel folgt der bewerteten Stufe.</span>}
                </dd>
              </>
            )}
            <dt>Zielerreichung</dt>
            <dd className="zk-gross">{pz(e?.zielerreichung ?? null)}</dd>
            <dt>Gewichtet</dt>
            <dd>{e?.gewichtet === null || e?.gewichtet === undefined ? '–' : prozent(e.gewichtet, 1)}</dd>
            <dt>Ampel</dt>
            <dd>
              <AmpelMarke a={a} />
            </dd>
          </dl>
        </section>
      </div>
      <NachweisListe z={z} nachweise={nachweise} stamm={stamm} gesperrt={gesperrt} karte={karte} ausfuehren={ausfuehren} />
    </article>
  );
}

function IstManuell({ z, gesperrt, ausfuehren }: { z: Ziel; gesperrt: boolean; ausfuehren: Ausfuehren }) {
  const [text, setText] = useState(z.ist_manuell === null ? '' : String(z.ist_manuell).replace('.', ','));
  const speichern = () => {
    const n = leseZahl(text);
    if (Number.isNaN(n)) {
      melde('Bitte eine Zahl eingeben', 'fehler');
      return;
    }
    if (n === z.ist_manuell) return;
    void ausfuehren(() => aendereZiel(z.id, { ist_manuell: n }), n === null ? 'Ist wieder aus den Nachweisen' : 'Ist gespeichert');
  };
  return (
    <input
      id={`zk-ist-${z.id}`}
      className="zk-zahl-feld"
      inputMode="decimal"
      value={text}
      disabled={gesperrt}
      placeholder="leer = aus Nachweisen"
      onChange={(e) => setText(e.target.value)}
      onBlur={speichern}
      onKeyDown={(e) => e.key === 'Enter' && (e.currentTarget as HTMLInputElement).blur()}
    />
  );
}

// ---------- Ziel bearbeiten ----------

const GESCHUETZT: (keyof Ziel)[] = ['ziel', 'messgroesse_nachweis', 'zieltyp', 'zielwert', 'einheit', 'stichtag', 'gewicht', 'stufe_120', 'stufe_100', 'stufe_50', 'abnahme_durch'];
const EINHEITEN = ['Punkte', 'T€', '€', 'Anzahl', '%'];
const prozentFeld = (g: number) => String(Math.round(g * 10000) / 100).replace('.', ',');

function ZielFormular({
  karte,
  ziel,
  ziele,
  stamm,
  ausfuehren,
  onFertig,
}: {
  karte: Zielkarte;
  ziel: Ziel | null;
  ziele: Ziel[];
  stamm: Stammdaten;
  ausfuehren: Ausfuehren;
  onFertig: () => void;
}) {
  const andere = ziele.filter((x) => x.id !== ziel?.id).reduce((s, x) => s + x.gewicht, 0);
  const [bereich, setBereich] = useState(ziel?.bereich ?? '');
  const [titel, setTitel] = useState(ziel?.ziel ?? '');
  const [messgroesse, setMessgroesse] = useState(ziel?.messgroesse_nachweis ?? '');
  const [typ, setTyp] = useState<Zieltyp>(ziel?.zieltyp ?? 'menge');
  const [zielwert, setZielwert] = useState(ziel?.zielwert != null ? String(ziel.zielwert).replace('.', ',') : '');
  const [einheit, setEinheit] = useState(ziel?.einheit ?? '');
  const [stichtag, setStichtag] = useState(ziel ? (ziel.stichtag ?? '') : karte.zeitraum_bis);
  const [gewicht, setGewicht] = useState(ziel ? prozentFeld(ziel.gewicht) : prozentFeld(Math.max(0, Math.round((1 - andere) * 10000) / 10000)));
  const [s120, setS120] = useState(ziel?.stufe_120 ?? '');
  const [s100, setS100] = useState(ziel?.stufe_100 ?? '');
  const [s50, setS50] = useState(ziel?.stufe_50 ?? '');
  const [abnahme, setAbnahme] = useState(ziel?.abnahme_durch ?? '');
  const [kommentar, setKommentar] = useState(ziel?.kommentar ?? '');
  const [grund, setGrund] = useState('');
  const [laeuft, setLaeuft] = useState(false);

  const vorlage = (i: number) => {
    const b = stamm.zielbibliothek[i];
    if (!b) return;
    setBereich(b.bereich);
    setTitel(b.ziel);
    setMessgroesse(b.messgroesse_nachweis);
    setTyp(b.zieltyp);
    const m = /^\s*([\d.,]+)\s*(.*)$/.exec(b.zielwert_beispiel ?? '');
    setZielwert(m ? m[1] : '');
    setEinheit(m ? m[2].trim() : '');
    setS120(b.stufe_120);
    setS100(b.stufe_100);
    setS50(b.stufe_50);
  };

  const gewichtZahl = leseZahl(gewicht);
  const zielwertZahl = leseZahl(zielwert);
  const gewichtAnteil = gewichtZahl === null || Number.isNaN(gewichtZahl) ? null : Math.round(gewichtZahl * 100) / 10000;
  const summe = andere + (gewichtAnteil ?? 0);
  const daten: ZielFelder = {
    bereich: bereich.trim(),
    ziel: titel.trim(),
    messgroesse_nachweis: messgroesse.trim(),
    zieltyp: typ,
    zielwert: typ === 'menge' && zielwertZahl !== null && !Number.isNaN(zielwertZahl) ? zielwertZahl : null,
    einheit: typ === 'menge' ? einheit.trim() : '',
    stichtag: stichtag || null,
    gewicht: gewichtAnteil ?? 0,
    stufe_120: s120.trim(),
    stufe_100: s100.trim(),
    stufe_50: s50.trim(),
    abnahme_durch: abnahme.trim(),
    kommentar: kommentar.trim(),
  };
  const geaendert = ziel ? (Object.keys(daten) as (keyof ZielFelder)[]).filter((f) => daten[f] !== ziel[f]) : (Object.keys(daten) as (keyof ZielFelder)[]);
  const grundNoetig = karte.status === 'vereinbart' && (!ziel || geaendert.some((f) => GESCHUETZT.includes(f)));
  const fehlerText =
    !titel.trim()
      ? 'Bitte das Ziel beschreiben.'
      : gewichtAnteil === null || gewichtAnteil < 0 || gewichtAnteil > 1
        ? 'Gewicht bitte als Prozent zwischen 0 und 100.'
        : typ === 'menge' && zielwert.trim() && (zielwertZahl === null || Number.isNaN(zielwertZahl) || zielwertZahl <= 0)
          ? 'Der Zielwert muss eine Zahl größer 0 sein.'
          : grundNoetig && !grund.trim()
            ? 'Nach der Vereinbarung braucht die Änderung einen Grund.'
            : '';

  const speichern = async (e: FormEvent) => {
    e.preventDefault();
    if (fehlerText || (ziel && !geaendert.length)) {
      if (ziel && !geaendert.length) onFertig();
      return;
    }
    setLaeuft(true);
    const body: ZielFelder & { grund?: string } = ziel ? Object.fromEntries(geaendert.map((f) => [f, daten[f]])) : { ...daten };
    if (grundNoetig) body.grund = grund.trim();
    const ok = await ausfuehren(() => (ziel ? aendereZiel(ziel.id, body) : legeZielAn(karte.id, body)), ziel ? 'Ziel gespeichert' : 'Ziel angelegt');
    setLaeuft(false);
    if (ok) onFertig();
  };

  return (
    <form className="formular zk-ziel-formular" onSubmit={speichern}>
      {!ziel && stamm.zielbibliothek.length > 0 && (
        <div className="feld">
          <label htmlFor="zk-vorlage">Aus der Zielbibliothek übernehmen (optional)</label>
          <select id="zk-vorlage" defaultValue="" onChange={(e) => e.target.value !== '' && vorlage(Number(e.target.value))}>
            <option value="">leeres Ziel</option>
            {stamm.zielbibliothek.map((b, i) => (
              <option key={i} value={i}>
                {b.bereich}: {b.ziel}
              </option>
            ))}
          </select>
        </div>
      )}
      <div className="feld-reihe umbruch">
        <div className="feld">
          <label htmlFor="zk-z-bereich">Bereich</label>
          <input id="zk-z-bereich" list="zk-bereiche" value={bereich} maxLength={200} onChange={(e) => setBereich(e.target.value)} />
          <datalist id="zk-bereiche">
            {stamm.bereiche.map((b) => (
              <option key={b} value={b} />
            ))}
          </datalist>
        </div>
        <div className="feld">
          <label>Zieltyp</label>
          <div className="segmente" role="group" aria-label="Zieltyp">
            {(['menge', 'stufe'] as const).map((t) => (
              <button type="button" key={t} className={`segment ${typ === t ? 'an' : ''}`} aria-pressed={typ === t} onClick={() => setTyp(t)}>
                {t === 'menge' ? 'Menge (zählbar)' : 'Stufe (120/100/50)'}
              </button>
            ))}
          </div>
        </div>
      </div>
      <div className="feld">
        <label htmlFor="zk-z-ziel">Ziel</label>
        <input id="zk-z-ziel" value={titel} maxLength={300} autoFocus={!!ziel} onChange={(e) => setTitel(e.target.value)} placeholder="z. B. Fachliche Sichtbarkeit durch Veröffentlichungen" />
      </div>
      <div className="feld">
        <label htmlFor="zk-z-mess">Messgröße und Nachweis (was zählt?)</label>
        <textarea id="zk-z-mess" rows={2} value={messgroesse} maxLength={1000} onChange={(e) => setMessgroesse(e.target.value)} />
      </div>
      <div className="feld-reihe umbruch">
        {typ === 'menge' && (
          <>
            <div className="feld zk-feld-schmal">
              <label htmlFor="zk-z-wert">Zielwert</label>
              <input id="zk-z-wert" inputMode="decimal" value={zielwert} onChange={(e) => setZielwert(e.target.value)} />
            </div>
            <div className="feld zk-feld-schmal">
              <label htmlFor="zk-z-einheit">Einheit</label>
              <input id="zk-z-einheit" list="zk-einheiten" value={einheit} maxLength={40} onChange={(e) => setEinheit(e.target.value)} />
              <datalist id="zk-einheiten">
                {EINHEITEN.map((x) => (
                  <option key={x} value={x} />
                ))}
              </datalist>
            </div>
          </>
        )}
        <div className="feld zk-feld-schmal">
          <label htmlFor="zk-z-stichtag">Stichtag</label>
          <input id="zk-z-stichtag" type="date" value={stichtag ?? ''} onChange={(e) => setStichtag(e.target.value)} />
        </div>
        <div className="feld zk-feld-schmal">
          <label htmlFor="zk-z-gewicht">Gewicht in %</label>
          <input id="zk-z-gewicht" inputMode="decimal" value={gewicht} onChange={(e) => setGewicht(e.target.value)} />
        </div>
      </div>
      <p className="zk-gewicht-live">
        Summe aller Gewichte mit diesem Ziel: <b>{pz(summe)}</b> <GewichtsPruefung summe={summe} />
      </p>
      <div className="zk-stufen-felder">
        <div className="feld">
          <label htmlFor="zk-z-120">120 % – übertroffen, wenn …</label>
          <textarea id="zk-z-120" rows={2} value={s120} maxLength={1000} onChange={(e) => setS120(e.target.value)} />
        </div>
        <div className="feld">
          <label htmlFor="zk-z-100">100 % – erfüllt, wenn …</label>
          <textarea id="zk-z-100" rows={2} value={s100} maxLength={1000} onChange={(e) => setS100(e.target.value)} />
        </div>
        <div className="feld">
          <label htmlFor="zk-z-50">50 % – teilweise, wenn …</label>
          <textarea id="zk-z-50" rows={2} value={s50} maxLength={1000} onChange={(e) => setS50(e.target.value)} />
        </div>
      </div>
      {typ === 'menge' && <p className="hinweis">Stufen sind bei Mengenzielen optional, helfen aber zur Orientierung.</p>}
      <div className="feld">
        <label htmlFor="zk-z-abnahme">Abnahme durch</label>
        <input id="zk-z-abnahme" value={abnahme} maxLength={200} onChange={(e) => setAbnahme(e.target.value)} placeholder="z. B. Führungskraft" />
      </div>
      <div className="feld">
        <label htmlFor="zk-z-kommentar">Kommentar</label>
        <textarea id="zk-z-kommentar" rows={2} value={kommentar} maxLength={2000} onChange={(e) => setKommentar(e.target.value)} />
      </div>
      {karte.status === 'vereinbart' && (
        <div className="feld">
          <label htmlFor="zk-z-grund">Grund der Änderung {grundNoetig ? '(Pflicht)' : '(nur bei Änderungen an der Vereinbarung nötig)'}</label>
          <textarea id="zk-z-grund" rows={2} value={grund} maxLength={1000} onChange={(e) => setGrund(e.target.value)} />
          <span className="leise zk-klein">Die Zielkarte ist vereinbart. Änderungen stehen mit altem und neuem Wert und dem Grund im Verlauf.</span>
        </div>
      )}
      {fehlerText && <p className="fehlertext">{fehlerText}</p>}
      <button className="knopf primaer" type="submit" disabled={!!fehlerText || laeuft}>
        <Icon name="check" gross={16} /> {ziel ? 'Speichern' : 'Ziel anlegen'}
      </button>
    </form>
  );
}

// ---------- Nachweise ----------

function NachweisListe({
  z,
  nachweise,
  stamm,
  gesperrt,
  karte,
  ausfuehren,
}: {
  z: Ziel;
  nachweise: Nachweis[];
  stamm: Stammdaten;
  gesperrt: boolean;
  karte: Zielkarte;
  ausfuehren: Ausfuehren;
}) {
  const [formOffen, setFormOffen] = useState(false);
  const liste = [...nachweise].sort((a, b) => b.datum.localeCompare(a.datum) || b.id - a.id); // neueste zuerst
  const offen = liste.filter((n) => n.bestaetigt === null).length;

  const ablehnen = async (n: Nachweis) => {
    const grund = await fragGrund('Nachweis ablehnen', <p>„{n.titel}“ zählt danach nicht zum Ist.</p>, 'Ablehnen');
    if (grund) await ausfuehren(() => lehneNachweisAb(n.id, grund), 'Nachweis abgelehnt');
  };
  const loeschen = async (n: Nachweis) => {
    const w = await frage('Nachweis löschen', <p>„{n.titel}“ ({deDatum(n.datum)}) endgültig löschen?</p>, [{ wert: 'ja', label: 'Löschen', primaer: true }]);
    if (w === 'ja') await ausfuehren(() => loescheNachweis(n.id), 'Nachweis gelöscht');
  };

  return (
    <section className="zk-nachweise" aria-label={`Nachweise zu Ziel ${z.nr}`}>
      <div className="zk-nachweise-kopf">
        <h4>
          Nachweise <span className="zaehler">{liste.length}</span>
          {offen > 0 && <span className="chip chip-warn">{offen} unbestätigt</span>}
        </h4>
        {!gesperrt && !formOffen && (
          <button className="knopf klein" onClick={() => setFormOffen(true)}>
            <Icon name="plus" gross={14} /> Nachweis
          </button>
        )}
      </div>
      {liste.length === 0 && !formOffen && <p className="leise zk-klein">Noch keine Nachweise.</p>}
      {liste.length > 0 && (
        <ul className="zk-nw-liste">
          {liste.map((n) => {
            const zustandKlasse = n.bestaetigt === null ? 'zk-nw-offen' : n.bestaetigt === false ? 'zk-nw-abgelehnt' : 'zk-nw-zaehlt';
            return (
              <li key={n.id} className={`zk-nw ${zustandKlasse} ${n.herkunft === 'ki_vorschlag' ? 'zk-nw-ki' : 'zk-nw-fakt'}`}>
                <div className="zk-nw-haupt">
                  <span className="zk-nw-datum">{deDatum(n.datum)}</span>
                  <span className="zk-nw-titel">
                    <b>{n.titel}</b>
                    <span className="leise">
                      {n.art}
                      {n.fundstelle && (
                        <>
                          {' · '}
                          <Fundstelle f={n.fundstelle} />
                        </>
                      )}
                    </span>
                  </span>
                  <span className="zk-nw-wert" title="Wert">
                    {zahlText(n.wert)}
                    {z.einheit ? ` ${z.einheit}` : ''}
                  </span>
                </div>
                <div className="zk-nw-meta">
                  <HerkunftChip h={n.herkunft} bestaetigt={n.bestaetigt} />
                  <span className="leise">erfasst von {n.erfasst_von || '–'}</span>
                  {n.bestaetigt === null && <span className="zk-nw-hinweis">zählt nach Bestätigung</span>}
                  {n.bestaetigt === true && (
                    <span className="zk-nw-ok">
                      <Icon name="check" gross={12} /> bestätigt{n.bestaetigt_von ? ` von ${n.bestaetigt_von}` : ''}
                      {n.bestaetigt_am ? ` am ${deDatum(n.bestaetigt_am.slice(0, 10))}` : ''}
                    </span>
                  )}
                  {n.bestaetigt === false && <span className="zk-nw-abgelehnt-text">abgelehnt{n.ablehnungsgrund ? `: ${n.ablehnungsgrund}` : ''}</span>}
                </div>
                {!gesperrt && (
                  <div className="zk-nw-aktionen">
                    {n.bestaetigt !== true && (
                      <button className="knopf klein primaer" onClick={() => void ausfuehren(() => bestaetigeNachweis(n.id), 'Nachweis bestätigt, zählt jetzt')}>
                        <Icon name="check" gross={14} /> Bestätigen
                      </button>
                    )}
                    {n.bestaetigt === null && (
                      <button className="knopf klein" onClick={() => void ablehnen(n)}>
                        Ablehnen
                      </button>
                    )}
                    <button className="icon-knopf leise" onClick={() => void loeschen(n)} aria-label={`Nachweis ${n.titel} löschen`} title="Löschen">
                      <Icon name="papierkorb" gross={14} />
                    </button>
                  </div>
                )}
              </li>
            );
          })}
        </ul>
      )}
      {formOffen && !gesperrt && <NachweisFormular z={z} karte={karte} stamm={stamm} ausfuehren={ausfuehren} onZu={() => setFormOffen(false)} />}
    </section>
  );
}

function NachweisFormular({ z, karte, stamm, ausfuehren, onZu }: { z: Ziel; karte: Zielkarte; stamm: Stammdaten; ausfuehren: Ausfuehren; onZu: () => void }) {
  const katalog = stamm.punktekatalog.filter((p) => p.aktiv !== false);
  const punkteZiel = /punkt/i.test(z.einheit) && katalog.length > 0;
  const tag = heute();
  const [datum, setDatum] = useState(tag < karte.zeitraum_von ? karte.zeitraum_von : tag > karte.zeitraum_bis ? karte.zeitraum_bis : tag);
  const [art, setArt] = useState(punkteZiel ? katalog[0].art : ART_MANUELL);
  const katalogWert = (a: string) => katalog.find((p) => p.art === a)?.punkte ?? null;
  const [wert, setWert] = useState(punkteZiel ? String(katalog[0].punkte) : '');
  const [titel, setTitel] = useState('');
  const [fundstelle, setFundstelle] = useState('');
  const [sofort, setSofort] = useState(true);
  const [laeuft, setLaeuft] = useState(false);
  const manuell = art === ART_MANUELL;
  const wertZahl = leseZahl(wert);
  const wertOk = wertZahl !== null && !Number.isNaN(wertZahl);
  const kw = katalogWert(art);
  const info = katalog.find((p) => p.art === art)?.was_zaehlt;

  const speichern = async (e: FormEvent) => {
    e.preventDefault();
    if (!titel.trim() || (manuell && !wertOk) || (!manuell && wert.trim() && !wertOk)) return;
    setLaeuft(true);
    // Wert nur schicken, wenn manuell oder vom Katalog abweichend; sonst setzt der Server den Punktwert fest
    const mitWert = manuell || (wertOk && wertZahl !== kw);
    const ok = await ausfuehren(
      () => erfasseNachweis(z.id, { datum, art, titel: titel.trim(), fundstelle: fundstelle.trim(), ...(mitWert && wertOk ? { wert: wertZahl } : {}), bestaetigen: sofort }),
      sofort ? 'Nachweis erfasst und bestätigt' : 'Nachweis erfasst, zählt nach Bestätigung',
    );
    setLaeuft(false);
    if (ok) onZu();
  };

  return (
    <form className="formular zk-nw-formular" onSubmit={speichern} aria-label="Nachweis erfassen">
      <h5>Nachweis erfassen</h5>
      <div className="feld-reihe umbruch">
        <div className="feld zk-feld-schmal">
          <label htmlFor={`zk-n-datum-${z.id}`}>Datum</label>
          <input id={`zk-n-datum-${z.id}`} type="date" value={datum} onChange={(e) => e.target.value && setDatum(e.target.value)} required />
        </div>
        <div className="feld">
          <label htmlFor={`zk-n-art-${z.id}`}>Art</label>
          <select
            id={`zk-n-art-${z.id}`}
            value={art}
            onChange={(e) => {
              setArt(e.target.value);
              const p = katalogWert(e.target.value);
              setWert(p === null ? '' : String(p).replace('.', ','));
            }}
          >
            {katalog.map((p) => (
              <option key={p.art} value={p.art}>
                {p.art} ({zahlText(p.punkte)} {p.punkte === 1 ? 'Punkt' : 'Punkte'})
              </option>
            ))}
            <option value={ART_MANUELL}>{ART_MANUELL}</option>
          </select>
          {info && <span className="leise zk-klein">{info}</span>}
        </div>
      </div>
      <div className="feld">
        <label htmlFor={`zk-n-titel-${z.id}`}>Titel / Beschreibung</label>
        <input id={`zk-n-titel-${z.id}`} value={titel} maxLength={300} autoFocus onChange={(e) => setTitel(e.target.value)} required />
      </div>
      <div className="feld-reihe umbruch">
        <div className="feld">
          <label htmlFor={`zk-n-fund-${z.id}`}>Link / Fundstelle</label>
          <input id={`zk-n-fund-${z.id}`} value={fundstelle} maxLength={1000} placeholder="https://… oder Ablageort" onChange={(e) => setFundstelle(e.target.value)} />
        </div>
        <div className="feld zk-feld-schmal">
          <label htmlFor={`zk-n-wert-${z.id}`}>Wert{z.einheit ? ` (${z.einheit})` : ''}</label>
          <input id={`zk-n-wert-${z.id}`} inputMode="decimal" value={wert} required={manuell} onChange={(e) => setWert(e.target.value)} />
        </div>
      </div>
      {!manuell && kw !== null && wertOk && wertZahl !== kw && <p className="hinweis">Abweichend vom Punktekatalog ({zahlText(kw)}). Der eingegebene Wert gilt.</p>}
      <label className="schalter">
        <input type="checkbox" checked={sofort} onChange={(e) => setSofort(e.target.checked)} />
        <span>gleich bestätigen (zählt sofort zum Ist)</span>
      </label>
      <div className="knopf-gruppe umbruch">
        <button className="knopf primaer" type="submit" disabled={!titel.trim() || (manuell && !wertOk) || laeuft}>
          Speichern
        </button>
        <button type="button" className="knopf text" onClick={onZu}>
          Abbrechen
        </button>
      </div>
    </form>
  );
}

// ---------- Verlauf ----------

const MANUELLE_ANLAESSE: Anlass[] = ['jour_fixe', 'quartalsreview', 'halbjahresgespraech'];

function VerlaufAbschnitt({ d, ziele, gesperrt, ausfuehren }: { d: ZielkarteDetail; ziele: Ziel[]; gesperrt: boolean; ausfuehren: Ausfuehren }) {
  const [formOffen, setFormOffen] = useState(false);
  const zielVon = (id: number | null) => (id === null ? null : ziele.find((z) => z.id === id) ?? null);
  const loeschen = async (v: ZielVerlauf) => {
    const w = await frage('Verlaufseintrag löschen', <p>Eintrag „{ANLASS_TEXT[v.anlass]}“ vom {deDatum(v.datum)} löschen? Eine daraus angelegte Aufgabe bleibt bestehen.</p>, [
      { wert: 'ja', label: 'Löschen', primaer: true },
    ]);
    if (w === 'ja') await ausfuehren(() => loescheVerlauf(v.id), 'Eintrag gelöscht');
  };
  return (
    <Abschnitt titel="Verlauf" anzahl={d.verlauf.length} hinweis="Gespräche, Zwischenstände und Zielanpassungen, damit am Jahresende niemand überrascht ist.">
      {!gesperrt && !formOffen && (
        <button className="knopf klein zk-verlauf-neu" onClick={() => setFormOffen(true)}>
          <Icon name="plus" gross={14} /> Eintrag
        </button>
      )}
      {formOffen && !gesperrt && <VerlaufFormular d={d} ziele={ziele} ausfuehren={ausfuehren} onZu={() => setFormOffen(false)} />}
      {d.verlauf.length === 0 ? (
        <Leer>Noch keine Einträge.</Leer>
      ) : (
        <ul className="zk-verlauf">
          {d.verlauf.map((v) => {
            const z = zielVon(v.ziel_id);
            return (
              <li key={v.id} className={`zk-vl ${v.herkunft === 'ki_vorschlag' ? 'zk-nw-ki' : ''}`}>
                <div className="zk-vl-kopf">
                  <span className="zk-vl-datum">{deDatum(v.datum)}</span>
                  <span className="chip">{ANLASS_TEXT[v.anlass]}</span>
                  <span className="leise">{z ? `Ziel ${z.nr}: ${z.ziel}` : v.ziel_id !== null ? 'Ziel (gelöscht)' : 'alle Ziele'}</span>
                  <HerkunftChip h={v.herkunft} />
                  {!gesperrt && MANUELLE_ANLAESSE.includes(v.anlass) && (
                    <button className="icon-knopf leise zk-vl-loeschen" onClick={() => void loeschen(v)} aria-label="Eintrag löschen" title="Löschen">
                      <Icon name="papierkorb" gross={14} />
                    </button>
                  )}
                </div>
                {v.stand && <p className="zk-vorbruch">{v.stand}</p>}
                {v.aenderung && v.aenderung.length > 0 && (
                  <ul className="zk-aenderungen">
                    {v.aenderung.map((a, i) => (
                      <li key={i}>
                        <b>{FELD_TEXT[a.feld] ?? a.feld}:</b> <s>{wertText(a.feld, a.alt)}</s> → {wertText(a.feld, a.neu)}
                        {a.grund && <span className="leise"> · Grund: {a.grund}</span>}
                      </li>
                    ))}
                  </ul>
                )}
                {(v.massnahme || v.wer || v.bis) && (
                  <p className="zk-vl-massnahme">
                    <b>Maßnahme:</b> {v.massnahme || '–'}
                    {v.wer && <span> · Wer: {v.wer}</span>}
                    {v.bis && <span> · bis {deDatum(v.bis)}</span>}
                    {v.aufgabe_id !== null && (
                      <button className="knopf text klein zk-vl-aufgabe" onClick={() => oeffneAufgabe(v.aufgabe_id!)}>
                        Aufgabe öffnen
                      </button>
                    )}
                  </p>
                )}
                {v.erstellt_von && <p className="leise zk-klein">erfasst von {v.erstellt_von}</p>}
              </li>
            );
          })}
        </ul>
      )}
    </Abschnitt>
  );
}

/** Zielwerte eines Ziels als Text, so wie sie im Gespräch bearbeitet werden. */
interface WertFelder {
  zielwert: string;
  einheit: string;
  stufe_120: string;
  stufe_100: string;
  stufe_50: string;
}
const wertFelder = (z: Ziel): WertFelder => ({
  zielwert: z.zielwert != null ? String(z.zielwert).replace('.', ',') : '',
  einheit: z.einheit ?? '',
  stufe_120: z.stufe_120 ?? '',
  stufe_100: z.stufe_100 ?? '',
  stufe_50: z.stufe_50 ?? '',
});

/** Geänderte Zielwerte eines Ziels als Felder für aendereZiel, Fehlertext oder null (unverändert). */
function wertAenderung(z: Ziel, w: WertFelder, vereinbart: boolean): { felder: ZielFelder; text: string } | string | null {
  const felder: ZielFelder = {};
  const teile: string[] = [];
  if (z.zieltyp === 'menge') {
    const zahl = w.zielwert.trim() ? leseZahl(w.zielwert) : null;
    if (w.zielwert.trim() && (zahl === null || Number.isNaN(zahl) || zahl <= 0)) return `Ziel ${z.nr}: Der Zielwert muss eine Zahl größer 0 sein.`;
    if (zahl === null && vereinbart) return `Ziel ${z.nr}: Ein vereinbartes Mengenziel braucht einen Zielwert.`;
    const einheit = w.einheit.trim();
    if (zahl !== z.zielwert) felder.zielwert = zahl;
    if (einheit !== (z.einheit ?? '')) felder.einheit = einheit;
    if (felder.zielwert !== undefined || felder.einheit !== undefined)
      teile.push(`${zahlText(z.zielwert)} ${z.einheit ?? ''}`.trim() + ' → ' + `${zahlText(zahl)} ${einheit}`.trim());
  } else {
    for (const f of ['stufe_120', 'stufe_100', 'stufe_50'] as const) if (w[f].trim() !== (z[f] ?? '')) felder[f] = w[f].trim();
    const n = Object.keys(felder).length;
    if (n) teile.push(n === 1 ? 'eine Stufenbeschreibung geändert' : `${n} Stufenbeschreibungen geändert`);
  }
  return teile.length ? { felder, text: `Ziel ${z.nr}: ${teile.join(', ')}` } : null;
}

/** Zielwerte im Gespräch anpassen: Mengenziele mit Zielwert und Einheit, Stufenziele mit ihren Stufen. */
function ZielwerteImGespraech({
  ziele,
  werte,
  setWerte,
  geaendert,
}: {
  ziele: Ziel[];
  werte: Record<number, WertFelder>;
  setWerte: (w: Record<number, WertFelder>) => void;
  geaendert: number;
}) {
  const setze = (id: number, teil: Partial<WertFelder>) => setWerte({ ...werte, [id]: { ...werte[id], ...teil } });
  return (
    <details className="zk-gespraech-werte">
      <summary>
        Zielwerte anpassen
        {geaendert > 0 && <span className="chip">{geaendert} geändert</span>}
      </summary>
      {ziele.length === 0 ? (
        <p className="leise">Diese Zielkarte hat noch keine Ziele.</p>
      ) : (
        <ul className="zk-gw-liste">
          {ziele.map((z) => {
            const w = werte[z.id] ?? wertFelder(z);
            return (
              <li key={z.id}>
                <div className="zk-gw-titel">
                  <b>{z.nr}</b> {z.ziel}
                </div>
                {z.zieltyp === 'menge' ? (
                  <div className="feld-reihe">
                    <div className="feld zk-feld-schmal">
                      <label htmlFor={`zk-gw-wert-${z.id}`}>Zielwert</label>
                      <input id={`zk-gw-wert-${z.id}`} inputMode="decimal" value={w.zielwert} onChange={(e) => setze(z.id, { zielwert: e.target.value })} />
                    </div>
                    <div className="feld zk-feld-schmal">
                      <label htmlFor={`zk-gw-einheit-${z.id}`}>Einheit</label>
                      <input id={`zk-gw-einheit-${z.id}`} list="zk-einheiten" value={w.einheit} maxLength={100} onChange={(e) => setze(z.id, { einheit: e.target.value })} />
                    </div>
                  </div>
                ) : (
                  <div className="zk-gw-stufen">
                    {(
                      [
                        ['stufe_120', '120 %'],
                        ['stufe_100', '100 %'],
                        ['stufe_50', '50 %'],
                      ] as const
                    ).map(([f, label]) => (
                      <div className="feld" key={f}>
                        <label htmlFor={`zk-gw-${f}-${z.id}`}>{label}</label>
                        <input id={`zk-gw-${f}-${z.id}`} value={w[f]} maxLength={500} onChange={(e) => setze(z.id, { [f]: e.target.value })} />
                      </div>
                    ))}
                  </div>
                )}
              </li>
            );
          })}
        </ul>
      )}
      <datalist id="zk-einheiten">
        {EINHEITEN.map((e) => (
          <option key={e} value={e} />
        ))}
      </datalist>
    </details>
  );
}

function VerlaufFormular({ d, ziele, ausfuehren, onZu }: { d: ZielkarteDetail; ziele: Ziel[]; ausfuehren: Ausfuehren; onZu: () => void }) {
  const [datum, setDatum] = useState(heute());
  const [anlass, setAnlass] = useState<Anlass>('jour_fixe');
  const [ziel, setZiel] = useState<number | ''>('');
  const [stand, setStand] = useState('');
  const [massnahme, setMassnahme] = useState('');
  const [wer, setWer] = useState('');
  const [bis, setBis] = useState('');
  const [alsAufgabe, setAlsAufgabe] = useState(false);
  const [laeuft, setLaeuft] = useState(false);
  const [werte, setWerte] = useState<Record<number, WertFelder>>(() => Object.fromEntries(ziele.map((z) => [z.id, wertFelder(z)])));
  const vereinbart = d.karte.status === 'vereinbart';
  const sichtbar = ziel === '' ? ziele : ziele.filter((z) => z.id === ziel);
  const aenderungen = ziele.map((z) => ({ z, a: wertAenderung(z, werte[z.id] ?? wertFelder(z), vereinbart) }));
  const wertFehler = aenderungen.find((x) => typeof x.a === 'string')?.a as string | undefined;
  const echte = aenderungen.filter((x): x is { z: Ziel; a: { felder: ZielFelder; text: string } } => !!x.a && typeof x.a !== 'string');
  const leer = !stand.trim() && !massnahme.trim() && !echte.length;
  const speichern = async (e: FormEvent) => {
    e.preventDefault();
    if (leer || wertFehler) return;
    setLaeuft(true);
    const aufgabe = alsAufgabe && !!massnahme.trim();
    // Grund für das Änderungsprotokoll: das Gespräch selbst
    const grund = `${ANLASS_TEXT[anlass]} am ${deDatum(datum)}`;
    const zusammenfassung = echte.length ? `Zielwerte angepasst: ${echte.map((x) => x.a.text).join('; ')}` : '';
    const ok = await ausfuehren(
      async () => {
        for (const x of echte) await aendereZiel(x.z.id, { ...x.a.felder, ...(vereinbart ? { grund } : {}) });
        await legeVerlaufAn(d.karte.id, {
          datum,
          anlass,
          ziel_id: ziel === '' ? (echte.length === 1 ? echte[0].z.id : null) : ziel,
          stand: [stand.trim(), zusammenfassung].filter(Boolean).join('\n'),
          massnahme: massnahme.trim(),
          wer: wer.trim(),
          bis: bis || null,
          als_aufgabe: aufgabe,
        });
      },
      aufgabe ? 'Eintrag gespeichert, Aufgabe angelegt' : echte.length ? 'Eintrag und Zielwerte gespeichert' : 'Eintrag gespeichert',
    );
    setLaeuft(false);
    if (!ok) return;
    if (aufgabe) ladeAlles().catch(() => {}); // neue Aufgabe in die Listen holen
    onZu();
  };
  return (
    <form className="formular zk-nw-formular" onSubmit={speichern} aria-label="Verlaufseintrag erfassen">
      <h5>Neuer Eintrag</h5>
      <div className="feld-reihe umbruch">
        <div className="feld zk-feld-schmal">
          <label htmlFor="zk-v-datum">Datum</label>
          <input id="zk-v-datum" type="date" value={datum} onChange={(e) => e.target.value && setDatum(e.target.value)} />
        </div>
        <div className="feld">
          <label htmlFor="zk-v-anlass">Anlass</label>
          <select id="zk-v-anlass" value={anlass} onChange={(e) => setAnlass(e.target.value as Anlass)}>
            {MANUELLE_ANLAESSE.map((a) => (
              <option key={a} value={a}>
                {ANLASS_TEXT[a]}
              </option>
            ))}
          </select>
        </div>
        <div className="feld">
          <label htmlFor="zk-v-ziel">Ziel</label>
          <select id="zk-v-ziel" value={ziel} onChange={(e) => setZiel(e.target.value ? Number(e.target.value) : '')}>
            <option value="">alle Ziele</option>
            {ziele.map((z) => (
              <option key={z.id} value={z.id}>
                {z.nr}: {z.ziel}
              </option>
            ))}
          </select>
        </div>
      </div>
      <div className="feld">
        <label htmlFor="zk-v-stand">Stand / Einschätzung</label>
        <textarea id="zk-v-stand" rows={3} value={stand} maxLength={4000} autoFocus onChange={(e) => setStand(e.target.value)} />
      </div>
      <ZielwerteImGespraech ziele={sichtbar} werte={werte} setWerte={setWerte} geaendert={echte.length} />
      {wertFehler && <p className="fehlertext">{wertFehler}</p>}
      {echte.length > 0 && vereinbart && (
        <p className="hinweis">
          Die Karte ist vereinbart: Die Änderung steht im Verlauf als Zielanpassung mit dem Grund „{ANLASS_TEXT[anlass]} am {deDatum(datum)}“.
        </p>
      )}
      <div className="feld">
        <label htmlFor="zk-v-massnahme">Vereinbarte Maßnahme</label>
        <input id="zk-v-massnahme" value={massnahme} maxLength={500} onChange={(e) => setMassnahme(e.target.value)} />
      </div>
      <div className="feld-reihe umbruch">
        <div className="feld">
          <label htmlFor="zk-v-wer">Wer</label>
          <input id="zk-v-wer" value={wer} maxLength={200} placeholder={`z. B. ${d.person.name.split(' ')[0]}`} onChange={(e) => setWer(e.target.value)} />
        </div>
        <div className="feld zk-feld-schmal">
          <label htmlFor="zk-v-bis">Bis</label>
          <input id="zk-v-bis" type="date" value={bis} onChange={(e) => setBis(e.target.value)} />
        </div>
      </div>
      <label className="schalter">
        <input type="checkbox" checked={alsAufgabe && !!massnahme.trim()} disabled={!massnahme.trim()} onChange={(e) => setAlsAufgabe(e.target.checked)} />
        <span>
          Maßnahme als Aufgabe anlegen
          <span className="leise"> (vertraulich, mit {d.person.name.split(' ')[0]}, fällig „Bis“)</span>
        </span>
      </label>
      <div className="knopf-gruppe umbruch">
        <button className="knopf primaer" type="submit" disabled={leer || laeuft || !!wertFehler}>
          Speichern
        </button>
        <button type="button" className="knopf text" onClick={onZu}>
          Abbrechen
        </button>
      </div>
    </form>
  );
}

// ---------- Abschnitt im Personen-Detail ----------

export function ZielkartenAbschnitt({ p }: { p: Person }) {
  const { vertraulichZeigen } = useZustand();
  const [karten, setKarten] = useState<UebersichtKarte[] | null>(null);
  const [neu, setNeu] = useState(false);
  const passt = p.beziehung === 'mitarbeiter' && !istRunde(p);
  useEffect(() => {
    if (!passt || !vertraulichZeigen) {
      setKarten(null);
      setNeu(false);
      return;
    }
    ladeUebersicht({ person: p.id })
      .then((u) => setKarten(u.karten.filter((k) => k.person.id === p.id).sort((a, b) => b.karte.zeitraum_von.localeCompare(a.karte.zeitraum_von))))
      .catch((err) => {
        setKarten([]);
        fehler(err);
      });
  }, [p.id, passt, vertraulichZeigen]);
  if (!passt) return null;
  const jahr = standardJahr();
  const vorhanden = karten?.some((k) => k.karte.zeitraum_von.startsWith(String(jahr)));
  return (
    <Abschnitt titel="Zielkarten" anzahl={karten?.length}>
      {!vertraulichZeigen ? (
        <ZielkartenVerdeckt kurz />
      ) : karten === null ? (
        <p className="leise" aria-busy="true">
          Lädt …
        </p>
      ) : (
        <>
          {karten.length === 0 && <Leer>Noch keine Zielkarte.</Leer>}
          {karten.length > 0 && (
            <ul className="zk-person-karten">
              {karten.map((k) => (
                <li key={k.karte.id}>
                  <a className="zk-listen-karte" href={`#/zielkarten/${k.karte.id}`}>
                    <span className="zk-listen-kopf">
                      <b>Zielkarte {kartenJahr(k.karte)}</b>
                      <StatusChip s={k.karte.status} />
                    </span>
                    <span className="leise zk-kopf-zeile">
                      <AmpelZaehlung z={k.ergebnis.ampel_zaehlung} />
                      <span>
                        · bisher {pz(k.ergebnis.zielerreichung_bewertet)} · gesamt {pz(gesamtVon(k))}
                        {k.ergebnis.unbestaetigt ? ` · ${k.ergebnis.unbestaetigt} unbestätigt` : ''}
                      </span>
                    </span>
                  </a>
                </li>
              ))}
            </ul>
          )}
          {!vorhanden && (
            <button className="knopf klein" onClick={() => setNeu(true)}>
              <Icon name="plus" gross={14} /> Zielkarte {jahr}
            </button>
          )}
        </>
      )}
      <Sheet offen={neu} onZu={() => setNeu(false)} titel={`Zielkarte ${jahr} für ${p.name}`}>
        {neu && <NeueKarteFormular jahr={jahr} personId={p.id} />}
      </Sheet>
    </Abschnitt>
  );
}
