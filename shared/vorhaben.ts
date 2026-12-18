// Vorhaben: gemeinsame Themen mehrerer Benutzer (KONZEPT.md Abschnitt 21.2).
// Typen für Server und Oberfläche und die Ampel als reine Funktion.

import { plusTage } from './dates.ts';
import { parseErfassung } from './parse.ts';
import type { RollenDef } from './types.ts';

export type Ampel = 'gruen' | 'gelb' | 'rot';
export type VorhabenStatus = 'aktiv' | 'pausiert' | 'abgeschlossen';
export type VorhabenAufgabeStatus = 'offen' | 'wartet' | 'erledigt' | 'verworfen';
export type VerlaufArt = 'notiz' | 'entscheidung' | 'status' | 'system';

export const AMPELN: Ampel[] = ['gruen', 'gelb', 'rot'];
export const AMPEL_TEXT: Record<Ampel, string> = { gruen: 'Grün', gelb: 'Gelb', rot: 'Rot' };
export const VORHABEN_STATUS: VorhabenStatus[] = ['aktiv', 'pausiert', 'abgeschlossen'];
export const VORHABEN_STATUS_TEXT: Record<VorhabenStatus, string> = { aktiv: 'aktiv', pausiert: 'pausiert', abgeschlossen: 'abgeschlossen' };

/** Grenzen gegen versehentliche Massen-Anlage */
export const MAX_VORHABEN_JE_BENUTZER = 200;
export const MAX_MEILENSTEINE = 100;
export const MAX_VORHABEN_AUFGABEN = 1000;
export const MAX_VORHABEN_MITGLIEDER = 50;

/** Meilenstein mit Datum gelb, wenn er so viele Tage vor sich hat und noch offene Aufgaben hängen. */
export const AMPEL_VORLAUF_TAGE = 14;
/** Rot, wenn mehr als dieser Anteil der offenen Aufgaben überfällig ist. */
export const AMPEL_ANTEIL_ROT = 0.25;

export const istOffen = (s: VorhabenAufgabeStatus) => s === 'offen' || s === 'wartet';

export interface AmpelMeilenstein {
  id: number;
  datum: string;
  erledigt: boolean;
}
export interface AmpelAufgabe {
  status: VorhabenAufgabeStatus;
  faellig: string | null;
  meilenstein_id: number | null;
}

/**
 * Automatische Ampel:
 * - rot: ein offener Meilenstein ist überfällig oder mehr als 25 % der offenen Aufgaben sind überfällig
 * - gelb: ein offener Meilenstein ist innerhalb von 14 Tagen fällig und hat noch offene Aufgaben,
 *   oder irgendeine offene Aufgabe ist überfällig
 * - sonst grün
 */
export function ampelAuto(meilensteine: AmpelMeilenstein[], aufgaben: AmpelAufgabe[], heute: string): Ampel {
  const offen = aufgaben.filter((a) => istOffen(a.status));
  const ueberfaellig = offen.filter((a) => a.faellig !== null && a.faellig < heute);
  const offeneMs = meilensteine.filter((m) => !m.erledigt);
  if (offeneMs.some((m) => m.datum < heute)) return 'rot';
  if (offen.length > 0 && ueberfaellig.length / offen.length > AMPEL_ANTEIL_ROT) return 'rot';
  const grenze = plusTage(heute, AMPEL_VORLAUF_TAGE);
  if (offeneMs.some((m) => m.datum >= heute && m.datum <= grenze && offen.some((a) => a.meilenstein_id === m.id))) return 'gelb';
  if (ueberfaellig.length > 0) return 'gelb';
  return 'gruen';
}

// ---------- Daten für die Oberfläche ----------

export interface VorhabenMitglied {
  user_id: number;
  name: string;
  seit: string;
  verantwortlich: boolean;
}

/** Person ohne eigenes Konto, eingebunden über ihren Zugang für Tools (Personen-Schlüssel) */
export interface VorhabenPerson {
  person_id: number;
  name: string;
  seit: string;
  /** Mitglied, zu dessen Personen sie gehört (nur der kann sie verwalten, ihr Schlüssel gehört zu seinem Konto) */
  eingebunden_von: number;
  eingebunden_von_name: string;
}

export interface VorhabenMeilenstein {
  id: number;
  titel: string;
  notiz: string;
  datum: string;
  erledigt_at: string | null;
  pos: number;
}

export interface VorhabenAufgabe {
  id: number;
  vorhaben_id: number;
  meilenstein_id: number | null;
  titel: string;
  notiz: string;
  /** zuständiges Mitglied, sonst null (dann ggf. zustaendig_name als freier Name) */
  zustaendig_id: number | null;
  /** zuständige eingebundene Person (ohne Konto), sonst null */
  zustaendig_person_id: number | null;
  /** Anzeigename des Mitglieds bzw. der Person bzw. frei eingetragener Name; leer = niemand */
  zustaendig_name: string;
  /** Abnahme: von einer eingebundenen Person als erledigt gemeldet (Zeitpunkt, Name), wartet auf Abnehmen oder Zurückgeben */
  gemeldet_at: string | null;
  gemeldet_von: string | null;
  status: VorhabenAufgabeStatus;
  prio: 0 | 1 | 2;
  faellig: string | null;
  erledigt_at: string | null;
  erstellt_von: number | null;
  created_at: string;
  updated_at: string;
}

export interface VorhabenVerlauf {
  id: number;
  user_id: number | null;
  autor: string;
  art: VerlaufArt;
  datum: string;
  text: string;
  /** nur bei Entscheidungen */
  begruendung?: string;
  entschieden_von?: string;
  created_at: string;
}

/** Zeile der Liste (ohne Aufgaben und Verlauf). */
export interface VorhabenKurz {
  id: number;
  name: string;
  ziel: string;
  status: VorhabenStatus;
  von: string | null;
  bis: string | null;
  /** wirksame Ampel (von Hand gesetzt, sonst automatisch) */
  ampel: Ampel;
  ampel_auto: Ampel;
  ampel_manuell: Ampel | null;
  ampel_kommentar: string;
  verantwortlich_id: number;
  verantwortlich_name: string;
  rolle: 'verantwortlich' | 'mitglied';
  mitglieder: number;
  naechster_meilenstein: { id: number; titel: string; datum: string } | null;
  offen: number;
  ueberfaellig: number;
  /** offene Aufgaben, für die ich zuständig bin */
  meine_offen: number;
}

export interface VorhabenDetail extends VorhabenKurz {
  /** meine Benutzer-Id (eigene Einträge, Austreten) */
  ich: number;
  mitglieder_liste: VorhabenMitglied[];
  /** eingebundene Personen ohne Konto (Zugang für Tools) */
  personen_liste: VorhabenPerson[];
  meilensteine: VorhabenMeilenstein[];
  aufgaben: VorhabenAufgabe[];
  verlauf: VorhabenVerlauf[];
}

/** Meine Vorhaben-Aufgabe mit Kennzeichen des Vorhabens (Heute, Kalender). */
export interface MeineVorhabenAufgabe extends VorhabenAufgabe {
  vorhaben_name: string;
}

/** Meilenstein eines meiner Vorhaben für den Kalender. */
export interface KalenderMeilenstein {
  id: number;
  vorhaben_id: number;
  vorhaben_name: string;
  titel: string;
  datum: string;
  erledigt: boolean;
}

// ---------- Kurzschrift für Vorhaben-Aufgaben ----------

/** Wer in einem Vorhaben zuständig sein kann: Mitglied (App-Benutzer) oder eingebundene Person ohne Konto */
export interface VorhabenBeteiligter {
  art: 'mitglied' | 'person';
  /** user_id bzw. person_id */
  id: number;
  name: string;
}

export interface VorhabenKurzschrift {
  titel: string;
  faellig: string | null;
  prio: 0 | 1 | 2;
  /** gefundener Beteiligter aus >Name bzw. @Name */
  zustaendig: VorhabenBeteiligter | null;
  /** >Name bzw. @Name ohne Treffer unter den Beteiligten: als freier Name übernommen */
  zustaendig_frei: string | null;
}

/**
 * Dieselbe Kurzschrift wie überall in der App: „>Martina Lagebild bis fr !“. >Name (oder @Name) macht ein Mitglied
 * bzw. eine eingebundene Person zuständig, Datumsangaben wie „bis fr“, „15.1.“, „kw3“, „+3“ setzen die Fälligkeit,
 * ! und !! die Priorität. Ein vorangestellter Rollenbuchstabe wird ignoriert (Vorhaben haben keine Rollen).
 */
export function parseVorhabenKurzschrift(text: string, beteiligte: VorhabenBeteiligter[], basis: string, rollen: RollenDef[] = []): VorhabenKurzschrift {
  const lite = beteiligte.map((b, i) => ({ id: i + 1, name: b.name, kuerzel: '', beziehung: 'kollege' as const, aktiv: true }));
  const e = parseErfassung(text, lite, basis, rollen);
  const ref = e.wartetAuf ?? e.bezug ?? null;
  const treffer = ref?.id != null ? beteiligte[ref.id - 1] : null;
  const frei = ref && !treffer ? ref.roh.charAt(0).toUpperCase() + ref.roh.slice(1) : null;
  return { titel: e.titel || text.trim(), faellig: e.faellig, prio: e.prio, zustaendig: treffer ?? null, zustaendig_frei: frei };
}
