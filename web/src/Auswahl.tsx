// Mehrfachauswahl mit Sammelaktionen: Auswahlzustand, Knopf „Auswählen“, Auswahlkästchen in der Zeile
// und die Leiste unten mit den Aktionen. Der Server ändert alle ausgewählten Aufgaben in einer
// Transaktion (POST /api/aufgaben/sammel, server/sammel.ts); „Rückgängig“ schickt den vorherigen Stand zurück.
//
// Der Zustand gilt für die ganze App: „Auswählen“ (oder langes Drücken auf eine Zeile) schaltet alle
// Listen der Ansicht in den Auswahlmodus. Wechsel der Ansicht, Escape oder „Fertig“ beenden ihn.

import { useEffect, useId, useState, useSyncExternalStore, type PointerEvent as ReactPointerEvent, type MouseEvent as ReactMouseEvent } from 'react';
import type { Aufgabe } from '../../shared/types.ts';
import type { VorhabenDetail, VorhabenKurz } from '../../shared/vorhaben.ts';
import { heute, plusTage } from '../../shared/dates.ts';
import { MAX_SAMMEL, MAX_TOP3, naechsterMontag, plusMonate, type SammelAktion, type SammelAnfrage, type SammelErgebnis, type SammelWerte } from '../../shared/sammel.ts';
import { api, laden, melde, schliesseMeldung, useZustand, zustand } from './store.ts';
import { useFunktion } from './funktionen.tsx';
import { usePfad } from './navigation.ts';
import { frage, Icon, Sheet, rolleKurz, rollenCodes, rolleStil } from './ui.tsx';
import './auswahl.css';

// ---------- Zustand ----------

interface Stand {
  an: boolean;
  ids: ReadonlySet<number>;
}

let stand: Stand = { an: false, ids: new Set() };
const hoerer = new Set<() => void>();
const setze = (s: Stand) => {
  stand = s;
  hoerer.forEach((h) => h());
};
const abo = (h: () => void) => {
  hoerer.add(h);
  return () => void hoerer.delete(h);
};

/** Sichtbare Listen melden ihre Aufgaben an (für „Alle“); eigene Hörer, damit Zeilen nicht neu zeichnen. */
const listen = new Map<string, number[]>();
let sichtbarStand: number[] = [];
const sichtbarHoerer = new Set<() => void>();
function sichtbarNeu(): void {
  sichtbarStand = [...new Set([...listen.values()].flat())];
  sichtbarHoerer.forEach((h) => h());
}

export function useAuswahl(): Stand {
  return useSyncExternalStore(abo, () => stand);
}

export function auswahlStarten(id?: number): void {
  setze({ an: true, ids: id != null ? new Set([...stand.ids, id]) : stand.ids });
}

export function auswahlBeenden(): void {
  if (stand.an || stand.ids.size) setze({ an: false, ids: new Set() });
}

export function auswahlUmschalten(id: number): void {
  const ids = new Set(stand.ids);
  if (ids.has(id)) ids.delete(id);
  else if (ids.size >= MAX_SAMMEL) {
    melde(`Höchstens ${MAX_SAMMEL} Aufgaben auf einmal.`, 'fehler');
    return;
  } else ids.add(id);
  setze({ ...stand, ids });
}

const setzeIds = (ids: number[]) => setze({ ...stand, ids: new Set(ids) });

/** Liste meldet ihre (nicht im Detail gezeigten) Aufgaben für „Alle“ an. */
export function useAuswahlListe(aufgaben: Aufgabe[], aus = false): void {
  const key = useId();
  const ids = aus ? '' : aufgaben.map((a) => a.id).join(',');
  useEffect(() => {
    if (!ids) return;
    listen.set(key, ids.split(',').map(Number));
    sichtbarNeu();
    return () => {
      listen.delete(key);
      sichtbarNeu();
    };
  }, [key, ids]);
}

// ---------- Langes Drücken auf eine Zeile ----------

let druckTimer: ReturnType<typeof setTimeout> | undefined;
let druckStart: { x: number; y: number } | null = null;
/** Nach langem Drücken den folgenden Klick schlucken (sonst würde die Auswahl gleich wieder umgeschaltet). */
let klickSchlucken = false;

/** Ereignisse für den Zeilentext: langes Drücken (0,5 s) startet die Auswahl mit dieser Aufgabe. */
export function langDruck(id: number) {
  const abbrechen = () => {
    clearTimeout(druckTimer);
    druckStart = null;
  };
  return {
    onPointerDown: (e: ReactPointerEvent) => {
      if (e.button !== 0) return;
      druckStart = { x: e.clientX, y: e.clientY };
      clearTimeout(druckTimer);
      druckTimer = setTimeout(() => {
        druckStart = null;
        klickSchlucken = true;
        if (stand.an) auswahlUmschalten(id);
        else auswahlStarten(id);
        navigator.vibrate?.(15);
      }, 500);
    },
    onPointerMove: (e: ReactPointerEvent) => {
      if (druckStart && Math.hypot(e.clientX - druckStart.x, e.clientY - druckStart.y) > 10) abbrechen();
    },
    onPointerUp: abbrechen,
    onPointerLeave: abbrechen,
    onPointerCancel: abbrechen,
    onClickCapture: (e: ReactMouseEvent) => {
      if (!klickSchlucken) return;
      klickSchlucken = false;
      e.preventDefault();
      e.stopPropagation();
    },
    onContextMenu: (e: ReactMouseEvent) => {
      // langes Drücken auf dem Handy öffnet sonst das Kontextmenü
      if (klickSchlucken || druckStart) e.preventDefault();
    },
  };
}

// ---------- Bausteine für Zeile und Ansichten ----------

/** Auswahlkästchen statt des Erledigt-Kreises. */
export function AuswahlHaken({ a, gewaehlt }: { a: Aufgabe; gewaehlt: boolean }) {
  return (
    <button
      className={`auswahl-haken ${gewaehlt ? 'an' : ''}`}
      role="checkbox"
      aria-checked={gewaehlt}
      aria-label={gewaehlt ? 'Abwählen' : 'Auswählen'}
      onClick={() => auswahlUmschalten(a.id)}
    >
      <Icon name="check" gross={14} />
    </button>
  );
}

/** Knopf im Kopf einer Ansicht: startet bzw. beendet die Auswahl. */
export function AuswahlKnopf() {
  const { an } = useAuswahl();
  return (
    <button
      className={`knopf ${an ? 'primaer' : ''}`}
      onClick={() => (an ? auswahlBeenden() : auswahlStarten())}
      aria-pressed={an}
      title={an ? 'Auswahl beenden' : 'Mehrere Aufgaben auswählen und gemeinsam ändern (auch: Zeile lange drücken)'}
    >
      <Icon name="check" gross={16} /> {an ? 'Fertig' : 'Auswählen'}
    </button>
  );
}

// ---------- Server ----------

const wort = (n: number) => `${n} Aufgabe${n === 1 ? '' : 'n'}`;

/** Führt die Sammelaktion aus, lädt neu und meldet das Ergebnis (mit „Rückgängig“, wo es geht). */
async function fuehreAus(aktion: SammelAktion, werte: SammelWerte | undefined, text: (r: SammelErgebnis) => string): Promise<SammelErgebnis | null> {
  const ids = [...stand.ids];
  if (!ids.length) return null;
  let r: SammelErgebnis;
  try {
    r = await api<SammelErgebnis>('POST', '/api/aufgaben/sammel', { ids, aktion, ...(werte ? { werte } : {}) } satisfies SammelAnfrage);
  } catch (err) {
    melde((err as Error).message, 'fehler');
    return null;
  }
  await neuLaden();
  // Was aus den Listen verschwindet, nicht weiter ausgewählt lassen
  if (aktion === 'erledigen' || aktion === 'verwerfen' || aktion === 'loeschen' || aktion === 'vorhaben') {
    setzeIds(ids.filter((id) => !r.geaendert.includes(id)));
  }
  const nachricht = text(r) + (r.uebersprungen.length ? ` (${r.uebersprungen.length} unverändert)` : '');
  const zurueck = r.rueckgaengig;
  melde(
    nachricht,
    'info',
    zurueck
      ? {
          label: 'Rückgängig',
          ausfuehren: () => {
            schliesseMeldung();
            void (async () => {
              try {
                await api('POST', '/api/aufgaben/sammel', zurueck);
                await neuLaden();
                melde('Rückgängig gemacht.');
              } catch (err) {
                melde((err as Error).message, 'fehler');
              }
            })();
          },
        }
      : undefined,
  );
  return r;
}

async function neuLaden(): Promise<void> {
  await laden().catch(() => {});
  // Ansichten mit eigener Liste (z. B. Suche mit erledigten Aufgaben) laden bei diesem Ereignis neu
  window.dispatchEvent(new Event('aufgaben-sammel'));
}

// ---------- Leiste ----------

type Blatt = null | 'mehr' | 'verschieben' | 'delegieren' | 'rolle' | 'prio' | 'top3' | 'vorhaben';

/** Leiste unten (über der Navigation auf dem iPhone); einmal in App.tsx eingehängt. */
export function AuswahlLeiste() {
  const { an, ids } = useAuswahl();
  const sichtbar = useSyncExternalStore(
    (h) => {
      sichtbarHoerer.add(h);
      return () => void sichtbarHoerer.delete(h);
    },
    () => sichtbarStand,
  );
  const pfad = usePfad();
  const [blatt, setBlatt] = useState<Blatt>(null);
  const [laeuft, setLaeuft] = useState(false);
  const vorhabenAn = useFunktion('vorhaben');

  // Ansicht gewechselt: Auswahl beenden
  useEffect(() => {
    auswahlBeenden();
    setBlatt(null);
  }, [pfad]);

  // Escape beendet die Auswahl (nicht, solange ein Sheet oder eine Rückfrage offen ist: die schließen zuerst)
  useEffect(() => {
    if (!an) return;
    document.body.classList.add('auswahl-aktiv');
    const taste = (e: KeyboardEvent) => {
      if (e.key !== 'Escape' || document.body.classList.contains('gesperrt') || document.querySelector('.frage-hintergrund')) return;
      auswahlBeenden();
    };
    window.addEventListener('keydown', taste);
    return () => {
      document.body.classList.remove('auswahl-aktiv');
      window.removeEventListener('keydown', taste);
    };
  }, [an]);

  if (!an) return null;
  const n = ids.size;
  const alleGewaehlt = sichtbar.length > 0 && sichtbar.every((id) => ids.has(id));

  const los = async (aktion: SammelAktion, werte: SammelWerte | undefined, text: (r: SammelErgebnis) => string) => {
    setLaeuft(true);
    try {
      const r = await fuehreAus(aktion, werte, text);
      if (r) setBlatt(null);
    } finally {
      setLaeuft(false);
    }
  };

  const erledigen = () =>
    los('erledigen', undefined, (r) => `${wort(r.geaendert.length)} erledigt${r.neu.length ? `, ${r.neu.length} wiederkehrende neu angelegt` : ''}`);
  const verwerfen = () => los('verwerfen', undefined, (r) => `${wort(r.geaendert.length)} verworfen`);
  const loeschen = async () => {
    setBlatt(null);
    const w = await frage(
      `${wort(n)} löschen`,
      <p>
        {n === 1 ? 'Die ausgewählte Aufgabe wird' : `Alle ${n} ausgewählten Aufgaben werden`} endgültig gelöscht, mit Verlauf. Das lässt sich nicht rückgängig machen. Tipp: „Verwerfen“
        behält sie im Rückblick.
      </p>,
      [{ wert: 'ja', label: `${wort(n)} endgültig löschen`, primaer: true }],
    );
    if (w === 'ja') await los('loeschen', undefined, (r) => `${wort(r.geaendert.length)} gelöscht`);
  };

  const aktionen: { key: string; label: string; icon: string; tun: () => void; breit?: boolean; schmal?: boolean; gefahr?: boolean }[] = [
    { key: 'erledigen', label: 'Erledigen', icon: 'check', tun: erledigen, schmal: true },
    { key: 'verschieben', label: 'Verschieben', icon: 'kalender', tun: () => setBlatt('verschieben'), schmal: true },
    { key: 'delegieren', label: 'Delegieren', icon: 'pfeil', tun: () => setBlatt('delegieren'), breit: true },
    { key: 'prio', label: 'Priorität', icon: 'hoch', tun: () => setBlatt('prio'), breit: true },
    { key: 'top3', label: 'Top 3', icon: 'stern', tun: () => setBlatt('top3'), breit: true },
    { key: 'rolle', label: 'Rolle', icon: 'rollen', tun: () => setBlatt('rolle') },
    ...(vorhabenAn ? [{ key: 'vorhaben', label: 'Ins Vorhaben', icon: 'vorhaben', tun: () => setBlatt('vorhaben') }] : []),
    { key: 'verwerfen', label: 'Verwerfen', icon: 'x', tun: verwerfen },
    { key: 'loeschen', label: 'Löschen', icon: 'papierkorb', tun: () => void loeschen(), gefahr: true },
  ];

  return (
    <>
      <div className="auswahl-leiste" role="toolbar" aria-label="Sammelaktionen für die ausgewählten Aufgaben">
        <div className="auswahl-zeile">
          <span className="auswahl-zahl" aria-live="polite">
            {n} ausgewählt
          </span>
          <button className="knopf text klein" onClick={() => setzeIds(sichtbar.slice(0, MAX_SAMMEL))} disabled={!sichtbar.length || alleGewaehlt}>
            Alle
          </button>
          <button className="knopf text klein" onClick={() => setzeIds([])} disabled={!n}>
            Keine
          </button>
          <button className="knopf klein auswahl-fertig" onClick={auswahlBeenden}>
            Fertig
          </button>
        </div>
        <div className="auswahl-aktionen">
          {aktionen
            .filter((x) => x.schmal || x.breit)
            .map((x) => (
              <button key={x.key} className={`knopf klein ${x.breit ? 'auswahl-nur-breit' : ''}`} onClick={x.tun} disabled={!n || laeuft}>
                <Icon name={x.icon} gross={16} /> {x.label}
              </button>
            ))}
          <button className="knopf klein" onClick={() => setBlatt('mehr')} disabled={!n || laeuft} aria-label="Weitere Aktionen">
            <Icon name="mehr" gross={16} /> Mehr
          </button>
        </div>
      </div>

      <Sheet offen={blatt === 'mehr'} onZu={() => setBlatt(null)} titel={`${wort(n)}: Aktion wählen`}>
        <div className="auswahl-menue">
          {aktionen.map((x) => (
            <button key={x.key} className={`knopf breit links ${x.gefahr ? 'gefahr-leise' : ''}`} onClick={x.tun} disabled={!n || laeuft}>
              <Icon name={x.icon} gross={18} /> {x.label}
            </button>
          ))}
        </div>
      </Sheet>

      {blatt === 'verschieben' && <VerschiebenBlatt n={n} laeuft={laeuft} onZu={() => setBlatt(null)} los={los} />}
      {blatt === 'delegieren' && <DelegierenBlatt n={n} laeuft={laeuft} onZu={() => setBlatt(null)} los={los} />}
      {blatt === 'rolle' && (
        <Sheet offen onZu={() => setBlatt(null)} titel={`Rolle für ${wort(n)}`}>
          <div className="auswahl-menue">
            {rollenCodes().map((r) => (
              <button key={r} className="knopf breit links" disabled={laeuft} onClick={() => los('rolle', { rolle: r }, (x) => `Rolle ${r} für ${wort(x.geaendert.length)}`)}>
                <b style={rolleStil(r)}>{r}</b> {rolleKurz(r)}
              </button>
            ))}
          </div>
        </Sheet>
      )}
      {blatt === 'prio' && (
        <Sheet offen onZu={() => setBlatt(null)} titel={`Priorität für ${wort(n)}`}>
          <div className="auswahl-menue">
            {(['normal', 'hoch (!)', 'sehr hoch (!!)'] as const).map((t, i) => (
              <button key={t} className="knopf breit links" disabled={laeuft} onClick={() => los('prio', { prio: i }, (x) => `Priorität ${t.split(' ')[0]} für ${wort(x.geaendert.length)}`)}>
                {t}
              </button>
            ))}
          </div>
        </Sheet>
      )}
      {blatt === 'top3' && <Top3Blatt n={n} ids={ids} laeuft={laeuft} onZu={() => setBlatt(null)} los={los} />}
      {blatt === 'vorhaben' && <VorhabenBlatt n={n} ids={ids} laeuft={laeuft} onZu={() => setBlatt(null)} los={los} />}
    </>
  );
}

type Los = (aktion: SammelAktion, werte: SammelWerte | undefined, text: (r: SammelErgebnis) => string) => Promise<void>;
interface BlattProps {
  n: number;
  laeuft: boolean;
  onZu: () => void;
  los: Los;
}

const tagText = (iso: string) => new Date(`${iso}T12:00:00`).toLocaleDateString('de-DE', { weekday: 'short', day: 'numeric', month: 'numeric' });

function VerschiebenBlatt({ n, laeuft, onZu, los }: BlattProps) {
  const t = heute();
  const [datum, setDatum] = useState('');
  const fest = (d: string | null, name: string) => los('verschieben', { faellig: d }, (r) => `${wort(r.geaendert.length)} ${d ? `fällig ${name}` : 'ohne Datum'}`);
  const relativ = (w: SammelWerte, name: string) => los('verschieben', w, (r) => `${wort(r.geaendert.length)} um ${name} verschoben`);
  return (
    <Sheet offen onZu={onZu} titel={`${wort(n)} verschieben`}>
      <div className="auswahl-menue">
        <button className="knopf breit links" disabled={laeuft} onClick={() => fest(t, 'heute')}>
          Heute <span className="leise">{tagText(t)}</span>
        </button>
        <button className="knopf breit links" disabled={laeuft} onClick={() => fest(plusTage(t, 1), 'morgen')}>
          Morgen <span className="leise">{tagText(plusTage(t, 1))}</span>
        </button>
        <button className="knopf breit links" disabled={laeuft} onClick={() => fest(naechsterMontag(t), 'nächsten Montag')}>
          Nächster Montag <span className="leise">{tagText(naechsterMontag(t))}</span>
        </button>
        <button className="knopf breit links" disabled={laeuft} onClick={() => relativ({ tage: 7 }, '1 Woche')}>
          + 1 Woche <span className="leise">ab der eigenen Fälligkeit</span>
        </button>
        <button className="knopf breit links" disabled={laeuft} onClick={() => relativ({ monate: 1 }, '1 Monat')}>
          + 1 Monat <span className="leise">z. B. {tagText(plusMonate(t, 1))} ab heute</span>
        </button>
        <button className="knopf breit links" disabled={laeuft} onClick={() => fest(null, '')}>
          Ohne Datum
        </button>
      </div>
      <p className="hinweis">„+ 1 Woche“ und „+ 1 Monat“ rechnen je Aufgabe ab ihrer Fälligkeit; Überfälliges und Aufgaben ohne Datum ab heute.</p>
      <div className="feld">
        <label htmlFor="auswahl-datum">Datum wählen</label>
        <div className="mit-knopf">
          <input id="auswahl-datum" type="date" value={datum} onChange={(e) => setDatum(e.target.value)} />
          <button className="knopf primaer" disabled={!datum || laeuft} onClick={() => fest(datum, `am ${tagText(datum)}`)}>
            Übernehmen
          </button>
        </div>
      </div>
    </Sheet>
  );
}

function DelegierenBlatt({ n, laeuft, onZu, los }: BlattProps) {
  const { personen } = useZustand();
  const aktive = personen.filter((p) => p.aktiv);
  const [pid, setPid] = useState<number | null>(null);
  const [nachhaken, setNachhaken] = useState('');
  const [inApp, setInApp] = useState(false);
  const p = personen.find((x) => x.id === pid);
  const zuweisbar = !!p && p.benutzer_id != null && !!p.zuweisbar;
  const delegieren = () => {
    if (!p) return;
    void los(
      'delegieren',
      { person_id: p.id, ...(nachhaken ? { nachhaken } : {}), ...(zuweisbar && inApp ? { zuweisen: true } : {}) },
      (r) => `${wort(r.geaendert.length)} an ${p.name} delegiert${zuweisbar && inApp ? ' und in der App zugewiesen' : ''}`,
    );
  };
  return (
    <Sheet offen onZu={onZu} titel={`${wort(n)} delegieren`}>
      <div className="feld">
        <label htmlFor="auswahl-person">An</label>
        <select id="auswahl-person" value={pid ?? ''} onChange={(e) => setPid(e.target.value ? Number(e.target.value) : null)}>
          <option value="">bitte wählen</option>
          {aktive.map((x) => (
            <option key={x.id} value={x.id}>
              {x.name}
              {x.benutzer_id != null && x.zuweisbar ? ' · App' : ''}
            </option>
          ))}
        </select>
      </div>
      <div className="feld">
        <label htmlFor="auswahl-nh">Nachhaken am</label>
        <input id="auswahl-nh" type="date" value={nachhaken} onChange={(e) => setNachhaken(e.target.value)} />
        <p className="hinweis">Leer lassen: ein vorhandenes Nachhak-Datum bleibt, sonst nach der üblichen Frist der Person (Standard 3 Werktage). Abgeschlossene Aufgaben bleiben unverändert.</p>
      </div>
      {zuweisbar && (
        <label className="schalter">
          <input type="checkbox" checked={inApp} onChange={(e) => setInApp(e.target.checked)} />
          <span>In der App von {p!.name} zuweisen (zum Annehmen, danach ohne „Rückgängig“)</span>
        </label>
      )}
      <div className="detail-fuss">
        <button className="knopf" onClick={onZu}>
          Abbrechen
        </button>
        <button className="knopf primaer" onClick={delegieren} disabled={!p || laeuft}>
          Delegieren
        </button>
      </div>
    </Sheet>
  );
}

function Top3Blatt({ n, ids, laeuft, onZu, los }: BlattProps & { ids: ReadonlySet<number> }) {
  const { aufgaben } = useZustand();
  const t = heute();
  const aktiv = (a: Aufgabe) => a.status === 'offen' || a.status === 'wartet';
  const schon = aufgaben.filter((a) => a.fokus === t && aktiv(a) && !ids.has(a.id)).length;
  const dazu = aufgaben.filter((a) => ids.has(a.id) && aktiv(a)).length;
  const zuviel = schon + dazu > MAX_TOP3;
  return (
    <Sheet offen onZu={onZu} titel={`Top 3 heute für ${wort(n)}`}>
      {zuviel && (
        <p className="hinweis">
          Höchstens {MAX_TOP3} Top-Aufgaben am Tag{schon ? `, ${schon} ${schon === 1 ? 'ist' : 'sind'} schon gesetzt` : ''}. Bitte weniger auswählen.
        </p>
      )}
      <div className="auswahl-menue">
        <button className="knopf breit links" disabled={laeuft || zuviel} onClick={() => los('top3', { an: true, tag: t }, (r) => `${wort(r.geaendert.length)} in den Top 3 für heute`)}>
          <Icon name="stern" gross={18} /> Als Top 3 heute setzen
        </button>
        <button className="knopf breit links" disabled={laeuft} onClick={() => los('top3', { an: false, tag: t }, (r) => `${wort(r.geaendert.length)} aus den Top 3 entfernt`)}>
          Aus den Top 3 entfernen
        </button>
      </div>
    </Sheet>
  );
}

function VorhabenBlatt({ n, ids, laeuft, onZu, los }: BlattProps & { ids: ReadonlySet<number> }) {
  const [liste, setListe] = useState<VorhabenKurz[] | null>(null);
  const [vid, setVid] = useState<number | null>(null);
  const [detail, setDetail] = useState<VorhabenDetail | null>(null);
  const [mid, setMid] = useState('');
  useEffect(() => {
    api<VorhabenKurz[]>('GET', '/api/vorhaben?status=aktiv')
      .then(setListe)
      .catch((err) => {
        melde((err as Error).message, 'fehler');
        setListe([]);
      });
  }, []);
  useEffect(() => {
    setDetail(null);
    if (vid) api<VorhabenDetail>('GET', `/api/vorhaben/${vid}`).then(setDetail).catch(() => {});
  }, [vid]);
  // Vertrauliche Aufgaben lassen sich nicht verschieben (der Server lehnt dann alles ab)
  const vertraulich = zustand().aufgaben.filter((a) => ids.has(a.id) && a.vertraulich).length;
  const name = liste?.find((v) => v.id === vid)?.name ?? '';
  return (
    <Sheet offen onZu={onZu} titel={`${wort(n)} ins Vorhaben`}>
      <p className="hinweis">
        Jede Aufgabe wird eine gemeinsame Aufgabe im Vorhaben (Titel, Notiz, Fälligkeit, Priorität; zuständig: du) und verschwindet aus deinen eigenen Listen. Ihr Verlauf bleibt privat und
        wird gelöscht. Erledigte werden übersprungen. Das lässt sich nicht rückgängig machen.
      </p>
      {vertraulich > 0 && (
        <p className="fehlertext">
          {vertraulich === 1 ? 'Eine ausgewählte Aufgabe ist' : `${vertraulich} ausgewählte Aufgaben sind`} vertraulich. Vertrauliche Aufgaben lassen sich nicht in ein Vorhaben verschieben; bitte
          abwählen.
        </p>
      )}
      {!liste && <p className="leise">lädt …</p>}
      {liste && !liste.length && <p className="leer">Du bist in keinem aktiven Vorhaben.</p>}
      {liste && liste.length > 0 && (
        <div className="feld">
          <label htmlFor="auswahl-vorhaben">Vorhaben</label>
          <select
            id="auswahl-vorhaben"
            value={vid ?? ''}
            onChange={(e) => {
              setVid(e.target.value ? Number(e.target.value) : null);
              setMid('');
            }}
          >
            <option value="">bitte wählen</option>
            {liste.map((v) => (
              <option key={v.id} value={v.id}>
                {v.name}
              </option>
            ))}
          </select>
        </div>
      )}
      {detail && detail.id === vid && detail.meilensteine.some((m) => m.erledigt_at == null) && (
        <div className="feld">
          <label htmlFor="auswahl-meilenstein">Meilenstein</label>
          <select id="auswahl-meilenstein" value={mid} onChange={(e) => setMid(e.target.value)}>
            <option value="">ohne</option>
            {detail.meilensteine
              .filter((m) => m.erledigt_at == null)
              .map((m) => (
                <option key={m.id} value={m.id}>
                  {m.titel}
                </option>
              ))}
          </select>
        </div>
      )}
      <div className="detail-fuss">
        <button className="knopf" onClick={onZu}>
          Abbrechen
        </button>
        <button
          className="knopf primaer"
          disabled={!vid || laeuft || vertraulich > 0}
          onClick={() => vid && los('vorhaben', { vorhaben_id: vid, ...(mid ? { meilenstein_id: Number(mid) } : {}) }, (r) => `${wort(r.geaendert.length)} ${r.geaendert.length === 1 ? 'liegt' : 'liegen'} jetzt im Vorhaben „${name}“`)}
        >
          Verschieben
        </button>
      </div>
    </Sheet>
  );
}
