// Gemeinsame Typen für Server und Oberfläche.

import type { Wiederholung } from './wiederholung.ts';
import type { Regeltermin } from './termin.ts';
export type { Wiederholung } from './wiederholung.ts';
export type { Regeltermin } from './termin.ts';

// Rollen sind je Benutzer einstellbar. Ein Buchstabe A–Z ist der Code, der in der Kurzschrift
// als erstes Wort steht und an der Aufgabe gespeichert wird.
export type Rolle = string;

export interface RollenDef {
  code: string; // A–Z
  name: string; // z. B. "Kaufmännische Leitung"
  kurz: string; // z. B. "Kaufmännisch"
  farbe: string; // #rrggbb
  beziehung: Beziehung[]; // Personen dieser Beziehung bringen die Rolle mit (Chef → C)
}

export const MAX_ROLLEN = 8;

/** Farbauswahl passend zum Farbstil der App, auf hellem und dunklem Grund lesbar. */
export const ROLLEN_FARBEN = ['#447c92', '#68a2b9', '#6f6f6f', '#2c5a6c', '#a9a9a9', '#003460', '#5e8c7a', '#b07a2a'];

/** Die ursprünglichen fünf Rollen (Bestand von Benutzer 1). */
export const STANDARD_ROLLEN: RollenDef[] = [
  { code: 'K', name: 'Kaufmännische Leitung', kurz: 'Kaufmännisch', farbe: '#447c92', beziehung: [] },
  { code: 'P', name: 'Personalvorgesetzter', kurz: 'Personal', farbe: '#68a2b9', beziehung: ['mitarbeiter'] },
  { code: 'C', name: 'Mitarbeiter des Chefs', kurz: 'Chef', farbe: '#6f6f6f', beziehung: ['chef'] },
  { code: 'S', name: 'Experte technische Security', kurz: 'Security', farbe: '#2c5a6c', beziehung: [] },
  { code: 'X', name: 'Privat', kurz: 'Privat', farbe: '#a9a9a9', beziehung: ['privat'] },
];

/** Vorlage für neue Konten, solange der Admin keine andere festlegt. */
export const VORLAGE_ROLLEN: RollenDef[] = [
  { code: 'A', name: 'Eigene Aufgaben', kurz: 'Arbeit', farbe: '#447c92', beziehung: [] },
  { code: 'T', name: 'Team und Führung', kurz: 'Team', farbe: '#68a2b9', beziehung: ['mitarbeiter'] },
  { code: 'C', name: 'Für die Führungskraft', kurz: 'Chef', farbe: '#6f6f6f', beziehung: ['chef'] },
  { code: 'X', name: 'Privat', kurz: 'Privat', farbe: '#a9a9a9', beziehung: ['privat'] },
];

export function rollenDef(rollen: RollenDef[], code: string): RollenDef {
  return rollen.find((r) => r.code === code) ?? { code, name: code, kurz: code, farbe: '#888888', beziehung: [] };
}

export type Status = 'offen' | 'wartet' | 'erledigt' | 'verworfen';
export type Art = 'aufgabe' | 'thema';
export type Beziehung = 'mitarbeiter' | 'chef' | 'kollege' | 'kunde' | 'privat' | 'sonstige';

export const BEZIEHUNGEN: Record<Beziehung, string> = {
  mitarbeiter: 'Mitarbeiter',
  chef: 'Chef',
  kollege: 'Kollege',
  kunde: 'Kunde',
  privat: 'Privat',
  sonstige: 'Sonstige',
};

export interface Person {
  id: number;
  name: string;
  kuerzel: string;
  bereich: string;
  beziehung: Beziehung;
  aktiv: boolean;
  /** Verknüpfter App-Benutzer (Kollege mit eigenem Konto), sonst null. */
  benutzer_id?: number | null;
  /** Anzeigename des verknüpften App-Benutzers. */
  benutzer_name?: string | null;
  /** Der verknüpfte App-Benutzer empfängt zurzeit Zuweisungen (Konto aktiv und eingewilligt). */
  zuweisbar?: boolean;
  /** Runde (z. B. Weekly, Teamrunde): Ids der Mitglieder. Leer bzw. fehlend = einzelne Person. */
  mitglieder?: number[];
  /** Anrede im Nachhak-Text */
  anrede?: 'du' | 'sie';
  /** Übliche Nachhakfrist in Werktagen (1–60); null bzw. fehlend = Standard der App (shared/nachhakfrist.ts) */
  nachhak_tage?: number | null;
}

/**
 * Regeltermin als eigener Eintrag (z. B. Weekly mittwochs 13:00, Jour fixe donnerstags 9:30),
 * je Woche anpassbar. Optional mit Person oder Runde: dann gibt es Agenda und Gesprächsmodus.
 */
export interface Termin {
  id: number;
  /** eigener Titel; leer = Name der Person bzw. Runde */
  titel: string;
  person_id: number | null;
  regel: Regeltermin;
  aktiv: boolean;
  /** an diesem Tag von Hand von „Heute“ entfernt (YYYY-MM-DD) */
  ausgeblendet_am: string | null;
}

export const MAX_TERMINE = 50;

export const istRunde = (p: Pick<Person, 'mitglieder'>): boolean => (p.mitglieder?.length ?? 0) > 0;
export const MAX_MITGLIEDER = 30;

export interface Aufgabe {
  id: number;
  titel: string;
  notiz: string;
  rolle: Rolle;
  art: Art;
  status: Status;
  prio: 0 | 1 | 2;
  faellig: string | null; // YYYY-MM-DD
  person_id: number | null; // Hauptperson = personen[0] (bei Themen die Agenda-Person)
  /** Alle betroffenen Personen in Reihenfolge, die erste ist person_id. Themen stehen auf der Agenda jeder dieser Personen. */
  personen: number[];
  wartet_auf_id: number | null; // delegiert an
  /** Unteraufgabe von (Eltern-Aufgabe), sonst null. */
  parent_id: number | null;
  /** Diese Aufgabe hängt von den genannten Aufgaben ab: blockiert, solange eine davon offen ist oder wartet. */
  haengt_von: number[];
  nachhaken: string | null; // YYYY-MM-DD
  delegiert_at: string | null;
  termin: string; // Termin-Kontext, aus dem die Aufgabe stammt
  termin_datum: string | null;
  vertraulich: boolean;
  fokus: string | null; // Datum, für das die Aufgabe als Top 3 markiert ist
  tags: string[];
  quelle: string;
  created_at: string;
  updated_at: string;
  erledigt_at: string | null;
  /** Nur bei Zugriff per API-Token ohne Recht „vertraulich“: Inhalte sind verdeckt. */
  verdeckt?: boolean;
  /** Zuweisung an einen Kollegen in der App (an_name) bzw. von einem Kollegen erhalten (von_name). */
  zuweisung?: ZuweisungInfo;
  /** Wiederkehrend: beim Erledigen legt der Server die nächste Aufgabe der Serie an. */
  wiederholung: Wiederholung | null;
  /** Id der ersten Aufgabe der Serie (null bei der ersten selbst und bei einmaligen). */
  serie_id: number | null;
  /** Liegengebliebenes: bis zu diesem Tag nicht danach fragen. */
  ruhe_bis: string | null;
  /** Chef-Mappe: Kategorie eines Themas (entscheiden, eskalieren, informieren). */
  mappe: Mappe | null;
  /** Zuletzt nachgehakt (Zeitpunkt) und wie oft insgesamt. */
  nachgehakt_at: string | null;
  nachgehakt_n: number;
  /** Abnahme: von einem Mitarbeiter als erledigt gemeldet (Zeitpunkt, Person), wartet auf Abnehmen oder Zurückgeben. */
  gemeldet_at: string | null;
  gemeldet_person: number | null;
}

export type Mappe = 'entscheiden' | 'eskalieren' | 'informieren';
export const MAPPEN: Record<Mappe, string> = {
  entscheiden: 'Entscheiden lassen',
  eskalieren: 'Eskalieren',
  informieren: 'Informieren',
};

// ---------- Zuweisungen an Kollegen in der App ----------

export type ZuweisungStatus = 'offen' | 'angenommen' | 'abgelehnt' | 'zurueckgezogen' | 'erledigt' | 'verworfen';

/**
 * Zuweisung an einer Aufgabe. Beim Absender: `an_name` mit `status` (nach einer Ablehnung mit `grund`)
 * und dem Fortschritt der Unteraufgaben, die der Empfänger angelegt hat (nur Zahlen, keine Titel).
 * Beim Empfänger: `von_name`. Hat eine erhaltene Aufgabe zusätzlich eine ausgehende Zuweisung,
 * stehen beide Namen da; `id` und `status` gehören dann zur ausgehenden.
 */
export interface ZuweisungInfo {
  id: number;
  status: ZuweisungStatus;
  an_name?: string;
  von_name?: string;
  grund?: string;
  unteraufgaben?: { erledigt: number; gesamt: number };
}

/** Offene Zuweisung beim Empfänger (zum Annehmen oder Ablehnen). */
export interface EingehendeZuweisung {
  id: number;
  status: ZuweisungStatus;
  von_name: string;
  titel: string;
  notiz: string;
  faellig: string | null;
  vertraulich: boolean;
  /** Nur bei API-Token ohne Recht „vertraulich“: Titel und Notiz verdeckt. */
  verdeckt?: boolean;
  created_at: string;
  /** Vorbelegung beim Annehmen: Rolle aus der Beziehung der mit dem Absender verknüpften Person, sonst die erste Rolle. */
  vorschlag: { rolle: string; person_id: number | null };
}

/** Höchstens so viele offene Zuweisungen je Empfänger. */
export const MAX_OFFENE_ZUWEISUNGEN = 200;
/** Höchstens so viele neue Zuweisungen je Absender und Stunde. */
export const MAX_ZUWEISUNGEN_JE_STUNDE = 50;

export interface Eintrag {
  id: number;
  task_id: number;
  text: string;
  quelle: string;
  created_at: string;
}

export type AufgabeEingabe = Partial<
  Omit<Aufgabe, 'id' | 'created_at' | 'updated_at' | 'erledigt_at' | 'delegiert_at' | 'zuweisung' | 'serie_id' | 'nachgehakt_at' | 'nachgehakt_n' | 'gemeldet_at' | 'gemeldet_person'>
> & {
  titel?: string;
  /** true (mit wartet_auf_id): in der App des verknüpften Kollegen zuweisen; false: Zuweisung zurückziehen, die Delegation bleibt. */
  zuweisen?: boolean;
};

/** Höchstwerte für Verknüpfungen je Aufgabe. */
export const MAX_PERSONEN_JE_AUFGABE = 20;
export const MAX_ABHAENGIGKEITEN = 20;
/** Unteraufgaben dürfen höchstens so tief verschachtelt sein (1 = nur Haupt- und Unteraufgabe). */
export const MAX_TIEFE = 3;
