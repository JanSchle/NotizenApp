// Übliche Nachhakfrist je Person: Beim Delegieren ohne eigenes Nachhak-Datum gilt heute + so viele Werktage,
// wie an der Person eingestellt sind (persons.nachhak_tage, 1–60), sonst der Standard der App.
// Eine Stelle für alle Wege: Kurzschrift (>Name), Aufgabe, Kanban, Sammelaktionen, Sichten, REST, MCP.

import { plusWerktage } from './dates.ts';

/** Standard der App in Werktagen, wenn an der Person nichts eingestellt ist. */
export const STANDARD_NACHHAK_TAGE = 3;
export const MIN_NACHHAK_TAGE = 1;
export const MAX_NACHHAK_TAGE = 60;

type MitFrist = { nachhak_tage?: number | null } | null | undefined;

/** Gültige eigene Frist (1–60 Werktage) oder null. */
export function eigeneNachhakTage(person: MitFrist): number | null {
  const n = person?.nachhak_tage;
  return typeof n === 'number' && Number.isInteger(n) && n >= MIN_NACHHAK_TAGE && n <= MAX_NACHHAK_TAGE ? n : null;
}

/** Werktage bis zum Nachhaken für diese Person (ohne Person bzw. ohne Einstellung: Standard). */
export function nachhakTage(person: MitFrist): number {
  return eigeneNachhakTage(person) ?? STANDARD_NACHHAK_TAGE;
}

/** Nachhak-Datum beim Delegieren an `person`: heute + übliche Frist in Werktagen. */
export function nachhakDatum(person: MitFrist, heute: string): string {
  return plusWerktage(heute, nachhakTage(person));
}

/** Beschriftung des Schnellknopfs, z. B. „+5 WT“. */
export function nachhakKnopfText(person: MitFrist): string {
  return `+${nachhakTage(person)} WT`;
}

/** Prüft einen Wert aus Formular, REST oder MCP: null/'' = Standard; sonst ganze Zahl 1–60. Wirft einen verständlichen Text. */
export function pruefeNachhakTage(v: unknown): number | null {
  if (v === null || v === '') return null;
  const n = typeof v === 'string' && /^\d+$/.test(v.trim()) ? Number(v.trim()) : v;
  if (typeof n !== 'number' || !Number.isInteger(n) || n < MIN_NACHHAK_TAGE || n > MAX_NACHHAK_TAGE)
    throw new Error(`nachhak_tage: ganze Zahl von ${MIN_NACHHAK_TAGE} bis ${MAX_NACHHAK_TAGE} (Werktage) oder null für den Standard`);
  return n;
}
