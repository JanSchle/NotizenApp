// Gesprächsmodus, Runden und Chef-Mappe.
// - Gesprächsprotokolle (Tabelle gespraeche): Protokoll als JSON, verschlüsselt mit dem
//   Datenschlüssel des Benutzers (Feld „gespraeche.protokoll“, wie die übrigen Inhalte in repo.ts).
//   Protokolle können Personalthemen enthalten: API-Tokens ohne Recht „vertraulich“ sehen nur
//   Anzahl und Datum, nie Inhalte, und können keine Protokolle löschen.
// - Vorbereitung eines Gesprächs (MCP): Themen der Person bzw. Runde, Themen der Mitglieder,
//   Delegiertes mit Nachhak-Stand und beim Chef die Chef-Mappe.

import type { AlltagModul } from './basis.ts';
import type { McpHilfen } from '../mcp.ts';
import type { Aufgabe, Person } from '../../shared/types.ts';
import { istRunde } from '../../shared/types.ts';
import { erkenneDatum, heute, isoTag } from '../../shared/dates.ts';
import { sortiere } from '../../shared/logik.ts';
import { mappeGruppen, mappeText, protokollText, pruefeProtokoll, type Gespraech, type Protokoll } from '../../shared/nachhaken.ts';
import { entschluessele, verschluessele } from '../crypto.ts';
import * as repo from '../repo.ts';
import { Fehler, type Kontext } from '../repo.ts';
import { entscheidungenAusProtokoll } from './entscheidungen.ts';
import { absender } from './nachhaken.ts';
import { alleZusagenText, zusagenJeTeilnehmer } from '../../shared/zusagen.ts';

const FELD = 'gespraeche.protokoll';
const enc = (k: Kontext, wert: string) => verschluessele(k.schluessel, wert, `${FELD}:${k.userId}`);
const dec = (k: Kontext, wert: string) => entschluessele(k.schluessel, wert, `${FELD}:${k.userId}`);

const KEIN_ZUGRIFF = 'Gesprächsprotokolle: Dieser API-Zugang hat kein Recht „vertraulich“';
const MAX_LISTE = 200;

interface Zeile {
  id: number;
  person_id: number | null;
  beginn: string;
  ende: string | null;
  protokoll: string;
}

function zuGespraech(k: Kontext, r: Zeile, mitInhalt: boolean): Gespraech {
  const g: Gespraech = { id: r.id, person_id: r.person_id ?? null, beginn: r.beginn, ende: r.ende ?? null };
  if (mitInhalt) g.protokoll = pruefeProtokoll(JSON.parse(dec(k, r.protokoll)));
  return g;
}

/** Gespräche (neueste zuerst), optional nur mit einer Person bzw. Runde. Ohne Recht „vertraulich“ ohne Protokoll. */
export function listeGespraeche(k: Kontext, personId?: number, limit = 50): { anzahl: number; gespraeche: Gespraech[]; verdeckt?: true } {
  if (personId !== undefined) repo.holePerson(k, personId);
  const wo = personId !== undefined ? ' AND person_id = ?' : '';
  const werte = personId !== undefined ? [k.userId, personId] : [k.userId];
  const anzahl = (k.db.prepare(`SELECT COUNT(*) AS n FROM gespraeche WHERE user_id = ?${wo}`).get(...werte) as { n: number }).n;
  const zeilen = k.db
    .prepare(`SELECT id, person_id, beginn, ende, protokoll FROM gespraeche WHERE user_id = ?${wo} ORDER BY beginn DESC, id DESC LIMIT ?`)
    .all(...werte, Math.min(MAX_LISTE, Math.max(1, limit))) as unknown as Zeile[];
  return { anzahl, gespraeche: zeilen.map((r) => zuGespraech(k, r, !k.verdecken)), ...(k.verdecken ? { verdeckt: true as const } : {}) };
}

export function holeGespraech(k: Kontext, id: number): Gespraech {
  const r = k.db.prepare('SELECT id, person_id, beginn, ende, protokoll FROM gespraeche WHERE id = ? AND user_id = ?').get(id, k.userId) as Zeile | undefined;
  if (!r) throw new Fehler(404, 'Gespräch nicht gefunden');
  if (k.verdecken) throw new Fehler(403, KEIN_ZUGRIFF);
  return zuGespraech(k, r, true);
}

/** Zeitpunkt aus ISO-Zeit oder YYYY-MM-DD; normalisiert auf ISO (UTC). */
function zeitpunkt(v: unknown, feld: string): string {
  if (typeof v !== 'string' || v.length > 40 || !/^\d{4}-\d{2}-\d{2}/.test(v) || Number.isNaN(Date.parse(v))) throw new Fehler(400, `${feld}: Zeitpunkt als ISO-Datum erwartet`);
  return new Date(/^\d{4}-\d{2}-\d{2}$/.test(v) ? `${v}T12:00:00` : v).toISOString();
}

export interface NeuesGespraech {
  person_id: unknown;
  beginn?: unknown;
  ende?: unknown;
  protokoll: unknown;
}

export function speichereGespraech(k: Kontext, e: NeuesGespraech): Gespraech {
  if (typeof e.person_id !== 'number' || !Number.isInteger(e.person_id)) throw new Fehler(400, 'person_id fehlt');
  repo.holePerson(k, e.person_id);
  const jetzt = new Date().toISOString();
  const beginn = e.beginn === undefined || e.beginn === null ? jetzt : zeitpunkt(e.beginn, 'beginn');
  const ende = e.ende === undefined ? jetzt : e.ende === null ? null : zeitpunkt(e.ende, 'ende');
  if (ende && ende < beginn) throw new Fehler(400, 'ende liegt vor beginn');
  let p: Protokoll;
  try {
    p = pruefeProtokoll(e.protokoll);
  } catch (err) {
    throw new Fehler(400, (err as Error).message);
  }
  const personId = e.person_id;
  return repo.transaktion(k.db, () => {
    const r = k.db
      .prepare('INSERT INTO gespraeche(user_id, person_id, beginn, ende, protokoll) VALUES (?, ?, ?, ?, ?) RETURNING id')
      .get(k.userId, personId, beginn, ende, enc(k, JSON.stringify(p))) as { id: number };
    // Entscheidungen im Protokoll kommen ins Entscheidungslog (mit Person und Gespräch); ihre Ids stehen danach im Protokoll
    if (p.entscheidungen?.some((x) => x.id === undefined)) {
      p = { ...p, entscheidungen: entscheidungenAusProtokoll(k, { id: r.id, person_id: personId, beginn }, p.entscheidungen, p.teilnehmer) };
      k.db.prepare('UPDATE gespraeche SET protokoll = ? WHERE id = ?').run(enc(k, JSON.stringify(p)), r.id);
    }
    return { id: r.id, person_id: personId, beginn, ende, protokoll: p };
  });
}

export function loescheGespraech(k: Kontext, id: number): void {
  const r = k.db.prepare('SELECT id FROM gespraeche WHERE id = ? AND user_id = ?').get(id, k.userId);
  if (!r) throw new Fehler(404, 'Gespräch nicht gefunden');
  if (k.verdecken) throw new Fehler(403, KEIN_ZUGRIFF);
  k.db.prepare('DELETE FROM gespraeche WHERE id = ? AND user_id = ?').run(id, k.userId);
}

// ---------- Agenda eines Gesprächs ----------

export interface Agenda {
  person: Person;
  mitglieder: Person[];
  themen: Aufgabe[];
  /** Runde: Themen der Mitglieder (ohne die, die schon bei der Runde stehen) */
  mitgliederThemen: { person: Person; themen: Aufgabe[] }[];
  /** an die Person bzw. Runde und an Mitglieder delegiert */
  delegiert: { person: Person; aufgaben: Aufgabe[] }[];
}

export function agenda(k: Kontext, personId: number): Agenda {
  const alle = repo.listePersonen(k);
  const person = alle.find((p) => p.id === personId) ?? repo.holePerson(k, personId);
  const mitglieder = (person.mitglieder ?? []).map((id) => alle.find((p) => p.id === id)).filter((p): p is Person => !!p);
  const aktiv = repo.listeAufgaben(k, { status: 'aktiv' });
  const sortiert = (l: Aufgabe[]) => sortiere(l);
  const themen = sortiert(aktiv.filter((a) => a.art === 'thema' && a.personen.includes(personId)));
  const gesehen = new Set(themen.map((a) => a.id));
  const mitgliederThemen = mitglieder
    .map((m) => {
      const t = sortiert(aktiv.filter((a) => a.art === 'thema' && a.personen.includes(m.id) && !gesehen.has(a.id)));
      for (const a of t) gesehen.add(a.id);
      return { person: m, themen: t };
    })
    .filter((g) => g.themen.length);
  const delegiert = [person, ...mitglieder]
    .map((p) => ({
      person: p,
      aufgaben: aktiv
        .filter((a) => a.status === 'wartet' && a.wartet_auf_id === p.id)
        .sort((a, b) => (a.nachhaken ?? '9999').localeCompare(b.nachhaken ?? '9999') || a.id - b.id),
    }))
    .filter((g) => g.aufgaben.length);
  return { person, mitglieder, themen, mitgliederThemen, delegiert };
}

/** Person für die Chef-Mappe: angegeben, sonst die (erste aktive) Person mit Beziehung „chef“. */
function chefPerson(k: Kontext, h: McpHilfen, wert: unknown): Person {
  if (wert !== undefined && wert !== null && wert !== '') return h.personen(k).muss(wert, 'person');
  const chef = repo.listePersonen(k).find((p) => p.aktiv && p.beziehung === 'chef');
  if (!chef) throw new Fehler(404, 'Keine Person mit Beziehung „chef“. person angeben oder beim Chef die Beziehung setzen.');
  return chef;
}

// ---------- REST und MCP ----------

const zahl = (v: string | null | undefined, feld: string) => {
  const n = Number(v);
  if (!Number.isInteger(n) || n < 1) throw new Fehler(400, `Ungültige ${feld}`);
  return n;
};

const PUNKT = {
  type: 'object',
  required: ['titel'],
  properties: { id: { type: 'integer' }, titel: { type: 'string', maxLength: 500 }, notiz: { type: 'string', maxLength: 5000 }, wer: { type: 'string', maxLength: 100 } },
};
const PROTOKOLL = {
  type: 'object',
  description: 'Inhalt des Protokolls (wird verschlüsselt gespeichert)',
  properties: {
    titel: { type: 'string', maxLength: 200 },
    teilnehmer: { type: 'array', items: { type: 'string' }, maxItems: 50 },
    besprochen: { type: 'array', items: PUNKT, description: 'notiz = Ergebnis' },
    vertagt: { type: 'array', items: PUNKT },
    stand: { type: 'array', items: PUNKT, description: 'Stand delegierter Aufgaben' },
    neu: { type: 'array', items: PUNKT, description: 'neue Aufgaben und Zusagen, wer = zuständig' },
    entscheidungen: {
      type: 'array',
      items: PUNKT,
      description: 'Entscheidungen: titel = Entscheidung, notiz = Begründung, wer = entschieden von; beim Speichern kommen sie ins Entscheidungslog (id)',
    },
    notizen: { type: 'string', maxLength: 50000 },
  },
};
const GESPRAECH = {
  type: 'object',
  properties: {
    id: { type: 'integer' },
    person_id: { type: ['integer', 'null'] },
    beginn: { type: 'string', format: 'date-time' },
    ende: { type: ['string', 'null'], format: 'date-time' },
    protokoll: { ...PROTOKOLL, description: 'fehlt bei API-Tokens ohne Recht „vertraulich“' },
  },
};
const json = (schema: Record<string, unknown>, description = 'OK') => ({ description, content: { 'application/json': { schema } } });

const punktArg = (beschreibung: string) => ({
  type: 'array',
  items: {
    type: ['object', 'string'],
    properties: { titel: { type: 'string' }, notiz: { type: 'string' }, wer: { type: 'string' }, id: { type: 'integer' } },
  },
  description: beschreibung,
});

export const modul: AlltagModul = {
  name: 'gespraeche',

  routen: (r) => {
    r.voll('GET', '/api/gespraeche', (c) => {
      const person = c.query.get('person');
      const limit = c.query.get('limit');
      return { json: listeGespraeche(c.k, person ? zahl(person, 'Person') : undefined, limit ? zahl(limit, 'Anzahl') : 50) };
    });
    r.voll('GET', '/api/gespraeche/:id', (c) => ({ json: holeGespraech(c.k, zahl(c.params.id, 'ID')) }));
    r.voll('POST', '/api/gespraeche', async (c) => {
      const b = await c.body(256 * 1024);
      if (!b || typeof b !== 'object' || Array.isArray(b)) throw new Fehler(400, 'Objekt erwartet');
      return { status: 201, json: speichereGespraech(c.k, b) };
    });
    r.voll('DELETE', '/api/gespraeche/:id', (c) => {
      loescheGespraech(c.k, zahl(c.params.id, 'ID'));
      return { json: { ok: true } };
    });
  },

  doku: {
    'GET /api/gespraeche': {
      tag: 'Alltag',
      summary: 'Gesprächsprotokolle (neueste zuerst), optional nur mit einer Person oder Runde',
      description:
        'Protokolle können Personalthemen enthalten. API-Tokens ohne Recht „vertraulich“ bekommen nur Anzahl, Datum und Person, nie das Protokoll (`verdeckt: true`).',
      parameters: [
        { name: 'person', in: 'query', schema: { type: 'integer' }, description: 'ID der Person bzw. Runde' },
        { name: 'limit', in: 'query', schema: { type: 'integer', minimum: 1, maximum: MAX_LISTE, default: 50 } },
      ],
      antwort: {
        200: json({ type: 'object', properties: { anzahl: { type: 'integer' }, gespraeche: { type: 'array', items: GESPRAECH }, verdeckt: { type: 'boolean' } } }),
      },
    },
    'GET /api/gespraeche/{id}': {
      tag: 'Alltag',
      summary: 'Ein Gesprächsprotokoll',
      description: 'Ohne Recht „vertraulich“ 403.',
      antwort: { 200: json(GESPRAECH) },
    },
    'POST /api/gespraeche': {
      tag: 'Alltag',
      summary: 'Gesprächsprotokoll speichern (z. B. am Ende des Gesprächsmodus oder aus einer Zusammenfassung)',
      description: 'Ohne `beginn` jetzt, ohne `ende` jetzt (null = offen). Das Protokoll wird mit dem Datenschlüssel des Benutzers verschlüsselt (AES-256-GCM).',
      body: {
        type: 'object',
        required: ['person_id', 'protokoll'],
        properties: {
          person_id: { type: 'integer', description: 'Person bzw. Runde' },
          beginn: { type: 'string', format: 'date-time' },
          ende: { type: ['string', 'null'], format: 'date-time' },
          protokoll: PROTOKOLL,
        },
      },
      antwort: { 201: json(GESPRAECH, 'Gespeichert') },
    },
    'DELETE /api/gespraeche/{id}': {
      tag: 'Alltag',
      summary: 'Gesprächsprotokoll löschen',
      description: 'Ohne Recht „vertraulich“ 403.',
      antwort: { 200: json({ type: 'object', properties: { ok: { const: true } } }) },
    },
  },

  werkzeuge: (h) => [
    {
      name: 'gespraech_vorbereiten',
      title: 'Gespräch vorbereiten',
      description:
        'Agenda für ein 1:1, den Jour fixe oder eine Runde (z. B. Weekly Führungskräfte): offene Themen, bei Runden die Themen der Mitglieder, an Person bzw. Mitglieder Delegiertes mit Nachhak-Stand (wie oft nachgehakt), beim Chef die Chef-Mappe (entscheiden, eskalieren, informieren) und das letzte Gespräch.',
      recht: 'lesen',
      schreibend: false,
      inputSchema: h.obj(
        {
          person: { ...h.S.person, description: 'Name, Kürzel oder ID der Person oder Runde' },
          mitglieder: { type: 'boolean', description: 'bei Runden die Themen der Mitglieder einbeziehen, Standard true' },
        },
        ['person'],
      ),
      aufruf: (args, c) => {
        const tag = heute();
        const p = h.personen(c.k);
        const person = p.muss(args.person, 'person');
        const a = agenda(c.k, person.id);
        const k = (x: Aufgabe) => h.kompakt(x, p, tag, 300);
        const letztes = listeGespraeche(c.k, person.id, 1).gespraeche[0];
        const mitMitgliedern = h.bool(args, 'mitglieder') ?? true;
        const runde = istRunde(person);
        return {
          person: person.name,
          art: runde ? 'runde' : 'person',
          beziehung: person.beziehung,
          ...(runde ? { mitglieder: a.mitglieder.map((m) => m.name) } : {}),
          themen: a.themen.map(k),
          ...(runde && mitMitgliedern ? { themen_der_mitglieder: a.mitgliederThemen.map((g) => ({ person: g.person.name, themen: g.themen.map(k) })) } : {}),
          ...(person.beziehung === 'chef'
            ? {
                chef_mappe: Object.fromEntries(mappeGruppen(a.themen).map((g) => [g.mappe, g.themen.map(k)])),
                ohne_mappe: a.themen.filter((t) => !t.mappe).length,
              }
            : {}),
          delegiert: a.delegiert.map((g) => ({
            person: g.person.name,
            nachhaken_faellig: g.aufgaben.filter((x) => x.nachhaken && x.nachhaken <= tag).length,
            aufgaben: g.aufgaben.map(k),
          })),
          letztes_gespraech: letztes ? { id: letztes.id, datum: isoTag(new Date(letztes.beginn)) } : null,
        };
      },
    },
    {
      name: 'gespraeche',
      title: 'Gesprächsprotokolle',
      description:
        'Gespeicherte Gesprächsprotokolle (neueste zuerst), optional nur mit einer Person oder Runde, mit kopierfertigem Text. Ohne Recht „vertraulich“ nur Anzahl und Datum, nie Inhalte (Protokolle können Personalthemen enthalten).',
      recht: 'lesen',
      schreibend: false,
      inputSchema: h.obj({
        person: h.S.person,
        limit: { type: 'integer', minimum: 1, maximum: 50, description: 'Standard 5' },
      }),
      aufruf: (args, c) => {
        const p = h.personen(c.k);
        const person = args.person !== undefined ? p.muss(args.person, 'person') : undefined;
        const l = listeGespraeche(c.k, person?.id, Math.min(50, Math.max(1, h.zahl(args, 'limit') ?? 5)));
        return {
          anzahl: l.anzahl,
          ...(l.verdeckt ? { hinweis: 'Ohne Recht „vertraulich“ nur Anzahl und Datum.' } : {}),
          gespraeche: l.gespraeche.map((g) => ({
            id: g.id,
            person: p.name(g.person_id),
            datum: isoTag(new Date(g.beginn)),
            beginn: g.beginn,
            ende: g.ende,
            ...(g.protokoll ? { protokoll: g.protokoll, text: protokollText(g.protokoll, g.beginn, g.ende) } : {}),
          })),
        };
      },
    },
    {
      name: 'zusagen_text',
      title: 'Zusagen je Teilnehmer',
      description:
        'Nach einem Gespräch je Teilnehmer (Person bzw. jedes Mitglied einer Runde) ein kopierfertiger Text mit genau ihren Punkten: im Gespräch an sie delegierte Aufgaben mit Termin, vertagte Themen fürs nächste Gespräch, Entscheidungen und (Standard) ihre übrigen offenen delegierten Aufgaben mit Überfälligem. Anrede du/Sie aus der Person. Ohne gespraech das letzte Gespräch der Person. Braucht das Recht „vertraulich“ (Protokolle).',
      recht: 'lesen',
      schreibend: false,
      inputSchema: h.obj({
        gespraech: { type: 'integer', description: 'ID des Gesprächs (aus gespraeche)' },
        person: { ...h.S.person, description: 'Person oder Runde: deren letztes Gespräch' },
        offene: { type: 'boolean', description: 'übrige offene delegierte Aufgaben mitnehmen, Standard true' },
        vertrauliche: { type: 'boolean', description: 'Titel vertraulicher Aufgaben zeigen, Standard false („Vertraulicher Punkt“)' },
      }),
      aufruf: (args, c) => {
        const p = h.personen(c.k);
        const gid = h.zahl(args, 'gespraech');
        let g: Gespraech | undefined;
        if (gid !== undefined) g = holeGespraech(c.k, gid);
        else if (args.person !== undefined) g = listeGespraeche(c.k, p.muss(args.person, 'person').id, 1).gespraeche[0];
        else throw new Fehler(400, 'gespraech oder person angeben');
        if (!g) throw new Fehler(404, 'Noch kein Gespräch mit dieser Person');
        if (!g.protokoll) throw new Fehler(403, KEIN_ZUGRIFF);
        if (g.person_id === null) throw new Fehler(400, 'Gespräch ohne Person');
        const personen = repo.listePersonen(c.k);
        const person = personen.find((x) => x.id === g.person_id) ?? repo.holePerson(c.k, g.person_id);
        // aktive Aufgaben und alles, was seit dem Gespräch angelegt oder geändert wurde (neu Delegiertes mit Termin)
        const aufgaben = new Map<number, Aufgabe>();
        for (const a of [...repo.listeAufgaben(c.k, { status: 'aktiv' }), ...repo.listeAufgaben(c.k, { status: 'alle', seit: g.beginn })]) aufgaben.set(a.id, a);
        const zusagen = zusagenJeTeilnehmer({
          protokoll: g.protokoll,
          person,
          personen,
          aufgaben: [...aufgaben.values()],
          beginn: g.beginn,
          absender: absender(c.k),
          heute: heute(),
          offeneMitnehmen: h.bool(args, 'offene') ?? true,
          vertraulichZeigen: (h.bool(args, 'vertrauliche') ?? false) && !c.k.verdecken,
        });
        return {
          gespraech: { id: g.id, person: person.name, datum: isoTag(new Date(g.beginn)) },
          zusagen: zusagen.map((z) => ({ person: z.person.name, neu: z.neu, themen: z.themen, entscheidungen: z.entscheidungen, offen: z.offen, text: z.text })),
          alle: alleZusagenText(zusagen),
        };
      },
    },
    {
      name: 'gespraech_protokoll_speichern',
      title: 'Gesprächsprotokoll speichern',
      description:
        'Speichert ein Gesprächsprotokoll zu einer Person oder Runde, z. B. aus einer Copilot-Zusammenfassung eines Teams-Meetings. Ändert keine Aufgaben: neue Aufgaben getrennt mit aufgabe_anlegen anlegen, besprochene Themen mit aufgabe_erledigen abschließen. Entscheidungen (Feld entscheidungen) kommen mit Person und Gespräch ins Entscheidungslog.',
      recht: 'schreiben',
      schreibend: true,
      inputSchema: h.obj(
        {
          person: { ...h.S.person, description: 'Name, Kürzel oder ID der Person oder Runde' },
          beginn: { type: 'string', description: 'Zeitpunkt (ISO) oder Datum (YYYY-MM-DD oder Kurzform wie heute, 15.12.); Standard jetzt' },
          ende: { type: 'string', description: 'Zeitpunkt (ISO), optional' },
          titel: { type: 'string', description: 'Standard: Name der Person bzw. Runde' },
          teilnehmer: { type: 'array', items: { type: 'string' }, description: 'Standard: Person bzw. Mitglieder der Runde' },
          besprochen: punktArg('besprochene Punkte, notiz = Ergebnis'),
          vertagt: punktArg('vertagte Punkte'),
          stand: punktArg('Stand delegierter Aufgaben'),
          neu: punktArg('neue Aufgaben und Zusagen, wer = zuständig'),
          entscheidungen: punktArg('Entscheidungen: titel = Entscheidung, notiz = Begründung, wer = entschieden von; kommen ins Entscheidungslog'),
          notizen: { type: 'string' },
        },
        ['person'],
      ),
      aufruf: (args, c) => {
        const p = h.personen(c.k);
        const person = p.muss(args.person, 'person');
        const tag = heute();
        const zeit = (feld: string): string | undefined => {
          const v = h.text(args, feld, 40);
          if (v === undefined) return undefined;
          if (/^\d{4}-\d{2}-\d{2}/.test(v)) return v;
          const d = erkenneDatum(v.trim(), tag);
          if (!d) throw new Fehler(400, `${feld}: „${v}“ nicht erkannt`);
          return d;
        };
        const mitglieder = (person.mitglieder ?? []).map((id) => p.name(id)).filter((n): n is string => !!n);
        const g = speichereGespraech(c.k, {
          person_id: person.id,
          beginn: zeit('beginn'),
          ende: zeit('ende'),
          protokoll: {
            titel: h.text(args, 'titel', 200) ?? person.name,
            teilnehmer: args.teilnehmer ?? (mitglieder.length ? mitglieder : [person.name]),
            besprochen: args.besprochen,
            vertagt: args.vertagt,
            stand: args.stand,
            neu: args.neu,
            entscheidungen: args.entscheidungen,
            notizen: h.text(args, 'notizen', 50000) ?? '',
          },
        });
        return { gespeichert: { id: g.id, person: person.name, beginn: g.beginn }, text: protokollText(g.protokoll!, g.beginn, g.ende) };
      },
    },
    {
      name: 'chef_mappe',
      title: 'Chef-Mappe',
      description:
        'Themen für den Chef (bzw. die angegebene Person) nach Kategorie: entscheiden lassen, eskalieren, informieren, dazu ein kopierfertiger Text. Die Kategorie setzt aufgabe_aendern mit mappe.',
      recht: 'lesen',
      schreibend: false,
      inputSchema: h.obj({ person: { ...h.S.person, description: 'Standard: die Person mit Beziehung chef' } }),
      aufruf: (args, c) => {
        const tag = heute();
        const p = h.personen(c.k);
        const person = chefPerson(c.k, h, args.person);
        const themen = agenda(c.k, person.id).themen;
        const gruppen = mappeGruppen(themen);
        return {
          person: person.name,
          entscheiden: (gruppen.find((g) => g.mappe === 'entscheiden')?.themen ?? []).map((a) => h.kompakt(a, p, tag, 300)),
          eskalieren: (gruppen.find((g) => g.mappe === 'eskalieren')?.themen ?? []).map((a) => h.kompakt(a, p, tag, 300)),
          informieren: (gruppen.find((g) => g.mappe === 'informieren')?.themen ?? []).map((a) => h.kompakt(a, p, tag, 300)),
          ohne_kategorie: themen.filter((a) => !a.mappe).length,
          text: mappeText(person.name, themen, tag),
        };
      },
    },
  ],
};
