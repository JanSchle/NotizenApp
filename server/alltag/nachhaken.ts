// Sammel-Nachhaken: fertiger Text je Person für Teams oder Outlook und „als nachgehakt vermerken“
// (Zeitpunkt, Zähler, nächstes Nachhak-Datum, Verlaufseintrag). Vertrauliche Aufgaben stehen
// standardmäßig nicht im Text; API-Tokens ohne Recht „vertraulich“ sehen und ändern sie nie.

import type { AlltagModul } from './basis.ts';
import type { Aufgabe, Person } from '../../shared/types.ts';
import { heute } from '../../shared/dates.ts';
import { nachhakDatum } from '../../shared/nachhakfrist.ts';
import { nachgehaktEintrag, nachhakText, wartetAufPerson } from '../../shared/nachhaken.ts';
import * as repo from '../repo.ts';
import { Fehler, type Kontext } from '../repo.ts';

const DATUM = /^\d{4}-\d{2}-\d{2}$/;
const KEIN_ZUGRIFF = 'Vertrauliche Aufgabe: Dieser API-Zugang hat kein Recht „vertraulich“';

/** Anzeigename des Benutzers (sonst Benutzername) für den Gruß im Text. */
export function absender(k: Kontext): string {
  const r = k.db.prepare('SELECT anzeigename, benutzername FROM users WHERE id = ?').get(k.userId) as { anzeigename: string; benutzername: string } | undefined;
  return r?.anzeigename?.trim() || r?.benutzername || '';
}

export interface NachhakStand {
  person: Person;
  absender: string;
  text: string;
  /** Aufgaben im Text */
  punkte: Aufgabe[];
  /** wartet auf die Person, steht aber nicht im Text (vertraulich) */
  vertraulich_ausgelassen: number;
  /** nur ohne Recht „vertraulich“ unsichtbar: Aufgaben, die nicht im Text stehen können */
  vertraulich_verdeckt: number;
}

/**
 * Text und Punkte für eine Person. `mitVertraulichen` nimmt vertrauliche Aufgaben bewusst auf
 * (nur ohne Verdecken möglich); `nurFaellig` beschränkt auf heute oder früher fälliges Nachhaken.
 */
export function nachhakStand(k: Kontext, personId: number, opt: { mitVertraulichen?: boolean; nurFaellig?: boolean; tag?: string } = {}): NachhakStand {
  const person = repo.holePerson(k, personId);
  const tag = opt.tag ?? heute();
  let wartend = wartetAufPerson(repo.listeAufgaben(k, { status: 'wartet' }), personId);
  if (opt.nurFaellig) wartend = wartend.filter((a) => a.nachhaken && a.nachhaken <= tag);
  const vertraulich = wartend.filter((a) => a.vertraulich);
  const mit = !!opt.mitVertraulichen && !k.verdecken;
  const punkte = mit ? wartend : wartend.filter((a) => !a.vertraulich);
  const von = absender(k);
  return {
    person,
    absender: von,
    text: nachhakText({ person, aufgaben: punkte, absender: von }),
    punkte,
    vertraulich_ausgelassen: mit ? 0 : vertraulich.length,
    vertraulich_verdeckt: k.verdecken ? vertraulich.length : 0,
  };
}

export interface Vermerkt {
  aufgaben: Aufgabe[];
  naechstes: string;
  /** vertrauliche Aufgaben, die ohne Recht „vertraulich“ übersprungen wurden */
  uebersprungen: number;
}

/**
 * Vermerkt „nachgehakt“: je Aufgabe Zeitpunkt, Zähler + 1, nächstes Nachhak-Datum und
 * Verlaufseintrag „Nachgehakt (n. Mal)“. Ohne `ids` alle Aufgaben, die auf die Person warten.
 */
export function vermerkeNachgehakt(k: Kontext, personId: number, ids?: number[], naechstes?: string | null): Vermerkt {
  const person = repo.holePerson(k, personId);
  const datum = naechstes || nachhakDatum(person, heute());
  if (!DATUM.test(datum)) throw new Fehler(400, 'naechstes: Datum als YYYY-MM-DD');
  let ziel: Aufgabe[];
  let uebersprungen = 0;
  if (ids === undefined) {
    const alle = wartetAufPerson(repo.listeAufgaben(k, { status: 'wartet' }), personId);
    ziel = k.verdecken ? alle.filter((a) => !a.vertraulich) : alle;
    uebersprungen = alle.length - ziel.length;
  } else {
    if (!Array.isArray(ids) || ids.some((x) => typeof x !== 'number' || !Number.isInteger(x))) throw new Fehler(400, 'aufgaben: Liste von Aufgaben-IDs');
    if (ids.length > 200) throw new Fehler(400, 'aufgaben: höchstens 200');
    ziel = [...new Set(ids)].map((id) => repo.holeAufgabe(k, id));
    for (const a of ziel) {
      if (k.verdecken && a.vertraulich) throw new Fehler(403, KEIN_ZUGRIFF);
      if (a.status !== 'wartet' || a.wartet_auf_id !== personId) throw new Fehler(400, `Aufgabe ${a.id} wartet nicht auf diese Person`);
    }
  }
  const jetzt = new Date().toISOString();
  const fertig = repo.transaktion(k.db, () =>
    ziel.map((a) => {
      const n = (a.nachgehakt_n ?? 0) + 1;
      k.db
        .prepare('UPDATE tasks SET nachhaken = ?, nachgehakt_at = ?, nachgehakt_n = ?, updated_at = ? WHERE id = ? AND user_id = ?')
        .run(datum, jetzt, n, jetzt, a.id, k.userId);
      // verschlüsselt über die Datenschicht; erscheint bei Zuweisungen auch beim Kollegen
      repo.erstelleEintrag(k, a.id, nachgehaktEintrag(n));
      return repo.holeAufgabe(k, a.id);
    }),
  );
  return { aufgaben: fertig, naechstes: datum, uebersprungen };
}

const zahlParam = (v: string) => {
  const n = Number(v);
  if (!Number.isInteger(n) || n < 1) throw new Fehler(400, 'Ungültige ID');
  return n;
};

const AUFGABEN = { type: 'array', items: { $ref: '#/components/schemas/Aufgabe' } };

export const modul: AlltagModul = {
  name: 'nachhaken',

  routen: (r) => {
    r.voll('GET', '/api/nachhaken/:id/text', (c) => {
      const s = nachhakStand(c.k, zahlParam(c.params.id), {
        mitVertraulichen: c.query.get('vertrauliche') === '1',
        nurFaellig: c.query.get('faellig') === '1',
      });
      return {
        json: {
          person: { id: s.person.id, name: s.person.name, anrede: s.person.anrede ?? 'du' },
          absender: s.absender,
          text: s.text,
          punkte: s.punkte,
          vertraulich_ausgelassen: s.vertraulich_ausgelassen,
          vertraulich_verdeckt: s.vertraulich_verdeckt,
        },
      };
    });
    r.voll('POST', '/api/nachhaken/:id', async (c) => {
      const b = (await c.body()) ?? {};
      if (typeof b !== 'object' || Array.isArray(b)) throw new Fehler(400, 'Objekt erwartet');
      if (b.naechstes !== undefined && b.naechstes !== null && typeof b.naechstes !== 'string') throw new Fehler(400, 'naechstes: Datum als YYYY-MM-DD');
      return { json: vermerkeNachgehakt(c.k, zahlParam(c.params.id), b.aufgaben ?? undefined, b.naechstes) };
    });
  },

  doku: {
    'GET /api/nachhaken/{id}/text': {
      tag: 'Alltag',
      summary: 'Nachhak-Text für eine Person (ID der Person) mit den Aufgaben, die auf sie warten',
      description:
        'Fertiger Text für Teams oder Outlook mit Anrede (du/Sie aus der Person, „Hallo zusammen“ bei Runden) und dem Anzeigenamen als Absender. Vertrauliche Aufgaben stehen nur mit `vertrauliche=1` im Text; API-Tokens ohne Recht „vertraulich“ bekommen sie nie (nur die Anzahl in `vertraulich_verdeckt`).',
      parameters: [
        { name: 'vertrauliche', in: 'query', schema: { type: 'string', enum: ['1'] }, description: 'vertrauliche Aufgaben bewusst aufnehmen' },
        { name: 'faellig', in: 'query', schema: { type: 'string', enum: ['1'] }, description: 'nur Aufgaben mit heute fälligem Nachhaken' },
      ],
      antwort: {
        200: {
          description: 'Text und Punkte',
          content: {
            'application/json': {
              schema: {
                type: 'object',
                properties: {
                  person: { type: 'object', properties: { id: { type: 'integer' }, name: { type: 'string' }, anrede: { type: 'string', enum: ['du', 'sie'] } } },
                  absender: { type: 'string' },
                  text: { type: 'string' },
                  punkte: AUFGABEN,
                  vertraulich_ausgelassen: { type: 'integer', description: 'vertrauliche Aufgaben, die nicht im Text stehen' },
                  vertraulich_verdeckt: { type: 'integer', description: 'nur ohne Recht „vertraulich“: verdeckte Aufgaben' },
                },
              },
            },
          },
        },
      },
    },
    'POST /api/nachhaken/{id}': {
      tag: 'Alltag',
      summary: 'Als nachgehakt vermerken (ID der Person)',
      description:
        'Setzt je Aufgabe `nachgehakt_at`, erhöht `nachgehakt_n`, setzt das nächste Nachhak-Datum und schreibt „Nachgehakt (n. Mal)“ in den Verlauf. Ohne `aufgaben` alle, die auf die Person warten (ohne Recht „vertraulich“ ohne die vertraulichen; ausdrücklich genannte vertrauliche ergeben 403). Ohne `naechstes` nach der üblichen Frist der Person (`nachhak_tage`, Standard 3 Werktage).',
      body: {
        type: 'object',
        properties: {
          aufgaben: { type: 'array', items: { type: 'integer' }, maxItems: 200, description: 'IDs; jede muss auf die Person warten' },
          naechstes: { type: ['string', 'null'], format: 'date', description: 'nächstes Nachhak-Datum, Standard: übliche Frist der Person (sonst +3 Werktage)' },
        },
      },
      antwort: {
        200: {
          description: 'Geänderte Aufgaben',
          content: {
            'application/json': {
              schema: {
                type: 'object',
                properties: { aufgaben: AUFGABEN, naechstes: { type: 'string', format: 'date' }, uebersprungen: { type: 'integer' } },
              },
            },
          },
        },
      },
    },
  },

  werkzeuge: (h) => [
    {
      name: 'nachhaken_text',
      title: 'Nachhak-Text',
      description:
        'Fertiger Nachhak-Text für Teams oder Outlook: für eine Person (alle Aufgaben, die auf sie warten) oder ohne person für alle Personen mit heute fälligem Nachhaken. Vertrauliche Aufgaben nur mit vertrauliche=true (und nur mit Recht „vertraulich“). Danach mit nachgehakt vermerken.',
      recht: 'lesen',
      schreibend: false,
      inputSchema: h.obj({
        person: { ...h.S.person, description: 'Name, Kürzel oder ID; ohne Angabe alle Personen mit fälligem Nachhaken' },
        vertrauliche: { type: 'boolean', description: 'vertrauliche Aufgaben in den Text aufnehmen, Standard false' },
        nur_faellig: { type: 'boolean', description: 'nur heute fälliges Nachhaken (Standard: false mit person, true ohne)' },
      }),
      aufruf: (args, c) => {
        const tag = heute();
        const p = h.personen(c.k);
        const mitVertraulichen = h.bool(args, 'vertrauliche') ?? false;
        const fuer = (id: number, nurFaellig: boolean) => {
          const s = nachhakStand(c.k, id, { mitVertraulichen, nurFaellig, tag });
          return {
            person: s.person.name,
            person_id: s.person.id,
            anrede: s.person.anrede ?? 'du',
            text: s.text,
            aufgaben: s.punkte.map((a) => h.kompakt(a, p, tag, 200)),
            ...(s.vertraulich_ausgelassen ? { vertraulich_nicht_im_text: s.vertraulich_ausgelassen } : {}),
          };
        };
        if (args.person !== undefined) return fuer(p.muss(args.person, 'person').id, h.bool(args, 'nur_faellig') ?? false);
        const nurFaellig = h.bool(args, 'nur_faellig') ?? true;
        const ids = [
          ...new Set(
            repo
              .listeAufgaben(c.k, { status: 'wartet' })
              .filter((a) => a.wartet_auf_id != null && (!nurFaellig || (a.nachhaken && a.nachhaken <= tag)))
              .map((a) => a.wartet_auf_id as number),
          ),
        ];
        const liste = ids.map((id) => fuer(id, nurFaellig)).filter((x) => x.aufgaben.length || x.vertraulich_nicht_im_text);
        return { datum: tag, personen: liste };
      },
    },
    {
      name: 'nachgehakt',
      title: 'Als nachgehakt vermerken',
      description:
        'Vermerkt, dass bei einer Person nachgehakt wurde: je Aufgabe Zähler + 1, Zeitpunkt, nächstes Nachhak-Datum (Standard: übliche Frist der Person, sonst +3 Werktage) und Verlaufseintrag „Nachgehakt (n. Mal)“. Ohne aufgaben alle, die auf die Person warten (vertrauliche nur mit Recht „vertraulich“).',
      recht: 'schreiben',
      schreibend: true,
      inputSchema: h.obj(
        {
          person: h.S.person,
          aufgaben: { type: 'array', items: { type: 'integer' }, maxItems: 200, description: 'IDs der Aufgaben; Standard alle, die auf die Person warten' },
          naechstes: { ...h.S.datum, description: 'nächstes Nachhak-Datum (YYYY-MM-DD oder Kurzform), Standard: übliche Frist der Person (sonst +3 Werktage)' },
        },
        ['person'],
      ),
      aufruf: (args, c) => {
        const tag = heute();
        const p = h.personen(c.k);
        const person = p.muss(args.person, 'person');
        if (args.aufgaben !== undefined && !Array.isArray(args.aufgaben)) throw new Fehler(400, 'aufgaben: Liste von Aufgaben-IDs');
        const r = vermerkeNachgehakt(c.k, person.id, args.aufgaben as number[] | undefined, h.datum(args, 'naechstes', tag));
        return {
          person: person.name,
          naechstes: r.naechstes,
          vermerkt: r.aufgaben.map((a) => h.kompakt(a, p, tag, 200)),
          ...(r.uebersprungen ? { vertraulich_uebersprungen: r.uebersprungen } : {}),
        };
      },
    },
  ],
};
