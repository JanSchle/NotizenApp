// Hinweis auf Doppeltes: Normalisierung, Ähnlichkeit, Auswahl der Vergleichsaufgaben, Anzeige.
// Nur erfundene Namen.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { aehnlichKompakt, aehnlichkeit, aehnlichText, findeAehnliche, titelWoerter, type DublettenAufgabe } from '../shared/dubletten.ts';

const HEUTE = '2026-12-18';
const w = (a: string, b: string) => aehnlichkeit(titelWoerter(a), titelWoerter(b));

let id = 0;
const aufgabe = (titel: string, x: Partial<DublettenAufgabe> = {}): DublettenAufgabe => ({
  id: ++id,
  titel,
  status: 'offen',
  faellig: null,
  erledigt_at: null,
  vertraulich: false,
  personen: [],
  wartet_auf_id: null,
  ...x,
});

test('Normalisierung: Groß/klein, Akzente, Satzzeichen, Füllwörter, Kurzschrift, Datumswörter', () => {
  assert.deepEqual(titelWoerter('Review der Firewall für Kunde X'), ['review', 'firewall', 'kunde']);
  assert.deepEqual(titelWoerter('S >Max IR-Playbook aktualisieren bis kw2 ! #audit'), ['ir', 'playbook', 'aktualisier']);
  assert.deepEqual(titelWoerter('Prüfung Übergabe'), ['prufung', 'ubergab']);
  assert.deepEqual(titelWoerter('Klären: Budget'), ['budget']);
  assert.deepEqual(titelWoerter('der die das und'), []);
});

test('Ähnlichkeit an deutschen Beispielen', () => {
  assert.equal(w('Angebot Pentest nachfassen', 'Pentest-Angebot nachfassen'), 1, 'Reihenfolge und Bindestrich egal');
  assert.equal(w('Firewall-Review Kunde X', 'Review der Firewall für Kunde X'), 1, 'Füllwörter fallen weg');
  assert.equal(w('Berichts prüfen', 'Bericht prüfen'), 1, 'leichte Stammform');
  assert.ok(w('Weiterbildung für Max planen', 'Weiterbildung Max Muster planen und abstimmen') >= 0.8, 'ganz enthalten mit 3 Wörtern');
  assert.equal(w('Budget 2027 besprechen', 'Budget 2026 besprechen'), 0.5, 'unter der Schwelle');
  assert.ok(w('Bericht prüfen', 'Rechnung prüfen') < 0.6);
  assert.equal(w('Zahnarzt anrufen', 'Steuererklärung abgeben'), 0);
  assert.equal(w('', 'Bericht'), 0);
});

test('findeAehnliche: offen, wartet und kürzlich erledigt; verworfen und alte nicht', () => {
  id = 0;
  const liste = [
    aufgabe('Pentest-Angebot nachfassen', { status: 'wartet', wartet_auf_id: 1, faellig: '2026-12-18' }),
    aufgabe('Angebot Pentest nachfassen', { status: 'verworfen' }),
    aufgabe('Angebot Pentest nachfassen', { status: 'erledigt', erledigt_at: '2026-12-15T10:00:00.000Z' }),
    aufgabe('Angebot Pentest nachfassen', { status: 'erledigt', erledigt_at: '2026-11-01T10:00:00.000Z' }),
    aufgabe('Zahnarzt anrufen'),
  ];
  const r = findeAehnliche({ titel: 'Angebot Pentest nachfassen' }, liste, { heute: HEUTE });
  assert.deepEqual(
    r.map((x) => [x.aufgabe.id, x.erledigt]),
    [
      [3, true],
      [1, false],
    ],
  );
  assert.equal(findeAehnliche({ titel: 'Angebot Pentest nachfassen' }, liste, { heute: HEUTE, ohne: [1, 3] }).length, 0);
  assert.equal(findeAehnliche({ titel: '' }, liste, { heute: HEUTE }).length, 0);
});

test('gleiche Person hebt knapp Unähnliches über die Schwelle', () => {
  id = 0;
  const liste = [aufgabe('Budget 2026 besprechen', { personen: [2] })];
  assert.equal(findeAehnliche({ titel: 'Budget 2027 besprechen' }, liste, { heute: HEUTE }).length, 0);
  const r = findeAehnliche({ titel: 'Budget 2027 besprechen', personen: [2, null] }, liste, { heute: HEUTE });
  assert.equal(r.length, 1);
  assert.equal(r[0].gleichePerson, true);
  // auch über die delegierte Person
  const d = [aufgabe('Budget 2026 besprechen', { status: 'wartet', wartet_auf_id: 5 })];
  assert.equal(findeAehnliche({ titel: 'Budget 2027 besprechen', personen: [5] }, d, { heute: HEUTE }).length, 1);
});

test('vertrauliche: verglichen, Titel nur mit sichtbaren vertraulichen Inhalten; verdeckte übersprungen', () => {
  id = 0;
  const geheim = aufgabe('Gehaltsgespräch Max vorbereiten', { vertraulich: true, personen: [1], faellig: '2026-12-22' });
  const verdeckt = aufgabe('Vertraulich', { vertraulich: true, verdeckt: true });
  const [x] = findeAehnliche({ titel: 'Gehaltsgespräch mit Max vorbereiten' }, [geheim, verdeckt], { heute: HEUTE });
  assert.equal(x.aufgabe.id, geheim.id);
  const name = (pid: number) => (pid === 1 ? 'Max Muster' : undefined);
  assert.equal(aehnlichText(x, { heute: HEUTE, zeigeVertraulich: false, personName: name }), 'eine vertrauliche Aufgabe (offen)');
  assert.equal(aehnlichText(x, { heute: HEUTE, zeigeVertraulich: true, personName: name }), 'Gehaltsgespräch Max vorbereiten (offen, Max Muster, fällig Di 22. Dez)');
  assert.deepEqual(aehnlichKompakt(x, false), { id: geheim.id, titel: 'eine vertrauliche Aufgabe', status: 'offen', verdeckt: true, aehnlichkeit: 100 });
  assert.equal(findeAehnliche({ titel: 'Vertraulich' }, [verdeckt], { heute: HEUTE }).length, 0);
});

test('Anzeige: wartet bei Person, erledigt vor n Tagen', () => {
  id = 0;
  const liste = [
    aufgabe('Lagebild SOC', { status: 'wartet', wartet_auf_id: 2, faellig: '2026-12-18' }),
    aufgabe('Lagebild SOC', { status: 'erledigt', erledigt_at: '2026-12-17T08:00:00.000Z' }),
    aufgabe('Lagebild SOC', { status: 'erledigt', erledigt_at: '2026-12-13T08:00:00.000Z' }),
  ];
  const name = (pid: number) => (pid === 2 ? 'Martina Muster' : undefined);
  const texte = findeAehnliche({ titel: 'Lagebild SOC' }, liste, { heute: HEUTE }).map((x) => aehnlichText(x, { heute: HEUTE, zeigeVertraulich: false, personName: name }));
  assert.deepEqual(texte.sort(), ['Lagebild SOC (erledigt vor 5 Tagen)', 'Lagebild SOC (gestern erledigt)', 'Lagebild SOC (wartet, bei Martina Muster, fällig heute)']);
});
