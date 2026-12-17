// Nachweis beim Abhaken (KONZEPT.md Abschnitt 21.3): Hängt an einer erledigten Aufgabe eine Person mit einer
// vereinbarten Zielkarte für den laufenden Zeitraum, schlägt die App deren Ziele vor. Ein Tipp legt einen
// unbestätigten Nachweis mit Herkunft „System“ an (Verweis auf die Aufgabe), bestätigt wird in der Zielkarte.
// „nein“ merkt sich die Aufgabe (tasks.nachweis_gefragt). Über MCP entsteht nichts automatisch; die Antwort
// von aufgabe_erledigen nennt nur die möglichen Ziele (zielHinweis).
//
// Zugriff wie bei den Zielkarten: Funktionen „zielkarten“ und „zielnachweis“ eingeschaltet, Sitzung oder
// API-Token mit Recht „vertraulich“ (pruefeZugriff).

import type { Doku } from '../openapi.ts';
import type { AlltagModul } from './basis.ts';
import { heute } from '../../shared/dates.ts';
import { funktionAn } from '../funktionen.ts';
import * as repo from '../repo.ts';
import { Fehler, type Kontext } from '../repo.ts';
import * as z from './zielkarten-daten.ts';
import { akteurAus } from './zielkarten.ts';

export const TEXT_AUS = 'Der Nachweis beim Abhaken ist ausgeschaltet (Einstellungen → Funktionen).';
/** Art des Nachweises aus einer erledigten Aufgabe */
export const ART_AUFGABE = 'Erledigte Aufgabe';

export interface ZielVorschlag {
  ziel_id: number;
  nr: number;
  titel: string;
}

export interface KartenVorschlag {
  zielkarte_id: number;
  person_id: number;
  person: string;
  ziele: ZielVorschlag[];
}

export interface Vorschlag {
  aufgabe_id: number;
  karten: KartenVorschlag[];
}

/** Wirft 403, wenn eine der beiden Funktionen aus ist oder der Zugang Vertrauliches nicht sehen darf. */
function pruefe(k: Kontext): void {
  z.pruefeZugriff(k);
  if (!funktionAn(k, 'zielnachweis')) throw new Fehler(403, TEXT_AUS);
}

const kurz = (s: string, max = 120) => (s.length > max ? `${s.slice(0, max - 1)}…` : s);

/** Eigene Aufgabe mit den Feldern, die hier zählen; 404 bei fremden. */
function aufgabeZeile(k: Kontext, id: number): { status: string; nachweis_gefragt: number } {
  const r = k.db.prepare('SELECT status, nachweis_gefragt FROM tasks WHERE id = ? AND user_id = ?').get(id, k.userId) as
    | { status: string; nachweis_gefragt: number }
    | undefined;
  if (!r) throw new Fehler(404, 'Aufgabe nicht gefunden');
  return r;
}

/**
 * Mögliche Ziele für eine erledigte Aufgabe: vereinbarte Zielkarten der Personen der Aufgabe, deren Zeitraum
 * heute einschließt. Leer, wenn die Aufgabe nicht erledigt ist, „nein“ schon gesagt wurde oder sie bereits
 * Nachweis ist. Ohne Prüfung des Zugriffs (macht der Aufrufer).
 */
function kandidaten(k: Kontext, aufgabeId: number, tag = heute()): KartenVorschlag[] {
  const a = aufgabeZeile(k, aufgabeId);
  if (a.status !== 'erledigt' || a.nachweis_gefragt) return [];
  const schon = k.db
    .prepare('SELECT 1 FROM ziel_nachweise n JOIN ziele z ON z.id = n.ziel_id JOIN zielkarten c ON c.id = z.zielkarte_id WHERE n.aufgabe_id = ? AND c.user_id = ?')
    .get(aufgabeId, k.userId);
  if (schon) return [];
  const karten = k.db
    .prepare(
      `SELECT c.id FROM zielkarten c JOIN task_personen tp ON tp.person_id = c.person_id
       WHERE tp.task_id = ? AND c.user_id = ? AND c.status = 'vereinbart' AND c.zeitraum_von <= ? AND c.zeitraum_bis >= ?
       ORDER BY tp.pos, c.zeitraum_von`,
    )
    .all(aufgabeId, k.userId, tag, tag) as { id: number }[];
  return karten
    .map(({ id }) => {
      const d = z.detail(k, id);
      return {
        zielkarte_id: id,
        person_id: d.person.id,
        person: d.person.name,
        ziele: d.ziele.map((x) => ({ ziel_id: x.id, nr: x.nr, titel: kurz(x.ziel || x.bereich || `Ziel ${x.nr}`) })),
      };
    })
    .filter((v) => v.ziele.length);
}

export function vorschlag(k: Kontext, aufgabeId: number): Vorschlag {
  pruefe(k);
  return { aufgabe_id: aufgabeId, karten: kandidaten(k, aufgabeId) };
}

/** Legt den unbestätigten Nachweis an (Herkunft System, Verweis auf die Aufgabe) und fragt danach nicht mehr. */
export function legeAn(k: Kontext, aufgabeId: number, zielId: number, akteur: z.Akteur) {
  pruefe(k);
  const passend = kandidaten(k, aufgabeId).find((c) => c.ziele.some((x) => x.ziel_id === zielId));
  if (!passend) {
    const a = aufgabeZeile(k, aufgabeId);
    if (a.status !== 'erledigt') throw new Fehler(409, 'Nur erledigte Aufgaben können Nachweis sein.');
    throw new Fehler(409, 'Für diese Aufgabe passt das Ziel nicht (keine vereinbarte Zielkarte einer ihrer Personen im laufenden Zeitraum) oder sie ist schon Nachweis bzw. abgelehnt.');
  }
  const aufgabe = repo.holeAufgabe(k, aufgabeId);
  const ziel = z.detail(k, passend.zielkarte_id).ziele.find((x) => x.id === zielId)!;
  return repo.transaktion(k.db, () => {
    const n = z.legeNachweis(
      k,
      zielId,
      {
        datum: aufgabe.erledigt_at ? heute(new Date(aufgabe.erledigt_at)) : heute(),
        art: ART_AUFGABE,
        titel: kurz(aufgabe.titel, 2000),
        fundstelle: `Aufgabe #${aufgabeId}`,
        // Mengenziele: 1 als Vorschlag, vor dem Bestätigen in der Zielkarte änderbar; Stufenziele zählen keine Werte
        wert: ziel.zieltyp === 'menge' ? 1 : 0,
        herkunft: 'fakt_system',
      },
      akteur,
    );
    k.db.prepare('UPDATE ziel_nachweise SET aufgabe_id = ? WHERE id = ?').run(aufgabeId, n.id);
    k.db.prepare('UPDATE tasks SET nachweis_gefragt = 1 WHERE id = ? AND user_id = ?').run(aufgabeId, k.userId);
    return { ...n, aufgabe_id: aufgabeId, zielkarte_id: passend.zielkarte_id };
  });
}

/** „nein“: für diese Aufgabe nicht mehr fragen. */
export function nein(k: Kontext, aufgabeId: number): { ok: true } {
  pruefe(k);
  aufgabeZeile(k, aufgabeId);
  k.db.prepare('UPDATE tasks SET nachweis_gefragt = 1 WHERE id = ? AND user_id = ?').run(aufgabeId, k.userId);
  return { ok: true };
}

/**
 * Für die MCP-Antwort von aufgabe_erledigen: mögliche Ziele als Hinweis, ohne etwas anzulegen. Leer, wenn eine
 * Funktion aus ist, der Zugang kein Recht „vertraulich“ hat oder nichts passt. Fehler werden verschluckt.
 */
export function zielHinweis(k: Kontext, aufgabeId: number): Record<string, unknown> {
  try {
    if (k.verdecken || !funktionAn(k, 'zielkarten') || !funktionAn(k, 'zielnachweis')) return {};
    const karten = kandidaten(k, aufgabeId);
    if (!karten.length) return {};
    return {
      moegliche_nachweise: {
        hinweis:
          'Die Aufgabe könnte Nachweis für ein Ziel sein. Über MCP wird nichts angelegt; der Benutzer entscheidet in der App (beim Abhaken oder in der Zielkarte).',
        karten: karten.map((c) => ({ person: c.person, zielkarte_id: c.zielkarte_id, ziele: c.ziele.map((x) => ({ nr: x.nr, titel: x.titel })) })),
      },
    };
  } catch {
    return {};
  }
}

// ---------- REST ----------

const zahlId = (v: unknown, feld: string): number => {
  const n = typeof v === 'string' && /^\d+$/.test(v) ? Number(v) : v;
  if (typeof n !== 'number' || !Number.isInteger(n) || n <= 0) throw new Fehler(400, `${feld}: Id erwartet`);
  return n;
};

const objekt = (b: unknown): Record<string, unknown> => {
  if (typeof b !== 'object' || b === null || Array.isArray(b)) throw new Fehler(400, 'Objekt erwartet');
  return b as Record<string, unknown>;
};

const json = (schema: Record<string, unknown>, description = 'OK') => ({ description, content: { 'application/json': { schema } } });
const SCHUTZ =
  'Nur bei eingeschalteten Funktionen „Zielkarten“ und „Nachweis beim Abhaken“ (sonst 403) und nur aus einer Sitzung oder mit API-Token mit Recht „vertraulich“ (sonst 403). Nur eigene Aufgaben und Zielkarten.';
const TAG = 'Zielkarte';

const doku: Record<string, Doku> = {
  'GET /api/zielnachweis/vorschlag': {
    tag: TAG,
    summary:
      'Mögliche Ziele für eine erledigte Aufgabe: vereinbarte Zielkarten der Personen der Aufgabe im laufenden Zeitraum. Leer, wenn die Aufgabe nicht erledigt ist, schon Nachweis ist oder „nein“ gesagt wurde',
    description: SCHUTZ,
    parameters: [{ name: 'aufgabe', in: 'query', required: true, schema: { type: 'integer' }, description: 'Id der Aufgabe' }],
    antwort: {
      200: json({
        type: 'object',
        properties: {
          aufgabe_id: { type: 'integer' },
          karten: {
            type: 'array',
            items: {
              type: 'object',
              properties: {
                zielkarte_id: { type: 'integer' },
                person_id: { type: 'integer' },
                person: { type: 'string' },
                ziele: { type: 'array', items: { type: 'object', properties: { ziel_id: { type: 'integer' }, nr: { type: 'integer' }, titel: { type: 'string' } } } },
              },
            },
          },
        },
      }),
    },
  },
  'POST /api/zielnachweis': {
    tag: TAG,
    summary:
      'Erledigte Aufgabe als unbestätigten Nachweis für ein vorgeschlagenes Ziel anlegen (Herkunft „fakt_system“, Titel der Aufgabe, Fundstelle „Aufgabe #id“); danach wird für die Aufgabe nicht mehr gefragt',
    description: `${SCHUTZ} Ziel nicht unter den Vorschlägen: 409. Bestätigt wird in der Zielkarte.`,
    body: { type: 'object', required: ['aufgabe_id', 'ziel_id'], properties: { aufgabe_id: { type: 'integer' }, ziel_id: { type: 'integer' } } },
    antwort: { 201: json({ type: 'object' }, 'Angelegt (Nachweis mit aufgabe_id und zielkarte_id)') },
  },
  'POST /api/zielnachweis/nein': {
    tag: TAG,
    summary: 'Für diese Aufgabe nicht mehr nach einem Nachweis fragen',
    description: SCHUTZ,
    body: { type: 'object', required: ['aufgabe_id'], properties: { aufgabe_id: { type: 'integer' } } },
    antwort: { 200: json({ type: 'object', properties: { ok: { type: 'boolean' } } }) },
  },
};

export const modul: AlltagModul = {
  name: 'zielnachweis',
  doku,
  routen: (r) => {
    r.voll('GET', '/api/zielnachweis/vorschlag', (c) => ({ json: vorschlag(c.k, zahlId(c.query.get('aufgabe'), 'aufgabe')) }));
    r.voll('POST', '/api/zielnachweis', async (c) => {
      const b = objekt(await c.body());
      return { status: 201, json: legeAn(c.k, zahlId(b.aufgabe_id, 'aufgabe_id'), zahlId(b.ziel_id, 'ziel_id'), akteurAus(c)) };
    });
    r.voll('POST', '/api/zielnachweis/nein', async (c) => {
      const b = objekt(await c.body());
      return { json: nein(c.k, zahlId(b.aufgabe_id, 'aufgabe_id')) };
    });
  },
};
