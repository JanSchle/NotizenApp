// Wiederkehrende Aufgaben: Regel, Kurzschrift (%w, %2w, %m, %q, %j, %t, %wt, %14t, %mo … %so)
// und Berechnung des nächsten Termins. Wird eine wiederkehrende Aufgabe erledigt, legt der Server
// die nächste an (gleiche Serie, nächstes Fälligkeitsdatum).

import { ausIso, isoTag, plusTage, plusWerktage } from './dates.ts';

export type Einheit = 'tag' | 'woche' | 'monat' | 'quartal' | 'jahr';

export interface Wiederholung {
  einheit: Einheit;
  /** alle n Einheiten (1–52) */
  alle: number;
  /** nur bei einheit 'woche': Wochentag 1 = Montag … 7 = Sonntag */
  wochentag?: number;
  /** nur bei einheit 'tag': nur Werktage (Mo–Fr) zählen */
  werktage?: boolean;
  /** nächster Termin ab Fälligkeit (Standard) oder ab Erledigung */
  ab?: 'faellig' | 'erledigt';
}

const WT: Record<string, number> = { mo: 1, di: 2, mi: 3, do: 4, fr: 5, sa: 6, so: 7 };
const WT_NAMEN = ['', 'Montag', 'Dienstag', 'Mittwoch', 'Donnerstag', 'Freitag', 'Samstag', 'Sonntag'];

/** Liest ein Kurzschrift-Wort wie „%w“, „%2w“, „%m“, „%fr“, „%wt“, „%14t“ (% = Umschalt+5); null, wenn es keines ist. */
export function parseWiederholung(wort: string): Wiederholung | null {
  const m = /^%(\d{0,2})([a-zäöü]+)$/i.exec(wort.trim());
  if (!m) return null;
  const n = m[1] ? Number(m[1]) : 1;
  if (n < 1 || n > 52) return null;
  const e = m[2].toLowerCase();
  if (WT[e] !== undefined) return { einheit: 'woche', alle: n, wochentag: WT[e] };
  if (e === 'wt' || e === 'werktag' || e === 'werktags') return { einheit: 'tag', alle: n, werktage: true };
  if (e === 't' || e === 'tag' || e === 'tage' || e === 'tgl' || e === 'täglich') return { einheit: 'tag', alle: n };
  if (e === 'w' || e === 'wo' || e === 'woche' || e === 'wöchentlich') return { einheit: 'woche', alle: n };
  if (e === 'm' || e === 'monat' || e === 'monatlich') return { einheit: 'monat', alle: n };
  if (e === 'q' || e === 'quartal') return { einheit: 'quartal', alle: n };
  if (e === 'j' || e === 'jahr' || e === 'jährlich') return { einheit: 'jahr', alle: n };
  return null;
}

/** Prüft eine Regel aus API/MCP/Oberfläche; liefert die normalisierte Regel oder wirft einen Text. */
export function pruefeWiederholung(x: unknown): Wiederholung {
  if (!x || typeof x !== 'object' || Array.isArray(x)) throw new Error('wiederholung: Objekt mit einheit und alle erwartet');
  const r = x as Record<string, unknown>;
  const einheiten: Einheit[] = ['tag', 'woche', 'monat', 'quartal', 'jahr'];
  if (!einheiten.includes(r.einheit as Einheit)) throw new Error(`wiederholung.einheit: ${einheiten.join(', ')}`);
  const alle = r.alle ?? 1;
  if (typeof alle !== 'number' || !Number.isInteger(alle) || alle < 1 || alle > 52) throw new Error('wiederholung.alle: ganze Zahl 1–52');
  const w: Wiederholung = { einheit: r.einheit as Einheit, alle };
  if (r.wochentag !== undefined && r.wochentag !== null) {
    if (w.einheit !== 'woche') throw new Error('wiederholung.wochentag nur bei einheit woche');
    if (typeof r.wochentag !== 'number' || !Number.isInteger(r.wochentag) || r.wochentag < 1 || r.wochentag > 7)
      throw new Error('wiederholung.wochentag: 1 (Montag) bis 7 (Sonntag)');
    w.wochentag = r.wochentag;
  }
  if (r.werktage) {
    if (w.einheit !== 'tag') throw new Error('wiederholung.werktage nur bei einheit tag');
    w.werktage = true;
  }
  if (r.ab !== undefined && r.ab !== null) {
    if (r.ab !== 'faellig' && r.ab !== 'erledigt') throw new Error('wiederholung.ab: faellig oder erledigt');
    if (r.ab === 'erledigt') w.ab = 'erledigt';
  }
  return w;
}

const wochentagVon = (iso: string) => ((ausIso(iso).getDay() + 6) % 7) + 1; // 1 = Montag

function plusMonate(iso: string, n: number): string {
  const d = ausIso(iso);
  const tag = d.getDate();
  const ziel = new Date(d.getFullYear(), d.getMonth() + n, 1, 12);
  const letzter = new Date(ziel.getFullYear(), ziel.getMonth() + 1, 0, 12).getDate();
  ziel.setDate(Math.min(tag, letzter));
  return isoTag(ziel);
}

/** Nächster Tag mit diesem Wochentag ab `iso` (inklusive). */
export function naechsterWochentag(iso: string, wochentag: number): string {
  return plusTage(iso, (wochentag - wochentagVon(iso) + 7) % 7);
}

/**
 * Nächster Termin nach `basis` (Fälligkeit der erledigten Aufgabe bzw. Erledigungstag).
 * Liegt das Ergebnis nicht nach `mindestens` (z. B. heute bei lange überfälligen Aufgaben),
 * wird weitergerechnet, bis es in der Zukunft liegt.
 */
export function naechstesDatum(w: Wiederholung, basis: string, mindestens?: string): string {
  const schritt = (iso: string): string => {
    switch (w.einheit) {
      case 'tag':
        return w.werktage ? plusWerktage(iso, w.alle) : plusTage(iso, w.alle);
      case 'woche':
        // mit Wochentag: der nächste dieser Wochentage nach dem Ausgangstag, bei „alle n Wochen“ n−1 Wochen später
        return w.wochentag ? plusTage(naechsterWochentag(plusTage(iso, 1), w.wochentag), 7 * (w.alle - 1)) : plusTage(iso, 7 * w.alle);
      case 'monat':
        return plusMonate(iso, w.alle);
      case 'quartal':
        return plusMonate(iso, 3 * w.alle);
      case 'jahr':
        return plusMonate(iso, 12 * w.alle);
    }
  };
  let d = schritt(basis);
  for (let i = 0; mindestens && d <= mindestens && i < 1000; i++) d = schritt(d);
  return d;
}

/** Lesbare Beschreibung, z. B. „jede Woche am Freitag“, „alle 2 Monate“, „jeden Werktag“. */
export function wiederholungText(w: Wiederholung): string {
  const n = w.alle;
  let t: string;
  switch (w.einheit) {
    case 'tag':
      t = w.werktage ? (n === 1 ? 'jeden Werktag' : `alle ${n} Werktage`) : n === 1 ? 'täglich' : `alle ${n} Tage`;
      break;
    case 'woche':
      t = n === 1 ? 'jede Woche' : `alle ${n} Wochen`;
      if (w.wochentag) t += ` am ${WT_NAMEN[w.wochentag]}`;
      break;
    case 'monat':
      t = n === 1 ? 'jeden Monat' : `alle ${n} Monate`;
      break;
    case 'quartal':
      t = n === 1 ? 'jedes Quartal' : `alle ${n} Quartale`;
      break;
    case 'jahr':
      t = n === 1 ? 'jedes Jahr' : `alle ${n} Jahre`;
      break;
  }
  return w.ab === 'erledigt' ? `${t} (ab Erledigung)` : t;
}
