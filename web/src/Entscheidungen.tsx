// Entscheidungslog (#/entscheidungen): Entscheidungen mit Begründung, Beteiligten, Prüfdatum, Status
// und Folgeaufgaben (KONZEPT.md Abschnitt 21.1). Die Liste kommt vom Server (Inhalte dort verschlüsselt)
// und liegt hier in einem kleinen Zwischenspeicher, den Seite, „Heute“, Chef-Mappe und Kalender teilen.
// Suche und Filter laufen im Browser über den entschlüsselten Text; Export als Markdown und CSV.

import { createContext, useContext, useEffect, useMemo, useState, useSyncExternalStore, type ReactNode } from 'react';
import type { Aufgabe, Person, Rolle } from '../../shared/types.ts';
import { istRunde } from '../../shared/types.ts';
import { heute, plusTage } from '../../shared/dates.ts';
import { parseErfassung } from '../../shared/parse.ts';
import {
  deDatum,
  ENTSCHEIDUNG_STATUS,
  entscheidungenCsv,
  entscheidungenMarkdown,
  istZuPruefen,
  MAX_BETEILIGTE,
  passtZurSuche,
  plusMonate,
  quelleText,
  type Entscheidung,
  type EntscheidungDetail,
  type EntscheidungStatus,
} from '../../shared/entscheidungen.ts';
import { alleAufgaben, api, laden, melde, schliesseAb, useZustand, zustand } from './store.ts';
import { oeffneAufgabe } from './Aufgaben.tsx';
import { VorschauChips } from './Erfassung.tsx';
import { useFunktion } from './funktionen.tsx';
import { Abschnitt, frage, Icon, Leer, Sheet } from './ui.tsx';
import { navigiere } from './navigation.ts';
import './entscheidungen.css';

// ---------- Zwischenspeicher ----------

let liste: Entscheidung[] | null = null;
let fuer: string | null = null; // Benutzer, für den die Liste geladen ist
let laeuft: Promise<void> | null = null;
const hoerer = new Set<() => void>();
const melden = () => hoerer.forEach((h) => h());

/** Lädt alle Entscheidungen neu (Fehler, z. B. offline, lassen den Stand stehen). */
export function ladeEntscheidungen(): Promise<void> {
  laeuft ??= api<Entscheidung[]>('GET', '/api/entscheidungen')
    .then((l) => {
      liste = l;
      fuer = zustand().benutzer?.name ?? null;
      melden();
    })
    .catch(() => {})
    .finally(() => {
      laeuft = null;
    });
  return laeuft;
}

/** Alle Entscheidungen (neueste zuerst); null, solange sie laden. Lädt beim ersten Gebrauch. */
export function useEntscheidungen(): Entscheidung[] | null {
  const { benutzer } = useZustand();
  const l = useSyncExternalStore(
    (h) => {
      hoerer.add(h);
      return () => hoerer.delete(h);
    },
    () => liste,
  );
  const name = benutzer?.name ?? null;
  useEffect(() => {
    if (name && (liste === null || fuer !== name)) void ladeEntscheidungen();
  }, [name]);
  return fuer === name ? l : null;
}

// ---------- Aktionen ----------

async function tue<T>(f: () => Promise<T>, erfolg?: string): Promise<T | null> {
  try {
    const r = await f();
    await ladeEntscheidungen();
    if (erfolg) melde(erfolg);
    return r;
  } catch (err) {
    melde((err as Error).message, 'fehler');
    return null;
  }
}

/** Fragt nach dem nächsten Prüfdatum und bestätigt die Entscheidung. */
async function bestaetigen(e: Entscheidung): Promise<void> {
  const t = heute();
  const w = await frage<'3' | '6' | '12' | 'ohne'>('Entscheidung bestätigen', <p>„{e.text}“ gilt weiter. Wann wieder prüfen?</p>, [
    { wert: '3', label: 'In 3 Monaten', primaer: true },
    { wert: '6', label: 'In 6 Monaten' },
    { wert: '12', label: 'In 1 Jahr' },
    { wert: 'ohne', label: 'Nicht mehr prüfen' },
  ]);
  if (!w) return;
  const pruefen_am = w === 'ohne' ? null : plusMonate(t, Number(w));
  await tue(() => api('PATCH', `/api/entscheidungen/${e.id}`, { pruefen_am }), pruefen_am ? `Bestätigt, wieder prüfen am ${deDatum(pruefen_am)}` : 'Bestätigt, ohne Prüfdatum');
}

async function aufheben(e: Entscheidung): Promise<void> {
  const w = await frage('Entscheidung aufheben', <p>„{e.text}“ gilt nicht mehr. Sie bleibt im Log mit Status „aufgehoben“.</p>, [
    { wert: 'ja', label: 'Aufheben', primaer: true },
    { wert: 'nein', label: 'Abbrechen' },
  ]);
  if (w === 'ja') await tue(() => api('PATCH', `/api/entscheidungen/${e.id}`, { status: 'aufgehoben' }), 'Aufgehoben');
}

// ---------- Hilfen für die Anzeige ----------

const statusKlasse: Record<EntscheidungStatus, string> = { gueltig: 'ent-gueltig', aufgehoben: 'ent-aufgehoben', ersetzt: 'ent-ersetzt' };

/** Quelle ist eine vertrauliche Aufgabe und das Auge ist zu: Inhalt verdecken wie bei Aufgaben. */
function useVerdeckt(): (e: Entscheidung) => boolean {
  const { aufgaben, vertraulichZeigen } = useZustand();
  return (e) => !vertraulichZeigen && e.aufgabe_id != null && !!aufgaben.find((a) => a.id === e.aufgabe_id)?.vertraulich;
}

const personName = (personen: Person[], id: number | null) => (id == null ? '' : (personen.find((p) => p.id === id)?.name ?? ''));

function aufgabeTitel(a: Pick<Aufgabe, 'titel' | 'vertraulich'> | undefined, zeigen: boolean, id: number): string {
  if (!a) return `Aufgabe #${id}`;
  return a.vertraulich && !zeigen ? 'Vertrauliche Aufgabe' : a.titel;
}

function herunterladen(name: string, inhalt: string, typ: string): void {
  const url = URL.createObjectURL(new Blob([inhalt], { type: typ }));
  const a = document.createElement('a');
  a.href = url;
  a.download = name;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 2000);
}

// ---------- Formular ----------

export interface EntscheidungWerte {
  text: string;
  datum: string;
  entschieden_von: string;
  beteiligte: string;
  begruendung: string;
  pruefen_am: string;
  person_id: number | null;
}

const leer = (): EntscheidungWerte => ({ text: '', datum: heute(), entschieden_von: '', beteiligte: '', begruendung: '', pruefen_am: '', person_id: null });

const ausWerten = (w: EntscheidungWerte) => ({
  text: w.text.trim(),
  datum: w.datum || heute(),
  entschieden_von: w.entschieden_von.trim(),
  beteiligte: [
    ...new Set(
      w.beteiligte
        .split(/[,;\n]/)
        .map((x) => x.trim())
        .filter(Boolean),
    ),
  ].slice(0, MAX_BETEILIGTE),
  begruendung: w.begruendung.trim(),
  pruefen_am: w.pruefen_am || null,
  person_id: w.person_id,
});

const LETZTE_ROLLE = 'aufgaben-letzte-rolle';

/** Kurzschrift-Zeile für eine Folgeaufgabe; ohne Rolle im Text wird die gewählte vorangestellt. */
function mitRolle(text: string, rolle: Rolle | null): string {
  const { personen, rollen, termine } = zustand();
  const p = parseErfassung(text, personen, heute(), rollen, { termine });
  return p.rolle && !p.rolleGeschaetzt ? text.trim() : `${rolle ?? ''} ${text.trim()}`.trim();
}

/** Eingabe einer Folgeaufgabe in Kurzschrift mit Rollenwahl und Vorschau. */
function FolgeFeld({ onDazu, knopf = 'Dazu' }: { onDazu: (kurzschrift: string) => Promise<boolean> | boolean; knopf?: string }) {
  const { personen, rollen, termine } = useZustand();
  const [text, setText] = useState('');
  const [gewaehlt, setRolle] = useState<Rolle | null>(null);
  // Rollen kommen evtl. erst nach dem ersten Zeichnen: die Wahl erst hier auflösen
  const letzte = localStorage.getItem(LETZTE_ROLLE);
  const rolle =
    (gewaehlt && rollen.some((r) => r.code === gewaehlt) ? gewaehlt : null) ??
    (letzte && rollen.some((r) => r.code === letzte) ? letzte : null) ??
    rollen[0]?.code ??
    null;
  const [laeuft, setLaeuft] = useState(false);
  const p = useMemo(() => parseErfassung(text, personen, heute(), rollen, { termine }), [text, personen, rollen, termine]);
  const textRolle = p.rolle && !p.rolleGeschaetzt;
  const dazu = async () => {
    if (!p.titel || laeuft) return;
    setLaeuft(true);
    try {
      if (await onDazu(mitRolle(text, rolle))) setText('');
    } finally {
      setLaeuft(false);
    }
  };
  return (
    <div className="ent-folge-feld">
      <div className="erfassung-zeile">
        <Icon name="plus" />
        <input
          value={text}
          onChange={(e) => setText(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter') {
              e.preventDefault();
              void dazu();
            }
          }}
          placeholder=">Martina Richtlinie anpassen bis kw3"
          aria-label="Folgeaufgabe in Kurzschrift"
          enterKeyHint="done"
          autoComplete="off"
        />
        {!textRolle && (
          <select value={rolle ?? ''} onChange={(e) => setRolle(e.target.value)} aria-label="Rolle" className="ent-rolle">
            {rollen.map((r) => (
              <option key={r.code} value={r.code}>
                {r.code} {r.kurz}
              </option>
            ))}
          </select>
        )}
        <button type="button" className="knopf" onClick={() => void dazu()} disabled={!p.titel || laeuft}>
          {knopf}
        </button>
      </div>
      {text.trim() && (
        <div className="vorschau" aria-live="polite">
          <VorschauChips p={p} />
        </div>
      )}
    </div>
  );
}

/** Formular zum Anlegen, Bearbeiten und Ersetzen. folge: Folgeaufgaben gleich mit anlegen (nur beim Anlegen). */
export function EntscheidungFormular({
  start,
  knopf = 'Speichern',
  mitFolge = false,
  hinweis,
  onSpeichern,
  onAbbrechen,
}: {
  start?: Partial<EntscheidungWerte>;
  knopf?: string;
  mitFolge?: boolean;
  hinweis?: ReactNode;
  onSpeichern: (werte: ReturnType<typeof ausWerten>, folge: string[]) => Promise<boolean>;
  onAbbrechen?: () => void;
}) {
  const { personen } = useZustand();
  const [w, setW] = useState<EntscheidungWerte>(() => ({ ...leer(), ...start }));
  const [folge, setFolge] = useState<string[]>([]);
  const [laeuft, setLaeuft] = useState(false);
  const setze = (teil: Partial<EntscheidungWerte>) => setW((x) => ({ ...x, ...teil }));
  const t = heute();
  const auswahl = personen.filter((p) => p.aktiv || p.id === w.person_id).sort((a, b) => a.name.localeCompare(b.name, 'de'));
  const speichern = async () => {
    if (!w.text.trim() || laeuft) return;
    setLaeuft(true);
    try {
      await onSpeichern(ausWerten(w), folge);
    } finally {
      setLaeuft(false);
    }
  };
  return (
    <form
      className="formular ent-formular"
      onSubmit={(e) => {
        e.preventDefault();
        void speichern();
      }}
    >
      {hinweis && <p className="hinweis">{hinweis}</p>}
      <div className="feld">
        <label htmlFor="ent-text">Entscheidung</label>
        <textarea id="ent-text" rows={2} value={w.text} onChange={(e) => setze({ text: e.target.value })} placeholder="Was wurde entschieden?" maxLength={2000} required />
      </div>
      <div className="feld-reihe umbruch">
        <div className="feld">
          <label htmlFor="ent-datum">Datum</label>
          <input id="ent-datum" type="date" value={w.datum} onChange={(e) => setze({ datum: e.target.value })} />
        </div>
        <div className="feld">
          <label htmlFor="ent-von">Entschieden von</label>
          <input id="ent-von" value={w.entschieden_von} onChange={(e) => setze({ entschieden_von: e.target.value })} placeholder="z. B. Chef, Weekly, ich" maxLength={100} list="ent-namen" />
        </div>
      </div>
      <div className="feld">
        <label htmlFor="ent-person">Person oder Runde</label>
        <select id="ent-person" value={w.person_id ?? ''} onChange={(e) => setze({ person_id: e.target.value ? Number(e.target.value) : null })}>
          <option value="">ohne</option>
          {auswahl.map((p) => (
            <option key={p.id} value={p.id}>
              {istRunde(p) ? `${p.name} (Runde)` : p.name}
            </option>
          ))}
        </select>
      </div>
      <div className="feld">
        <label htmlFor="ent-beteiligte">Beteiligte (mit Komma getrennt)</label>
        <input id="ent-beteiligte" value={w.beteiligte} onChange={(e) => setze({ beteiligte: e.target.value })} placeholder="Max Muster, Martina Muster" list="ent-namen" />
        <datalist id="ent-namen">
          {auswahl.map((p) => (
            <option key={p.id} value={p.name} />
          ))}
        </datalist>
      </div>
      <div className="feld">
        <label htmlFor="ent-begruendung">Begründung</label>
        <textarea id="ent-begruendung" rows={3} value={w.begruendung} onChange={(e) => setze({ begruendung: e.target.value })} placeholder="Warum so?" maxLength={5000} />
      </div>
      <div className="feld">
        <label htmlFor="ent-pruefen">Prüfdatum (optional)</label>
        <div className="ent-pruefen">
          <input id="ent-pruefen" type="date" value={w.pruefen_am} min={t} onChange={(e) => setze({ pruefen_am: e.target.value })} />
          <div className="chips" role="group" aria-label="Prüfdatum schnell wählen">
            {(
              [
                [3, '+3 Monate'],
                [6, '+6 Monate'],
                [12, '+1 Jahr'],
              ] as const
            ).map(([n, label]) => {
              const d = plusMonate(w.datum && w.datum > t ? w.datum : t, n);
              return (
                <button key={n} type="button" className={`chip-wahl ${w.pruefen_am === d ? 'an' : ''}`} aria-pressed={w.pruefen_am === d} onClick={() => setze({ pruefen_am: d })}>
                  {label}
                </button>
              );
            })}
            {w.pruefen_am && (
              <button type="button" className="chip-wahl" onClick={() => setze({ pruefen_am: '' })}>
                keins
              </button>
            )}
          </div>
        </div>
      </div>
      {mitFolge && (
        <div className="feld">
          <label>Folgeaufgaben (Kurzschrift wie in der Schnellerfassung)</label>
          {folge.length > 0 && (
            <ul className="ent-folge-entwurf">
              {folge.map((f, i) => (
                <li key={i}>
                  <span>{f}</span>
                  <button type="button" className="icon-knopf" aria-label="Entfernen" onClick={() => setFolge((x) => x.filter((_, j) => j !== i))}>
                    <Icon name="x" gross={14} />
                  </button>
                </li>
              ))}
            </ul>
          )}
          <FolgeFeld
            onDazu={(k) => {
              setFolge((x) => [...x, k]);
              return true;
            }}
          />
        </div>
      )}
      <div className="knopf-gruppe umbruch">
        <button className="knopf primaer" type="submit" disabled={!w.text.trim() || laeuft}>
          {knopf}
        </button>
        {onAbbrechen && (
          <button type="button" className="knopf text" onClick={onAbbrechen}>
            Abbrechen
          </button>
        )}
      </div>
    </form>
  );
}

/** Neue Entscheidung anlegen (POST); Folgeaufgaben in einem Rutsch, danach Aufgaben neu laden. */
async function anlegen(werte: ReturnType<typeof ausWerten>, folge: string[], extra: Record<string, unknown> = {}): Promise<EntscheidungDetail | null> {
  const r = await tue(() => api<EntscheidungDetail>('POST', '/api/entscheidungen', { ...werte, ...extra, ...(folge.length ? { folgeaufgaben: folge } : {}) }), 'Entscheidung festgehalten');
  if (r && folge.length) void laden().catch(() => {});
  return r;
}

/** Sheet „Ersetzen“: neue Entscheidung, die alte wird „ersetzt“. */
function ErsetzenSheet({ e, onZu }: { e: Entscheidung | null; onZu: () => void }) {
  return (
    <Sheet offen={!!e} onZu={onZu} titel="Entscheidung ersetzen">
      {e && (
        <EntscheidungFormular
          start={{ text: e.text, entschieden_von: e.entschieden_von, beteiligte: e.beteiligte.join(', '), person_id: e.person_id }}
          hinweis={<>Die neue Entscheidung ersetzt „{e.text}“. Die alte bleibt im Log mit Verweis.</>}
          knopf="Ersetzen"
          onSpeichern={async (w) => {
            const r = await tue(() => api<{ neu: EntscheidungDetail }>('POST', `/api/entscheidungen/${e.id}/ersetzen`, w), 'Ersetzt');
            if (r) onZu();
            return !!r;
          }}
          onAbbrechen={onZu}
        />
      )}
    </Sheet>
  );
}

// ---------- Seite ----------

type Zeitraum = 'alle' | '30' | '90' | '365' | 'jahr';
const ZEITRAUM: Record<Zeitraum, string> = { alle: 'Gesamter Zeitraum', '30': 'Letzte 30 Tage', '90': 'Letzte 3 Monate', '365': 'Letzte 12 Monate', jahr: 'Dieses Jahr' };

function abDatum(z: Zeitraum, t: string): string | null {
  if (z === 'alle') return null;
  if (z === 'jahr') return `${t.slice(0, 4)}-01-01`;
  return plusTage(t, -Number(z));
}

/** Seite „Entscheidungen“ mit Suche, Filter und Export. */
export function EntscheidungenSeite({ id }: { id?: number }) {
  const { personen, aufgaben, vertraulichZeigen } = useZustand();
  const alle = useEntscheidungen();
  const verdeckt = useVerdeckt();
  const [suche, setSuche] = useState('');
  const [status, setStatus] = useState<EntscheidungStatus | 'alle'>('alle');
  const [person, setPerson] = useState<number | null>(null);
  const [zeitraum, setZeitraum] = useState<Zeitraum>('alle');
  const [nurPruefen, setNurPruefen] = useState(false);
  const [neu, setNeu] = useState(false);
  const [ersetzen, setErsetzen] = useState<Entscheidung | null>(null);
  const t = heute();

  const gefiltert = useMemo(() => {
    const ab = abDatum(zeitraum, t);
    const gewaehlt = personen.find((p) => p.id === person);
    // eine Person findet auch Entscheidungen ihrer Runden, eine Runde die ihrer Mitglieder nicht
    const runden = gewaehlt && !istRunde(gewaehlt) ? personen.filter((p) => istRunde(p) && (p.mitglieder ?? []).includes(gewaehlt.id)).map((p) => p.id) : [];
    return (alle ?? []).filter(
      (e) =>
        (status === 'alle' || e.status === status) &&
        (person == null || e.person_id === person || (e.person_id != null && runden.includes(e.person_id))) &&
        (!ab || e.datum >= ab) &&
        (!nurPruefen || istZuPruefen(e, t)) &&
        (!suche.trim() || (!verdeckt(e) && passtZurSuche(e, suche, personName(personen, e.person_id)))),
    );
  }, [alle, status, person, zeitraum, nurPruefen, suche, personen, t, verdeckt]);

  const anzahlPruefen = (alle ?? []).filter((e) => istZuPruefen(e, t)).length;
  const auswahl = personen.filter((p) => p.aktiv || (alle ?? []).some((e) => e.person_id === p.id)).sort((a, b) => a.name.localeCompare(b.name, 'de'));
  const filterAn = status !== 'alle' || person != null || zeitraum !== 'alle' || nurPruefen || !!suche.trim();

  const exportieren = async (art: 'md' | 'csv') => {
    // Titel aller Folgeaufgaben, auch erledigter; vertrauliche bleiben verdeckt, solange das Auge zu ist
    let nachId = new Map(aufgaben.map((a) => [a.id, a]));
    if (gefiltert.some((e) => e.aufgaben.some((x) => !nachId.has(x)))) {
      try {
        nachId = new Map((await alleAufgaben()).map((a) => [a.id, a]));
      } catch {
        /* offline: dann mit dem, was da ist */
      }
    }
    const daten = gefiltert.map((e) => (verdeckt(e) ? { ...e, text: 'Vertraulich', begruendung: '', beteiligte: [], entschieden_von: '' } : e));
    const kx = { personName: (pid: number | null) => personName(personen, pid), aufgabeTitel: (aid: number) => aufgabeTitel(nachId.get(aid), vertraulichZeigen, aid) };
    if (art === 'md') herunterladen(`entscheidungen-${t}.md`, entscheidungenMarkdown(daten, kx, t), 'text/markdown;charset=utf-8');
    else herunterladen(`entscheidungen-${t}.csv`, entscheidungenCsv(daten, kx), 'text/csv;charset=utf-8');
  };

  const offen = id != null ? (alle ?? []).find((e) => e.id === id) : undefined;

  return (
    <div className="ansicht ent-seite">
      <header className="ansicht-kopf">
        <div>
          <h1>Entscheidungen</h1>
          <p className="leise">Wer wann was entschieden hat, mit Begründung und Prüfdatum.</p>
        </div>
        <button className="knopf primaer" onClick={() => setNeu(true)}>
          <Icon name="plus" gross={16} /> Entscheidung
        </button>
      </header>

      <div className="suchfeld">
        <Icon name="lupe" gross={18} />
        <input type="search" value={suche} onChange={(e) => setSuche(e.target.value)} placeholder="Suchen in Text, Begründung, Beteiligten …" aria-label="Entscheidungen durchsuchen" />
      </div>
      <div className="ent-filter">
        <div className="segmente" role="group" aria-label="Status">
          {(['alle', 'gueltig', 'aufgehoben', 'ersetzt'] as const).map((s) => (
            <button key={s} className={`segment ${status === s ? 'an' : ''}`} aria-pressed={status === s} onClick={() => setStatus(s)}>
              {s === 'alle' ? 'Alle' : ENTSCHEIDUNG_STATUS[s]}
            </button>
          ))}
        </div>
        <select aria-label="Person oder Runde" value={person ?? ''} onChange={(e) => setPerson(e.target.value ? Number(e.target.value) : null)}>
          <option value="">Alle Personen und Runden</option>
          {auswahl.map((p) => (
            <option key={p.id} value={p.id}>
              {istRunde(p) ? `${p.name} (Runde)` : p.name}
            </option>
          ))}
        </select>
        <select aria-label="Zeitraum" value={zeitraum} onChange={(e) => setZeitraum(e.target.value as Zeitraum)}>
          {(Object.keys(ZEITRAUM) as Zeitraum[]).map((z) => (
            <option key={z} value={z}>
              {ZEITRAUM[z]}
            </option>
          ))}
        </select>
        <button className={`chip-wahl ${nurPruefen ? 'an' : ''}`} aria-pressed={nurPruefen} onClick={() => setNurPruefen((x) => !x)}>
          zu prüfen{anzahlPruefen ? ` (${anzahlPruefen})` : ''}
        </button>
        {filterAn && (
          <button
            className="knopf text klein"
            onClick={() => {
              setSuche('');
              setStatus('alle');
              setPerson(null);
              setZeitraum('alle');
              setNurPruefen(false);
            }}
          >
            Zurücksetzen
          </button>
        )}
      </div>

      <Abschnitt titel={filterAn ? 'Treffer' : 'Alle Entscheidungen'} anzahl={alle ? gefiltert.length : undefined}>
        {alle === null ? (
          <Leer>Lädt …</Leer>
        ) : gefiltert.length ? (
          <ul className="liste ent-liste">
            {gefiltert.map((e) => (
              <EntscheidungZeile key={e.id} e={e} />
            ))}
          </ul>
        ) : (
          <Leer>{alle.length ? 'Keine Entscheidung passt zum Filter.' : 'Noch keine Entscheidungen. Festhalten geht hier, im Gesprächsmodus oder in der Chef-Mappe.'}</Leer>
        )}
        {gefiltert.length > 0 && (
          <div className="knopf-gruppe umbruch ent-export">
            <button className="knopf klein" onClick={() => void exportieren('md')}>
              <Icon name="herunter" gross={14} /> Markdown
            </button>
            <button className="knopf klein" onClick={() => void exportieren('csv')}>
              <Icon name="herunter" gross={14} /> CSV
            </button>
            {filterAn && <span className="leise klein-text">exportiert die {gefiltert.length} Treffer</span>}
          </div>
        )}
      </Abschnitt>

      <Sheet offen={neu} onZu={() => setNeu(false)} titel="Entscheidung festhalten" breit>
        <EntscheidungFormular
          mitFolge
          onSpeichern={async (w, folge) => {
            const r = await anlegen(w, folge);
            if (r) setNeu(false);
            return !!r;
          }}
          onAbbrechen={() => setNeu(false)}
        />
      </Sheet>

      <Sheet offen={id != null && !ersetzen} onZu={() => navigiere('/entscheidungen')} titel="Entscheidung" breit>
        {id != null && (offen ? <EntscheidungDetailAnsicht e={offen} onErsetzen={() => setErsetzen(offen)} /> : <Leer>{alle === null ? 'Lädt …' : 'Diese Entscheidung gibt es nicht (mehr).'}</Leer>)}
      </Sheet>
      <ErsetzenSheet e={ersetzen} onZu={() => setErsetzen(null)} />
    </div>
  );
}

function EntscheidungZeile({ e }: { e: Entscheidung }) {
  const { personen } = useZustand();
  const verdeckt = useVerdeckt()(e);
  const t = heute();
  const pruefen = istZuPruefen(e, t);
  const p = personName(personen, e.person_id);
  return (
    <li className={`zeile ent-zeile ${statusKlasse[e.status]}`}>
      <button className="zeile-text" onClick={() => navigiere(`/entscheidungen/${e.id}`)}>
        <span className="zeile-titel">
          {verdeckt ? (
            <>
              <Icon name="schloss" gross={14} /> Vertraulich
            </>
          ) : (
            e.text
          )}
        </span>
        <span className="zeile-meta">
          <span className="chip chip-leise">{deDatum(e.datum)}</span>
          {e.status !== 'gueltig' && <span className={`chip ent-status ${statusKlasse[e.status]}`}>{ENTSCHEIDUNG_STATUS[e.status]}</span>}
          {p && <span className="chip chip-leise">{p}</span>}
          {!verdeckt && e.entschieden_von && <span className="chip chip-leise">von {e.entschieden_von}</span>}
          {e.pruefen_am && e.status === 'gueltig' && <span className={`chip ${pruefen ? 'chip-warn' : 'chip-leise'}`}>prüfen {deDatum(e.pruefen_am)}</span>}
          {e.aufgaben.length > 0 && (
            <span className="chip chip-leise">
              {e.aufgaben.length} {e.aufgaben.length === 1 ? 'Folgeaufgabe' : 'Folgeaufgaben'}
            </span>
          )}
        </span>
      </button>
    </li>
  );
}

function EntscheidungDetailAnsicht({ e, onErsetzen }: { e: Entscheidung; onErsetzen: () => void }) {
  const { personen, aufgaben, vertraulichZeigen } = useZustand();
  const alle = useEntscheidungen() ?? [];
  const verdeckt = useVerdeckt()(e);
  const [bearbeiten, setBearbeiten] = useState(false);
  const [detail, setDetail] = useState<EntscheidungDetail | null>(null);
  const t = heute();

  // Folgeaufgaben mit Titel und Status vom Server (auch erledigte, die nicht im Speicher liegen)
  useEffect(() => {
    let aktiv = true;
    api<EntscheidungDetail>('GET', `/api/entscheidungen/${e.id}`)
      .then((d) => aktiv && setDetail(d))
      .catch(() => {});
    return () => {
      aktiv = false;
    };
  }, [e.id, e.updated_at]);

  const p = personen.find((x) => x.id === e.person_id);
  const quelle = quelleText(e);
  const ref = (id: number) => alle.find((x) => x.id === id);
  const folgen = e.aufgaben.map((id) => {
    const a = aufgaben.find((x) => x.id === id) ?? detail?.folgeaufgaben.find((x) => x.id === id);
    return { id, titel: aufgabeTitel(a, vertraulichZeigen, id), status: a?.status ?? '' };
  });

  if (bearbeiten)
    return (
      <EntscheidungFormular
        start={{ text: e.text, datum: e.datum, entschieden_von: e.entschieden_von, beteiligte: e.beteiligte.join(', '), begruendung: e.begruendung, pruefen_am: e.pruefen_am ?? '', person_id: e.person_id }}
        onSpeichern={async (w) => {
          const r = await tue(() => api('PATCH', `/api/entscheidungen/${e.id}`, w), 'Gespeichert');
          if (r) setBearbeiten(false);
          return !!r;
        }}
        onAbbrechen={() => setBearbeiten(false)}
      />
    );

  return (
    <div className="ent-detail">
      <p className="ent-detail-text">
        {verdeckt ? (
          <>
            <Icon name="schloss" gross={14} /> Vertraulich (Auge in der Navigation öffnet es)
          </>
        ) : (
          e.text
        )}
      </p>
      <dl className="ent-daten">
        <dt>Datum</dt>
        <dd>{deDatum(e.datum)}</dd>
        <dt>Status</dt>
        <dd>
          <span className={`chip ent-status ${statusKlasse[e.status]}`}>{ENTSCHEIDUNG_STATUS[e.status]}</span>
          {e.ersetzt_durch && (
            <>
              {' '}
              durch{' '}
              <a href={`#/entscheidungen/${e.ersetzt_durch}`}>{ref(e.ersetzt_durch) ? `„${ref(e.ersetzt_durch)!.text}“` : `#${e.ersetzt_durch}`}</a>
            </>
          )}
        </dd>
        {e.ersetzt.length > 0 && (
          <>
            <dt>Ersetzt</dt>
            <dd>
              {e.ersetzt.map((x, i) => (
                <span key={x}>
                  {i > 0 && ', '}
                  <a href={`#/entscheidungen/${x}`}>{ref(x) ? `„${ref(x)!.text}“ vom ${deDatum(ref(x)!.datum)}` : `#${x}`}</a>
                </span>
              ))}
            </dd>
          </>
        )}
        {!verdeckt && e.entschieden_von && (
          <>
            <dt>Entschieden von</dt>
            <dd>{e.entschieden_von}</dd>
          </>
        )}
        {!verdeckt && e.beteiligte.length > 0 && (
          <>
            <dt>Beteiligte</dt>
            <dd>{e.beteiligte.join(', ')}</dd>
          </>
        )}
        {p && (
          <>
            <dt>{istRunde(p) ? 'Runde' : 'Person'}</dt>
            <dd>
              <a href={`#/personen/${p.id}`}>{p.name}</a>
            </dd>
          </>
        )}
        <dt>Quelle</dt>
        <dd>
          {e.aufgabe_id != null ? (
            <button className="knopf text klein" onClick={() => oeffneAufgabe(e.aufgabe_id!)}>
              {quelle}: {aufgabeTitel(aufgaben.find((a) => a.id === e.aufgabe_id), vertraulichZeigen, e.aufgabe_id)}
            </button>
          ) : (
            quelle
          )}
        </dd>
        {!verdeckt && e.begruendung && (
          <>
            <dt>Begründung</dt>
            <dd className="ent-begruendung">{e.begruendung}</dd>
          </>
        )}
        <dt>Prüfdatum</dt>
        <dd>{e.pruefen_am ? <span className={istZuPruefen(e, t) ? 'ent-faellig' : ''}>{deDatum(e.pruefen_am)}</span> : 'keins'}</dd>
      </dl>

      <div className="knopf-gruppe umbruch ent-aktionen">
        {e.status === 'gueltig' && (
          <button className="knopf primaer klein" onClick={() => void bestaetigen(e)}>
            <Icon name="check" gross={14} /> Bestätigen
          </button>
        )}
        <button className="knopf klein" onClick={() => setBearbeiten(true)} disabled={verdeckt}>
          <Icon name="stift" gross={14} /> Bearbeiten
        </button>
        {e.status === 'gueltig' && (
          <button className="knopf klein" onClick={() => void aufheben(e)}>
            Aufheben
          </button>
        )}
        {e.status !== 'ersetzt' && (
          <button className="knopf klein" onClick={onErsetzen} disabled={verdeckt}>
            Ersetzen
          </button>
        )}
        {e.status === 'aufgehoben' && (
          <button className="knopf klein" onClick={() => void tue(() => api('PATCH', `/api/entscheidungen/${e.id}`, { status: 'gueltig' }), 'Wieder gültig')}>
            Wieder gültig
          </button>
        )}
        <button
          className="knopf text klein"
          onClick={async () => {
            const w = await frage('Entscheidung löschen', <p>Die Entscheidung wird endgültig gelöscht. Folgeaufgaben bleiben. Lieber aufheben, wenn sie nur nicht mehr gilt.</p>, [
              { wert: 'loeschen', label: 'Löschen', primaer: true },
              { wert: 'nein', label: 'Abbrechen' },
            ]);
            if (w !== 'loeschen') return;
            if ((await tue(() => api('DELETE', `/api/entscheidungen/${e.id}`), 'Gelöscht')) !== null) navigiere('/entscheidungen');
          }}
        >
          <Icon name="papierkorb" gross={14} /> Löschen
        </button>
      </div>

      <h4 className="gruppen-titel">
        Folgeaufgaben <span className="zaehler">{folgen.length}</span>
      </h4>
      {folgen.length > 0 && (
        <ul className="liste ent-folgen">
          {folgen.map((f) => (
            <li key={f.id} className={`zeile ${f.status === 'erledigt' || f.status === 'verworfen' ? 'zeile-erledigt' : ''}`}>
              <button className="zeile-text" onClick={() => oeffneAufgabe(f.id)}>
                <span className="zeile-titel">{f.titel}</span>
                {f.status && <span className="zeile-meta">{f.status}</span>}
              </button>
              <button
                className="icon-knopf"
                aria-label="Verknüpfung lösen"
                title="Verknüpfung lösen (die Aufgabe bleibt)"
                onClick={() => void tue(() => api('DELETE', `/api/entscheidungen/${e.id}/aufgaben/${f.id}`))}
              >
                <Icon name="x" gross={14} />
              </button>
            </li>
          ))}
        </ul>
      )}
      {!verdeckt && (
        <FolgeFeld
          knopf="Anlegen"
          onDazu={async (kurz) => {
            const r = await tue(() => api('POST', `/api/entscheidungen/${e.id}/aufgaben`, { kurzschrift: kurz }), 'Folgeaufgabe angelegt');
            if (r) void laden().catch(() => {});
            return !!r;
          }}
        />
      )}
    </div>
  );
}

// ---------- Heute ----------

/** Abschnitt auf „Heute“: Entscheidungen, deren Prüfdatum erreicht ist. Nichts, wenn keine. */
export function HeuteEntscheidungen() {
  const alle = useEntscheidungen();
  const verdeckt = useVerdeckt();
  const { personen } = useZustand();
  const [ersetzen, setErsetzen] = useState<Entscheidung | null>(null);
  // beim Öffnen von „Heute“ frisch laden (das Prüfdatum kann seit gestern erreicht sein)
  useEffect(() => {
    void ladeEntscheidungen();
  }, []);
  const t = heute();
  const faellig = (alle ?? []).filter((e) => istZuPruefen(e, t)).sort((a, b) => (a.pruefen_am ?? '').localeCompare(b.pruefen_am ?? '') || a.id - b.id);
  if (!faellig.length && !ersetzen) return null;
  return (
    <Abschnitt titel="Entscheidungen prüfen" anzahl={faellig.length}>
      {faellig.map((e) => {
        const p = personName(personen, e.person_id);
        return (
          <div key={e.id} className="termin-karte ent-karte">
            <button className="ent-karte-text" onClick={() => navigiere(`/entscheidungen/${e.id}`)}>
              <strong>{verdeckt(e) ? 'Vertraulich' : e.text}</strong>
              <span className="leise">
                {deDatum(e.datum)}
                {p ? ` · ${p}` : ''}
                {e.pruefen_am && e.pruefen_am < t ? ` · fällig seit ${deDatum(e.pruefen_am)}` : ''}
              </span>
            </button>
            <div className="knopf-gruppe">
              <button className="knopf klein primaer" onClick={() => void bestaetigen(e)}>
                Bestätigen
              </button>
              <button className="knopf klein" onClick={() => void aufheben(e)}>
                Aufheben
              </button>
              <button className="knopf klein" onClick={() => setErsetzen(e)} disabled={verdeckt(e)}>
                Ersetzen
              </button>
            </div>
          </div>
        );
      })}
      <ErsetzenSheet e={ersetzen} onZu={() => setErsetzen(null)} />
    </Abschnitt>
  );
}

// ---------- Chef-Mappe ----------

/** Knopf „Entscheidung festhalten“ an einem Thema „Entscheiden lassen“: legt sie an und schließt das Thema. */
export function EntscheidungFesthalten({ a, chef }: { a: Aufgabe; chef: Person }) {
  const [offen, setOffen] = useState(false);
  const { vertraulichZeigen } = useZustand();
  const titel = a.vertraulich && !vertraulichZeigen ? '' : a.titel;
  return (
    <>
      <button className="knopf klein ent-festhalten" onClick={() => setOffen(true)} title={`Entscheidung zu „${titel || 'Vertrauliches Thema'}“ festhalten und das Thema schließen`}>
        <Icon name="entscheidung" gross={14} /> Entscheidung festhalten
      </button>
      <Sheet offen={offen} onZu={() => setOffen(false)} titel="Entscheidung festhalten" breit>
        <EntscheidungFormular
          start={{ text: titel, entschieden_von: chef.name, person_id: chef.id }}
          hinweis={<>Speichern hält die Entscheidung fest und hakt das Thema ab.</>}
          mitFolge
          onSpeichern={async (w, folge) => {
            const r = await anlegen(w, folge, { aufgabe_id: a.id });
            if (!r) return false;
            setOffen(false);
            await schliesseAb(a, 'erledigt');
            return true;
          }}
          onAbbrechen={() => setOffen(false)}
        />
      </Sheet>
    </>
  );
}

/** Unter der Gruppe „Entscheiden lassen“ der Chef-Mappe: je Thema „Entscheidung festhalten“. Nur mit eingeschalteter Funktion. */
export function MappeEntscheidungen({ themen, person }: { themen: Aufgabe[]; person: Person }) {
  const an = useFunktion('entscheidungen');
  const { vertraulichZeigen } = useZustand();
  if (!an || !themen.length) return null;
  if (themen.length === 1) return <EntscheidungFesthalten a={themen[0]} chef={person} />;
  return (
    <div className="mappe-entscheiden">
      {themen.map((a) => (
        <div key={a.id} className="mappe-entscheiden-zeile">
          <span className="leise">{a.vertraulich && !vertraulichZeigen ? 'Vertrauliches Thema' : a.titel}</span>
          <EntscheidungFesthalten a={a} chef={person} />
        </div>
      ))}
    </div>
  );
}

// ---------- Kalender ----------

/** Gültige Entscheidungen je Prüfdatum; leer, wenn die Funktion aus ist. */
const KalKontext = createContext<(tag: string) => Entscheidung[]>(() => []);

export function EntscheidungenKalender({ children }: { children: ReactNode }) {
  const an = useFunktion('entscheidungen');
  return an ? <KalenderDaten>{children}</KalenderDaten> : <>{children}</>;
}

function KalenderDaten({ children }: { children: ReactNode }) {
  const alle = useEntscheidungen();
  const nachTag = useMemo(() => {
    const m = new Map<string, Entscheidung[]>();
    for (const e of alle ?? []) if (e.status === 'gueltig' && e.pruefen_am) m.set(e.pruefen_am, [...(m.get(e.pruefen_am) ?? []), e]);
    return m;
  }, [alle]);
  const von = useMemo(() => (tag: string) => nachTag.get(tag) ?? [], [nachTag]);
  return <KalKontext.Provider value={von}>{children}</KalKontext.Provider>;
}

/** Entscheidungen mit Prüfdatum an diesem Tag. */
export const useKalEntscheidungen = (tag: string) => useContext(KalKontext)(tag);
/** Für Ansichten, die viele Tage abfragen (Agenda, Monat). */
export const useKalEntscheidungenVon = () => useContext(KalKontext);

/** Chips im Monat und in der Woche (nicht ziehbar; Antippen öffnet die Entscheidung). */
export function KalEntscheidungChips({ tag, lang = false }: { tag: string; lang?: boolean }) {
  const liste = useKalEntscheidungen(tag);
  const verdeckt = useVerdeckt();
  return (
    <>
      {liste.map((e) => {
        const text = `Prüfen: ${verdeckt(e) ? 'Vertraulich' : e.text}`;
        return (
          <button
            key={e.id}
            type="button"
            className={`kal-chip kal-entscheidung ${lang ? 'kal-chip-lang' : ''}`}
            title={`${text} · Entscheidung`}
            aria-label={`Entscheidung prüfen: ${verdeckt(e) ? 'Vertraulich' : e.text}`}
            onClick={(ev) => {
              ev.stopPropagation();
              navigiere(`/entscheidungen/${e.id}`);
            }}
          >
            <Icon name="entscheidung" gross={11} />
            <span>{text}</span>
          </button>
        );
      })}
    </>
  );
}

/** Punkt im kompakten Monat (iPhone). */
export function KalEntscheidungPunkt({ tag }: { tag: string }) {
  return useKalEntscheidungen(tag).length ? <i className="kal-punkt kal-entscheidung" /> : null;
}

/** Liste für Tagesabschnitt und Tages-Sheet. */
export function KalEntscheidungListe({ tag }: { tag: string }) {
  const liste = useKalEntscheidungen(tag);
  const verdeckt = useVerdeckt();
  if (!liste.length) return null;
  return (
    <ul className="liste kal-liste kal-regel-liste" onClick={(ev) => ev.stopPropagation()}>
      {liste.map((e) => (
        <li key={e.id} className="zeile kal-zeile kal-regel-zeile">
          <button className="zeile-text" onClick={() => navigiere(`/entscheidungen/${e.id}`)}>
            <span className="zeile-titel">
              <Icon name="entscheidung" gross={14} /> {verdeckt(e) ? 'Vertraulich' : e.text}
            </span>
            <span className="zeile-meta">
              <span className="chip kal-art-chip kal-art-entscheidung">Entscheidung prüfen</span>
            </span>
          </button>
        </li>
      ))}
    </ul>
  );
}
