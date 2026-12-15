// Notizbuch-Scan: Upload, Doppel-Erkennung, Leser über MCP (Recht scan), Prüfung des Ergebnisses,
// Abschluss, Trennung der Benutzer, verschlüsselte Ablage.

import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { createServer, type Server } from 'node:http';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { randomBytes } from 'node:crypto';
import { oeffneDb, type DB } from '../server/db.ts';
import { legeBenutzerAn } from '../server/auth.ts';
import { code } from '../server/totp.ts';
import { erstelleApp } from '../server/app.ts';
import { MCP_PFAD } from '../server/mcp.ts';
import { raeumeScansAuf } from '../server/scans.ts';

let server: Server;
let db: DB;
let basis = '';
const dir = mkdtempSync(join(tmpdir(), 'aufgaben-scan-'));
const haupt = randomBytes(32);
const pw = randomBytes(12).toString('base64url');
const pw2 = randomBytes(12).toString('base64url');

class Client {
  cookie = '';
  async api(methode: string, pfad: string, body?: unknown) {
    const res = await fetch(basis + pfad, {
      method: methode,
      headers: { 'Content-Type': 'application/json', 'X-Aufgaben': '1', Cookie: this.cookie },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
    const sc = res.headers.get('set-cookie');
    if (sc) this.cookie = sc.split(';')[0];
    const typ = res.headers.get('content-type') ?? '';
    return { status: res.status, headers: res.headers, daten: typ.includes('json') ? await res.json() : Buffer.from(await res.arrayBuffer()) };
  }
  async anmeldenMitTotp(name: string, passwort: string) {
    await this.api('POST', '/api/login', { benutzername: name, passwort });
    const v = await this.api('POST', '/api/totp/vorbereiten');
    assert.equal((await this.api('POST', '/api/totp/aktivieren', { code: code(v.daten.geheimnis) })).status, 200);
  }
}

let rpc = 0;
async function werkzeug(token: string, name: string, args: Record<string, unknown> = {}) {
  const res = await fetch(basis + MCP_PFAD, {
    method: 'POST',
    headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ jsonrpc: '2.0', id: ++rpc, method: 'tools/call', params: { name, arguments: args } }),
  });
  const r = (await res.json()).result;
  return r as { content: { type: string; text?: string; data?: string; mimeType?: string }[]; isError?: boolean };
}
const json = (r: { content: { text?: string }[] }) => JSON.parse(r.content[0].text!);

// kleinstes gültiges JPEG-Grundgerüst (SOI + APP0 + EOI), reicht für Upload und Bild-Weitergabe
const jpeg = (n: number) => Buffer.concat([Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0, 16]), Buffer.from(`JFIF-${n}-`), randomBytes(64), Buffer.from([0xff, 0xd9])]);

const jan = new Client();
const anna = new Client();
let leserToken = '';
let lesenToken = '';
let aufgabeId = 0;
let geheimId = 0;
let scanId = 0;

before(async () => {
  db = oeffneDb(dir);
  legeBenutzerAn(db, haupt, 'jan', pw, true);
  legeBenutzerAn(db, haupt, 'anna', pw2);
  server = createServer(erstelleApp({ db, webDir: join(dir, 'web'), hauptschluessel: haupt, totpPflicht: true }));
  await new Promise<void>((ok) => server.listen(0, '127.0.0.1', ok));
  const adr = server.address();
  basis = `http://127.0.0.1:${typeof adr === 'object' && adr ? adr.port : 0}`;
  await jan.anmeldenMitTotp('jan', pw);
  await anna.anmeldenMitTotp('anna', pw2);
  leserToken = (await jan.api('POST', '/api/tokens', { name: 'Leser Mac', rechte: ['scan'] })).daten.token;
  lesenToken = (await jan.api('POST', '/api/tokens', { name: 'Nur lesen', rechte: ['lesen'] })).daten.token;
  aufgabeId = (await jan.api('POST', '/api/aufgaben', { titel: 'Budget 2027 Entwurf', rolle: 'C' })).daten.id;
  geheimId = (await jan.api('POST', '/api/aufgaben', { titel: 'Personalgespräch heikel', rolle: 'P', vertraulich: true })).daten.id;
});

after(() => {
  server.close();
  db.close();
  rmSync(dir, { recursive: true, force: true });
});

test('Upload: Foto verschlüsselt abgelegt, Doppel und falsche Formate abgelehnt', async () => {
  const bild = jpeg(1);
  const r = await jan.api('POST', '/api/scans', { bild: `data:image/jpeg;base64,${bild.toString('base64')}` });
  assert.equal(r.status, 201);
  assert.equal(r.daten.status, 'neu');
  scanId = r.daten.id;
  assert.equal((await jan.api('POST', '/api/scans', { bild: bild.toString('base64') })).status, 409, 'doppelt');
  assert.equal((await jan.api('POST', '/api/scans', { bild: Buffer.from('<svg/>').toString('base64') })).status, 415);
  const roh = db.prepare('SELECT bild FROM scans WHERE id = ?').get(scanId) as { bild: string };
  assert.match(roh.bild, /^v1:/);
  // dasselbe Foto bei einem anderen Benutzer ist kein Doppel (Hash ist benutzergebunden)
  assert.equal((await anna.api('POST', '/api/scans', { bild: bild.toString('base64') })).status, 201);
  const d = await jan.api('GET', '/api/daten');
  assert.deepEqual(d.daten.scans, { neu: 1, pruefen: 0, leser_zuletzt: null });
});

test('Leser: nur mit Recht scan, holt ab, bekommt Bild und Kontext ohne vertrauliche Titel', async () => {
  const ohne = await werkzeug(lesenToken, 'scans_abholen');
  assert.equal(ohne.isError, true);
  const anzahl = await fetch(`${basis}/api/scans/anzahl`, { headers: { Authorization: `Bearer ${leserToken}` } });
  assert.deepEqual(await anzahl.json(), { neu: 1, pruefen: 0 });

  const ab = json(await werkzeug(leserToken, 'scans_abholen'));
  assert.equal(ab.scans.length, 1);
  assert.equal(ab.scans[0].scan_id, scanId);
  assert.match(ab.anleitung, /Leser für Notizbuchseiten/);
  assert.equal(ab.schema.type, 'object');
  const geheim = ab.kontext.offene_aufgaben.find((a: { id: number }) => a.id === geheimId);
  assert.equal(geheim.titel, null);
  assert.ok(!JSON.stringify(ab).includes('heikel'));
  assert.ok(ab.kontext.rollen.some((r: { code: string }) => r.code === 'C'));

  // ein zweiter Leser bekommt den reservierten Scan nicht
  assert.equal(json(await werkzeug(leserToken, 'scans_abholen')).scans.length, 0);

  const bild = await werkzeug(leserToken, 'scan_bild', { scan_id: scanId });
  assert.equal(bild.content[0].type, 'image');
  assert.equal(bild.content[0].mimeType, 'image/jpeg');
  assert.ok(Buffer.from(bild.content[0].data!, 'base64').equals(jpeg(1).subarray(0, 0)) === false);

  // Annas Scan ist für Jans Leser unsichtbar
  const annaScan = (await anna.api('GET', '/api/scans')).daten[0].id;
  assert.equal((await werkzeug(leserToken, 'scan_bild', { scan_id: annaScan })).isError, true);
});

test('Ergebnis wird geprüft: fremde IDs abgelehnt, gültiges Ergebnis wird Vorschlag', async () => {
  const zeile = (z: Record<string, unknown> = {}) => ({
    roh: 'Budget 2027 Entwurf bis fr !',
    abschnitt: 'Jour fixe',
    markierung: 'kaestchen_offen',
    farbe: 'blau',
    art: 'nachtrag',
    aufgabe_id: aufgabeId,
    felder: { titel: 'Budget 2027 Entwurf', rolle: 'C', person: 'Chef', wartet_auf: null, faellig: '2026-12-18', prio: 1, tags: [] },
    unterpunkte: ['Zahlen aus Q3'],
    sicherheit: 0.9,
    hinweis: null,
    ...z,
  });
  const ergebnis = (zeilen: unknown[]) => ({ kopf: { datum: '2026-12-14', termin: 'Jour fixe Chef', rolle: 'C', person: 'Chef' }, zeilen, seitenhinweis: null });

  const falsch = await werkzeug(leserToken, 'vorschlaege_speichern', { scan_id: scanId, ergebnis: ergebnis([zeile({ aufgabe_id: 99999 })]) });
  assert.equal(falsch.isError, true);
  assert.match(falsch.content[0].text!, /aufgabe_id/);
  const art = await werkzeug(leserToken, 'vorschlaege_speichern', { scan_id: scanId, ergebnis: ergebnis([zeile({ art: 'quatsch' })]) });
  assert.equal(art.isError, true);

  const ok = await werkzeug(leserToken, 'vorschlaege_speichern', {
    scan_id: scanId,
    ergebnis: ergebnis([zeile(), zeile({ roh: 'Idee Newsletter', art: 'notiz', aufgabe_id: null, markierung: 'strich', felder: { titel: null, rolle: 'Q', person: null, wartet_auf: null, faellig: null, prio: 0, tags: [] } })]),
  });
  assert.equal(ok.isError, undefined);
  assert.equal(json(ok).zeilen, 2);

  const s = await jan.api('GET', `/api/scans/${scanId}`);
  assert.equal(s.daten.status, 'vorschlag');
  assert.equal(s.daten.ergebnis.zeilen[0].aufgabe_id, aufgabeId);
  assert.equal(s.daten.ergebnis.zeilen[1].felder.rolle, null, 'unbekannte Rolle wird weggelassen');
  assert.equal(s.daten.seite.termin, 'Jour fixe Chef');
  const roh = db.prepare('SELECT ergebnis FROM scans WHERE id = ?').get(scanId) as { ergebnis: string };
  assert.match(roh.ergebnis, /^v1:/);
  assert.equal((await jan.api('GET', '/api/daten')).daten.scans.pruefen, 1);
});

test('Foto abrufen, beim Abschluss Foto sofort weg, Löschen nur eigene', async () => {
  const b = await jan.api('GET', `/api/scans/${scanId}/bild`);
  assert.equal(b.status, 200);
  assert.equal(b.headers.get('content-type'), 'image/jpeg');
  assert.ok((b.daten as Buffer).equals(jpeg(1)) || (b.daten as Buffer).subarray(0, 3).equals(Buffer.from([0xff, 0xd8, 0xff])));

  // Abschluss nur aus der Sitzung, nicht per Token
  const perToken = await fetch(`${basis}/api/scans/${scanId}/abschliessen`, { method: 'POST', headers: { Authorization: `Bearer ${leserToken}` } });
  assert.equal(perToken.status, 403);
  assert.equal((await jan.api('POST', `/api/scans/${scanId}/abschliessen`)).daten.status, 'erledigt');

  const roh = db.prepare('SELECT bild FROM scans WHERE id = ?').get(scanId) as { bild: string | null };
  assert.equal(roh.bild, null, 'Foto in der Datenbank gelöscht');
  assert.equal(raeumeScansAuf(db), 0);
  assert.equal((await jan.api('GET', `/api/scans/${scanId}/bild`)).status, 410);
  assert.equal((await jan.api('GET', `/api/scans/${scanId}`)).daten.bild_vorhanden, false);
  assert.equal((await jan.api('GET', `/api/scans/${scanId}`)).daten.zeilen, 2, 'Transkription bleibt');

  const annaScan = (await anna.api('GET', '/api/scans')).daten[0].id;
  assert.equal((await jan.api('DELETE', `/api/scans/${annaScan}`)).status, 404);
  assert.equal((await anna.api('DELETE', `/api/scans/${annaScan}`)).status, 200);
});

test('Nicht lesbar: trotzdem eine Aufgabe zum Prüfen, erneut erkennen möglich', async () => {
  const id = (await jan.api('POST', '/api/scans', { bild: jpeg(2).toString('base64') })).daten.id;
  json(await werkzeug(leserToken, 'scans_abholen'));
  await werkzeug(leserToken, 'scan_fehler', { scan_id: id, grund: 'unscharf' });
  const s = (await jan.api('GET', `/api/scans/${id}`)).daten;
  assert.equal(s.status, 'vorschlag', 'kein Fehler, sondern ein Vorschlag');
  assert.equal(s.hinweis, 'unscharf');
  assert.equal(s.ergebnis.zeilen.length, 1);
  assert.equal(s.ergebnis.zeilen[0].art, 'neu');
  assert.match(s.ergebnis.zeilen[0].felder.titel, /^Notizbuchseite nachlesen/);
  assert.equal(s.ergebnis.zeilen[0].sicherheit, 0);
  assert.equal((await jan.api('POST', `/api/scans/${id}/neu`)).daten.status, 'neu');
});

test('Unleserliche Zeile ohne Titel bekommt trotzdem einen Titel', async () => {
  const id = (await jan.api('POST', '/api/scans', { bild: jpeg(3).toString('base64') })).daten.id;
  json(await werkzeug(leserToken, 'scans_abholen'));
  const zeile = (roh: string, art: string) => ({
    roh, abschnitt: null, markierung: 'kaestchen_offen', farbe: 'blau', art, aufgabe_id: null,
    felder: { titel: null, rolle: null, person: null, wartet_auf: null, faellig: null, prio: 0, tags: [] },
    unterpunkte: [], sicherheit: 0.2, hinweis: 'unleserlich',
  });
  const r = await werkzeug(leserToken, 'vorschlaege_speichern', {
    scan_id: id,
    ergebnis: { kopf: { datum: null, termin: null, rolle: null, person: null }, zeilen: [zeile('', 'neu'), zeile('Angebot [?] prüfen', 'frage'), zeile('Gesprächsnotiz', 'notiz')], seitenhinweis: null },
  });
  assert.notEqual(r.isError, true, JSON.stringify(r));
  const z = (await jan.api('GET', `/api/scans/${id}`)).daten.ergebnis.zeilen;
  assert.equal(z[0].felder.titel, 'Unleserliche Zeile nachlesen');
  assert.equal(z[1].felder.titel, 'Angebot [?] prüfen');
  assert.equal(z[2].felder.titel, null, 'Notizen bleiben ohne Titel');
});

test('Dokumentation: nur mit Sitzung, README und Konzept nur für Admins', async () => {
  const ohne = await fetch(`${basis}/api/doku`, { headers: { 'X-Aufgaben': '1' } });
  assert.equal(ohne.status, 401);
  const perToken = await fetch(`${basis}/api/doku/api`, { headers: { Authorization: `Bearer ${lesenToken}` } });
  assert.equal(perToken.status, 403, 'nicht per API-Token');

  const janListe = (await jan.api('GET', '/api/doku')).daten as { id: string }[];
  assert.ok(janListe.some((d) => d.id === 'konzept'));
  const annaListe = (await anna.api('GET', '/api/doku')).daten as { id: string }[];
  assert.ok(annaListe.some((d) => d.id === 'scan'));
  assert.ok(!annaListe.some((d) => d.id === 'konzept' || d.id === 'readme'));
  assert.equal((await anna.api('GET', '/api/doku/konzept')).status, 404);
  assert.equal((await anna.api('GET', '/api/doku/..%2FKONZEPT.md')).status, 404);

  const d = (await anna.api('GET', '/api/doku/scan')).daten;
  assert.match(d.text, /^# /);
  assert.equal(d.verweise['api.md'], 'api');
  assert.equal(d.verweise['KONZEPT.md'], undefined, 'kein Verweis auf Admin-Dokumente');
  assert.equal((await jan.api('GET', '/api/doku/scan')).daten.verweise['KONZEPT.md'], 'konzept');
});

test('Einrichtungspaket: nur mit Sitzung, gültiges Zip mit Plugin, Skills, MCP-Client und Server-Adresse', async () => {
  assert.equal((await fetch(`${basis}/api/einrichtung/paket`, { headers: { 'X-Aufgaben': '1' } })).status, 401);
  assert.equal((await fetch(`${basis}/api/einrichtung/paket`, { headers: { Authorization: `Bearer ${lesenToken}` } })).status, 403);
  const r = await anna.api('GET', '/api/einrichtung/paket');
  assert.equal(r.status, 200);
  assert.equal(r.headers.get('content-type'), 'application/zip');
  const zip = r.daten as Buffer;
  assert.equal(zip.readUInt32LE(0), 0x04034b50, 'Zip-Signatur');
  const text = zip.toString('latin1');
  for (const n of [
    'Aufgaben-Claude/.claude-plugin/plugin.json',
    'Aufgaben-Claude/.claude-plugin/marketplace.json',
    'Aufgaben-Claude/.mcp.json',
    'Aufgaben-Claude/skills/einrichten/SKILL.md',
    'Aufgaben-Claude/mcp/stdio.ts',
    'Aufgaben-Claude/leser/leser.sh',
    'Aufgaben-Claude/werkzeuge/einrichtung.ts',
    'Aufgaben-Claude/server.json',
  ])
    assert.ok(text.includes(n), n);
  assert.ok(!/data\/|\.env|master|aufgaben\.db/.test(text.match(/Aufgaben-Claude\/[^\u0000-\u001f]*/g)!.join('\n')), 'keine Daten oder Schlüssel im Paket');
});

test('Leser meldet ein Lebenszeichen bei der Vorprüfung', async () => {
  const r = await fetch(`${basis}/api/scans/anzahl`, { headers: { Authorization: `Bearer ${leserToken}` } });
  assert.equal(r.status, 200);
  const zuletzt = (await jan.api('GET', '/api/daten')).daten.scans.leser_zuletzt;
  assert.ok(zuletzt && Date.now() - new Date(zuletzt).getTime() < 60000);
  assert.equal((await anna.api('GET', '/api/daten')).daten.scans.leser_zuletzt, null, 'nur beim eigenen Konto');
});

test('Prompts: Vorlagen, eigene speichern (getrennt je Benutzer), zurücksetzen, nur Sitzung', async () => {
  assert.equal((await fetch(`${basis}/api/prompts`, { headers: { Authorization: `Bearer ${lesenToken}` } })).status, 403);
  const start = (await jan.api('GET', '/api/prompts')).daten as { id: string; titel: string; text: string }[];
  assert.ok(start.some((p) => p.id === 'morgen'));
  const eigen = [...start.slice(0, 2), { id: 'eigen-1', titel: 'Angebote', beschreibung: '', text: 'Ich bin {{NAME}}.\n{{IMPORTFORMAT}}' }];
  assert.equal((await jan.api('PUT', '/api/prompts', { prompts: eigen })).status, 200);
  assert.deepEqual(((await jan.api('GET', '/api/prompts')).daten as { id: string }[]).map((p) => p.id), [start[0].id, start[1].id, 'eigen-1']);
  assert.equal(((await anna.api('GET', '/api/prompts')).daten as unknown[]).length, start.length, 'andere Benutzer unberührt');
  const roh = db.prepare("SELECT value FROM settings WHERE key = 'prompts'").get() as { value: string };
  assert.match(roh.value, /^v1:/, 'verschlüsselt gespeichert');
  assert.equal((await jan.api('PUT', '/api/prompts', { prompts: [{ id: 'x', titel: '', text: 'x' }] })).status, 400);
  assert.equal(((await jan.api('DELETE', '/api/prompts')).daten as unknown[]).length, start.length);
});

test('Bild-Import ohne App: per API-Token (schreiben) und MCP scan_hochladen, Stand per scans_status', async () => {
  const schreibToken = (await jan.api('POST', '/api/tokens', { name: 'Kollege Claude', rechte: ['schreiben'] })).daten.token;
  const perApi = await fetch(`${basis}/api/scans`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${schreibToken}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ bild: jpeg(10).toString('base64') }),
  });
  assert.equal(perApi.status, 201);
  const perLesen = await fetch(`${basis}/api/scans`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${lesenToken}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ bild: jpeg(11).toString('base64') }),
  });
  assert.equal(perLesen.status, 403, 'nur mit Recht schreiben');

  const groesser = Buffer.concat([jpeg(12), randomBytes(3 * 1024 * 1024)]); // über der alten 1-MB-Grenze des MCP-Pfads
  const r = await werkzeug(schreibToken, 'scan_hochladen', { bild: `data:image/jpeg;base64,${groesser.toString('base64')}` });
  assert.notEqual(r.isError, true, JSON.stringify(r).slice(0, 200));
  const id = json(r).scan_id;
  const stand = json(await werkzeug(schreibToken, 'scans_status'));
  assert.ok(stand.some((s: { scan_id: number; status: string }) => s.scan_id === id && s.status === 'neu'));
  assert.equal((await werkzeug(lesenToken, 'scan_hochladen', { bild: jpeg(13).toString('base64') })).isError, true);
});
