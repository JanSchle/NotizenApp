// Vorschläge beim Tippen in der Schnellerfassung (shared/vorschlaege.ts). Nur erfundene Namen.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import type { Person } from '../shared/types.ts';
import { parseErfassung } from '../shared/parse.ts';
import {
  einfuegeForm,
  ersetzeToken,
  falte,
  personenVorschlaege,
  tagVorschlaege,
  tokenAmCursor,
  vorschlaegeFuer,
} from '../shared/vorschlaege.ts';

const person = (id: number, name: string, extra: Partial<Person> = {}): Person => ({
  id,
  name,
  kuerzel: '',
  bereich: '',
  beziehung: 'mitarbeiter',
  aktiv: true,
  ...extra,
});

const personen: Person[] = [
  person(1, 'Martina Muster', { kuerzel: 'MM', bereich: 'Netzwerk' }),
  person(2, 'Max Beispiel', { kuerzel: 'MB' }),
  person(3, 'Max Probe'), // gleicher Vorname, kein Kürzel
  person(4, 'Zoë Ébert', { kuerzel: 'ZE', bereich: 'Einkauf' }),
  person(5, 'Weekly', { mitglieder: [1, 2] }),
  person(6, 'Mila Alt', { aktiv: false }),
  person(7, 'Jürgen Lange-Bauer', { kuerzel: 'JLB' }),
];

const namen = (v: { titel: string }[]) => v.map((x) => x.titel);

test('tokenAmCursor: Präfixe, Datum und Wortgrenzen', () => {
  assert.deepEqual(tokenAmCursor('S >Ma', 5), { art: 'person', praefix: '>', suche: 'Ma', anfang: 2, ende: 5 });
  assert.equal(tokenAmCursor('S ->Ma', 6)?.praefix, '->');
  assert.equal(tokenAmCursor('S →Ma', 5)?.praefix, '→');
  assert.equal(tokenAmCursor('@Mi Bericht', 3)?.suche, 'Mi');
  assert.equal(tokenAmCursor('@Mi Bericht', 3)?.ende, 3);
  assert.equal(tokenAmCursor('Bericht +We', 11)?.praefix, '+');
  assert.equal(tokenAmCursor('Bericht +', 9)?.suche, '', '„+“ allein schlägt schon vor');
  assert.equal(tokenAmCursor('Bericht +3', 10), null, '+3 ist ein Datum');
  assert.equal(tokenAmCursor('Bericht +2w', 11), null);
  assert.deepEqual(tokenAmCursor('x #au', 5), { art: 'tag', praefix: '#', suche: 'au', anfang: 2, ende: 5 });
  assert.equal(tokenAmCursor('mail@firma.de', 13), null, 'E-Mail-Adresse ist kein Token');
  assert.equal(tokenAmCursor('S >Ma ', 6), null, 'nach dem Leerzeichen keine Liste');
  // Cursor mitten im Wort: Suche bis zum Cursor, ersetzt wird das ganze Wort
  assert.deepEqual(tokenAmCursor('>Martina x', 3), { art: 'person', praefix: '>', suche: 'Ma', anfang: 0, ende: 8 });
  // mehrzeilig: Wort in der zweiten Zeile
  assert.equal(tokenAmCursor('Erste\n@Zo', 9)?.anfang, 6);
});

test('Personen: Präfix, Vorname, Nachname, Kürzel, Akzente', () => {
  assert.deepEqual(namen(personenVorschlaege('Ma', personen)), ['Martina Muster', 'Max Beispiel', 'Max Probe']);
  assert.deepEqual(namen(personenVorschlaege('mus', personen)), ['Martina Muster'], 'Nachname');
  assert.deepEqual(namen(personenVorschlaege('mm', personen)), ['Martina Muster'], 'Kürzel genau');
  assert.deepEqual(namen(personenVorschlaege('zoe', personen)), ['Zoë Ébert'], 'ohne Akzent getippt');
  assert.deepEqual(namen(personenVorschlaege('eb', personen)), ['Zoë Ébert'], 'Akzent am Nachnamen');
  assert.deepEqual(namen(personenVorschlaege('bau', personen)), ['Jürgen Lange-Bauer'], 'Doppelname');
  assert.deepEqual(namen(personenVorschlaege('jurg', personen)), ['Jürgen Lange-Bauer'], 'Umlaut ohne Punkte');
  assert.equal(falte('Straße Ö'), 'strasse o');
});

test('Personen: genau getroffen zuerst, dann nach Häufigkeit; inaktive nie', () => {
  // „mb“: Kürzel genau (Max Beispiel) vor allem anderen
  assert.equal(personenVorschlaege('mb', personen)[0].titel, 'Max Beispiel');
  const h = new Map([[3, 5], [2, 1]]);
  assert.deepEqual(namen(personenVorschlaege('max', personen, { haeufigkeit: h })), ['Max Probe', 'Max Beispiel'], 'häufiger genutzt zuerst');
  assert.deepEqual(namen(personenVorschlaege('mi', personen)), [], 'inaktive Mila fehlt');
  assert.equal(personenVorschlaege('', personen).length, 6, 'ohne Suche alle aktiven');
  assert.equal(personenVorschlaege('', personen, { max: 3 }).length, 3);
});

test('Runden sind markiert', () => {
  const [w] = personenVorschlaege('wee', personen);
  assert.equal(w.titel, 'Weekly');
  assert.equal(w.runde, true);
  assert.match(w.zusatz, /Runde, 2 Personen/);
  assert.equal(w.einfuegen, 'Weekly');
});

test('Einfügeform: was der Parser sicher auf dieselbe Person auflöst', () => {
  const nach = (id: number, praefix = '@') => einfuegeForm(personen.find((p) => p.id === id)!, personen, praefix);
  assert.deepEqual(nach(1), { text: 'MM', eindeutig: true }, 'Name mit Leerzeichen → Kürzel');
  assert.deepEqual(nach(5), { text: 'Weekly', eindeutig: true }, 'Name ohne Leerzeichen');
  assert.deepEqual(nach(2), { text: 'MB', eindeutig: true }, 'gleicher Vorname → Kürzel');
  assert.equal(nach(3).eindeutig, false, 'gleicher Vorname ohne Kürzel ist mehrdeutig');
  // „+“ verlangt ein Wort aus Buchstaben ohne Akzente wie é: ZE geht
  assert.deepEqual(nach(4, '+'), { text: 'ZE', eindeutig: true });
  const ohneKuerzel = [person(10, 'Zoë Ébert'), person(11, 'Nina Neu')];
  assert.deepEqual(einfuegeForm(ohneKuerzel[0], ohneKuerzel, '@'), { text: 'Zoë', eindeutig: true });
  assert.equal(einfuegeForm(ohneKuerzel[0], ohneKuerzel, '+').eindeutig, false, '+Zoë liest der Parser nicht als Thema');
  // Gegenprobe mit dem Parser
  for (const v of personenVorschlaege('', personen)) {
    if (v.mehrdeutig) continue;
    const id = Number(v.schluessel.slice(1));
    const p = parseErfassung(`S Bericht @${v.einfuegen} +${v.einfuegen} >${v.einfuegen}`, personen, '2026-12-18');
    assert.equal(p.bezug?.id, id, `@${v.einfuegen}`);
    assert.equal(p.wartetAuf?.id, id, `>${v.einfuegen}`);
    if (!/^[A-Za-zÄÖÜäöüß]/.test(v.einfuegen)) continue;
    assert.equal(p.thema?.id, id, `+${v.einfuegen}`);
  }
  assert.ok(personenVorschlaege('max', personen).some((v) => v.mehrdeutig), 'Max Probe ist als mehrdeutig markiert');
});

test('Schlagwörter: vorhandene, meistgenutzte zuerst', () => {
  const aufgaben = [{ tags: ['audit', 'budget'] }, { tags: ['audit'] }, { tags: ['Audit', 'ausbildung'] }, { tags: [] }, {}];
  const v = tagVorschlaege('au', aufgaben);
  assert.deepEqual(v.map((x) => x.einfuegen), ['audit', 'ausbildung']);
  assert.equal(v[0].zusatz, '3×');
  assert.deepEqual(tagVorschlaege('', aufgaben).map((x) => x.einfuegen), ['audit', 'ausbildung', 'budget'], 'gleich oft: alphabetisch');
  assert.deepEqual(tagVorschlaege('xyz', aufgaben), []);
});

test('vorschlaegeFuer: Liste nur, wenn es etwas zu wählen gibt', () => {
  const daten = { personen, aufgaben: [{ tags: ['audit'] }] };
  assert.equal(vorschlaegeFuer('S >Ma', 5, daten)?.eintraege.length, 3);
  assert.equal(vorschlaegeFuer('S >Weekly', 9, daten), null, 'schon vollständig und eindeutig: Enter speichert');
  assert.equal(vorschlaegeFuer('x #audit', 8, daten), null);
  assert.equal(vorschlaegeFuer('x #au', 5, daten)?.eintraege[0].einfuegen, 'audit');
  assert.equal(vorschlaegeFuer('S >Qx', 5, daten), null, 'nichts gefunden');
  assert.equal(vorschlaegeFuer('Bericht', 7, daten), null);
});

test('ersetzeToken: eindeutige Form mit Leerzeichen, Cursor dahinter', () => {
  const t = 'S >Ma Bericht';
  const stelle = tokenAmCursor(t, 5)!;
  assert.deepEqual(ersetzeToken(t, stelle, 'MM'), { text: 'S >MM Bericht', cursor: 6 });
  const ende = 'S Bericht @Zo';
  assert.deepEqual(ersetzeToken(ende, tokenAmCursor(ende, ende.length)!, 'ZE'), { text: 'S Bericht @ZE ', cursor: 14 });
  const mitte = '>Mart x';
  assert.deepEqual(ersetzeToken(mitte, tokenAmCursor(mitte, 3)!, 'MM'), { text: '>MM x', cursor: 4 }, 'ganzes Wort ersetzt');
  const zeilen = 'A @Zo\nB';
  assert.deepEqual(ersetzeToken(zeilen, tokenAmCursor(zeilen, 5)!, 'ZE'), { text: 'A @ZE \nB', cursor: 6 }, 'Zeilenumbruch bleibt');
});
