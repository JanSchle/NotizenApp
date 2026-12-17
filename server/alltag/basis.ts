// Gemeinsame Schnittstelle der Alltagsfunktionen (Sammel-Nachhaken, Gesprächsmodus, Runden,
// Chef-Mappe, Wochenplanung, Liegengebliebenes, Personalakte, Schnellerfassung, Push).
// Jedes Modul unter server/alltag/ exportiert ein AlltagModul. app.ts hängt die Routen ein,
// mcp.ts die Werkzeuge, index.ts ruft alle 10 Minuten job() auf.
//
// Wichtig: Module importieren aus app.ts und mcp.ts nur Typen (import type). Werte aus mcp.ts
// (Hilfsfunktionen, Schemas) kommen über McpHilfen, sonst entstünde ein Import-Kreis.

import type { DB } from '../db.ts';
import type { AngemeldeteAnfrage, Antwort, RoutenRecht } from '../app.ts';
import type { McpHilfen, Werkzeug } from '../mcp.ts';
import type { Doku } from '../openapi.ts';

export type Handler = (a: AngemeldeteAnfrage) => Promise<Antwort> | Antwort;

export interface Registrar {
  /** Route für Sitzung und API-Token; recht Standard: GET → lesen, sonst schreiben. */
  voll: (methode: string, pfad: string, handler: Handler, recht?: RoutenRecht) => void;
  /** Nur aus einer angemeldeten Sitzung, nie mit API-Token. */
  nurSitzung: (methode: string, pfad: string, handler: Handler) => void;
  /** Nur Admins mit frischer Bestätigung (Code aus der Authenticator-App), nie mit API-Token. */
  nurAdmin: (methode: string, pfad: string, handler: Handler) => void;
  /** Löscht ein Konto mit allen Daten, vorher laufen die vorKontoLoeschen-Hooks aller Module. */
  kontoLoeschen: (userId: number) => void;
  db: DB;
  haupt: Buffer;
}

export interface JobOptionen {
  /** öffentliche Adresse der App (für Links), z. B. https://aufgaben.example.org */
  adresse?: string;
  jetzt?: Date;
}

export interface AlltagModul {
  name: string;
  routen?: (r: Registrar) => void;
  /** OpenAPI-Beschreibung je Route, Schlüssel „METHODE /pfad/{param}“ wie in openapi.ts (Pflicht: der Test findet undokumentierte Routen) */
  doku?: Record<string, Doku>;
  werkzeuge?: (h: McpHilfen) => Werkzeug[];
  /** wird alle 10 Minuten aufgerufen (z. B. Push-Mitteilungen); Fehler werden protokolliert */
  job?: (db: DB, haupt: Buffer, opt: JobOptionen) => Promise<void>;
  /**
   * Läuft, bevor ein Konto gelöscht wird (durch den Admin oder selbst), in derselben Transaktion,
   * z. B. um geteilte Daten zu übergeben. Ein Fehler bricht das Löschen ab.
   */
  vorKontoLoeschen?: (db: DB, haupt: Buffer, userId: number) => void;
}
