// Sicherung und Wiederherstellung: Server-API, Mac-Client (Ablage, Tagesabschluss-Trigger),
// lokale MCP-Werkzeuge im stdio-Server und Kommandozeile.

import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { createServer, type Server } from 'node:http';
import { mkdtempSync, readFileSync, readdirSync, rmSync, statSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { randomBytes } from 'node:crypto';
import { spawn } from 'node:child_process';
import { createInterface } from 'node:readline';
import { oeffneDb, type DB } from '../server/db.ts';
import { legeBenutzerAn } from '../server/auth.ts';
import { code } from '../server/totp.ts';
import { erstelleApp } from '../server/app.ts';
import { Verbindung } from '../mcp/verbindung.ts';
import { auflisten, auto, einspielen, erstellen, loeseDatei } from '../mcp/sicherung-lokal.ts';

let server: Server;
let db: DB;
let basis = '';
const dir = mkdtempSync(join(tmpdir(), 'aufgaben-sicherung-'));
const ablage = join(dir, 'ablage');
const haupt = randomBytes(32);
const pw = randomBytes(12).toString('base64url');
const pw2 = randomBytes(12).toString('base64url');
const MCP = join(import.meta.dirname, '..', 'mcp');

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
    return { status: res.status, daten: typ.includes('json') ? await res.json() : await res.text() };
  }
  async anmelden(name: string, passwort: string) {
    await this.api('POST', '/api/login', { benutzername: name, passwort });
    const v = await this.api('POST', '/api/totp/vorbereiten');
    await this.api('POST', '/api/totp/aktivieren', { code: code(v.daten.geheimnis) });
  }
  async token(rechte: string[]) {
    return (await this.api('POST', '/api/tokens', { name: rechte.join('+'), rechte })).daten.token as string;
  }
}

async function bearer(token: string, methode: string, pfad: string, body?: unknown) {
  const res = await fetch(basis + pfad, {
    method: methode,
    headers: { Authorization: `Bearer ${token}`, ...(body !== undefined ? { 'Content-Type': 'application/json' } : {}) },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const typ = res.headers.get('content-type') ?? '';
  return { status: res.status, headers: res.headers, daten: typ.includes('json') ? await res.json() : await res.text() };
}

const jan = new Client();
const anna = new Client();
const t: Record<string, string> = {};
let person = 0;
let geheim = 0;
let sicherung: any;

/** lokales Datum wie im Client */
const heute = () => {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
};

before(async () => {
  db = oeffneDb(dir);
  legeBenutzerAn(db, haupt, 'jan', pw, true);
  legeBenutzerAn(db, haupt, 'anna', pw2);
  server = createServer(erstelleApp({ db, webDir: join(dir, 'web'), hauptschluessel: haupt, totpPflicht: true }));
  await new Promise<void>((ok) => server.listen(0, '127.0.0.1', ok));
  const adr = server.address();
  basis = `http://127.0.0.1:${typeof adr === 'object' && adr ? adr.port : 0}`;

  await jan.anmelden('jan', pw);
  await anna.anmelden('anna', pw2);
  t.lesen = await jan.token(['lesen']);
  t.sicherung = await jan.token(['sicherung']);
  t.voll = await jan.token(['schreiben', 'vertraulich', 'sicherung']);
  t.ohneVertraulich = await jan.token(['schreiben', 'sicherung']);
  t.anna = await anna.token(['schreiben', 'vertraulich', 'sicherung']);

  person = (await jan.api('POST', '/api/personen', { name: 'Martina Muster', beziehung: 'mitarbeiter' })).daten.id;
  geheim = (await jan.api('POST', '/api/aufgaben', { titel: 'Geheimes Personalthema', rolle: 'P', vertraulich: true, notiz: 'streng geheim' })).daten.id;
  const d = (await jan.api('POST', '/api/aufgaben', { titel: 'IR-Playbook', rolle: 'S', wartet_auf_id: person, nachhaken: '2026-12-20', tags: ['ir'] })).daten.id;
  await jan.api('POST', `/api/aufgaben/${d}/verlauf`, { text: 'Entwurf liegt vor' });
  await jan.api('POST', `/api/aufgaben/${geheim}/verlauf`, { text: 'Gespräch geführt' });
  await jan.api('PUT', '/api/einstellungen/wochenziel%3A2026-W50%3AS', { value: 'Audit fertig' });
});

after(() => {
  server.close();
  db.close();
  rmSync(dir, { recursive: true, force: true });
});

test('Sicherung herunterladen: verschlüsselt, nur mit Recht sicherung', async () => {
  assert.equal((await bearer(t.lesen, 'GET', '/api/sicherung')).status, 403);
  const r = await bearer(t.sicherung, 'GET', '/api/sicherung');
  assert.equal(r.status, 200);
  assert.match(r.headers.get('content-disposition') ?? '', /attachment; filename="aufgaben-jan-.*\.sicherung\.json"/);
  sicherung = r.daten;
  assert.equal(sicherung.format, 'aufgaben-sicherung');
  assert.equal(sicherung.benutzer, 'jan');
  assert.deepEqual(sicherung.anzahl, { aufgaben: 2, eintraege: 2, personen: 1, einstellungen: 1 });
  assert.match(sicherung.daten, /^v1:/);
  const text = JSON.stringify(sicherung);
  for (const klartext of ['Geheimes', 'IR-Playbook', 'Martina', 'Entwurf', 'Audit']) assert.ok(!text.includes(klartext), klartext);
  const s = (await jan.api('GET', '/api/sicherung/status')).daten;
  assert.equal(s.durch, 'sicherung');
  assert.ok(s.zeit);
  // auch aus der Sitzung möglich
  assert.equal((await jan.api('GET', '/api/sicherung')).status, 200);
});

test('Prüfen ändert nichts und zeigt Sicherung und aktuellen Stand', async () => {
  await jan.api('POST', '/api/aufgaben', { titel: 'Nach der Sicherung', rolle: 'X' });
  const p = await bearer(t.sicherung, 'POST', '/api/sicherung/pruefen', sicherung);
  assert.equal(p.status, 200);
  assert.equal(p.daten.anzahl.aufgaben, 2);
  assert.equal(p.daten.aktuell.aufgaben, 3);
});

test('Einspielen nur mit allen Rechten und Bestätigung', async () => {
  const body = { sicherung, bestaetigung: 'ALLES ERSETZEN' };
  assert.equal((await bearer(t.sicherung, 'POST', '/api/sicherung/einspielen', body)).status, 403);
  const ohne = await bearer(t.ohneVertraulich, 'POST', '/api/sicherung/einspielen', body);
  assert.equal(ohne.status, 403);
  assert.match(ohne.daten.fehler, /vertraulich/);
  assert.equal((await bearer(t.voll, 'POST', '/api/sicherung/einspielen', { sicherung })).status, 400);
  assert.equal((await bearer(t.voll, 'POST', '/api/sicherung/einspielen', { sicherung, bestaetigung: 'ja' })).status, 400);
});

test('Einspielen stellt den Stand exakt wieder her', async () => {
  const vorher = (await jan.api('GET', '/api/aufgaben?status=alle')).daten;
  // Stand verändern: löschen, ändern, neue Person, Einstellung löschen
  for (const a of vorher) await jan.api('DELETE', `/api/aufgaben/${a.id}`);
  await jan.api('PATCH', `/api/personen/${person}`, { name: 'Umbenannt' });
  await jan.api('PUT', '/api/einstellungen/wochenziel%3A2026-W50%3AS', { value: null });

  const r = await bearer(t.voll, 'POST', '/api/sicherung/einspielen', { sicherung, bestaetigung: 'ALLES ERSETZEN' });
  assert.equal(r.status, 200, JSON.stringify(r.daten));
  assert.equal(r.daten.anzahl.aufgaben, 2);

  const nachher = (await jan.api('GET', '/api/aufgaben?status=alle')).daten;
  assert.equal(nachher.length, 2);
  const personen = (await jan.api('GET', '/api/personen')).daten;
  assert.deepEqual(personen.map((p: any) => p.name), ['Martina Muster']);
  const ir = nachher.find((a: any) => a.titel === 'IR-Playbook');
  assert.equal(ir.wartet_auf_id, personen[0].id, 'Personenbezug neu zugeordnet');
  assert.equal(ir.status, 'wartet');
  assert.deepEqual(ir.tags, ['ir']);
  assert.equal(ir.created_at, vorher.find((a: any) => a.titel === 'IR-Playbook').created_at, 'Zeitstempel bleiben');
  assert.equal((await jan.api('GET', `/api/aufgaben/${ir.id}/verlauf`)).daten[0].text, 'Entwurf liegt vor');
  const g = nachher.find((a: any) => a.titel === 'Geheimes Personalthema');
  assert.equal(g.vertraulich, true);
  assert.equal(g.notiz, 'streng geheim');
  assert.equal((await jan.api('GET', '/api/einstellungen/wochenziel%3A2026-W50%3AS')).daten.value, 'Audit fertig');
  const roh = db.prepare('SELECT titel FROM tasks WHERE id = ?').get(ir.id) as { titel: string };
  assert.match(roh.titel, /^v1:/, 'weiterhin verschlüsselt gespeichert');
  const log = db.prepare("SELECT details FROM sicherheitslog WHERE ereignis = 'sicherung_eingespielt'").all() as { details: string }[];
  assert.equal(log.length, 1, 'im Sicherheitsprotokoll');
  assert.equal(JSON.parse(log[0].details).aufgaben, 2);
});

test('Fremde, manipulierte und unbekannte Sicherungen werden abgelehnt', async () => {
  assert.equal((await bearer(t.anna, 'POST', '/api/sicherung/pruefen', sicherung)).status, 400, 'anderer Benutzer');
  const anna0 = (await bearer(t.anna, 'GET', '/api/aufgaben?status=alle')).daten.length;
  assert.equal((await bearer(t.anna, 'POST', '/api/sicherung/einspielen', { sicherung, bestaetigung: 'ALLES ERSETZEN' })).status, 400);
  assert.equal((await bearer(t.anna, 'GET', '/api/aufgaben?status=alle')).daten.length, anna0, 'nichts verändert');

  const zeit = { ...sicherung, erstellt: '2020-01-01T00:00:00.000Z' };
  assert.equal((await bearer(t.voll, 'POST', '/api/sicherung/pruefen', zeit)).status, 400, 'Zeitpunkt ist authentifiziert');
  const roh = Buffer.from(sicherung.daten.slice(3), 'base64');
  roh[roh.length - 1] ^= 1;
  assert.equal((await bearer(t.voll, 'POST', '/api/sicherung/pruefen', { ...sicherung, daten: 'v1:' + roh.toString('base64') })).status, 400);
  assert.equal((await bearer(t.voll, 'POST', '/api/sicherung/pruefen', { ...sicherung, format: 'x' })).status, 400);
  assert.equal((await bearer(t.voll, 'POST', '/api/sicherung/pruefen', { ...sicherung, schema: 999 })).status, 400);
});

test('Mac-Client: Ablage im Benutzerverzeichnis, Rechte 0700/0600, Aufbewahrung', async () => {
  process.env.AUFGABEN_URL = basis;
  process.env.AUFGABEN_TOKEN = t.voll;
  process.env.AUFGABEN_SICHERUNG_DIR = ablage;
  process.env.AUFGABEN_SICHERUNG_BEHALTEN = '3';
  delete process.env.AUFGABEN_SSH;
  const v = new Verbindung();
  const s = await erstellen(v);
  assert.ok(s.datei.startsWith(ablage));
  assert.equal(statSync(ablage).mode & 0o777, 0o700);
  assert.equal(statSync(s.datei).mode & 0o777, 0o600);
  assert.equal(JSON.parse(readFileSync(s.datei, 'utf8')).format, 'aufgaben-sicherung');
  for (let i = 0; i < 3; i++) {
    await new Promise((r) => setTimeout(r, 1100)); // Dateiname mit Sekunden
    await erstellen(v);
  }
  assert.equal(auflisten().length, 3, 'älteste gelöscht');
  assert.ok(!readdirSync(ablage).some((n) => n.endsWith('.tmp')));
  assert.throws(() => loeseDatei('../geheim.sicherung.json', true));
  assert.throws(() => loeseDatei('/etc/passwd', true));
  process.env.AUFGABEN_SICHERUNG_BEHALTEN = '60';
});

test('Tagesabschluss löst die Sicherung genau einmal aus', async () => {
  const v = new Verbindung();
  rmSync(ablage, { recursive: true, force: true });
  assert.equal(await auto(v), null, 'ohne Tagesabschluss keine Sicherung');
  const key = `/api/einstellungen/${encodeURIComponent(`tagesabschluss:${heute()}`)}`;
  await jan.api('PUT', key, { value: new Date().toISOString() });
  const s = await auto(v);
  assert.ok(s?.name.endsWith('-tagesabschluss.sicherung.json'));
  assert.equal(await auto(v), null, 'zweiter Lauf: schon gesichert');
  await new Promise((r) => setTimeout(r, 1100));
  await jan.api('PUT', key, { value: new Date().toISOString() }); // erneuter Tagesabschluss
  assert.ok(await auto(v));
  assert.equal(auflisten().length, 2);
});

test('Mac-Client: Einspielen sichert vorher den aktuellen Stand', async () => {
  const v = new Verbindung();
  const quelle = auflisten()[0].datei;
  await jan.api('POST', '/api/aufgaben', { titel: 'Wird überschrieben', rolle: 'X' });
  const r = await einspielen(v, quelle);
  assert.match(r.vorher_gesichert, /-vor-einspielen\.sicherung\.json$/);
  const titel = (await jan.api('GET', '/api/aufgaben?status=alle')).daten.map((a: any) => a.titel);
  assert.ok(!titel.includes('Wird überschrieben'));
});

async function stdio(token: string, nachrichten: object[], erwartet: number) {
  const kind = spawn(process.execPath, [join(MCP, 'stdio.ts')], {
    env: { ...process.env, AUFGABEN_URL: basis, AUFGABEN_TOKEN: token, AUFGABEN_SICHERUNG_DIR: ablage, AUFGABEN_SSH: '' },
    stdio: ['pipe', 'pipe', 'ignore'],
  });
  const antworten = new Map<number, any>();
  const fertig = new Promise<void>((ok) =>
    createInterface({ input: kind.stdout! }).on('line', (l) => {
      const a = JSON.parse(l);
      antworten.set(a.id, a);
      if (antworten.size === erwartet) ok();
    }),
  );
  for (const n of nachrichten) kind.stdin!.write(JSON.stringify({ jsonrpc: '2.0', ...n }) + '\n');
  await Promise.race([fertig, new Promise((_, nein) => setTimeout(() => nein(new Error('Zeitüberschreitung')), 10000).unref())]);
  kind.stdin!.end();
  await new Promise((ok) => kind.once('exit', ok));
  return antworten;
}

test('stdio: lokale Sicherungswerkzeuge nur mit Recht sicherung', async () => {
  const ohne = await stdio(t.lesen, [{ id: 1, method: 'tools/list' }, { id: 2, method: 'tools/call', params: { name: 'sicherung_erstellen', arguments: {} } }], 2);
  assert.ok(!ohne.get(1).result.tools.some((w: any) => w.name.startsWith('sicherung')));
  assert.equal(ohne.get(2).result.isError, true);

  const vorher = auflisten().length;
  const mit = await stdio(
    t.voll,
    [
      { id: 1, method: 'tools/list' },
      { id: 2, method: 'tools/call', params: { name: 'sicherung_erstellen', arguments: {} } },
      { id: 3, method: 'tools/call', params: { name: 'sicherung_pruefen', arguments: { datei: '../../etc/passwd' } } },
      { id: 4, method: 'tools/call', params: { name: 'sicherung_einspielen', arguments: { datei: auflisten()[0].name, bestaetigung: 'ja' } } },
    ],
    4,
  );
  const namen = mit.get(1).result.tools.map((w: any) => w.name);
  for (const n of ['sicherung_erstellen', 'sicherungen_auflisten', 'sicherung_pruefen', 'sicherung_einspielen']) assert.ok(namen.includes(n), n);
  const einspielen = mit.get(1).result.tools.find((w: any) => w.name === 'sicherung_einspielen');
  assert.equal(einspielen.annotations.destructiveHint, true);
  assert.equal(mit.get(2).result.isError, undefined, mit.get(2).result.content[0].text);
  assert.match(JSON.parse(mit.get(2).result.content[0].text).gespeichert, /\.sicherung\.json$/);
  assert.equal(auflisten().length, vorher + 1);
  assert.equal(mit.get(3).result.isError, true, 'nur Dateien aus der Ablage');
  assert.equal(mit.get(4).result.isError, true, 'ohne Bestätigung kein Einspielen');
});

test('Kommandozeile: erstellen, liste, einspielen fragt ohne --ja nur nach', async () => {
  const env = { ...process.env, AUFGABEN_URL: basis, AUFGABEN_TOKEN: t.voll, AUFGABEN_SICHERUNG_DIR: ablage, AUFGABEN_SSH: '' };
  // asynchron, sonst blockiert der Test den Server im selben Prozess
  const lauf = (...args: string[]) =>
    new Promise<{ status: number | null; stdout: string; stderr: string }>((ok) => {
      const k = spawn(process.execPath, [join(MCP, 'sicherung.ts'), ...args], { env });
      let stdout = '';
      let stderr = '';
      k.stdout.on('data', (d) => (stdout += d));
      k.stderr.on('data', (d) => (stderr += d));
      k.on('exit', (status) => ok({ status, stdout, stderr }));
    });
  const e = await lauf('erstellen');
  assert.equal(e.status, 0, e.stderr);
  assert.match(e.stdout, /^Gesichert: /);
  const l = await lauf('liste');
  assert.match(l.stdout, /\.sicherung\.json/);
  const anzahl = (db.prepare("SELECT count(*) n FROM tasks WHERE user_id = (SELECT id FROM users WHERE benutzername = 'jan')").get() as { n: number }).n;
  const ohneJa = await lauf('einspielen', auflisten().at(-1)!.datei);
  assert.equal(ohneJa.status, 2);
  assert.match(ohneJa.stdout, /--ja/);
  assert.equal((db.prepare("SELECT count(*) n FROM tasks WHERE user_id = (SELECT id FROM users WHERE benutzername = 'jan')").get() as { n: number }).n, anzahl);
});
