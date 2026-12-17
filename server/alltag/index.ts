// Alle Alltagsfunktionen. Neue Module hier eintragen.

import type { DB } from '../db.ts';
import type { AlltagModul, JobOptionen } from './basis.ts';
import { modul as nachhaken } from './nachhaken.ts';
import { modul as gespraeche } from './gespraeche.ts';
import { modul as wochenplanung } from './wochenplanung.ts';
import { modul as personalakte } from './personalakte.ts';
import { modul as schnell } from './schnell.ts';
import { modul as push } from './push.ts';
import { modul as termine } from './termine.ts';
import { modul as zielkarten } from './zielkarten.ts';

export const ALLTAG: AlltagModul[] = [nachhaken, gespraeche, wochenplanung, personalakte, schnell, push, termine, zielkarten];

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
