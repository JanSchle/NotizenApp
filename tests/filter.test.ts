import { test } from 'node:test';
import assert from 'node:assert/strict';
import { filtere, flussSpalte, gruppiere, pruefeFilter, wochenEnde } from '../shared/filter.ts';
import type { Aufgabe } from '../shared/types.ts';

const HEUTE = '2026-12-16'; // Mittwoch

function a(id: number, x: Partial<Aufgabe> = {}): Aufgabe {
  return {
    id, titel: `A${id}`, notiz: '', rolle: 'K', art: 'aufgabe', status: 'offen', prio: 0, faellig: null,
    person_id: null, personen: [], wartet_auf_id: null, parent_id: null, haengt_von: [], nachhaken: null,
    delegiert_at: null, termin: '', termin_datum: null, vertraulich: false, fokus: null, tags: [], quelle: 'test',
    created_at: '', updated_at: '', erledigt_at: null, wiederholung: null, serie_id: null, ruhe_bis: null, mappe: null, nachgehakt_at: null, nachgehakt_n: 0, gemeldet_at: null, gemeldet_person: null, ...x,
  };
}

test('Wochenende ist Sonntag', () => {
  assert.equal(wochenEnde(HEUTE), '2026-12-20');
  assert.equal(wochenEnde('2026-12-20'), '2026-12-20');
});

test('Filter: Standard nur offen und wartet, Personen über personen und Delegation', () => {
  const L = [a(1), a(2, { status: 'erledigt' }), a(3, { status: 'wartet', wartet_auf_id: 7 }), a(4, { personen: [7, 8], person_id: 7 })];
  assert.deepEqual(filtere(L, {}, HEUTE).map((x) => x.id), [1, 3, 4]);
  assert.deepEqual(filtere(L, { personen: [7] }, HEUTE).map((x) => x.id), [3, 4]);
  assert.deepEqual(filtere(L, { personen: [8] }, HEUTE).map((x) => x.id), [4]);
});

test('Filter: Fälligkeit relativ, blockiert, Unteraufgaben, Suche ohne verdeckte', () => {
  const L = [
    a(1, { faellig: '2026-12-10' }),
    a(2, { faellig: '2026-12-16' }),
    a(3, { faellig: '2026-12-20', haengt_von: [1] }),
    a(4, { faellig: '2026-12-21', parent_id: 1 }),
    a(5, { titel: 'Geheim', verdeckt: true }),
  ];
  const ids = (f: object) => filtere(L, f, HEUTE).map((x) => x.id);
  assert.deepEqual(ids({ faellig: 'ueberfaellig' }), [1]);
  assert.deepEqual(ids({ faellig: 'heute' }), [1, 2]);
  assert.deepEqual(ids({ faellig: 'woche' }), [1, 2, 3]);
  assert.deepEqual(ids({ faellig: 'ohne' }), [5]);
  assert.deepEqual(ids({ nurBlockiert: true }), [3]);
  assert.deepEqual(ids({ unteraufgaben: 'ohne' }), [1, 2, 3, 5]);
  assert.deepEqual(ids({ unteraufgaben: 'nur' }), [4]);
  assert.deepEqual(ids({ suche: 'geheim' }), []);
});

test('Filter: erledigt in den letzten N Tagen', () => {
  const L = [a(1, { status: 'erledigt', erledigt_at: '2026-12-15T10:00:00Z' }), a(2, { status: 'erledigt', erledigt_at: '2026-11-01T10:00:00Z' })];
  assert.deepEqual(filtere(L, { status: ['erledigt'], erledigtTage: 7 }, HEUTE).map((x) => x.id), [1]);
});

test('Kanban-Fluss', () => {
  assert.equal(flussSpalte(a(1), HEUTE), 'eingang');
  assert.equal(flussSpalte(a(1, { faellig: '2026-12-30' }), HEUTE), 'eingang');
  assert.equal(flussSpalte(a(1, { faellig: '2026-12-19' }), HEUTE), 'woche');
  assert.equal(flussSpalte(a(1, { faellig: '2026-12-01' }), HEUTE), 'heute');
  assert.equal(flussSpalte(a(1, { fokus: HEUTE }), HEUTE), 'heute');
  assert.equal(flussSpalte(a(1, { status: 'wartet', faellig: HEUTE }), HEUTE), 'wartet');
  assert.equal(flussSpalte(a(1, { status: 'erledigt', erledigt_at: '2026-12-10T08:00:00Z' }), HEUTE), 'erledigt');
  assert.equal(flussSpalte(a(1, { status: 'erledigt', erledigt_at: '2026-11-10T08:00:00Z' }), HEUTE), null);
  assert.equal(flussSpalte(a(1, { status: 'verworfen' }), HEUTE), null);
});

test('Gruppieren nach Rolle (Reihenfolge der Rollen) und Person (ohne zuletzt)', () => {
  const rollen = [
    { code: 'S', name: 'S', kurz: 'Security', farbe: '#000', beziehung: [] },
    { code: 'K', name: 'K', kurz: 'Kaufm.', farbe: '#000', beziehung: [] },
  ];
  const L = [a(1), a(2, { rolle: 'S' }), a(3, { person_id: 9, personen: [9] }), a(4, { person_id: 9, personen: [9] })];
  assert.deepEqual(gruppiere(L, 'rolle', { rollen, personen: [] }).map((g) => [g.schluessel, g.ids.length]), [['S', 1], ['K', 3]]);
  const p = gruppiere(L, 'person', { rollen, personen: [{ id: 9, name: 'Max' }] });
  assert.deepEqual(p.map((g) => g.label), ['Max', 'Ohne Person']);
});

test('pruefeFilter lehnt Falsches ab und lässt Unbekanntes weg', () => {
  assert.deepEqual(pruefeFilter({ rollen: ['K'], faellig: 'woche', foo: 1 }), { rollen: ['K'], faellig: 'woche' });
  assert.throws(() => pruefeFilter({ rollen: ['kk'] }), /rollen/);
  assert.throws(() => pruefeFilter({ faellig: 'gestern' }), /faellig/);
  assert.throws(() => pruefeFilter([]), /Objekt/);
});
