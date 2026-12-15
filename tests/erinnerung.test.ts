// Tägliche E-Mail-Erinnerung: nur eingeschaltet, einmal pro Tag, ab 7 Uhr Berlin, ohne vertrauliche Titel.

import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { randomBytes } from 'node:crypto';
import { oeffneDb } from '../server/db.ts';
import { kontext, legeBenutzerAn, setzeEmail } from '../server/auth.ts';
import { erstelleAufgabe } from '../server/repo.ts';
import { berlin, sendeErinnerungen, setzeErinnerung } from '../server/erinnerung.ts';
import type { Nachricht } from '../server/mail.ts';

const dir = mkdtempSync(join(tmpdir(), 'aufgaben-erinnerung-'));
const db = oeffneDb(dir);
const haupt = randomBytes(32);
after(() => {
  db.close();
  rmSync(dir, { recursive: true, force: true });
});

test('Berliner Zeit unabhängig von der Container-Zeitzone', () => {
  assert.deepEqual(berlin(new Date('2026-12-14T05:30:00Z')), { tag: '2026-12-14', stunde: 6 });
  assert.deepEqual(berlin(new Date('2026-07-14T05:30:00Z')), { tag: '2026-07-14', stunde: 7 });
  assert.deepEqual(berlin(new Date('2026-12-13T23:30:00Z')), { tag: '2026-12-14', stunde: 0 });
});

test('Erinnerung: nur eingeschaltet, ab 7 Uhr, einmal pro Tag, vertrauliche Titel verdeckt', async () => {
  const b = legeBenutzerAn(db, haupt, 'mia', randomBytes(12).toString('base64url'));
  const aus = legeBenutzerAn(db, haupt, 'ohne', randomBytes(12).toString('base64url'));
  setzeEmail(db, haupt, b.id, 'mia@example.org');
  setzeEmail(db, haupt, aus.id, 'ohne@example.org');
  const k = kontext(db, haupt, b.id);
  erstelleAufgabe(k, { titel: 'Bericht abgeben', rolle: 'S', faellig: '2026-12-10' });
  erstelleAufgabe(k, { titel: 'Geheimes Personalthema', rolle: 'P', faellig: '2026-12-14', vertraulich: true });
  erstelleAufgabe(kontext(db, haupt, aus.id), { titel: 'Nicht senden', rolle: 'S', faellig: '2026-12-10' });

  const post: Nachricht[] = [];
  const senden = async (n: Nachricht) => void post.push(n);
  const frueh = new Date('2026-12-14T05:00:00Z'); // 6 Uhr Berlin
  const spaeter = new Date('2026-12-14T07:00:00Z'); // 8 Uhr Berlin

  assert.equal(await sendeErinnerungen(db, haupt, { jetzt: spaeter, senden }), 0, 'niemand hat eingeschaltet');
  setzeErinnerung(k, true);
  assert.equal(await sendeErinnerungen(db, haupt, { jetzt: frueh, senden }), 0, 'vor 7 Uhr');
  assert.equal(await sendeErinnerungen(db, haupt, { jetzt: spaeter, senden, adresse: 'https://app.example' }), 1);
  assert.equal(await sendeErinnerungen(db, haupt, { jetzt: spaeter, senden }), 0, 'nur einmal pro Tag');

  assert.equal(post.length, 1);
  assert.equal(post[0].an, 'mia@example.org');
  assert.match(post[0].text, /Überfällig \(1\)\n- Bericht abgeben \(fällig 10\.12\.\)/);
  assert.match(post[0].text, /Vertrauliche Aufgabe/);
  assert.ok(!post[0].text.includes('Personalthema'));
  assert.ok(post[0].text.includes('https://app.example'));
  // HTML-Fassung: gleicher Inhalt, Direktlinks, keine vertraulichen Titel, maskiert
  const html = post[0].html ?? '';
  assert.match(html, /^<!DOCTYPE html>/);
  assert.match(html, /Bericht abgeben/);
  assert.match(html, /href="https:\/\/app\.example\/#\/aufgabe\/\d+"/);
  assert.match(html, /Vertrauliche Aufgabe/);
  assert.ok(!html.includes('Personalthema'));
  assert.ok(!/<script/i.test(html));

  setzeErinnerung(k, false);
  assert.equal(await sendeErinnerungen(db, haupt, { jetzt: new Date('2026-12-15T07:00:00Z'), senden }), 0, 'ausgeschaltet');
});

test('HTML der Erinnerung maskiert Titel und Namen', async () => {
  const { esc } = await import('../server/erinnerung.ts');
  assert.equal(esc(`<img src=x onerror="a()"> & 'b'`), '&lt;img src=x onerror=&quot;a()&quot;&gt; &amp; &#39;b&#39;');
});
