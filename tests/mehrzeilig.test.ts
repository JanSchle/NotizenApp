// Mehrere Zeilen auf einmal in der Schnellerfassung (shared/mehrzeilig.ts). Nur erfundene Namen.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { ohneAufzaehlung, ordneEbenen, zerlegeZeilen } from '../shared/mehrzeilig.ts';

const kurz = (text: string) => zerlegeZeilen(text).map((z) => [z.text, z.ebene]);

test('leere Zeilen fallen weg, Quelle zeigt auf die Originalzeile', () => {
  const z = zerlegeZeilen('S Bericht prüfen\n\n   \r\nK >Martina Angebot nachfassen\r\n');
  assert.deepEqual(z, [
    { text: 'S Bericht prüfen', ebene: 0, quelle: 0 },
    { text: 'K >Martina Angebot nachfassen', ebene: 0, quelle: 3 },
  ]);
});

test('Aufzählungszeichen, Nummern und Kästchen werden entfernt', () => {
  assert.deepEqual(kurz('- Erstes\n• Zweites\n1. Drittes\n2) Viertes\n[ ] Fünftes\n- [x] Sechstes\n– Siebtes'), [
    ['Erstes', 0],
    ['Zweites', 0],
    ['Drittes', 0],
    ['Viertes', 0],
    ['Fünftes', 0],
    ['Sechstes', 0],
    ['Siebtes', 0],
  ]);
  assert.equal(ohneAufzaehlung('* Top drei'), '* Top drei', '„*“ ist Kurzschrift (Top 3) und bleibt');
  assert.equal(ohneAufzaehlung('15.1. Bericht'), '15.1. Bericht', 'Datum ist keine Nummer');
  assert.equal(ohneAufzaehlung('->Max Angebot'), '->Max Angebot', 'Delegation bleibt');
  assert.equal(ohneAufzaehlung('-'), '-');
  assert.deepEqual(kurz('- \nText'), [['Text', 0]], 'nur ein Aufzählungszeichen: Zeile fällt weg');
});

test('Einrückung macht Unteraufgaben, höchstens drei Ebenen', () => {
  assert.deepEqual(kurz('Workshop vorbereiten\n  Raum buchen\n    Beamer prüfen\n      Kabel suchen\n  Agenda\nBudget'), [
    ['Workshop vorbereiten', 0],
    ['Raum buchen', 1],
    ['Beamer prüfen', 2],
    ['Kabel suchen', 2], // tiefer geht nicht
    ['Agenda', 1],
    ['Budget', 0],
  ]);
  assert.deepEqual(kurz('Eltern\n\tKind mit Tab'), [['Eltern', 0], ['Kind mit Tab', 1]]);
  assert.deepEqual(kurz('Eltern\n Ein Leerzeichen'), [['Eltern', 0], ['Ein Leerzeichen', 0]], 'ein Leerzeichen ist noch keine Einrückung');
  assert.deepEqual(kurz('- Eltern\n  - Kind\n- Nächste'), [['Eltern', 0], ['Kind', 1], ['Nächste', 0]]);
  // gemeinsamer Einzug zählt nicht
  assert.deepEqual(kurz('    A\n      B\n    C'), [['A', 0], ['B', 1], ['C', 0]]);
});

test('„↳“ macht die Zeile zur Unteraufgabe der letzten Zeile ohne Pfeil', () => {
  assert.deepEqual(kurz('Umzug planen\n↳ Kisten bestellen\n↳Helfer fragen\nNächstes'), [
    ['Umzug planen', 0],
    ['Kisten bestellen', 1],
    ['Helfer fragen', 1],
    ['Nächstes', 0],
  ]);
  assert.deepEqual(kurz('A\n  B\n  ↳ C'), [['A', 0], ['B', 1], ['C', 2]]);
  assert.deepEqual(kurz('↳ Ohne Eltern'), [['Ohne Eltern', 0]]);
});

test('ordneEbenen: Sprünge glätten, Eltern finden', () => {
  assert.deepEqual(ordneEbenen([0, 1, 2, 1, 0]), [
    { ebene: 0, eltern: null },
    { ebene: 1, eltern: 0 },
    { ebene: 2, eltern: 1 },
    { ebene: 1, eltern: 0 },
    { ebene: 0, eltern: null },
  ]);
  assert.deepEqual(ordneEbenen([1, 3, 5]), [
    { ebene: 0, eltern: null },
    { ebene: 1, eltern: 0 },
    { ebene: 2, eltern: 1 },
  ], 'erste Zeile immer oben, höchstens eine Ebene tiefer, höchstens drei Ebenen');
  assert.deepEqual(ordneEbenen([0, 2]).map((x) => x.ebene), [0, 1], 'nach Entfernen einer Zeile');
  assert.deepEqual(ordneEbenen([0, -1, 1.5]).map((x) => x.ebene), [0, 0, 0]);
});
