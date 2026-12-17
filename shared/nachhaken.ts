// Texte für Gespräche und Nachfragen, gemeinsam für Server (REST, MCP) und Oberfläche:
// - Sammel-Nachhaken: fertiger Text je Person für Teams oder Outlook
// - Gesprächsprotokoll: Aufbau (JSON, verschlüsselt gespeichert) und kopierfertiger Text
// - Chef-Mappe: Themen nach Entscheiden, Eskalieren, Informieren
// Reine Funktionen ohne Zugriff auf Server oder Browser.

import type { Aufgabe, Mappe, Person } from './types.ts';
import { MAPPEN, istRunde } from './types.ts';
import { isoTag } from './dates.ts';

// ---------- Sammel-Nachhaken ----------

export type NachhakAufgabe = Pick<Aufgabe, 'id' | 'titel' | 'faellig' | 'delegiert_at' | 'vertraulich'>;

const WT = ['So', 'Mo', 'Di', 'Mi', 'Do', 'Fr', 'Sa'];

/** 2026-12-18 → „18.12.“ */
export function tagMonat(iso: string): string {
  const [, m, d] = iso.slice(0, 10).split('-');
  return `${d}.${m}.`;
}

/** 2026-12-18 → „Fr 18.12.“ */
export function wochentagTag(iso: string): string {
  const [y, m, d] = iso.slice(0, 10).split('-').map(Number);
  return `${WT[new Date(y, m - 1, d).getDay()]} ${tagMonat(iso)}`;
}

/** „Lagebild SOC (seit 11.12., fällig Fr 18.12.)“ */
export function nachhakZeile(a: Pick<NachhakAufgabe, 'titel' | 'faellig' | 'delegiert_at'>): string {
  const zusatz: string[] = [];
  if (a.delegiert_at) zusatz.push(`seit ${tagMonat(isoTag(new Date(a.delegiert_at)))}`);
  if (a.faellig) zusatz.push(`fällig ${wochentagTag(a.faellig)}`);
  return `${a.titel.trim()}${zusatz.length ? ` (${zusatz.join(', ')})` : ''}`;
}

export interface NachhakTextOptionen {
  person: Pick<Person, 'name' | 'anrede' | 'mitglieder'>;
  aufgaben: Pick<NachhakAufgabe, 'titel' | 'faellig' | 'delegiert_at'>[];
  /** Anzeigename des Benutzers für den Gruß */
  absender: string;
}

/**
 * Nachhak-Text für eine Person (oder Runde) und die genannten Aufgaben. Welche Aufgaben
 * hineinkommen (vertrauliche standardmäßig nicht), entscheidet der Aufrufer.
 */
export function nachhakText({ person, aufgaben, absender }: NachhakTextOptionen): string {
  const sie = person.anrede === 'sie';
  const runde = istRunde(person);
  const anrede = runde ? 'Hallo zusammen,' : `Hallo ${sie ? person.name.trim() : person.name.trim().split(/\s+/)[0]},`;
  const einleitung = aufgaben.length === 1 ? 'kurzer Stand-Check zu folgendem Punkt:' : 'kurzer Stand-Check zu folgenden Punkten:';
  const bitte = sie ? 'Geben Sie mir bitte kurz Bescheid, wie der Stand ist.' : runde ? 'Gebt mir bitte kurz Bescheid, wie der Stand ist.' : 'Gib mir bitte kurz Bescheid, wie der Stand ist.';
  return [anrede, '', einleitung, ...aufgaben.map((a) => `• ${nachhakZeile(a)}`), '', bitte, '', 'Danke und Gruß', absender.trim()].join('\n').trimEnd();
}

/** Aufgaben, die auf die Person warten (Status „wartet“, delegiert an sie), nach Nachhak-Datum. */
export function wartetAufPerson<T extends Pick<Aufgabe, 'status' | 'wartet_auf_id' | 'nachhaken' | 'id'>>(aufgaben: T[], personId: number): T[] {
  return aufgaben
    .filter((a) => a.status === 'wartet' && a.wartet_auf_id === personId)
    .sort((a, b) => (a.nachhaken ?? '9999').localeCompare(b.nachhaken ?? '9999') || a.id - b.id);
}

/** „Nachgehakt (2. Mal)“ für den Verlauf. */
export const nachgehaktEintrag = (n: number) => `Nachgehakt (${n}. Mal)`;

// ---------- Gesprächsprotokoll ----------

export interface ProtokollPunkt {
  /** Id der Aufgabe bzw. des Themas, falls vorhanden */
  id?: number;
  titel: string;
  /** Ergebnis, Stand oder Notiz */
  notiz?: string;
  /** bei Punkten von Mitgliedern einer Runde bzw. neuen Aufgaben: wer */
  wer?: string;
}

/** Inhalt eines Gesprächsprotokolls (als JSON verschlüsselt gespeichert). */
export interface Protokoll {
  /** z. B. „Weekly Führungskräfte“ oder „1:1 Martina“ */
  titel: string;
  teilnehmer: string[];
  besprochen: ProtokollPunkt[];
  vertagt: ProtokollPunkt[];
  /** Delegiertes, dessen Stand abgefragt wurde */
  stand: ProtokollPunkt[];
  /** neue Aufgaben und Zusagen */
  neu: ProtokollPunkt[];
  /** Entscheidungen (titel = Entscheidung, notiz = Begründung, wer = entschieden von, id = Eintrag im Entscheidungslog); fehlt in älteren Protokollen */
  entscheidungen?: ProtokollPunkt[];
  notizen: string;
}

/** Ein gespeichertes Gespräch; ohne Recht „vertraulich“ fehlt das Protokoll. */
export interface Gespraech {
  id: number;
  person_id: number | null;
  beginn: string;
  ende: string | null;
  protokoll?: Protokoll;
}

export const MAX_PROTOKOLL_PUNKTE = 200;
export const MAX_PROTOKOLL_ZEICHEN = 200_000;

const deZeit = (iso: string) => {
  const d = new Date(iso);
  return `${String(d.getDate()).padStart(2, '0')}.${String(d.getMonth() + 1).padStart(2, '0')}.${d.getFullYear()}, ${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
};

const punktText = (p: ProtokollPunkt, trenner = ': ') => `• ${p.titel}${p.wer ? ` (${p.wer})` : ''}${p.notiz?.trim() ? `${trenner}${p.notiz.trim()}` : ''}`;

/** Kopierfertiger Text: Datum, Teilnehmer, Besprochen mit Ergebnissen, Vertagt, Stand, Neue Aufgaben und Zusagen, Notizen. */
export function protokollText(p: Protokoll, beginn: string, ende: string | null): string {
  const zeilen: string[] = [`Protokoll ${p.titel}`.trim(), ''];
  let datum = deZeit(beginn);
  if (ende) {
    const min = Math.max(0, Math.round((Date.parse(ende) - Date.parse(beginn)) / 60000));
    datum += `–${deZeit(ende).slice(-5)} (${min} min)`;
  }
  zeilen.push(`Datum: ${datum}`);
  if (p.teilnehmer.length) zeilen.push(`Teilnehmer: ${p.teilnehmer.join(', ')}`);
  const block = (titel: string, punkte: ProtokollPunkt[]) => {
    if (!punkte.length) return;
    zeilen.push('', `${titel}:`, ...punkte.map((x) => punktText(x)));
  };
  block('Besprochen', p.besprochen);
  block('Vertagt', p.vertagt);
  block('Stand delegierter Aufgaben', p.stand);
  block('Neue Aufgaben und Zusagen', p.neu);
  if (p.entscheidungen?.length) zeilen.push('', 'Entscheidungen:', ...p.entscheidungen.map((x) => punktText(x, ', Begründung: ')));
  if (p.notizen.trim()) zeilen.push('', 'Notizen:', p.notizen.trim());
  return zeilen.join('\n');
}

/** Prüft und normalisiert ein Protokoll aus fremder Quelle (REST, MCP); wirft Error mit deutscher Meldung. */
export function pruefeProtokoll(roh: unknown): Protokoll {
  if (!roh || typeof roh !== 'object' || Array.isArray(roh)) throw new Error('protokoll: Objekt erwartet');
  const o = roh as Record<string, unknown>;
  const text = (v: unknown, feld: string, max: number): string => {
    if (v === undefined || v === null) return '';
    if (typeof v !== 'string') throw new Error(`${feld}: Text erwartet`);
    if (v.length > max) throw new Error(`${feld} ist zu lang`);
    return v.trim();
  };
  const punkte = (v: unknown, feld: string): ProtokollPunkt[] => {
    if (v === undefined || v === null) return [];
    if (!Array.isArray(v)) throw new Error(`${feld}: Liste erwartet`);
    if (v.length > MAX_PROTOKOLL_PUNKTE) throw new Error(`${feld}: höchstens ${MAX_PROTOKOLL_PUNKTE} Punkte`);
    return v.map((x, i) => {
      const e = typeof x === 'string' ? { titel: x } : x;
      if (!e || typeof e !== 'object' || Array.isArray(e)) throw new Error(`${feld}[${i}]: Objekt mit titel erwartet`);
      const r = e as Record<string, unknown>;
      const titel = text(r.titel, `${feld}[${i}].titel`, 500);
      if (!titel) throw new Error(`${feld}[${i}]: titel fehlt`);
      const p: ProtokollPunkt = { titel };
      if (r.id !== undefined && r.id !== null) {
        if (typeof r.id !== 'number' || !Number.isInteger(r.id)) throw new Error(`${feld}[${i}].id: ganze Zahl erwartet`);
        p.id = r.id;
      }
      const notiz = text(r.notiz ?? r.ergebnis, `${feld}[${i}].notiz`, 5000);
      if (notiz) p.notiz = notiz;
      const wer = text(r.wer, `${feld}[${i}].wer`, 100);
      if (wer) p.wer = wer;
      return p;
    });
  };
  const teilnehmer = o.teilnehmer === undefined || o.teilnehmer === null ? [] : o.teilnehmer;
  if (!Array.isArray(teilnehmer) || teilnehmer.length > 50 || teilnehmer.some((t) => typeof t !== 'string' || t.length > 100))
    throw new Error('teilnehmer: Liste von Namen erwartet (höchstens 50)');
  const p: Protokoll = {
    titel: text(o.titel, 'titel', 200),
    teilnehmer: (teilnehmer as string[]).map((t) => t.trim()).filter(Boolean),
    besprochen: punkte(o.besprochen, 'besprochen'),
    vertagt: punkte(o.vertagt, 'vertagt'),
    stand: punkte(o.stand, 'stand'),
    neu: punkte(o.neu, 'neu'),
    notizen: text(o.notizen, 'notizen', 50_000),
  };
  // Entscheidungen erst seit dem Entscheidungslog; leer oder fehlend bleibt das Feld weg
  const entscheidungen = punkte(o.entscheidungen, 'entscheidungen');
  if (entscheidungen.length) p.entscheidungen = entscheidungen;
  if (JSON.stringify(p).length > MAX_PROTOKOLL_ZEICHEN) throw new Error('Protokoll ist zu lang');
  return p;
}

// ---------- Chef-Mappe ----------

export const MAPPEN_REIHENFOLGE: Mappe[] = ['entscheiden', 'eskalieren', 'informieren'];

/** Themen nach Kategorie der Chef-Mappe; Themen ohne Kategorie fallen weg. */
export function mappeGruppen<T extends Pick<Aufgabe, 'mappe'>>(themen: T[]): { mappe: Mappe; titel: string; themen: T[] }[] {
  return MAPPEN_REIHENFOLGE.map((m) => ({ mappe: m, titel: MAPPEN[m], themen: themen.filter((a) => a.mappe === m) })).filter((g) => g.themen.length);
}

/** Mappe als Text zum Kopieren (z. B. für die Einladung zum Jour fixe). */
export function mappeText(name: string, themen: Pick<Aufgabe, 'mappe' | 'titel' | 'faellig'>[], tag: string): string {
  const zeilen = [`Mappe für ${name}, Stand ${tagMonat(tag)}${tag.slice(0, 4)}`];
  for (const g of mappeGruppen(themen)) {
    zeilen.push('', `${g.titel}:`, ...g.themen.map((a) => `• ${a.titel.trim()}${a.faellig ? ` (bis ${wochentagTag(a.faellig)})` : ''}`));
  }
  return zeilen.join('\n');
}
