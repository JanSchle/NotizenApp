import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parseErfassung, personenDerErfassung } from '../shared/parse.ts';
import { erkenneDatum, plusWerktage, kalenderwoche } from '../shared/dates.ts';
import type { Person } from '../shared/types.ts';

// Basis: Samstag, 12.12.2026
const BASIS = '2026-12-12';
const P: Person[] = [
  { id: 1, name: 'Anna Beispiel', kuerzel: 'AB', bereich: 'Team A', beziehung: 'mitarbeiter', aktiv: true },
  { id: 2, name: 'Bernd', kuerzel: '', bereich: '', beziehung: 'chef', aktiv: true },
  { id: 3, name: 'Carla', kuerzel: '', bereich: 'Vertrieb', beziehung: 'kollege', aktiv: true },
  { id: 4, name: 'Carlo', kuerzel: '', bereich: '', beziehung: 'kunde', aktiv: true },
];

test('Datumswörter', () => {
  assert.equal(erkenneDatum('heute', BASIS), '2026-12-12');
  assert.equal(erkenneDatum('morgen', BASIS), '2026-12-13');
  assert.equal(erkenneDatum('mo', BASIS), '2026-12-14');
  assert.equal(erkenneDatum('Freitag', BASIS), '2026-12-18');
  assert.equal(erkenneDatum('sa', BASIS), '2026-12-19', 'gleicher Wochentag = nächste Woche');
  assert.equal(erkenneDatum('15.1.', BASIS), '2027-01-15', 'ohne Jahr in der Vergangenheit = nächstes Jahr');
  assert.equal(erkenneDatum('20.12.', BASIS), '2026-12-20');
  assert.equal(erkenneDatum('1.12.', BASIS), '2026-12-01', 'kurz zurückliegend bleibt im Jahr');
  assert.equal(erkenneDatum('3.2.27', BASIS), '2027-02-03');
  assert.equal(erkenneDatum('31.2.', BASIS), null);
  assert.equal(erkenneDatum('+3', BASIS), '2026-12-15');
  assert.equal(erkenneDatum('+2w', BASIS), '2026-12-26');
  assert.equal(erkenneDatum('kw3', BASIS), '2027-01-22');
  assert.equal(erkenneDatum('Budget', BASIS), null);
  assert.equal(erkenneDatum('2027', BASIS), null);
});

test('Werktage und KW', () => {
  assert.equal(plusWerktage('2026-12-11', 3), '2026-12-16'); // Fr + 3 WT = Mi
  assert.equal(kalenderwoche('2026-12-12'), 50);
  assert.equal(kalenderwoche('2027-01-01'), 53);
});

test('Rolle, Priorität, Datum, Tags', () => {
  const e = parseErfassung('S Firewall-Review Kunde X !! bis fr #audit #Q1', P, BASIS);
  assert.equal(e.rolle, 'S');
  assert.equal(e.rolleGeschaetzt, false);
  assert.equal(e.prio, 2);
  assert.equal(e.faellig, '2026-12-18');
  assert.deepEqual(e.tags, ['audit', 'q1']);
  assert.equal(e.titel, 'Firewall-Review Kunde X');
});

test('Rolle mit Doppelpunkt, einfacher Text ohne Rolle', () => {
  assert.equal(parseErfassung('K: Forecast', P, BASIS).rolle, 'K');
  const e = parseErfassung('Steuererklärung machen', P, BASIS);
  assert.equal(e.rolle, null);
  assert.equal(e.titel, 'Steuererklärung machen');
});

test('Delegation setzt Nachhaken (+3 Werktage ohne Datum)', () => {
  const e = parseErfassung('S >anna Pentest-Bericht prüfen', P, BASIS);
  assert.deepEqual(e.wartetAuf, { roh: 'anna', id: 1 });
  assert.equal(e.nachhaken, '2026-12-16');
  assert.equal(e.faellig, null);
  const f = parseErfassung('K →Carla Angebot nachfassen morgen', P, BASIS);
  assert.equal(f.wartetAuf?.id, 3);
  assert.equal(f.nachhaken, '2026-12-13');
});

test('Thema für Agenda, Rolle wird aus Beziehung geschätzt', () => {
  const e = parseErfassung('+Bernd Budget 2027 besprechen', P, BASIS);
  assert.equal(e.thema?.id, 2);
  assert.equal(e.rolle, 'C');
  assert.equal(e.rolleGeschaetzt, true);
  assert.equal(e.titel, 'Budget 2027 besprechen');
  assert.equal(parseErfassung('+AB Weiterbildung', P, BASIS).rolle, 'P');
});

test('Personen: Kürzel, Vorname, mehrdeutig, unbekannt', () => {
  assert.equal(parseErfassung('@ab x', P, BASIS).bezug?.id, 1);
  assert.equal(parseErfassung('@Carl x', P, BASIS).bezug?.id, null, 'Carla/Carlo mehrdeutig');
  assert.deepEqual(parseErfassung('>Zoe x', P, BASIS).wartetAuf, { roh: 'Zoe', id: null });
});

test('Fokus und einzelnes Ausrufezeichen', () => {
  const e = parseErfassung('X Zahnarzt anrufen ! *', P, BASIS);
  assert.equal(e.prio, 1);
  assert.equal(e.fokus, true);
  assert.equal(e.titel, 'Zahnarzt anrufen');
});

test('mehrere Personen: @, + und weitere >', () => {
  const e = parseErfassung('S +ab @Carla @ab >Carla >ab Review', P, BASIS);
  assert.equal(e.thema?.id, 1);
  assert.equal(e.bezug?.roh, 'Carla');
  assert.equal(e.betrifft.length, 2);
  assert.equal(e.wartetAuf?.roh, 'Carla');
  assert.equal(e.weitereDelegiert.length, 1);
  const ids = personenDerErfassung(e).map((r) => r.id ?? r.roh);
  assert.equal(ids[0], 1, 'Themen-Person zuerst');
  assert.equal(new Set(ids).size, ids.length, 'keine Doppelten');
});
