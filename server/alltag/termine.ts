// Regeltermine als eigene Einträge (z. B. Weekly mittwochs 13:00, Jour fixe donnerstags 9:30), je Woche
// anpassbar. Optional mit Person oder Runde (dann Agenda und Gesprächsmodus). Der Titel ist verschlüsselt,
// die Regel (Wochentag, Uhrzeit, Abweichungen) steht als JSON im Klartext, weil sie keine Inhalte trägt.
// „Von Heute entfernen“ merkt sich nur den Tag (ausgeblendet_am), der Termin bleibt bestehen.

import type { AlltagModul } from './basis.ts';
import type { Person, Termin } from '../../shared/types.ts';
import { istRunde, MAX_TERMINE } from '../../shared/types.ts';
import { heute, wochenStart } from '../../shared/dates.ts';
import {
  mitAbweichung,
  naechsterTermin,
  parseRegelKurz,
  pruefeAbweichung,
  pruefeRegeltermin,
  regelText,
  type Regeltermin,
} from '../../shared/termin.ts';
import { entschluessele, verschluessele } from '../crypto.ts';
import * as repo from '../repo.ts';
import { Fehler, type Kontext } from '../repo.ts';

const FELD = 'termine.titel';
const enc = (k: Kontext, wert: string) => verschluessele(k.schluessel, wert, `${FELD}:${k.userId}`);
const dec = (k: Kontext, wert: string) => entschluessele(k.schluessel, wert, `${FELD}:${k.userId}`);
const DATUM = /^\d{4}-\d{2}-\d{2}$/;

interface Zeile {
  id: number;
  person_id: number | null;
  titel: string | null;
  regel: string;
  aktiv: number;
  ausgeblendet_am: string | null;
}

function zuTermin(k: Kontext, r: Zeile): Termin | null {
  let regel: Regeltermin;
  try {
    regel = pruefeRegeltermin(JSON.parse(r.regel));
  } catch {
    return null; // beschädigte Regel: nicht anzeigen statt alles scheitern zu lassen
  }
  return {
    id: r.id,
    titel: r.titel ? dec(k, r.titel) : '',
    person_id: r.person_id ?? null,
    regel,
    aktiv: r.aktiv === 1,
    ausgeblendet_am: r.ausgeblendet_am ?? null,
  };
}

/** Alle Termine des Benutzers, sortiert nach dem nächsten Vorkommen (inaktive zuletzt). */
export function listeTermine(k: Kontext): Termin[] {
  const tag = heute();
  const liste = (
    k.db.prepare('SELECT id, person_id, titel, regel, aktiv, ausgeblendet_am FROM termine WHERE user_id = ? ORDER BY id').all(k.userId) as unknown as Zeile[]
  )
    .map((r) => zuTermin(k, r))
    .filter((t): t is Termin => t !== null);
  const schluessel = (t: Termin) => {
    const n = t.aktiv ? naechsterTermin(t.regel, tag) : null;
    return n ? `${n.datum} ${n.uhrzeit}` : '9999';
  };
  return liste.sort((a, b) => schluessel(a).localeCompare(schluessel(b)));
}

export function holeTermin(k: Kontext, id: number): Termin {
  const r = k.db.prepare('SELECT id, person_id, titel, regel, aktiv, ausgeblendet_am FROM termine WHERE id = ? AND user_id = ?').get(id, k.userId) as
    | Zeile
    | undefined;
  const t = r ? zuTermin(k, r) : null;
  if (!t) throw new Fehler(404, 'Termin nicht gefunden');
  return t;
}

/** Anzeigename: eigener Titel, sonst Name der Person bzw. Runde. */
export function terminName(t: Pick<Termin, 'titel' | 'person_id'>, personen: Pick<Person, 'id' | 'name'>[]): string {
  return t.titel || personen.find((p) => p.id === t.person_id)?.name || 'Termin';
}

type Eingabe = Partial<Pick<Termin, 'titel' | 'person_id' | 'regel' | 'aktiv' | 'ausgeblendet_am'>>;

function spalten(k: Kontext, e: Eingabe, alt: Termin | null): Record<string, string | number | null> {
  const s: Record<string, string | number | null> = {};
  if (e.titel !== undefined) {
    if (e.titel !== null && typeof e.titel !== 'string') throw new Fehler(400, 'titel: Text');
    const t = (e.titel ?? '').trim();
    if (t.length > 100) throw new Fehler(400, 'titel: höchstens 100 Zeichen');
    s.titel = t ? enc(k, t) : null;
  }
  if (e.person_id !== undefined) {
    if (e.person_id !== null) {
      if (typeof e.person_id !== 'number' || !Number.isInteger(e.person_id)) throw new Fehler(400, 'person_id: Id einer Person oder null');
      repo.holePerson(k, e.person_id); // nur eigene Personen (404)
    }
    s.person_id = e.person_id;
  }
  if (e.regel !== undefined) {
    try {
      s.regel = JSON.stringify(pruefeRegeltermin(e.regel));
    } catch (err) {
      throw new Fehler(400, (err as Error).message);
    }
  } else if (!alt) throw new Fehler(400, 'regel fehlt (wochentag, uhrzeit)');
  if (e.aktiv !== undefined) {
    if (typeof e.aktiv !== 'boolean') throw new Fehler(400, 'aktiv: true oder false');
    s.aktiv = e.aktiv ? 1 : 0;
  }
  if (e.ausgeblendet_am !== undefined) {
    if (e.ausgeblendet_am !== null && (typeof e.ausgeblendet_am !== 'string' || !DATUM.test(e.ausgeblendet_am)))
      throw new Fehler(400, 'ausgeblendet_am: YYYY-MM-DD oder null');
    s.ausgeblendet_am = e.ausgeblendet_am;
  }
  // ohne Titel und ohne Person wüsste niemand, worum es geht
  const titelDa = s.titel !== undefined ? s.titel !== null : !!alt?.titel;
  const personDa = s.person_id !== undefined ? s.person_id !== null : alt?.person_id != null;
  if (!titelDa && !personDa) throw new Fehler(400, 'Titel oder Person angeben');
  return s;
}

export function erstelleTermin(k: Kontext, e: Eingabe): Termin {
  const anzahl = (k.db.prepare('SELECT COUNT(*) AS n FROM termine WHERE user_id = ?').get(k.userId) as { n: number }).n;
  if (anzahl >= MAX_TERMINE) throw new Fehler(400, `Höchstens ${MAX_TERMINE} Termine`);
  const s = { ...spalten(k, e, null), user_id: k.userId };
  const namen = Object.keys(s);
  const r = k.db
    .prepare(`INSERT INTO termine(${namen.join(', ')}) VALUES (${namen.map(() => '?').join(', ')}) RETURNING id`)
    .get(...Object.values(s)) as { id: number };
  return holeTermin(k, r.id);
}

export function aendereTermin(k: Kontext, id: number, e: Eingabe): Termin {
  const alt = holeTermin(k, id);
  const s = spalten(k, e, alt);
  if (!Object.keys(s).length) return alt;
  s.updated_at = new Date().toISOString();
  k.db.prepare(`UPDATE termine SET ${Object.keys(s).map((x) => `${x} = ?`).join(', ')} WHERE id = ? AND user_id = ?`).run(...Object.values(s), id, k.userId);
  return holeTermin(k, id);
}

export function loescheTermin(k: Kontext, id: number): void {
  holeTermin(k, id);
  k.db.prepare('DELETE FROM termine WHERE id = ? AND user_id = ?').run(id, k.userId);
}

// ---------- MCP-Hilfen ----------

/** Regel aus Kurzform („mi 13:00“) oder Objekt. */
function regelAus(v: unknown): Regeltermin {
  if (typeof v === 'string') {
    const r = parseRegelKurz(v);
    if (!r) throw new Fehler(400, `regel: „${v}“ nicht erkannt, z. B. "mi 13:00" oder "do 9:30 alle 2 Wochen"`);
    return r;
  }
  try {
    return pruefeRegeltermin(v);
  } catch (err) {
    throw new Fehler(400, (err as Error).message);
  }
}

function kompaktTermin(t: Termin, personen: Person[], tag: string) {
  const n = t.aktiv ? naechsterTermin(t.regel, tag) : null;
  const abw = Object.entries(t.regel.abweichungen ?? {}).filter(([w]) => w >= wochenStart(tag));
  const p = personen.find((x) => x.id === t.person_id);
  return {
    id: t.id,
    name: terminName(t, personen),
    ...(p ? { person: p.name, ...(istRunde(p) ? { runde: true } : {}) } : {}),
    regel: regelText(t.regel),
    ...(n ? { naechster: { datum: n.datum, uhrzeit: n.uhrzeit, ...(n.abweichend ? { verschoben: true } : {}) } } : {}),
    ...(abw.length ? { abweichungen: Object.fromEntries(abw) } : {}),
    ...(t.aktiv ? {} : { aktiv: false }),
    ...(t.ausgeblendet_am === tag ? { heute_entfernt: true } : {}),
  };
}

/** Termin per Id oder Name (Titel bzw. Name der Person, ohne Groß-/Kleinschreibung). */
function findeTermin(k: Kontext, wert: unknown): Termin {
  if (typeof wert === 'number') return holeTermin(k, wert);
  if (typeof wert !== 'string' || !wert.trim()) throw new Fehler(400, 'termin: Id oder Name');
  const personen = repo.listePersonen(k);
  const s = wert.trim().toLowerCase();
  const treffer = listeTermine(k).filter((t) => terminName(t, personen).toLowerCase() === s);
  if (treffer.length === 1) return treffer[0];
  if (treffer.length > 1) throw new Fehler(400, `„${wert}“ ist nicht eindeutig, bitte die Id angeben`);
  const teil = listeTermine(k).filter((t) => terminName(t, personen).toLowerCase().includes(s));
  if (teil.length === 1) return teil[0];
  throw new Fehler(404, `Kein Termin „${wert}“`);
}

const REGEL_SCHEMA = {
  type: ['string', 'object'],
  description: 'Kurzform wie "mi 13:00" oder "do 9:30 alle 2 Wochen", oder Objekt {wochentag 1–7, uhrzeit HH:MM, alle 1|2}',
};

export const modul: AlltagModul = {
  name: 'termine',

  routen: (r) => {
    r.voll('GET', '/api/termine', (c) => ({ json: listeTermine(c.k) }));
    r.voll('POST', '/api/termine', async (c) => ({ status: 201, json: erstelleTermin(c.k, await c.body()) }));
    r.voll('PATCH', '/api/termine/:id', async (c) => ({ json: aendereTermin(c.k, Number(c.params.id), await c.body()) }));
    r.voll('DELETE', '/api/termine/:id', (c) => {
      loescheTermin(c.k, Number(c.params.id));
      return { json: { ok: true } };
    });
  },

  doku: {
    'GET /api/termine': {
      tag: 'Alltag',
      summary: 'Regeltermine (z. B. Weekly, Jour fixe), sortiert nach dem nächsten Vorkommen',
      antwort: { 200: { description: 'Liste', content: { 'application/json': { schema: { type: 'array', items: { type: 'object' } } } } } },
    },
    'POST /api/termine': {
      tag: 'Alltag',
      summary: 'Regeltermin anlegen',
      description:
        'Felder: `titel` (optional, sonst Name der Person), `person_id` (optional, Person oder Runde für Agenda und Gesprächsmodus), `regel` {wochentag 1–7, uhrzeit HH:MM, alle 1|2, abweichungen {Montag der Woche: {datum?, uhrzeit?, ausfall?}}}. Titel oder Person ist Pflicht.',
      body: { type: 'object', required: ['regel'] },
      antwort: { 201: { description: 'angelegt', content: { 'application/json': { schema: { type: 'object' } } } } },
    },
    'PATCH /api/termine/{id}': {
      tag: 'Alltag',
      summary: 'Regeltermin ändern, je Woche anpassen (regel.abweichungen), deaktivieren (aktiv) oder von „Heute“ entfernen (ausgeblendet_am)',
      body: { type: 'object' },
      antwort: { 200: { description: 'geändert', content: { 'application/json': { schema: { type: 'object' } } } } },
    },
    'DELETE /api/termine/{id}': {
      tag: 'Alltag',
      summary: 'Regeltermin löschen',
      antwort: { 200: { description: 'gelöscht', content: { 'application/json': { schema: { type: 'object' } } } } },
    },
  },

  werkzeuge: (h) => [
    {
      name: 'termine',
      title: 'Regeltermine',
      description:
        'Regeltermine wie Weekly oder Jour fixe: Regel (z. B. mittwochs 13:00), nächstes Vorkommen (verschoben: true, wenn diese Woche abweichend), Abweichungen ab dieser Woche und die zugehörige Person bzw. Runde (deren Agenda zeigt gespraech_vorbereiten).',
      recht: 'lesen',
      schreibend: false,
      inputSchema: h.obj({}),
      aufruf: (_args, c) => {
        const personen = repo.listePersonen(c.k);
        return listeTermine(c.k).map((t) => kompaktTermin(t, personen, heute()));
      },
    },
    {
      name: 'termin_anlegen',
      title: 'Regeltermin anlegen',
      description: 'Legt einen Regeltermin an, z. B. titel "Weekly", person "Weekly" (die Runde), regel "mi 13:00". Titel oder Person ist Pflicht.',
      recht: 'schreiben',
      schreibend: true,
      inputSchema: h.obj(
        {
          titel: { type: 'string', description: 'optional; ohne Titel gilt der Name der Person' },
          person: { ...h.S.person, description: 'Person oder Runde (Name, Kürzel oder ID), optional' },
          regel: REGEL_SCHEMA,
        },
        ['regel'],
      ),
      aufruf: (args, c) => {
        const person = args.person !== undefined && args.person !== null ? h.personen(c.k).muss(args.person, 'person').id : null;
        const t = erstelleTermin(c.k, { titel: h.text(args, 'titel', 100) ?? '', person_id: person, regel: regelAus(args.regel) });
        return { angelegt: kompaktTermin(t, repo.listePersonen(c.k), heute()) };
      },
    },
    {
      name: 'termin_aendern',
      title: 'Regeltermin ändern',
      description:
        'Ändert einen Regeltermin (per Id oder Name): titel, person, regel (Abweichungen bleiben), aktiv. woche passt eine einzelne Woche an: {woche: Datum in der Woche, datum?: anderer Tag derselben Woche, uhrzeit?, ausfall?: true, zuruecksetzen?: true}. heute_entfernen: true nimmt ihn für heute von der Seite „Heute“, false holt ihn zurück.',
      recht: 'schreiben',
      schreibend: true,
      inputSchema: h.obj(
        {
          termin: { type: ['string', 'integer'], description: 'Id oder Name des Termins' },
          titel: { type: ['string', 'null'] },
          person: { type: ['string', 'integer', 'null'], description: 'Person oder Runde; null löst die Verbindung' },
          regel: REGEL_SCHEMA,
          aktiv: { type: 'boolean' },
          woche: { type: 'object', description: '{woche, datum?, uhrzeit?, ausfall?, zuruecksetzen?}' },
          heute_entfernen: { type: 'boolean' },
        },
        ['termin'],
      ),
      aufruf: (args, c) => {
        const tag = heute();
        const t = findeTermin(c.k, args.termin);
        const e: Eingabe = {};
        if (args.titel !== undefined) e.titel = (h.text(args, 'titel', 100) ?? '') as string;
        if (args.person !== undefined) e.person_id = args.person === null ? null : h.personen(c.k).muss(args.person, 'person').id;
        let regel = t.regel;
        if (args.regel !== undefined) {
          regel = { ...regelAus(args.regel), ...(t.regel.abweichungen ? { abweichungen: t.regel.abweichungen } : {}) };
          e.regel = regel;
        }
        if (args.woche !== undefined && args.woche !== null) {
          if (typeof args.woche !== 'object' || Array.isArray(args.woche)) throw new Fehler(400, 'woche: Objekt erwartet');
          const w = args.woche as Record<string, unknown>;
          const tagDerWoche = h.datum(w, 'woche', tag);
          if (!tagDerWoche) throw new Fehler(400, 'woche.woche: Datum in der betroffenen Woche angeben');
          if (w.zuruecksetzen === true) e.regel = mitAbweichung(regel, tagDerWoche, null);
          else {
            try {
              const a = pruefeAbweichung(wochenStart(tagDerWoche), { datum: h.datum(w, 'datum', tag) ?? undefined, uhrzeit: w.uhrzeit, ausfall: w.ausfall });
              e.regel = mitAbweichung(regel, tagDerWoche, a);
            } catch (err) {
              throw new Fehler(400, (err as Error).message);
            }
          }
        }
        const aktiv = h.bool(args, 'aktiv');
        if (aktiv !== undefined) e.aktiv = aktiv;
        const weg = h.bool(args, 'heute_entfernen');
        if (weg !== undefined) e.ausgeblendet_am = weg ? tag : null;
        if (!Object.keys(e).length) throw new Fehler(400, 'Nichts zu ändern');
        return { geaendert: kompaktTermin(aendereTermin(c.k, t.id, e), repo.listePersonen(c.k), tag) };
      },
    },
    {
      name: 'termin_loeschen',
      title: 'Regeltermin löschen',
      description: 'Löscht einen Regeltermin (per Id oder Name). Person, Runde und Themen bleiben.',
      recht: 'schreiben',
      schreibend: true,
      destruktiv: true,
      inputSchema: h.obj({ termin: { type: ['string', 'integer'], description: 'Id oder Name des Termins' } }, ['termin']),
      aufruf: (args, c) => {
        const t = findeTermin(c.k, args.termin);
        loescheTermin(c.k, t.id);
        return { geloescht: { id: t.id, name: terminName(t, repo.listePersonen(c.k)) } };
      },
    },
  ],
};
