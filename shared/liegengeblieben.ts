// Liegengebliebenes und Wochenplanung: gemeinsame Logik für Oberfläche, MCP-Werkzeuge und Erinnerungs-Mail.
//
// Einstellungen (Schlüssel „alltag:<name>“; der Server erlaubt nur Kleinbuchstaben und _ im Namen,
// darum stehen Wochen als Wert und nicht im Schlüssel):
//   alltag:liegen_tage      Schwelle in Tagen: 7, 14 (Standard), 21 oder 30
//   alltag:liegen_gesehen   Woche (YYYY-Www), in der die Karte auf „Heute“ weggeklickt wurde
//   alltag:planung_tag      'mo' (Standard, Planung der laufenden Woche) oder 'fr' (Planung der nächsten)
//   alltag:wochenplanung    JSON { "YYYY-Www": Zeitpunkt } der erledigten Planungen (die letzten 26 Wochen)
//   alltag:planung_weg      Woche, für die der Hinweis auf „Heute“ weggeklickt wurde

import type { Aufgabe } from './types.ts';
import { ausIso, isoTag, plusTage, tageZwischen, wochenStart } from './dates.ts';
import { wochenSchluessel } from './logik.ts';

// ---------- Liegengebliebenes ----------

export const LIEGEN_TAGE_KEY = 'alltag:liegen_tage';
export const LIEGEN_GESEHEN_KEY = 'alltag:liegen_gesehen';
export const LIEGEN_STUFEN = [7, 14, 21, 30] as const;
export const LIEGEN_STANDARD = 14;
/** „Später fragen“ setzt ruhe_bis so viele Tage in die Zukunft. */
export const RUHE_TAGE = 30;

/** Schwelle aus der Einstellung; Unbekanntes fällt auf 14 Tage zurück. */
export function liegenTage(wert: string | null | undefined): number {
  const n = Number(wert);
  return (LIEGEN_STUFEN as readonly number[]).includes(n) ? n : LIEGEN_STANDARD;
}

/** Ganze Tage seit der letzten Änderung (updated_at, lokaler Kalendertag) bis `tag`. */
export function tageOhneBewegung(a: Pick<Aufgabe, 'updated_at'>, tag: string): number {
  const d = new Date(a.updated_at);
  if (Number.isNaN(d.getTime())) return 0;
  return tageZwischen(isoTag(d), tag);
}

/**
 * Offene Aufgaben (keine Gesprächsthemen, nichts Delegiertes), an denen sich seit mindestens `tage`
 * Tagen nichts geändert hat. Ausgenommen: Fälligkeit in der Zukunft (geplant), Top 3 von `tag`
 * und Aufgaben mit `ruhe_bis` nach `tag` („Später fragen“). Die ältesten zuerst.
 */
export function liegengeblieben(aufgaben: Aufgabe[], tag: string, tage = LIEGEN_STANDARD): Aufgabe[] {
  return aufgaben
    .filter(
      (a) =>
        a.status === 'offen' &&
        a.art === 'aufgabe' &&
        !(a.faellig && a.faellig > tag) &&
        a.fokus !== tag &&
        !(a.ruhe_bis && a.ruhe_bis > tag) &&
        tageOhneBewegung(a, tag) >= tage,
    )
    .sort((x, y) => x.updated_at.localeCompare(y.updated_at) || x.id - y.id);
}

// ---------- Wochenplanung ----------

export type PlanungTag = 'mo' | 'fr';
export const PLANUNG_TAG_KEY = 'alltag:planung_tag';
export const PLANUNG_KEY = 'alltag:wochenplanung';
export const PLANUNG_WEG_KEY = 'alltag:planung_weg';
const MAX_PLANUNGEN = 26;

export function planungTag(wert: string | null | undefined): PlanungTag {
  return wert === 'fr' ? 'fr' : 'mo';
}

/** 1 = Montag … 7 = Sonntag */
export const wochentag = (iso: string) => ((ausIso(iso).getDay() + 6) % 7) + 1;

export function istPlanungstag(tag: string, pt: PlanungTag): boolean {
  return wochentag(tag) === (pt === 'fr' ? 5 : 1);
}

/** Hinweis auf „Heute“: am Planungstag und am Tag danach. */
export function zeigePlanungHinweis(tag: string, pt: PlanungTag): boolean {
  const w = wochentag(tag);
  return pt === 'fr' ? w === 5 || w === 6 : w === 1 || w === 2;
}

/**
 * Die Woche, die gerade geplant wird: am Wochenende immer die nächste, bei Planungstag Freitag
 * ab Freitag die nächste, sonst die laufende.
 */
export function planungsWoche(tag: string, pt: PlanungTag): string {
  const w = wochentag(tag);
  const naechste = w >= 6 || (pt === 'fr' && w === 5);
  return wochenSchluessel(naechste ? plusTage(tag, 7) : tag);
}

/** Montag bis Sonntag der geplanten Woche. */
export function planungsZeitraum(tag: string, pt: PlanungTag): { von: string; bis: string } {
  const w = wochentag(tag);
  const naechste = w >= 6 || (pt === 'fr' && w === 5);
  const von = wochenStart(naechste ? plusTage(tag, 7) : tag);
  return { von, bis: plusTage(von, 6) };
}

/** Erster Arbeitstag der geplanten Woche ab `tag` (für die Top 3): heute, wenn es ein Werktag in dieser Woche ist. */
export function ersterTag(tag: string, pt: PlanungTag): string {
  const { von } = planungsZeitraum(tag, pt);
  if (von > tag) return von;
  let d = tag;
  while (wochentag(d) > 5) d = plusTage(d, 1);
  return d;
}

/** Erledigte Planungen aus der Einstellung (Woche → Zeitpunkt); kaputte Werte ergeben {}. */
export function planungen(wert: string | null | undefined): Record<string, string> {
  try {
    const x = JSON.parse(wert ?? '{}');
    if (!x || typeof x !== 'object' || Array.isArray(x)) return {};
    return Object.fromEntries(Object.entries(x).filter(([k, v]) => /^\d{4}-W\d{2}$/.test(k) && typeof v === 'string')) as Record<string, string>;
  } catch {
    return {};
  }
}

/** Neuer Einstellungswert mit dieser Planung (behält die letzten 26 Wochen). */
export function mitPlanung(wert: string | null | undefined, woche: string, zeit: string): string {
  const p = { ...planungen(wert), [woche]: zeit };
  const behalten = Object.keys(p).sort().slice(-MAX_PLANUNGEN);
  return JSON.stringify(Object.fromEntries(behalten.map((k) => [k, p[k]])));
}

// ---------- Schwerpunkte unter den Wochenzielen ----------

/** Höchstens drei Wochenziele (Rollen-Codes) als Schwerpunkt der Woche: JSON { "YYYY-Www": ["S", "P"] }. */
export const ZIEL_FOKUS_KEY = 'alltag:wochenziele_top';
export const MAX_ZIEL_FOKUS = 3;

export function zielFokus(wert: string | null | undefined, woche: string): string[] {
  try {
    const x = JSON.parse(wert ?? '{}')?.[woche];
    return Array.isArray(x) ? x.filter((c): c is string => typeof c === 'string' && /^[A-Z]$/.test(c)).slice(0, MAX_ZIEL_FOKUS) : [];
  } catch {
    return [];
  }
}

/** Neuer Einstellungswert mit den Schwerpunkten dieser Woche (behält die letzten 26 Wochen). */
export function mitZielFokus(wert: string | null | undefined, woche: string, codes: string[]): string {
  let alt: Record<string, unknown> = {};
  try {
    const x = JSON.parse(wert ?? '{}');
    if (x && typeof x === 'object' && !Array.isArray(x)) alt = x;
  } catch {
    /* kaputt: neu anfangen */
  }
  const p: Record<string, string[]> = {};
  for (const k of Object.keys(alt)) if (/^\d{4}-W\d{2}$/.test(k)) p[k] = zielFokus(wert, k);
  p[woche] = [...new Set(codes)].slice(0, MAX_ZIEL_FOKUS);
  if (!p[woche].length) delete p[woche];
  const behalten = Object.keys(p).sort().slice(-MAX_PLANUNGEN);
  return JSON.stringify(Object.fromEntries(behalten.map((k) => [k, p[k]])));
}
