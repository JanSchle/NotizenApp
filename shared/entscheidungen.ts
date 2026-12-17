// Entscheidungslog: Typen und reine Hilfen für Server (REST, MCP) und Oberfläche
// (Export als Markdown und CSV, Suche, „zu prüfen“). Ohne Zugriff auf Server oder Browser.

export type EntscheidungStatus = 'gueltig' | 'aufgehoben' | 'ersetzt';

export const ENTSCHEIDUNG_STATUS: Record<EntscheidungStatus, string> = {
  gueltig: 'gültig',
  aufgehoben: 'aufgehoben',
  ersetzt: 'ersetzt',
};

/** Folgeaufgabe einer Entscheidung, wie sie der Server mitliefert (Titel verdeckt bei API-Token ohne Recht). */
export interface EntscheidungAufgabe {
  id: number;
  titel: string;
  status: string;
  /** vertrauliche Aufgabe: in der Oberfläche verdeckt, solange das Auge zu ist */
  vertraulich: boolean;
  verdeckt?: boolean;
}

export interface Entscheidung {
  id: number;
  /** Tag der Entscheidung (YYYY-MM-DD) */
  datum: string;
  status: EntscheidungStatus;
  /** bei Status „ersetzt“: die neuere Entscheidung */
  ersetzt_durch: number | null;
  /** Entscheidungen, die diese hier ersetzt hat */
  ersetzt: number[];
  /** Wiedervorlage (YYYY-MM-DD) oder null */
  pruefen_am: string | null;
  /** Person oder Runde, mit der bzw. von der entschieden wurde */
  person_id: number | null;
  /** Quelle: Gesprächsprotokoll */
  gespraech_id: number | null;
  /** Quelle: Thema bzw. Aufgabe (z. B. aus der Chef-Mappe) */
  aufgabe_id: number | null;
  text: string;
  begruendung: string;
  entschieden_von: string;
  beteiligte: string[];
  /** Ids der Folgeaufgaben */
  aufgaben: number[];
  created_at: string;
  updated_at: string;
  /** Nur bei API-Token ohne Recht „vertraulich“, wenn die Quelle eine vertrauliche Aufgabe ist: Inhalt verdeckt. */
  verdeckt?: boolean;
}

/** Detail mit Folgeaufgaben (Titel und Status). */
export interface EntscheidungDetail extends Entscheidung {
  folgeaufgaben: EntscheidungAufgabe[];
}

export const MAX_ENTSCHEIDUNG_TEXT = 2000;
export const MAX_BEGRUENDUNG = 5000;
export const MAX_BETEILIGTE = 30;
export const MAX_FOLGEAUFGABEN = 20;

/** Gültig und Prüfdatum erreicht. */
export const istZuPruefen = (e: Pick<Entscheidung, 'status' | 'pruefen_am'>, tag: string): boolean =>
  e.status === 'gueltig' && !!e.pruefen_am && e.pruefen_am <= tag;

/** Quelle als Text: „Gespräch“, „Thema“ oder „frei“. */
export function quelleText(e: Pick<Entscheidung, 'gespraech_id' | 'aufgabe_id'>): string {
  if (e.gespraech_id != null) return 'Gespräch';
  if (e.aufgabe_id != null) return 'Thema';
  return 'frei';
}

/** Kleinschreibung ohne Akzente, für die Suche. */
const normal = (s: string) =>
  s
    .toLowerCase()
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '');

/** Volltextsuche über Text, Begründung, entschieden von und Beteiligte (alle Wörter müssen vorkommen). */
export function passtZurSuche(e: Pick<Entscheidung, 'text' | 'begruendung' | 'entschieden_von' | 'beteiligte'>, suche: string, personName = ''): boolean {
  const woerter = normal(suche).split(/\s+/).filter(Boolean);
  if (!woerter.length) return true;
  const heu = normal([e.text, e.begruendung, e.entschieden_von, ...e.beteiligte, personName].join(' '));
  return woerter.every((w) => heu.includes(w));
}

/** 2026-12-17 → 17.12.2026 */
export const deDatum = (iso: string | null): string => {
  if (!iso) return '';
  const [y, m, d] = iso.slice(0, 10).split('-');
  return `${d}.${m}.${y}`;
};

export interface ExportKontext {
  /** Name der Person bzw. Runde */
  personName: (id: number | null) => string;
  /** Titel einer Folgeaufgabe (vertrauliche verdeckt) */
  aufgabeTitel: (id: number) => string;
}

/** Export als Markdown (eine Entscheidung je Abschnitt, neueste zuerst wie übergeben). */
export function entscheidungenMarkdown(liste: Entscheidung[], kx: ExportKontext, stand: string): string {
  const z: string[] = [`# Entscheidungen`, '', `Stand ${deDatum(stand)}, ${liste.length} ${liste.length === 1 ? 'Entscheidung' : 'Entscheidungen'}`];
  for (const e of liste) {
    z.push('', `## ${deDatum(e.datum)}: ${e.text.split('\n')[0]}`, '');
    if (e.text.includes('\n')) z.push(e.text, '');
    z.push(`- Status: ${ENTSCHEIDUNG_STATUS[e.status]}${e.ersetzt_durch ? ` (durch #${e.ersetzt_durch})` : ''}`);
    if (e.entschieden_von) z.push(`- Entschieden von: ${e.entschieden_von}`);
    if (e.beteiligte.length) z.push(`- Beteiligte: ${e.beteiligte.join(', ')}`);
    if (e.person_id != null) z.push(`- Person/Runde: ${kx.personName(e.person_id)}`);
    z.push(`- Quelle: ${quelleText(e)}`);
    if (e.pruefen_am) z.push(`- Prüfen am: ${deDatum(e.pruefen_am)}`);
    if (e.begruendung) z.push(`- Begründung: ${e.begruendung.replace(/\n+/g, ' ')}`);
    if (e.aufgaben.length) z.push(`- Folgeaufgaben: ${e.aufgaben.map((id) => kx.aufgabeTitel(id)).join('; ')}`);
    z.push(`- Nr.: #${e.id}`);
  }
  return z.join('\n') + '\n';
}

/** CSV-Feld nach RFC 4180; Formeln am Anfang entschärfen (Excel). */
function feld(v: string | number | null): string {
  let s = v == null ? '' : String(v);
  if (/^[=+\-@\t\r]/.test(s)) s = `'${s}`;
  return /[";\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}

/** Export als CSV mit Semikolon (Excel in Deutsch), mit BOM für die Umlaute. */
export function entscheidungenCsv(liste: Entscheidung[], kx: ExportKontext): string {
  const kopf = ['Nr', 'Datum', 'Entscheidung', 'Status', 'Ersetzt durch', 'Entschieden von', 'Beteiligte', 'Person/Runde', 'Quelle', 'Prüfen am', 'Begründung', 'Folgeaufgaben'];
  const zeilen = liste.map((e) =>
    [
      e.id,
      e.datum,
      e.text,
      ENTSCHEIDUNG_STATUS[e.status],
      e.ersetzt_durch,
      e.entschieden_von,
      e.beteiligte.join(', '),
      e.person_id != null ? kx.personName(e.person_id) : '',
      quelleText(e),
      e.pruefen_am,
      e.begruendung,
      e.aufgaben.map((id) => kx.aufgabeTitel(id)).join('; '),
    ]
      .map(feld)
      .join(';'),
  );
  return '﻿' + [kopf.join(';'), ...zeilen].join('\r\n') + '\r\n';
}

/** Datum plus n Monate (Monatsende bleibt im Monat: 31.1. + 1 Monat = 28./29.2.). */
export function plusMonate(iso: string, n: number): string {
  const [y, m, d] = iso.slice(0, 10).split('-').map(Number);
  const ziel = new Date(Date.UTC(y, m - 1 + n, 1));
  const letzter = new Date(Date.UTC(ziel.getUTCFullYear(), ziel.getUTCMonth() + 1, 0)).getUTCDate();
  ziel.setUTCDate(Math.min(d, letzter));
  return ziel.toISOString().slice(0, 10);
}
