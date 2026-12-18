// MCP-Server (Model Context Protocol) ohne Fremdabhängigkeit: JSON-RPC 2.0 für initialize,
// ping, tools/list und tools/call. Die Werkzeuge nutzen dieselbe Datenschicht wie die REST-API
// (repo.ts), also keine zweite Geschäftslogik. Rechte und Verdecken kommen aus dem API-Token.
//
// Transporte: Streamable HTTP unter MCP_PFAD (app.ts) und stdio über mcp/stdio.ts, das die
// Nachrichten unverändert an MCP_PFAD weiterreicht.
//
// Der Pfad ist bewusst nicht der übliche Standardpfad, damit automatische Scans ihn nicht sofort finden.
// Das ist nur Verschleierung; geschützt wird der Endpunkt durch das API-Token.

import type { Aufgabe, AufgabeEingabe, Person, Rolle, Status } from '../shared/types.ts';
import { BEZIEHUNGEN, MAX_ABHAENGIGKEITEN, MAX_PERSONEN_JE_AUFGABE, rollenDef, type Beziehung, type RollenDef } from '../shared/types.ts';
import { istRunde, MAX_MITGLIEDER } from '../shared/types.ts';
import { erkenneDatum, heute, isoTag, kalenderwoche, plusTage, plusWerktage, wochenStart } from '../shared/dates.ts';
import { findePerson, parseErfassung, personenDerErfassung, type PersonRef } from '../shared/parse.ts';
import { heuteAnsicht, istAktiv, seitTagen, sortiere, sortiereNachhaken, wochenSchluessel } from '../shared/logik.ts';
import { abgeschlossen, blockiertDurch, unteraufgaben, wartenAuf } from '../shared/struktur.ts';
import * as repo from './repo.ts';
import { Fehler, type Kontext } from './repo.ts';
import { agendaMarkdown } from './export.ts';
import * as zuweisung from './zuweisung.ts';
import * as scanEingang from './scans.ts';
import type { Recht } from './tokens.ts';
import { findeVorlage, kalender, leseDashboards, speichereDashboards } from './dashboards.ts';
import {
  ausVorlage,
  BAUSTEIN_ARTEN,
  MAX_DASHBOARDS,
  MAX_BAUSTEINE,
  MAX_KALENDER_TAGE,
  neueId,
  VORLAGEN,
  werteAus,
  type Baustein,
  type Dashboard,
  type DashboardVorlage,
  type Ergebnis,
} from '../shared/dashboard.ts';

import { MAPPEN, type Mappe } from '../shared/types.ts';
import { parseWiederholung, pruefeWiederholung, wiederholungText, type Wiederholung } from '../shared/wiederholung.ts';
import { ALLTAG } from './alltag/index.ts';
import { naechsterTermin, regelText } from '../shared/termin.ts';
import type { Termin } from '../shared/types.ts';
import { nachhakDatum, nachhakTage, STANDARD_NACHHAK_TAGE } from '../shared/nachhakfrist.ts';
import { aehnlichKompakt, findeAehnliche } from '../shared/dubletten.ts';
import { funktionAn } from './funktionen.ts';
import { listeTermine } from './alltag/termine.ts';
import { zielHinweis } from './alltag/zielnachweis.ts';

export const MCP_PFAD = '/roboter';

export const MCP_VERSIONEN = ['2025-11-25', '2025-06-18', '2025-03-26', '2024-11-05'];
const STANDARD_VERSION = '2025-06-18';
const SERVER_INFO = { name: 'aufgaben', title: 'Aufgaben (Notizen, Delegation, Termine)', version: '1.7.0' };

const ANLEITUNG = `Persönliche Aufgabenverwaltung des angemeldeten Benutzers (jeder Benutzer sieht nur seine eigenen Daten).
Rollen sind je Benutzer eingestellt (Buchstabe A–Z); tagesueberblick liefert sie im Feld rollen.
Status: offen, wartet (delegiert, mit Nachhaken-Datum), erledigt, verworfen. Art "thema" = Gesprächsthema für ein 1:1 oder den Jour fixe mit einer Person.
Datumsangaben: YYYY-MM-DD oder Kurzform (heute, morgen, fr, 15.1., +3, +2w, kw3).
Personen: personen listet sie mit Beziehung; person_anlegen/person_aendern pflegen Beziehung, Kürzel und Bereich (die Beziehung bestimmt die Rolle).\naufgabe_anlegen versteht die Kurzschrift der App, z. B. "S >Martina IR-Playbook aktualisieren bis kw2 !" (>Name delegiert, +Name Gesprächsthema, @Name betrifft, ! / !! Priorität, #tag, * Top 3 heute, "bis jf" bzw. "bis weekly" = nächster Regeltermin). Delegieren ohne Datum: nachhaken nach der üblichen Frist der Person (nachhak_tage). Meldet aufgabe_anlegen aehnlich, gab es die Aufgabe vielleicht schon: nachfragen. Bei Importen mehrerer Aufgaben vorher jede mit doppelte_pruefen prüfen (legt nichts an) und den Plan zeigen.
Eine Aufgabe kann mehrere Personen haben (Feld personen, die erste ist die Hauptperson). Themen stehen auf der Agenda jeder ihrer Personen; delegiert wird weiter an genau eine Person (wartet_auf). In der Kurzschrift sind mehrere @Name und +Name erlaubt.
Unteraufgaben: unteraufgabe_von verweist auf die Eltern-Aufgabe (höchstens 3 Ebenen), Rolle und Vertraulichkeit werden ohne eigene Angabe übernommen. Abhängigkeiten: haengt_von nennt Aufgaben, die vorher erledigt sein müssen; solange eine davon offen ist oder wartet, ist die Aufgabe blockiert (Feld blockiert_durch). aufgabe_details zeigt alle Bezüge einer Aufgabe.
Kalender: kalender liefert Fälligkeiten, Nachhaken-Termine und Termin-Daten in einem Zeitraum (höchstens ${MAX_KALENDER_TAGE} Tage).
Dashboards: dashboards listet die eigenen Dashboards mit ihren Bausteinen (kennzahl, balken, verlauf, anteil, liste, kanban, kalender); dashboard_auswerten rechnet eines aus, z. B. „Wie sieht mein Wochenstart-Dashboard aus?“. dashboard_anlegen (auch aus einer Vorlage wie „Wochenstart“, „Team und Führung“, „Nur Kennzahlen“) und baustein_hinzufuegen ändern sie. Ein Baustein besteht nur aus Filter und Darstellung, nie aus Aufgabeninhalten.
Zuweisen an Kollegen in der App: Eine Person kann mit einem App-Benutzer verknüpft sein (person_aendern mit benutzer = Anzeigename; nur Kollegen, die Zuweisungen empfangen). aufgabe_zuweisen delegiert an diese Person und legt die Aufgabe in ihrer App zum Annehmen bereit. zuweisungen zeigt offene eingehende (zum Annehmen mit zuweisung_annehmen oder Ablehnen mit zuweisung_ablehnen), angenommene und ausgehende. Danach gleicht die App beide Seiten ab: Erledigt/Verworfen kommt zurück (Erledigt mit der Funktion Abnahme als Meldung erledigt_gemeldet, die der Benutzer mit abnehmen oder zurueckgeben abschließt; tagesueberblick listet sie unter zur_abnahme), Verlaufseinträge erscheinen beim anderen als „Name: Text“, Titel, Notiz und Fälligkeit des Absenders kommen beim Empfänger an. Feld zuweisung an Aufgaben: an (Kollege, Status, Unteraufgaben als Zahlen) bzw. von (Absender).
Aufgaben mit "verdeckt": true sind vertraulich; dieser Zugang darf ihren Inhalt nicht sehen oder ändern. In Zahlen zählen sie mit.
Schreibende Werkzeuge vor dem Aufruf mit dem Benutzer abstimmen.`;

export interface McpKontext {
  k: Kontext;
  rechte: Recht[];
  benutzer: string;
  /** Verfügbare Dashboard-Vorlagen (mitgelieferte und vom Admin freigegebene); Standard: die mitgelieferten */
  vorlagen?: () => DashboardVorlage[];
}

// ---------- Hilfen ----------

const DATUM = /^\d{4}-\d{2}-\d{2}$/;

export type Args = Record<string, unknown>;

function text(args: Args, feld: string, max = 20000): string | undefined {
  const v = args[feld];
  if (v === undefined || v === null) return undefined;
  if (typeof v !== 'string') throw new Fehler(400, `${feld} muss Text sein`);
  if (v.length > max) throw new Fehler(400, `${feld} ist zu lang`);
  return v;
}

function zahl(args: Args, feld: string): number | undefined {
  const v = args[feld];
  if (v === undefined || v === null) return undefined;
  if (typeof v !== 'number' || !Number.isInteger(v)) throw new Fehler(400, `${feld} muss eine ganze Zahl sein`);
  return v;
}

function bool(args: Args, feld: string): boolean | undefined {
  const v = args[feld];
  if (v === undefined || v === null) return undefined;
  if (typeof v !== 'boolean') throw new Fehler(400, `${feld} muss true oder false sein`);
  return v;
}

/** YYYY-MM-DD oder deutsche Kurzform; '' oder null löscht. */
function datum(args: Args, feld: string, basis: string): string | null | undefined {
  const v = args[feld];
  if (v === undefined) return undefined;
  if (v === null || v === '') return null;
  if (typeof v !== 'string') throw new Fehler(400, `${feld}: Datum als Text erwartet`);
  if (DATUM.test(v)) return v;
  const d = erkenneDatum(v.trim(), basis);
  if (!d) throw new Fehler(400, `${feld}: Datum „${v}“ nicht erkannt`);
  return d;
}

/** Rollen sind je Benutzer eingestellt (Buchstabe A–Z). */
function rolle(args: Args, rl: RollenDef[]): Rolle | undefined {
  const v = args.rolle;
  if (v === undefined || v === null) return undefined;
  const codes = rl.map((r) => r.code);
  if (typeof v !== 'string' || !codes.includes(v.toUpperCase())) throw new Fehler(400, `rolle: eine von ${codes.join(', ')}`);
  return v.toUpperCase();
}

/** Liste von Aufgaben-Ids; null oder [] leert. */
function ids(args: Args, feld: string): number[] | undefined {
  const v = args[feld];
  if (v === undefined) return undefined;
  if (v === null) return [];
  if (!Array.isArray(v) || v.some((x) => typeof x !== 'number' || !Number.isInteger(x))) throw new Fehler(400, `${feld}: Liste von Aufgaben-IDs erwartet`);
  if (v.length > MAX_ABHAENGIGKEITEN) throw new Fehler(400, `${feld}: höchstens ${MAX_ABHAENGIGKEITEN} Aufgaben`);
  return v as number[];
}

function tags(args: Args): string[] | undefined {
  const v = args.tags;
  if (v === undefined || v === null) return undefined;
  if (!Array.isArray(v) || v.some((t) => typeof t !== 'string')) throw new Fehler(400, 'tags: Liste von Texten erwartet');
  return (v as string[]).map((t) => t.replace(/^#/, ''));
}

/** Wiederholung: Objekt {einheit, alle, wochentag?, werktage?, ab?}, Kurzform wie "%w", "%2w", "%m", "%fr" oder null. */
function wiederholung(args: Args): Wiederholung | null | undefined {
  const v = args.wiederholung;
  if (v === undefined) return undefined;
  if (v === null || v === '') return null;
  if (typeof v === 'string') {
    const w = parseWiederholung(v.trim().startsWith('%') ? v.trim() : `%${v.trim()}`);
    if (!w) throw new Fehler(400, `wiederholung: „${v}“ nicht erkannt (z. B. %w, %2w, %m, %q, %j, %t, %wt, %fr)`);
    return w;
  }
  try {
    return pruefeWiederholung(v);
  } catch (err) {
    throw new Fehler(400, (err as Error).message);
  }
}

/** Löst eine Person per ID oder Name auf; unbekannte Namen werden bei Bedarf angelegt (wie in der App). */
export class Personen {
  liste: Person[];
  neu: string[] = [];
  private k: Kontext;
  constructor(k: Kontext) {
    this.k = k;
    this.liste = repo.listePersonen(k);
  }
  name(id: number | null): string | null {
    return id == null ? null : (this.liste.find((p) => p.id === id)?.name ?? null);
  }
  finde(wert: unknown, feld: string): number | null {
    if (typeof wert === 'number') return repo.holePerson(this.k, wert).id;
    if (typeof wert !== 'string' || !wert.trim()) throw new Fehler(400, `${feld}: Name oder ID der Person angeben`);
    const p = findePerson(wert.trim(), this.liste) ?? this.liste.find((x) => x.name.toLowerCase() === wert.trim().toLowerCase());
    return p ? p.id : null;
  }
  /** wie finde, legt aber unbekannte Personen an; null bzw. '' löscht die Zuordnung. */
  loese(wert: unknown, feld: string): number | null | undefined {
    if (wert === undefined) return undefined;
    if (wert === null || wert === '') return null;
    const id = this.finde(wert, feld);
    if (id != null) return id;
    const roh = String(wert).trim();
    return this.lege(roh);
  }
  /** Liste aus Namen, Kürzeln oder IDs; unbekannte Namen werden angelegt, null leert, Doppelte fallen weg. */
  loeseListe(wert: unknown, feld: string): number[] | undefined {
    if (wert === undefined) return undefined;
    if (wert === null) return [];
    if (!Array.isArray(wert)) throw new Fehler(400, `${feld}: Liste von Namen oder IDs erwartet`);
    if (wert.length > MAX_PERSONEN_JE_AUFGABE) throw new Fehler(400, `${feld}: höchstens ${MAX_PERSONEN_JE_AUFGABE} Personen`);
    for (const w of wert)
      if (typeof w !== 'number' && (typeof w !== 'string' || !w.trim())) throw new Fehler(400, `${feld}: Name oder ID der Person angeben`);
    // erst alles prüfen, dann unbekannte Namen anlegen
    for (const w of wert) if (typeof w === 'number') repo.holePerson(this.k, w);
    return [...new Set(wert.map((w) => this.loese(w, feld) as number))];
  }
  ref(r: PersonRef | null): number | null {
    if (!r) return null;
    return r.id ?? this.lege(r.roh);
  }
  private lege(roh: string): number {
    const name = roh.charAt(0).toUpperCase() + roh.slice(1);
    const vorhanden = this.liste.find((p) => p.name.toLowerCase() === name.toLowerCase());
    if (vorhanden) return vorhanden.id;
    const p = repo.erstellePerson(this.k, { name });
    this.liste.push(p);
    this.neu.push(p.name);
    return p.id;
  }
  /** Person, die existieren muss (Filter, Agenda). */
  muss(wert: unknown, feld: string): Person {
    const id = this.finde(wert, feld);
    if (id == null) throw new Fehler(404, `Person „${String(wert)}“ nicht gefunden`);
    return this.liste.find((p) => p.id === id) ?? repo.holePerson(this.k, id);
  }
}

/**
 * Kompakte Darstellung einer Aufgabe für das Sprachmodell (Personen mit Namen).
 * Mit `nachId` (Aufgaben mit Status) wird blockiert_durch berechnet.
 */
function kompakt(a: Aufgabe, p: Personen, tag: string, notizMax = 500, nachId?: Map<number, Pick<Aufgabe, 'status'>>) {
  const o: Record<string, unknown> = {
    id: a.id,
    titel: a.titel,
    rolle: a.rolle,
    status: a.status,
  };
  if (a.art === 'thema') o.art = 'thema';
  if (a.prio) o.prio = a.prio === 2 ? 'sehr hoch' : 'hoch';
  if (a.faellig) o.faellig = a.faellig;
  if (a.status === 'offen' && a.faellig && a.faellig < tag) o.ueberfaellig = true;
  if (a.person_id) o.person = p.name(a.person_id);
  if (a.personen.length > 1) o.personen = a.personen.map((x) => p.name(x) ?? `#${x}`);
  if (a.wartet_auf_id) o.wartet_auf = p.name(a.wartet_auf_id);
  if (a.parent_id) o.unteraufgabe_von = a.parent_id;
  if (a.haengt_von.length) {
    o.haengt_von = a.haengt_von;
    if (nachId && !abgeschlossen(a.status)) {
      const b = blockiertDurch(a, nachId);
      if (b.length) o.blockiert_durch = b;
    }
  }
  if (a.nachhaken && a.status === 'wartet') {
    o.nachhaken = a.nachhaken;
    if (a.nachhaken <= tag) o.nachhaken_faellig = true;
    const seit = seitTagen(a.delegiert_at, tag);
    if (seit !== null) o.delegiert_seit_tagen = seit;
  }
  if (a.fokus === tag) o.top3_heute = true;
  if (a.termin) o.termin = a.termin;
  if (a.tags.length) o.tags = a.tags;
  if (a.notiz) o.notiz = a.notiz.length > notizMax ? a.notiz.slice(0, notizMax) + ' …' : a.notiz;
  if (a.vertraulich) o.vertraulich = true;
  if (a.verdeckt) o.verdeckt = true;
  if (a.erledigt_at && (a.status === 'erledigt' || a.status === 'verworfen')) o.erledigt_am = isoTag(new Date(a.erledigt_at));
  if (a.zuweisung) o.zuweisung = zuweisungKompakt(a.zuweisung);
  if (a.wiederholung) o.wiederholung = wiederholungText(a.wiederholung);
  if (a.mappe) o.mappe = a.mappe;
  if (a.nachgehakt_n && a.status === 'wartet') {
    o.nachgehakt = a.nachgehakt_n;
    if (a.nachgehakt_at) o.zuletzt_nachgehakt = isoTag(new Date(a.nachgehakt_at));
  }
  if (a.ruhe_bis && a.ruhe_bis > tag) o.ruhe_bis = a.ruhe_bis;
  if (a.gemeldet_at && (a.status === 'offen' || a.status === 'wartet')) {
    // Abnahme: von einem Mitarbeiter als erledigt gemeldet, wartet auf abnehmen oder zurueckgeben
    o.erledigt_gemeldet = { am: isoTag(new Date(a.gemeldet_at)), von: p.name(a.gemeldet_person) };
  }
  return o;
}

/** Zuweisung an einer Aufgabe: an wen (mit Status, Grund, Unteraufgaben als Zahlen) bzw. von wem. */
function zuweisungKompakt(z: NonNullable<Aufgabe['zuweisung']>) {
  return {
    ...(z.an_name
      ? {
          an: z.an_name,
          status: z.status,
          ...(z.grund ? { grund: z.grund } : {}),
          ...(z.unteraufgaben ? { unteraufgaben: `${z.unteraufgaben.erledigt}/${z.unteraufgaben.gesamt} erledigt` } : {}),
        }
      : {}),
    ...(z.von_name ? { von: z.von_name } : {}),
  };
}

// ---------- Werkzeuge ----------

export interface Werkzeug {
  name: string;
  title: string;
  description: string;
  recht: Recht;
  /** schreibend: Annotationen readOnlyHint=false, Client soll vorher nachfragen */
  schreibend: boolean;
  destruktiv?: boolean;
  inputSchema: Record<string, unknown>;
  aufruf: (args: Args, c: McpKontext) => unknown;
}

const S = {
  datum: { type: 'string', description: 'YYYY-MM-DD oder Kurzform (heute, morgen, fr, 15.1., +3, +2w, kw3)' },
  datumOderNull: { type: ['string', 'null'], description: 'YYYY-MM-DD oder Kurzform; null entfernt das Datum' },
  rolle: { type: 'string', pattern: '^[A-Za-z]$', description: 'Buchstabe einer Rolle des Benutzers; die Rollen stehen im Tagesüberblick (Feld rollen)' },
  person: { type: ['string', 'integer'], description: 'Name, Kürzel oder ID der Person' },
  personOderNull: { type: ['string', 'integer', 'null'], description: 'Name, Kürzel oder ID; unbekannte Namen werden angelegt; null entfernt' },
  id: { type: 'integer', description: 'ID der Aufgabe' },
  personen: {
    type: 'array',
    items: { type: ['string', 'integer'] },
    maxItems: MAX_PERSONEN_JE_AUFGABE,
    description: 'alle betroffenen Personen (Name, Kürzel oder ID), die erste ist die Hauptperson; unbekannte Namen werden angelegt',
  },
  ids: {
    type: 'array',
    items: { type: 'integer' },
    maxItems: MAX_ABHAENGIGKEITEN,
    description: 'IDs der Aufgaben, die vorher erledigt sein müssen',
  },
  wiederholung: {
    type: ['string', 'object', 'null'],
    description:
      'wiederkehrend: Kurzform %w (jede Woche), %2w, %m, %q, %j, %t (täglich), %wt (Werktage), %14t, %fr (jeden Freitag) oder Objekt {einheit: tag|woche|monat|quartal|jahr, alle, wochentag 1–7, werktage, ab: faellig|erledigt}; null beendet die Wiederholung. Beim Erledigen legt der Server die nächste Aufgabe an.',
  },
  mappe: {
    type: ['string', 'null'],
    enum: ['entscheiden', 'eskalieren', 'informieren', null],
    description: 'Chef-Mappe: Kategorie eines Themas (entscheiden, eskalieren, informieren); null entfernt',
  },
  ruhe_bis: { type: ['string', 'null'], description: 'Liegengebliebenes: bis zu diesem Datum nicht nachfragen (YYYY-MM-DD oder Kurzform); null entfernt' },
  mitglieder: {
    type: ['array', 'null'],
    items: { type: ['string', 'integer'] },
    maxItems: MAX_MITGLIEDER,
    description: 'Runde (z. B. Weekly Führungskräfte): Mitglieder als Namen, Kürzel oder IDs vorhandener Personen (keine Runden); [] oder null = einzelne Person',
  },
  anrede: { type: 'string', enum: ['du', 'sie'], description: 'Anrede im Nachhak-Text, Standard du' },
  nachhak_tage: {
    type: ['integer', 'null'],
    minimum: 1,
    maximum: 60,
    description: `Übliche Nachhakfrist in Werktagen (1–60): beim Delegieren ohne Datum wird so nachgehakt; null = Standard (${STANDARD_NACHHAK_TAGE} Werktage)`,
  },
};

/** nachhak_tage aus den Argumenten: undefined = nicht angegeben, null = Standard. */
function nachhakTageArg(args: Args): number | null | undefined {
  if (!('nachhak_tage' in args)) return undefined;
  const v = args.nachhak_tage;
  if (v === null) return null;
  if (typeof v !== 'number' || !Number.isInteger(v) || v < 1 || v > 60) throw new Fehler(400, 'nachhak_tage: ganze Zahl 1–60 (Werktage) oder null für den Standard');
  return v;
}

/** Regeltermine einer Person (eigene Tabelle, Werkzeug termine): nur Regel und nächstes Vorkommen. */
function terminInfo(termine: Termin[], p: Person, tag: string): Record<string, unknown> {
  const eigene = termine.filter((t) => t.person_id === p.id && t.aktiv);
  if (!eigene.length) return {};
  return {
    termine: eigene.map((t) => {
      const n = naechsterTermin(t.regel, tag);
      return { id: t.id, regel: regelText(t.regel), ...(n ? { naechster: `${n.datum} ${n.uhrzeit}` } : {}) };
    }),
  };
}

/** Mitglieder einer Runde aus Namen, Kürzeln oder IDs; unbekannte Namen sind ein Fehler (keine Runde mit Tippfehlern). */
function mitgliederIds(c: McpKontext, args: Args): number[] | undefined {
  const v = args.mitglieder;
  if (v === undefined) return undefined;
  if (v === null) return [];
  if (!Array.isArray(v)) throw new Fehler(400, 'mitglieder: Liste von Namen, Kürzeln oder IDs');
  if (v.length > MAX_MITGLIEDER) throw new Fehler(400, `mitglieder: höchstens ${MAX_MITGLIEDER}`);
  const p = new Personen(c.k);
  return [...new Set(v.map((x) => p.muss(x, 'mitglieder').id))];
}

function anredeArg(args: Args): 'du' | 'sie' | undefined {
  const v = text(args, 'anrede', 5);
  if (v === undefined) return undefined;
  if (v !== 'du' && v !== 'sie') throw new Fehler(400, 'anrede: du oder sie');
  return v;
}

/** Runde: Mitglieder mit Namen für die Antwort der Personen-Werkzeuge. */
function rundeInfo(c: McpKontext, p: Person): Record<string, unknown> {
  if (!istRunde(p)) return {};
  const namen = new Map(repo.listePersonen(c.k).map((x) => [x.id, x.name]));
  return { runde: true, mitglieder: (p.mitglieder ?? []).map((m) => namen.get(m) ?? `#${m}`) };
}

/** Hilfen für die Werkzeuge der Alltagsmodule (server/alltag/*), ohne Import-Kreis übergeben. */
export interface McpHilfen {
  S: typeof S;
  obj: (properties: Record<string, unknown>, required?: string[]) => Record<string, unknown>;
  text: (args: Args, feld: string, max?: number) => string | undefined;
  zahl: (args: Args, feld: string) => number | undefined;
  bool: (args: Args, feld: string) => boolean | undefined;
  datum: (args: Args, feld: string, basis: string) => string | null | undefined;
  /** Personen-Auflösung per Name, Kürzel oder Id (new h.personen(c.k)) */
  personen: (k: Kontext) => Personen;
  /** kompakte Darstellung einer Aufgabe wie in den übrigen Werkzeugen */
  kompakt: (a: Aufgabe, p: Personen, tag: string, notizMax?: number) => Record<string, unknown>;
}

/** App-Benutzer zum Verknüpfen per Anzeigename (genau oder eindeutiger Treffer im Verzeichnis); null löst. */
function findeAppBenutzer(c: McpKontext, wert: unknown): number | null {
  if (wert === null || wert === '') return null;
  if (typeof wert !== 'string') throw new Fehler(400, 'benutzer: Anzeigename als Text oder null');
  const treffer = zuweisung.verzeichnis(c.k, wert);
  const genau = treffer.filter((t) => t.anzeigename.toLowerCase() === wert.trim().toLowerCase());
  const wahl = genau.length === 1 ? genau[0] : treffer.length === 1 ? treffer[0] : undefined;
  if (wahl) return wahl.id;
  if (!treffer.length)
    throw new Fehler(404, `Kein App-Benutzer „${wert}“ gefunden. Verknüpfen geht nur mit Kollegen, die „Aufgaben von Kollegen empfangen“ eingeschaltet haben.`);
  throw new Fehler(400, `„${wert}“ ist nicht eindeutig: ${treffer.map((t) => t.anzeigename).join(', ')}`);
}

/** Status aller Aufgaben des Benutzers (ohne Inhalte) für blockiert_durch. */
const statusMap = (c: McpKontext) => new Map(repo.strukturKnoten(c.k).map((x) => [x.id, x]));

/** Kurzform (ID, Titel, Status) über die Liste des Zugangs: vertrauliche Titel sind dort verdeckt. */
function kurzListe(c: McpKontext) {
  const nachId = new Map(repo.listeAufgaben(c.k, { status: 'alle' }).map((x) => [x.id, x]));
  return (id: number) => {
    const x = nachId.get(id);
    return x ? { id, titel: x.titel, status: x.status, ...(x.verdeckt ? { verdeckt: true } : {}) } : { id, titel: null, status: null };
  };
}

/** Aufgaben, die von einer der `ids` abhingen und jetzt frei sind (ID und Titel). */
function freiGeworden(c: McpKontext, ids: number[]) {
  const frei = repo.freieNachfolger(c.k, ids);
  if (!frei.length) return [];
  const kurz = kurzListe(c);
  return frei.map((id) => {
    const { status: _s, ...rest } = kurz(id);
    return rest;
  });
}

// ---------- Dashboards ----------

/** Dashboard per Id oder Name (genau, sonst eindeutiger Anfang); ohne Angabe das Start-Dashboard bzw. das einzige. */
function findeDashboard(liste: Dashboard[], wert: unknown): Dashboard {
  if (!liste.length) throw new Fehler(404, 'Noch keine Dashboards. Mit dashboard_anlegen eines anlegen.');
  const namen = () => liste.map((d) => `„${d.name}“`).join(', ');
  if (wert === undefined || wert === null || wert === '') {
    const d = liste.find((x) => x.start) ?? (liste.length === 1 ? liste[0] : undefined);
    if (!d) throw new Fehler(400, `dashboard angeben, eines von ${namen()}`);
    return d;
  }
  if (typeof wert !== 'string') throw new Fehler(400, 'dashboard: Id oder Name als Text');
  const w = wert.trim().toLowerCase();
  const d =
    liste.find((x) => x.id === wert) ??
    liste.find((x) => x.name.toLowerCase() === w) ??
    (() => {
      const t = liste.filter((x) => x.name.toLowerCase().startsWith(w) || x.name.toLowerCase().includes(w));
      return t.length === 1 ? t[0] : undefined;
    })();
  if (!d) throw new Fehler(404, `Dashboard „${wert}“ nicht gefunden. Vorhanden: ${namen()}`);
  return d;
}

/** Ergebnis eines Bausteins für das Sprachmodell: Zahlen, Gruppen mit Namen, Listen mit Titeln (verdeckte bleiben verdeckt). */
function ergebnisText(e: Ergebnis, b: Baustein, kurz: (id: number) => Record<string, unknown>) {
  switch (e.typ) {
    case 'zahl':
      return { anzahl: e.wert, ...(b.optionen.schwelle != null ? { schwelle: b.optionen.schwelle, ueber_schwelle: e.ueberSchwelle } : {}) };
    case 'gruppen':
      return { gesamt: e.gesamt, gruppen: e.gruppen.map((g) => ({ name: g.label, anzahl: g.ids.length })) };
    case 'verlauf':
      return { messgroesse: e.messgroesse, gesamt: e.gesamt, wochen: e.wochen.map((w) => ({ kw: w.kw, ab: w.start, anzahl: w[e.messgroesse] })) };
    case 'liste':
      return { gesamt: e.gesamt, gezeigt: e.ids.length, aufgaben: e.ids.map(kurz) };
    case 'spalten':
      return { gesamt: e.gesamt, spalten: e.spalten.map((s) => ({ name: s.label, anzahl: s.ids.length, aufgaben: s.ids.slice(0, 5).map(kurz) })) };
    case 'termine':
      return { anzahl: e.eintraege.length, eintraege: e.eintraege.map((x) => ({ datum: x.datum, art: x.art, aufgabe: kurz(x.aufgabe) })) };
  }
}

function dashboardAuswerten(d: Dashboard, c: McpKontext) {
  const tag = heute();
  const aufgaben = repo.listeAufgaben(c.k, { status: 'alle' }); // alle, auch älteres Erledigtes
  const personen = repo.listePersonen(c.k);
  const kontext = { rollen: repo.rollen(c.k), personen, alle: aufgaben };
  const nachId = new Map(aufgaben.map((a) => [a.id, a]));
  const name = (id: number | null) => (id == null ? null : (personen.find((p) => p.id === id)?.name ?? null));
  const kurz = (id: number) => {
    const a = nachId.get(id);
    if (!a) return { id };
    const o: Record<string, unknown> = { id, titel: a.titel, rolle: a.rolle, status: a.status };
    if (a.faellig) o.faellig = a.faellig;
    if (a.prio) o.prio = a.prio === 2 ? 'sehr hoch' : 'hoch';
    if (a.person_id) o.person = name(a.person_id);
    if (a.wartet_auf_id) o.wartet_auf = name(a.wartet_auf_id);
    if (a.verdeckt) o.verdeckt = true;
    return o;
  };
  return {
    dashboard: { id: d.id, name: d.name, start: d.start },
    datum: tag,
    bausteine: d.bausteine.map((b) => ({ titel: b.titel, art: b.art, ergebnis: ergebnisText(werteAus(b, aufgaben, kontext, tag), b, kurz) })),
  };
}

const obj = (properties: Record<string, unknown>, required: string[] = []) => ({
  type: 'object',
  properties,
  ...(required.length ? { required } : {}),
  additionalProperties: false,
});

const WERKZEUGE: Werkzeug[] = [
  {
    name: 'tagesueberblick',
    title: 'Tagesüberblick',
    description:
      'Top 3 für heute, Überfälliges, heute Fälliges, heute nachzuhaken (Delegiertes) und weitere offene Aufgaben. Blockierte Aufgaben tragen blockiert_durch (IDs der offenen Voraussetzungen); heute_frei_geworden listet Aufgaben, deren letzte Voraussetzung heute erledigt wurde; zur_abnahme die von Mitarbeitern als erledigt gemeldeten (abnehmen oder zurueckgeben).',
    recht: 'lesen',
    schreibend: false,
    inputSchema: obj({ datum: { ...S.datum, description: 'Stichtag, Standard heute' } }),
    aufruf: (args, c) => {
      const tag = datum(args, 'datum', heute()) ?? heute();
      const p = new Personen(c.k);
      const aktiv = repo.listeAufgaben(c.k, { status: 'aktiv' });
      const aktivNachId = new Map(aktiv.map((a) => [a.id, a])); // nur aktive Aufgaben blockieren
      const h = heuteAnsicht(aktiv, tag);
      const k = (a: Aufgabe) => kompakt(a, p, tag, 200, aktivNachId);
      // frei geworden: hat Voraussetzungen, keine blockiert mehr, die zuletzt abgeschlossene am Stichtag
      const knoten = new Map(repo.strukturKnoten(c.k).map((x) => [x.id, x]));
      const frei = aktiv.filter((a) => {
        if (!a.haengt_von.length || blockiertDurch(a, aktivNachId).length) return false;
        const zuletzt = a.haengt_von.map((v) => knoten.get(v)?.erledigt_at ?? '').sort().pop();
        return !!zuletzt && isoTag(new Date(zuletzt)) === tag;
      });
      return {
        datum: tag,
        kalenderwoche: kalenderwoche(tag),
        rollen: repo.rollen(c.k).map((r) => ({ code: r.code, name: r.name, kurz: r.kurz })),
        aktiv: aktiv.length,
        delegiert: aktiv.filter((a) => a.status === 'wartet').length,
        blockiert: aktiv.filter((a) => blockiertDurch(a, aktivNachId).length).length,
        top3: h.fokus.map(k),
        ueberfaellig: h.ueberfaellig.map(k),
        heute_faellig: h.heuteFaellig.map(k),
        nachhaken: h.nachhaken.map(k),
        heute_frei_geworden: sortiere(frei).map(k),
        zur_abnahme: funktionAn(c.k, 'abnahme') ? sortiere(aktiv.filter((a) => a.gemeldet_at)).map(k) : [],
        weitere_offen: { anzahl: h.weitere.length, auswahl: h.weitere.slice(0, 10).map(k) },
      };
    },
  },
  {
    name: 'aufgaben_suchen',
    title: 'Aufgaben suchen',
    description:
      'Aufgaben filtern nach Text, Rolle, Status, Person (eine der Personen der Aufgabe oder delegiert an), Tag und Fälligkeit. Sortiert nach Priorität und Fälligkeit. Liefert je Aufgabe auch unteraufgabe_von, haengt_von und blockiert_durch.',
    recht: 'lesen',
    schreibend: false,
    inputSchema: obj({
      text: { type: 'string', description: 'Suchtext in Titel, Notiz, Termin und Tags' },
      rolle: S.rolle,
      status: { type: 'string', enum: ['aktiv', 'offen', 'wartet', 'erledigt', 'verworfen', 'alle'], description: 'Standard aktiv (offen und wartet)' },
      person: S.person,
      tag: { type: 'string', description: 'Schlagwort ohne #' },
      art: { type: 'string', enum: ['aufgabe', 'thema'] },
      faellig_bis: S.datum,
      limit: { type: 'integer', minimum: 1, maximum: 200, description: 'Standard 50' },
    }),
    aufruf: (args, c) => {
      const tag = heute();
      const status = (text(args, 'status', 20) ?? 'aktiv') as repo.Filter['status'];
      if (!['aktiv', 'alle', 'offen', 'wartet', 'erledigt', 'verworfen'].includes(status!)) throw new Fehler(400, 'Ungültiger Status');
      const p = new Personen(c.k);
      const r = rolle(args, repo.rollen(c.k));
      const person = args.person !== undefined ? p.muss(args.person, 'person').id : undefined;
      const tagFilter = text(args, 'tag', 50)?.replace(/^#/, '').toLowerCase();
      const art = text(args, 'art', 20);
      const bis = datum(args, 'faellig_bis', tag);
      const such = text(args, 'text', 200)?.toLowerCase().trim();
      const limit = Math.min(200, Math.max(1, zahl(args, 'limit') ?? 50));
      let liste = repo.listeAufgaben(c.k, { status });
      if (r) liste = liste.filter((a) => a.rolle === r);
      if (person !== undefined) liste = liste.filter((a) => a.personen.includes(person) || a.wartet_auf_id === person);
      if (tagFilter) liste = liste.filter((a) => a.tags.includes(tagFilter));
      if (art) liste = liste.filter((a) => a.art === art);
      if (bis) liste = liste.filter((a) => a.faellig && a.faellig <= bis);
      if (such)
        liste = liste.filter((a) => [a.titel, a.notiz, a.termin, ...a.tags.map((t) => '#' + t)].some((f) => f.toLowerCase().includes(such)));
      const sortiert = status === 'erledigt' || status === 'verworfen' ? liste.sort((a, b) => (b.erledigt_at ?? '').localeCompare(a.erledigt_at ?? '')) : sortiere(liste);
      const nachId = new Map(repo.strukturKnoten(c.k).map((x) => [x.id, x]));
      return { anzahl: sortiert.length, aufgaben: sortiert.slice(0, limit).map((a) => kompakt(a, p, tag, 500, nachId)) };
    },
  },
  {
    name: 'doppelte_pruefen',
    title: 'Auf Doppeltes prüfen (ohne Anlegen)',
    description:
      'Prüft eine geplante Aufgabe gegen den Bestand und legt nichts an, auch keine unbekannten Personen. Liefert die erkannte Vorschau (Titel, Rolle, Personen, Fälligkeit, Delegation, Nachhaken) und unter aehnlich die ähnlichen offenen, wartenden oder in den letzten 14 Tagen erledigten Aufgaben. Gedacht für Importe (z. B. Copilot-Block): erst jede Zeile prüfen, den Plan zeigen, dann anlegen oder an die bestehende Aufgabe hängen.',
    recht: 'lesen',
    schreibend: false,
    inputSchema: obj({
      kurzschrift: { type: 'string', description: 'wie bei aufgabe_anlegen, z. B. "S >Martina IR-Playbook aktualisieren bis kw2 !"' },
      titel: { type: 'string', description: 'statt oder zusätzlich zur Kurzschrift' },
      personen: { type: 'array', items: { type: ['string', 'integer'] }, description: 'beteiligte Personen (Name, Kürzel oder ID); erhöhen die Ähnlichkeit bei gleicher Person' },
    }),
    aufruf: (args, c) => {
      const tag = heute();
      const p = new Personen(c.k);
      const kurz = text(args, 'kurzschrift', 1000)?.trim();
      let titel = text(args, 'titel', 500)?.trim();
      const bekannte: number[] = [];
      const unbekannt: string[] = [];
      const merke = (r: PersonRef | null) => {
        if (!r) return null;
        if (r.id != null) {
          if (!bekannte.includes(r.id)) bekannte.push(r.id);
          return r.id;
        }
        if (!unbekannt.includes(r.roh)) unbekannt.push(r.roh);
        return null;
      };
      let vorschau: Record<string, unknown> = {};
      let wartetAuf: number | null = null;
      if (kurz) {
        const x = parseErfassung(kurz, p.liste, tag, repo.rollen(c.k), { termine: listeTermine(c.k) });
        for (const r of personenDerErfassung(x)) merke(r);
        wartetAuf = merke(x.wartetAuf);
        const nachhaken = x.nachhaken ?? (wartetAuf != null ? nachhakDatum(repo.holePerson(c.k, wartetAuf), tag) : null);
        titel = titel || x.titel || kurz;
        vorschau = {
          rolle: x.rolle ?? null,
          art: x.themen.length ? 'thema' : 'aufgabe',
          faellig: x.faellig ?? null,
          prio: x.prio,
          wartet_auf: wartetAuf != null ? p.name(wartetAuf) : (x.wartetAuf?.roh ?? null),
          nachhaken,
          ...(x.terminFrist?.hinweis ? { hinweis: x.terminFrist.hinweis } : {}),
        };
      }
      if (!titel) throw new Fehler(400, 'kurzschrift oder titel angeben');
      if (args.personen !== undefined) {
        if (!Array.isArray(args.personen)) throw new Fehler(400, 'personen: Liste von Namen oder IDs erwartet');
        for (const w of args.personen) {
          const id = p.finde(w, 'personen');
          if (id != null) {
            if (!bekannte.includes(id)) bekannte.push(id);
          } else if (!unbekannt.includes(String(w).trim())) unbekannt.push(String(w).trim());
        }
      }
      const aehnlich = findeAehnliche({ titel, personen: [...bekannte, wartetAuf] }, repo.listeAufgaben({ ...c.k, verdecken: false }, { status: 'alle' }), {
        heute: tag,
      }).map((x) => aehnlichKompakt(x, !c.k.verdecken));
      return {
        vorschau: { titel, ...vorschau, personen: bekannte.map((id) => p.name(id)) },
        ...(unbekannt.length ? { unbekannte_personen: unbekannt, personen_hinweis: 'Diese Namen gibt es noch nicht; aufgabe_anlegen würde sie als neue Personen anlegen.' } : {}),
        aehnlich,
        doppelt_wahrscheinlich: aehnlich.length > 0,
        ...(funktionAn(c.k, 'dubletten') ? {} : { funktion_aus: 'Der Hinweis auf Doppeltes ist in der App ausgeschaltet; geprüft wurde trotzdem.' }),
      };
    },
  },
  {
    name: 'aufgabe_anlegen',
    title: 'Aufgabe anlegen',
    description:
      'Legt eine Aufgabe an, entweder per Kurzschrift (wie die Schnellerfassung der App) oder mit Feldern. Unbekannte Personen werden angelegt. Felder ergänzen bzw. überschreiben die Kurzschrift. Mit unteraufgabe_von entsteht eine Unteraufgabe (Rolle und Vertraulichkeit kommen ohne eigene Angabe von der Eltern-Aufgabe), mit haengt_von eine Aufgabe, die erst nach anderen dran ist.',
    recht: 'schreiben',
    schreibend: true,
    inputSchema: obj({
      kurzschrift: {
        type: 'string',
        description:
          'z. B. "S >Martina IR-Playbook aktualisieren bis kw2 !"; mehrere @Name und +Name möglich. "bis jf" (auch bis 1:1, bis termin) = nächster Regeltermin mit der Person der Aufgabe, "bis weekly" bzw. "bis <Runde>" = nächster Termin dieser Runde; ohne passenden Termin bleibt die Fälligkeit leer und die Antwort enthält hinweis. >Name ohne Datum: nachhaken nach der üblichen Frist der Person',
      },
      titel: { type: 'string' },
      rolle: S.rolle,
      notiz: { type: 'string' },
      faellig: S.datum,
      prio: { type: 'integer', enum: [0, 1, 2], description: '0 normal, 1 hoch, 2 sehr hoch' },
      personen: S.personen,
      person: { ...S.person, description: 'Hauptperson, um die es geht (Name, Kürzel oder ID); ersetzt die erste Person, weitere bleiben' },
      wartet_auf: { ...S.person, description: 'delegiert an (Status wird "wartet")' },
      thema_fuer: { ...S.person, description: 'Gesprächsthema für das 1:1/Jour fixe mit dieser Person (Art "thema"); sie wird vorn in personen eingereiht' },
      unteraufgabe_von: { type: 'integer', description: 'ID der Eltern-Aufgabe' },
      haengt_von: S.ids,
      nachhaken: S.datum,
      tags: { type: 'array', items: { type: 'string' } },
      termin: { type: 'string', description: 'Termin oder Besprechung, aus der die Aufgabe stammt' },
      vertraulich: { type: 'boolean' },
      top3: { type: 'boolean', description: 'als Top 3 für heute markieren' },
      wiederholung: S.wiederholung,
      mappe: S.mappe,
    }),
    aufruf: (args, c) => {
      const tag = heute();
      const p = new Personen(c.k);
      const e: AufgabeEingabe = {};
      let personen: number[] = [];
      let terminHinweis: string | undefined;
      const kurz = text(args, 'kurzschrift', 1000)?.trim();
      if (kurz) {
        const x = parseErfassung(kurz, p.liste, tag, repo.rollen(c.k), { termine: listeTermine(c.k) });
        terminHinweis = x.terminFrist?.hinweis;
        personen = [...new Set(personenDerErfassung(x).map((r) => p.ref(r)!))];
        Object.assign(e, {
          titel: x.titel || kurz,
          rolle: x.rolle ?? undefined,
          art: x.themen.length ? 'thema' : 'aufgabe',
          prio: x.prio,
          faellig: x.faellig,
          nachhaken: x.nachhaken,
          wartet_auf_id: p.ref(x.wartetAuf),
          tags: x.tags,
          fokus: x.fokus ? tag : null,
          wiederholung: x.wiederholung,
        } satisfies AufgabeEingabe);
      }
      const titel = text(args, 'titel', 500);
      if (titel !== undefined) e.titel = titel;
      const r = rolle(args, repo.rollen(c.k));
      if (r) e.rolle = r;
      const eltern = zahl(args, 'unteraufgabe_von');
      if (!e.titel) throw new Fehler(400, 'kurzschrift oder titel angeben');
      if (!e.rolle && eltern === undefined)
        throw new Fehler(400, `Rolle fehlt: rolle (${repo.rollen(c.k).map((r) => r.code).join(', ')}) angeben oder als erstes Wort der Kurzschrift`);
      ergaenzeFelder(e, args, p, tag, false);
      // Personen: Liste ersetzt, person ersetzt die Hauptperson, thema_fuer reiht vorn ein
      const liste = p.loeseListe(args.personen, 'personen');
      if (liste !== undefined) personen = liste;
      if ('person' in args) {
        const x = p.loese(args.person, 'person');
        personen = x == null ? personen.slice(1) : [x, ...personen.slice(1).filter((y) => y !== x)];
      }
      if (args.thema_fuer !== undefined && args.thema_fuer !== null) {
        const x = p.loese(args.thema_fuer, 'thema_fuer')!;
        personen = [x, ...personen.filter((y) => y !== x)];
        e.art = 'thema';
      }
      e.personen = personen;
      if (e.wartet_auf_id && !e.nachhaken) e.nachhaken = nachhakDatum(repo.holePerson(c.k, e.wartet_auf_id), tag);
      // Hinweis auf Doppeltes: vor dem Anlegen mit dem Bestand vergleichen (auch vertrauliche, deren Titel nur mit Recht)
      const aehnlich = funktionAn(c.k, 'dubletten')
        ? findeAehnliche({ titel: e.titel, personen: [...personen, e.wartet_auf_id ?? null] }, repo.listeAufgaben({ ...c.k, verdecken: false }, { status: 'alle' }), {
            heute: tag,
          }).map((x) => aehnlichKompakt(x, !c.k.verdecken))
        : [];
      const a = repo.erstelleAufgabe(c.k, e);
      return {
        angelegt: kompakt(a, p, tag, 500, statusMap(c)),
        ...(p.neu.length ? { neue_personen: p.neu } : {}),
        ...(terminHinweis ? { hinweis: terminHinweis } : {}),
        ...(aehnlich.length
          ? {
              aehnlich,
              aehnlich_hinweis:
                'Es gab schon ähnliche Aufgaben. Frag nach, ob die neue bleiben soll; sonst die neue verwerfen (aufgabe_erledigen mit status verworfen) und den Text per verlauf_eintragen an die bestehende hängen.',
            }
          : {}),
      };
    },
  },
  {
    name: 'aufgabe_aendern',
    title: 'Aufgabe ändern',
    description:
      'Ändert Felder einer Aufgabe: Titel, Notiz, Rolle, Status, Fälligkeit, Priorität, Personen, Delegation (wartet_auf), Eltern-Aufgabe (unteraufgabe_von), Abhängigkeiten (haengt_von), Nachhaken, Tags, Top 3. Nur angegebene Felder ändern sich; personen und haengt_von ersetzen die bisherige Liste. Zyklen und mehr als 3 Ebenen werden abgelehnt. Die Änderung wird im Verlauf protokolliert.',
    recht: 'schreiben',
    schreibend: true,
    destruktiv: true,
    inputSchema: obj(
      {
        id: S.id,
        titel: { type: 'string' },
        notiz: { type: 'string', description: 'ersetzt die bisherige Notiz' },
        rolle: S.rolle,
        status: { type: 'string', enum: ['offen', 'wartet', 'erledigt', 'verworfen'] },
        faellig: S.datumOderNull,
        prio: { type: 'integer', enum: [0, 1, 2] },
        personen: { ...S.personen, type: ['array', 'null'], description: `${S.personen.description}; ersetzt die bisherige Liste, null oder [] leert sie` },
        person: { ...S.personOderNull, description: 'nur die Hauptperson ersetzen (Name, Kürzel oder ID), weitere Personen bleiben; null entfernt sie' },
        wartet_auf: { ...S.personOderNull, description: 'delegieren an; null holt die Aufgabe zurück' },
        unteraufgabe_von: { type: ['integer', 'null'], description: 'ID der Eltern-Aufgabe; null löst die Unteraufgabe heraus' },
        haengt_von: { ...S.ids, type: ['array', 'null'], description: `${S.ids.description}; ersetzt die bisherige Liste, null oder [] leert sie` },
        nachhaken: S.datumOderNull,
        tags: { type: 'array', items: { type: 'string' }, description: 'ersetzt die bisherigen Tags' },
        termin: { type: 'string' },
        vertraulich: { type: 'boolean' },
        top3: { type: 'boolean', description: 'true: Top 3 für heute, false: entfernen' },
        wiederholung: S.wiederholung,
        mappe: S.mappe,
        ruhe_bis: S.ruhe_bis,
      },
      ['id'],
    ),
    aufruf: (args, c) => {
      const tag = heute();
      const id = zahl(args, 'id');
      if (!id) throw new Fehler(400, 'id fehlt');
      const p = new Personen(c.k);
      const e: AufgabeEingabe = {};
      const titel = text(args, 'titel', 500);
      if (titel !== undefined) e.titel = titel;
      const r = rolle(args, repo.rollen(c.k));
      if (r) e.rolle = r;
      const status = text(args, 'status', 20);
      if (status !== undefined) e.status = status as Status;
      const alt = repo.holeAufgabe(c.k, id); // vor dem Anlegen unbekannter Personen: gibt es die Aufgabe?
      ergaenzeFelder(e, args, p, tag, true);
      if (e.wartet_auf_id && e.nachhaken === undefined) {
        if (!alt.nachhaken || alt.wartet_auf_id !== e.wartet_auf_id) e.nachhaken = nachhakDatum(repo.holePerson(c.k, e.wartet_auf_id), tag);
      }
      const a = repo.aendereAufgabe(c.k, id, e);
      const frei = !abgeschlossen(alt.status) && abgeschlossen(a.status) ? freiGeworden(c, [a.id]) : [];
      return {
        geaendert: kompakt(a, p, tag, 500, statusMap(c)),
        ...(frei.length ? { jetzt_frei: frei } : {}),
        ...(p.neu.length ? { neue_personen: p.neu } : {}),
      };
    },
  },
  {
    name: 'aufgabe_erledigen',
    title: 'Aufgabe erledigen',
    description:
      'Markiert eine Aufgabe als erledigt (oder verworfen). Optional mit Ergebnis, das in den Verlauf geschrieben wird. Offene Unteraufgaben bleiben ohne mit_unteraufgaben offen und werden als Warnung gemeldet. Die Antwort nennt unter jetzt_frei die Aufgaben, die dadurch nicht mehr blockiert sind.',
    recht: 'schreiben',
    schreibend: true,
    inputSchema: obj(
      {
        id: S.id,
        status: { type: 'string', enum: ['erledigt', 'verworfen'], description: 'Standard erledigt' },
        ergebnis: { type: 'string', description: 'Ergebnis oder Begründung für den Verlauf' },
        mit_unteraufgaben: { type: 'boolean', description: 'true: alle offenen Unteraufgaben (auf allen Ebenen) mit demselben Status abschließen; Standard false' },
      },
      ['id'],
    ),
    aufruf: (args, c) => {
      const tag = heute();
      const id = zahl(args, 'id');
      if (!id) throw new Fehler(400, 'id fehlt');
      const status = text(args, 'status', 20) ?? 'erledigt';
      if (status !== 'erledigt' && status !== 'verworfen') throw new Fehler(400, 'status: erledigt oder verworfen');
      const mit = bool(args, 'mit_unteraufgaben') ?? false;
      const alt = repo.holeAufgabe(c.k, id);
      // offene Unteraufgaben auf allen Ebenen, tiefste zuerst
      const knoten = repo.strukturKnoten(c.k);
      const offen: number[] = [];
      const sammle = (pid: number, gesehen: Set<number>) => {
        for (const u of unteraufgaben(pid, knoten)) {
          if (gesehen.has(u.id)) continue;
          gesehen.add(u.id);
          sammle(u.id, gesehen);
          if (!abgeschlossen(u.status)) offen.push(u.id);
        }
      };
      sammle(id, new Set([id]));
      // vor jeder Änderung prüfen, damit nichts halb abgeschlossen liegen bleibt
      if (c.k.verdecken && alt.vertraulich) throw new Fehler(403, 'Vertrauliche Aufgabe: Dieser API-Zugang hat kein Recht „vertraulich“');
      if (mit && c.k.verdecken && offen.some((u) => knoten.find((x) => x.id === u)?.vertraulich))
        throw new Fehler(403, 'Unter den Unteraufgaben ist eine vertrauliche; dieser Zugang darf sie nicht abschließen. Nichts wurde geändert.');
      const ergebnis = text(args, 'ergebnis');
      if (ergebnis?.trim()) repo.erstelleEintrag(c.k, id, ergebnis);
      if (mit) for (const u of offen) repo.aendereAufgabe(c.k, u, { status });
      const a = repo.aendereAufgabe(c.k, id, { status });
      const p = new Personen(c.k);
      const kurz = kurzListe(c);
      return {
        geaendert: kompakt(a, p, tag),
        ...(mit && offen.length ? { unteraufgaben_abgeschlossen: offen.map(kurz) } : {}),
        ...(!mit && offen.length
          ? { warnung: `${offen.length} Unteraufgabe${offen.length === 1 ? ' ist' : 'n sind'} noch offen`, offene_unteraufgaben: offen.map(kurz) }
          : {}),
        jetzt_frei: abgeschlossen(alt.status) ? [] : freiGeworden(c, mit ? [id, ...offen] : [id]),
        // Nachweis beim Abhaken: über MCP nur als Hinweis, angelegt wird nichts (KONZEPT.md 21.3)
        ...(status === 'erledigt' ? zielHinweis(c.k, id) : {}),
      };
    },
  },
  {
    name: 'aufgabe_details',
    title: 'Aufgabe mit allen Bezügen',
    description:
      'Eine Aufgabe mit allen Feldern, Personen (mit Namen), Eltern-Aufgabe, Unteraufgaben, Voraussetzungen mit Status, blockiert_durch, wird_gebraucht_von (Aufgaben, die auf diese warten) und den letzten Verlaufseinträgen.',
    recht: 'lesen',
    schreibend: false,
    inputSchema: obj({ id: S.id }, ['id']),
    aufruf: (args, c) => {
      const tag = heute();
      const id = zahl(args, 'id');
      if (!id) throw new Fehler(400, 'id fehlt');
      const a = repo.holeAufgabe(c.k, id);
      const p = new Personen(c.k);
      // Titel kommen aus der Liste des Zugangs: vertrauliche sind dort schon verdeckt
      const alle = repo.listeAufgaben(c.k, { status: 'alle' });
      const nachId = new Map(alle.map((x) => [x.id, x]));
      const bezug = (x: Aufgabe | undefined, xid: number) =>
        x ? { id: x.id, titel: x.titel, status: x.status, ...(x.verdeckt ? { verdeckt: true } : {}) } : { id: xid, titel: null, status: null };
      const eltern = a.parent_id != null ? bezug(nachId.get(a.parent_id), a.parent_id) : null;
      return {
        ...kompakt(a, p, tag, 20000, nachId),
        personen: a.personen.map((x) => ({ id: x, name: p.name(x) })),
        wartet_auf: a.wartet_auf_id ? { id: a.wartet_auf_id, name: p.name(a.wartet_auf_id) } : null,
        unteraufgabe_von: eltern,
        unteraufgaben: unteraufgaben(a.id, alle).map((x) => ({
          ...bezug(x, x.id),
          ...(blockiertDurch(x, nachId).length && !abgeschlossen(x.status) ? { blockiert: true } : {}),
        })),
        voraussetzungen: a.haengt_von.map((v) => bezug(nachId.get(v), v)),
        blockiert_durch: abgeschlossen(a.status) ? [] : blockiertDurch(a, nachId),
        wird_gebraucht_von: wartenAuf(a.id, alle).map((x) => bezug(x, x.id)),
        erstellt: a.created_at,
        verlauf: a.verdeckt
          ? []
          : repo
              .listeEintraege(c.k, a.id)
              .slice(0, 20)
              .map((v) => ({ zeit: v.created_at, text: v.text, quelle: v.quelle })),
      };
    },
  },
  {
    name: 'verlauf_eintragen',
    title: 'Verlauf eintragen',
    description: 'Hängt einen Stand, ein Ergebnis oder eine Notiz mit Zeitstempel an den Verlauf einer Aufgabe.',
    recht: 'schreiben',
    schreibend: true,
    inputSchema: obj({ id: S.id, text: { type: 'string' } }, ['id', 'text']),
    aufruf: (args, c) => {
      const id = zahl(args, 'id');
      if (!id) throw new Fehler(400, 'id fehlt');
      return { eingetragen: repo.erstelleEintrag(c.k, id, text(args, 'text')) };
    },
  },
  {
    name: 'wartet_auf',
    title: 'Wartet auf',
    description: 'Delegierte Aufgaben je Person mit Nachhaken-Datum und Tagen seit der Delegation; optional nur eine Person oder nur fälliges Nachhaken.',
    recht: 'lesen',
    schreibend: false,
    inputSchema: obj({ person: S.person, nur_faellig: { type: 'boolean', description: 'nur Aufgaben, bei denen heute nachzuhaken ist' } }),
    aufruf: (args, c) => {
      const tag = heute();
      const p = new Personen(c.k);
      const person = args.person !== undefined ? p.muss(args.person, 'person').id : undefined;
      const nurFaellig = bool(args, 'nur_faellig') ?? false;
      let liste = repo.listeAufgaben(c.k, { status: 'wartet' });
      if (person !== undefined) liste = liste.filter((a) => a.wartet_auf_id === person);
      if (nurFaellig) liste = liste.filter((a) => a.nachhaken && a.nachhaken <= tag);
      const gruppen = new Map<number, Aufgabe[]>();
      for (const a of sortiereNachhaken(liste)) gruppen.set(a.wartet_auf_id ?? 0, [...(gruppen.get(a.wartet_auf_id ?? 0) ?? []), a]);
      return {
        anzahl: liste.length,
        nachhaken_faellig: liste.filter((a) => a.nachhaken && a.nachhaken <= tag).length,
        personen: [...gruppen.entries()].map(([pid, aufgaben]) => ({
          person: p.name(pid) ?? 'Unbekannt',
          aufgaben: aufgaben.map((a) => kompakt(a, p, tag, 200)),
        })),
      };
    },
  },
  {
    name: 'agenda',
    title: 'Agenda',
    description: 'Agenda für ein 1:1 oder den Jour fixe mit einer Person als Markdown: Gesprächsthemen (auch solche mit mehreren Personen), an die Person delegierte Punkte, weitere Punkte mit Bezug.',
    recht: 'lesen',
    schreibend: false,
    inputSchema: obj({ person: S.person }, ['person']),
    aufruf: (args, c) => {
      const p = new Personen(c.k).muss(args.person, 'person');
      return agendaMarkdown(c.k, p.id);
    },
  },
  {
    name: 'wochenrueckblick',
    title: 'Wochenrückblick',
    description: 'Kennzahlen und Listen einer Woche: erledigt, neu, überfällig, delegiert länger als 14 Tage, offene Gesprächsthemen, Wochenziele je Rolle.',
    recht: 'lesen',
    schreibend: false,
    inputSchema: obj({ woche_versatz: { type: 'integer', description: '0 diese Woche (Standard), -1 vorige, 1 nächste' } }),
    aufruf: (args, c) => {
      const tag = heute();
      const versatz = zahl(args, 'woche_versatz') ?? 0;
      if (Math.abs(versatz) > 104) throw new Fehler(400, 'woche_versatz zu groß');
      const start = plusTage(wochenStart(tag), versatz * 7);
      const ende = plusTage(start, 6);
      const schluessel = wochenSchluessel(start);
      const p = new Personen(c.k);
      const alle = repo.listeAufgaben(c.k, { status: 'alle' });
      const inWoche = (iso: string | null) => !!iso && isoTag(new Date(iso)) >= start && isoTag(new Date(iso)) <= ende;
      const erledigt = alle.filter((a) => a.status === 'erledigt' && inWoche(a.erledigt_at));
      const neu = alle.filter((a) => inWoche(a.created_at));
      const ueberfaellig = sortiere(alle.filter((a) => a.status === 'offen' && a.faellig && a.faellig < tag));
      const alt = sortiereNachhaken(alle.filter((a) => a.status === 'wartet' && (seitTagen(a.delegiert_at, tag) ?? 0) > 14));
      const themen = alle.filter((a) => istAktiv(a) && a.art === 'thema');
      const ziele: Record<string, string> = {};
      const rl = repo.rollen(c.k);
      for (const r of rl) {
        const v = repo.einstellung(c.k, `wochenziel:${schluessel}:${r.code}`);
        if (v) ziele[`${r.code} ${rollenDef(rl, r.code).kurz}`] = v;
      }
      const k = (a: Aufgabe) => kompakt(a, p, tag, 200);
      return {
        woche: schluessel,
        von: start,
        bis: ende,
        kennzahlen: { erledigt: erledigt.length, neu: neu.length, ueberfaellig: ueberfaellig.length, delegiert_ueber_14_tage: alt.length },
        wochenziele: ziele,
        erledigt: erledigt.map(k),
        ueberfaellig: ueberfaellig.map(k),
        delegiert_ueber_14_tage: alt.map(k),
        offene_themen: p.liste
          .filter((x) => themen.some((a) => a.personen.includes(x.id)))
          .map((x) => ({ person: x.name, anzahl: themen.filter((a) => a.personen.includes(x.id)).length })),
      };
    },
  },
  // ---------- Personen ----------
  {
    name: 'personen',
    title: 'Personen auflisten',
    description:
      'Alle Personen mit Beziehung (mitarbeiter, chef, kollege, kunde, privat, sonstige), Kürzel, Bereich, der Rolle, die sie mitbringt, und der Zahl offener Themen und delegierter Aufgaben. Runden (z. B. ein Weekly mit Führungskräften) tragen runde: true und ihre Mitglieder; anrede: sie steht bei Personen, die gesiezt werden.',
    recht: 'lesen',
    schreibend: false,
    inputSchema: obj({ inaktive: { type: 'boolean', description: 'auch deaktivierte Personen, Standard false' } }),
    aufruf: (args, c) => {
      const rl = repo.rollen(c.k);
      const aktiv = repo.listeAufgaben(c.k, { status: 'aktiv' });
      const alle = repo.listePersonen(c.k);
      const termine = listeTermine(c.k);
      return alle
        .filter((p) => p.aktiv || args.inaktive === true)
        .map((p) => ({
          id: p.id,
          name: p.name,
          kuerzel: p.kuerzel || null,
          bereich: p.bereich || null,
          beziehung: p.beziehung,
          rolle: rl.find((r) => r.beziehung.includes(p.beziehung))?.code ?? null,
          aktiv: p.aktiv,
          offene_themen: aktiv.filter((a) => a.art === 'thema' && a.personen.includes(p.id)).length,
          wartet_auf: aktiv.filter((a) => a.wartet_auf_id === p.id).length,
          ...(p.benutzer_id != null ? { app_benutzer: p.benutzer_name, zuweisbar: p.zuweisbar === true } : {}),
          ...(istRunde(p) ? { runde: true, mitglieder: (p.mitglieder ?? []).map((m) => alle.find((x) => x.id === m)?.name ?? `#${m}`) } : {}),
          ...(p.anrede === 'sie' ? { anrede: 'sie' } : {}),
          nachhak_tage: nachhakTage(p),
          ...terminInfo(termine, p, heute()),
        }));
    },
  },
  {
    name: 'person_anlegen',
    title: 'Person anlegen',
    description:
      'Legt eine Person an. Die Beziehung bestimmt, welche Rolle Aufgaben zu dieser Person bekommen (z. B. mitarbeiter → Personal-Rolle). Mit mitglieder entsteht eine Runde (z. B. „Weekly Führungskräfte“), die wie eine Person Themen sammelt (+Weekly). anrede (du/sie) bestimmt den Nachhak-Text.',
    recht: 'schreiben',
    schreibend: true,
    inputSchema: obj(
      {
        name: { type: 'string', description: 'Vor- und ggf. Nachname, wie in der Kurzschrift verwendet' },
        beziehung: { type: 'string', enum: Object.keys(BEZIEHUNGEN), description: 'Standard sonstige' },
        kuerzel: { type: 'string', description: 'optionales Kürzel für die Kurzschrift, z. B. Pat' },
        bereich: { type: 'string', description: 'optional, z. B. Abteilung oder Firma' },
        mitglieder: S.mitglieder,
        anrede: S.anrede,
        nachhak_tage: S.nachhak_tage,
      },
      ['name'],
    ),
    aufruf: (args, c) => {
      const name = text(args, 'name', 100)?.trim();
      if (!name) throw new Fehler(400, 'name fehlt');
      const vorhanden = repo.listePersonen(c.k).find((p) => p.name.toLowerCase() === name.toLowerCase());
      if (vorhanden) throw new Fehler(409, `${vorhanden.name} gibt es schon (ID ${vorhanden.id}); zum Ändern person_aendern nutzen`);
      const mitglieder = mitgliederIds(c, args);
      const anrede = anredeArg(args);
      const frist = nachhakTageArg(args);
      const p = repo.erstellePerson(c.k, {
        ...(frist !== undefined ? { nachhak_tage: frist } : {}),
        name,
        beziehung: (text(args, 'beziehung', 20) as Beziehung | undefined) ?? 'sonstige',
        kuerzel: text(args, 'kuerzel', 100),
        bereich: text(args, 'bereich', 100),
        ...(mitglieder !== undefined ? { mitglieder } : {}),
        ...(anrede !== undefined ? { anrede } : {}),
      });
      return {
        angelegt: {
          id: p.id,
          name: p.name,
          beziehung: p.beziehung,
          kuerzel: p.kuerzel || null,
          bereich: p.bereich || null,
          nachhak_tage: nachhakTage(p),
          ...rundeInfo(c, p),
        },
      };
    },
  },
  {
    name: 'person_aendern',
    title: 'Person ändern',
    description:
      'Ändert Name, Beziehung, Kürzel, Bereich, Anrede (du/sie), übliche Nachhakfrist (nachhak_tage, Werktage) oder Mitglieder einer Person bzw. Runde oder deaktiviert sie (aktiv=false). mitglieder ersetzt die Liste; [] oder null macht aus der Runde wieder eine einzelne Person. Deaktivierte Personen bleiben an ihren Aufgaben erhalten. Mit benutzer wird die Person mit einem App-Benutzer (Kollege mit eigenem Konto) verknüpft, damit sich Aufgaben in seine App zuweisen lassen; gesucht wird nach dem Anzeigenamen, nur unter Kollegen, die Zuweisungen empfangen. null löst die Verknüpfung. Regeltermine (Weekly, Jour fixe) pflegen termin_anlegen und termin_aendern.',
    recht: 'schreiben',
    schreibend: true,
    inputSchema: obj(
      {
        person: S.person,
        name: { type: 'string' },
        beziehung: { type: 'string', enum: Object.keys(BEZIEHUNGEN) },
        kuerzel: { type: 'string' },
        bereich: { type: 'string' },
        aktiv: { type: 'boolean' },
        benutzer: { type: ['string', 'null'], description: 'Anzeigename des App-Benutzers zum Verknüpfen (mindestens 2 Zeichen, muss eindeutig sein); null löst die Verknüpfung' },
        mitglieder: S.mitglieder,
        anrede: S.anrede,
        nachhak_tage: S.nachhak_tage,
      },
      ['person'],
    ),
    aufruf: (args, c) => {
      const p = new Personen(c.k).muss(args.person, 'person');
      const teil: Partial<Person> = {};
      const name = text(args, 'name', 100);
      if (name !== undefined) teil.name = name;
      const beziehung = text(args, 'beziehung', 20);
      if (beziehung !== undefined) teil.beziehung = beziehung as Beziehung;
      const kuerzel = text(args, 'kuerzel', 100);
      if (kuerzel !== undefined) teil.kuerzel = kuerzel;
      const bereich = text(args, 'bereich', 100);
      if (bereich !== undefined) teil.bereich = bereich;
      if (args.aktiv !== undefined) {
        if (typeof args.aktiv !== 'boolean') throw new Fehler(400, 'aktiv: true oder false');
        teil.aktiv = args.aktiv;
      }
      if (args.benutzer !== undefined) teil.benutzer_id = findeAppBenutzer(c, args.benutzer);
      const mitglieder = mitgliederIds(c, args);
      if (mitglieder !== undefined) teil.mitglieder = mitglieder;
      const anrede = anredeArg(args);
      if (anrede !== undefined) teil.anrede = anrede;
      const frist = nachhakTageArg(args);
      if (frist !== undefined) teil.nachhak_tage = frist;
      if (!Object.keys(teil).length) throw new Fehler(400, 'Nichts zu ändern');
      const neu = repo.aenderePerson(c.k, p.id, teil);
      return {
        geaendert: {
          id: neu.id,
          name: neu.name,
          beziehung: neu.beziehung,
          kuerzel: neu.kuerzel || null,
          bereich: neu.bereich || null,
          aktiv: neu.aktiv,
          app_benutzer: neu.benutzer_id != null ? neu.benutzer_name : null,
          anrede: neu.anrede ?? 'du',
          nachhak_tage: nachhakTage(neu),
          ...rundeInfo(c, neu),
        },
      };
    },
  },

  // ---------- Zuweisungen an Kollegen in der App ----------
  {
    name: 'zuweisungen',
    title: 'Zuweisungen',
    description:
      'Zuweisungen an und von Kollegen in der App: eingehend (offen, zum Annehmen oder Ablehnen, mit Vorschlag für die Rolle), angenommen (mit der eigenen Aufgabe) und ausgehend (Status beim Kollegen, Grund einer Ablehnung, Fortschritt der Unteraufgaben als Zahlen).',
    recht: 'lesen',
    schreibend: false,
    inputSchema: obj({}),
    aufruf: (_args, c) => {
      const l = zuweisung.liste(c.k);
      return {
        eingehend: l.eingehend.map((z) => ({
          id: z.id,
          von: z.von_name,
          titel: z.titel,
          ...(z.notiz ? { notiz: z.notiz } : {}),
          ...(z.faellig ? { faellig: z.faellig } : {}),
          ...(z.vertraulich ? { vertraulich: true } : {}),
          ...(z.verdeckt ? { verdeckt: true } : {}),
          seit: z.created_at,
          rolle_vorschlag: z.vorschlag.rolle,
        })),
        angenommen: l.angenommen.map((z) => ({ id: z.id, von: z.von_name, status: z.status, aufgabe_id: z.aufgabe_id })),
        ausgehend: l.ausgehend.map((z) => ({
          id: z.id,
          an: z.an_name,
          status: z.status,
          aufgabe_id: z.aufgabe_id,
          ...(z.grund ? { grund: z.grund } : {}),
          ...(z.unteraufgaben ? { unteraufgaben: `${z.unteraufgaben.erledigt}/${z.unteraufgaben.gesamt} erledigt` } : {}),
          seit: z.created_at,
        })),
      };
    },
  },
  {
    name: 'aufgabe_zuweisen',
    title: 'Aufgabe in der App eines Kollegen zuweisen',
    description:
      'Delegiert eine Aufgabe an eine Person, die mit einem App-Benutzer verknüpft ist, und legt sie in dessen App zum Annehmen bereit (Status wartet, Nachhaken ohne Angabe nach der üblichen Frist der Person, Standard 3 Werktage). Lehnt der Kollege ab, liegt die Aufgabe wieder bei dir. Höchstens 50 Zuweisungen pro Stunde.',
    recht: 'schreiben',
    schreibend: true,
    inputSchema: obj({ id: S.id, an: { ...S.person, description: 'Name, Kürzel oder ID der verknüpften Person' }, nachhaken: S.datum }, ['id', 'an']),
    aufruf: (args, c) => {
      const tag = heute();
      const id = zahl(args, 'id');
      if (!id) throw new Fehler(400, 'id fehlt');
      const p = new Personen(c.k);
      const alt = repo.holeAufgabe(c.k, id);
      const person = p.muss(args.an, 'an');
      const nh = datum(args, 'nachhaken', tag);
      const e: AufgabeEingabe = { wartet_auf_id: person.id, zuweisen: true };
      if (nh !== undefined) e.nachhaken = nh;
      else if (!alt.nachhaken || alt.wartet_auf_id !== person.id) e.nachhaken = nachhakDatum(person, tag);
      const a = repo.aendereAufgabe(c.k, id, e);
      return { zugewiesen: kompakt(a, p, tag, 500, statusMap(c)) };
    },
  },
  {
    name: 'zuweisung_annehmen',
    title: 'Zuweisung annehmen',
    description:
      'Nimmt eine offene Zuweisung an: Sie wird zu einer eigenen Aufgabe (mit der mit dem Absender verknüpften Person als Hauptperson). Ohne rolle gilt der Vorschlag aus zuweisungen.',
    recht: 'schreiben',
    schreibend: true,
    inputSchema: obj({ id: { type: 'integer', description: 'ID der Zuweisung (aus zuweisungen)' }, rolle: S.rolle }, ['id']),
    aufruf: (args, c) => {
      const id = zahl(args, 'id');
      if (!id) throw new Fehler(400, 'id fehlt');
      const r = rolle(args, repo.rollen(c.k));
      const a = zuweisung.annehmen(c.k, id, r ? { rolle: r } : {});
      return { angenommen: kompakt(a, new Personen(c.k), heute()) };
    },
  },
  {
    name: 'zuweisung_ablehnen',
    title: 'Zuweisung ablehnen',
    description: 'Lehnt eine offene Zuweisung ab, optional mit Grund. Beim Absender wird die Delegation aufgehoben und der Grund in den Verlauf geschrieben.',
    recht: 'schreiben',
    schreibend: true,
    destruktiv: true,
    inputSchema: obj({ id: { type: 'integer', description: 'ID der Zuweisung (aus zuweisungen)' }, grund: { type: 'string', maxLength: 500 } }, ['id']),
    aufruf: (args, c) => {
      const id = zahl(args, 'id');
      if (!id) throw new Fehler(400, 'id fehlt');
      zuweisung.ablehnen(c.k, id, { grund: text(args, 'grund', 500) });
      return { abgelehnt: true, id };
    },
  },

  // ---------- Kalender und Dashboards ----------
  {
    name: 'kalender',
    title: 'Kalender',
    description: `Einträge in einem Zeitraum (höchstens ${MAX_KALENDER_TAGE} Tage), nach Datum sortiert: Fälligkeit (art faellig), Nachhaken bei Delegiertem (nachhaken) und Datum aus „Aus Termin“ (termin). Erledigtes steht mit status erledigt dabei, Verworfenes fehlt.`,
    recht: 'lesen',
    schreibend: false,
    inputSchema: obj({ von: { ...S.datum, description: 'erster Tag, Standard heute' }, bis: { ...S.datum, description: 'letzter Tag (einschließlich), Standard von + 6 Tage' } }),
    aufruf: (args, c) => {
      const tag = heute();
      const von = datum(args, 'von', tag) ?? tag;
      const bis = datum(args, 'bis', von) ?? plusTage(von, 6);
      const p = new Personen(c.k);
      const eintraege = kalender(c.k, von, bis);
      return { von, bis, anzahl: eintraege.length, eintraege: eintraege.map((e) => ({ datum: e.datum, art: e.art, aufgabe: kompakt(e.aufgabe, p, tag, 200) })) };
    },
  },
  {
    name: 'dashboards',
    title: 'Dashboards auflisten',
    description: 'Die eigenen Dashboards mit ihren Bausteinen (Art, Titel, Größe, Filter, Optionen). Das Dashboard mit start: true ist die Startseite der App. Personen in Filtern stehen als Ids, dazu personen_namen.',
    recht: 'lesen',
    schreibend: false,
    inputSchema: obj({}),
    aufruf: (_args, c) => {
      const p = new Personen(c.k);
      return leseDashboards(c.k).map((d) => ({
        id: d.id,
        name: d.name,
        start: d.start,
        bausteine: d.bausteine.map((b) => ({
          id: b.id,
          art: b.art,
          titel: b.titel,
          groesse: b.groesse,
          filter: b.filter,
          ...(b.filter.personen?.length ? { personen_namen: b.filter.personen.map((x) => p.name(x) ?? `#${x}`) } : {}),
          optionen: b.optionen,
        })),
      }));
    },
  },
  {
    name: 'dashboard_auswerten',
    title: 'Dashboard auswerten',
    description:
      'Rechnet ein Dashboard mit den aktuellen Daten aus: je Baustein Titel und Ergebnis (Kennzahl, Gruppen, Wochenverlauf, Liste mit Titeln, Kanban-Spalten, Kalendereinträge). Rechnet über alle Aufgaben, auch älteres Erledigtes. Vertrauliches zählt in Zahlen mit und bleibt in Listen verdeckt, wenn dieser Zugang kein Recht „vertraulich“ hat.',
    recht: 'lesen',
    schreibend: false,
    inputSchema: obj({ dashboard: { type: 'string', description: 'Id oder Name; ohne Angabe das Start-Dashboard' } }),
    aufruf: (args, c) => dashboardAuswerten(findeDashboard(leseDashboards(c.k), args.dashboard), c),
  },
  {
    name: 'dashboard_anlegen',
    title: 'Dashboard anlegen',
    description: `Legt ein Dashboard an, leer oder aus einer Vorlage (mitgeliefert: Wochenstart, Team und Führung, Nur Kennzahlen; dazu vom Admin freigegebene). Höchstens ${MAX_DASHBOARDS} Dashboards. start: true macht es zur Startseite der App.`,
    recht: 'schreiben',
    schreibend: true,
    inputSchema: obj(
      {
        name: { type: 'string', maxLength: 60, description: 'Name des Dashboards; ohne Angabe der Name der Vorlage' },
        vorlage: { type: 'string', description: 'Id oder Name einer Vorlage, z. B. wochenstart' },
        start: { type: 'boolean', description: 'als Startseite der App, Standard false' },
      },
    ),
    aufruf: (args, c) => {
      const liste = leseDashboards(c.k);
      if (liste.length >= MAX_DASHBOARDS) throw new Fehler(400, `Höchstens ${MAX_DASHBOARDS} Dashboards`);
      const name = text(args, 'name', 60)?.trim();
      const vName = text(args, 'vorlage', 100)?.trim();
      if (!name && !vName) throw new Fehler(400, 'name oder vorlage angeben');
      const ids = liste.map((d) => d.id);
      let d: Dashboard;
      if (vName) {
        const vorlagen = c.vorlagen?.() ?? VORLAGEN;
        const v = findeVorlage(vorlagen, vName);
        if (!v) throw new Fehler(404, `Vorlage „${vName}“ nicht gefunden. Vorhanden: ${vorlagen.map((x) => `${x.id} („${x.name}“)`).join(', ')}`);
        d = ausVorlage(v, ids, name || v.name);
      } else d = { id: neueId('d', ids), name: name!, start: false, bausteine: [] };
      if (liste.some((x) => x.name.toLowerCase() === d.name.toLowerCase())) throw new Fehler(409, `Ein Dashboard „${d.name}“ gibt es schon`);
      const start = bool(args, 'start') === true;
      const neu = speichereDashboards(c.k, [...liste.map((x) => (start ? { ...x, start: false } : x)), { ...d, start }]);
      const gespeichert = neu[neu.length - 1];
      return {
        angelegt: { id: gespeichert.id, name: gespeichert.name, start: gespeichert.start, bausteine: gespeichert.bausteine.map((b) => ({ art: b.art, titel: b.titel })) },
      };
    },
  },
  {
    name: 'baustein_hinzufuegen',
    title: 'Baustein hinzufügen',
    description: `Hängt einen Baustein an ein Dashboard an (höchstens ${MAX_BAUSTEINE}). Arten: ${BAUSTEIN_ARTEN.map((a) => `${a.id} (${a.beschreibung})`).join('; ')}. Liefert das Ergebnis mit den aktuellen Daten.`,
    recht: 'schreiben',
    schreibend: true,
    inputSchema: obj(
      {
        dashboard: { type: 'string', description: 'Id oder Name des Dashboards' },
        art: { type: 'string', enum: BAUSTEIN_ARTEN.map((a) => a.id) },
        titel: { type: 'string', maxLength: 80 },
        filter: {
          type: 'object',
          description:
            'Welche Aufgaben: rollen (Buchstaben), personen (Namen oder Ids), status (offen, wartet, erledigt, verworfen; Standard offen und wartet), arten (aufgabe, thema), prio (0, 1, 2), tags, faellig (ueberfaellig, heute, woche, naechste7, naechste30, ohne, mit), erledigtTage (nur bei erledigt/verworfen), nurBlockiert, nurDelegiert, unteraufgaben (alle, ohne, nur), suche',
        },
        groesse: { type: 'string', enum: ['viertel', 'halb', 'voll'], description: 'Standard halb' },
        optionen: {
          type: 'object',
          description:
            'kennzahl: schwelle (rot ab); balken: nach (rolle, person, status, prio, tag); verlauf: messgroesse (erledigt, neu), wochen (8, 12, 26), darstellung (linie, flaeche); anteil: vergleich (delegiert, ueberfaellig, blockiert, art) oder nach; liste: sortierung (faellig, prio, neu, erledigt), max (1–50); kanban: spaltenNach (fluss, rolle, person, prio); kalender: tage (7, 14)',
        },
      },
      ['dashboard', 'art', 'titel'],
    ),
    aufruf: (args, c) => {
      const liste = leseDashboards(c.k);
      const d = findeDashboard(liste, args.dashboard);
      if (d.bausteine.length >= MAX_BAUSTEINE) throw new Fehler(400, `Höchstens ${MAX_BAUSTEINE} Bausteine je Dashboard`);
      const filter = args.filter;
      if (filter != null && (typeof filter !== 'object' || Array.isArray(filter))) throw new Fehler(400, 'filter: Objekt erwartet');
      const f = { ...((filter as Record<string, unknown>) ?? {}) };
      // Bequemlichkeit: Personen per Name, Rollen klein geschrieben
      if (Array.isArray(f.personen)) {
        const p = new Personen(c.k);
        f.personen = f.personen.map((x: unknown) => (typeof x === 'number' ? x : p.muss(x, 'filter.personen').id));
      }
      if (Array.isArray(f.rollen)) f.rollen = f.rollen.map((x: unknown) => (typeof x === 'string' ? x.toUpperCase() : x));
      const b = {
        id: neueId('b', d.bausteine.map((x) => x.id)),
        art: args.art,
        titel: args.titel,
        filter: f,
        groesse: args.groesse ?? 'halb',
        optionen: args.optionen ?? {},
      };
      const neu = speichereDashboards(
        c.k,
        liste.map((x) => (x.id === d.id ? { ...x, bausteine: [...x.bausteine, b] } : x)),
      );
      const gespeichert = neu.find((x) => x.id === d.id)!;
      const baustein = gespeichert.bausteine[gespeichert.bausteine.length - 1];
      const auswertung = dashboardAuswerten({ ...gespeichert, bausteine: [baustein] }, c);
      return { dashboard: gespeichert.name, baustein, ergebnis: auswertung.bausteine[0].ergebnis };
    },
  },

  // ---------- Notizbuch-Scan: Fotos hochladen und Stand sehen (für alle, auch ohne App) ----------
  {
    name: 'scan_hochladen',
    title: 'Notizbuch-Foto hochladen',
    description:
      '[schreibt] Legt ein Foto einer Notizbuchseite in den Notizbuch-Scan (JPEG, PNG oder WebP, höchstens 8 MB, als Base64 oder data-URL). Lokale Dateien lädt im Claude-Code-Plugin besser scan_datei_hochladen hoch. Danach liest der Leser die Seite; prüfen und übernehmen in der App.',
    recht: 'schreiben',
    schreibend: true,
    inputSchema: obj({ bild: { type: 'string', description: 'Bild als Base64 oder data:image/…;base64,…' } }, ['bild']),
    aufruf: (args, c) => {
      const bild = typeof args.bild === 'string' ? args.bild : '';
      if (!bild) throw new Fehler(400, 'bild fehlt');
      const s = scanEingang.speichereScan(c.k, bild);
      return { scan_id: s.id, status: s.status, weiter: 'Der Leser liest die Seite (Dienst oder /aufgaben:scan). Prüfen und übernehmen in der App.' };
    },
  },
  {
    name: 'scans_status',
    title: 'Stand der Notizbuch-Scans',
    description: 'Listet die Scans des Benutzers mit Stand (wartet auf den Leser, wird gelesen, zum Prüfen, übernommen), Anzahl erkannter Zeilen und Seite. Ohne Inhalte.',
    recht: 'lesen',
    schreibend: false,
    inputSchema: obj({}),
    aufruf: (_args, c) =>
      scanEingang
        .listeScans(c.k)
        .slice(0, 30)
        .map((s) => ({ scan_id: s.id, status: s.status, zeilen: s.zeilen, seite: s.seite, hochgeladen: s.created_at, bild_vorhanden: s.bild_vorhanden })),
  },

  // ---------- Notizbuch-Scan (Leser, Recht "scan") ----------
  {
    name: 'scans_abholen',
    title: 'Neue Notizbuch-Scans abholen',
    description:
      'Holt die neuen Seitenfotos des Benutzers ab (für 30 Minuten reserviert) und liefert Anleitung, Ergebnis-Schema und Kontext (Rollen, Personen, offene Aufgaben). Danach je Scan scan_bild und vorschlaege_speichern.',
    recht: 'scan',
    schreibend: false,
    inputSchema: obj({ max: { type: 'integer', minimum: 1, maximum: 10, description: 'höchstens so viele Scans auf einmal, Standard 5' } }),
    aufruf: (args, c) => {
      const leser = c.k.zugang?.name ?? 'Leser';
      const scans = scanEingang.holeAb(c.k, leser, zahl(args, 'max') ?? 5);
      if (!scans.length) return { scans: [], hinweis: 'Keine neuen Scans. Nichts zu tun.' };
      const { anleitung, schema } = scanEingang.leserAnleitung();
      return { scans, anleitung, schema, kontext: scanEingang.leserKontext(c.k) };
    },
  },
  {
    name: 'scan_bild',
    title: 'Foto eines Scans',
    description: 'Liefert das Foto eines abgeholten Scans als Bild.',
    recht: 'scan',
    schreibend: false,
    inputSchema: obj({ scan_id: { type: 'integer' } }, ['scan_id']),
    aufruf: (args, c) => {
      const id = zahl(args, 'scan_id');
      if (!id) throw new Fehler(400, 'scan_id fehlt');
      const b = scanEingang.holeBild(c.k, id);
      return {
        mcpInhalt: [
          { type: 'image', data: b.bytes.toString('base64'), mimeType: b.mime },
          { type: 'text', text: `Foto von Scan ${id}. Lies die Seite nach der Anleitung aus scans_abholen.` },
        ],
      };
    },
  },
  {
    name: 'vorschlaege_speichern',
    title: 'Erkannte Zeilen ablegen',
    description:
      'Legt das Ergebnis der Erkennung (JSON nach dem Schema aus scans_abholen) zu einem Scan ab. Ändert keine Aufgaben; der Benutzer prüft und übernimmt in der App.',
    recht: 'scan',
    schreibend: true,
    inputSchema: obj({ scan_id: { type: 'integer' }, ergebnis: { type: 'object', description: 'Objekt mit kopf, zeilen, seitenhinweis' } }, ['scan_id', 'ergebnis']),
    aufruf: (args, c) => {
      const id = zahl(args, 'scan_id');
      if (!id) throw new Fehler(400, 'scan_id fehlt');
      const info = scanEingang.speichereVorschlag(c.k, id, args.ergebnis);
      return { gespeichert: true, scan_id: id, zeilen: info.zeilen };
    },
  },
  {
    name: 'scan_fehler',
    title: 'Scan als nicht lesbar melden',
    description: 'Meldet, dass ein Foto nicht ausgewertet werden kann (z. B. unscharf, keine Notizbuchseite). Der Benutzer sieht den Grund.',
    recht: 'scan',
    schreibend: true,
    inputSchema: obj({ scan_id: { type: 'integer' }, grund: { type: 'string' } }, ['scan_id', 'grund']),
    aufruf: (args, c) => {
      const id = zahl(args, 'scan_id');
      if (!id) throw new Fehler(400, 'scan_id fehlt');
      scanEingang.meldeFehler(c.k, id, args.grund);
      return { gemeldet: true, scan_id: id };
    },
  },
];

/** Gemeinsame optionale Felder für anlegen und ändern; `mitPersonen`: personen und person hier auflösen (ändern). */
function ergaenzeFelder(e: AufgabeEingabe, args: Args, p: Personen, tag: string, mitPersonen: boolean): void {
  const notiz = text(args, 'notiz');
  if (notiz !== undefined) e.notiz = notiz;
  const termin = text(args, 'termin', 200);
  if (termin !== undefined) e.termin = termin;
  const faellig = datum(args, 'faellig', tag);
  if (faellig !== undefined) e.faellig = faellig;
  const nachhaken = datum(args, 'nachhaken', tag);
  if (nachhaken !== undefined) e.nachhaken = nachhaken;
  const prio = zahl(args, 'prio');
  if (prio !== undefined) e.prio = prio as 0 | 1 | 2;
  const t = tags(args);
  if (t !== undefined) e.tags = t;
  const v = bool(args, 'vertraulich');
  if (v !== undefined) e.vertraulich = v;
  const top3 = bool(args, 'top3');
  if (top3 !== undefined) e.fokus = top3 ? tag : null;
  const wh = wiederholung(args);
  if (wh !== undefined) e.wiederholung = wh;
  if ('mappe' in args) {
    const m = args.mappe;
    if (m !== null && (typeof m !== 'string' || !Object.hasOwn(MAPPEN, m))) throw new Fehler(400, 'mappe: entscheiden, eskalieren, informieren oder null');
    e.mappe = m as Mappe | null;
  }
  const ruhe = datum(args, 'ruhe_bis', tag);
  if (ruhe !== undefined) e.ruhe_bis = ruhe;
  if ('unteraufgabe_von' in args) e.parent_id = args.unteraufgabe_von === null ? null : zahl(args, 'unteraufgabe_von');
  const abh = ids(args, 'haengt_von');
  if (abh !== undefined) e.haengt_von = abh;
  if ('wartet_auf' in args) e.wartet_auf_id = p.loese(args.wartet_auf, 'wartet_auf');
  if (mitPersonen) {
    // personen ersetzt die Liste; person allein ersetzt nur die Hauptperson (das macht repo.ts)
    const liste = p.loeseListe(args.personen, 'personen');
    if (liste !== undefined) e.personen = liste;
    else if ('person' in args) e.person_id = p.loese(args.person, 'person');
  }
}

// Werkzeuge der Alltagsmodule anhängen (Hilfen per Übergabe statt Import, siehe server/alltag/basis.ts)
const HILFEN: McpHilfen = {
  S,
  obj,
  text,
  zahl,
  bool,
  datum,
  personen: (k) => new Personen(k),
  kompakt: (a, p, tag, notizMax) => kompakt(a, p, tag, notizMax),
};
WERKZEUGE.push(...ALLTAG.flatMap((m) => m.werkzeuge?.(HILFEN) ?? []));

/** Werkzeug-Beschreibung für tools/list (auch für weitere MCP-Server wie den für Personen, server/extern.ts). */
export function mcpWerkzeugInfo(w: Pick<Werkzeug, 'name' | 'title' | 'description' | 'schreibend' | 'destruktiv' | 'inputSchema'>) {
  return {
    name: w.name,
    title: w.title,
    description: (w.schreibend ? '[schreibt] ' : '') + w.description,
    inputSchema: w.inputSchema,
    annotations: {
      title: w.title,
      readOnlyHint: !w.schreibend,
      destructiveHint: w.schreibend ? !!w.destruktiv : false,
      idempotentHint: !w.schreibend,
      openWorldHint: false,
    },
  };
}

export function werkzeugListe(rechte: Recht[]) {
  return WERKZEUGE.filter((w) => rechte.includes(w.recht)).map(mcpWerkzeugInfo);
}

/**
 * Ein MCP-Server über dieses JSON-RPC: der Hauptserver (hauptServer) oder ein weiterer mit eigenen
 * Werkzeugen, z. B. der für Zugänge von Personen (server/extern.ts).
 */
export interface McpServerDef {
  info: { name: string; title: string; version: string };
  anleitung: string;
  /** Einträge für tools/list (nur die erlaubten) */
  liste: () => unknown[];
  /** null = unbekanntes Werkzeug; verweigert = Text, warum dieser Zugang es nicht aufrufen darf */
  finde: (name: unknown) => { verweigert?: string; aufruf: (args: Args) => unknown } | null;
}

function hauptServer(c: McpKontext): McpServerDef {
  return {
    info: SERVER_INFO,
    anleitung: `${ANLEITUNG}\nAngemeldet als ${c.benutzer}, Rechte dieses Zugangs: ${c.rechte.join(', ')}.`,
    liste: () => werkzeugListe(c.rechte),
    finde: (name) => {
      const w = WERKZEUGE.find((x) => x.name === name);
      if (!w) return null;
      return {
        verweigert: c.rechte.includes(w.recht) ? undefined : `Diesem API-Zugang fehlt das Recht „${w.recht}“.`,
        aufruf: (args) => w.aufruf(args, c),
      };
    },
  };
}

// ---------- JSON-RPC ----------

type Id = string | number | null;
const ergebnis = (id: Id, result: unknown) => ({ jsonrpc: '2.0' as const, id, result });
const fehler = (id: Id, code: number, message: string) => ({ jsonrpc: '2.0' as const, id, error: { code, message } });

async function einzeln(n: unknown, s: McpServerDef): Promise<object | null> {
  if (!n || typeof n !== 'object' || Array.isArray(n)) return fehler(null, -32600, 'Ungültige Anfrage');
  const m = n as { jsonrpc?: unknown; id?: unknown; method?: unknown; params?: unknown };
  // Antworten des Clients (wir senden keine Anfragen) und Benachrichtigungen brauchen keine Antwort
  if (m.method === undefined && m.id !== undefined) return null;
  const id: Id = typeof m.id === 'string' || typeof m.id === 'number' ? m.id : null;
  const istBenachrichtigung = m.id === undefined;
  if (m.jsonrpc !== '2.0' || typeof m.method !== 'string') return istBenachrichtigung ? null : fehler(id, -32600, 'Ungültige Anfrage');
  if (istBenachrichtigung) return null; // notifications/initialized, notifications/cancelled …
  const params = (m.params && typeof m.params === 'object' ? m.params : {}) as Record<string, unknown>;

  switch (m.method) {
    case 'initialize': {
      const gewuenscht = typeof params.protocolVersion === 'string' ? params.protocolVersion : '';
      return ergebnis(id, {
        protocolVersion: MCP_VERSIONEN.includes(gewuenscht) ? gewuenscht : STANDARD_VERSION,
        capabilities: { tools: { listChanged: false } },
        serverInfo: s.info,
        instructions: s.anleitung,
      });
    }
    case 'ping':
      return ergebnis(id, {});
    case 'tools/list':
      return ergebnis(id, { tools: s.liste() });
    case 'tools/call': {
      const w = s.finde(params.name);
      if (!w) return fehler(id, -32602, `Unbekanntes Werkzeug: ${String(params.name)}`);
      const args = params.arguments ?? {};
      if (typeof args !== 'object' || Array.isArray(args)) return fehler(id, -32602, 'arguments muss ein Objekt sein');
      if (w.verweigert) return ergebnis(id, { content: [{ type: 'text', text: w.verweigert }], isError: true });
      try {
        const r = w.aufruf(args as Args);
        // Werkzeuge können fertige MCP-Inhalte liefern (z. B. ein Bild)
        if (r && typeof r === 'object' && Array.isArray((r as { mcpInhalt?: unknown }).mcpInhalt))
          return ergebnis(id, { content: (r as { mcpInhalt: unknown[] }).mcpInhalt });
        return ergebnis(id, { content: [{ type: 'text', text: typeof r === 'string' ? r : JSON.stringify(r, null, 2) }] });
      } catch (err) {
        if (err instanceof Fehler) return ergebnis(id, { content: [{ type: 'text', text: err.message }], isError: true });
        throw err;
      }
    }
    default:
      return fehler(id, -32601, `Methode nicht unterstützt: ${m.method}`);
  }
}

/** Verarbeitet eine JSON-RPC-Nachricht oder einen Stapel; null = nichts zu antworten (HTTP 202). */
export async function mcpVerarbeite(nachricht: unknown, c: McpKontext): Promise<object | null> {
  return mcpVerarbeiteMit(nachricht, hauptServer(c));
}

/** Wie mcpVerarbeite, aber für einen beliebigen MCP-Server (eigene Werkzeuge und Anleitung). */
export async function mcpVerarbeiteMit(nachricht: unknown, s: McpServerDef): Promise<object | null> {
  if (Array.isArray(nachricht)) {
    if (!nachricht.length) return fehler(null, -32600, 'Leerer Stapel');
    const antworten = (await Promise.all(nachricht.map((n) => einzeln(n, s)))).filter((x) => x !== null);
    return antworten.length ? antworten : null;
  }
  return einzeln(nachricht, s);
}
