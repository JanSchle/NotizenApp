// „bis jf“, „bis Weekly“ (Fälligkeit zum nächsten Regeltermin) und die übliche Nachhakfrist je Person.
// Nur erfundene Namen.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parseErfassung, type TerminLite } from '../shared/parse.ts';
import { nachhakDatum, nachhakKnopfText, nachhakTage, pruefeNachhakTage, STANDARD_NACHHAK_TAGE } from '../shared/nachhakfrist.ts';
import { nachhakDatum as sichtenNachhakDatum } from '../shared/sichten.ts';
import type { Person } from '../shared/types.ts';

// Freitag, 18.12.2026
const FR = '2026-12-18';

const P: Person[] = [
  { id: 1, name: 'Max Muster', kuerzel: 'MM', bereich: '', beziehung: 'mitarbeiter', aktiv: true, nachhak_tage: 5 },
  { id: 2, name: 'Martina Muster', kuerzel: '', bereich: '', beziehung: 'chef', aktiv: true },
  { id: 3, name: 'Weekly Führung', kuerzel: 'WF', bereich: '', beziehung: 'sonstige', aktiv: true, mitglieder: [1, 2] },
  { id: 4, name: 'Moritz Muster', kuerzel: '', bereich: '', beziehung: 'kollege', aktiv: true },
];

// Jour fixe mit Max donnerstags 9:30; Weekly mittwochs 13:00, am 23.12. fällt es aus;
// Teamrunde (nur Titel) dienstags, in der Woche ab 21.12. auf Montag verschoben
const T: TerminLite[] = [
  { id: 10, titel: '', person_id: 1, regel: { wochentag: 4, uhrzeit: '09:30' }, aktiv: true },
  { id: 11, titel: '', person_id: 3, regel: { wochentag: 3, uhrzeit: '13:00', abweichungen: { '2026-12-21': { ausfall: true } } }, aktiv: true },
  { id: 12, titel: 'Teamrunde', person_id: null, regel: { wochentag: 2, uhrzeit: '10:00', abweichungen: { '2026-12-21': { datum: '2026-12-21' } } }, aktiv: true },
  { id: 13, titel: 'Alter Termin', person_id: 4, regel: { wochentag: 1, uhrzeit: '08:00' }, aktiv: false },
];

const parse = (s: string, basis = FR, termine: TerminLite[] | null = T) => parseErfassung(s, P, basis, undefined, termine ? { termine } : {});

test('bis jf: nächster Jour fixe mit der Hauptperson bzw. der delegierten Person', () => {
  const d = parse('S >Max Bericht prüfen bis jf');
  assert.equal(d.titel, 'Bericht prüfen');
  assert.equal(d.faellig, '2026-12-24');
  assert.equal(d.nachhaken, '2026-12-24', 'delegiert: der Jour fixe ist der Nachhak-Termin');
  assert.deepEqual(d.terminFrist, { wort: 'jf', name: 'Max Muster', termin_id: 10, datum: '2026-12-24' });
  assert.equal(parse('@Max Budget bis zum nächsten JF').faellig, '2026-12-24');
  assert.equal(parse('+Max Budget bis 1:1').faellig, '2026-12-24');
  assert.equal(parse('@Max Budget bis zum Jour fixe').faellig, '2026-12-24', 'zwei Wörter');
  // am Tag des Termins zählt der nächste
  assert.equal(parse('@Max Budget bis jf', '2026-12-24').faellig, '2026-12-31');
  // Hauptperson ohne Termin, delegierte Person mit: Termin der delegierten
  assert.equal(parse('@Martina >Max Unterlagen bis jf').faellig, '2026-12-24');
});

test('bis weekly / bis <Runde>: Ausfall- und verschobene Wochen zählen', () => {
  const w = parse('C Lagebild bis weekly');
  assert.equal(w.faellig, '2026-12-30', '23.12. fällt aus');
  assert.equal(w.terminFrist?.name, 'Weekly Führung');
  assert.equal(parse('C Lagebild bis WF').faellig, '2026-12-30', 'Kürzel der Runde');
  assert.equal(parse('C Lagebild bis teamrunde').faellig, '2026-12-21', 'diese Woche auf Montag verschoben');
  assert.equal(parse('C Lagebild bis teamrunde', '2026-12-21').faellig, '2026-12-29', 'danach wieder dienstags');
});

test('bis termin: auch eine Runde, in der die Person Mitglied ist', () => {
  const t = parse('@Martina Folien bis termin');
  assert.equal(t.faellig, '2026-12-30');
  assert.equal(t.terminFrist?.termin_id, 11);
});

test('ohne passenden Termin: Hinweis und keine Fälligkeit (nicht raten)', () => {
  const a = parse('@Martina Budget bis jf');
  assert.equal(a.faellig, null);
  assert.equal(a.titel, 'Budget');
  assert.match(a.terminFrist!.hinweis!, /Kein Regeltermin mit Martina Muster/);
  const b = parse('S Budget bis jf');
  assert.equal(b.faellig, null);
  assert.match(b.terminFrist!.hinweis!, /keine Person angegeben/);
  const c = parse('@Moritz Budget bis jf');
  assert.equal(c.faellig, null, 'inaktiver Termin zählt nicht');
  const d = parse('>Zoe Budget bis jf');
  assert.match(d.terminFrist!.hinweis!, /Zoe hat noch keinen Regeltermin/);
  assert.equal(d.nachhaken, '2026-12-23', 'ohne Termin: Standardfrist für die unbekannte Person');
  const e = parse('S Bericht bis weekly', FR, []);
  assert.equal(e.faellig, null);
  assert.match(e.terminFrist!.hinweis!, /Kein Regeltermin „weekly“/);
  // ein Termin, der dauerhaft ausfällt
  const aus: TerminLite[] = [{ id: 20, titel: 'Weekly', person_id: null, regel: { wochentag: 3, uhrzeit: '13:00', alle: 2, ab: '2026-12-14', abweichungen: {} }, aktiv: true }];
  const f = parseErfassung('S Bericht bis weekly', P, FR, undefined, {
    termine: [{ ...aus[0], regel: { ...aus[0].regel, abweichungen: Object.fromEntries(Array.from({ length: 30 }, (_, i) => [isoMontag(i), { ausfall: true }])) } }],
  });
  assert.equal(f.faellig, null);
  assert.match(f.terminFrist!.hinweis!, /fällt in den nächsten Wochen aus/);
});

function isoMontag(woche: number): string {
  const d = new Date(2026, 11, 14 + woche * 7);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

test('bleibt Text: ohne „bis“, ohne Termine im Kontext, Name einer einzelnen Person', () => {
  assert.equal(parse('S Weekly vorbereiten').titel, 'Weekly vorbereiten');
  assert.equal(parse('S Weekly vorbereiten').faellig, null);
  assert.equal(parse('S Warten bis Max zurück ist').titel, 'Warten bis Max zurück ist');
  const ohne = parse('S >Max Bericht bis jf', FR, null);
  assert.equal(ohne.titel, 'Bericht bis jf', 'ohne Termine im Kontext wie bisher');
  assert.equal(ohne.terminFrist, undefined);
  // ein späteres Datum gewinnt
  assert.equal(parse('@Max Bericht bis jf bis 8.1.').faellig, '2027-01-08');
  assert.equal(parse('@Max Bericht bis 8.1. bis jf').faellig, '2026-12-24');
});

test('nachhakDatum: Werktage, Wochenende, Standard bei null', () => {
  assert.equal(STANDARD_NACHHAK_TAGE, 3);
  assert.equal(nachhakDatum(null, FR), '2026-12-23', 'Fr + 3 WT = Mi');
  assert.equal(nachhakDatum({ nachhak_tage: null }, FR), '2026-12-23');
  assert.equal(nachhakDatum({}, FR), '2026-12-23');
  assert.equal(nachhakDatum({ nachhak_tage: 5 }, FR), '2026-12-25', 'Fr + 5 WT = Fr (Feiertage zählen nicht)');
  assert.equal(nachhakDatum({ nachhak_tage: 1 }, '2026-12-19'), '2026-12-21', 'Sa + 1 WT = Mo');
  assert.equal(nachhakDatum({ nachhak_tage: 1 }, '2026-12-20'), '2026-12-21', 'So + 1 WT = Mo');
  assert.equal(nachhakDatum({ nachhak_tage: 10 }, FR), '2027-01-01');
  assert.equal(nachhakDatum({ nachhak_tage: 0 }, FR), '2026-12-23', 'ungültig: Standard');
  assert.equal(nachhakDatum({ nachhak_tage: 61 }, FR), '2026-12-23');
  assert.equal(nachhakTage({ nachhak_tage: 7 }), 7);
  assert.equal(nachhakKnopfText({ nachhak_tage: 5 }), '+5 WT');
  assert.equal(nachhakKnopfText(undefined), '+3 WT');
  assert.equal(sichtenNachhakDatum(FR, 5), '2026-12-25', 'Sichten nutzt dieselbe Rechnung');
  assert.equal(pruefeNachhakTage(null), null);
  assert.equal(pruefeNachhakTage(''), null);
  assert.equal(pruefeNachhakTage('5'), 5);
  assert.throws(() => pruefeNachhakTage(0));
  assert.throws(() => pruefeNachhakTage(2.5));
  assert.throws(() => pruefeNachhakTage('x'));
});

test('Kurzschrift >Name ohne Datum: Frist der Person', () => {
  assert.equal(parse('S >Max Angebot nachfassen').nachhaken, '2026-12-25');
  assert.equal(parse('S >Martina Angebot nachfassen').nachhaken, '2026-12-23');
  assert.equal(parse('S >Max Angebot nachfassen bis mo').nachhaken, '2026-12-21', 'Datum gewinnt');
});
