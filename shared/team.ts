// Team-Übersicht als reine Rechnung (Server, MCP und Oberfläche): je Person, was delegiert ist,
// wie lange es liegt, was überfällig ist und wie schnell Delegiertes zurückkommt.
//
// Kriterium „delegiert und erledigt“: Status „erledigt“ und wartet_auf_id = Person. Beim Erledigen
// bleiben wartet_auf_id und delegiert_at stehen (server/repo.ts, abgleichen() setzt nur erledigt_at),
// so lässt sich die Delegation auch nach dem Abschluss erkennen. Wer die Delegation vorher aufhebt
// (wartet_auf_id = null), zählt nicht mehr für die Person. Verworfenes zählt nicht als erledigt.
// Liegezeit: Tage seit delegiert_at (ältere Bestände ohne delegiert_at: seit created_at).
// Durchlaufzeit: Tage von delegiert_at bis erledigt_at, nur mit delegiert_at.

import type { Aufgabe, Beziehung, Person } from './types.ts';
import { isoTag, tageZwischen } from './dates.ts';
import type { Ampel } from './vorhaben.ts';

export type { Ampel } from './vorhaben.ts';

/** Zeitfenster in Tagen (heute eingeschlossen): erledigt in den letzten 30 Tagen, Durchlaufzeit über 90 Tage. */
export const TEAM_ERLEDIGT_TAGE = 30;
export const TEAM_DURCHLAUF_TAGE = 90;
/** Ampel: ab so vielen Tagen Liegezeit der ältesten offenen Delegation gelb bzw. rot (jeweils „mehr als“). */
export const TEAM_GELB_TAGE = 14;
export const TEAM_ROT_TAGE = 30;
/** Ampel rot ab so vielen überfälligen Delegationen. */
export const TEAM_ROT_UEBERFAELLIG = 2;

export type TeamEingabe = Pick<
  Aufgabe,
  'id' | 'status' | 'art' | 'prio' | 'wartet_auf_id' | 'faellig' | 'nachhaken' | 'delegiert_at' | 'erledigt_at' | 'created_at' | 'person_id'
> & { personen?: number[] };

export type TeamPersonEingabe = Pick<Person, 'id' | 'name' | 'bereich' | 'beziehung' | 'aktiv' | 'mitglieder'>;

/** Eine offene Delegation (Titel ergänzt der Server je nach Recht des Zugangs). */
export interface TeamPunkt {
  id: number;
  /** Liegezeit in Tagen seit der Delegation */
  tage: number;
  faellig: string | null;
  nachhaken: string | null;
  ueberfaellig: boolean;
  nachhaken_faellig: boolean;
  titel?: string;
  vertraulich?: boolean;
  /** nur bei API-Token ohne Recht „vertraulich“: Titel verdeckt */
  verdeckt?: boolean;
}

/** Offene Delegationen nach Liegezeit: bis 7, 8–14, 15–30 und mehr als 30 Tage. */
export interface TeamAlter {
  bis7: number;
  bis14: number;
  bis30: number;
  ueber30: number;
}

export interface TeamPerson {
  person_id: number;
  name: string;
  bereich: string;
  beziehung: Beziehung;
  mitarbeiter: boolean;
  ampel: Ampel;
  /** Gründe für Gelb oder Rot, z. B. „2 überfällig“ */
  gruende: string[];
  /** offen delegiert (Status „wartet“, wartet auf die Person) */
  offen: number;
  ueberfaellig: number;
  nachhaken_faellig: number;
  /** Liegezeit der ältesten offenen Delegation in Tagen, null ohne offene */
  aelteste_tage: number | null;
  /** Median der Liegezeit der offenen Delegationen in Tagen */
  median_tage: number | null;
  alter: TeamAlter;
  /** an die Person delegiert und in den letzten 30 Tagen erledigt */
  erledigt_30: number;
  /** Median der Durchlaufzeit (Delegation bis erledigt) in Tagen über die letzten 90 Tage */
  durchlauf_median: number | null;
  /** Anzahl erledigter Delegationen, über die der Median gebildet ist */
  durchlauf_n: number;
  /** offene Gesprächsthemen mit der Person */
  themen: number;
  /** offene Delegationen nach Datum (Nachhaken, sonst Fälligkeit; Überfälliges zuerst) */
  punkte: TeamPunkt[];
}

export interface TeamUebersicht {
  tag: string;
  summen: { offen: number; ueberfaellig: number; nachhaken_faellig: number; personen: number; rot: number; gelb: number };
  personen: TeamPerson[];
}

const AMPEL_RANG: Record<Ampel, number> = { rot: 0, gelb: 1, gruen: 2 };

/** Kalendertag (lokal) eines ISO-Zeitpunkts; null bei ungültigem Wert. */
function tagVon(iso: string | null | undefined): string | null {
  if (!iso) return null;
  const d = new Date(iso);
  return Number.isNaN(d.getTime()) ? null : isoTag(d);
}

/** Median; bei gerader Anzahl der Mittelwert der beiden mittleren, auf eine Nachkommastelle. */
export function median(werte: number[]): number | null {
  if (!werte.length) return null;
  const s = [...werte].sort((a, b) => a - b);
  const m = s.length >> 1;
  const wert = s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2;
  return Math.round(wert * 10) / 10;
}

/** Ampel aus überfälligen Delegationen, fälligem Nachhaken und der ältesten Liegezeit. */
export function teamAmpel(p: { ueberfaellig: number; nachhaken_faellig: number; aelteste_tage: number | null }): { ampel: Ampel; gruende: string[] } {
  const alt = p.aelteste_tage ?? 0;
  const rot: string[] = [];
  if (p.ueberfaellig >= TEAM_ROT_UEBERFAELLIG) rot.push(`${p.ueberfaellig} überfällig`);
  if (alt > TEAM_ROT_TAGE) rot.push(`älteste seit ${alt} Tagen`);
  if (rot.length) return { ampel: 'rot', gruende: rot };
  const gelb: string[] = [];
  if (p.ueberfaellig === 1) gelb.push('1 überfällig');
  if (p.nachhaken_faellig > 0) gelb.push(`${p.nachhaken_faellig} Nachhaken fällig`);
  if (alt > TEAM_GELB_TAGE) gelb.push(`älteste seit ${alt} Tagen`);
  return gelb.length ? { ampel: 'gelb', gruende: gelb } : { ampel: 'gruen', gruende: [] };
}

const nachDatum = (a: TeamEingabe, b: TeamEingabe) =>
  (a.nachhaken ?? a.faellig ?? '9999').localeCompare(b.nachhaken ?? b.faellig ?? '9999') || (b.prio ?? 0) - (a.prio ?? 0) || a.id - b.id;

/**
 * Team-Übersicht für `tag`. Personen: alle Mitarbeiter (inaktive nur mit Delegationen), dazu alle
 * anderen mit offenen oder in den letzten 30 Tagen erledigten Delegationen. Runden (mit Mitgliedern)
 * fehlen. Reihenfolge: Rot, Gelb, Grün, dann mehr offene Delegationen zuerst, dann Name.
 */
export function teamUebersicht(aufgaben: TeamEingabe[], personen: TeamPersonEingabe[], tag: string): TeamUebersicht {
  const ergebnis: TeamPerson[] = [];
  const offenJe = new Map<number, TeamEingabe[]>();
  const erledigtJe = new Map<number, TeamEingabe[]>();
  const themenJe = new Map<number, number>();
  for (const a of aufgaben) {
    if (a.status === 'wartet' && a.wartet_auf_id != null) offenJe.set(a.wartet_auf_id, [...(offenJe.get(a.wartet_auf_id) ?? []), a]);
    if (a.status === 'erledigt' && a.wartet_auf_id != null) erledigtJe.set(a.wartet_auf_id, [...(erledigtJe.get(a.wartet_auf_id) ?? []), a]);
    if (a.art === 'thema' && (a.status === 'offen' || a.status === 'wartet')) {
      const ids = new Set([...(a.person_id != null ? [a.person_id] : []), ...(a.personen ?? [])]);
      for (const id of ids) themenJe.set(id, (themenJe.get(id) ?? 0) + 1);
    }
  }

  for (const p of personen) {
    if ((p.mitglieder?.length ?? 0) > 0) continue;
    const offen = (offenJe.get(p.id) ?? []).sort(nachDatum);
    // erledigte Delegationen im Fenster (Alter des Erledigt-Tags 0 … 89 bzw. 0 … 29 Tage)
    const erledigt: { alter: number; durchlauf: number | null }[] = [];
    for (const a of erledigtJe.get(p.id) ?? []) {
      const fertig = tagVon(a.erledigt_at);
      if (!fertig) continue;
      const alter = tageZwischen(fertig, tag);
      if (alter < 0 || alter >= TEAM_DURCHLAUF_TAGE) continue;
      const start = tagVon(a.delegiert_at);
      erledigt.push({ alter, durchlauf: start ? Math.max(0, tageZwischen(start, fertig)) : null });
    }
    const erledigt30 = erledigt.filter((e) => e.alter < TEAM_ERLEDIGT_TAGE).length;
    const mitarbeiter = p.beziehung === 'mitarbeiter';
    if (!offen.length && !(mitarbeiter && p.aktiv) && !erledigt30) continue;

    const punkte: TeamPunkt[] = offen.map((a) => {
      const seit = tagVon(a.delegiert_at) ?? tagVon(a.created_at) ?? tag;
      return {
        id: a.id,
        tage: Math.max(0, tageZwischen(seit, tag)),
        faellig: a.faellig,
        nachhaken: a.nachhaken,
        ueberfaellig: !!a.faellig && a.faellig < tag,
        nachhaken_faellig: !!a.nachhaken && a.nachhaken <= tag,
      };
    });
    const tage = punkte.map((x) => x.tage);
    const alter: TeamAlter = { bis7: 0, bis14: 0, bis30: 0, ueber30: 0 };
    for (const t of tage) alter[t <= 7 ? 'bis7' : t <= 14 ? 'bis14' : t <= 30 ? 'bis30' : 'ueber30']++;
    const durchlauf = erledigt.map((e) => e.durchlauf).filter((x): x is number => x !== null);
    const zahlen = {
      ueberfaellig: punkte.filter((x) => x.ueberfaellig).length,
      nachhaken_faellig: punkte.filter((x) => x.nachhaken_faellig).length,
      aelteste_tage: tage.length ? Math.max(...tage) : null,
    };
    ergebnis.push({
      person_id: p.id,
      name: p.name,
      bereich: p.bereich,
      beziehung: p.beziehung,
      mitarbeiter,
      ...teamAmpel(zahlen),
      offen: punkte.length,
      ...zahlen,
      median_tage: median(tage),
      alter,
      erledigt_30: erledigt30,
      durchlauf_median: median(durchlauf),
      durchlauf_n: durchlauf.length,
      themen: themenJe.get(p.id) ?? 0,
      punkte,
    });
  }

  ergebnis.sort((a, b) => AMPEL_RANG[a.ampel] - AMPEL_RANG[b.ampel] || b.offen - a.offen || a.name.localeCompare(b.name, 'de'));
  const summe = (f: (p: TeamPerson) => number) => ergebnis.reduce((s, p) => s + f(p), 0);
  return {
    tag,
    summen: {
      offen: summe((p) => p.offen),
      ueberfaellig: summe((p) => p.ueberfaellig),
      nachhaken_faellig: summe((p) => p.nachhaken_faellig),
      personen: ergebnis.length,
      rot: summe((p) => (p.ampel === 'rot' ? 1 : 0)),
      gelb: summe((p) => (p.ampel === 'gelb' ? 1 : 0)),
    },
    personen: ergebnis,
  };
}
