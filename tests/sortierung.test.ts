import { test } from 'node:test';
import assert from 'node:assert/strict';
import { datumVon, sortiere, sortiereNach } from '../shared/logik.ts';
import type { Aufgabe } from '../shared/types.ts';

function a(id: number, x: Partial<Aufgabe> = {}): Aufgabe {
  return {
    id, titel: `A${id}`, notiz: '', rolle: 'K', art: 'aufgabe', status: 'offen', prio: 0, faellig: null,
    person_id: null, personen: [], wartet_auf_id: null, parent_id: null, haengt_von: [], nachhaken: null,
    delegiert_at: null, termin: '', termin_datum: null, vertraulich: false, fokus: null, tags: [], quelle: 'test',
    created_at: '', updated_at: '', erledigt_at: null, wiederholung: null, serie_id: null, ruhe_bis: null, mappe: null, nachgehakt_at: null, nachgehakt_n: 0, gemeldet_at: null, gemeldet_person: null, ...x,
  };
}

test('Standard: nach Datum vom nächsten zum fernsten, ohne Datum zuletzt, Priorität nur bei gleichem Datum', () => {
  const L = [
    a(1, { faellig: null, prio: 2 }),
    a(2, { faellig: '2027-01-10' }),
    a(3, { faellig: '2026-12-01' }), // überfällig
    a(4, { faellig: '2026-12-18', prio: 0 }),
    a(5, { faellig: '2026-12-18', prio: 2 }),
  ];
  assert.deepEqual(sortiere(L).map((x) => x.id), [3, 5, 4, 2, 1]);
});

test('Wartende Aufgaben zählen mit ihrem Nachhak-Datum', () => {
  const w = a(1, { status: 'wartet', nachhaken: '2026-12-19', faellig: '2027-02-01' });
  assert.equal(datumVon(w), '2026-12-19');
  assert.equal(datumVon(a(2, { status: 'wartet', faellig: '2027-02-01' })), '2027-02-01');
  assert.deepEqual(sortiere([a(2, { faellig: '2026-12-20' }), w]).map((x) => x.id), [1, 2]);
});

test('Wählbare Sortierungen: Priorität, Titel, Person (ohne Person zuletzt), geändert, neu', () => {
  const L = [
    a(1, { titel: 'Budget', prio: 0, faellig: '2026-12-20', person_id: 9, updated_at: '2026-12-10', created_at: '2026-12-01' }),
    a(2, { titel: 'Audit', prio: 2, faellig: '2027-01-05', updated_at: '2026-12-17', created_at: '2026-12-05' }),
    a(3, { titel: 'Concept', prio: 2, faellig: '2026-12-22', person_id: 8, updated_at: '2026-12-12', created_at: '2026-12-15' }),
  ];
  const name = (id: number) => ({ 8: 'Max Muster', 9: 'Anna Beispiel' })[id] ?? '';
  assert.deepEqual(sortiereNach(L, 'datum').map((x) => x.id), [1, 3, 2]);
  assert.deepEqual(sortiereNach(L, 'prio').map((x) => x.id), [3, 2, 1]);
  assert.deepEqual(sortiereNach(L, 'titel').map((x) => x.id), [2, 1, 3]);
  assert.deepEqual(sortiereNach(L, 'person', name).map((x) => x.id), [1, 3, 2]);
  assert.deepEqual(sortiereNach(L, 'geaendert').map((x) => x.id), [2, 3, 1]);
  assert.deepEqual(sortiereNach(L, 'neu').map((x) => x.id), [3, 2, 1]);
});
