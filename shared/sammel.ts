// Mehrfachauswahl mit Sammelaktionen: gemeinsame Typen und Rechenhilfen für Server und Oberfläche.
// Eine Sammelaktion ändert bis zu MAX_SAMMEL eigene Aufgaben in einer Transaktion: entweder alle oder keine.

import { ausIso, isoTag, plusTage } from './dates.ts';

export const MAX_SAMMEL = 200;
/** Höchstens so viele Top-3-Aufgaben je Tag (wie beim Stern in der Liste). */
export const MAX_TOP3 = 3;

export type SammelAktion =
  | 'erledigen'
  | 'verwerfen'
  | 'verschieben'
  | 'delegieren'
  | 'rolle'
  | 'prio'
  | 'top3'
  | 'vorhaben'
  | 'loeschen'
  | 'zuruecksetzen';

export const SAMMEL_AKTIONEN: SammelAktion[] = ['erledigen', 'verwerfen', 'verschieben', 'delegieren', 'rolle', 'prio', 'top3', 'vorhaben', 'loeschen', 'zuruecksetzen'];

/** Felder, die „Rückgängig“ wiederherstellen darf (keine Inhalte). */
export const STAND_FELDER = ['status', 'faellig', 'rolle', 'prio', 'fokus', 'wartet_auf_id', 'nachhaken'] as const;
export type StandFeld = (typeof STAND_FELDER)[number];

/** Vorheriger Stand einer Aufgabe für „Rückgängig“: nur die geänderten Felder. */
export interface SammelStand {
  id: number;
  status?: string;
  faellig?: string | null;
  rolle?: string;
  prio?: number;
  fokus?: string | null;
  wartet_auf_id?: number | null;
  nachhaken?: string | null;
}

export interface SammelWerte {
  /** verschieben: festes Datum (null = ohne Datum) … */
  faellig?: string | null;
  /** … oder relativ: Tage bzw. Monate ab der eigenen Fälligkeit (Überfälliges und Undatiertes ab heute) */
  tage?: number;
  monate?: number;
  /** delegieren */
  person_id?: number;
  /** delegieren: Nachhaken-Datum; ohne Angabe bleibt ein vorhandenes, sonst die übliche Frist der Person (Standard +3 Werktage) */
  nachhaken?: string | null;
  /** delegieren: in der App des verknüpften Kollegen zuweisen */
  zuweisen?: boolean;
  /** rolle */
  rolle?: string;
  /** prio: 0 normal, 1 hoch, 2 sehr hoch */
  prio?: number;
  /** top3: setzen (true) oder entfernen (false) */
  an?: boolean;
  /** top3: Tag (Standard heute) */
  tag?: string;
  /** vorhaben */
  vorhaben_id?: number;
  meilenstein_id?: number;
  /** zuruecksetzen: vorheriger Stand je Aufgabe */
  stand?: SammelStand[];
}

export interface SammelAnfrage {
  ids: number[];
  aktion: SammelAktion;
  werte?: SammelWerte;
}

export interface SammelErgebnis {
  aktion: SammelAktion;
  /** geänderte (bzw. gelöschte oder ins Vorhaben verschobene) Aufgaben */
  geaendert: number[];
  /** übersprungen, weil die Aktion für sie nichts bewirkt (z. B. schon erledigt) */
  uebersprungen: number[];
  /** beim Erledigen wiederkehrender Aufgaben neu angelegte Folgeaufgaben */
  neu: number[];
  /** Anfrage, die die Aktion zurücknimmt; null, wenn das nicht geht (Löschen, Vorhaben, Zuweisen in der App) */
  rueckgaengig: SammelAnfrage | null;
}

/** Monate addieren; am Monatsende auf den letzten Tag des Zielmonats (31.1. + 1 Monat = 28./29.2.). */
export function plusMonate(iso: string, n: number): string {
  const d = ausIso(iso);
  const tag = d.getDate();
  d.setDate(1);
  d.setMonth(d.getMonth() + n);
  const letzter = new Date(d.getFullYear(), d.getMonth() + 1, 0).getDate();
  d.setDate(Math.min(tag, letzter));
  return isoTag(d);
}

/**
 * Neue Fälligkeit beim relativen Verschieben: ab der eigenen Fälligkeit, Überfälliges und Aufgaben
 * ohne Datum ab heute (so landet nichts in der Vergangenheit).
 */
export function verschobenesDatum(faellig: string | null, plus: { tage?: number; monate?: number }, heute: string): string {
  const basis = faellig && faellig > heute ? faellig : heute;
  let d = basis;
  if (plus.monate) d = plusMonate(d, plus.monate);
  if (plus.tage) d = plusTage(d, plus.tage);
  return d;
}

/** Nächster Montag nach `heute` (an einem Montag: der Montag in einer Woche). */
export function naechsterMontag(heute: string): string {
  const wt = (ausIso(heute).getDay() + 6) % 7; // Mo=0
  return plusTage(heute, 7 - wt);
}
