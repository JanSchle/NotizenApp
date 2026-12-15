// Alltagsfunktionen, Teil C: Personalakte, Schnellerfassung (Siri, Kurzbefehle), Push ohne Inhalt.
// Es werden keine echten Push-Dienste aufgerufen: die Sendefunktion ist überall ersetzt. Nur erfundene Namen.

import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { createServer, type Server } from 'node:http';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { randomBytes, verify } from 'node:crypto';
import { oeffneDb, type DB } from '../server/db.ts';
import { kontext, legeBenutzerAn } from '../server/auth.ts';
import { erstelleApp } from '../server/app.ts';
import { legeTokenAn } from '../server/tokens.ts';
import { mcpVerarbeite } from '../server/mcp.ts';
import * as repo from '../server/repo.ts';
import { oeffentlichAusPunkt, pruefeEndpunkt, vapidJwt, vapidSchluessel, type PushSender } from '../server/alltag/webpush.ts';
import { inhalt, morgenText, pushJob, setzeSender, zuweisungText } from '../server/alltag/push.ts';

let server: Server;
let db: DB;
let basis = '';
const dir = mkdtempSync(join(tmpdir(), 'aufgaben-alltag-c-'));
const haupt = randomBytes(32);
const pw = randomBytes(12).toString('base64url');
const JAHR = new Date().getFullYear();

class Client {
  cookie = '';
  token = '';
  async api(methode: string, pfad: string, body?: unknown, extra: Record<string, string> = {}) {
    const res = await fetch(basis + pfad, {
      method: methode,
      headers: {
        'Content-Type': 'application/json',
        ...(this.token ? { Authorization: `Bearer ${this.token}` } : { 'X-Aufgaben': '1', Cookie: this.cookie }),
        ...extra,
      },
      body: body === undefined ? undefined : typeof body === 'string' ? body : JSON.stringify(body),
    });
    const sc = res.headers.get('set-cookie');
    if (sc) this.cookie = sc.split(';')[0];
    const typ = res.headers.get('content-type') ?? '';
    return { status: res.status, typ, daten: typ.includes('json') ? await res.json() : await res.text() };
  }
}

const jan = new Client(); // Sitzung
const lesen = new Client(); // Token ohne „vertraulich“
const voll = new Client(); // Token mit „vertraulich“
const siri = new Client(); // Token mit „schreiben“
let janId = 0;
let mayaId = 0;

before(async () => {
  db = oeffneDb(dir);
  janId = legeBenutzerAn(db, haupt, 'jan', pw, false, { anzeigename: 'Jan' }).id;
  mayaId = legeBenutzerAn(db, haupt, 'maya', randomBytes(12).toString('base64url'), false, { anzeigename: 'Max' }).id;
  server = createServer(erstelleApp({ db, webDir: join(dir, 'web'), hauptschluessel: haupt }));
  await new Promise<void>((ok) => server.listen(0, '127.0.0.1', ok));
  const adr = server.address();
  basis = `http://127.0.0.1:${typeof adr === 'object' && adr ? adr.port : 0}`;
  assert.equal((await jan.api('POST', '/api/login', { benutzername: 'jan', passwort: pw })).status, 200);
  lesen.token = legeTokenAn(db, janId, { name: 'Nur lesen und schreiben', rechte: ['lesen', 'schreiben'] }).token;
  voll.token = legeTokenAn(db, janId, { name: 'Alles', rechte: ['lesen', 'schreiben', 'vertraulich'] }).token;
  siri.token = legeTokenAn(db, janId, { name: 'Kurzbefehl', rechte: ['lesen', 'schreiben'] }).token;
});

after(() => {
  setzeSender(null);
  server.close();
  db.close();
  rmSync(dir, { recursive: true, force: true });
});

// ---------- Personalakte ----------

test('Personalakte: ohne Recht „vertraulich“ 403, nur die Anzahl', async () => {
  const martina = (await jan.api('POST', '/api/personen', { name: 'Martina Muster', beziehung: 'mitarbeiter' })).daten;
  const r = await jan.api('POST', `/api/personen/${martina.id}/akte`, { art: 'feedback', titel: 'Gute Moderation im Workshop', text: 'Klar strukturiert' });
  assert.equal(r.status, 201);

  const g = await lesen.api('GET', `/api/personen/${martina.id}/akte`);
  assert.equal(g.status, 403);
  assert.match(g.daten.fehler, /vertraulich/);
  assert.equal((await lesen.api('POST', `/api/personen/${martina.id}/akte`, { art: 'notiz', titel: 'x' })).status, 403);
  assert.equal((await lesen.api('PATCH', `/api/akte/${r.daten.id}`, { titel: 'y' })).status, 403);
  assert.equal((await lesen.api('DELETE', `/api/akte/${r.daten.id}`)).status, 403);
  assert.equal((await lesen.api('GET', `/api/personen/${martina.id}/akte/zusammenfassung`)).status, 403);
  const n = await lesen.api('GET', `/api/personen/${martina.id}/akte/anzahl`);
  assert.equal(n.status, 200);
  assert.deepEqual(n.daten, { gesamt: 1, je_art: { ziel: 0, feedback: 1, notiz: 0, entwicklung: 0 } });
  assert.ok(!JSON.stringify(n.daten).includes('Moderation'));

  // mit Recht „vertraulich“ lesbar
  const v = await voll.api('GET', `/api/personen/${martina.id}/akte`);
  assert.equal(v.status, 200);
  assert.equal(v.daten[0].titel, 'Gute Moderation im Workshop');

  // verschlüsselt in der Datenbank
  const roh = db.prepare('SELECT titel, text FROM personalakte WHERE id = ?').get(r.daten.id) as { titel: string; text: string };
  assert.match(roh.titel, /^v1:/);
  assert.match(roh.text, /^v1:/);
});

test('Personalakte: anlegen, ändern, löschen, nur für Mitarbeiter', async () => {
  const p = (await jan.api('POST', '/api/personen', { name: 'Max Beispiel', beziehung: 'mitarbeiter' })).daten;
  const chef = (await jan.api('POST', '/api/personen', { name: 'Chefin Beispiel', beziehung: 'chef' })).daten;
  const nein = await jan.api('POST', `/api/personen/${chef.id}/akte`, { art: 'notiz', titel: 'geht nicht' });
  assert.equal(nein.status, 400);
  assert.match(nein.daten.fehler, /nur für Mitarbeiter/);

  const ziel = await jan.api('POST', `/api/personen/${p.id}/akte`, { art: 'ziel', datum: String(JAHR), titel: 'ISMS-Audit vorbereiten' });
  assert.equal(ziel.status, 201);
  assert.equal(ziel.daten.status, 'offen');
  assert.equal(ziel.daten.datum, String(JAHR));
  const fb = await jan.api('POST', `/api/personen/${p.id}/akte`, { art: 'feedback', datum: `${JAHR}-03-12`, titel: 'Lob vom Kunden', status: 'erreicht' });
  assert.equal(fb.daten.status, null, 'Status nur bei Zielen');
  assert.equal((await jan.api('POST', `/api/personen/${p.id}/akte`, { art: 'ziel', titel: 'x', status: 'vielleicht' })).status, 400);
  assert.equal((await jan.api('POST', `/api/personen/${p.id}/akte`, { art: 'quatsch', titel: 'x' })).status, 400);
  assert.equal((await jan.api('POST', `/api/personen/${p.id}/akte`, { art: 'notiz', titel: 'x', datum: '15.3.' })).status, 400);

  const ae = await jan.api('PATCH', `/api/akte/${ziel.daten.id}`, { status: 'teilweise', text: 'Zwei von drei Bereichen' });
  assert.equal(ae.status, 200);
  assert.equal(ae.daten.status, 'teilweise');
  assert.equal(ae.daten.titel, 'ISMS-Audit vorbereiten');
  assert.equal(ae.daten.text, 'Zwei von drei Bereichen');
  // Art wechseln: Status fällt weg
  assert.equal((await jan.api('PATCH', `/api/akte/${ziel.daten.id}`, { art: 'entwicklung' })).daten.status, null);
  assert.equal((await jan.api('PATCH', `/api/akte/${ziel.daten.id}`, { art: 'ziel', status: 'erreicht' })).daten.status, 'erreicht');

  assert.equal((await jan.api('DELETE', `/api/akte/${fb.daten.id}`)).status, 200);
  assert.equal((await jan.api('DELETE', `/api/akte/${fb.daten.id}`)).status, 404);
  const l = (await jan.api('GET', `/api/personen/${p.id}/akte`)).daten;
  assert.equal(l.length, 1);

  // fremde Einträge: 404
  const kMaya = kontext(db, haupt, mayaId);
  const fremdP = repo.erstellePerson(kMaya, { name: 'Fremd', beziehung: 'mitarbeiter' });
  assert.equal((await jan.api('GET', `/api/personen/${fremdP.id}/akte`)).status, 404);
});

test('Personalakte: Zusammenfassung fürs Jahresgespräch', async () => {
  const p = (await jan.api('POST', '/api/personen', { name: 'Martina Jahr', beziehung: 'mitarbeiter', kuerzel: 'MJ' })).daten;
  const neu = (e: Record<string, unknown>) => jan.api('POST', `/api/personen/${p.id}/akte`, e);
  await neu({ art: 'ziel', datum: String(JAHR), titel: 'Notfallhandbuch fertigstellen', status: 'erreicht' });
  await neu({ art: 'ziel', datum: String(JAHR), titel: 'Zertifizierung', status: 'verfehlt' });
  await neu({ art: 'feedback', datum: `${JAHR}-09-01`, titel: 'Zweites Feedback' });
  await neu({ art: 'feedback', datum: `${JAHR}-02-01`, titel: 'Erstes Feedback', text: 'sehr gut' });
  await neu({ art: 'entwicklung', datum: `${JAHR}-05-01`, titel: 'Schulung Incident Response' });
  await neu({ art: 'notiz', datum: `${JAHR}-06-01`, titel: 'Wunsch nach Teilzeit' });
  await neu({ art: 'notiz', datum: `${JAHR - 1}-06-01`, titel: 'Altes Jahr' });

  const k = kontext(db, haupt, janId);
  const thema = repo.erstelleAufgabe(k, { titel: 'Urlaubsplanung', rolle: 'P', art: 'thema', personen: [p.id] });
  repo.aendereAufgabe(k, thema.id, { status: 'erledigt' });
  const del = repo.erstelleAufgabe(k, { titel: 'Firewall-Regeln prüfen', rolle: 'S', wartet_auf_id: p.id });
  repo.aendereAufgabe(k, del.id, { status: 'erledigt' });
  const geheim = repo.erstelleAufgabe(k, { titel: 'Geheime Abmahnung', rolle: 'P', wartet_auf_id: p.id, vertraulich: true });
  repo.aendereAufgabe(k, geheim.id, { status: 'erledigt' });
  repo.erstelleAufgabe(k, { titel: 'Noch offen', rolle: 'S', wartet_auf_id: p.id });

  const z = await jan.api('GET', `/api/personen/${p.id}/akte/zusammenfassung?jahr=${JAHR}`);
  assert.equal(z.status, 200);
  const t: string = z.daten.text;
  assert.match(t, new RegExp(`^Jahresgespräch ${JAHR}: Martina Jahr`));
  assert.match(t, /Ziele \(2, davon 1 erreicht\)\n- \[erreicht\] Notfallhandbuch fertigstellen/);
  assert.match(t, /\[verfehlt\] Zertifizierung/);
  assert.ok(t.indexOf('Erstes Feedback') < t.indexOf('Zweites Feedback'), 'Feedback chronologisch');
  assert.match(t, /Erstes Feedback \(01\.02\.\d{4}\)\n  sehr gut/);
  assert.match(t, /Entwicklung und Weiterbildung \(1\)\n- Schulung Incident Response/);
  assert.match(t, /Notizen \(1\)\n- Wunsch nach Teilzeit/);
  assert.ok(!t.includes('Altes Jahr'));
  assert.match(t, /Im Jahr besprochene Themen \(1\)\n- Urlaubsplanung/);
  assert.match(t, /Delegiert und erledigt \(2\)/);
  assert.match(t, /Firewall-Regeln prüfen/);
  assert.match(t, /Geheime Abmahnung/);
  assert.ok(!t.includes('Noch offen'));

  // ohne vertrauliche Titel
  const ohne = (await jan.api('GET', `/api/personen/${p.id}/akte/zusammenfassung?jahr=${JAHR}&vertrauliche=0`)).daten;
  assert.ok(!ohne.text.includes('Geheime Abmahnung'));
  assert.match(ohne.text, /Dazu 1 vertrauliche Aufgabe ohne Titel/);

  // MCP: ohne Recht verständlicher Fehler, mit Recht die Zusammenfassung
  const aufruf = (rechte: ('lesen' | 'schreiben' | 'vertraulich')[], name: string, args: Record<string, unknown>) =>
    mcpVerarbeite(
      { jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name, arguments: args } },
      { k: { ...k, verdecken: !rechte.includes('vertraulich'), zugang: { quelle: 'mcp', name: 'Test' } }, rechte, benutzer: 'jan' },
    ) as Promise<{ result: { content: { text: string }[]; isError?: boolean } }>;
  const ohneRecht = await aufruf(['lesen'], 'personalakte', { person: 'MJ' });
  assert.equal(ohneRecht.result.isError, true);
  assert.match(ohneRecht.result.content[0].text, /immer vertraulich/);
  const mitRecht = await aufruf(['lesen', 'vertraulich'], 'personalakte', { person: 'MJ', zusammenfassung: true, jahr: JAHR });
  assert.match(mitRecht.result.content[0].text, /Notfallhandbuch fertigstellen/);
  const neuMcp = await aufruf(['lesen', 'schreiben', 'vertraulich'], 'personalakte_eintrag', { person: 'Martina Jahr', art: 'feedback', titel: 'Per MCP' });
  assert.match(neuMcp.result.content[0].text, /Per MCP/);
  const schreibOhne = await aufruf(['lesen', 'schreiben'], 'personalakte_eintrag', { person: 'MJ', art: 'notiz', titel: 'nein' });
  assert.equal(schreibOhne.result.isError, true);
});

// ---------- Schnellerfassung ----------

test('Schnell: Kurzschrift, unbekannte Namen werden angelegt', async () => {
  const r = await siri.api('POST', '/api/schnell', { text: 'S >Einkauf Angebot Pentest prüfen bis fr !' });
  assert.equal(r.status, 201);
  assert.equal(r.daten.ok, true);
  assert.equal(r.daten.rolle, 'S');
  assert.equal(r.daten.titel, 'Angebot Pentest prüfen');
  assert.deepEqual(r.daten.neue_personen, ['Einkauf']);
  assert.match(r.daten.antwort, /^Notiert: Angebot Pentest prüfen, delegiert an Einkauf, nachhaken am \d+\.\d+\.\.$/);
  const a = repo.holeAufgabe(kontext(db, haupt, janId), r.daten.id);
  assert.equal(a.status, 'wartet');
  assert.equal(a.prio, 1);
  assert.equal(a.quelle, 'api');
  // gleicher Name erneut: keine zweite Person
  const r2 = await siri.api('POST', '/api/schnell', { text: '+Einkauf Weiterbildung besprechen' });
  assert.equal(r2.daten.neue_personen, undefined);
  assert.match(r2.daten.antwort, /Thema für Einkauf/);
});

test('Schnell: mehrzeilig wird Titel und Notiz', async () => {
  const mail = 'WG: Prüfbericht Rechenzentrum mit einer sehr langen Betreffzeile, die weit über die übliche Länge eines Titels hinausgeht und gekürzt wird\n\nHallo Jan,\nanbei der Bericht.\nGruß Max';
  const r = await siri.api('POST', '/api/schnell', { text: mail, rolle: 'k' });
  assert.equal(r.status, 201);
  const a = repo.holeAufgabe(kontext(db, haupt, janId), r.daten.id);
  assert.ok(a.titel.length <= 120, 'Titel gekürzt');
  assert.match(a.titel, /^WG: Prüfbericht Rechenzentrum .* …$/);
  assert.match(a.notiz, /^WG: Prüfbericht Rechenzentrum mit einer sehr langen Betreffzeile.*hinausgeht und gekürzt wird\n\nHallo Jan,\nanbei der Bericht\.\nGruß Max$/s);
  assert.equal(a.rolle, 'K', 'Rolle aus dem Feld (klein geschrieben erlaubt)');
  assert.equal((await siri.api('POST', '/api/schnell', { text: 'x', rolle: 'Q' })).status, 400);
  assert.equal((await siri.api('POST', '/api/schnell', { text: '   ' })).status, 400);
});

test('Schnell: Standardrolle aus der Einstellung, sonst die erste Rolle', async () => {
  const ohne = await siri.api('POST', '/api/schnell', { text: 'Backup prüfen.' });
  assert.equal(ohne.daten.rolle, 'K', 'erste Rolle');
  assert.equal(ohne.daten.titel, 'Backup prüfen', 'Punkt am Ende des Diktats fällt weg');
  assert.equal((await jan.api('PUT', '/api/einstellungen/alltag%3Aschnell_rolle', { value: 'S' })).status, 200);
  assert.equal((await siri.api('POST', '/api/schnell', { text: 'Patchstand prüfen' })).daten.rolle, 'S');
  assert.equal((await siri.api('POST', '/api/schnell', { text: 'C Bericht für die Chefin' })).daten.rolle, 'C', 'Kurzschrift geht vor');
  assert.equal((await siri.api('POST', '/api/schnell', { text: 'Patchstand prüfen', rolle: 'X' })).daten.rolle, 'X', 'Feld geht vor die Einstellung');
});

test('Schnell: text/plain hin und zurück, für Siri', async () => {
  const r = await siri.api('POST', '/api/schnell', 'Zugangsdaten rotieren morgen', { 'Content-Type': 'text/plain; charset=utf-8', Accept: 'text/plain' });
  assert.equal(r.status, 201);
  assert.match(r.typ, /^text\/plain/);
  assert.match(r.daten, /^Notiert: Zugangsdaten rotieren, fällig am \d+\.\d+\.\.$/);
  // Fehler ebenfalls als Satz
  const f = await siri.api('POST', '/api/schnell', '', { 'Content-Type': 'text/plain', Accept: 'text/plain' });
  assert.equal(f.status, 400);
  assert.match(f.daten, /^Nicht notiert: /);
  // aus der Sitzung geht es auch
  assert.equal((await jan.api('POST', '/api/schnell', { text: 'Aus der App' })).status, 201);
});

test('Schnell: ohne Recht „schreiben“ und bei ausgeschalteter Funktion 403', async () => {
  const nurLesen = new Client();
  nurLesen.token = legeTokenAn(db, janId, { name: 'Nur lesen', rechte: ['lesen'] }).token;
  assert.equal((await nurLesen.api('POST', '/api/schnell', { text: 'nein' })).status, 403);

  assert.equal((await jan.api('PUT', '/api/einstellungen/funktionen_aus', { value: '["schnellerfassung"]' })).status, 200);
  const r = await siri.api('POST', '/api/schnell', { text: 'nein' });
  assert.equal(r.status, 403);
  assert.match(r.daten.fehler, /ausgeschaltet.*Einstellungen → Funktionen/);
  const t = await siri.api('POST', '/api/schnell', 'nein', { 'Content-Type': 'text/plain', Accept: 'text/plain' });
  assert.equal(t.status, 403);
  assert.match(t.daten, /^Nicht notiert: Siri und Kurzbefehle sind ausgeschaltet/);
  assert.equal((await jan.api('PUT', '/api/einstellungen/funktionen_aus', { value: null })).status, 200);
  assert.equal((await siri.api('POST', '/api/schnell', { text: 'wieder an' })).status, 201);
});

// ---------- Push ----------

test('VAPID: Schlüssel einmal erzeugt, privat verschlüsselt, JWT mit ES256 prüfbar', () => {
  const s = vapidSchluessel(db, haupt);
  assert.equal(Buffer.from(s.oeffentlich, 'base64url').length, 65);
  const priv = db.prepare("SELECT value FROM settings WHERE user_id = 0 AND key = 'vapid_privat'").get() as { value: string };
  assert.match(priv.value, /^v1:/, 'privater Schlüssel mit dem Hauptschlüssel verschlüsselt');
  assert.equal(vapidSchluessel(db, haupt).oeffentlich, s.oeffentlich);

  const jetzt = new Date('2026-12-15T08:00:00Z');
  const jwt = vapidJwt('https://web.push.apple.com', 'https://aufgaben.example', s.privat, jetzt);
  const [kopf, nutz, sig] = jwt.split('.');
  assert.deepEqual(JSON.parse(Buffer.from(kopf, 'base64url').toString()), { typ: 'JWT', alg: 'ES256' });
  assert.deepEqual(JSON.parse(Buffer.from(nutz, 'base64url').toString()), {
    aud: 'https://web.push.apple.com',
    exp: Math.floor(jetzt.getTime() / 1000) + 12 * 3600,
    sub: 'https://aufgaben.example',
  });
  const roh = Buffer.from(sig, 'base64url');
  assert.equal(roh.length, 64, 'Signatur roh (r | s), kein DER');
  const pub = oeffentlichAusPunkt(s.oeffentlich);
  assert.ok(verify('sha256', Buffer.from(`${kopf}.${nutz}`), { key: pub, dsaEncoding: 'ieee-p1363' }, roh));
  assert.ok(!verify('sha256', Buffer.from(`${kopf}.x${nutz}`), { key: pub, dsaEncoding: 'ieee-p1363' }, roh));
});

test('Push: nur bekannte Dienste über https', async () => {
  for (const gut of [
    'https://web.push.apple.com/QGx1Y2t5',
    'https://fcm.googleapis.com/fcm/send/abc:def',
    'https://wns2-par02p.notify.windows.com/w/?token=abc',
    'https://updates.push.services.mozilla.com/wpush/v2/abc',
  ])
    assert.ok(pruefeEndpunkt(gut), gut);
  for (const boese of [
    'http://web.push.apple.com/x',
    'https://push.apple.com.evil.example/x',
    'https://evilpush.apple.com/x',
    'https://web.push.apple.com:8443/x',
    'https://user:pw@web.push.apple.com/x',
    'https://127.0.0.1/x',
    'https://fcm.googleapis.com.evil.example/x',
    'javascript:alert(1)',
    42,
  ])
    assert.equal(pruefeEndpunkt(boese), null, String(boese));

  assert.equal((await jan.api('POST', '/api/push/abo', { endpoint: 'https://example.org/push', geraet: 'x' })).status, 400);
  assert.equal((await voll.api('POST', '/api/push/abo', { endpoint: 'https://web.push.apple.com/abc' })).status, 403, 'nur Sitzung');
  assert.equal((await voll.api('GET', '/api/push/inhalt')).status, 403, 'nur Sitzung');
  const k = (await jan.api('GET', '/api/push/schluessel')).daten;
  assert.equal(k.schluessel, vapidSchluessel(db, haupt).oeffentlich);
});

test('Push: Job einmal am Tag, Zuweisungen, Inhalt nur Zahlen, 410 löscht', async () => {
  const gesendet: { endpunkt: string; header: Record<string, string> }[] = [];
  let antwort = 201;
  const senden: PushSender = async (endpunkt, header) => {
    gesendet.push({ endpunkt, header });
    return { status: antwort, gruppe: 'X25519MLKEM768' };
  };
  setzeSender(senden);

  const k = kontext(db, haupt, janId);
  // eigenes Konto für den Job: alte Aufgaben aus den anderen Tests stören die Zahlen nicht, wir zählen hier gezielt
  const ep = 'https://web.push.apple.com/QGeheimerEndpunkt';
  assert.equal((await jan.api('POST', '/api/push/abo', { endpoint: ep, geraet: 'iPhone' })).status, 200);
  const roh = db.prepare('SELECT endpunkt, endpunkt_hash FROM push_abos').get() as { endpunkt: string; endpunkt_hash: string };
  assert.match(roh.endpunkt, /^v1:/, 'Endpunkt verschlüsselt');
  assert.match(roh.endpunkt_hash, /^[0-9a-f]{64}$/);

  // Test-Mitteilung über die Route
  const t = await jan.api('POST', '/api/push/test');
  assert.deepEqual(t.daten, { gesendet: 1, entfernt: 0, fehler: 0 });
  assert.equal(gesendet.length, 1);
  const h = gesendet[0].header;
  assert.equal(h['Content-Length'], '0');
  assert.equal(h.Urgency, 'normal');
  assert.match(h.TTL, /^\d+$/);
  assert.match(h.Authorization, new RegExp(`^vapid t=[\\w-]+\\.[\\w-]+\\.[\\w-]+, k=${vapidSchluessel(db, haupt).oeffentlich}$`));
  assert.equal(JSON.parse(Buffer.from(h.Authorization.split('.')[1], 'base64url').toString()).aud, 'https://web.push.apple.com');
  assert.match((await jan.api('GET', '/api/push/inhalt')).daten.text, /^Test/);

  // Aufgaben mit Titeln, die nie in einer Mitteilung stehen dürfen
  const tag = '2026-12-14';
  repo.erstelleAufgabe(k, { titel: 'Titel A überfällig', rolle: 'S', faellig: '2026-12-01' });
  repo.erstelleAufgabe(k, { titel: 'Titel B heute', rolle: 'S', faellig: tag, vertraulich: true });
  const nachhaken = repo.erstellePerson(k, { name: 'Nachhak Person' });
  repo.erstelleAufgabe(k, { titel: 'Titel C nachhaken', rolle: 'S', wartet_auf_id: nachhaken.id, nachhaken: '2026-12-10' });

  gesendet.length = 0;
  const frueh = new Date('2026-12-14T06:00:00Z'); // 07:00 Berlin
  const morgens = new Date('2026-12-14T06:40:00Z'); // 07:40 Berlin
  const mittags = new Date('2026-12-14T11:00:00Z'); // 12:00 Berlin
  assert.equal(await pushJob(db, haupt, { jetzt: frueh, senden }), 0, 'vor 07:30');
  assert.equal(await pushJob(db, haupt, { jetzt: morgens, senden }), 1);
  assert.equal(await pushJob(db, haupt, { jetzt: new Date('2026-12-14T07:00:00Z'), senden }), 0, 'nur einmal am Tag');
  assert.equal(gesendet.length, 1);

  // Inhalt: nur Zahlen, keine Titel (zur Zeit des Jobs; die Route rechnet mit der echten Uhrzeit)
  const i = inhalt(k, morgens);
  assert.equal(i.titel, 'Aufgaben');
  assert.equal(i.url, '/#/heute');
  assert.match(i.text, /^\d+ Punkte heute: \d+ überfällig, \d+ heute fällig, \d+ nachhaken$/);
  assert.ok(!/Titel/.test(JSON.stringify(i)));
  const route = (await jan.api('GET', '/api/push/inhalt')).daten;
  assert.match(route.text, /^(\d+ Punkte? heute: [\d a-zäöüß,]+|Aufgaben: Neues für dich)$/, 'älter als 6 Stunden: aktueller Stand, ebenfalls nur Zahlen');
  assert.equal(morgenText({ ueberfaellig: 1, heute: 0, nachhaken: 2 }), '3 Punkte heute: 1 überfällig, 2 nachhaken');
  assert.equal(morgenText({ ueberfaellig: 0, heute: 1, nachhaken: 0 }), '1 Punkt heute: 1 heute fällig');
  assert.equal(morgenText({ ueberfaellig: 0, heute: 0, nachhaken: 0 }), null);

  // eigene Uhrzeit
  assert.equal((await jan.api('PUT', '/api/einstellungen/alltag%3Apush_zeit', { value: '06:00' })).status, 200);
  assert.equal(await pushJob(db, haupt, { jetzt: new Date('2026-12-15T05:05:00Z'), senden }), 1, '06:05 am nächsten Tag');
  assert.equal(await pushJob(db, haupt, { jetzt: new Date('2026-12-16T09:30:00Z'), senden }), 0, 'mehr als 3 Stunden danach nicht mehr');

  // neue Zuweisung von einem Kollegen: einmal melden, mit Namen, ohne Titel
  gesendet.length = 0;
  db.prepare("INSERT INTO zuweisungen(von_user, an_user, status, inhalt) VALUES (?, ?, 'offen', 'v1:geheim')").run(mayaId, janId);
  assert.equal(await pushJob(db, haupt, { jetzt: mittags, senden }), 1);
  assert.equal(inhalt(k, mittags).text, 'Neue Aufgabe von Max zugewiesen');
  assert.equal(await pushJob(db, haupt, { jetzt: mittags, senden }), 0, 'schon gemeldet');
  db.prepare("INSERT INTO zuweisungen(von_user, an_user, status) VALUES (?, ?, 'offen')").run(mayaId, janId);
  db.prepare("INSERT INTO zuweisungen(von_user, an_user, status) VALUES (?, ?, 'offen')").run(mayaId, janId);
  assert.equal(await pushJob(db, haupt, { jetzt: mittags, senden }), 1);
  assert.equal(inhalt(k, mittags).text, '2 neue Aufgaben von Max zugewiesen');
  assert.equal(zuweisungText(['Max', 'Martina']), '2 neue Aufgaben zugewiesen');

  // Funktion aus: nichts
  await jan.api('PUT', '/api/einstellungen/funktionen_aus', { value: '["push"]' });
  db.prepare("INSERT INTO zuweisungen(von_user, an_user, status) VALUES (?, ?, 'offen')").run(mayaId, janId);
  assert.equal(await pushJob(db, haupt, { jetzt: mittags, senden }), 0);
  await jan.api('PUT', '/api/einstellungen/funktionen_aus', { value: null });

  // Fehler zählen, 410 löscht das Abo
  antwort = 500;
  assert.equal(await pushJob(db, haupt, { jetzt: mittags, senden }), 1);
  assert.equal((db.prepare('SELECT fehler FROM push_abos').get() as { fehler: number }).fehler, 1);
  antwort = 410;
  db.prepare("INSERT INTO zuweisungen(von_user, an_user, status) VALUES (?, ?, 'offen')").run(mayaId, janId);
  assert.equal(await pushJob(db, haupt, { jetzt: mittags, senden }), 1);
  assert.equal((db.prepare('SELECT count(*) n FROM push_abos').get() as { n: number }).n, 0, '410: Abo gelöscht');
  assert.equal(await pushJob(db, haupt, { jetzt: mittags, senden }), 0, 'ohne Abo nichts');

  // Abmelden löscht
  antwort = 201;
  await jan.api('POST', '/api/push/abo', { endpoint: ep, geraet: 'iPhone' });
  assert.deepEqual((await jan.api('DELETE', '/api/push/abo', { endpoint: ep })).daten, { ok: true, geloescht: 1 });
  assert.equal((await jan.api('POST', '/api/push/test')).status, 409);
});
