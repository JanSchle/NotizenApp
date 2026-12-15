// Sicherung ab Schema 8: Runden (Mitglieder), Serien wiederkehrender Aufgaben, Gesprächsprotokolle
// und Personalakte überstehen den Rundlauf mit neuen Ids; ältere Sicherungen ohne diese Teile gehen weiter.

import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { randomBytes } from 'node:crypto';
import { oeffneDb } from '../server/db.ts';
import { legeBenutzerAn } from '../server/auth.ts';
import { entpackeSchluessel, entschluessele, verschluessele } from '../server/crypto.ts';
import * as repo from '../server/repo.ts';
import type { Kontext } from '../server/repo.ts';
import { erstelleSicherung, spieleSicherungEin } from '../server/sicherung.ts';

const dir = mkdtempSync(join(tmpdir(), 'aufgaben-sicherung-alltag-'));
const haupt = randomBytes(32);
const db = oeffneDb(join(dir, 'test.db'));
after(() => {
  db.close();
  rmSync(dir, { recursive: true, force: true });
});

function kontextVon(name: string): Kontext {
  const r = db.prepare('SELECT id, schluessel FROM users WHERE benutzername = ?').get(name) as { id: number; schluessel: string };
  return { db, userId: r.id, schluessel: entpackeSchluessel(haupt, r.schluessel, r.id) };
}
const enc = (k: Kontext, feld: string, wert: string) => verschluessele(k.schluessel, wert, `${feld}:${k.userId}`);
const dec = (k: Kontext, feld: string, wert: string) => entschluessele(k.schluessel, wert, `${feld}:${k.userId}`);

test('Sicherung: Runden, Serien, Gespräche und Personalakte im Rundlauf', () => {
  legeBenutzerAn(db, haupt, 'anna', null);
  const k = kontextVon('anna');
  const martina = repo.erstellePerson(k, { name: 'Martina', beziehung: 'mitarbeiter' }).id;
  const max = repo.erstellePerson(k, { name: 'Max', beziehung: 'mitarbeiter', anrede: 'sie' }).id;
  const weekly = repo.erstellePerson(k, { name: 'Weekly', beziehung: 'mitarbeiter', mitglieder: [martina, max] }).id;

  // Serie: erledigen legt die nächste an
  const erste = repo.erstelleAufgabe(k, { titel: 'Monatsreport', rolle: 'K', faellig: '2026-12-31', wiederholung: { einheit: 'monat', alle: 1 } });
  repo.aendereAufgabe(k, erste.id, { status: 'erledigt' });
  const zweite = repo.listeAufgaben(k).find((a) => a.titel === 'Monatsreport')!;
  assert.equal(zweite.serie_id, erste.id);
  // nächster Monat ab Fälligkeit, immer nach heute (die Berechnung selbst testet tests/wiederholung.test.ts)
  assert.ok(zweite.faellig! > new Date().toISOString().slice(0, 10));
  // wieder öffnen und erneut erledigen: keine zweite Nachfolgerin
  repo.aendereAufgabe(k, erste.id, { status: 'offen' });
  repo.aendereAufgabe(k, erste.id, { status: 'erledigt' });
  assert.equal(repo.listeAufgaben(k).filter((a) => a.titel === 'Monatsreport').length, 1);

  db.prepare('INSERT INTO gespraeche(user_id, person_id, beginn, protokoll) VALUES (?, ?, ?, ?)').run(
    k.userId,
    weekly,
    '2026-12-15T09:00:00Z',
    enc(k, 'gespraeche.protokoll', '{"notizen":"Weekly-Notiz"}'),
  );
  db.prepare("INSERT INTO personalakte(user_id, person_id, art, datum, status, titel, text) VALUES (?, ?, 'ziel', '2026-12-01', 'offen', ?, ?)").run(
    k.userId,
    martina,
    enc(k, 'personalakte.titel', 'Zertifizierung'),
    enc(k, 'personalakte.text', 'bis Q2'),
  );

  const datei = erstelleSicherung(k, 'anna');
  // Stand ändern (neue Ids nach dem Einspielen erzwingen), dann einspielen
  repo.erstellePerson(k, { name: 'Später' });
  spieleSicherungEin(k, datei);

  const personen = repo.listePersonen(k);
  const nach = (n: string) => personen.find((p) => p.name === n)!;
  assert.equal(personen.length, 3);
  assert.deepEqual(nach('Weekly').mitglieder, [nach('Martina').id, nach('Max').id]);
  assert.equal(nach('Max').anrede, 'sie');

  const aufgaben = repo.listeAufgaben(k, { status: 'alle' }).filter((a) => a.titel === 'Monatsreport');
  const alt = aufgaben.find((a) => a.status === 'erledigt')!;
  const neu = aufgaben.find((a) => a.status === 'offen')!;
  assert.equal(neu.serie_id, alt.id);
  assert.deepEqual(neu.wiederholung, { einheit: 'monat', alle: 1 });

  const g = db.prepare('SELECT person_id, protokoll FROM gespraeche WHERE user_id = ?').all(k.userId) as { person_id: number; protokoll: string }[];
  assert.equal(g.length, 1);
  assert.equal(g[0].person_id, nach('Weekly').id);
  assert.equal(dec(k, 'gespraeche.protokoll', g[0].protokoll), '{"notizen":"Weekly-Notiz"}');

  const akte = db.prepare('SELECT person_id, titel FROM personalakte WHERE user_id = ?').all(k.userId) as { person_id: number; titel: string }[];
  assert.equal(akte.length, 1);
  assert.equal(akte[0].person_id, nach('Martina').id);
  assert.equal(dec(k, 'personalakte.titel', akte[0].titel), 'Zertifizierung');

  // ältere Sicherung (Schema 7) ohne Gespräche und Personalakte: geht weiter, leert beides
  const aad = `sicherung:v1:${k.userId}:${datei.erstellt}`;
  const inhalt = JSON.parse(entschluessele(k.schluessel, datei.daten, aad));
  delete inhalt.gespraeche;
  delete inhalt.personalakte;
  spieleSicherungEin(k, { ...datei, schema: 7, daten: verschluessele(k.schluessel, JSON.stringify(inhalt), aad) });
  assert.equal((db.prepare('SELECT COUNT(*) n FROM gespraeche WHERE user_id = ?').get(k.userId) as { n: number }).n, 0);
  assert.equal(repo.listePersonen(k).length, 3);
});

test('Runden: keine Runde in einer Runde, nicht sich selbst, nur eigene Personen', () => {
  legeBenutzerAn(db, haupt, 'bert', null);
  const k = kontextVon('bert');
  const a = repo.erstellePerson(k, { name: 'A' }).id;
  const r = repo.erstellePerson(k, { name: 'Runde', mitglieder: [a] }).id;
  assert.throws(() => repo.erstellePerson(k, { name: 'R2', mitglieder: [r] }), /Runden können keine anderen Runden/);
  assert.throws(() => repo.aenderePerson(k, r, { mitglieder: [r] }), /nicht Mitglied von sich selbst/);
  assert.throws(() => repo.aenderePerson(k, a, { mitglieder: [r] }), /Mitglied einer Runde|keine anderen Runden/);
  assert.throws(() => repo.erstellePerson(k, { name: 'R3', mitglieder: [99999] }), /Unbekannte Person/);
  assert.deepEqual(repo.aenderePerson(k, r, { mitglieder: null as unknown as number[] }).mitglieder, []);
});
