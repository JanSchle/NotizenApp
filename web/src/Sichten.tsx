// Sichten (#/sichten): neue und undatierte Aufgaben einzeln entscheiden. Eine Karte nach der anderen,
// große Knöpfe (auf dem Handy zweispaltig), am Desktop mit Tasten. Jede Entscheidung läuft über die
// üblichen Funktionen des Stores (aendere, erledigen, schliesseAb), damit Wiederholung, Zuweisung und
// Rückgängig-Meldungen wie gewohnt arbeiten. Wann zuletzt gesichtet wurde und welche Aufgaben bewusst
// ohne Datum bleiben, steht in zwei Benutzereinstellungen (shared/sichten.ts).

import { useEffect, useRef, useState } from 'react';
import type { Person, Rolle } from '../../shared/types.ts';
import { istRunde } from '../../shared/types.ts';
import { datumText, erkenneDatum, heute, isoTag, plusTage } from '../../shared/dates.ts';
import {
  SICHTEN_BEHALTEN,
  SICHTEN_ZULETZT,
  dieseWoche,
  leseBehalten,
  nachhakDatum,
  naechsteWoche,
  quelleText,
  schreibeBehalten,
  sichtenWarteschlange,
  stand,
  type Behalten,
} from '../../shared/sichten.ts';
import { aendere, leseEinstellung, melde, schliesseAb, schreibeEinstellung, useZustand, zustand } from './store.ts';
import { erledigen, oeffneAufgabe } from './Aufgaben.tsx';
import { Icon, Leer, RollenBadge, Sheet, SuchAuswahl, normal, rolleKurz } from './ui.tsx';
import { navigiere } from './navigation.ts';
import './sichten.css';

// ---------- Einstellungen (zuletzt gesichtet, behaltene Aufgaben) ----------

interface SichtStand {
  zuletzt: string | null;
  behalten: Behalten;
}

let gemerkt: SichtStand | null = null;
let laedt: Promise<SichtStand> | null = null;
const hoerer = new Set<(s: SichtStand) => void>();

function melden(s: SichtStand): void {
  gemerkt = s;
  hoerer.forEach((h) => h(s));
}

/** Lädt beide Einstellungen (offline: leer, damit Sichten trotzdem geht). */
function ladeSichtStand(neu = false): Promise<SichtStand> {
  if (gemerkt && !neu) return Promise.resolve(gemerkt);
  if (laedt && !neu) return laedt;
  laedt = Promise.all([leseEinstellung(SICHTEN_ZULETZT).catch(() => null), leseEinstellung(SICHTEN_BEHALTEN).catch(() => null)]).then(([zuletzt, behalten]) => {
    const s = { zuletzt, behalten: leseBehalten(behalten) };
    melden(s);
    laedt = null;
    return s;
  });
  return laedt;
}

function useSichtStand(neu = false): SichtStand | null {
  const [s, setS] = useState<SichtStand | null>(neu ? null : gemerkt);
  useEffect(() => {
    let aktiv = true;
    const h = (x: SichtStand) => aktiv && setS(x);
    hoerer.add(h);
    ladeSichtStand(neu).then(h, () => h({ zuletzt: null, behalten: new Map() }));
    return () => {
      aktiv = false;
      hoerer.delete(h);
    };
  }, [neu]);
  return s;
}

async function speichereBehalten(m: Behalten): Promise<void> {
  const aktiv = new Set(zustand().aufgaben.filter((a) => a.status === 'offen' || a.status === 'wartet').map((a) => a.id));
  const wert = schreibeBehalten(m, aktiv);
  melden({ zuletzt: gemerkt?.zuletzt ?? null, behalten: leseBehalten(wert) });
  try {
    await schreibeEinstellung(SICHTEN_BEHALTEN, wert || null);
  } catch (err) {
    melde(`Nicht gemerkt: ${(err as Error).message}`, 'fehler');
  }
}

async function speichereZuletzt(zeit: string): Promise<void> {
  melden({ zuletzt: zeit, behalten: gemerkt?.behalten ?? new Map() });
  try {
    await schreibeEinstellung(SICHTEN_ZULETZT, zeit);
  } catch {
    /* offline: beim nächsten Mal zeigt Sichten die neuen Aufgaben noch einmal */
  }
}

// ---------- Hinweis auf „Heute“ ----------

/** „N zum Sichten“ auf der Startseite, nur wenn es etwas zu sichten gibt. */
export function SichtenHinweis() {
  const { aufgaben } = useZustand();
  const s = useSichtStand();
  if (!s) return null;
  const n = sichtenWarteschlange(aufgaben, { heute: heute(), ...s }).length;
  if (!n) return null;
  return (
    <div className="sichten-hinweis">
      <Icon name="sichten" gross={18} />
      <span>
        <b>{n}</b> zum Sichten
      </span>
      <button className="knopf klein primaer" onClick={() => navigiere('/sichten')}>
        Jetzt sichten
      </button>
    </div>
  );
}

// ---------- Seite ----------

type Art = 'heute' | 'morgen' | 'woche' | 'naechste' | 'datum' | 'delegiert' | 'top3' | 'rolle' | 'erledigt' | 'verworfen' | 'behalten';

const ZUSAMMENFASSUNG: Record<Art, [string, string]> = {
  heute: ['für heute', 'für heute'],
  morgen: ['für morgen', 'für morgen'],
  woche: ['für diese Woche', 'für diese Woche'],
  naechste: ['für nächste Woche', 'für nächste Woche'],
  datum: ['mit eigenem Datum', 'mit eigenem Datum'],
  delegiert: ['delegiert', 'delegiert'],
  top3: ['als Top 3 heute', 'als Top 3 heute'],
  rolle: ['mit neuer Rolle', 'mit neuer Rolle'],
  erledigt: ['erledigt', 'erledigt'],
  verworfen: ['verworfen', 'verworfen'],
  behalten: ['ohne Datum behalten', 'so behalten'],
};

interface Schritt {
  id: number;
  art: Art;
  /** macht die Entscheidung rückgängig */
  rueck: () => Promise<unknown>;
}

type Blatt = 'datum' | 'delegieren' | 'rolle' | null;

const MAX_TOP = 3;

export function SichtenSeite() {
  const { aufgaben, personen, rollen, vertraulichZeigen } = useZustand();
  const s = useSichtStand(true);
  const t = heute();
  const [start, setStart] = useState(() => new Date().toISOString());
  const [ids, setIds] = useState<number[] | null>(null);
  const [neuIds, setNeuIds] = useState<Set<number>>(new Set());
  const [pos, setPos] = useState(0);
  const [schritte, setSchritte] = useState<Schritt[]>([]);
  const [blatt, setBlatt] = useState<Blatt>(null);
  const [beschaeftigt, setBeschaeftigt] = useState(false);
  const abgeschlossen = useRef(false);

  // Warteschlange einmal zu Beginn festhalten, damit Entscheidungen die Reihenfolge nicht verschieben
  useEffect(() => {
    if (ids || !s) return;
    const liste = sichtenWarteschlange(aufgaben, { heute: t, ...s });
    const seit = s.zuletzt ? Date.parse(s.zuletzt) : NaN;
    setIds(liste.map((a) => a.id));
    setNeuIds(new Set(liste.filter((a) => !Number.isNaN(seit) && Date.parse(a.created_at) > seit).map((a) => a.id)));
  }, [ids, s, aufgaben, t]);

  const fertig = ids !== null && pos >= ids.length;
  // Zu Ende gesichtet: ab jetzt gelten nur noch danach angelegte Aufgaben als neu
  useEffect(() => {
    if (fertig && !abgeschlossen.current) {
      abgeschlossen.current = true;
      void speichereZuletzt(start);
    }
  }, [fertig, start]);

  const a = ids && !fertig ? aufgaben.find((x) => x.id === ids[pos]) : undefined;
  // Aufgabe inzwischen gelöscht: weiter zur nächsten
  useEffect(() => {
    if (ids && !fertig && !a && aufgaben.length) setPos((p) => p + 1);
  }, [ids, fertig, a, aufgaben.length]);

  // je Aufgabe die letzte Entscheidung; eine neue Rolle allein zählt nicht als entschieden
  const entschieden = new Map<number, Art>();
  for (const x of schritte) if (x.art !== 'rolle' || !entschieden.has(x.id)) entschieden.set(x.id, x.art);

  /** Führt eine Entscheidung aus; bei Erfolg zur nächsten Karte (außer bei der Rolle). */
  const entscheide = async (art: Art, tun: () => Promise<boolean>, rueck: () => Promise<unknown>, weiter = true) => {
    if (!a || beschaeftigt) return;
    setBeschaeftigt(true);
    try {
      if (!(await tun())) return;
      const id = a.id;
      setSchritte((alt) => [...alt, { id, art, rueck }]);
      setBlatt(null);
      if (weiter) setPos((p) => p + 1);
    } finally {
      setBeschaeftigt(false);
    }
  };

  const datumSetzen = (art: Art, d: string) => {
    if (!a) return;
    const vorher = a.faellig;
    const id = a.id;
    void entscheide(
      art,
      async () => !!(await aendere(id, { faellig: d })),
      () => aendere(id, { faellig: vorher }),
    );
  };

  const top3 = () => {
    if (!a) return;
    const n = zustand().aufgaben.filter((x) => x.fokus === t && (x.status === 'offen' || x.status === 'wartet') && x.id !== a.id).length;
    if (n >= MAX_TOP) {
      melde(`Höchstens ${MAX_TOP} Top-Aufgaben, sonst ist es keine Priorität mehr.`, 'fehler');
      return;
    }
    const vorher = a.fokus;
    const id = a.id;
    void entscheide(
      'top3',
      async () => !!(await aendere(id, { fokus: t })),
      () => aendere(id, { fokus: vorher }),
    );
  };

  const delegieren = (p: Person) => {
    if (!a) return;
    const { wartet_auf_id, nachhaken, id } = a;
    void entscheide(
      'delegiert',
      async () => !!(await aendere(id, { wartet_auf_id: p.id, status: 'wartet', nachhaken: nachhakDatum(t, p.nachhak_tage) })),
      () => aendere(id, { wartet_auf_id, status: 'offen', nachhaken }),
    );
  };

  const rolleSetzen = (r: Rolle) => {
    if (!a || r === a.rolle) return setBlatt(null);
    const vorher = a.rolle;
    const id = a.id;
    void entscheide(
      'rolle',
      async () => !!(await aendere(id, { rolle: r })),
      () => aendere(id, { rolle: vorher }),
      false,
    );
  };

  const abschliessen = (status: 'erledigt' | 'verworfen') => {
    if (!a) return;
    const x = a;
    void entscheide(
      status,
      () => (status === 'erledigt' ? erledigen(x) : schliesseAb(x, 'verworfen')),
      () => aendere(x.id, { status: 'offen' }),
    );
  };

  const behalten = () => {
    if (!a) return;
    const x = a;
    void entscheide(
      'behalten',
      async () => {
        const m = new Map(gemerkt?.behalten ?? []);
        m.set(x.id, stand(x));
        await speichereBehalten(m);
        return true;
      },
      async () => {
        const m = new Map(gemerkt?.behalten ?? []);
        m.delete(x.id);
        await speichereBehalten(m);
      },
    );
  };

  const spaeter = () => ids && setPos((p) => Math.min(ids.length, p + 1));
  const zurueck = () => setPos((p) => Math.max(0, p - 1));

  const rueckgaengig = async () => {
    const letzter = schritte[schritte.length - 1];
    if (!letzter || beschaeftigt || !ids) return;
    setBeschaeftigt(true);
    try {
      await letzter.rueck();
      setSchritte((alt) => alt.slice(0, -1));
      const i = ids.indexOf(letzter.id);
      if (i >= 0) setPos(i);
      melde('Rückgängig gemacht');
    } finally {
      setBeschaeftigt(false);
    }
  };

  const woche = dieseWoche(t);
  const naechste = naechsteWoche(t);
  const morgen = plusTage(t, 1);

  const KNOEPFE: { key: string; label: string; taste: string; tasteText?: string; info?: string; klasse?: string; aus?: boolean; tun: () => void }[] = a
    ? [
        { key: 'heute', label: 'Heute', taste: 'h', klasse: 'primaer', tun: () => datumSetzen('heute', t) },
        { key: 'morgen', label: 'Morgen', taste: 'm', info: kurzDatum(morgen), tun: () => datumSetzen('morgen', morgen) },
        {
          key: 'woche',
          label: 'Diese Woche',
          taste: 'w',
          info: woche ? kurzDatum(woche) : 'heute ist Sonntag',
          aus: !woche,
          tun: () => woche && datumSetzen('woche', woche),
        },
        { key: 'naechste', label: 'Nächste Woche', taste: 'n', info: kurzDatum(naechste), tun: () => datumSetzen('naechste', naechste) },
        { key: 'datum', label: 'Datum …', taste: 'd', tun: () => setBlatt('datum') },
        { key: 'delegieren', label: 'Delegieren an …', taste: 'a', tun: () => setBlatt('delegieren') },
        { key: 'top3', label: 'Top 3 heute', taste: 't', tun: top3 },
        { key: 'rolle', label: 'Rolle …', taste: 'r', info: rolleKurz(a.rolle), tun: () => setBlatt('rolle') },
        { key: 'erledigt', label: 'Erledigt', taste: 'e', tun: () => abschliessen('erledigt') },
        { key: 'verworfen', label: 'Verwerfen', taste: 'v', klasse: 'gefahr-leise', tun: () => abschliessen('verworfen') },
        { key: 'behalten', label: a.faellig ? 'So behalten' : 'Ohne Datum behalten', taste: 'b', tun: behalten },
        { key: 'spaeter', label: 'Später', taste: ' ', tasteText: 'Leertaste', tun: spaeter },
      ]
    : [];

  // Tasten am Desktop (nicht in Eingabefeldern, nicht bei offenem Blatt oder Rückfrage)
  const aktuell = useRef({ KNOEPFE, blatt, zurueck, rueckgaengig, spaeter });
  aktuell.current = { KNOEPFE, blatt, zurueck, rueckgaengig, spaeter };
  useEffect(() => {
    const taste = (e: KeyboardEvent) => {
      if (e.metaKey || e.ctrlKey || e.altKey || e.repeat) return;
      const ziel = e.target as HTMLElement | null;
      if (ziel && (ziel.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(ziel.tagName))) return;
      const c = aktuell.current;
      if (c.blatt || document.querySelector('[role="dialog"], [role="alertdialog"]')) return;
      const k = e.key.toLowerCase();
      if (k === 'arrowleft') c.zurueck();
      else if (k === 'arrowright') c.spaeter();
      else if (k === 'z') void c.rueckgaengig();
      else {
        const b = c.KNOEPFE.find((x) => x.taste === k && !x.aus);
        if (!b) return;
        b.tun();
      }
      e.preventDefault();
    };
    window.addEventListener('keydown', taste);
    return () => window.removeEventListener('keydown', taste);
  }, []);

  const neuStarten = () => {
    abgeschlossen.current = false;
    setStart(new Date().toISOString());
    setSchritte([]);
    setPos(0);
    setIds(null);
  };

  if (!ids)
    return (
      <div className="ansicht sichten">
        <Kopf />
      </div>
    );

  if (fertig)
    return (
      <div className="ansicht sichten">
        <Kopf />
        <Ende ids={ids} entschieden={entschieden} kannZurueck={schritte.length > 0 && !beschaeftigt} onZurueck={() => void rueckgaengig()} onNeu={neuStarten} />
      </div>
    );

  if (!a) return <div className="ansicht sichten" />;

  const verdeckt = a.vertraulich && !vertraulichZeigen;
  const namen = a.personen.map((id) => personen.find((p) => p.id === id)?.name).filter(Boolean) as string[];
  const bisher = entschieden.get(a.id);

  return (
    <div className="ansicht sichten">
      <Kopf />
      <div className="sichten-fortschritt" aria-live="polite">
        <span>
          {pos + 1} von {ids.length}
        </span>
        <div className="sichten-balken" aria-hidden="true">
          <div style={{ width: `${(pos / ids.length) * 100}%` }} />
        </div>
      </div>

      <article className="sichten-karte" aria-label="Aufgabe zum Sichten">
        <div className="sichten-chips">
          <RollenBadge rolle={a.rolle} lang />
          {neuIds.has(a.id) && <span className="chip">neu</span>}
          {a.prio > 0 && <span className="chip chip-prio">{a.prio === 2 ? '!!' : '!'}</span>}
          {a.faellig && <span className="chip chip-leise">fällig {datumText(a.faellig, t)}</span>}
          {a.vertraulich && (
            <span className="chip chip-leise">
              <Icon name="schloss" gross={12} /> vertraulich
            </span>
          )}
          {bisher && <span className="chip chip-leise">schon entschieden: {ZUSAMMENFASSUNG[bisher][0]}</span>}
        </div>
        <h2 className="sichten-titel">{verdeckt ? 'Vertrauliche Aufgabe' : a.titel}</h2>
        {!verdeckt && a.notiz.trim() && <p className="sichten-notiz">{a.notiz}</p>}
        {namen.length > 0 && (
          <p className="sichten-personen">
            <Icon name="person" gross={14} /> {namen.join(', ')}
          </p>
        )}
        <p className="leise sichten-herkunft">
          angelegt {datumText(isoTag(new Date(a.created_at)), t)} · {quelleText(a.quelle)}
          {a.tags.length > 0 && !verdeckt ? ` · ${a.tags.map((x) => `#${x}`).join(' ')}` : ''}
        </p>
        <button className="knopf text sichten-details" onClick={() => oeffneAufgabe(a.id)}>
          Details öffnen <Icon name="pfeil" gross={14} />
        </button>
      </article>

      <div className="sichten-knoepfe" role="group" aria-label="Entscheidung">
        {KNOEPFE.map((b) => (
          <button key={b.key} className={`knopf sichten-knopf ${b.klasse ?? ''}`} disabled={beschaeftigt || b.aus} onClick={b.tun} aria-keyshortcuts={b.taste === ' ' ? 'Space' : b.taste}>
            <span className="sichten-knopf-text">
              {b.label}
              {b.info && <small>{b.info}</small>}
            </span>
            <kbd className="sichten-taste">{b.tasteText ?? b.taste}</kbd>
          </button>
        ))}
      </div>

      <div className="sichten-navigation">
        <button className="knopf klein" onClick={zurueck} disabled={pos === 0}>
          <Icon name="zurueck" gross={14} /> Zurück <kbd className="sichten-taste">←</kbd>
        </button>
        <button className="knopf klein" onClick={() => void rueckgaengig()} disabled={!schritte.length || beschaeftigt}>
          Rückgängig <kbd className="sichten-taste">z</kbd>
        </button>
        <button className="knopf klein" onClick={() => setPos(ids.length)}>
          Beenden
        </button>
      </div>

      <Sheet offen={blatt === 'datum'} onZu={() => setBlatt(null)} titel="Datum setzen">
        <DatumWahl heute={t} wert={a.faellig} onWahl={(d) => datumSetzen('datum', d)} />
      </Sheet>
      <Sheet offen={blatt === 'delegieren'} onZu={() => setBlatt(null)} titel="Delegieren an">
        <PersonWahl personen={personen} heute={t} onWahl={delegieren} onZu={() => setBlatt(null)} />
      </Sheet>
      <Sheet offen={blatt === 'rolle'} onZu={() => setBlatt(null)} titel="Rolle wählen">
        <div className="sichten-rollen">
          {rollen.map((r) => (
            <button key={r.code} className={`knopf sichten-knopf ${r.code === a.rolle ? 'primaer' : ''}`} onClick={() => rolleSetzen(r.code)}>
              <RollenBadge rolle={r.code} /> {r.name}
            </button>
          ))}
        </div>
      </Sheet>
    </div>
  );
}

const WT = ['So', 'Mo', 'Di', 'Mi', 'Do', 'Fr', 'Sa'];
/** „Fr 18.12.“ */
function kurzDatum(iso: string): string {
  const [y, m, d] = iso.split('-').map(Number);
  return `${WT[new Date(y, m - 1, d).getDay()]} ${d}.${m}.`;
}

function Kopf() {
  return (
    <header className="ansicht-kopf">
      <div>
        <h1>Sichten</h1>
        <p className="leise">Neue und undatierte Aufgaben, eine nach der anderen entscheiden.</p>
      </div>
    </header>
  );
}

function Ende({ ids, entschieden, kannZurueck, onZurueck, onNeu }: { ids: number[]; entschieden: Map<number, Art>; kannZurueck: boolean; onZurueck: () => void; onNeu: () => void }) {
  const zaehler = new Map<Art, number>();
  for (const art of entschieden.values()) zaehler.set(art, (zaehler.get(art) ?? 0) + 1);
  const offen = ids.filter((id) => !entschieden.has(id) || entschieden.get(id) === 'rolle').length;
  if (!ids.length)
    return (
      <div className="sichten-ende">
        <Leer>Nichts zu sichten. Alle offenen Aufgaben haben ein Datum oder sind bewusst ohne Datum behalten.</Leer>
        <button className="knopf primaer" onClick={() => navigiere('/heute')}>
          Zu Heute
        </button>
      </div>
    );
  return (
    <div className="sichten-ende">
      <h2>Gesichtet</h2>
      <ul className="sichten-summe">
        {(Object.keys(ZUSAMMENFASSUNG) as Art[])
          .filter((art) => zaehler.get(art))
          .map((art) => (
            <li key={art}>
              <b>{zaehler.get(art)}</b> {ZUSAMMENFASSUNG[art][0]}
            </li>
          ))}
        {offen > 0 && (
          <li>
            <b>{offen}</b> übersprungen
          </li>
        )}
      </ul>
      <div className="knopf-gruppe">
        <button className="knopf primaer" onClick={() => navigiere('/heute')}>
          Zu Heute
        </button>
        {offen > 0 && (
          <button className="knopf" onClick={onNeu}>
            Übersprungene noch einmal
          </button>
        )}
        <button className="knopf" onClick={onZurueck} disabled={!kannZurueck}>
          Letzte Entscheidung rückgängig
        </button>
      </div>
    </div>
  );
}

/** Datum per Kalender oder Kurzform (fr, 15.1., +3, kw3). */
function DatumWahl({ heute: t, wert, onWahl }: { heute: string; wert: string | null; onWahl: (d: string) => void }) {
  const [text, setText] = useState('');
  const [datum, setDatum] = useState(wert ?? '');
  const erkannt = text.trim() ? erkenneDatum(text.trim(), t) : null;
  const ziel = erkannt ?? (datum || null);
  return (
    <div className="sichten-datum">
      <label>
        Kurzform
        <input
          value={text}
          autoFocus
          onChange={(e) => setText(e.target.value)}
          onKeyDown={(e) => e.key === 'Enter' && ziel && onWahl(ziel)}
          placeholder="z. B. fr, 15.1., +3, kw3"
          enterKeyHint="done"
          autoComplete="off"
        />
      </label>
      <label>
        oder im Kalender
        <input type="date" min={t} value={datum} onChange={(e) => setDatum(e.target.value)} />
      </label>
      <p className="leise" aria-live="polite">
        {text.trim() && !erkannt ? 'Nicht erkannt.' : ziel ? `Fällig ${datumText(ziel, t)} (${kurzDatum(ziel)})` : ''}
      </p>
      <button className="knopf primaer breit" disabled={!ziel} onClick={() => ziel && onWahl(ziel)}>
        Datum setzen
      </button>
    </div>
  );
}

/** Person suchen (ohne Runden); zeigt, wann nachgehakt wird. */
function PersonWahl({ personen, heute: t, onWahl, onZu }: { personen: Person[]; heute: string; onWahl: (p: Person) => void; onZu: () => void }) {
  const waehlbar = personen.filter((p) => p.aktiv && !istRunde(p));
  const finde = (text: string) => {
    const q = normal(text);
    return waehlbar
      .filter((p) => !q || normal(p.name).includes(q) || normal(p.kuerzel).includes(q) || normal(p.bereich).includes(q))
      .map((p) => ({
        key: p.id,
        inhalt: (
          <span className="sichten-person">
            <span>{p.name}</span>
            <span className="leise">
              {p.bereich ? `${p.bereich} · ` : ''}nachhaken {kurzDatum(nachhakDatum(t, p.nachhak_tage))}
            </span>
          </span>
        ),
        wahl: () => onWahl(p),
      }));
  };
  return <SuchAuswahl platzhalter="Name oder Kürzel" label="Person suchen" finde={finde} onZu={onZu} leerText="Keine passende Person." />;
}
