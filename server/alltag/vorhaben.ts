// Vorhaben: gemeinsame Themen mehrerer Benutzer mit Meilensteinen, Ampel, Aufgaben und Verlauf.
// Gerüst; Routen, Doku, MCP-Werkzeuge und Job folgen (siehe KONZEPT.md Abschnitt 21).

import type { DB } from '../db.ts';
import type { AlltagModul } from './basis.ts';

/**
 * Vorhaben, in denen der Benutzer Mitglied ist, entschlüsselt für die Datenauskunft (Datenschutz-Modul).
 * Feste Schnittstelle: Liste mit Vorhaben, Meilensteinen, Aufgaben und Verlauf als einfache Objekte.
 */
export function vorhabenFuerAuskunft(db: DB, haupt: Buffer, userId: number): unknown[] {
  void db;
  void haupt;
  void userId;
  return [];
}

export const modul: AlltagModul = {
  name: 'vorhaben',
};
