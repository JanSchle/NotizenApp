// Wiederkehrende Aufgaben: Kurzschrift, Regelprüfung, nächster Termin und die nächste Aufgabe der
// Serie beim Erledigen (REST/Oberfläche über aendereAufgabe, MCP auch mit mit_unteraufgaben).

import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { randomBytes } from 'node:crypto';
import { oeffneDb } from '../server/db.ts';
import { kontext, legeBenutzerAn } from '../server/auth.ts';
import * as repo from '../server/repo.ts';
import { mcpVerarbeite } from '../server/mcp.ts';
import { parseErfassung } from '../shared/parse.ts';
import { naechstesDatum, naechsterWochentag, parseWiederholung, pruefeWiederholung, wiederholungText, type Wiederholung } from '../shared/wiederholung.ts';
import { plusTage } from '../shared/dates.ts';

const dir = mkdtempSync(join(tmpdir(), 'aufgaben-wiederholung-'));
const db = oeffneDb(dir);
const haupt = randomBytes(32);
after(() => {
  db.close();
  rmSync(dir, { recursive: true, force: true });
});

// ---------- Kurzschrift ----------

test('parseWiederholung: alle Kurzformen', () => {
  const f = (s: string) => parseWiederholung(s);
  assert.deepEqual(f('%w'), { einheit: 'woche', alle: 1 });
  assert.deepEqual(f('%2w'), { einheit: 'woche', alle: 2 });
  assert.deepEqual(f('%m'), { einheit: 'monat', alle: 1 });
  assert.deepEqual(f('%3m'), { einheit: 'monat', alle: 3 });
  assert.deepEqual(f('%q'), { einheit: 'quartal', alle: 1 });
  assert.deepEqual(f('%j'), { einheit: 'jahr', alle: 1 });
  assert.deepEqual(f('%t'), { einheit: 'tag', alle: 1 });
  assert.deepEqual(f('%14t'), { einheit: 'tag', alle: 14 });
  assert.deepEqual(f('%wt'), { einheit: 'tag', alle: 1, werktage: true });
  const tage = ['mo', 'di', 'mi', 'do', 'fr', 'sa', 'so'];
  tage.forEach((t, i) => assert.deepEqual(f(`%${t}`), { einheit: 'woche', alle: 1, wochentag: i + 1 }, t));
  assert.deepEqual(f('%2fr'), { einheit: 'woche', alle: 2, wochentag: 5 });
  // Langformen, Groß-/Kleinschreibung, Leerraum
  assert.deepEqual(f('%woche'), { einheit: 'woche', alle: 1 });
  assert.deepEqual(f('%monatlich'), { einheit: 'monat', alle: 1 });
  assert.deepEqual(f('%Quartal'), { einheit: 'quartal', alle: 1 });
  assert.deepEqual(f(' %M '), { einheit: 'monat', alle: 1 });
  assert.deepEqual(f('%52w'), { einheit: 'woche', alle: 52 });
});

test('parseWiederholung: ungültige Formen', () => {
  for (const s of ['', '%', 'w', '~w', '%0w', '%53w', '%100t', '%x', '%2', 'm%', '%w%', '%-1w', '%1.5m', '#w'])
    assert.equal(parseWiederholung(s), null, s);
});

test('pruefeWiederholung: Objekte aus API und MCP', () => {
  assert.deepEqual(pruefeWiederholung({ einheit: 'woche', alle: 1, wochentag: 5 }), { einheit: 'woche', alle: 1, wochentag: 5 });
  assert.deepEqual(pruefeWiederholung({ einheit: 'monat' }), { einheit: 'monat', alle: 1 });
  assert.deepEqual(pruefeWiederholung({ einheit: 'tag', alle: 1, werktage: true, ab: 'erledigt' }), { einheit: 'tag', alle: 1, werktage: true, ab: 'erledigt' });
  // ab: faellig ist der Standard und wird nicht gespeichert
  assert.deepEqual(pruefeWiederholung({ einheit: 'jahr', alle: 1, ab: 'faellig' }), { einheit: 'jahr', alle: 1 });
  for (const x of [
    null,
    [],
    'woche',
    { einheit: 'stunde', alle: 1 },
    { einheit: 'woche', alle: 0 },
    { einheit: 'woche', alle: 53 },
    { einheit: 'woche', alle: 1.5 },
    { einheit: 'monat', alle: 1, wochentag: 2 },
    { einheit: 'woche', alle: 1, wochentag: 8 },
    { einheit: 'woche', alle: 1, werktage: true },
    { einheit: 'tag', alle: 1, ab: 'gestern' },
  ])
    assert.throws(() => pruefeWiederholung(x), /wiederholung/, JSON.stringify(x));
});

test('wiederholungText', () => {
  assert.equal(wiederholungText({ einheit: 'woche', alle: 1, wochentag: 5 }), 'jede Woche am Freitag');
  assert.equal(wiederholungText({ einheit: 'woche', alle: 2 }), 'alle 2 Wochen');
  assert.equal(wiederholungText({ einheit: 'tag', alle: 1, werktage: true }), 'jeden Werktag');
  assert.equal(wiederholungText({ einheit: 'monat', alle: 1, ab: 'erledigt' }), 'jeden Monat (ab Erledigung)');
  assert.equal(wiederholungText({ einheit: 'quartal', alle: 1 }), 'jedes Quartal');
  assert.equal(wiederholungText({ einheit: 'jahr', alle: 2 }), 'alle 2 Jahre');
});

// ---------- nächster Termin ----------

test('naechstesDatum: Monatsende, Quartal, Jahr', () => {
  const m: Wiederholung = { einheit: 'monat', alle: 1 };
  assert.equal(naechstesDatum(m, '2027-01-31'), '2027-02-28');
  assert.equal(naechstesDatum(m, '2028-01-31'), '2028-02-29', 'Schaltjahr');
  assert.equal(naechstesDatum(m, '2026-12-15'), '2027-01-15', 'über den Jahreswechsel');
  assert.equal(naechstesDatum({ einheit: 'quartal', alle: 1 }, '2026-11-30'), '2027-02-28');
  assert.equal(naechstesDatum({ einheit: 'jahr', alle: 1 }, '2028-02-29'), '2029-02-28');
});

test('naechstesDatum: Woche mit Wochentag, Werktage, Tage', () => {
  const fr: Wiederholung = { einheit: 'woche', alle: 1, wochentag: 5 };
  assert.equal(naechstesDatum(fr, '2026-12-18'), '2026-12-25'); // Fr → Fr
  assert.equal(naechstesDatum(fr, '2026-12-16'), '2026-12-18', 'Mi: der kommende Freitag');
  assert.equal(naechstesDatum({ einheit: 'woche', alle: 2, wochentag: 1 }, '2026-12-14'), '2026-12-28');
  assert.equal(naechstesDatum({ einheit: 'woche', alle: 1 }, '2026-12-15'), '2026-12-22');
  const wt: Wiederholung = { einheit: 'tag', alle: 1, werktage: true };
  assert.equal(naechstesDatum(wt, '2026-12-18'), '2026-12-21', 'Fr → Mo');
  assert.equal(naechstesDatum(wt, '2026-12-15'), '2026-12-16');
  assert.equal(naechstesDatum({ einheit: 'tag', alle: 14 }, '2026-12-25'), '2027-01-08');
  assert.equal(naechsterWochentag('2026-12-15', 5), '2026-12-18');
  assert.equal(naechsterWochentag('2026-12-18', 5), '2026-12-18', 'heute eingeschlossen');
});

test('naechstesDatum: Überfälliges wird bis nach dem Stichtag nachgeholt', () => {
  const w: Wiederholung = { einheit: 'woche', alle: 1 };
  // fällig war 27.11., erledigt am 15.12.: nicht 04.12., sondern der erste Termin nach dem 15.12.
  assert.equal(naechstesDatum(w, '2026-11-27', '2026-12-15'), '2026-12-18');
  // genau auf dem Stichtag zählt nicht als Zukunft
  assert.equal(naechstesDatum(w, '2026-12-08', '2026-12-15'), '2026-12-22');
  assert.equal(naechstesDatum({ einheit: 'monat', alle: 1 }, '2026-09-30', '2026-12-15'), '2026-12-30');
  // ab Erledigung: Basis ist der Erledigungstag
  assert.equal(naechstesDatum({ einheit: 'woche', alle: 4, ab: 'erledigt' }, '2026-12-15'), '2027-01-12');
});

test('Kurzschrift: %fr setzt die Fälligkeit, Datum hat Vorrang', () => {
  const di = parseErfassung('S Lagebild an die GF %fr', [], '2026-12-15');
  assert.equal(di.titel, 'Lagebild an die GF');
  assert.deepEqual(di.wiederholung, { einheit: 'woche', alle: 1, wochentag: 5 });
  assert.equal(di.faellig, '2026-12-18');
  assert.equal(parseErfassung('S Lagebild %fr', [], '2026-12-18').faellig, '2026-12-18', 'am Freitag selbst: heute');
  assert.equal(parseErfassung('S Lagebild %fr bis 8.1.', [], '2026-12-15').faellig, '2027-01-08');
  const m = parseErfassung('K Monatsreport %m', [], '2026-12-15');
  assert.deepEqual(m.wiederholung, { einheit: 'monat', alle: 1 });
  assert.equal(m.faellig, null, 'ohne Wochentag kein Datum');
  assert.equal(parseErfassung('K Budget 100% prüfen', [], '2026-12-15').wiederholung, null);
});

// ---------- Serie in der Datenbank ----------

const utcHeute = () => new Date().toISOString().slice(0, 10);

function konto(name: string) {
  const u = legeBenutzerAn(db, haupt, name, randomBytes(12).toString('base64url'));
  const k = kontext(db, haupt, u.id);
  return { k, rolle: repo.rollen(k)[0].code };
}

test('Erledigen legt die nächste an: Personen, Delegation, Nachhaken verschoben, Verlauf', () => {
  const { k, rolle } = konto('serie');
  const martina = repo.erstellePerson(k, { name: 'Martina' });
  const max = repo.erstellePerson(k, { name: 'Max' });
  const faellig = plusTage(utcHeute(), 3);
  const a = repo.erstelleAufgabe(k, {
    titel: 'Monatsreport an die GF',
    rolle,
    faellig,
    nachhaken: plusTage(faellig, -2),
    wartet_auf_id: martina.id,
    personen: [max.id, martina.id],
    prio: 1,
    tags: ['report'],
    notiz: 'Vorlage im Team-Ordner',
    wiederholung: { einheit: 'monat', alle: 1 },
  });
  assert.equal(a.status, 'wartet');
  assert.equal(a.serie_id, null);

  const vorher = repo.listeAufgaben(k, { status: 'alle' }).length;
  repo.aendereAufgabe(k, a.id, { status: 'erledigt' });
  const alle = repo.listeAufgaben(k, { status: 'alle' });
  assert.equal(alle.length, vorher + 1);
  const n = alle.find((x) => x.id !== a.id && x.serie_id === a.id)!;
  assert.ok(n, 'nächste Aufgabe der Serie');
  const erwartet = naechstesDatum({ einheit: 'monat', alle: 1 }, faellig, utcHeute());
  assert.equal(n.faellig, erwartet);
  assert.equal(n.nachhaken, plusTage(erwartet, -2), 'Nachhaken mit demselben Abstand');
  assert.equal(n.status, 'wartet');
  assert.equal(n.wartet_auf_id, martina.id);
  assert.deepEqual(n.personen, [max.id, martina.id]);
  assert.equal(n.titel, 'Monatsreport an die GF');
  assert.equal(n.notiz, 'Vorlage im Team-Ordner');
  assert.deepEqual(n.tags, ['report']);
  assert.equal(n.prio, 1);
  assert.deepEqual(n.wiederholung, { einheit: 'monat', alle: 1 });
  assert.ok(n.delegiert_at);
  const verlauf = repo.listeEintraege(k, a.id).map((e) => e.text);
  assert.ok(verlauf.some((t) => t.includes('nächste Aufgabe angelegt') && t.includes(erwartet.split('-').reverse().join('.'))), verlauf.join(' | '));

  // die zweite erledigen: die dritte gehört weiter zur Serie der ersten
  repo.aendereAufgabe(k, n.id, { status: 'erledigt' });
  const dritte = repo.listeAufgaben(k, { status: 'aktiv' }).filter((x) => x.serie_id === a.id);
  assert.equal(dritte.length, 1);
  assert.equal(dritte[0].faellig, naechstesDatum({ einheit: 'monat', alle: 1 }, erwartet, utcHeute()));

  // nochmal „erledigt“ setzen ändert nichts
  const anzahl = repo.listeAufgaben(k, { status: 'alle' }).length;
  repo.aendereAufgabe(k, n.id, { status: 'erledigt' });
  assert.equal(repo.listeAufgaben(k, { status: 'alle' }).length, anzahl);
});

test('Verwerfen legt keine an, Wiederholung entfernen auch nicht', () => {
  const { k, rolle } = konto('verwerfen');
  const a = repo.erstelleAufgabe(k, { titel: 'Backup prüfen', rolle, faellig: plusTage(utcHeute(), 1), wiederholung: { einheit: 'woche', alle: 1 } });
  const b = repo.erstelleAufgabe(k, { titel: 'Zugänge prüfen', rolle, wiederholung: { einheit: 'quartal', alle: 1 } });
  const vorher = repo.listeAufgaben(k, { status: 'alle' }).length;
  repo.aendereAufgabe(k, a.id, { status: 'verworfen' });
  repo.aendereAufgabe(k, b.id, { wiederholung: null });
  repo.aendereAufgabe(k, b.id, { status: 'erledigt' });
  assert.equal(repo.listeAufgaben(k, { status: 'alle' }).length, vorher);
});

test('ab Erledigung und ohne Fälligkeit: ab heute gerechnet; ungültige Regel abgelehnt', () => {
  const { k, rolle } = konto('aberledigt');
  const w: Wiederholung = { einheit: 'woche', alle: 4, ab: 'erledigt' };
  const a = repo.erstelleAufgabe(k, { titel: 'Rechte-Review', rolle, faellig: '2026-01-05', wiederholung: w });
  repo.aendereAufgabe(k, a.id, { status: 'erledigt' });
  const n = repo.listeAufgaben(k, { status: 'aktiv' }).find((x) => x.serie_id === a.id)!;
  assert.equal(n.faellig, naechstesDatum(w, utcHeute()));
  assert.equal(n.nachhaken, null);
  assert.equal(n.status, 'offen');

  const ohne = repo.erstelleAufgabe(k, { titel: 'Ohne Datum', rolle, wiederholung: { einheit: 'tag', alle: 14 } });
  repo.aendereAufgabe(k, ohne.id, { status: 'erledigt' });
  assert.equal(repo.listeAufgaben(k, { status: 'aktiv' }).find((x) => x.serie_id === ohne.id)?.faellig, plusTage(utcHeute(), 14));

  assert.throws(
    () => repo.aendereAufgabe(k, n.id, { wiederholung: { einheit: 'monat', alle: 1, wochentag: 3 } as Wiederholung }),
    (e: unknown) => e instanceof repo.Fehler && e.status === 400,
  );
});

test('MCP: aufgabe_erledigen mit_unteraufgaben legt auch die nächste wiederkehrende Unteraufgabe an', async () => {
  const { k, rolle } = konto('mcpserie');
  const eltern = repo.erstelleAufgabe(k, { titel: 'Quartalsabschluss', rolle, faellig: plusTage(utcHeute(), 5) });
  const kind = repo.erstelleAufgabe(k, { titel: 'Budget prüfen', rolle, parent_id: eltern.id, faellig: plusTage(utcHeute(), 2), wiederholung: { einheit: 'quartal', alle: 1 } });
  const c = { k: { ...k, zugang: { quelle: 'mcp' as const, name: 'Test' }, verdecken: false }, rechte: ['lesen', 'schreiben'] as never, benutzer: 'mcpserie' };
  const r = (await mcpVerarbeite({ jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name: 'aufgabe_erledigen', arguments: { id: eltern.id, mit_unteraufgaben: true } } }, c)) as {
    result: { isError?: boolean };
  };
  assert.notEqual(r.result.isError, true);
  const neu = repo.listeAufgaben(k, { status: 'aktiv' }).find((x) => x.serie_id === kind.id);
  assert.ok(neu, 'nächste Unteraufgabe angelegt');
  assert.equal(neu.parent_id, eltern.id, 'hängt weiter an der (erledigten) Eltern-Aufgabe');
  assert.equal(neu.faellig, naechstesDatum({ einheit: 'quartal', alle: 1 }, kind.faellig!, utcHeute()));

  // MCP aufgabe_anlegen mit Kurzform
  const r2 = (await mcpVerarbeite(
    { jsonrpc: '2.0', id: 2, method: 'tools/call', params: { name: 'aufgabe_anlegen', arguments: { titel: 'Jour fixe vorbereiten', rolle, wiederholung: '%do' } } },
    c,
  )) as { result: { isError?: boolean } };
  assert.notEqual(r2.result.isError, true);
  const jf = repo.listeAufgaben(k, { status: 'aktiv' }).find((x) => x.titel === 'Jour fixe vorbereiten')!;
  assert.deepEqual(jf.wiederholung, { einheit: 'woche', alle: 1, wochentag: 4 });
});
