// Kalender: Einträge aus Aufgaben ableiten, Datumshilfen und gemerkte Einstellungen.
// Eine Aufgabe erscheint mit bis zu drei Einträgen: Fälligkeit, Nachhaken (nur „wartet“) und Termin.

import type { Aufgabe, AufgabeEingabe, Person, Termin } from '../../shared/types.ts';
import { ausIso, erkenneDatum, heute, plusTage, wochenStart } from '../../shared/dates.ts';
import { terminInWoche } from '../../shared/termin.ts';

export type EintragArt = 'faellig' | 'nachhaken' | 'termin';
export type KalenderAnsicht = 'monat' | 'woche' | 'agenda';

export const ARTEN: { art: EintragArt; label: string }[] = [
  { art: 'faellig', label: 'Fällig' },
  { art: 'nachhaken', label: 'Nachhaken' },
  { art: 'termin', label: 'Termin' },
];

/** Feld der Aufgabe, das ein Eintrag dieser Art zeigt (und das Ziehen verschiebt). */
export const FELD: Record<EintragArt, 'faellig' | 'nachhaken' | 'termin_datum'> = {
  faellig: 'faellig',
  nachhaken: 'nachhaken',
  termin: 'termin_datum',
};

export interface KalEintrag {
  key: string; // eindeutig: Art und Aufgaben-Id
  art: EintragArt;
  datum: string; // YYYY-MM-DD
  a: Aufgabe;
  erledigt: boolean;
  /** Fälligkeit bzw. Nachhaken liegt vor heute und die Aufgabe ist noch aktiv. Termine werden nie überfällig. */
  ueberfaellig: boolean;
}

/** Änderung, die einen Eintrag auf einen anderen Tag legt. */
export function verschiebung(e: KalEintrag, tag: string | null): AufgabeEingabe {
  return { [FELD[e.art]]: tag } as AufgabeEingabe;
}

const RANG: Record<EintragArt, number> = { termin: 0, faellig: 1, nachhaken: 2 };

/** Reihenfolge innerhalb eines Tages: Erledigtes zuletzt, dann Termin, Fällig (nach Priorität), Nachhaken. */
export function vergleiche(x: KalEintrag, y: KalEintrag): number {
  return (
    Number(x.erledigt) - Number(y.erledigt) ||
    x.datum.localeCompare(y.datum) ||
    RANG[x.art] - RANG[y.art] ||
    y.a.prio - x.a.prio ||
    x.a.id - y.a.id
  );
}

/**
 * Einträge der (bereits gefilterten) Aufgaben. Verworfenes erscheint nie, Erledigtes nur mit `erledigtZeigen`.
 * Nachhaken gibt es nur bei Status „wartet“.
 */
export function eintraege(aufgaben: Aufgabe[], arten: EintragArt[], erledigtZeigen: boolean, t: string = heute()): KalEintrag[] {
  const aus: KalEintrag[] = [];
  for (const a of aufgaben) {
    if (a.status === 'verworfen') continue;
    const erledigt = a.status === 'erledigt';
    if (erledigt && !erledigtZeigen) continue;
    const rein = (art: EintragArt, datum: string | null) => {
      if (!datum || !arten.includes(art)) return;
      const ueberfaellig = !erledigt && art !== 'termin' && datum < t;
      aus.push({ key: `${art}-${a.id}`, art, datum, a, erledigt, ueberfaellig });
    };
    rein('faellig', a.faellig);
    if (a.status === 'wartet') rein('nachhaken', a.nachhaken);
    rein('termin', a.termin_datum);
  }
  return aus.sort(vergleiche);
}

/** Ein Vorkommen eines Regeltermins (Weekly, Jour fixe, 1:1) an einem Tag. Nicht ziehbar: verschoben wird unter „Termine“. */
export interface RegelEintrag {
  key: string;
  datum: string;
  uhrzeit: string;
  termin: Termin;
  /** diese Woche verschoben */
  abweichend: boolean;
}

/**
 * Regeltermine an `tag`: aktive Termine, mit den Abweichungen der Woche, ausgefallene fehlen.
 * Mit Personenfilter nur Termine dieser Person oder einer Runde, in der sie Mitglied ist.
 */
export function regelAm(termine: Termin[], personen: Pick<Person, 'id' | 'mitglieder'>[], tag: string, person: number | null = null): RegelEintrag[] {
  const aus: RegelEintrag[] = [];
  for (const t of termine) {
    if (!t.aktiv) continue;
    if (person != null) {
      const p = personen.find((x) => x.id === t.person_id);
      if (t.person_id !== person && !p?.mitglieder?.includes(person)) continue;
    }
    const v = terminInWoche(t.regel, tag);
    if (v && v.datum === tag) aus.push({ key: `regel-${t.id}-${tag}`, datum: tag, uhrzeit: v.uhrzeit, termin: t, abweichend: v.abweichend });
  }
  return aus.sort((x, y) => x.uhrzeit.localeCompare(y.uhrzeit) || x.termin.id - y.termin.id);
}

/** Einträge je Tag. */
export function nachTag(liste: KalEintrag[]): Map<string, KalEintrag[]> {
  const m = new Map<string, KalEintrag[]>();
  for (const e of liste) {
    const l = m.get(e.datum);
    if (l) l.push(e);
    else m.set(e.datum, [e]);
  }
  return m;
}

// ---------- Datum ----------

const MONATE_LANG = ['Januar', 'Februar', 'März', 'April', 'Mai', 'Juni', 'Juli', 'August', 'September', 'Oktober', 'November', 'Dezember'];
const MONATE = ['Jan', 'Feb', 'Mär', 'Apr', 'Mai', 'Jun', 'Jul', 'Aug', 'Sep', 'Okt', 'Nov', 'Dez'];
const WT_LANG = ['Sonntag', 'Montag', 'Dienstag', 'Mittwoch', 'Donnerstag', 'Freitag', 'Samstag'];
const WT_KURZ = ['So', 'Mo', 'Di', 'Mi', 'Do', 'Fr', 'Sa'];
/** Spaltenköpfe, Woche ab Montag. */
export const WOCHENTAGE = ['Mo', 'Di', 'Mi', 'Do', 'Fr', 'Sa', 'So'];

export const tagDesMonats = (iso: string) => ausIso(iso).getDate();
export const istWochenende = (iso: string) => {
  const w = ausIso(iso).getDay();
  return w === 0 || w === 6;
};
export const monatVon = (iso: string) => iso.slice(0, 7);
export const monatsErster = (iso: string) => `${iso.slice(0, 7)}-01`;

/** „Dezember 2026“ */
export function monatTitel(iso: string): string {
  const d = ausIso(iso);
  return `${MONATE_LANG[d.getMonth()]} ${d.getFullYear()}`;
}

/** „Mo 15. Dez“, mit Jahr, wenn es nicht das laufende ist. */
export function tagKurz(iso: string, t: string = heute()): string {
  const d = ausIso(iso);
  const jahr = d.getFullYear() !== ausIso(t).getFullYear() ? ` ${d.getFullYear()}` : '';
  return `${WT_KURZ[d.getDay()]} ${d.getDate()}. ${MONATE[d.getMonth()]}${jahr}`;
}

/** „Montag, 15. Dezember“, mit Jahr, wenn es nicht das laufende ist. */
export function tagLang(iso: string, t: string = heute()): string {
  const d = ausIso(iso);
  const jahr = d.getFullYear() !== ausIso(t).getFullYear() ? ` ${d.getFullYear()}` : '';
  return `${WT_LANG[d.getDay()]}, ${d.getDate()}. ${MONATE_LANG[d.getMonth()]}${jahr}`;
}

/** Überschrift eines Tages in Listen: „Heute · Mo 14. Dez“, „Morgen · …“ bzw. nur das Datum. */
export function tagUeberschrift(iso: string, t: string = heute()): string {
  if (iso === t) return `Heute · ${tagKurz(iso, t)}`;
  if (iso === plusTage(t, 1)) return `Morgen · ${tagKurz(iso, t)}`;
  if (iso === plusTage(t, -1)) return `Gestern · ${tagKurz(iso, t)}`;
  return tagKurz(iso, t);
}

/** „14.–20. Dez 2026“ bzw. „29. Dez – 4. Jan 2027“ */
export function zeitraumText(von: string, bis: string): string {
  const a = ausIso(von);
  const b = ausIso(bis);
  if (a.getFullYear() === b.getFullYear() && a.getMonth() === b.getMonth()) return `${a.getDate()}.–${b.getDate()}. ${MONATE[b.getMonth()]} ${b.getFullYear()}`;
  const jahrA = a.getFullYear() !== b.getFullYear() ? ` ${a.getFullYear()}` : '';
  return `${a.getDate()}. ${MONATE[a.getMonth()]}${jahrA} – ${b.getDate()}. ${MONATE[b.getMonth()]} ${b.getFullYear()}`;
}

/** Tage von `von` bis `bis` (einschließlich). */
export function tageVon(von: string, bis: string): string[] {
  const aus: string[] = [];
  for (let d = von; d <= bis; d = plusTage(d, 1)) aus.push(d);
  return aus;
}

/** Wochen (je 7 Tage ab Montag), die den Monat von `iso` abdecken. */
export function monatsWochen(iso: string): string[][] {
  const erster = monatsErster(iso);
  const d = ausIso(erster);
  const letzter = plusTage(erster, new Date(d.getFullYear(), d.getMonth() + 1, 0).getDate() - 1);
  const wochen: string[][] = [];
  for (let mo = wochenStart(erster); mo <= letzter; mo = plusTage(mo, 7)) wochen.push(tageVon(mo, plusTage(mo, 6)));
  return wochen;
}

/** Gleicher Tag im Monat davor bzw. danach (am Monatsende gekürzt). */
export function plusMonate(iso: string, n: number): string {
  const d = ausIso(iso);
  const ziel = new Date(d.getFullYear(), d.getMonth() + n, 1);
  const tage = new Date(ziel.getFullYear(), ziel.getMonth() + 1, 0).getDate();
  ziel.setDate(Math.min(d.getDate(), tage));
  return `${ziel.getFullYear()}-${String(ziel.getMonth() + 1).padStart(2, '0')}-${String(ziel.getDate()).padStart(2, '0')}`;
}

/**
 * Vorbelegung der Schnellerfassung, damit die neue Aufgabe an `iso` fällig ist: „bis 18.12. “,
 * mit Jahr, wenn die Kurzschrift das Datum ohne Jahr anders verstehen würde.
 */
export function vorbelegungFuer(iso: string, t: string = heute()): string {
  const d = ausIso(iso);
  const kurz = `${d.getDate()}.${d.getMonth() + 1}.`;
  return `bis ${erkenneDatum(kurz, t) === iso ? kurz : `${kurz}${d.getFullYear()}`} `;
}

// ---------- Gemerkte Einstellungen ----------

const ANSICHT_KEY = 'aufgaben-kalender-ansicht';
const FILTER_KEY = 'aufgaben-kalender-filter';

export function leseAnsicht(): KalenderAnsicht {
  const v = localStorage.getItem(ANSICHT_KEY);
  return v === 'woche' || v === 'agenda' ? v : 'monat';
}
export function merkeAnsicht(v: KalenderAnsicht): void {
  localStorage.setItem(ANSICHT_KEY, v);
}

export interface KalenderFilter {
  rollen: string[];
  person: number | null;
  arten: EintragArt[];
  erledigt: boolean;
}

export const STANDARD_FILTER: KalenderFilter = { rollen: [], person: null, arten: ['faellig', 'nachhaken', 'termin'], erledigt: false };

export function leseFilter(): KalenderFilter {
  try {
    const o = JSON.parse(localStorage.getItem(FILTER_KEY) ?? 'null') as Partial<KalenderFilter> | null;
    if (!o || typeof o !== 'object') return STANDARD_FILTER;
    return {
      rollen: Array.isArray(o.rollen) ? o.rollen.filter((r) => typeof r === 'string') : [],
      person: typeof o.person === 'number' ? o.person : null,
      arten: Array.isArray(o.arten) ? ARTEN.map((x) => x.art).filter((a) => o.arten!.includes(a)) : STANDARD_FILTER.arten,
      erledigt: o.erledigt === true,
    };
  } catch {
    return STANDARD_FILTER;
  }
}
export function merkeFilter(f: KalenderFilter): void {
  localStorage.setItem(FILTER_KEY, JSON.stringify(f));
}

/** Anzahl der vom Standard abweichenden Filter (für den Knopf „Filter“). */
export function aktiveFilter(f: KalenderFilter): number {
  return Number(f.rollen.length > 0) + Number(f.person != null) + Number(f.arten.length < ARTEN.length) + Number(f.erledigt);
}
