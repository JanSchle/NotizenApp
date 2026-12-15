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
  termineIm,
  terminInWoche,
  type Regeltermin,
} from '../shared/termin.ts';
import { oeffneDb } from '../server/db.ts';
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

const dir = mkdtempSync(join(tmpdir(), 'aufgaben-termin-'));
const haupt = randomBytes(32);
const db = oeffneDb(dir);
after(() => {
  db.close();
  rmSync(dir, { recursive: true, force: true });
});

test('Regeltermin: speichern an Person und Runde, per MCP setzen und je Woche verschieben', async () => {
  const b = legeBenutzerAn(db, haupt, 'test', null);
  const r = db.prepare('SELECT schluessel FROM users WHERE id = ?').get(b.id) as { schluessel: string };
  const k: Kontext = { db, userId: b.id, schluessel: entpackeSchluessel(haupt, r.schluessel, b.id) };
  const m = repo.erstellePerson(k, { name: 'Martina', beziehung: 'mitarbeiter' }).id;
  const runde = repo.erstellePerson(k, { name: 'Weekly', beziehung: 'mitarbeiter', mitglieder: [m], termin: weekly });
  assert.deepEqual(runde.termin, weekly);
  assert.throws(() => repo.aenderePerson(k, runde.id, { termin: { wochentag: 0, uhrzeit: '13:00' } as Regeltermin }), /wochentag/);

  const rufe = async (name: string, args: Record<string, unknown>) => {
    const antwort = await mcpVerarbeite(
      { jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name, arguments: args } },
      { k: { ...k, zugang: { quelle: 'mcp', name: 'Test' } }, rechte: ['lesen', 'schreiben'], benutzer: 'test' },
    );
    const res = (antwort as { result: { content: { text: string }[]; isError?: boolean } }).result;
    return { fehler: !!res.isError, daten: res.isError ? res.content[0].text : JSON.parse(res.content[0].text) };
  };
  // Kurzform setzt den Regeltermin
  const j = await rufe('person_aendern', { person: 'Martina', termin: 'Donnerstag 9:30 alle 2 Wochen' });
  assert.equal(j.fehler, false, String(j.daten));
  assert.equal(j.daten.geaendert.termin, 'alle 2 Wochen donnerstags 09:30');
  // Weekly in der nächsten Woche auf Dienstag 10:00 verschieben, die Regel bleibt (Daten relativ zu heute)
  const mo = plusTage(wochenStart(heute()), 7);
  const di = plusTage(mo, 1);
  const v = await rufe('person_aendern', { person: 'Weekly', termin_woche: { woche: plusTage(mo, 2), datum: di, uhrzeit: '10:00' } });
  assert.equal(v.fehler, false, String(v.daten));
  const gespeichert = repo.holePerson(k, runde.id).termin!;
  assert.equal(gespeichert.uhrzeit, '13:00');
  assert.deepEqual(gespeichert.abweichungen?.[mo], { datum: di, uhrzeit: '10:00' });
  // Regel ändern behält die Abweichungen
  await rufe('person_aendern', { person: 'Weekly', termin: 'mi 14:00' });
  assert.deepEqual(repo.holePerson(k, runde.id).termin!.abweichungen?.[mo], { datum: di, uhrzeit: '10:00' });
  // ohne Regeltermin keine Abweichung
  const n = repo.erstellePerson(k, { name: 'Max' });
  const f = await rufe('person_aendern', { person: n.id, termin_woche: { woche: di, ausfall: true } });
  assert.equal(f.fehler, true);
  // personen zeigt Regel und nächsten Termin
  const liste = await rufe('personen', {});
  const w = (liste.daten as { name: string; termin?: string; naechster_termin?: unknown }[]).find((p) => p.name === 'Weekly')!;
  assert.equal(w.termin, 'mittwochs 14:00');
  assert.ok(w.naechster_termin);
});
