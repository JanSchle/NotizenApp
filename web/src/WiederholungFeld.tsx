// Wiederkehrende Aufgaben: Feld im Aufgaben-Detail, Kennzeichen „↻“ in Listen und die Meldung
// „Nächste fällig am …“ nach dem Erledigen. Die nächste Aufgabe legt der Server an (repo.naechsteDerSerie).

import './wiederholung.css';
import { useEffect, useState } from 'react';
import type { Aufgabe } from '../../shared/types.ts';
import { ausIso, heute } from '../../shared/dates.ts';
import { naechstesDatum, naechsterWochentag, wiederholungText, type Einheit, type Wiederholung } from '../../shared/wiederholung.ts';
import { aendere, laden, loesche, melde, useZustand, zustand } from './store.ts';
import { istAktiv } from './logik.ts';
import { useFunktion } from './funktionen.tsx';

const WT_KURZ = ['So', 'Mo', 'Di', 'Mi', 'Do', 'Fr', 'Sa'];
const WT_LANG = ['', 'Montag', 'Dienstag', 'Mittwoch', 'Donnerstag', 'Freitag', 'Samstag', 'Sonntag'];

/** „Fr 25.12.“ */
export function kurzDatum(iso: string): string {
  const d = ausIso(iso);
  return `${WT_KURZ[d.getDay()]} ${String(d.getDate()).padStart(2, '0')}.${String(d.getMonth() + 1).padStart(2, '0')}.`;
}

/** Wie der Server: nächster Termin ab Fälligkeit (überfällig: bis nach heute weitergerechnet) oder ab heute. */
export function naechsterTermin(w: Wiederholung, faellig: string | null, tag = heute()): string {
  const ab = w.ab === 'erledigt' || !faellig ? tag : faellig;
  return naechstesDatum(w, ab, w.ab === 'erledigt' ? undefined : tag);
}

// ---------- Auswahl ----------

type Vorlage = 'nie' | 'taeglich' | 'werktage' | 'woche' | 'zweiwochen' | 'monat' | 'quartal' | 'jahr' | 'eigene';

const VORLAGEN: { wert: Vorlage; label: string }[] = [
  { wert: 'nie', label: 'nie' },
  { wert: 'taeglich', label: 'täglich' },
  { wert: 'werktage', label: 'an Werktagen (Mo–Fr)' },
  { wert: 'woche', label: 'wöchentlich' },
  { wert: 'zweiwochen', label: 'alle 2 Wochen' },
  { wert: 'monat', label: 'monatlich' },
  { wert: 'quartal', label: 'jedes Quartal' },
  { wert: 'jahr', label: 'jährlich' },
  { wert: 'eigene', label: 'eigene …' },
];

/** Einheiten für „eigene“: Werktage sind Tage mit werktage = true. */
type EigeneEinheit = Einheit | 'werktag';
const EINHEITEN: { wert: EigeneEinheit; label: string }[] = [
  { wert: 'tag', label: 'Tage' },
  { wert: 'werktag', label: 'Werktage' },
  { wert: 'woche', label: 'Wochen' },
  { wert: 'monat', label: 'Monate' },
  { wert: 'quartal', label: 'Quartale' },
  { wert: 'jahr', label: 'Jahre' },
];

function vorlageVon(w: Wiederholung | null): Vorlage {
  if (!w) return 'nie';
  if (w.einheit === 'tag' && w.alle === 1) return w.werktage ? 'werktage' : 'taeglich';
  if (w.einheit === 'woche' && w.alle === 1) return 'woche';
  if (w.einheit === 'woche' && w.alle === 2) return 'zweiwochen';
  if (w.alle === 1 && (w.einheit === 'monat' || w.einheit === 'quartal' || w.einheit === 'jahr')) return w.einheit;
  return 'eigene';
}

const wochentagVon = (iso: string) => ((ausIso(iso).getDay() + 6) % 7) + 1;

/** Regel zu einer Vorlage; behält Wochentag und „ab“ der bisherigen Regel, wo es passt. */
function regelZu(v: Vorlage, alt: Wiederholung | null, faellig: string | null): Wiederholung | null {
  const ab = alt?.ab === 'erledigt' ? { ab: 'erledigt' as const } : {};
  const wt = alt?.wochentag ?? (faellig ? wochentagVon(faellig) : undefined);
  switch (v) {
    case 'nie':
      return null;
    case 'taeglich':
      return { einheit: 'tag', alle: 1, ...ab };
    case 'werktage':
      return { einheit: 'tag', alle: 1, werktage: true, ...ab };
    case 'woche':
      return { einheit: 'woche', alle: 1, ...(wt ? { wochentag: wt } : {}), ...ab };
    case 'zweiwochen':
      return { einheit: 'woche', alle: 2, ...(wt ? { wochentag: wt } : {}), ...ab };
    case 'monat':
    case 'quartal':
    case 'jahr':
      return { einheit: v, alle: 1, ...ab };
    case 'eigene':
      return alt && vorlageVon(alt) === 'eigene' ? alt : { einheit: alt?.einheit ?? 'woche', alle: 3, ...(alt?.werktage ? { werktage: true } : {}), ...ab };
  }
}

/** Feld „Wiederholt sich“ im Aufgaben-Detail. */
export function WiederholungFeld({ a }: { a: Aufgabe }) {
  const { aufgaben } = useZustand();
  const w = a.wiederholung;
  const vorlage = vorlageVon(w);
  const [alle, setAlle] = useState(String(w?.alle ?? 3));
  useEffect(() => setAlle(String(w?.alle ?? 3)), [w?.alle]);
  const t = heute();

  const speichere = (neu: Wiederholung | null) => {
    const e: Parameters<typeof aendere>[1] = { wiederholung: neu };
    // Wochentag ohne Fälligkeit: wie „%fr“ in der Kurzschrift auf den nächsten passenden Tag legen
    if (neu?.wochentag && !a.faellig) e.faellig = naechsterWochentag(t, neu.wochentag);
    void aendere(a.id, e);
  };
  const mit = (teil: Partial<Wiederholung>) => {
    if (!w) return;
    const neu: Wiederholung = { ...w, ...teil };
    for (const k of Object.keys(teil) as (keyof Wiederholung)[]) if (teil[k] === undefined) delete neu[k];
    speichere(neu);
  };

  const serie = a.serie_id ?? (aufgaben.some((x) => x.serie_id === a.id) ? a.id : null);
  const bisher = serie != null ? aufgaben.filter((x) => x.id !== a.id && (x.id === serie || x.serie_id === serie) && x.status === 'erledigt').length : 0;
  const offen = istAktiv(a);

  return (
    <div className="feld wiederholung-feld">
      <label htmlFor="d-wiederholung">Wiederholt sich</label>
      <div className="wiederholung-reihe">
        <select id="d-wiederholung" value={vorlage} onChange={(e) => speichere(regelZu(e.target.value as Vorlage, w, a.faellig))}>
          {VORLAGEN.map((v) => (
            <option key={v.wert} value={v.wert}>
              {v.label}
            </option>
          ))}
        </select>

        {w && vorlage === 'eigene' && (
          <>
            <span className="leise">alle</span>
            <input
              className="wiederholung-zahl"
              type="number"
              min={1}
              max={52}
              inputMode="numeric"
              aria-label="Anzahl"
              value={alle}
              onChange={(e) => setAlle(e.target.value)}
              onBlur={() => {
                const n = Math.round(Number(alle));
                if (Number.isFinite(n) && n >= 1 && n <= 52 && n !== w.alle) mit({ alle: n });
                else setAlle(String(w.alle));
              }}
            />
            <select
              aria-label="Einheit"
              value={w.einheit === 'tag' && w.werktage ? 'werktag' : w.einheit}
              onChange={(e) => {
                const v = e.target.value as EigeneEinheit;
                const einheit: Einheit = v === 'werktag' ? 'tag' : v;
                speichere({ einheit, alle: w.alle, ...(v === 'werktag' ? { werktage: true } : {}), ...(w.ab === 'erledigt' ? { ab: 'erledigt' } : {}) });
              }}
            >
              {EINHEITEN.map((x) => (
                <option key={x.wert} value={x.wert}>
                  {x.label}
                </option>
              ))}
            </select>
          </>
        )}

        {w?.einheit === 'woche' && (
          <select aria-label="Wochentag" value={w.wochentag ?? ''} onChange={(e) => mit({ wochentag: e.target.value ? Number(e.target.value) : undefined })}>
            <option value="">wie die Fälligkeit</option>
            {[1, 2, 3, 4, 5, 6, 7].map((d) => (
              <option key={d} value={d}>
                am {WT_LANG[d]}
              </option>
            ))}
          </select>
        )}
      </div>

      {w && (
        <>
          <div className="segmente wiederholung-ab" role="radiogroup" aria-label="Nächster Termin">
            <button role="radio" aria-checked={w.ab !== 'erledigt'} className={`segment ${w.ab !== 'erledigt' ? 'an' : ''}`} onClick={() => w.ab === 'erledigt' && mit({ ab: undefined })}>
              ab Fälligkeit
            </button>
            <button role="radio" aria-checked={w.ab === 'erledigt'} className={`segment ${w.ab === 'erledigt' ? 'an' : ''}`} onClick={() => w.ab !== 'erledigt' && mit({ ab: 'erledigt' })}>
              ab Erledigung
            </button>
          </div>
          <p className="wiederholung-text">
            <span className="wiederholung-zeichen" aria-hidden="true">
              ↻
            </span>{' '}
            {wiederholungText(w)}
            {offen && <> · Nächste: {kurzDatum(naechsterTermin(w, a.faellig, t))}</>}
          </p>
          <p className="hinweis">
            {w.ab === 'erledigt'
              ? 'Der nächste Termin zählt ab dem Tag, an dem du diese erledigst (gut für Dinge wie „alle 4 Wochen Backup prüfen“).'
              : a.faellig
                ? 'Beim Erledigen entsteht die nächste Aufgabe mit dem nächsten Termin nach dieser Fälligkeit. Verwerfen legt keine neue an und beendet damit die Serie.'
                : 'Ohne Fälligkeit zählt der nächste Termin ab dem Tag des Erledigens.'}
          </p>
        </>
      )}
      {serie != null && (
        <p className="leise wiederholung-serie">
          Teil einer Serie{bisher ? ` · ${bisher} bereits erledigt` : ''}
          {!w && ' · Wiederholung beendet'}
        </p>
      )}
    </div>
  );
}

/** Kennzeichen „↻“ in der Aufgabenzeile, mit der Regel als Tooltip. */
export function WiederholungZeichen({ a }: { a: Aufgabe }) {
  const an = useFunktion('wiederholung');
  if (!a.wiederholung || !an) return null;
  const text = `Wiederkehrend: ${wiederholungText(a.wiederholung)}`;
  return (
    <span className="chip chip-leise chip-wiederholung" title={text} aria-label={text}>
      ↻
    </span>
  );
}

/**
 * Nach dem Erledigen (Aufgaben.tsx, erledigen): neu laden, damit die vom Server angelegte nächste Aufgabe
 * erscheint, und die Meldung um „Nächste fällig am …“ ergänzen. „Rückgängig“ öffnet die Aufgabe wieder
 * und löscht die gerade angelegte nächste, damit beim erneuten Erledigen keine doppelte entsteht.
 */
export async function nachSerienErledigung(a: Aufgabe): Promise<void> {
  const meldung = zustand().meldung; // „Erledigt: …“ mit Rückgängig, gerade von schliesseAb gesetzt
  const vorher = new Set(zustand().aufgaben.map((x) => x.id));
  try {
    await laden();
  } catch {
    return; // offline: die nächste Aufgabe erscheint beim nächsten Laden
  }
  if (!a.wiederholung) return;
  const serie = a.serie_id ?? a.id;
  const neu = zustand()
    .aufgaben.filter((x) => !vorher.has(x.id) && x.serie_id === serie && istAktiv(x))
    .sort((x, y) => y.id - x.id)[0];
  if (!neu) return;
  const wann = neu.faellig ? `Nächste fällig am ${kurzDatum(neu.faellig)}` : 'Nächste angelegt';
  const basis = meldung?.text ?? `Erledigt: „${a.vertraulich && !zustand().vertraulichZeigen ? 'vertrauliche Aufgabe' : a.titel}“`;
  const aktion = meldung?.aktion;
  melde(
    `${basis}. ${wann}`,
    'info',
    aktion
      ? {
          label: aktion.label,
          ausfuehren: () => {
            aktion.ausfuehren();
            void loesche(neu.id);
          },
        }
      : undefined,
  );
}
