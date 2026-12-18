// Team-Übersicht: je Person offene delegierte Aufgaben, Liegezeit, Überfälliges, Durchlaufzeit.
// Rechnet über alle Aufgaben des Benutzers (die Oberfläche lädt nur rund 21 Tage Erledigtes), die
// Rechnung selbst steht in shared/team.ts. Vertrauliche Aufgaben zählen immer mit; ihre Titel stehen
// nur dort, wo der Zugang sie sehen darf (API-Token ohne Recht „vertraulich“: „Vertraulich“, verdeckt).

import type { AlltagModul } from './basis.ts';
import { heute, plusTage } from '../../shared/dates.ts';
import { teamUebersicht, TEAM_DURCHLAUF_TAGE, type TeamEingabe, type TeamUebersicht } from '../../shared/team.ts';
import * as repo from '../repo.ts';
import type { Kontext } from '../repo.ts';

/** Team-Übersicht für den Benutzer des Kontexts, mit Titeln der offenen Delegationen. */
export function teamStand(k: Kontext, tag = heute()): TeamUebersicht {
  // offene und wartende Aufgaben vollständig (Titel für die Punkte, Personen für Themen) …
  const aktiv = repo.listeAufgaben(k);
  // … erledigte Delegationen nur als Zahlen, ohne etwas zu entschlüsseln (ein Tag Puffer für Zeitzonen)
  const grenze = new Date(`${plusTage(tag, -(TEAM_DURCHLAUF_TAGE + 1))}T00:00:00`).toISOString();
  const erledigt = k.db
    .prepare(
      `SELECT id, status, art, prio, wartet_auf_id, faellig, nachhaken, delegiert_at, erledigt_at, created_at, person_id
       FROM tasks WHERE user_id = ? AND status = 'erledigt' AND wartet_auf_id IS NOT NULL AND erledigt_at >= ?`,
    )
    .all(k.userId, grenze) as unknown as TeamEingabe[];
  const t = teamUebersicht([...aktiv, ...erledigt], repo.listePersonen(k), tag);
  const nachId = new Map(aktiv.map((a) => [a.id, a]));
  for (const p of t.personen)
    for (const x of p.punkte) {
      const a = nachId.get(x.id);
      if (!a) continue;
      x.titel = a.titel;
      x.vertraulich = a.vertraulich;
      if (a.verdeckt) x.verdeckt = true;
    }
  return t;
}

const PUNKT = {
  type: 'object',
  properties: {
    id: { type: 'integer' },
    titel: { type: 'string', description: 'ohne Recht „vertraulich“ bei vertraulichen Aufgaben „Vertraulich“' },
    vertraulich: { type: 'boolean' },
    verdeckt: { type: 'boolean' },
    tage: { type: 'integer', description: 'Liegezeit in Tagen seit der Delegation' },
    faellig: { type: ['string', 'null'], format: 'date' },
    nachhaken: { type: ['string', 'null'], format: 'date' },
    ueberfaellig: { type: 'boolean' },
    nachhaken_faellig: { type: 'boolean' },
  },
};

const PERSON = {
  type: 'object',
  properties: {
    person_id: { type: 'integer' },
    name: { type: 'string' },
    bereich: { type: 'string' },
    beziehung: { type: 'string' },
    mitarbeiter: { type: 'boolean' },
    ampel: { type: 'string', enum: ['gruen', 'gelb', 'rot'] },
    gruende: { type: 'array', items: { type: 'string' } },
    offen: { type: 'integer', description: 'offen delegiert (Status wartet, wartet auf die Person)' },
    ueberfaellig: { type: 'integer' },
    nachhaken_faellig: { type: 'integer' },
    aelteste_tage: { type: ['integer', 'null'] },
    median_tage: { type: ['number', 'null'] },
    alter: {
      type: 'object',
      description: 'offene Delegationen nach Liegezeit',
      properties: { bis7: { type: 'integer' }, bis14: { type: 'integer' }, bis30: { type: 'integer' }, ueber30: { type: 'integer' } },
    },
    erledigt_30: { type: 'integer', description: 'an die Person delegiert und in den letzten 30 Tagen erledigt' },
    durchlauf_median: { type: ['number', 'null'], description: 'Median Tage von der Delegation bis erledigt, letzte 90 Tage' },
    durchlauf_n: { type: 'integer' },
    themen: { type: 'integer', description: 'offene Gesprächsthemen mit der Person' },
    punkte: { type: 'array', items: PUNKT },
  },
};

export const modul: AlltagModul = {
  name: 'team',

  routen: (r) => {
    r.voll('GET', '/api/team', (c) => ({ json: teamStand(c.k) }));
  },

  doku: {
    'GET /api/team': {
      tag: 'Alltag',
      summary: 'Team-Übersicht: je Person offene Delegationen, Liegezeit, Überfälliges, Durchlaufzeit und Ampel',
      description:
        'Rechnet über alle Aufgaben des Benutzers. Personen: alle Mitarbeiter, dazu andere mit offenen oder in den letzten 30 Tagen erledigten Delegationen; Runden fehlen. „Erledigt“ heißt Status erledigt mit `wartet_auf_id` = Person (bleibt beim Erledigen stehen). Ampel: rot ab 2 überfälligen oder ältester Delegation über 30 Tage, gelb bei 1 überfälligen, fälligem Nachhaken oder ältester über 14 Tage. Sortiert: rot, gelb, grün, dann mehr offene zuerst. Vertrauliche Aufgaben zählen mit; ohne Recht „vertraulich“ ist ihr Titel verdeckt.',
      antwort: {
        200: {
          description: 'Übersicht',
          content: {
            'application/json': {
              schema: {
                type: 'object',
                properties: {
                  tag: { type: 'string', format: 'date' },
                  summen: {
                    type: 'object',
                    properties: {
                      offen: { type: 'integer' },
                      ueberfaellig: { type: 'integer' },
                      nachhaken_faellig: { type: 'integer' },
                      personen: { type: 'integer' },
                      rot: { type: 'integer' },
                      gelb: { type: 'integer' },
                    },
                  },
                  personen: { type: 'array', items: PERSON },
                },
              },
            },
          },
        },
      },
    },
  },

  werkzeuge: (h) => [
    {
      name: 'team_uebersicht',
      title: 'Team-Übersicht',
      description:
        'Je Person (Mitarbeiter und alle mit Delegationen): offen delegiert, überfällig, Nachhaken fällig, Liegezeit (älteste und Median in Tagen), in 30 Tagen erledigt, Durchlaufzeit (Median, 90 Tage), offene Gesprächsthemen und Ampel (rot zuerst). Gut für das Weekly: „Wer ist überlastet?“. Mit person nur diese Person bzw. die Mitglieder der Runde, dann mit den offenen Aufgaben.',
      recht: 'lesen',
      schreibend: false,
      inputSchema: h.obj({
        person: { ...h.S.person, description: 'Name, Kürzel oder ID einer Person oder Runde; ohne Angabe alle' },
        nur_mitarbeiter: { type: 'boolean', description: 'nur Personen mit Beziehung Mitarbeiter, Standard false' },
        mit_aufgaben: { type: 'boolean', description: 'offene delegierte Aufgaben je Person mitliefern (Standard: nur mit person)' },
      }),
      aufruf: (args, c) => {
        const t = teamStand(c.k);
        let liste = t.personen;
        let runde: string | undefined;
        if (args.person !== undefined) {
          const p = h.personen(c.k).muss(args.person, 'person');
          const ids = p.mitglieder?.length ? p.mitglieder : [p.id];
          if (p.mitglieder?.length) runde = p.name;
          liste = liste.filter((x) => ids.includes(x.person_id));
        }
        if (h.bool(args, 'nur_mitarbeiter')) liste = liste.filter((x) => x.mitarbeiter);
        const mitAufgaben = h.bool(args, 'mit_aufgaben') ?? args.person !== undefined;
        return {
          datum: t.tag,
          ...(runde ? { runde } : {}),
          summen: {
            offen: liste.reduce((s, x) => s + x.offen, 0),
            ueberfaellig: liste.reduce((s, x) => s + x.ueberfaellig, 0),
            nachhaken_faellig: liste.reduce((s, x) => s + x.nachhaken_faellig, 0),
          },
          personen: liste.map(({ punkte, person_id, ...x }) => ({
            person_id,
            ...x,
            ...(mitAufgaben
              ? {
                  aufgaben: punkte.map((a) => ({
                    id: a.id,
                    titel: a.titel ?? '',
                    ...(a.verdeckt ? { verdeckt: true } : a.vertraulich ? { vertraulich: true } : {}),
                    liegt_seit_tagen: a.tage,
                    ...(a.faellig ? { faellig: a.faellig } : {}),
                    ...(a.nachhaken ? { nachhaken: a.nachhaken } : {}),
                    ...(a.ueberfaellig ? { ueberfaellig: true } : {}),
                  })),
                }
              : {}),
          })),
        };
      },
    },
  ],
};
