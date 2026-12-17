import { test } from 'node:test';
import assert from 'node:assert/strict';
import { regelAm } from '../web/src/kalender-daten.ts';
import type { Termin } from '../shared/types.ts';

const termin = (id: number, x: Partial<Termin> = {}): Termin => ({
  id,
  titel: '',
  person_id: null,
  regel: { wochentag: 3, uhrzeit: '13:00' },
  aktiv: true,
  ausgeblendet_am: null,
  ...x,
});
const personen = [{ id: 10, mitglieder: [1, 2] }, { id: 1 }, { id: 2 }, { id: 5 }];

test('Kalender: Regeltermine erscheinen am Regeltag, verschoben und ausgefallen je Woche', () => {
  const weekly = termin(1, {
    person_id: 10,
    regel: {
      wochentag: 3,
      uhrzeit: '13:00',
      abweichungen: { '2026-12-21': { datum: '2026-12-22', uhrzeit: '10:00' }, '2026-12-28': { ausfall: true } },
    },
  });
  // Mi 16.12.: Regeltag
  assert.deepEqual(regelAm([weekly], personen, '2026-12-16').map((r) => [r.uhrzeit, r.abweichend]), [['13:00', false]]);
  // Woche ab 21.12.: auf Di 22.12. 10:00 verschoben, Mi 23.12. leer
  assert.deepEqual(regelAm([weekly], personen, '2026-12-22').map((r) => [r.uhrzeit, r.abweichend]), [['10:00', true]]);
  assert.equal(regelAm([weekly], personen, '2026-12-23').length, 0);
  // Woche ab 28.12.: fällt aus
  assert.equal(regelAm([weekly], personen, '2026-12-30').length, 0);
  // anderer Tag
  assert.equal(regelAm([weekly], personen, '2026-12-17').length, 0);
});

test('Kalender: pausierte Termine fehlen, alle 2 Wochen, sortiert nach Uhrzeit', () => {
  const pausiert = termin(1, { aktiv: false });
  const zweiwoechig = termin(2, { regel: { wochentag: 3, uhrzeit: '09:00', alle: 2, ab: '2026-12-14' } });
  const frueh = termin(3, { regel: { wochentag: 3, uhrzeit: '08:00' } });
  assert.deepEqual(regelAm([pausiert, zweiwoechig, frueh], personen, '2026-12-16').map((r) => r.termin.id), [3, 2]);
  assert.deepEqual(regelAm([pausiert, zweiwoechig, frueh], personen, '2026-12-23').map((r) => r.termin.id), [3]);
});

test('Kalender: Personenfilter zeigt eigene Termine und Runden, in denen die Person Mitglied ist', () => {
  const weekly = termin(1, { person_id: 10 });
  const einsZuEins = termin(2, { person_id: 5 });
  const ohne = termin(3);
  const ids = (p: number | null) => regelAm([weekly, einsZuEins, ohne], personen, '2026-12-16', p).map((r) => r.termin.id).sort();
  assert.deepEqual(ids(null), [1, 2, 3]);
  assert.deepEqual(ids(1), [1]);
  assert.deepEqual(ids(5), [2]);
});
