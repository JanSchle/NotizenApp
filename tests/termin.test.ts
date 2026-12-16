// Regeltermin (z. B. Weekly mittwochs 13:00) mit Abweichungen je Woche: Berechnung, Prüfung, Speicherung, MCP.

import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { randomBytes } from 'node:crypto';
import {
  mitAbweichung,
  naechsterTermin,
  normiereUhrzeit,
  pruefeRegeltermin,
  regelText,
  parseRegelKurz,
  termineIm,
  terminInWoche,
  type Regeltermin,
} from '../shared/termin.ts';
import { DatabaseSync } from 'node:sqlite';
import { oeffneDb } from '../server/db.ts';
import { erstelleTermin, listeTermine } from '../server/alltag/termine.ts';
import { erstelleSicherung, spieleSicherungEin } from '../server/sicherung.ts';
import { legeBenutzerAn } from '../server/auth.ts';
import { entpackeSchluessel } from '../server/crypto.ts';
import * as repo from '../server/repo.ts';
import type { Kontext } from '../server/repo.ts';
import { mcpVerarbeite } from '../server/mcp.ts';
import { heute, plusTage, wochenStart } from '../shared/dates.ts';

const weekly: Regeltermin = { wochentag: 3, uhrzeit: '13:00' };

test('Regeltermin: nächster Termin, Woche, Zeitraum, Text', () => {
  // Di 15.12.2026 → Mi 16.12.; Mi selbst zählt noch; Do → nächste Woche
  assert.deepEqual(naechsterTermin(weekly, '2026-12-15'), { datum: '2026-12-16', uhrzeit: '13:00', abweichend: false });
  assert.equal(naechsterTermin(weekly, '2026-12-16')!.datum, '2026-12-16');
  assert.equal(naechsterTermin(weekly, '2026-12-17')!.datum, '2026-12-23');
  assert.deepEqual(
    termineIm(weekly, '2026-12-01', '2026-12-31').map((t) => t.datum),
    ['2026-12-02', '2026-12-09', '2026-12-16', '2026-12-23', '2026-12-30'],
  );
  assert.equal(regelText(weekly), 'mittwochs 13:00');
  assert.equal(regelText({ wochentag: 4, uhrzeit: '09:30', alle: 2 }), 'alle 2 Wochen donnerstags 09:30');
  assert.equal(normiereUhrzeit('9.30'), '09:30');
  assert.equal(normiereUhrzeit('13'), '13:00');
  assert.equal(normiereUhrzeit('25:00'), null);
});

test('Regeltermin: Abweichung je Woche (verschoben, andere Uhrzeit, Ausfall, zurücksetzen)', () => {
  let t = mitAbweichung(weekly, '2026-12-23', { datum: '2026-12-22', uhrzeit: '10:00' });
  assert.deepEqual(terminInWoche(t, '2026-12-21'), { datum: '2026-12-22', uhrzeit: '10:00', abweichend: true });
  assert.deepEqual(terminInWoche(t, '2026-12-14'), { datum: '2026-12-16', uhrzeit: '13:00', abweichend: false }, 'andere Wochen unverändert');
  t = mitAbweichung(t, '2026-12-30', { ausfall: true });
  assert.equal(terminInWoche(t, '2026-12-30'), null);
  assert.equal(naechsterTermin(t, '2026-12-24')!.datum, '2027-01-06', 'Ausfall wird übersprungen');
  t = mitAbweichung(t, '2026-12-30', null);
  assert.equal(naechsterTermin(t, '2026-12-24')!.datum, '2026-12-30');
  // alle 2 Wochen ab KW 51
  const zwei = pruefeRegeltermin({ wochentag: 3, uhrzeit: '13:00', alle: 2, ab: '2026-12-14' });
  assert.deepEqual(
    termineIm(zwei, '2026-12-01', '2027-01-15').map((x) => x.datum),
    ['2026-12-02', '2026-12-16', '2026-12-30', '2027-01-13'],
  );
});

test('Regeltermin: Prüfung', () => {
  assert.throws(() => pruefeRegeltermin({ wochentag: 8, uhrzeit: '13:00' }), /wochentag/);
  assert.throws(() => pruefeRegeltermin({ wochentag: 3, uhrzeit: 'mittags' }), /uhrzeit/);
  assert.throws(() => pruefeRegeltermin({ wochentag: 3, uhrzeit: '13:00', abweichungen: { '2026-12-16': { uhrzeit: '10:00' } } }), /Montag/);
  assert.throws(
    () => pruefeRegeltermin({ wochentag: 3, uhrzeit: '13:00', abweichungen: { '2026-12-14': { datum: '2026-12-22' } } }, '2026-12-15'),
    /derselben Woche/,
  );
  // alte Abweichungen (älter als 8 Wochen) fallen beim Speichern weg
  const t = pruefeRegeltermin({ wochentag: 3, uhrzeit: '13', abweichungen: { '2026-01-05': { ausfall: true }, '2026-12-21': { ausfall: true } } }, '2026-12-15');
  assert.deepEqual(t, { wochentag: 3, uhrzeit: '13:00', abweichungen: { '2026-12-21': { ausfall: true } } });
});

test('Kurzform des Regeltermins', () => {
  assert.deepEqual(parseRegelKurz('mi 13:00'), { wochentag: 3, uhrzeit: '13:00' });
  assert.deepEqual(parseRegelKurz('Donnerstag 9.30 Uhr'), { wochentag: 4, uhrzeit: '09:30' });
  assert.equal(parseRegelKurz('do 9:30 alle 2 Wochen')?.alle, 2);
  assert.equal(parseRegelKurz('14-täglich fr 10')?.wochentag, 5);
  assert.equal(parseRegelKurz('irgendwann'), null);
});

const dir = mkdtempSync(join(tmpdir(), 'aufgaben-termin-'));
const haupt = randomBytes(32);
const db = oeffneDb(dir);
after(() => {
  db.close();
  rmSync(dir, { recursive: true, force: true });
});

function kontextVon(d: DatabaseSync, id: number): Kontext {
  const r = d.prepare('SELECT schluessel FROM users WHERE id = ?').get(id) as { schluessel: string };
  return { db: d, userId: id, schluessel: entpackeSchluessel(haupt, r.schluessel, id) };
}

test('Termine: eigene Tabelle, Titel verschlüsselt, Prüfungen, getrennt je Benutzer', () => {
  const k = kontextVon(db, legeBenutzerAn(db, haupt, 'anna', null).id);
  const fremd = kontextVon(db, legeBenutzerAn(db, haupt, 'bert', null).id);
  const m = repo.erstellePerson(k, { name: 'Martina', beziehung: 'mitarbeiter' }).id;
  const runde = repo.erstellePerson(k, { name: 'Weekly', beziehung: 'mitarbeiter', mitglieder: [m] }).id;
  const t = erstelleTermin(k, { person_id: runde, regel: weekly });
  assert.equal(t.titel, '');
  assert.deepEqual(t.regel, weekly);
  const eigen = erstelleTermin(k, { titel: 'Bereichsrunde', regel: { wochentag: 1, uhrzeit: '09:00' } });
  const roh = db.prepare('SELECT titel FROM termine WHERE id = ?').get(eigen.id) as { titel: string };
  assert.match(roh.titel, /^v1:/, 'Titel verschlüsselt');
  assert.throws(() => erstelleTermin(k, { regel: weekly }), /Titel oder Person/);
  assert.throws(() => erstelleTermin(k, { titel: 'x' }), /regel fehlt/);
  assert.throws(() => erstelleTermin(fremd, { person_id: runde, regel: weekly }), /nicht gefunden/);
  assert.equal(listeTermine(fremd).length, 0);
  assert.equal(listeTermine(k).length, 2);
  // Person löschen lässt den Termin stehen (ohne Person)
  db.prepare('DELETE FROM persons WHERE id = ?').run(runde);
  assert.equal(listeTermine(k).find((x) => x.id === t.id)!.person_id, null);
});

test('Termine über MCP: anlegen per Kurzform, Woche anpassen, von Heute entfernen, löschen', async () => {
  const k = kontextVon(db, legeBenutzerAn(db, haupt, 'carla', null).id);
  repo.erstellePerson(k, { name: 'Weekly', beziehung: 'mitarbeiter', mitglieder: [repo.erstellePerson(k, { name: 'Max' }).id] });
  const rufe = async (name: string, args: Record<string, unknown>) => {
    const antwort = await mcpVerarbeite(
      { jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name, arguments: args } },
      { k: { ...k, zugang: { quelle: 'mcp', name: 'Test' } }, rechte: ['lesen', 'schreiben'], benutzer: 'carla' },
    );
    const res = (antwort as { result: { content: { text: string }[]; isError?: boolean } }).result;
    return { fehler: !!res.isError, daten: res.isError ? res.content[0].text : JSON.parse(res.content[0].text) };
  };
  const a = await rufe('termin_anlegen', { person: 'Weekly', regel: 'mi 13:00' });
  assert.equal(a.fehler, false, String(a.daten));
  assert.equal(a.daten.angelegt.name, 'Weekly');
  assert.equal(a.daten.angelegt.regel, 'mittwochs 13:00');
  // nächste Woche auf Dienstag 10:00 (Daten relativ zu heute)
  const mo = plusTage(wochenStart(heute()), 7);
  const di = plusTage(mo, 1);
  const v = await rufe('termin_aendern', { termin: 'weekly', woche: { woche: plusTage(mo, 2), datum: di, uhrzeit: '10:00' } });
  assert.equal(v.fehler, false, String(v.daten));
  assert.deepEqual(listeTermine(k)[0].regel.abweichungen?.[mo], { datum: di, uhrzeit: '10:00' });
  // Regel ändern behält Abweichungen; von Heute entfernen
  await rufe('termin_aendern', { termin: 'Weekly', regel: 'mi 14:00', heute_entfernen: true });
  const t = listeTermine(k)[0];
  assert.equal(t.regel.uhrzeit, '14:00');
  assert.ok(t.regel.abweichungen?.[mo]);
  assert.equal(t.ausgeblendet_am, heute());
  const liste = await rufe('termine', {});
  assert.equal(liste.daten[0].heute_entfernt, true);
  // personen zeigt den Termin bei der Runde
  const p = (await rufe('personen', {})).daten.find((x: { name: string }) => x.name === 'Weekly');
  assert.equal(p.termine[0].regel, 'mittwochs 14:00');
  assert.equal((await rufe('termin_loeschen', { termin: t.id })).fehler, false);
  assert.equal(listeTermine(k).length, 0);
});

test('Migration 10: Regeltermin an der Person wird eigener Termin; Sicherung mit Terminen', () => {
  const d2 = mkdtempSync(join(tmpdir(), 'aufgaben-termin-mig-'));
  try {
    const alt = oeffneDb(d2, 9);
    const id = legeBenutzerAn(alt, haupt, 'erik', null).id;
    const kalt = kontextVon(alt, id);
    const p = repo.erstellePerson(kalt, { name: 'Weekly' }).id;
    alt.prepare('UPDATE persons SET termin = ? WHERE id = ?').run(JSON.stringify(weekly), p);
    alt.close();
    const neu = oeffneDb(d2);
    const k = kontextVon(neu, id);
    const t = listeTermine(k);
    assert.equal(t.length, 1);
    assert.equal(t[0].person_id, p);
    assert.deepEqual(t[0].regel, weekly);
    const spalten = (neu.prepare('PRAGMA table_info(persons)').all() as { name: string }[]).map((s) => s.name);
    assert.ok(!spalten.includes('termin'), 'Spalte an der Person entfernt');
    // Sicherung: Rundlauf mit neuer Personen-Id
    const datei = erstelleSicherung(k, 'erik');
    repo.erstellePerson(k, { name: 'Später' });
    spieleSicherungEin(k, datei);
    const nachher = listeTermine(k);
    assert.equal(nachher.length, 1);
    assert.equal(nachher[0].person_id, repo.listePersonen(k).find((x) => x.name === 'Weekly')!.id);
    neu.close();
  } finally {
    rmSync(d2, { recursive: true, force: true });
  }
});
