import { test } from 'node:test';
import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { entpackeSchluessel, entschluessele, verpackeSchluessel, verschluessele } from '../server/crypto.ts';
import { ausBase32, base32, code, pruefeCode } from '../server/totp.ts';
import { oeffneDb } from '../server/db.ts';
import { findeBenutzer, kontext } from '../server/auth.ts';
import { listeAufgaben, listeEintraege, listePersonen, rollen } from '../server/repo.ts';

test('AES-256-GCM: Rundlauf, AAD-Bindung, Manipulation', () => {
  const k = randomBytes(32);
  const c = verschluessele(k, 'Hallo Welt', 'tasks.titel:1');
  assert.match(c, /^v1:/);
  assert.equal(entschluessele(k, c, 'tasks.titel:1'), 'Hallo Welt');
  assert.throws(() => entschluessele(k, c, 'tasks.titel:2'), 'anderer Benutzer');
  assert.throws(() => entschluessele(k, c, 'tasks.notiz:1'), 'anderes Feld');
  assert.throws(() => entschluessele(randomBytes(32), c, 'tasks.titel:1'), 'falscher Schlüssel');
  const roh = Buffer.from(c.slice(3), 'base64');
  roh[roh.length - 1] ^= 1;
  assert.throws(() => entschluessele(k, 'v1:' + roh.toString('base64'), 'tasks.titel:1'), 'manipuliert');
  assert.notEqual(verschluessele(k, 'x', 'a'), verschluessele(k, 'x', 'a'), 'zufälliger IV');
});

test('Datenschlüssel verpacken', () => {
  const haupt = randomBytes(32);
  const d = randomBytes(32);
  const v = verpackeSchluessel(haupt, d, 7);
  assert.deepEqual(entpackeSchluessel(haupt, v, 7), d);
  assert.throws(() => entpackeSchluessel(haupt, v, 8));
});

test('TOTP: RFC-6238-Testvektoren (SHA-1, 6 Stellen)', () => {
  const g = base32(Buffer.from('12345678901234567890'));
  assert.equal(g, 'GEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQ');
  assert.deepEqual(ausBase32(g), Buffer.from('12345678901234567890'));
  assert.equal(code(g, 59_000), '287082');
  assert.equal(code(g, 1111111109_000), '081804');
  assert.equal(code(g, 1234567890_000), '005924');
  assert.equal(code(g, 2000000000_000), '279037');
  assert.ok(pruefeCode(g, '287082', 59_000) !== null);
  assert.ok(pruefeCode(g, '287082', 59_000 + 30_000) !== null, 'Toleranz ein Schritt');
  assert.equal(pruefeCode(g, '287082', 59_000 + 90_000), null);
  assert.equal(pruefeCode(g, 'abc', 59_000), null);
});

test('Migration: Altbestand (Schema 1, Klartext) wird übernommen und verschlüsselt', () => {
  const dir = mkdtempSync(join(tmpdir(), 'aufgaben-mig-'));
  try {
    // Schema 1 nachbauen (Stand Meilenstein 1)
    const alt = new DatabaseSync(join(dir, 'aufgaben.db'));
    alt.exec(`CREATE TABLE persons (id INTEGER PRIMARY KEY, name TEXT NOT NULL, kuerzel TEXT NOT NULL DEFAULT '', bereich TEXT NOT NULL DEFAULT '',
      beziehung TEXT NOT NULL DEFAULT 'sonstige', aktiv INTEGER NOT NULL DEFAULT 1, created_at TEXT NOT NULL DEFAULT '');
    CREATE TABLE tasks (id INTEGER PRIMARY KEY, titel TEXT NOT NULL, notiz TEXT NOT NULL DEFAULT '', rolle TEXT NOT NULL, art TEXT NOT NULL DEFAULT 'aufgabe',
      status TEXT NOT NULL DEFAULT 'offen', prio INTEGER NOT NULL DEFAULT 0, faellig TEXT, person_id INTEGER, wartet_auf_id INTEGER, nachhaken TEXT,
      delegiert_at TEXT, termin TEXT NOT NULL DEFAULT '', termin_datum TEXT, vertraulich INTEGER NOT NULL DEFAULT 0, fokus TEXT,
      tags TEXT NOT NULL DEFAULT '[]', quelle TEXT NOT NULL DEFAULT 'manuell', client_id TEXT, created_at TEXT NOT NULL DEFAULT '',
      updated_at TEXT NOT NULL DEFAULT '', erledigt_at TEXT);
    CREATE UNIQUE INDEX tasks_client ON tasks(client_id) WHERE client_id IS NOT NULL;
    CREATE TABLE entries (id INTEGER PRIMARY KEY, task_id INTEGER NOT NULL, text TEXT NOT NULL, quelle TEXT NOT NULL DEFAULT 'manuell', created_at TEXT NOT NULL DEFAULT '');
    CREATE TABLE users (id INTEGER PRIMARY KEY CHECK (id = 1), password_hash TEXT NOT NULL, updated_at TEXT NOT NULL DEFAULT '');
    CREATE TABLE sessions (token_hash TEXT PRIMARY KEY, created_at TEXT, expires_at TEXT NOT NULL, user_agent TEXT);
    CREATE TABLE settings (key TEXT PRIMARY KEY, value TEXT NOT NULL);
    INSERT INTO users(id, password_hash) VALUES (1, 'scrypt$x');
    INSERT INTO persons(name, beziehung) VALUES ('Alte Person', 'chef');
    INSERT INTO tasks(titel, rolle, tags) VALUES ('Alte Aufgabe', 'C', '["alt"]');
    INSERT INTO entries(task_id, text) VALUES (1, 'Alter Verlauf');
    INSERT INTO settings(key, value) VALUES ('wochenziel:2026-W50:S', 'Ziel');
    PRAGMA user_version = 1;`);
    alt.close();

    const db = oeffneDb(dir);
    const haupt = randomBytes(32);
    const u = findeBenutzer(db, 'jan');
    assert.ok(u && u.admin);
    const k = kontext(db, haupt, u!.id);
    assert.equal(listeAufgaben(k)[0].titel, 'Alte Aufgabe');
    assert.deepEqual(listeAufgaben(k)[0].tags, ['alt']);
    assert.equal(listePersonen(k)[0].name, 'Alte Person');
    // Neuaufbau der Aufgaben-Tabelle (Migration 3) darf den Verlauf nicht per Kaskade löschen
    assert.deepEqual(listeEintraege(k, 1).map((e) => e.text), ['Alter Verlauf']);
    assert.deepEqual(rollen(k).map((r) => r.code), ['K', 'P', 'C', 'S', 'X'], 'Bestandskonto behält die fünf Rollen');
    assert.equal((db.prepare('PRAGMA user_version').get() as { user_version: number }).user_version, 16);
    assert.equal((db.prepare('PRAGMA foreign_keys').get() as { foreign_keys: number }).foreign_keys, 1);
    const roh = db.prepare('SELECT titel FROM tasks').get() as { titel: string };
    assert.match(roh.titel, /^v1:/);
    db.close();
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
