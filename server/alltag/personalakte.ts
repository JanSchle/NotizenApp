// Personalakte je Mitarbeiter: Ziele (mit Status), Feedback, Notizen, Entwicklung.
//
// Immer geschützt: Inhalte gibt es nur aus einer angemeldeten Sitzung oder mit einem API-Token mit
// Recht „vertraulich“ (Kontext ohne verdecken). Ohne dieses Recht antworten REST und MCP mit 403,
// nur die Anzahl der Einträge ist abrufbar. Titel und Text sind mit dem Datenschlüssel des Benutzers
// verschlüsselt (AES-256-GCM, AAD „personalakte.<feld>:<userId>“ wie in repo.ts).

import type { Aufgabe, Person } from '../../shared/types.ts';
import { entschluessele, verschluessele } from '../crypto.ts';
import { Fehler, holePerson, listeAufgaben, type Kontext } from '../repo.ts';
import type { AlltagModul } from './basis.ts';
import type { Doku } from '../openapi.ts';

export const ARTEN = ['ziel', 'feedback', 'notiz', 'entwicklung'] as const;
export type AkteArt = (typeof ARTEN)[number];
export const ZIEL_STATUS = ['offen', 'erreicht', 'teilweise', 'verfehlt'] as const;
export type ZielStatus = (typeof ZIEL_STATUS)[number];

export const ART_NAMEN: Record<AkteArt, string> = { ziel: 'Ziel', feedback: 'Feedback', notiz: 'Notiz', entwicklung: 'Entwicklung' };
export const STATUS_NAMEN: Record<ZielStatus, string> = { offen: 'offen', erreicht: 'erreicht', teilweise: 'teilweise erreicht', verfehlt: 'verfehlt' };

export interface AkteEintrag {
  id: number;
  person_id: number;
  art: AkteArt;
  /** YYYY-MM-DD oder nur das Jahr (YYYY), z. B. bei Jahreszielen */
  datum: string;
  status: ZielStatus | null;
  titel: string;
  text: string;
  created_at: string;
  updated_at: string;
}

interface Zeile extends Omit<AkteEintrag, 'titel' | 'text'> {
  titel: string;
  text: string;
}

const KEIN_RECHT =
  'Die Personalakte ist immer vertraulich: Dieser API-Zugang hat kein Recht „vertraulich“. Lege in der App unter Einstellungen → API-Zugänge einen Zugang mit diesem Recht an.';

const enc = (k: Kontext, feld: string, wert: string) => verschluessele(k.schluessel, wert, `personalakte.${feld}:${k.userId}`);
const dec = (k: Kontext, feld: string, wert: string) => entschluessele(k.schluessel, wert, `personalakte.${feld}:${k.userId}`);

/** Wirft 403, wenn der Zugang Vertrauliches nicht sehen darf. */
export function pruefeZugriff(k: Kontext): void {
  if (k.verdecken) throw new Fehler(403, KEIN_RECHT);
}

const SPALTEN = 'id, person_id, art, datum, status, titel, text, created_at, updated_at';
const zuEintrag = (k: Kontext, r: Zeile): AkteEintrag => ({
  id: r.id,
  person_id: r.person_id,
  art: r.art,
  datum: r.datum,
  status: r.status ?? null,
  titel: dec(k, 'titel', r.titel),
  text: dec(k, 'text', r.text),
  created_at: r.created_at,
  updated_at: r.updated_at,
});

/** Sortierung: Datum aufsteigend; ein reines Jahr steht vor den Tagen dieses Jahres. */
const nachDatum = (a: AkteEintrag, b: AkteEintrag) => a.datum.localeCompare(b.datum) || a.id - b.id;

/** Anzahl der Einträge je Art (keine Inhalte, auch ohne Recht „vertraulich“). */
export function anzahl(k: Kontext, personId: number): { gesamt: number; je_art: Record<AkteArt, number> } {
  holePerson(k, personId);
  const je_art = { ziel: 0, feedback: 0, notiz: 0, entwicklung: 0 } as Record<AkteArt, number>;
  for (const r of k.db.prepare('SELECT art, count(*) n FROM personalakte WHERE user_id = ? AND person_id = ? GROUP BY art').all(k.userId, personId) as unknown as {
    art: AkteArt;
    n: number;
  }[])
    je_art[r.art] = r.n;
  return { gesamt: Object.values(je_art).reduce((s, n) => s + n, 0), je_art };
}

/** Einträge einer Person, neueste zuerst; optional nur ein Jahr. */
export function liste(k: Kontext, personId: number, jahr?: number): AkteEintrag[] {
  pruefeZugriff(k);
  holePerson(k, personId);
  const rows = k.db
    .prepare(`SELECT ${SPALTEN} FROM personalakte WHERE user_id = ? AND person_id = ?${jahr ? ' AND substr(datum, 1, 4) = ?' : ''}`)
    .all(...(jahr ? [k.userId, personId, String(jahr)] : [k.userId, personId])) as unknown as Zeile[];
  return rows.map((r) => zuEintrag(k, r)).sort((a, b) => nachDatum(b, a));
}

function hole(k: Kontext, id: number): AkteEintrag {
  const r = k.db.prepare(`SELECT ${SPALTEN} FROM personalakte WHERE id = ? AND user_id = ?`).get(id, k.userId) as Zeile | undefined;
  if (!r) throw new Fehler(404, 'Eintrag nicht gefunden');
  return zuEintrag(k, r);
}

const DATUM = /^\d{4}(-\d{2}-\d{2})?$/;
const heute = () => new Date().toISOString().slice(0, 10);

export interface AkteEingabe {
  art?: unknown;
  datum?: unknown;
  status?: unknown;
  titel?: unknown;
  text?: unknown;
}

/** Prüft die Eingabe; liefert die Spalten (Inhalte verschlüsselt). */
function spalten(k: Kontext, e: AkteEingabe, alt: AkteEintrag | null): Record<string, string | null> {
  if (!e || typeof e !== 'object') throw new Fehler(400, 'Ungültiger Eintrag');
  const s: Record<string, string | null> = {};
  const art = (e.art ?? alt?.art) as AkteArt;
  if (!ARTEN.includes(art)) throw new Fehler(400, `art: ${ARTEN.join(', ')}`);
  if (e.art !== undefined) s.art = art;
  if (!alt || e.datum !== undefined) {
    const d = e.datum === undefined || e.datum === null || e.datum === '' ? heute() : e.datum;
    if (typeof d !== 'string' || !DATUM.test(d) || (d.length === 10 && Number.isNaN(Date.parse(d)))) throw new Fehler(400, 'datum: YYYY-MM-DD oder ein Jahr (YYYY)');
    s.datum = d;
  }
  // Status nur bei Zielen (Standard offen), sonst immer leer
  if (art === 'ziel') {
    if (e.status !== undefined && e.status !== null) {
      if (!ZIEL_STATUS.includes(e.status as ZielStatus)) throw new Fehler(400, `status: ${ZIEL_STATUS.join(', ')}`);
      s.status = e.status as string;
    } else if (!alt || alt.art !== 'ziel' || e.status === null) s.status = 'offen';
  } else if (!alt || alt.status !== null) s.status = null;
  if (!alt || e.titel !== undefined) {
    if (typeof e.titel !== 'string' || !e.titel.trim()) throw new Fehler(400, 'Titel fehlt');
    if (e.titel.length > 300) throw new Fehler(400, 'Titel zu lang (höchstens 300 Zeichen)');
    s.titel = enc(k, 'titel', e.titel.trim());
  }
  if (!alt || e.text !== undefined) {
    const t = e.text ?? '';
    if (typeof t !== 'string') throw new Fehler(400, 'Ungültiger Text');
    if (t.length > 20000) throw new Fehler(400, 'Text zu lang');
    s.text = enc(k, 'text', t.trim());
  }
  return s;
}

export function lege(k: Kontext, personId: number, e: AkteEingabe): AkteEintrag {
  pruefeZugriff(k);
  const p = holePerson(k, personId);
  if (p.mitglieder?.length) throw new Fehler(400, `„${p.name}“ ist eine Runde; eine Personalakte gibt es nur für einzelne Mitarbeiter.`);
  if (p.beziehung !== 'mitarbeiter')
    throw new Fehler(400, `Eine Personalakte gibt es nur für Mitarbeiter. ${p.name} hat die Beziehung „${p.beziehung}“; das lässt sich an der Person ändern.`);
  const s = spalten(k, e, null);
  const r = k.db
    .prepare('INSERT INTO personalakte(user_id, person_id, art, datum, status, titel, text) VALUES (?, ?, ?, ?, ?, ?, ?) RETURNING id')
    .get(k.userId, personId, s.art ?? (e.art as string), s.datum, s.status ?? null, s.titel, s.text) as { id: number };
  return hole(k, r.id);
}

export function aendere(k: Kontext, id: number, e: AkteEingabe): AkteEintrag {
  pruefeZugriff(k);
  const alt = hole(k, id);
  const s = spalten(k, e, alt);
  const namen = Object.keys(s);
  if (namen.length)
    k.db
      .prepare(`UPDATE personalakte SET ${namen.map((n) => `${n} = ?`).join(', ')}, updated_at = ? WHERE id = ? AND user_id = ?`)
      .run(...Object.values(s), new Date().toISOString(), id, k.userId);
  return hole(k, id);
}

export function loesche(k: Kontext, id: number): void {
  pruefeZugriff(k);
  hole(k, id);
  k.db.prepare('DELETE FROM personalakte WHERE id = ? AND user_id = ?').run(id, k.userId);
}

// ---------- Zusammenfassung fürs Jahresgespräch ----------

export interface Zusammenfassung {
  person: string;
  jahr: number;
  ziele: AkteEintrag[];
  feedback: AkteEintrag[];
  entwicklung: AkteEintrag[];
  notizen: AkteEintrag[];
  /** im Jahr besprochene Themen (erledigte Gesprächsthemen mit der Person) */
  themen: { id: number; titel: string; erledigt: string }[];
  /** an die Person delegierte, im Jahr erledigte Aufgaben */
  delegiert: { id: number; titel: string; erledigt: string }[];
  /** vertrauliche Aufgaben, deren Titel ausgelassen wurden */
  ausgelassen: number;
  text: string;
}

const deDatum = (iso: string) => (iso.length === 4 ? iso : `${iso.slice(8, 10)}.${iso.slice(5, 7)}.${iso.slice(0, 4)}`);
const kurzDatum = (iso: string) => `${iso.slice(8, 10)}.${iso.slice(5, 7)}.`;

/**
 * Zusammenfassung eines Jahres als Daten und kopierfertiger Text. Vertrauliche Aufgaben erscheinen mit
 * Titel nur, wenn `vertraulicheZeigen` (Augen-Schalter der Oberfläche); sonst werden sie nur gezählt.
 */
export function zusammenfassung(k: Kontext, personId: number, jahr: number, vertraulicheZeigen = true): Zusammenfassung {
  pruefeZugriff(k);
  const p: Person = holePerson(k, personId);
  const eintraege = liste(k, personId, jahr).sort(nachDatum);
  const nachArt = (a: AkteArt) => eintraege.filter((x) => x.art === a);

  const imJahr = (a: Aufgabe) => a.status === 'erledigt' && !!a.erledigt_at && a.erledigt_at.startsWith(String(jahr));
  const erledigte = listeAufgaben(k, { status: 'erledigt' }).filter(imJahr);
  let ausgelassen = 0;
  const sichtbar = (a: Aufgabe) => {
    if (a.vertraulich && !vertraulicheZeigen) {
      ausgelassen++;
      return false;
    }
    return true;
  };
  const kurz = (a: Aufgabe) => ({ id: a.id, titel: a.titel, erledigt: a.erledigt_at!.slice(0, 10) });
  const nachErledigt = (x: { erledigt: string }, y: { erledigt: string }) => x.erledigt.localeCompare(y.erledigt);
  const themen = erledigte.filter((a) => a.art === 'thema' && a.personen.includes(personId)).filter(sichtbar).map(kurz).sort(nachErledigt);
  const delegiert = erledigte
    .filter((a) => a.art !== 'thema' && a.wartet_auf_id === personId)
    .filter(sichtbar)
    .map(kurz)
    .sort(nachErledigt);

  const z = { ziele: nachArt('ziel'), feedback: nachArt('feedback'), entwicklung: nachArt('entwicklung'), notizen: nachArt('notiz') };
  const zeile = (e: AkteEintrag, mitStatus = false) =>
    `- ${mitStatus && e.status ? `[${STATUS_NAMEN[e.status]}] ` : ''}${e.titel} (${deDatum(e.datum)})${e.text ? `\n  ${e.text.replace(/\n/g, '\n  ')}` : ''}`;
  const block = (titel: string, zeilen: string[], leer: string) => `${titel}\n${zeilen.length ? zeilen.join('\n') : leer}`;
  const erreicht = z.ziele.filter((e) => e.status === 'erreicht').length;

  const teile = [
    `Jahresgespräch ${jahr}: ${p.name}`,
    `Stand ${deDatum(heute())}`,
    block(
      `Ziele (${z.ziele.length}${z.ziele.length ? `, davon ${erreicht} erreicht` : ''})`,
      z.ziele.map((e) => zeile(e, true)),
      '- keine Ziele erfasst',
    ),
    block(`Feedback (${z.feedback.length})`, z.feedback.map((e) => zeile(e)), '- kein Feedback erfasst'),
    block(`Entwicklung und Weiterbildung (${z.entwicklung.length})`, z.entwicklung.map((e) => zeile(e)), '- nichts erfasst'),
    block(`Notizen (${z.notizen.length})`, z.notizen.map((e) => zeile(e)), '- keine Notizen'),
    block(`Im Jahr besprochene Themen (${themen.length})`, themen.map((t) => `- ${t.titel} (${kurzDatum(t.erledigt)})`), '- keine'),
    block(`Delegiert und erledigt (${delegiert.length})`, delegiert.map((t) => `- ${t.titel} (${kurzDatum(t.erledigt)})`), '- keine'),
  ];
  if (ausgelassen) teile.push(`Dazu ${ausgelassen} vertrauliche Aufgabe${ausgelassen === 1 ? '' : 'n'} ohne Titel.`);
  return { person: p.name, jahr, ...z, themen, delegiert, ausgelassen, text: teile.join('\n\n') + '\n' };
}

// ---------- Modul: REST, OpenAPI, MCP ----------

const id = (s: string) => {
  const n = Number(s);
  if (!Number.isInteger(n) || n <= 0) throw new Fehler(400, 'Ungültige ID');
  return n;
};
const jahrAus = (v: string | null | undefined, pflicht = false): number | undefined => {
  if (v === null || v === undefined || v === '') {
    if (pflicht) return new Date().getFullYear();
    return undefined;
  }
  const n = Number(v);
  if (!Number.isInteger(n) || n < 1990 || n > 2200) throw new Fehler(400, 'jahr: vierstellige Jahreszahl');
  return n;
};

const EINTRAG_SCHEMA = {
  type: 'object',
  properties: {
    id: { type: 'integer' },
    person_id: { type: 'integer' },
    art: { type: 'string', enum: [...ARTEN] },
    datum: { type: 'string', description: 'YYYY-MM-DD oder YYYY' },
    status: { type: ['string', 'null'], enum: [...ZIEL_STATUS, null] },
    titel: { type: 'string' },
    text: { type: 'string' },
    created_at: { type: 'string', format: 'date-time' },
    updated_at: { type: 'string', format: 'date-time' },
  },
};
const EINGABE_SCHEMA = {
  type: 'object',
  properties: {
    art: { type: 'string', enum: [...ARTEN] },
    datum: { type: 'string', description: 'YYYY-MM-DD oder ein Jahr (YYYY); Standard heute' },
    status: { type: 'string', enum: [...ZIEL_STATUS], description: 'nur bei Zielen; Standard offen' },
    titel: { type: 'string', maxLength: 300 },
    text: { type: 'string', maxLength: 20000 },
  },
};
const ok = (s: Record<string, unknown>) => ({ description: 'OK', content: { 'application/json': { schema: s } } });
const SCHUTZ = 'Immer vertraulich: nur aus einer Sitzung oder mit API-Token mit Recht „vertraulich“, sonst 403.';
const JAHR_PARAM = { name: 'jahr', in: 'query', schema: { type: 'integer' }, description: 'nur Einträge dieses Jahres' };

const doku: Record<string, Doku> = {
  'GET /api/personen/{id}/akte/anzahl': {
    tag: 'Personen',
    summary: 'Personalakte: Anzahl der Einträge je Art (keine Inhalte, auch ohne Recht „vertraulich“)',
    antwort: { 200: ok({ type: 'object', properties: { gesamt: { type: 'integer' }, je_art: { type: 'object' } } }) },
  },
  'GET /api/personen/{id}/akte': {
    tag: 'Personen',
    summary: 'Personalakte einer Person: Ziele, Feedback, Notizen, Entwicklung (neueste zuerst)',
    description: SCHUTZ,
    parameters: [JAHR_PARAM],
    antwort: { 200: ok({ type: 'array', items: EINTRAG_SCHEMA }) },
  },
  'POST /api/personen/{id}/akte': {
    tag: 'Personen',
    summary: 'Eintrag in der Personalakte anlegen (nur für Personen mit Beziehung „mitarbeiter“)',
    description: SCHUTZ,
    body: { ...EINGABE_SCHEMA, required: ['art', 'titel'] },
    antwort: { 201: { ...ok(EINTRAG_SCHEMA), description: 'Angelegt' } },
  },
  'GET /api/personen/{id}/akte/zusammenfassung': {
    tag: 'Personen',
    summary: 'Zusammenfassung fürs Jahresgespräch: Ziele mit Status, Feedback, Entwicklung, Notizen, besprochene Themen, delegierte erledigte Aufgaben',
    description: `${SCHUTZ} Feld text ist kopierfertig. Mit vertrauliche=0 erscheinen vertrauliche Aufgaben nur als Anzahl.`,
    parameters: [
      { ...JAHR_PARAM, description: 'Jahr (Standard: aktuelles Jahr)' },
      { name: 'vertrauliche', in: 'query', schema: { type: 'string', enum: ['0', '1'], default: '1' }, description: 'Titel vertraulicher Aufgaben zeigen' },
    ],
    antwort: { 200: ok({ type: 'object', properties: { person: { type: 'string' }, jahr: { type: 'integer' }, text: { type: 'string' } } }) },
  },
  'PATCH /api/akte/{id}': {
    tag: 'Personen',
    summary: 'Eintrag der Personalakte ändern (nur angegebene Felder)',
    description: SCHUTZ,
    body: EINGABE_SCHEMA,
    antwort: { 200: ok(EINTRAG_SCHEMA) },
  },
  'DELETE /api/akte/{id}': {
    tag: 'Personen',
    summary: 'Eintrag der Personalakte löschen',
    description: SCHUTZ,
    antwort: { 200: ok({ type: 'object', properties: { ok: { const: true } } }) },
  },
};

export const modul: AlltagModul = {
  name: 'personalakte',
  doku,
  routen: (r) => {
    r.voll('GET', '/api/personen/:id/akte/anzahl', (c) => ({ json: anzahl(c.k, id(c.params.id)) }));
    r.voll('GET', '/api/personen/:id/akte', (c) => ({ json: liste(c.k, id(c.params.id), jahrAus(c.query.get('jahr'))) }));
    r.voll('POST', '/api/personen/:id/akte', async (c) => {
      pruefeZugriff(c.k);
      return { status: 201, json: lege(c.k, id(c.params.id), await c.body()) };
    });
    r.voll('GET', '/api/personen/:id/akte/zusammenfassung', (c) => ({
      json: zusammenfassung(c.k, id(c.params.id), jahrAus(c.query.get('jahr'), true)!, c.query.get('vertrauliche') !== '0'),
    }));
    r.voll('PATCH', '/api/akte/:id', async (c) => {
      pruefeZugriff(c.k);
      return { json: aendere(c.k, id(c.params.id), await c.body()) };
    });
    r.voll('DELETE', '/api/akte/:id', (c) => {
      loesche(c.k, id(c.params.id));
      return { json: { ok: true } };
    });
  },
  werkzeuge: (h) => [
    {
      name: 'personalakte',
      title: 'Personalakte lesen',
      description:
        'Liest die Personalakte eines Mitarbeiters (Ziele mit Status, Feedback, Notizen, Entwicklung) oder mit zusammenfassung=true die Zusammenfassung fürs Jahresgespräch eines Jahres (dazu besprochene Themen und delegierte erledigte Aufgaben) als kopierfertigen Text. Immer vertraulich: nur mit Recht „vertraulich“.',
      recht: 'lesen',
      schreibend: false,
      inputSchema: h.obj(
        {
          person: h.S.person,
          jahr: { type: 'integer', description: 'nur dieses Jahr; bei der Zusammenfassung Standard das aktuelle Jahr' },
          zusammenfassung: { type: 'boolean', description: 'Zusammenfassung fürs Jahresgespräch statt der Einträge' },
        },
        ['person'],
      ),
      aufruf: (args, c) => {
        pruefeZugriff(c.k);
        const p = h.personen(c.k).muss(args.person, 'person');
        const jahrRoh = h.zahl(args, 'jahr');
        const jahr = jahrAus(jahrRoh === undefined ? undefined : String(jahrRoh));
        if (h.bool(args, 'zusammenfassung')) {
          const z = zusammenfassung(c.k, p.id, jahr ?? new Date().getFullYear());
          return z.text;
        }
        const eintraege = liste(c.k, p.id, jahr);
        return {
          person: p.name,
          ...(p.beziehung !== 'mitarbeiter' ? { hinweis: `Beziehung „${p.beziehung}“: neue Einträge nur für Mitarbeiter` } : {}),
          anzahl: eintraege.length,
          eintraege: eintraege.map((e) => ({
            id: e.id,
            art: e.art,
            datum: e.datum,
            ...(e.status ? { status: e.status } : {}),
            titel: e.titel,
            ...(e.text ? { text: e.text } : {}),
          })),
        };
      },
    },
    {
      name: 'personalakte_eintrag',
      title: 'Personalakte: Eintrag anlegen, ändern oder löschen',
      description:
        'Legt in der Personalakte eines Mitarbeiters einen Eintrag an (art ziel, feedback, notiz, entwicklung; Ziele mit status offen, erreicht, teilweise, verfehlt und datum als Tag oder Jahr), ändert ihn (id angeben, nur genannte Felder) oder löscht ihn (id und loeschen=true). Immer vertraulich: nur mit Recht „vertraulich“.',
      recht: 'schreiben',
      schreibend: true,
      destruktiv: true,
      inputSchema: h.obj({
        person: { ...h.S.person, description: 'Mitarbeiter (Name, Kürzel oder ID); nötig zum Anlegen' },
        id: { type: 'integer', description: 'ID des Eintrags zum Ändern oder Löschen' },
        loeschen: { type: 'boolean', description: 'mit id: Eintrag löschen' },
        art: { type: 'string', enum: [...ARTEN] },
        datum: { type: 'string', description: 'YYYY-MM-DD oder ein Jahr (YYYY); Standard heute' },
        status: { type: 'string', enum: [...ZIEL_STATUS], description: 'nur bei Zielen' },
        titel: { type: 'string' },
        text: { type: 'string' },
      }),
      aufruf: (args, c) => {
        pruefeZugriff(c.k);
        const eintragId = h.zahl(args, 'id');
        const e: AkteEingabe = {};
        for (const f of ['art', 'datum', 'status', 'titel', 'text'] as const) {
          const v = h.text(args, f, f === 'text' ? 20000 : 300);
          if (v !== undefined) e[f] = v;
        }
        if (eintragId !== undefined) {
          if (h.bool(args, 'loeschen')) {
            loesche(c.k, eintragId);
            return { geloescht: eintragId };
          }
          return { geaendert: aendere(c.k, eintragId, e) };
        }
        if (args.person === undefined) throw new Fehler(400, 'person angeben (oder id zum Ändern)');
        const p = h.personen(c.k).muss(args.person, 'person');
        return { angelegt: lege(c.k, p.id, e) };
      },
    },
  ],
};
