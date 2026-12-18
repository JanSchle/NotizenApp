// Zugänge für Personen: Typen und Konstanten für Server und Oberfläche.
// Ein Schlüssel gehört zu genau einer Person eines Benutzers. Damit holen die Tools dieser Person
// (Skripte, ein eigener Claude/MCP-Client) ihre Aufgaben beim Benutzer ab und schreiben zurück.

/** Präfix der Personen-Schlüssel, bewusst verschieden vom Präfix der Benutzer-Tokens (aufg_). */
export const PERSON_PRAEFIX = 'pers_';

/** REST-Pfad für Personen-Schlüssel (nur dort gelten sie) */
export const EXTERN_PFAD = '/api/extern';

/** Rechte eines Personen-Schlüssels; „notizen“ ist die Option „Notizen teilen“. */
export type PersonRecht = 'lesen' | 'schreiben' | 'notizen';
export const PERSON_RECHTE: PersonRecht[] = ['lesen', 'schreiben', 'notizen'];

export interface PersonZugang {
  id: number;
  person_id: number;
  name: string;
  /** Anfang des Schlüssels zum Wiedererkennen, z. B. pers_Ab3x */
  kennung: string;
  schreiben: boolean;
  /** Notizen des Besitzers an den Aufgaben werden mitgeliefert */
  notizen: boolean;
  created_at: string;
  last_used_at: string | null;
  expires_at: string | null;
  revoked_at: string | null;
}

/** Status aus Sicht der Person (siehe docs/extern.md) */
export type ExternStatus = 'offen' | 'wartet' | 'erledigt' | 'verworfen';

/** Wie die Person an der Aufgabe beteiligt ist */
export type ExternBezug = 'delegiert' | 'thema' | 'beteiligt';

export const MAX_KOMMENTAR = 2000;
export const MAX_THEMA_TITEL = 300;
export const MAX_SCHREIBEN_PRO_STUNDE = 100;
export const MAX_PERSON_ZUGAENGE = 5; // aktive Schlüssel je Person
