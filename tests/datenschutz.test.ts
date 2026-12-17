// Datenschutz: Löschfristen (Berechnung, Aufschub, Inaktiv-Setzen, Unteraufgaben-Regel), täglicher Lauf
// (nur Fälliges, einmal pro Tag, Mail nur für Neues), Vorwarnung, Trennung der Benutzer, Datenauskunft
// (entschlüsselt, nur eigene Daten), Konto selbst löschen und Löschfristen in der Verwaltung.

import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { createServer, type Server } from 'node:http';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { randomBytes } from 'node:crypto';
import { inflateRawSync } from 'node:zlib';
import { oeffneDb, type DB } from '../server/db.ts';
import { kontext, legeBenutzerAn } from '../server/auth.ts';
import { code } from '../server/totp.ts';
import { erstelleApp } from '../server/app.ts';
import { verschluessele } from '../server/crypto.ts';
import * as repo from '../server/repo.ts';
import { speichereGespraech } from '../server/alltag/gespraeche.ts';
import { lege as akteEintrag } from '../server/alltag/personalakte.ts';
import { berlin, setzeErinnerung } from '../server/erinnerung.ts';
import { setzeEmail } from '../server/auth.ts';
import type { Nachricht } from '../server/mail.ts';
import {
  faelligBis,
  leseFristen,
  loescheFaellige,
  personLoeschdaten,
  plusMonate,
  plusTage,
  schiebeAuf,
  setzeFristen,
  STANDARD_FRISTEN,
  taeglicherLauf,
  vorschau,
} from '../server/alltag/datenschutz.ts';

const dir = mkdtempSync(join(tmpdir(), 'aufgaben-datenschutz-'));
const haupt = randomBytes(32);
const pwJan = randomBytes(12).toString('base64url');
const pwAnna = randomBytes(12).toString('base64url');
const pwOtto = randomBytes(12).toString('base64url');
let db: DB;
let server: Server;
let basis = '';
let janId = 0;
let annaId = 0;
let ottoId = 0;
const TAG = berlin().tag;
const um10 = (tag: string) => new Date(`${tag}T10:00:00Z`);

class Client {
  cookie = '';
  geheimnis = '';
  async api(methode: string, pfad: string, body?: unknown, extra: Record<string, string> = {}) {
    const res = await fetch(basis + pfad, {
      method: methode,
      headers: { 'Content-Type': 'application/json', 'X-Aufgaben': '1', Cookie: this.cookie, ...extra },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
    const sc = res.headers.get('set-cookie');
    if (sc) this.cookie = sc.split(';')[0];
    const typ = res.headers.get('content-type') ?? '';
    return {
      status: res.status,
      headers: res.headers,
      daten: typ.includes('json') ? await res.json() : typ.includes('zip') ? Buffer.from(await res.arrayBuffer()) : await res.text(),
    };
  }
  async anmeldenMitTotp(name: string, passwort: string) {
    await this.api('POST', '/api/login', { benutzername: name, passwort });
    const v = await this.api('POST', '/api/totp/vorbereiten');
    this.geheimnis = v.daten.geheimnis;
    assert.equal((await this.api('POST', '/api/totp/aktivieren', { code: code(this.geheimnis) })).status, 200);
  }
}

/** Liest die Dateien eines Zips (lokale Köpfe, Deflate). */
function entpacke(buf: Buffer): Record<string, string> {
  const aus: Record<string, string> = {};
  let i = 0;
  while (buf.readUInt32LE(i) === 0x04034b50) {
    const groesse = buf.readUInt32LE(i + 18);
    const nameLaenge = buf.readUInt16LE(i + 26);
    const extra = buf.readUInt16LE(i + 28);
    const name = buf.subarray(i + 30, i + 30 + nameLaenge).toString('utf8');
    const start = i + 30 + nameLaenge + extra;
    aus[name] = inflateRawSync(buf.subarray(start, start + groesse)).toString('utf8');
    i = start + groesse;
  }
  return aus;
}

const ids: Record<string, number> = {};

function aufgabe(k: repo.Kontext, titel: string, extra: Record<string, unknown> = {}): number {
  return repo.erstelleAufgabe(k, { titel, rolle: 'S', ...extra } as never).id;
}
function erledigt(id: number, erledigtAm: string, status = 'erledigt') {
  db.prepare('UPDATE tasks SET status = ?, erledigt_at = ? WHERE id = ?').run(status, `${erledigtAm}T09:00:00.000Z`, id);
}

before(async () => {
  db = oeffneDb(dir);
  janId = legeBenutzerAn(db, haupt, 'jan', pwJan, true).id;
  annaId = legeBenutzerAn(db, haupt, 'anna', pwAnna).id;
  ottoId = legeBenutzerAn(db, haupt, 'otto', pwOtto).id;
  const k = kontext(db, haupt, janId);
  const ka = kontext(db, haupt, annaId);

  ids.alt = aufgabe(k, 'Altes Angebot Beispiel GmbH');
  erledigt(ids.alt, plusMonate(TAG, -25));
  ids.jung = aufgabe(k, 'Junges Protokoll');
  erledigt(ids.jung, plusMonate(TAG, -12));
  ids.bald = aufgabe(k, 'Bald faellige Notiz');
  erledigt(ids.bald, plusTage(plusMonate(TAG, -24), 10), 'verworfen');
  ids.geheim = aufgabe(k, 'Geheime Personalsache', { vertraulich: true });
  erledigt(ids.geheim, plusTage(plusMonate(TAG, -24), 12));
  ids.eltern = aufgabe(k, 'Eltern mit offener Unteraufgabe');
  ids.kindOffen = aufgabe(k, 'Offene Unteraufgabe', { parent_id: ids.eltern });
  erledigt(ids.eltern, plusMonate(TAG, -30));
  ids.baum = aufgabe(k, 'Erledigter Baum');
  ids.baumKind = aufgabe(k, 'Erledigtes Kind', { parent_id: ids.baum });
  erledigt(ids.baum, plusMonate(TAG, -30));
  erledigt(ids.baumKind, plusMonate(TAG, -30));
  repo.erstelleEintrag(k, ids.baumKind, 'Verlauf am Kind');

  const person = repo.erstellePerson(k, { name: 'Mara Muster', beziehung: 'mitarbeiter' });
  ids.person = person.id;
  akteEintrag(k, person.id, { art: 'feedback', titel: 'Feedback zur Messe', text: 'Sehr gut vorbereitet' });
  ids.gAlt = speichereGespraech(k, { person_id: person.id, beginn: `${plusMonate(TAG, -30)}T08:00:00Z`, protokoll: { titel: '1:1 Mara' } }).id;
  ids.gNeu = speichereGespraech(k, { person_id: person.id, beginn: `${plusMonate(TAG, -6)}T08:00:00Z`, protokoll: { titel: '1:1 Mara neu' } }).id;
  const karte = (bis: string) =>
    (
      db
        .prepare('INSERT INTO zielkarten(user_id, person_id, zeitraum_von, zeitraum_bis, inhalt) VALUES (?, ?, ?, ?, ?) RETURNING id')
        .get(janId, person.id, plusMonate(bis, -12), bis, verschluessele(k.schluessel, JSON.stringify({ notiz: 'Zielkarte Mara' }), `zielkarten.inhalt:${janId}`)) as { id: number }
    ).id;
  ids.karteAlt = karte(plusMonate(TAG, -40));
  ids.karteNeu = karte(TAG);

  ids.anna = aufgabe(ka, 'Annas uraltes Thema');
  erledigt(ids.anna, plusMonate(TAG, -30));

  const app = erstelleApp({ db, webDir: join(dir, 'web'), hauptschluessel: haupt, totpPflicht: true });
  server = createServer(app);
  await new Promise<void>((ok) => server.listen(0, '127.0.0.1', ok));
  const adr = server.address();
  basis = `http://127.0.0.1:${typeof adr === 'object' && adr ? adr.port : 0}`;
});

after(() => {
  server.close();
  db.close();
  rmSync(dir, { recursive: true, force: true });
});

test('Monate addieren kappt am Monatsende', () => {
  assert.equal(plusMonate('2024-02-29', 12), '2025-02-28');
  assert.equal(plusMonate('2026-01-31', 1), '2026-02-28');
  assert.equal(plusMonate('2026-03-15', -3), '2025-12-15');
  assert.equal(plusMonate('2026-12-17', 24), '2028-12-17');
});

test('Fristen: Standard, Grenzen, nie', () => {
  assert.deepEqual(leseFristen(db), STANDARD_FRISTEN);
  assert.throws(() => setzeFristen(db, { aufgabe: 3 }), /zwischen 6 und 240/);
  assert.throws(() => setzeFristen(db, { unbekannt: 12 }), /Unbekannte Art/);
  const r = setzeFristen(db, { entscheidung: 60 });
  assert.deepEqual(r.geaendert, ['entscheidung']);
  assert.equal(setzeFristen(db, { entscheidung: null }).fristen.entscheidung, null);
});

test('Inaktiv-Setzen merkt das Datum, Reaktivieren hebt es auf', () => {
  const k = kontext(db, haupt, janId);
  const seit = () => (db.prepare('SELECT inaktiv_seit FROM persons WHERE id = ?').get(ids.person) as { inaktiv_seit: string | null }).inaktiv_seit;
  repo.aenderePerson(k, ids.person, { aktiv: false });
  assert.equal(seit(), new Date().toISOString().slice(0, 10));
  const d = personLoeschdaten(k, ids.person);
  assert.equal(d.personalakte, plusMonate(seit()!, 36), 'Personalakte 3 Jahre nach Inaktiv-Setzen');
  assert.equal(d.personalakte_eintraege, 1);
  assert.equal(d.zielkarten.length, 2);
  repo.aenderePerson(k, ids.person, { aktiv: false, name: 'Mara Muster' }); // erneut inaktiv: Datum bleibt
  repo.aenderePerson(k, ids.person, { aktiv: true });
  assert.equal(seit(), null);
  assert.equal(personLoeschdaten(k, ids.person).personalakte, null);
  // inaktiv seit über drei Jahren
  repo.aenderePerson(k, ids.person, { aktiv: false });
  db.prepare('UPDATE persons SET inaktiv_seit = ? WHERE id = ?').run(plusMonate(TAG, -40), ids.person);
});

test('Fällig bis heute: nur abgelaufene Fristen, Unteraufgaben-Regel, eigene Daten', () => {
  const f = faelligBis(db, janId, leseFristen(db), TAG);
  const schluessel = f.eintraege.map((e) => `${e.art}:${e.id}`).sort();
  assert.deepEqual(
    schluessel,
    [
      `aufgabe:${ids.alt}`,
      `aufgabe:${ids.baum}`,
      `aufgabe:${ids.baumKind}`,
      `gespraech:${ids.gAlt}`,
      `personalakte:${ids.person}`,
      `zielkarte:${ids.karteAlt}`,
    ].sort(),
  );
  assert.equal(f.zurueckgestellt, 1, 'Eltern mit offener Unteraufgabe bleibt stehen');
  assert.ok(!schluessel.includes(`aufgabe:${ids.anna}`), 'keine Aufgaben anderer Konten');
});

test('Vorwarnung: 30 Tage, gruppiert, vertrauliche ohne Titel, ohne Recht „vertraulich“ verdeckt', () => {
  const k = kontext(db, haupt, janId);
  const v = vorschau(k, TAG);
  const aufg = v.gruppen.find((g) => g.art === 'aufgabe')!;
  assert.equal(aufg.anzahl, 5);
  const titel = new Map(aufg.eintraege.map((e) => [e.id, e.titel]));
  assert.equal(titel.get(ids.bald), 'Bald faellige Notiz');
  assert.equal(titel.get(ids.geheim), null);
  assert.ok(!titel.has(ids.jung));
  assert.equal(v.zurueckgestellt, 1);
  assert.match(v.gruppen.find((g) => g.art === 'personalakte')!.eintraege[0].titel!, /Mara Muster \(1 Eintrag\)/);
  const verdeckt = vorschau({ ...k, verdecken: true }, TAG);
  assert.equal(verdeckt.gruppen.find((g) => g.art === 'gespraech')!.eintraege[0].titel, null);
  assert.equal(verdeckt.gruppen.find((g) => g.art === 'aufgabe')!.eintraege.find((e) => e.id === ids.bald)!.titel, 'Bald faellige Notiz');
  // Anna sieht nur ihre eigene Aufgabe
  const va = vorschau(kontext(db, haupt, annaId), TAG);
  assert.deepEqual(
    va.gruppen.flatMap((g) => g.eintraege.map((e) => e.id)),
    [ids.anna],
  );
});

test('Aufschub um ein Jahr mit Grund: verschiebt das Löschdatum, Vermerk im Verlauf', () => {
  const k = kontext(db, haupt, janId);
  assert.throws(() => schiebeAuf(k, 'aufgabe', ids.alt, '', TAG), /Grund/);
  assert.throws(() => schiebeAuf(k, 'aufgabe', ids.anna, 'Fremde Aufgabe', TAG), /nicht gefunden/);
  assert.throws(() => schiebeAuf(k, 'entscheidung', 1, 'Frist nie', TAG), /keine Löschfrist/);
  const r = schiebeAuf(k, 'aufgabe', ids.alt, 'Gewährleistung läuft noch', TAG);
  assert.equal(r.bis, plusMonate(TAG, 12));
  const verlauf = repo.listeEintraege(k, ids.alt);
  assert.match(verlauf[0].text, /Löschung aufgeschoben bis .*: Gewährleistung läuft noch/);
  const grund = db.prepare('SELECT grund FROM loeschaufschub WHERE user_id = ? AND objekt_id = ?').get(janId, ids.alt) as { grund: string };
  assert.ok(!grund.grund.includes('Gewährleistung'), 'Grund verschlüsselt');
  assert.ok(!faelligBis(db, janId, leseFristen(db), TAG).eintraege.some((e) => e.id === ids.alt && e.art === 'aufgabe'));
});

test('Täglicher Lauf: löscht nur Fälliges, einmal pro Tag, Mail nur für Neues und nur mit Erinnerung', async () => {
  const k = kontext(db, haupt, janId);
  setzeEmail(db, haupt, janId, 'jan@example.org');
  setzeErinnerung(k, true);
  const mails: Nachricht[] = [];
  const senden = async (n: Nachricht) => {
    mails.push(n);
  };
  // vor 6 Uhr passiert nichts
  const frueh = await taeglicherLauf(db, haupt, { jetzt: new Date(`${TAG}T03:00:00Z`), senden });
  assert.equal(frueh.konten, 0);

  const r = await taeglicherLauf(db, haupt, { jetzt: um10(TAG), senden });
  assert.equal(r.konten, 3);
  assert.equal(r.geloescht, 6, 'baum, baumKind, gAlt, personalakte, karteAlt (jan) und annas Aufgabe');
  const gibt = (tabelle: string, id: number) => !!db.prepare(`SELECT 1 FROM ${tabelle} WHERE id = ?`).get(id);
  assert.ok(!gibt('tasks', ids.baum) && !gibt('tasks', ids.baumKind), 'erledigter Baum gelöscht');
  assert.equal((db.prepare('SELECT count(*) n FROM entries WHERE task_id = ?').get(ids.baumKind) as { n: number }).n, 0, 'Verlauf per Kaskade');
  assert.ok(gibt('tasks', ids.eltern) && gibt('tasks', ids.kindOffen), 'Eltern mit offener Unteraufgabe bleibt');
  assert.ok(gibt('tasks', ids.alt), 'aufgeschoben');
  assert.ok(gibt('tasks', ids.jung) && gibt('tasks', ids.bald) && gibt('tasks', ids.geheim));
  assert.ok(!gibt('gespraeche', ids.gAlt) && gibt('gespraeche', ids.gNeu));
  assert.ok(!gibt('zielkarten', ids.karteAlt) && gibt('zielkarten', ids.karteNeu));
  assert.equal((db.prepare('SELECT count(*) n FROM personalakte WHERE person_id = ?').get(ids.person) as { n: number }).n, 0);
  assert.ok(gibt('persons', ids.person), 'die Person selbst bleibt');
  assert.ok(!gibt('tasks', ids.anna), 'Annas Aufgabe in ihrem Lauf gelöscht');

  assert.equal(mails.length, 1, 'nur Jan hat die Erinnerung eingeschaltet');
  assert.equal(mails[0].an, 'jan@example.org');
  assert.match(mails[0].text, /2 × Erledigte und verworfene Aufgaben/);
  assert.ok(!mails[0].text.includes('Bald faellige') && !mails[0].html!.includes('Geheime'), 'keine Titel in der Mail');
  assert.match(mails[0].html!, /Wird gelöscht/);

  // am selben Tag nicht noch einmal
  const nochmal = await taeglicherLauf(db, haupt, { jetzt: um10(TAG), senden });
  assert.equal(nochmal.konten, 0);
  // am nächsten Tag: nichts Neues, keine Mail
  const morgen = await taeglicherLauf(db, haupt, { jetzt: um10(plusTage(TAG, 1)), senden });
  assert.equal(morgen.konten, 3);
  assert.equal(mails.length, 1);
  // ein neuer Eintrag in der Vorwarnung: neue Mail
  const neu = aufgabe(k, 'Neu in der Vorwarnung');
  erledigt(neu, plusTage(plusMonate(TAG, -24), 20));
  await taeglicherLauf(db, haupt, { jetzt: um10(plusTage(TAG, 2)), senden });
  assert.equal(mails.length, 2);
  assert.match(mails[1].text, /1 × Erledigte und verworfene Aufgaben/);
});

test('Löschen direkt: nichts Fälliges, nichts gelöscht', () => {
  const k = kontext(db, haupt, ottoId);
  const r = loescheFaellige(k, TAG);
  assert.equal(Object.values(r.je_art).reduce((s, n) => s + n, 0), 0);
});

// ---------- REST ----------

const jan = new Client();
const anna = new Client();

test('Datenauskunft: nur nach Passwort, Zip mit entschlüsselten eigenen Daten, protokolliert', async () => {
  await jan.anmeldenMitTotp('jan', pwJan);
  await anna.anmeldenMitTotp('anna', pwAnna);
  await anna.api('POST', '/api/aufgaben', { titel: 'Annas geheimes Projekt', rolle: 'S' });

  assert.equal((await jan.api('POST', '/api/datenschutz/auskunft', { passwort: 'falsch-falsch' })).status, 400);
  const r = await jan.api('POST', '/api/datenschutz/auskunft', { passwort: pwJan });
  assert.equal(r.status, 200);
  assert.match(r.headers.get('content-disposition')!, /attachment; filename="datenauskunft-jan-\d{4}-\d{2}-\d{2}\.zip"/);
  const dateien = entpacke(r.daten as Buffer);
  assert.deepEqual(Object.keys(dateien).sort(), ['daten.json', 'daten.md']);
  const d = JSON.parse(dateien['daten.json']);
  assert.equal(d.konto.benutzername, 'jan');
  assert.equal(d.konto.email, 'jan@example.org');
  const titel = d.aufgaben.map((a: { titel: string }) => a.titel);
  assert.ok(titel.includes('Junges Protokoll') && titel.includes('Geheime Personalsache'), 'entschlüsselt, auch vertrauliche');
  assert.ok(!JSON.stringify(d).includes('Annas'), 'keine Daten anderer Konten');
  assert.ok(!JSON.stringify(d).includes('v1:'), 'nichts mehr verschlüsselt');
  assert.equal(d.personen[0].name, 'Mara Muster');
  assert.equal(d.gespraeche[0].protokoll.titel, '1:1 Mara neu');
  assert.equal(d.zielkarten[0].inhalt.notiz, 'Zielkarte Mara');
  assert.equal(d.loeschaufschub[0].grund, 'Gewährleistung läuft noch');
  assert.ok(d.sicherheitsprotokoll.some((e: { ereignis: string }) => e.ereignis === 'anmeldung'));
  assert.ok(Array.isArray(d.vorhaben));
  for (const t of d.api_zugaenge) assert.equal(t.token, undefined);
  assert.match(dateien['daten.md'], /# Datenauskunft: jan/);
  assert.match(dateien['daten.md'], /Junges Protokoll/);
  const log = db.prepare("SELECT count(*) n FROM sicherheitslog WHERE ereignis = 'datenauskunft' AND user_id = ?").get(janId) as { n: number };
  assert.equal(log.n, 1);
});

test('Datenauskunft und Konto löschen nie mit API-Token', async () => {
  const t = await jan.api('POST', '/api/tokens', { name: 'test', rechte: ['lesen', 'schreiben', 'vertraulich'] });
  const token = t.daten.token as string;
  const mitToken = (pfad: string, body: unknown) =>
    fetch(basis + pfad, { method: 'POST', headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
  assert.equal((await mitToken('/api/datenschutz/auskunft', { passwort: pwJan })).status, 403);
  assert.equal((await mitToken('/api/datenschutz/konto-loeschen', { passwort: pwJan, benutzername: 'jan' })).status, 403);
  const v = await fetch(basis + '/api/datenschutz/vorschau', { headers: { Authorization: `Bearer ${token}` } });
  assert.equal(v.status, 200, 'Vorschau lesen geht mit Token');
  // Sitzung: Vorschau und Aufschub
  const s = await jan.api('GET', '/api/datenschutz/vorschau');
  assert.equal(s.status, 200);
  const e = s.daten.gruppen[0].eintraege[0];
  const a = await jan.api('POST', '/api/datenschutz/aufschieben', { art: s.daten.gruppen[0].art, id: e.id, grund: 'Noch in Prüfung' });
  assert.equal(a.status, 200);
  assert.ok(db.prepare("SELECT 1 FROM sicherheitslog WHERE ereignis = 'loeschung_aufgeschoben' AND user_id = ?").get(janId));
});

test('Konto selbst löschen: Passwort, Code, Benutzername; nicht als letzter Admin', async () => {
  assert.equal((await jan.api('POST', '/api/datenschutz/konto-loeschen', { passwort: pwJan, code: '123456', benutzername: 'jan' })).status, 409, 'letzter Admin');

  assert.equal((await anna.api('POST', '/api/datenschutz/konto-loeschen', { passwort: pwAnna, code: '000000', benutzername: 'jan' })).status, 400, 'falscher Name');
  assert.equal((await anna.api('POST', '/api/datenschutz/konto-loeschen', { passwort: 'falsch-falsch', code: '000000', benutzername: 'anna' })).status, 400);
  const falscherCode = await anna.api('POST', '/api/datenschutz/konto-loeschen', { passwort: pwAnna, code: '000000', benutzername: 'anna' });
  assert.equal(falscherCode.status, 400);
  assert.match(falscherCode.daten.fehler, /Code/);
  assert.ok(db.prepare('SELECT 1 FROM users WHERE id = ?').get(annaId), 'noch da');

  const r = await anna.api('POST', '/api/datenschutz/konto-loeschen', { passwort: pwAnna, code: code(anna.geheimnis, Date.now() + 30000), benutzername: 'anna' });
  assert.equal(r.status, 200);
  assert.ok(!db.prepare('SELECT 1 FROM users WHERE id = ?').get(annaId), 'Konto gelöscht');
  assert.equal((db.prepare('SELECT count(*) n FROM tasks WHERE user_id = ?').get(annaId) as { n: number }).n, 0);
  const log = db.prepare("SELECT akteur_id, details FROM sicherheitslog WHERE ereignis = 'konto_selbst_geloescht'").get() as { akteur_id: number; details: string };
  assert.equal(log.akteur_id, annaId);
  assert.equal(JSON.parse(log.details).benutzername, 'anna');
  assert.equal((await anna.api('GET', '/api/datenschutz/vorschau')).status, 401, 'abgemeldet');
});

test('Löschfristen in der Verwaltung: nur Admins mit Bestätigung, Vorschau nur als Zahl', async () => {
  const otto = new Client();
  await otto.anmeldenMitTotp('otto', pwOtto);
  assert.equal((await otto.api('GET', '/api/admin/datenschutz')).status, 403);
  assert.equal((await otto.api('PUT', '/api/admin/datenschutz', { fristen: { aufgabe: 12 } })).status, 403);

  const ohne = await jan.api('GET', '/api/admin/datenschutz');
  assert.equal(ohne.status, 403);
  assert.equal(ohne.daten.bestaetigen, true);
  assert.equal((await jan.api('POST', '/api/admin/bestaetigen', { code: code(jan.geheimnis, Date.now() + 30000) })).status, 200);
  const g = await jan.api('GET', '/api/admin/datenschutz');
  assert.equal(g.status, 200);
  assert.equal(g.daten.protokoll_tage, 180);
  assert.equal(typeof g.daten.vorschau.eintraege, 'number');
  assert.equal(typeof g.daten.vorschau.konten, 'number');
  assert.ok(!JSON.stringify(g.daten).includes('Bald faellige'), 'keine Inhalte');

  assert.equal((await jan.api('PUT', '/api/admin/datenschutz', { fristen: { aufgabe: 2 } })).status, 400);
  const p = await jan.api('PUT', '/api/admin/datenschutz', { fristen: { aufgabe: 36, entscheidung: 120 } });
  assert.equal(p.status, 200);
  assert.equal(p.daten.fristen.aufgabe, 36);
  assert.equal(p.daten.fristen.entscheidung, 120);
  const log = db.prepare("SELECT akteur_id, details FROM sicherheitslog WHERE ereignis = 'loeschfristen_geaendert'").get() as { akteur_id: number; details: string };
  assert.equal(log.akteur_id, janId);
  assert.deepEqual(JSON.parse(log.details), { aufgabe: 36, entscheidung: 120 });
});
