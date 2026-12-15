// Sicherung auf dem Mac: verschlüsselte Sicherung vom Server holen und im Benutzerverzeichnis
// ablegen, auflisten, prüfen, einspielen und nach dem Tagesabschluss automatisch abholen.
//
// Die Dateien sind mit dem Datenschlüssel des Benutzers verschlüsselt und nur über den Server
// wieder lesbar. Ablage standardmäßig in ~/Aufgaben-Sicherungen (Ordner 0700, Dateien 0600).
//
// Umgebungsvariablen (zusätzlich zu verbindung.ts):
//   AUFGABEN_SICHERUNG_DIR       Ablageordner, Standard ~/Aufgaben-Sicherungen
//   AUFGABEN_SICHERUNG_BEHALTEN  Anzahl aufzubewahrender Sicherungen, Standard 60

import { chmodSync, existsSync, mkdirSync, readFileSync, readdirSync, renameSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { basename, isAbsolute, join, resolve } from 'node:path';
import type { Verbindung } from './verbindung.ts';

export const ENDUNG = '.sicherung.json';
const BESTAETIGUNG = 'ALLES ERSETZEN';
const STATUS_DATEI = '.auto-status.json';

export interface Anzahl {
  aufgaben: number;
  eintraege: number;
  personen: number;
  einstellungen: number;
}

export interface SicherungsInfo {
  datei: string; // voller Pfad
  name: string;
  erstellt: string;
  benutzer: string;
  anzahl: Anzahl | null;
  groesse: number;
}

export type Anlass = 'manuell' | 'tagesabschluss' | 'vor-einspielen';

export function ordner(): string {
  return resolve(process.env.AUFGABEN_SICHERUNG_DIR || join(homedir(), 'Aufgaben-Sicherungen'));
}

function sichereOrdner(): string {
  const d = ordner();
  mkdirSync(d, { recursive: true, mode: 0o700 });
  chmodSync(d, 0o700);
  return d;
}

const behalten = () => Math.max(1, Number(process.env.AUFGABEN_SICHERUNG_BEHALTEN) || 60);

/** Lokales Datum YYYY-MM-DD. */
function tag(d: Date): string {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

/** Holt eine Sicherung vom Server und legt sie im Ablageordner ab. */
export async function erstellen(v: Verbindung, anlass: Anlass = 'manuell'): Promise<SicherungsInfo> {
  const r = await v.anfrage('GET', '/api/sicherung');
  if (r.status >= 400) {
    let meldung = `HTTP ${r.status}`;
    try {
      meldung = JSON.parse(r.text).fehler ?? meldung;
    } catch {
      /* kein JSON */
    }
    throw new Error(`Sicherung nicht erstellt: ${meldung}`);
  }
  const kopf = JSON.parse(r.text);
  if (kopf?.format !== 'aufgaben-sicherung' || typeof kopf.daten !== 'string') throw new Error('Server lieferte keine Sicherungsdatei');
  const d = sichereOrdner();
  const zeit = String(kopf.erstellt).slice(0, 19).replace(/[:T]/g, '-');
  const name = `aufgaben-${String(kopf.benutzer).replace(/[^\w.-]/g, '_')}-${zeit}${anlass === 'manuell' ? '' : `-${anlass}`}${ENDUNG}`;
  const ziel = join(d, name);
  const tmp = `${ziel}.tmp`;
  writeFileSync(tmp, r.text, { mode: 0o600 });
  renameSync(tmp, ziel); // erst vollständig geschrieben, dann sichtbar
  aufraeumen();
  return { datei: ziel, name, erstellt: kopf.erstellt, benutzer: kopf.benutzer, anzahl: kopf.anzahl ?? null, groesse: Buffer.byteLength(r.text) };
}

export function auflisten(): SicherungsInfo[] {
  const d = ordner();
  if (!existsSync(d)) return [];
  const liste: SicherungsInfo[] = [];
  for (const name of readdirSync(d)) {
    if (!name.endsWith(ENDUNG)) continue;
    const datei = join(d, name);
    try {
      const kopf = JSON.parse(readFileSync(datei, 'utf8'));
      liste.push({ datei, name, erstellt: kopf.erstellt, benutzer: kopf.benutzer, anzahl: kopf.anzahl ?? null, groesse: statSync(datei).size });
    } catch {
      /* fremde oder beschädigte Datei überspringen */
    }
  }
  return liste.sort((a, b) => b.erstellt.localeCompare(a.erstellt));
}

/** Löscht die ältesten Sicherungen über der Aufbewahrungszahl. */
export function aufraeumen(): string[] {
  const weg = auflisten().slice(behalten());
  for (const s of weg) rmSync(s.datei, { force: true });
  return weg.map((s) => s.name);
}

/**
 * Löst eine Dateiangabe auf. nurAblage: nur Dateinamen aus dem Ablageordner (für MCP-Werkzeuge,
 * damit ein Sprachmodell keine beliebigen Dateien des Macs an den Server schicken kann).
 */
export function loeseDatei(angabe: string, nurAblage: boolean): string {
  if (!angabe) throw new Error('Datei angeben');
  if (nurAblage) {
    if (basename(angabe) !== angabe || !angabe.endsWith(ENDUNG)) throw new Error(`Nur Dateinamen aus ${ordner()} mit Endung ${ENDUNG}`);
    return join(ordner(), angabe);
  }
  return isAbsolute(angabe) ? angabe : existsSync(angabe) ? resolve(angabe) : join(ordner(), angabe);
}

export async function pruefen(v: Verbindung, datei: string): Promise<unknown> {
  return v.json('POST', '/api/sicherung/pruefen', readFileSync(datei, 'utf8'));
}

/** Spielt eine Sicherung ein; vorher wird der aktuelle Stand gesichert. */
export async function einspielen(v: Verbindung, datei: string): Promise<{ vorher_gesichert: string; ergebnis: unknown }> {
  const inhalt = JSON.parse(readFileSync(datei, 'utf8'));
  await v.json('POST', '/api/sicherung/pruefen', inhalt); // passt sie zu diesem Benutzer?
  const vorher = await erstellen(v, 'vor-einspielen');
  const ergebnis = await v.json('POST', '/api/sicherung/einspielen', { sicherung: inhalt, bestaetigung: BESTAETIGUNG });
  return { vorher_gesichert: vorher.datei, ergebnis };
}

/**
 * Für den Hintergrunddienst: Ist heute (oder gestern) der Tagesabschluss gemacht worden und
 * seitdem keine Sicherung abgeholt, wird jetzt eine erstellt. Liefert die neue Sicherung oder null.
 */
export async function auto(v: Verbindung, jetzt = new Date()): Promise<SicherungsInfo | null> {
  const statusDatei = join(sichereOrdner(), STATUS_DATEI);
  let status: { tagesabschluss?: string } = {};
  try {
    status = JSON.parse(readFileSync(statusDatei, 'utf8'));
  } catch {
    /* erster Lauf */
  }
  const gestern = new Date(jetzt);
  gestern.setDate(gestern.getDate() - 1);
  let neuester: string | null = null;
  for (const t of [tag(jetzt), tag(gestern)]) {
    const r = await v.json<{ value: string | null }>('GET', `/api/einstellungen/${encodeURIComponent(`tagesabschluss:${t}`)}`);
    if (r?.value && (!neuester || r.value > neuester)) neuester = r.value;
  }
  if (!neuester || (status.tagesabschluss && status.tagesabschluss >= neuester)) return null;
  const s = await erstellen(v, 'tagesabschluss');
  writeFileSync(statusDatei, JSON.stringify({ tagesabschluss: neuester, sicherung: s.name }), { mode: 0o600 });
  return s;
}

// ---------- MCP-Werkzeuge (nur im stdio-Server, weil sie Dateien auf dem Mac schreiben) ----------

export const LOKALE_WERKZEUGE = [
  {
    name: 'sicherung_erstellen',
    title: 'Sicherung erstellen',
    description: `[schreibt lokal] Holt eine verschlüsselte Sicherung aller Aufgaben, Personen, des Verlaufs und der Einstellungen vom Server und legt sie auf diesem Mac ab (${'~'}/Aufgaben-Sicherungen bzw. AUFGABEN_SICHERUNG_DIR). Nach jedem Tagesabschluss aufrufen.`,
    inputSchema: { type: 'object', properties: {}, additionalProperties: false },
    annotations: { title: 'Sicherung erstellen', readOnlyHint: false, destructiveHint: false, idempotentHint: false, openWorldHint: false },
  },
  {
    name: 'sicherungen_auflisten',
    title: 'Sicherungen auflisten',
    description: 'Listet die lokal abgelegten Sicherungen, neueste zuerst, mit Zeitpunkt und Anzahl der Datensätze.',
    inputSchema: { type: 'object', properties: {}, additionalProperties: false },
    annotations: { title: 'Sicherungen auflisten', readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false },
  },
  {
    name: 'sicherung_pruefen',
    title: 'Sicherung prüfen',
    description: 'Prüft eine lokale Sicherung mit dem Server (passt sie zu diesem Benutzer, wie viele Datensätze), ohne etwas zu ändern.',
    inputSchema: {
      type: 'object',
      properties: { datei: { type: 'string', description: 'Dateiname aus sicherungen_auflisten' } },
      required: ['datei'],
      additionalProperties: false,
    },
    annotations: { title: 'Sicherung prüfen', readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false },
  },
  {
    name: 'sicherung_einspielen',
    title: 'Sicherung einspielen',
    description:
      '[schreibt, ersetzt ALLES] Ersetzt alle Aufgaben, Personen, den Verlauf und die Einstellungen auf dem Server durch die Sicherung. Vorher wird der aktuelle Stand automatisch gesichert. Nur nach ausdrücklicher Zustimmung des Benutzers aufrufen und vorher sicherung_pruefen zeigen.',
    inputSchema: {
      type: 'object',
      properties: {
        datei: { type: 'string', description: 'Dateiname aus sicherungen_auflisten' },
        bestaetigung: { type: 'string', const: BESTAETIGUNG, description: `genau "${BESTAETIGUNG}"` },
      },
      required: ['datei', 'bestaetigung'],
      additionalProperties: false,
    },
    annotations: { title: 'Sicherung einspielen', readOnlyHint: false, destructiveHint: true, idempotentHint: false, openWorldHint: false },
  },
];

const ergebnisText = (o: unknown) => ({ content: [{ type: 'text', text: typeof o === 'string' ? o : JSON.stringify(o, null, 2) }] });

/** Führt ein lokales Werkzeug aus und liefert das MCP-Ergebnis (Fehler als isError). */
export async function lokalesWerkzeug(v: Verbindung, name: string, args: Record<string, unknown>): Promise<object> {
  try {
    switch (name) {
      case 'sicherung_erstellen': {
        const s = await erstellen(v);
        return ergebnisText({ gespeichert: s.datei, erstellt: s.erstellt, anzahl: s.anzahl, groesse_bytes: s.groesse });
      }
      case 'sicherungen_auflisten':
        return ergebnisText({ ordner: ordner(), sicherungen: auflisten().map(({ name, erstellt, anzahl, groesse }) => ({ name, erstellt, anzahl, groesse })) });
      case 'sicherung_pruefen':
        return ergebnisText(await pruefen(v, loeseDatei(String(args.datei ?? ''), true)));
      case 'sicherung_einspielen': {
        if (args.bestaetigung !== BESTAETIGUNG) throw new Error(`Zur Bestätigung bestaetigung: "${BESTAETIGUNG}" angeben`);
        return ergebnisText(await einspielen(v, loeseDatei(String(args.datei ?? ''), true)));
      }
    }
    throw new Error(`Unbekanntes Werkzeug ${name}`);
  } catch (err) {
    return { content: [{ type: 'text', text: (err as Error).message }], isError: true };
  }
}
