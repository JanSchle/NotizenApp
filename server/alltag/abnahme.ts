// Abnahme: Was ein Mitarbeiter als erledigt meldet (über seinen Zugang für Tools oder die Zuweisung in der
// App), bleibt beim Benutzer offen bzw. wartend und markiert (gemeldet_at, gemeldet_person). Abnehmen hakt
// die Aufgabe ab, Zurückgeben entfernt die Markierung, setzt das Nachhaken neu und öffnet sie beim Kollegen
// in der App wieder. Funktion „abnahme“ (Standard an); ausgeschaltet ist eine Meldung gleich ein Abhaken.

import type { AlltagModul } from './basis.ts';
import type { Aufgabe } from '../../shared/types.ts';
import { heute } from '../../shared/dates.ts';
import { nachhakDatum } from '../../shared/nachhakfrist.ts';
import * as repo from '../repo.ts';
import { Fehler, type Kontext } from '../repo.ts';
import * as zuweisung from '../zuweisung.ts';

const KEIN_ZUGRIFF = 'Vertrauliche Aufgabe: Dieser API-Zugang hat kein Recht „vertraulich“';
const MAX_GRUND = 2000;

function gemeldete(k: Kontext, id: number): Aufgabe {
  const a = repo.holeAufgabe(k, id);
  if (k.verdecken && a.vertraulich) throw new Fehler(403, KEIN_ZUGRIFF);
  if (!a.gemeldet_at || (a.status !== 'offen' && a.status !== 'wartet')) throw new Fehler(409, 'Die Aufgabe ist nicht als erledigt gemeldet');
  return a;
}

function personName(k: Kontext, id: number | null): string | null {
  if (id == null) return null;
  try {
    return repo.holePerson(k, id).name;
  } catch {
    return null;
  }
}

/** Abnehmen: die Aufgabe ist erledigt (Wiederholung, Abhängigkeiten, Abgleich laufen wie beim Abhaken). */
export function nimmAb(k: Kontext, id: number): Aufgabe {
  const a = gemeldete(k, id);
  const name = personName(k, a.gemeldet_person);
  return repo.transaktion(k.db, () => {
    repo.erstelleEintrag(k, a.id, name ? `Abgenommen (gemeldet von ${name})` : 'Abgenommen');
    return repo.aendereAufgabe(k, a.id, { status: 'erledigt' });
  });
}

/** Zurückgeben: Markierung weg, Nachhaken nach der Frist der Person, beim Kollegen in der App wieder offen. */
export function gibZurueck(k: Kontext, id: number, grundRoh: unknown): Aufgabe {
  if (grundRoh !== undefined && grundRoh !== null && typeof grundRoh !== 'string') throw new Fehler(400, 'grund: Text');
  const grund = (typeof grundRoh === 'string' ? grundRoh : '').trim();
  if (grund.length > MAX_GRUND) throw new Fehler(400, `grund: höchstens ${MAX_GRUND} Zeichen`);
  const a = gemeldete(k, id);
  return repo.transaktion(k.db, () => {
    repo.loescheMeldung(k, a.id);
    repo.erstelleEintrag(k, a.id, `Zurückgegeben, noch nicht abgenommen${grund ? ` – ${grund}` : ''}`);
    zuweisung.gibZurueck(k, a.id, grund);
    if (a.status === 'wartet' && a.wartet_auf_id != null) {
      const person = repo.holePerson(k, a.wartet_auf_id);
      return repo.aendereAufgabe(k, a.id, { nachhaken: nachhakDatum(person, heute()) });
    }
    return repo.holeAufgabe(k, a.id);
  });
}

/** alle aktiven Aufgaben, die auf die Abnahme warten */
export function zurAbnahme(k: Kontext): Aufgabe[] {
  return repo.listeAufgaben(k, { status: 'aktiv' }).filter((a) => a.gemeldet_at);
}

const zahlParam = (v: string) => {
  const n = Number(v);
  if (!Number.isInteger(n) || n < 1) throw new Fehler(400, 'Ungültige ID');
  return n;
};
const AUFGABE = { $ref: '#/components/schemas/Aufgabe' };
const antwort = (beschreibung: string) => ({ 200: { description: beschreibung, content: { 'application/json': { schema: AUFGABE } } } });

export const modul: AlltagModul = {
  name: 'abnahme',
  routen: (r) => {
    r.voll('GET', '/api/abnahme', (c) => ({ json: zurAbnahme(c.k) }));
    r.voll('POST', '/api/aufgaben/:id/abnehmen', (c) => ({ json: nimmAb(c.k, zahlParam(c.params.id)) }));
    r.voll('POST', '/api/aufgaben/:id/zurueckgeben', async (c) => {
      const b = (await c.body()) ?? {};
      if (typeof b !== 'object' || Array.isArray(b)) throw new Fehler(400, 'Objekt erwartet');
      return { json: gibZurueck(c.k, zahlParam(c.params.id), b.grund) };
    });
  },
  doku: {
    'GET /api/abnahme': {
      tag: 'Alltag',
      summary: 'Aufgaben, die Mitarbeiter als erledigt gemeldet haben und die auf die Abnahme warten',
      description: 'Aktive Aufgaben mit `gemeldet_at` (Zeitpunkt der Meldung) und `gemeldet_person` (Person, die gemeldet hat).',
      antwort: { 200: { description: 'Aufgaben', content: { 'application/json': { schema: { type: 'array', items: AUFGABE } } } } },
    },
    'POST /api/aufgaben/{id}/abnehmen': {
      tag: 'Alltag',
      summary: 'Als erledigt gemeldete Aufgabe abnehmen (wird erledigt)',
      description: 'Schreibt „Abgenommen“ in den Verlauf und hakt die Aufgabe ab. 409, wenn sie nicht als erledigt gemeldet ist.',
      antwort: antwort('Die erledigte Aufgabe'),
    },
    'POST /api/aufgaben/{id}/zurueckgeben': {
      tag: 'Alltag',
      summary: 'Als erledigt gemeldete Aufgabe zurückgeben (nicht abnehmen)',
      description:
        'Entfernt die Meldung, schreibt „Zurückgegeben“ mit dem Grund in den Verlauf und setzt bei delegierten Aufgaben das Nachhaken nach der üblichen Frist der Person. Liegt die Aufgabe per Zuweisung bei einem Kollegen in der App, ist sie dort wieder offen.',
      body: { type: 'object', properties: { grund: { type: 'string', maxLength: MAX_GRUND, description: 'was noch fehlt' } } },
      antwort: antwort('Die Aufgabe'),
    },
  },
  werkzeuge: (h) => [
    {
      name: 'abnehmen',
      title: 'Abnehmen',
      description: 'Nimmt eine von einem Mitarbeiter als erledigt gemeldete Aufgabe ab: Verlaufseintrag „Abgenommen“, die Aufgabe ist erledigt. Welche warten, steht in tagesueberblick unter zur_abnahme.',
      recht: 'schreiben',
      schreibend: true,
      inputSchema: h.obj({ id: { type: 'integer' } }, ['id']),
      aufruf: (args, c) => {
        const a = nimmAb(c.k, h.zahl(args, 'id')!);
        return { abgenommen: h.kompakt(a, h.personen(c.k), heute()) };
      },
    },
    {
      name: 'zurueckgeben',
      title: 'Zurückgeben',
      description:
        'Gibt eine als erledigt gemeldete Aufgabe zurück, statt sie abzunehmen: Markierung weg, Grund in den Verlauf, Nachhaken nach der Frist der Person; bei einer Zuweisung in der App ist sie beim Kollegen wieder offen.',
      recht: 'schreiben',
      schreibend: true,
      inputSchema: h.obj({ id: { type: 'integer' }, grund: { type: 'string', maxLength: MAX_GRUND, description: 'was noch fehlt' } }, ['id']),
      aufruf: (args, c) => {
        const a = gibZurueck(c.k, h.zahl(args, 'id')!, h.text(args, 'grund', MAX_GRUND));
        return { zurueckgegeben: h.kompakt(a, h.personen(c.k), heute()) };
      },
    },
  ],
};
