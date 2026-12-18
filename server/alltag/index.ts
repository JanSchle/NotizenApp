// Alle Alltagsfunktionen. Neue Module hier eintragen.

import type { DB } from '../db.ts';
import type { AlltagModul, JobOptionen } from './basis.ts';
import { modul as nachhaken } from './nachhaken.ts';
import { modul as abnahme } from './abnahme.ts';
import { modul as gespraeche } from './gespraeche.ts';
import { modul as wochenplanung } from './wochenplanung.ts';
import { modul as personalakte } from './personalakte.ts';
import { modul as schnell } from './schnell.ts';
import { modul as mehrzeilig } from './mehrzeilig.ts';
import { modul as push } from './push.ts';
import { modul as termine } from './termine.ts';
import { modul as zielkarten } from './zielkarten.ts';
import { modul as entscheidungen } from './entscheidungen.ts';
import { modul as vorhaben } from './vorhaben.ts';
import { modul as datenschutz } from './datenschutz.ts';
import { modul as sicherheit } from './sicherheit.ts';
import { modul as zielnachweis } from './zielnachweis.ts';
import { modul as team } from './team.ts';
import { modul as suche } from './suche.ts';
import { modul as personenzugang } from './personenzugang.ts';
// Mehrfachauswahl mit Sammelaktionen (liegt außerhalb von alltag/, nutzt aber dieselbe Schnittstelle)
import { modul as sammel } from '../sammel.ts';

export const ALLTAG: AlltagModul[] = [nachhaken, gespraeche, wochenplanung, personalakte, schnell, mehrzeilig, push, termine, zielkarten, entscheidungen, vorhaben, datenschutz, sicherheit, zielnachweis, team, suche, sammel, personenzugang, abnahme];

/** Vor dem Löschen eines Kontos: Hooks aller Module (z. B. Vorhaben übergeben). */
export function alltagVorKontoLoeschen(db: DB, haupt: Buffer, userId: number): void {
  for (const m of ALLTAG) m.vorKontoLoeschen?.(db, haupt, userId);
}

/** Hintergrundaufgaben aller Module (alle 10 Minuten). */
export async function alltagJobs(db: DB, haupt: Buffer, opt: JobOptionen = {}): Promise<void> {
  for (const m of ALLTAG) {
    if (!m.job) continue;
    try {
      await m.job(db, haupt, opt);
    } catch (err) {
      console.error(`Alltag-Job ${m.name} fehlgeschlagen:`, (err as Error).message);
    }
  }
}
