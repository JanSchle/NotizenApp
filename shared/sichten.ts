// Sichten: neue und undatierte Aufgaben einzeln entscheiden (Seite #/sichten).
// Reine Funktionen für Oberfläche und Tests: Auswahl der Warteschlange, Datumsregeln der Knöpfe,
// gemerkte „ohne Datum behalten“-Entscheidungen (als Benutzereinstellung gespeichert).

import type { Aufgabe } from './types.ts';
import { blockiertDurch } from './struktur.ts';
import { ausIso, plusTage, plusWerktage, wochenStart } from './dates.ts';
import { nachhakDatum as nachhakDatumPerson } from './nachhakfrist.ts';

/** Einstellung: Zeitpunkt (ISO) der zuletzt zu Ende geführten Sichtung. */
export const SICHTEN_ZULETZT = 'alltag:sichten_zuletzt';
/** Einstellung: bewusst ohne Datum behaltene Aufgaben („id.stand“, durch Komma getrennt). */
export const SICHTEN_BEHALTEN = 'alltag:sichten_behalten';
/** Werte von Einstellungen sind auf 2000 Zeichen begrenzt. */
export const MAX_EINSTELLUNG = 2000;
/** Standard-Nachhakfrist in Werktagen (wie beim Delegieren in Liste, Kanban und Wochenplanung). */
export { STANDARD_NACHHAK_TAGE } from './nachhakfrist.ts';

export type SichtAufgabe = Pick<
  Aufgabe,
  'id' | 'status' | 'art' | 'faellig' | 'parent_id' | 'haengt_von' | 'created_at' | 'updated_at' | 'fokus'
>;

/** Behaltene Aufgaben: Id → Änderungsstand (Sekunden) zum Zeitpunkt der Entscheidung. */
export type Behalten = Map<number, number>;

/** Änderungsstand einer Aufgabe in ganzen Sekunden. */
export const stand = (a: Pick<Aufgabe, 'updated_at'>): number => Math.floor((Date.parse(a.updated_at) || 0) / 1000);

export function leseBehalten(wert: string | null | undefined): Behalten {
  const m: Behalten = new Map();
  for (const teil of (wert ?? '').split(',')) {
    const r = /^(\d{1,12})\.([0-9a-z]{1,10})$/.exec(teil.trim());
    if (r) m.set(Number(r[1]), parseInt(r[2], 36));
  }
  return m;
}

/**
 * Text für die Einstellung. Nur Ids, die es noch als aktive Aufgabe gibt (wenn `aktiv` angegeben),
 * und höchstens so viele, wie in eine Einstellung passen (die zuletzt behaltenen bleiben).
 */
export function schreibeBehalten(m: Behalten, aktiv?: Set<number>): string {
  const teile = [...m].filter(([id]) => !aktiv || aktiv.has(id)).map(([id, s]) => `${id}.${s.toString(36)}`);
  while (teile.join(',').length > MAX_EINSTELLUNG) teile.shift();
  return teile.join(',');
}

/** Bewusst behalten und seither nicht geändert? */
export function istBehalten(a: Pick<Aufgabe, 'id' | 'updated_at'>, m: Behalten): boolean {
  const s = m.get(a.id);
  return s !== undefined && stand(a) <= s;
}

export interface SichtenOptionen {
  heute: string;
  /** Zeitpunkt (ISO) der letzten zu Ende geführten Sichtung, null = noch nie */
  zuletzt: string | null;
  behalten: Behalten;
}

/**
 * Warteschlange zum Sichten: eigene offene Aufgaben (Status „offen“, Art „aufgabe“) ohne Fälligkeit,
 * dazu alle seit der letzten Sichtung neu angelegten (auch mit Datum). Nicht dabei: blockierte,
 * Unteraufgaben einer aktiven Aufgabe, heute schon als Top 3 markierte und bewusst behaltene
 * (bis sie geändert werden). Reihenfolge: neue zuerst, dann nach Anlage (älteste zuerst).
 */
export function sichtenWarteschlange<T extends SichtAufgabe>(aufgaben: T[], o: SichtenOptionen): T[] {
  const nachId = new Map<number, T>(aufgaben.map((a) => [a.id, a]));
  const seit = o.zuletzt ? Date.parse(o.zuletzt) : NaN;
  const istNeu = (a: T) => !Number.isNaN(seit) && Date.parse(a.created_at) > seit;
  const liste = aufgaben.filter((a) => {
    if (a.status !== 'offen' || a.art !== 'aufgabe') return false;
    if (a.faellig && !istNeu(a)) return false;
    if (a.fokus === o.heute) return false;
    if (blockiertDurch(a, nachId).length) return false;
    if (a.parent_id != null) {
      const e = nachId.get(a.parent_id);
      if (e && (e.status === 'offen' || e.status === 'wartet')) return false;
    }
    if (istBehalten(a, o.behalten)) return false;
    return true;
  });
  return liste.sort((a, b) => Number(istNeu(b)) - Number(istNeu(a)) || a.created_at.localeCompare(b.created_at) || a.id - b.id);
}

// ---------- Datumsregeln der Knöpfe ----------

/**
 * „Diese Woche“ wie im Kanban: Freitag dieser Woche; ab Freitag der Sonntag.
 * Am Sonntag bleibt kein Tag nach heute in dieser Woche: null.
 */
export function dieseWoche(heute: string): string | null {
  const so = plusTage(wochenStart(heute), 6);
  const fr = plusTage(so, -2);
  if (fr > heute) return fr;
  if (so > heute) return so;
  return null;
}

/** „Nächste Woche“: Montag der kommenden Woche. */
export const naechsteWoche = (heute: string): string => plusTage(wochenStart(heute), 7);

/** Nachhak-Datum beim Delegieren: übliche Frist der Person (Werktage), sonst der Standard der App (zentral in nachhakfrist.ts). */
export function nachhakDatum(heute: string, tage?: number | null): string {
  return nachhakDatumPerson({ nachhak_tage: tage }, heute);
}

/** Wochentag (0 = Sonntag) eines Tages, für Beschriftungen. */
export const wochentag = (iso: string): number => ausIso(iso).getDay();

// ---------- Herkunft ----------

const QUELLEN: Record<string, string> = {
  manuell: 'von Hand erfasst',
  offline: 'offline erfasst',
  scan: 'Notizbuch-Scan',
  mcp: 'über Claude/Copilot (MCP)',
  api: 'über die API',
  zuweisung: 'von einem Kollegen zugewiesen',
  person: 'vom Tool einer Person',
};

/** Lesbare Herkunft einer Aufgabe (Feld quelle). */
export const quelleText = (q: string): string => QUELLEN[q] ?? q;
