// Schnittstelle für Personen (Zugänge für Personen): REST unter /api/extern, eigener MCP-Endpunkt
// unter MCP_PFAD/extern und die Doku dazu, alles nur mit einem Personen-Schlüssel (pers_…).
//
// Strikte Trennung: Hier gilt ausschließlich ein Personen-Schlüssel. Sitzungs-Cookies und API-Tokens
// des Benutzers werden nicht ausgewertet; umgekehrt prüfen alle übrigen Routen nur aufg_-Tokens bzw.
// Sitzungen, ein Personen-Schlüssel gilt dort nie. Ein Schlüssel sieht nur seine eigene Person beim
// eigenen Benutzer.
//
// Sichtbar sind Aufgaben des Benutzers aus allen Rollen, an denen die Person beteiligt ist: an sie
// delegiert (wartet_auf_id) oder als Person eingetragen (personen), auch Themen für ihre Agenda.
// Vertrauliche Aufgaben nie, auch nicht als Zahl. Status aus Sicht der Person: siehe personStatus.
//
// Die Routen stehen bewusst nicht in der Haupt-OpenAPI (openapi.ts, Test undokumentierteRouten):
// Sie haben eine eigene Beschreibung unter /api/extern/openapi.json (externOpenapi unten).

import type { IncomingMessage, ServerResponse } from 'node:http';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import type { DB } from './db.ts';
import type { Aufgabe, Person } from '../shared/types.ts';
import { istRunde } from '../shared/types.ts';
import { heute } from '../shared/dates.ts';
import { naechsterTermin } from '../shared/termin.ts';
import { aendereAufgabe, erstelleAufgabe, erstelleEintrag, Fehler, meldeErledigt, holeAufgabe, listeAufgaben, listeEintraege, listePersonen, rollen, type Kontext } from './repo.ts';
import { holeBenutzer, kontext } from './auth.ts';
import { funktionAn } from './funktionen.ts';
import { Ratenbegrenzung } from './tokens.ts';
import { MCP_PFAD, mcpVerarbeiteMit, mcpWerkzeugInfo, type Args, type McpServerDef } from './mcp.ts';
import { listeTermine } from './alltag/termine.ts';
import {
  personKommentiertVorhaben,
  personLegtVorhabenAufgabeAn,
  personMeldetVorhabenErledigt,
  vorhabenDetailFuerPerson,
  vorhabenFuerPerson,
} from './alltag/vorhaben.ts';
import { pruefePersonSchluessel, schluesselNamen, TEXT_AUS, type PersonSchluesselZugang } from './alltag/personenzugang.ts';
import {
  EXTERN_PFAD,
  MAX_KOMMENTAR,
  MAX_SCHREIBEN_PRO_STUNDE,
  MAX_THEMA_TITEL,
  PERSON_PRAEFIX,
  type ExternBezug,
  type ExternStatus,
} from '../shared/personenzugang.ts';

export const EXTERN_MCP_PFAD = `${MCP_PFAD}/extern`;
const VERSION = '1.0.0';
const MAX_BODY = 64 * 1024;

export const istExternPfad = (pfad: string): boolean => pfad === EXTERN_PFAD || pfad.startsWith(EXTERN_PFAD + '/') || pfad === EXTERN_MCP_PFAD;

/** Login-Bremse aus auth.ts (ungültige Schlüssel zählen wie falsche Passwörter) */
interface Bremse {
  wartezeitMs(...schluessel: string[]): number;
  fehlversuch(...schluessel: string[]): unknown;
}

/** Angemeldete Person */
interface Extern {
  k: Kontext;
  z: PersonSchluesselZugang;
  person: Person;
  /** Namen aller Schlüssel dieser Person: Quellen ihrer Verlaufseinträge (extern:<Name>) */
  namen: string[];
}

// ---------- Sicht der Person ----------

const beteiligt = (a: Aufgabe, pid: number) => !a.vertraulich && (a.wartet_auf_id === pid || a.personen.includes(pid));

function bezugVon(a: Aufgabe, pid: number): ExternBezug {
  if (a.wartet_auf_id === pid) return 'delegiert';
  return a.art === 'thema' ? 'thema' : 'beteiligt';
}

/**
 * Status aus Sicht der Person: An sie delegiert heißt beim Besitzer „wartet“ (er wartet auf sie),
 * für sie ist es „offen“ (sie ist dran). Wartet der Besitzer auf jemand anderen, bleibt es „wartet“
 * (ohne zu sagen, auf wen). erledigt und verworfen bleiben.
 */
export function personStatus(a: Pick<Aufgabe, 'status' | 'wartet_auf_id'>, pid: number): ExternStatus {
  if (a.status === 'erledigt' || a.status === 'verworfen') return a.status;
  if (a.wartet_auf_id === pid) return 'offen';
  return a.status === 'wartet' ? 'wartet' : 'offen';
}

const quelleVon = (z: PersonSchluesselZugang) => `extern:${z.name}`;

function kommentareVon(x: Extern, id: number): { zeit: string; text: string }[] {
  return listeEintraege(x.k, id)
    .filter((e) => e.quelle.startsWith('extern:') && x.namen.includes(e.quelle.slice(7)))
    .reverse()
    .map((e) => ({ zeit: e.created_at, text: e.text }));
}

function fuerPerson(x: Extern, a: Aufgabe, alle: Aufgabe[]): Record<string, unknown> {
  const pid = x.person.id;
  const bezug = bezugVon(a, pid);
  return {
    id: a.id,
    titel: a.titel,
    art: a.art,
    bezug,
    status: personStatus(a, pid),
    faellig: a.faellig,
    // Bei Delegiertem: bis wann der Besitzer eine Rückmeldung erwartet (sein Nachhak-Datum, sonst die Fälligkeit)
    ...(bezug === 'delegiert' ? { erwartet_bis: a.nachhaken ?? a.faellig } : {}),
    prio: a.prio,
    ...(x.z.notizen ? { notiz: a.notiz } : {}),
    unteraufgaben: alle
      .filter((u) => u.parent_id === a.id && !u.vertraulich)
      .map((u) => ({ id: u.id, titel: u.titel, status: personStatus(u, pid) })),
    erstellt: a.created_at,
    geaendert: a.updated_at,
    erledigt_am: a.erledigt_at,
    // Abnahme: als erledigt gemeldet, der Besitzer hat noch nicht abgenommen
    ...(a.gemeldet_at && a.status !== 'erledigt' && a.status !== 'verworfen' ? { wartet_auf_abnahme: true, gemeldet_am: a.gemeldet_at } : {}),
    kommentare: kommentareVon(x, a.id),
  };
}

const STATUS_FILTER = ['offen', 'erledigt', 'alle'] as const;

function meineAufgaben(x: Extern, statusRoh: unknown, seitRoh: unknown): Record<string, unknown>[] {
  const status = statusRoh === undefined || statusRoh === null || statusRoh === '' ? 'offen' : statusRoh;
  if (typeof status !== 'string' || !(STATUS_FILTER as readonly string[]).includes(status))
    throw new Fehler(400, `status: ${STATUS_FILTER.join(', ')}`);
  let seit: string | undefined;
  if (seitRoh !== undefined && seitRoh !== null && seitRoh !== '') {
    const t = typeof seitRoh === 'string' && /^\d{4}-\d{2}-\d{2}/.test(seitRoh) ? Date.parse(seitRoh) : NaN;
    if (Number.isNaN(t)) throw new Fehler(400, 'seit: Datum oder Zeitpunkt (ISO 8601), z. B. 2027-01-15 oder 2027-01-15T08:00:00Z');
    seit = new Date(t).toISOString();
  }
  const alle = listeAufgaben(x.k, { status: 'alle' });
  const pid = x.person.id;
  return alle
    .filter((a) => beteiligt(a, pid))
    .filter((a) => {
      const zu = a.status === 'erledigt' || a.status === 'verworfen';
      return status === 'alle' || (status === 'erledigt' ? zu : !zu);
    })
    .filter((a) => !seit || a.updated_at >= seit || a.created_at >= seit)
    .sort((a, b) => (a.faellig ?? '9999').localeCompare(b.faellig ?? '9999') || b.prio - a.prio || a.id - b.id)
    .map((a) => fuerPerson(x, a, alle));
}

/** Eine Aufgabe der Person; fremde, vertrauliche und unbeteiligte gibt es für sie nicht (404). */
function sichtbar(x: Extern, idRoh: unknown): Aufgabe {
  const id = typeof idRoh === 'string' ? Number(idRoh) : idRoh;
  if (typeof id !== 'number' || !Number.isInteger(id) || id <= 0) throw new Fehler(400, 'Ungültige ID');
  let a: Aufgabe;
  try {
    a = holeAufgabe(x.k, id);
  } catch {
    throw new Fehler(404, 'Aufgabe nicht gefunden');
  }
  if (!beteiligt(a, x.person.id)) throw new Fehler(404, 'Aufgabe nicht gefunden');
  return a;
}

function aufgabeDetails(x: Extern, id: unknown): Record<string, unknown> {
  const a = sichtbar(x, id);
  return fuerPerson(x, a, listeAufgaben(x.k, { status: 'alle' }));
}

/** Nächster Regeltermin mit dem Besitzer (allein oder in einer Runde), nur Datum und Uhrzeit. */
function naechsterTerminMit(x: Extern): { datum: string; uhrzeit: string } | null {
  if (!funktionAn(x.k, 'termine')) return null;
  const pid = x.person.id;
  const ids = new Set([pid, ...listePersonen(x.k).filter((p) => istRunde(p) && p.mitglieder!.includes(pid)).map((p) => p.id)]);
  const tag = heute();
  let best: { datum: string; uhrzeit: string } | null = null;
  for (const t of listeTermine(x.k)) {
    if (!t.aktiv || t.person_id == null || !ids.has(t.person_id)) continue;
    const n = naechsterTermin(t.regel, tag);
    if (n && (!best || `${n.datum} ${n.uhrzeit}` < `${best.datum} ${best.uhrzeit}`)) best = { datum: n.datum, uhrzeit: n.uhrzeit };
  }
  return best;
}

function ich(x: Extern): Record<string, unknown> {
  const b = holeBenutzer(x.k.db, x.k.userId);
  const alle = listeAufgaben(x.k, { status: 'alle' }).filter((a) => beteiligt(a, x.person.id));
  const offen = alle.filter((a) => a.status === 'offen' || a.status === 'wartet');
  return {
    person: x.person.name,
    besitzer: b.anzeigename || b.benutzername,
    zugang: { name: x.z.name, rechte: ['lesen', ...(x.z.schreiben ? ['schreiben'] : [])], notizen_geteilt: x.z.notizen, gueltig_bis: x.z.expires_at },
    anzahl: {
      offen: offen.filter((a) => personStatus(a, x.person.id) === 'offen').length,
      wartet: offen.filter((a) => personStatus(a, x.person.id) === 'wartet').length,
      themen: offen.filter((a) => a.art === 'thema').length,
    },
    naechster_termin: naechsterTerminMit(x),
  };
}

// ---------- Vorhaben, in die die Person eingebunden ist ----------

const vid = (v: unknown): number => {
  const n = typeof v === 'number' ? v : Number(v);
  if (!Number.isInteger(n) || n < 1) throw new Fehler(404, 'Nicht gefunden');
  return n;
};

function meineVorhaben(x: Extern): unknown[] {
  return vorhabenFuerPerson(x.k, x.person.id);
}

function vorhabenDetail(x: Extern, id: unknown): unknown {
  return vorhabenDetailFuerPerson(x.k, x.person.id, vid(id));
}

function vorhabenErledigt(x: Extern, id: unknown, aid: unknown, kommentarRoh: unknown): unknown {
  return personMeldetVorhabenErledigt(x.k, x.person.id, x.person.name, vid(id), vid(aid), text(kommentarRoh, 'kommentar', false));
}

function vorhabenKommentar(x: Extern, id: unknown, textRoh: unknown, aidRoh: unknown): unknown {
  const aid = aidRoh === undefined || aidRoh === null ? undefined : vid(aidRoh);
  return personKommentiertVorhaben(x.k, x.person.id, x.person.name, vid(id), text(textRoh, 'text', true), aid);
}

function vorhabenAufgabe(x: Extern, id: unknown, d: Record<string, unknown>): unknown {
  const kurz = text(d.kurzschrift, 'kurzschrift', false, 1000);
  const titel = text(d.titel, 'titel', false, 500);
  if (!kurz && !titel) throw new Fehler(400, 'kurzschrift oder titel angeben');
  return personLegtVorhabenAufgabeAn(x.k, x.person.id, x.person.name, vid(id), {
    ...(kurz ? { kurzschrift: kurz } : {}),
    ...(titel ? { titel } : {}),
    ...(d.notiz !== undefined ? { notiz: text(d.notiz, 'notiz', false) } : {}),
    ...(d.faellig !== undefined ? { faellig: d.faellig } : {}),
  });
}

// ---------- Zurückschreiben ----------

function text(v: unknown, feld: string, pflicht: boolean, max = MAX_KOMMENTAR): string {
  if (v === undefined || v === null || v === '') {
    if (pflicht) throw new Fehler(400, `${feld} fehlt`);
    return '';
  }
  if (typeof v !== 'string') throw new Fehler(400, `${feld}: Text erwartet`);
  const t = v.replace(/\r\n?/g, '\n').trim();
  if (pflicht && !t) throw new Fehler(400, `${feld} fehlt`);
  if (t.length > max) throw new Fehler(400, `${feld} ist zu lang (max. ${max} Zeichen)`);
  return t;
}

const deDatum = (iso: string) => iso.split('-').reverse().join('.');
const abgeschlossen = (a: Aufgabe) => a.status === 'erledigt' || a.status === 'verworfen';

function eintrag(x: Extern, id: number, satz: string): void {
  erstelleEintrag(x.k, id, `${x.person.name}: ${satz}`, quelleVon(x.z));
}

/**
 * Holt eine Aufgabe auf „Heute“ des Besitzers, ohne seine Fälligkeit zu ändern: Wartet er (delegiert),
 * rückt das Nachhak-Datum auf heute vor; ist sie offen und nicht ohnehin heute fällig oder überfällig,
 * kommt sie für heute in die Top 3 (Feld fokus, gilt nur für diesen Tag), aber nur, solange dort
 * noch Platz ist. Eine Rückfrage von außen verdrängt nie, was der Benutzer selbst gewählt hat;
 * ist die Top 3 voll, steht die Rückfrage nur im Verlauf.
 */
const TOP3_PLAETZE = 3;
function aufHeute(x: Extern, a: Aufgabe): boolean {
  const tag = heute();
  if (a.status === 'wartet') {
    if (!a.nachhaken || a.nachhaken > tag) aendereAufgabe(x.k, a.id, { nachhaken: tag });
    return true;
  }
  if (a.status !== 'offen') return false;
  if (a.fokus === tag || (a.faellig && a.faellig <= tag)) return true;
  const belegt = listeAufgaben(x.k).filter((b) => b.fokus === tag).length;
  if (belegt >= TOP3_PLAETZE) return false;
  aendereAufgabe(x.k, a.id, { fokus: tag });
  return true;
}

function erledigtMelden(x: Extern, id: unknown, kommentarRoh: unknown): Record<string, unknown> {
  const a = sichtbar(x, id);
  const kommentar = text(kommentarRoh, 'kommentar', false);
  const bezug = bezugVon(a, x.person.id);
  if (bezug === 'beteiligt') throw new Fehler(403, 'Erledigt melden geht nur bei Aufgaben, die an dich delegiert sind, und bei Themen');
  if (abgeschlossen(a)) throw new Fehler(409, `Die Aufgabe ist schon ${a.status}`);
  if (a.gemeldet_at) throw new Fehler(409, 'Die Aufgabe ist schon als erledigt gemeldet und wartet auf die Abnahme');
  // Abnahme (Standard): die Aufgabe bleibt beim Benutzer markiert, bis er sie abnimmt oder zurückgibt
  if (funktionAn(x.k, 'abnahme')) {
    eintrag(x, a.id, `erledigt gemeldet${kommentar ? ` – ${kommentar}` : ''} – wartet auf Abnahme`);
    meldeErledigt(x.k, a.id, x.person.id);
    return aufgabeDetails(x, a.id);
  }
  eintrag(x, a.id, `erledigt gemeldet${kommentar ? ` – ${kommentar}` : ''}`);
  // ohne Abnahme wie ein normales Abhaken: Wiederholung, Abhängigkeiten und Abgleich mit Kollegen laufen in repo.aendereAufgabe
  aendereAufgabe(x.k, a.id, { status: 'erledigt' });
  return aufgabeDetails(x, a.id);
}

function kommentieren(x: Extern, id: unknown, textRoh: unknown, rueckfrageRoh: unknown): Record<string, unknown> {
  const a = sichtbar(x, id);
  const t = text(textRoh, 'text', true);
  if (rueckfrageRoh !== undefined && typeof rueckfrageRoh !== 'boolean') throw new Fehler(400, 'rueckfrage: true oder false');
  const rueckfrage = rueckfrageRoh === true;
  eintrag(x, a.id, rueckfrage ? `Rückfrage – ${t}` : t);
  if (rueckfrage && !abgeschlossen(a)) aufHeute(x, a);
  return aufgabeDetails(x, a.id);
}

function datumVorschlagen(x: Extern, id: unknown, datumRoh: unknown, kommentarRoh: unknown): Record<string, unknown> {
  const a = sichtbar(x, id);
  if (typeof datumRoh !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(datumRoh) || new Date(datumRoh + 'T00:00:00Z').toISOString().slice(0, 10) !== datumRoh)
    throw new Fehler(400, 'datum: YYYY-MM-DD');
  const kommentar = text(kommentarRoh, 'kommentar', false);
  if (abgeschlossen(a)) throw new Fehler(409, `Die Aufgabe ist schon ${a.status}`);
  // ändert die Fälligkeit nicht: der Besitzer entscheidet
  eintrag(x, a.id, `schlägt neues Datum vor: ${deDatum(datumRoh)}${kommentar ? ` – ${kommentar}` : ''}`);
  aufHeute(x, a);
  return aufgabeDetails(x, a.id);
}

function themaAnlegen(x: Extern, titelRoh: unknown, beschreibungRoh: unknown): Record<string, unknown> {
  const titel = text(titelRoh, 'titel', true, MAX_THEMA_TITEL).replace(/\s+/g, ' ');
  const beschreibung = text(beschreibungRoh, 'beschreibung', false);
  // Rolle wie in der Kurzschrift aus der Beziehung der Person, sonst die erste Rolle des Benutzers
  const rl = rollen(x.k);
  const rolle = rl.find((r) => r.beziehung.includes(x.person.beziehung))?.code ?? rl[0].code;
  const a = erstelleAufgabe(x.k, { titel, art: 'thema', rolle, personen: [x.person.id] });
  x.k.db.prepare('UPDATE tasks SET quelle = ? WHERE id = ? AND user_id = ?').run(quelleVon(x.z), a.id, x.k.userId);
  eintrag(x, a.id, `Thema für die nächste Agenda angelegt${beschreibung ? ` – ${beschreibung}` : ''}`);
  return aufgabeDetails(x, a.id);
}

// ---------- Doku ----------

const wurzel = fileURLToPath(new URL('..', import.meta.url));

function dokuText(sprache: unknown): string {
  const datei = sprache === 'en' ? 'docs/en/extern.md' : 'docs/extern.md';
  try {
    return readFileSync(`${wurzel}${datei}`, 'utf8');
  } catch {
    throw new Fehler(404, 'Dokument nicht vorhanden');
  }
}

const ANLEITUNG = `Aufgaben, die ein Benutzer der Aufgaben-App (dein Gegenüber, z. B. deine Führungskraft) für dich führt. Dieser Zugang gehört genau einer Person und zeigt nur, woran sie beteiligt ist: an sie delegierte Aufgaben (bezug "delegiert"), Themen für das nächste Gespräch (bezug "thema") und Aufgaben, bei denen sie eingetragen ist (bezug "beteiligt"), aus allen Bereichen des Benutzers. Vertrauliche Aufgaben, Notizen des Benutzers (außer freigegeben), andere Personen und sein Verlauf sind nicht sichtbar.
Status aus deiner Sicht: offen = du bist dran (auch: an dich delegiert), wartet = der Benutzer wartet auf jemand anderen, erledigt, verworfen. erwartet_bis = bis wann der Benutzer bei Delegiertem eine Rückmeldung erwartet.
Zurückschreiben (nur mit Recht schreiben): erledigt_melden (nur Delegiertes und Themen), kommentieren (rueckfrage: true holt die Aufgabe auf den Heute-Bildschirm des Benutzers), datum_vorschlagen (ändert die Fälligkeit nicht, der Benutzer entscheidet), thema_anlegen (Thema für die nächste Agenda). Alles erscheint im Verlauf der Aufgabe mit deinem Namen. Höchstens ${MAX_SCHREIBEN_PRO_STUNDE} Schreibvorgänge pro Stunde.
Vorhaben: Bindet der Benutzer dich in ein gemeinsames Vorhaben ein, liefert meine_vorhaben es mit Meilensteinen und Aufgaben (ich_zustaendig = deine). Mit Recht schreiben: vorhaben_aufgabe_erledigt (nur deine; wartet dann meist auf die Abnahme), vorhaben_kommentieren (in den Verlauf des Vorhabens, optional zu einer Aufgabe) und vorhaben_aufgabe_anlegen (Kurzschrift wie in der App: ">Name Titel bis fr !", ohne >Name bist du zuständig).
Datumsangaben: YYYY-MM-DD. Ausführliche Anleitung: Werkzeug anleitung.
Schreibende Werkzeuge vor dem Aufruf mit dem Benutzer abstimmen.`;

// ---------- MCP ----------

const obj = (properties: Record<string, unknown>, required: string[] = []) => ({ type: 'object', properties, required, additionalProperties: false });
const ID = { type: 'integer', description: 'ID der Aufgabe' };

interface ExternWerkzeug {
  name: string;
  title: string;
  description: string;
  schreibend: boolean;
  inputSchema: Record<string, unknown>;
  aufruf: (args: Args, x: Extern) => unknown;
}

const WERKZEUGE: ExternWerkzeug[] = [
  {
    name: 'meine_aufgaben',
    title: 'Meine Aufgaben',
    description: 'Deine Aufgaben und Themen beim Benutzer (Standard: offene), mit Status aus deiner Sicht, Fälligkeit, Unteraufgaben und deinen Kommentaren; dazu dein nächster Regeltermin.',
    schreibend: false,
    inputSchema: obj({
      status: { type: 'string', enum: [...STATUS_FILTER], description: 'offen (Standard), erledigt oder alle' },
      seit: { type: 'string', description: 'nur seit diesem Zeitpunkt geänderte oder neue (YYYY-MM-DD oder ISO-Zeitpunkt)' },
    }),
    aufruf: (a, x) => ({ ich: ich(x), aufgaben: meineAufgaben(x, a.status, a.seit) }),
  },
  {
    name: 'aufgabe_details',
    title: 'Aufgabe im Detail',
    description: 'Eine deiner Aufgaben mit Unteraufgaben und deinen Kommentaren.',
    schreibend: false,
    inputSchema: obj({ id: ID }, ['id']),
    aufruf: (a, x) => aufgabeDetails(x, a.id),
  },
  {
    name: 'anleitung',
    title: 'Anleitung',
    description: 'Die Anleitung zu diesem Zugang (Markdown): was sichtbar ist, Status, Zurückschreiben, REST-Schnittstelle.',
    schreibend: false,
    inputSchema: obj({ sprache: { type: 'string', enum: ['de', 'en'], description: 'de (Standard) oder en' } }),
    aufruf: (a) => dokuText(a.sprache),
  },
  {
    name: 'erledigt_melden',
    title: 'Erledigt melden',
    description: 'Meldet eine an dich delegierte Aufgabe oder ein Thema als erledigt (wird beim Benutzer abgehakt), optional mit Kommentar.',
    schreibend: true,
    inputSchema: obj({ id: ID, kommentar: { type: 'string', maxLength: MAX_KOMMENTAR } }, ['id']),
    aufruf: (a, x) => erledigtMelden(x, a.id, a.kommentar),
  },
  {
    name: 'kommentieren',
    title: 'Kommentieren oder Rückfrage',
    description: 'Schreibt einen Kommentar in den Verlauf der Aufgabe. rueckfrage: true holt die Aufgabe zusätzlich auf den Heute-Bildschirm des Benutzers.',
    schreibend: true,
    inputSchema: obj({ id: ID, text: { type: 'string', maxLength: MAX_KOMMENTAR }, rueckfrage: { type: 'boolean' } }, ['id', 'text']),
    aufruf: (a, x) => kommentieren(x, a.id, a.text, a.rueckfrage),
  },
  {
    name: 'datum_vorschlagen',
    title: 'Neues Datum vorschlagen',
    description: 'Schlägt ein neues Datum vor. Die Fälligkeit ändert sich nicht; der Benutzer sieht den Vorschlag im Verlauf und auf „Heute“ und entscheidet.',
    schreibend: true,
    inputSchema: obj({ id: ID, datum: { type: 'string', description: 'YYYY-MM-DD' }, kommentar: { type: 'string', maxLength: MAX_KOMMENTAR } }, ['id', 'datum']),
    aufruf: (a, x) => datumVorschlagen(x, a.id, a.datum, a.kommentar),
  },
  {
    name: 'thema_anlegen',
    title: 'Thema für das nächste Gespräch',
    description: 'Legt ein Thema für die Agenda deines nächsten Gesprächs mit dem Benutzer an.',
    schreibend: true,
    inputSchema: obj({ titel: { type: 'string', maxLength: MAX_THEMA_TITEL }, beschreibung: { type: 'string', maxLength: MAX_KOMMENTAR } }, ['titel']),
    aufruf: (a, x) => themaAnlegen(x, a.titel, a.beschreibung),
  },
  {
    name: 'meine_vorhaben',
    title: 'Meine Vorhaben',
    description: 'Vorhaben, in die dich der Benutzer eingebunden hat: Name, Ziel, Status, Ampel, nächster Meilenstein, offene und deine offenen Aufgaben. Mit id: ein Vorhaben mit Meilensteinen, allen Aufgaben (ich_zustaendig = deine), Beteiligten und den letzten 20 Verlaufseinträgen.',
    schreibend: false,
    inputSchema: obj({ id: { type: 'integer', description: 'ID des Vorhabens; ohne: alle' } }),
    aufruf: (a, x) => (a.id === undefined || a.id === null ? meineVorhaben(x) : vorhabenDetail(x, a.id)),
  },
  {
    name: 'vorhaben_aufgabe_erledigt',
    title: 'Vorhaben-Aufgabe erledigt melden',
    description: 'Meldet eine Aufgabe im Vorhaben, für die du zuständig bist, als erledigt, optional mit Kommentar. Meist prüft ein Mitglied das Ergebnis noch: bis dahin wartet_auf_abnahme.',
    schreibend: true,
    inputSchema: obj({ vorhaben: { type: 'integer' }, aufgabe: { type: 'integer' }, kommentar: { type: 'string', maxLength: MAX_KOMMENTAR } }, ['vorhaben', 'aufgabe']),
    aufruf: (a, x) => vorhabenErledigt(x, a.vorhaben, a.aufgabe, a.kommentar),
  },
  {
    name: 'vorhaben_kommentieren',
    title: 'Im Vorhaben kommentieren',
    description: 'Schreibt einen Eintrag mit deinem Namen in den Verlauf des Vorhabens, optional zu einer Aufgabe.',
    schreibend: true,
    inputSchema: obj({ vorhaben: { type: 'integer' }, text: { type: 'string', maxLength: MAX_KOMMENTAR }, aufgabe: { type: 'integer' } }, ['vorhaben', 'text']),
    aufruf: (a, x) => vorhabenKommentar(x, a.vorhaben, a.text, a.aufgabe),
  },
  {
    name: 'vorhaben_aufgabe_anlegen',
    title: 'Aufgabe im Vorhaben anlegen',
    description:
      'Legt eine Aufgabe im Vorhaben an, per Kurzschrift wie in der App (">Max Abstimmung vorbereiten bis fr !": >Name = zuständig, Datum, ! / !! Priorität) oder mit titel. Ohne >Name bist du zuständig.',
    schreibend: true,
    inputSchema: obj(
      { vorhaben: { type: 'integer' }, kurzschrift: { type: 'string', maxLength: 1000 }, titel: { type: 'string', maxLength: 500 }, notiz: { type: 'string', maxLength: MAX_KOMMENTAR }, faellig: { type: 'string', description: 'YYYY-MM-DD' } },
      ['vorhaben'],
    ),
    aufruf: (a, x) => vorhabenAufgabe(x, a.vorhaben, a),
  },
];

/** Die Namen der Werkzeuge (für Tests und Doku) */
export const EXTERN_WERKZEUGE = WERKZEUGE.map((w) => w.name);

// ---------- OpenAPI (nur die Routen für Personen) ----------

function externOpenapi(): Record<string, unknown> {
  const json = (s: Record<string, unknown>) => ({ 'application/json': { schema: s } });
  const ok = (s: Record<string, unknown>) => ({ description: 'OK', content: json(s) });
  const fehler = { $ref: '#/components/responses/Fehler' };
  const STANDARD = { 401: fehler, 403: fehler, 429: fehler };
  const idParam = { name: 'id', in: 'path', required: true, schema: { type: 'integer' } };
  const aufgabe = { $ref: '#/components/schemas/Aufgabe' };
  const schreib = (summary: string, description: string, body: Record<string, unknown>, mitId = true) => ({
    post: {
      summary,
      description: `${description} Nur mit Recht schreiben; höchstens ${MAX_SCHREIBEN_PRO_STUNDE} Schreibvorgänge pro Stunde je Schlüssel.`,
      'x-recht': 'schreiben',
      parameters: mitId ? [idParam] : [],
      requestBody: { required: !mitId, content: json(body) },
      responses: { [mitId ? 200 : 201]: ok(aufgabe), 400: fehler, 404: fehler, 409: fehler, ...STANDARD },
    },
  });
  return {
    openapi: '3.1.0',
    info: {
      title: 'Aufgaben · Zugang für Personen',
      version: VERSION,
      description:
        'Schnittstelle für die Tools einer Person: ihre Aufgaben beim Benutzer abrufen und zurückschreiben. Anmeldung nur mit dem Personen-Schlüssel (`Authorization: Bearer pers_…`). ' +
        `Ausführliche Anleitung: GET ${EXTERN_PFAD}/doku (Markdown, ?sprache=en für Englisch). MCP (Streamable HTTP, JSON-RPC): POST ${EXTERN_MCP_PFAD} mit demselben Schlüssel.`,
    },
    servers: [{ url: '/', description: 'dieser Server' }],
    security: [{ personenSchluessel: [] }],
    paths: {
      [`${EXTERN_PFAD}/ich`]: { get: { summary: 'Wer bin ich: Person, Besitzer, Rechte, Anzahl, nächster Regeltermin', 'x-recht': 'lesen', responses: { 200: ok({ type: 'object' }), ...STANDARD } } },
      [`${EXTERN_PFAD}/aufgaben`]: {
        get: {
          summary: 'Meine Aufgaben und Themen',
          'x-recht': 'lesen',
          parameters: [
            { name: 'status', in: 'query', schema: { type: 'string', enum: [...STATUS_FILTER], default: 'offen' } },
            { name: 'seit', in: 'query', schema: { type: 'string' }, description: 'nur seit diesem Zeitpunkt geänderte oder neue (ISO 8601)' },
          ],
          responses: { 200: ok({ type: 'array', items: aufgabe }), 400: fehler, ...STANDARD },
        },
      },
      [`${EXTERN_PFAD}/aufgaben/{id}`]: {
        get: { summary: 'Eine Aufgabe', 'x-recht': 'lesen', parameters: [idParam], responses: { 200: ok(aufgabe), 404: fehler, ...STANDARD } },
      },
      [`${EXTERN_PFAD}/aufgaben/{id}/erledigt`]: schreib(
        'Erledigt melden',
        'Nur für an dich delegierte Aufgaben und Themen. Die Aufgabe wird beim Benutzer abgehakt (wiederkehrende legen die nächste an).',
        { type: 'object', properties: { kommentar: { type: 'string', maxLength: MAX_KOMMENTAR } } },
      ),
      [`${EXTERN_PFAD}/aufgaben/{id}/kommentar`]: schreib(
        'Kommentieren oder Rückfrage',
        'Kommentar im Verlauf. rueckfrage: true holt die Aufgabe auf den Heute-Bildschirm des Benutzers.',
        { type: 'object', required: ['text'], properties: { text: { type: 'string', maxLength: MAX_KOMMENTAR }, rueckfrage: { type: 'boolean', default: false } } },
      ),
      [`${EXTERN_PFAD}/aufgaben/{id}/datum`]: schreib(
        'Neues Datum vorschlagen',
        'Ändert die Fälligkeit nicht; Vorschlag im Verlauf und auf dem Heute-Bildschirm des Benutzers.',
        { type: 'object', required: ['datum'], properties: { datum: { type: 'string', format: 'date' }, kommentar: { type: 'string', maxLength: MAX_KOMMENTAR } } },
      ),
      [`${EXTERN_PFAD}/themen`]: schreib(
        'Thema für das nächste Gespräch anlegen',
        'Legt ein Thema (art thema) mit dir als Person an.',
        { type: 'object', required: ['titel'], properties: { titel: { type: 'string', maxLength: MAX_THEMA_TITEL }, beschreibung: { type: 'string', maxLength: MAX_KOMMENTAR } } },
        false,
      ),
      [`${EXTERN_PFAD}/vorhaben`]: {
        get: { summary: 'Vorhaben, in die du eingebunden bist', 'x-recht': 'lesen', responses: { 200: ok({ type: 'array', items: { type: 'object' } }), ...STANDARD } },
      },
      [`${EXTERN_PFAD}/vorhaben/{id}`]: {
        get: {
          summary: 'Ein Vorhaben mit Meilensteinen, Aufgaben (ich_zustaendig, wartet_auf_abnahme), Beteiligten und den letzten 20 Verlaufseinträgen',
          'x-recht': 'lesen',
          parameters: [idParam],
          responses: { 200: ok({ type: 'object' }), 404: fehler, ...STANDARD },
        },
      },
      [`${EXTERN_PFAD}/vorhaben/{id}/aufgaben`]: schreib(
        'Aufgabe im Vorhaben anlegen',
        'Kurzschrift wie in der App (">Max Abstimmung vorbereiten bis fr !") oder titel, optional notiz und faellig. Ohne >Name bist du zuständig.',
        { type: 'object', properties: { kurzschrift: { type: 'string', maxLength: 1000 }, titel: { type: 'string', maxLength: 500 }, notiz: { type: 'string' }, faellig: { type: 'string', format: 'date' } } },
      ),
      [`${EXTERN_PFAD}/vorhaben/{id}/aufgaben/{aid}/erledigt`]: schreib(
        'Vorhaben-Aufgabe erledigt melden',
        'Nur Aufgaben, für die du zuständig bist. Meist wartet sie danach auf die Abnahme (wartet_auf_abnahme).',
        { type: 'object', properties: { kommentar: { type: 'string', maxLength: MAX_KOMMENTAR } } },
      ),
      [`${EXTERN_PFAD}/vorhaben/{id}/kommentar`]: schreib(
        'Im Vorhaben kommentieren',
        'Eintrag mit deinem Namen im Verlauf des Vorhabens, optional zu einer Aufgabe (aufgabe: ID).',
        { type: 'object', required: ['text'], properties: { text: { type: 'string', maxLength: MAX_KOMMENTAR }, aufgabe: { type: 'integer' } } },
      ),
      [`${EXTERN_PFAD}/doku`]: {
        get: {
          summary: 'Anleitung (Markdown)',
          'x-recht': 'lesen',
          parameters: [{ name: 'sprache', in: 'query', schema: { type: 'string', enum: ['de', 'en'], default: 'de' } }],
          responses: { 200: { description: 'OK', content: { 'text/markdown': { schema: { type: 'string' } } } }, ...STANDARD },
        },
      },
      [`${EXTERN_PFAD}/openapi.json`]: { get: { summary: 'Diese Beschreibung', 'x-recht': 'lesen', responses: { 200: ok({ type: 'object' }), ...STANDARD } } },
    },
    components: {
      securitySchemes: {
        personenSchluessel: { type: 'http', scheme: 'bearer', bearerFormat: `${PERSON_PRAEFIX}<256 Bit base64url>`, description: 'Schlüssel der Person (vom Benutzer angelegt)' },
      },
      responses: {
        Fehler: { description: 'Fehler', content: json({ type: 'object', properties: { fehler: { type: 'string' } } }) },
      },
      schemas: {
        Aufgabe: {
          type: 'object',
          properties: {
            id: { type: 'integer' },
            titel: { type: 'string' },
            art: { type: 'string', enum: ['aufgabe', 'thema'] },
            bezug: { type: 'string', enum: ['delegiert', 'thema', 'beteiligt'] },
            status: { type: 'string', enum: ['offen', 'wartet', 'erledigt', 'verworfen'], description: 'aus Sicht der Person: an sie delegiert = offen' },
            faellig: { type: ['string', 'null'], format: 'date' },
            erwartet_bis: { type: ['string', 'null'], format: 'date', description: 'nur bei bezug delegiert' },
            prio: { type: 'integer', enum: [0, 1, 2] },
            notiz: { type: 'string', description: 'nur, wenn der Benutzer Notizen teilt' },
            unteraufgaben: { type: 'array', items: { type: 'object', properties: { id: { type: 'integer' }, titel: { type: 'string' }, status: { type: 'string' } } } },
            erstellt: { type: 'string', format: 'date-time' },
            geaendert: { type: 'string', format: 'date-time' },
            erledigt_am: { type: ['string', 'null'], format: 'date-time' },
            kommentare: { type: 'array', items: { type: 'object', properties: { zeit: { type: 'string' }, text: { type: 'string' } } } },
          },
        },
      },
    },
  };
}

// ---------- HTTP ----------

export interface ExternOptionen {
  db: DB;
  haupt: Buffer;
  bremse: Bremse;
}

/** Liefert den Verteiler für /api/extern/… und den MCP-Endpunkt für Personen (eingehängt in app.ts). */
export function externVerteiler(opt: ExternOptionen) {
  const { db, haupt, bremse } = opt;
  const rate = new Ratenbegrenzung();
  const schreibFenster = new Map<number, number[]>();

  /** höchstens MAX_SCHREIBEN_PRO_STUNDE Schreibvorgänge je Schlüssel in einer gleitenden Stunde */
  const schreibRecht = (x: Extern) => {
    if (!x.z.schreiben) throw new Fehler(403, 'Dieser Schlüssel darf nur lesen');
    const jetzt = Date.now();
    const liste = (schreibFenster.get(x.z.id) ?? []).filter((t) => t > jetzt - 3600000);
    if (liste.length >= MAX_SCHREIBEN_PRO_STUNDE) {
      schreibFenster.set(x.z.id, liste);
      throw new Fehler(429, `Höchstens ${MAX_SCHREIBEN_PRO_STUNDE} Schreibvorgänge pro Stunde. Bitte in ${Math.ceil((liste[0] + 3600000 - jetzt) / 60000)} Minuten wieder.`);
    }
    liste.push(jetzt);
    schreibFenster.set(x.z.id, liste);
  };

  const anmelden = (req: IncomingMessage, ip: string): Extern => {
    const warte = bremse.wartezeitMs(`ip:${ip}`);
    if (warte > 0) throw new Fehler(429, `Zu viele Fehlversuche. Bitte ${Math.ceil(warte / 1000)} s warten.`);
    const m = /^Bearer +(\S+)$/i.exec(String(req.headers.authorization ?? ''));
    const z = m ? pruefePersonSchluessel(db, m[1]) : null;
    if (!z) {
      bremse.fehlversuch(`ip:${ip}`);
      throw new Fehler(401, 'Personen-Schlüssel fehlt, ist ungültig, abgelaufen oder widerrufen');
    }
    const sekunden = rate.pruefe(z.id);
    if (sekunden > 0) throw new Fehler(429, `Zu viele Anfragen. Bitte ${sekunden} s warten.`);
    // nie vertrauliche Aufgaben, Änderungen daran lehnt repo.ts ab
    const k: Kontext = { ...kontext(db, haupt, z.userId), verdecken: true };
    if (!funktionAn(k, 'personenzugang')) throw new Fehler(403, TEXT_AUS);
    const person = listePersonen(k).find((p) => p.id === z.personId);
    if (!person || !person.aktiv) throw new Fehler(403, 'Die Person ist beim Benutzer nicht mehr aktiv');
    return { k, z, person, namen: schluesselNamen(db, z.userId, z.personId) };
  };

  const externServer = (x: Extern): McpServerDef => {
    const erlaubt = WERKZEUGE.filter((w) => !w.schreibend || x.z.schreiben);
    return {
      info: { name: 'aufgaben-extern', title: 'Aufgaben (Zugang für Personen)', version: VERSION },
      anleitung: `${ANLEITUNG}\nAngemeldet als ${x.person.name}, Schlüssel „${x.z.name}“, Rechte: ${x.z.schreiben ? 'lesen, schreiben' : 'lesen'}.`,
      liste: () => erlaubt.map(mcpWerkzeugInfo),
      finde: (name) => {
        const w = WERKZEUGE.find((x) => x.name === name);
        if (!w) return null;
        return {
          verweigert: w.schreibend && !x.z.schreiben ? 'Dieser Schlüssel darf nur lesen.' : undefined,
          aufruf: (args) => {
            if (w.schreibend) schreibRecht(x);
            return w.aufruf(args, x);
          },
        };
      },
    };
  };

  type Body = () => Promise<Record<string, unknown>>;
  const ROUTEN: { methode: string; muster: RegExp; schreibend?: boolean; status?: number; handler: (x: Extern, m: RegExpExecArray, q: URLSearchParams, body: Body) => Promise<unknown> | unknown }[] = [
    { methode: 'GET', muster: /^\/ich$/, handler: (x) => ich(x) },
    { methode: 'GET', muster: /^\/aufgaben$/, handler: (x, _m, q) => meineAufgaben(x, q.get('status') ?? undefined, q.get('seit') ?? undefined) },
    { methode: 'GET', muster: /^\/aufgaben\/([^/]+)$/, handler: (x, m) => aufgabeDetails(x, m[1]) },
    { methode: 'POST', muster: /^\/aufgaben\/([^/]+)\/erledigt$/, schreibend: true, handler: async (x, m, _q, b) => erledigtMelden(x, m[1], (await b()).kommentar) },
    {
      methode: 'POST',
      muster: /^\/aufgaben\/([^/]+)\/kommentar$/,
      schreibend: true,
      handler: async (x, m, _q, b) => {
        const d = await b();
        return kommentieren(x, m[1], d.text, d.rueckfrage);
      },
    },
    {
      methode: 'POST',
      muster: /^\/aufgaben\/([^/]+)\/datum$/,
      schreibend: true,
      handler: async (x, m, _q, b) => {
        const d = await b();
        return datumVorschlagen(x, m[1], d.datum, d.kommentar);
      },
    },
    { methode: 'GET', muster: /^\/vorhaben$/, handler: (x) => meineVorhaben(x) },
    { methode: 'GET', muster: /^\/vorhaben\/([^/]+)$/, handler: (x, m) => vorhabenDetail(x, m[1]) },
    {
      methode: 'POST',
      muster: /^\/vorhaben\/([^/]+)\/aufgaben$/,
      schreibend: true,
      status: 201,
      handler: async (x, m, _q, b) => vorhabenAufgabe(x, m[1], await b()),
    },
    {
      methode: 'POST',
      muster: /^\/vorhaben\/([^/]+)\/aufgaben\/([^/]+)\/erledigt$/,
      schreibend: true,
      handler: async (x, m, _q, b) => vorhabenErledigt(x, m[1], m[2], (await b()).kommentar),
    },
    {
      methode: 'POST',
      muster: /^\/vorhaben\/([^/]+)\/kommentar$/,
      schreibend: true,
      handler: async (x, m, _q, b) => {
        const d = await b();
        return vorhabenKommentar(x, m[1], d.text, d.aufgabe);
      },
    },
    {
      methode: 'POST',
      muster: /^\/themen$/,
      schreibend: true,
      status: 201,
      handler: async (x, _m, _q, b) => {
        const d = await b();
        return themaAnlegen(x, d.titel, d.beschreibung);
      },
    },
  ];

  return async function extern(
    req: IncomingMessage,
    res: ServerResponse,
    url: URL,
    ip: string,
    leseBody: (max: number) => Promise<unknown>,
  ): Promise<void> {
    const methode = req.method ?? 'GET';
    res.setHeader('Cache-Control', 'no-store');
    const istMcp = url.pathname === EXTERN_MCP_PFAD;
    const sende = (status: number, inhalt: unknown, typ = 'application/json; charset=utf-8', header: Record<string, string> = {}) => {
      if (inhalt === undefined) res.writeHead(status, header).end();
      else res.writeHead(status, { 'Content-Type': typ, ...header }).end(typeof inhalt === 'string' && !typ.startsWith('application/json') ? inhalt : JSON.stringify(inhalt));
    };
    // Nur JSON lesen, und nur, wenn etwas kommt (erledigt melden ohne Kommentar braucht keinen Inhalt)
    const body: Body = async () => {
      const kommt = req.headers['content-type'] || Number(req.headers['content-length'] ?? 0) > 0 || req.headers['transfer-encoding'];
      if (!kommt) return {};
      const d = await leseBody(MAX_BODY);
      if (!d || typeof d !== 'object' || Array.isArray(d)) throw new Fehler(400, 'JSON-Objekt erwartet');
      return d as Record<string, unknown>;
    };
    try {
      if (istMcp) {
        // wie der Haupt-Endpunkt: nur POST, keine Sitzungen, Schutz vor DNS-Rebinding
        if (methode !== 'POST') return sende(405, undefined, '', { Allow: 'POST' });
        const origin = req.headers.origin;
        if (origin && new URL(origin).host !== req.headers.host) throw new Fehler(403, 'Fremder Ursprung');
        const x = anmelden(req, ip);
        let nachricht: unknown;
        try {
          nachricht = await leseBody(MAX_BODY);
        } catch (err) {
          if (err instanceof Fehler && err.status === 400) return sende(400, { jsonrpc: '2.0', id: null, error: { code: -32700, message: 'Ungültiges JSON' } });
          throw err;
        }
        const antwort = await mcpVerarbeiteMit(nachricht, externServer(x));
        return antwort === null ? sende(202, undefined) : sende(200, antwort);
      }

      // Anmeldung vor allem anderen: ohne gültigen Schlüssel verrät die Schnittstelle nichts, auch keine Doku
      const x = anmelden(req, ip);
      const pfad = url.pathname.slice(EXTERN_PFAD.length) || '/';
      if (pfad === '/doku' && methode === 'GET') return sende(200, dokuText(url.searchParams.get('sprache')), 'text/markdown; charset=utf-8');
      if (pfad === '/openapi.json' && methode === 'GET') return sende(200, externOpenapi());
      const kandidaten = ROUTEN.filter((r) => r.muster.test(pfad));
      const r = kandidaten.find((k) => k.methode === methode);
      if (!r) throw new Fehler(kandidaten.length ? 405 : 404, kandidaten.length ? 'Methode nicht erlaubt' : 'Nicht gefunden');
      if (r.schreibend) schreibRecht(x);
      const m = r.muster.exec(pfad)!;
      const ergebnis = await r.handler(x, m, url.searchParams, body);
      sende(r.status ?? 200, ergebnis);
    } catch (err) {
      const status = err instanceof Fehler ? err.status : 500;
      if (status === 500) console.error(err);
      if (res.headersSent) return;
      const nachricht = status === 500 ? 'Interner Fehler' : (err as Error).message;
      const header: Record<string, string> = status === 401 ? { 'WWW-Authenticate': 'Bearer' } : {};
      if (istMcp) sende(status, { jsonrpc: '2.0', id: null, error: { code: -32000, message: nachricht } }, undefined, header);
      else sende(status, { fehler: nachricht }, undefined, header);
    }
  };
}
