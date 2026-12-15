// Dashboards über REST und MCP: Rechte, Trennung der Benutzer, Statistik über mehr als 21 Tage,
// Kalender-Zeitraum, Vorlagen des Admins ohne Personen-Ids, neue Konten mit Vorlage, Verdecken.

import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { createServer, type Server } from 'node:http';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { randomBytes } from 'node:crypto';
import { oeffneDb, type DB } from '../server/db.ts';
import { kontext, legeBenutzerAn } from '../server/auth.ts';
import { code } from '../server/totp.ts';
import { erstelleApp } from '../server/app.ts';
import { MCP_PFAD } from '../server/mcp.ts';
import { leseDashboards } from '../server/dashboards.ts';
import { heute, plusTage } from '../shared/dates.ts';

let server: Server;
let db: DB;
let basis = '';
const dir = mkdtempSync(join(tmpdir(), 'aufgaben-dashboards-'));
const haupt = randomBytes(32);
const pw = randomBytes(12).toString('base64url');
const pw2 = randomBytes(12).toString('base64url');

class Client {
  cookie = '';
  geheimnis = '';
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
    this.geheimnis = (await this.api('POST', '/api/totp/vorbereiten')).daten.geheimnis;
    await this.api('POST', '/api/totp/aktivieren', { code: code(this.geheimnis) });
  }
}
const jan = new Client();
const anna = new Client();
const tokens = { lesen: '', schreiben: '', mitVertraulichem: '' };

async function bearer(token: string, methode: string, pfad: string, body?: unknown) {
  const res = await fetch(basis + pfad, {
    method: methode,
    headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  return { status: res.status, daten: await res.json() };
}

let rpc = 0;
async function werkzeug(token: string, name: string, args: Record<string, unknown> = {}) {
  const res = await fetch(basis + MCP_PFAD, {
    method: 'POST',
    headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ jsonrpc: '2.0', id: ++rpc, method: 'tools/call', params: { name, arguments: args } }),
  });
  const r = (await res.json()).result;
  let daten: any = r.content[0].text;
  try {
    daten = JSON.parse(daten);
  } catch {
    /* Text */
  }
  return { fehler: r.isError === true, daten };
}

const T = heute();
let martina = 0;
let geheim = 0;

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
  tokens.lesen = (await jan.api('POST', '/api/tokens', { name: 'Lesen', rechte: ['lesen'] })).daten.token;
  tokens.schreiben = (await jan.api('POST', '/api/tokens', { name: 'Claude', rechte: ['schreiben'] })).daten.token;
  tokens.mitVertraulichem = (await jan.api('POST', '/api/tokens', { name: 'Alles', rechte: ['schreiben', 'vertraulich'] })).daten.token;

  martina = (await jan.api('POST', '/api/personen', { name: 'Martina Beispiel', beziehung: 'mitarbeiter' })).daten.id;
  await jan.api('POST', '/api/aufgaben', { titel: 'Bericht prüfen', rolle: 'S', faellig: T, personen: [martina] });
  geheim = (await jan.api('POST', '/api/aufgaben', { titel: 'Personalgespräch Max', rolle: 'P', faellig: T, vertraulich: true })).daten.id;
  await jan.api('POST', '/api/aufgaben', { titel: 'Nachhaken Angebot', rolle: 'K', wartet_auf_id: martina, nachhaken: plusTage(T, 3) });
  // erledigt vor 60 Tagen: nicht mehr in /api/daten, aber in der Statistik
  const alt = (await jan.api('POST', '/api/aufgaben', { titel: 'Altes Audit', rolle: 'S' })).daten.id;
  await jan.api('PATCH', `/api/aufgaben/${alt}`, { status: 'erledigt' });
  const vor60 = new Date(Date.now() - 60 * 86400000).toISOString();
  db.prepare('UPDATE tasks SET erledigt_at = ?, updated_at = ?, created_at = ? WHERE id = ?').run(vor60, vor60, vor60, alt);
});

after(() => {
  server.close();
  db.close();
  rmSync(dir, { recursive: true, force: true });
});

const montag = (bausteine: unknown[] = []) => ({ id: 'montag', name: 'Montag', start: true, bausteine });

test('Dashboards speichern, geprüft und verschlüsselt; /api/daten liefert sie mit', async () => {
  assert.deepEqual((await jan.api('GET', '/api/dashboards')).daten, []);
  const ungueltig = await jan.api('PUT', '/api/dashboards', { dashboards: [montag(), { ...montag(), id: 'zwei' }] });
  assert.equal(ungueltig.status, 400);
  assert.match(ungueltig.daten.fehler, /Startseite/);
  assert.equal((await jan.api('PUT', '/api/dashboards', { dashboards: 'x' })).status, 400);

  const r = await jan.api('PUT', '/api/dashboards', {
    dashboards: [montag([{ id: 'k1', art: 'kennzahl', titel: 'Heute', filter: { faellig: 'heute' }, groesse: 'viertel', optionen: { schwelle: 2 } }])],
  });
  assert.equal(r.status, 200);
  assert.equal(r.daten[0].bausteine[0].optionen.schwelle, 2);
  assert.equal((await jan.api('GET', '/api/daten')).daten.dashboards[0].name, 'Montag');

  const roh = db.prepare("SELECT value FROM settings WHERE user_id = (SELECT id FROM users WHERE benutzername = 'jan') AND key = 'dashboards'").get() as { value: string };
  assert.match(roh.value, /^v1:/);
  assert.equal(roh.value.includes('Montag'), false);
});

test('Trennung der Benutzer und Rechte der Tokens', async () => {
  assert.deepEqual((await anna.api('GET', '/api/dashboards')).daten, []);
  assert.deepEqual((await anna.api('GET', '/api/daten')).daten.dashboards, []);
  assert.equal((await bearer(tokens.lesen, 'GET', '/api/dashboards')).daten[0].id, 'montag');
  assert.equal((await bearer(tokens.lesen, 'PUT', '/api/dashboards', { dashboards: [] })).status, 403);
  assert.equal((await bearer(tokens.lesen, 'GET', '/api/statistik')).status, 200);
  assert.equal((await bearer(tokens.lesen, 'GET', `/api/kalender?von=${T}&bis=${T}`)).status, 200);
  assert.equal((await bearer(tokens.schreiben, 'GET', '/api/admin/dashboard-vorlagen')).status, 403);
  assert.equal((await anna.api('GET', '/api/admin/dashboard-vorlagen')).status, 403, 'kein Admin');
});

test('Statistik: rechnet über alle Aufgaben, auch über 21 Tage hinaus; nur Zahlen', async () => {
  const daten = (await jan.api('GET', '/api/daten')).daten;
  assert.equal(daten.aufgaben.some((a: { titel: string }) => a.titel === 'Altes Audit'), false);
  const r = await jan.api('GET', '/api/statistik?wochen=12');
  assert.equal(r.status, 200);
  assert.equal(r.daten.wochen.length, 12);
  assert.equal(r.daten.wochen.reduce((s: number, w: { erledigt: number }) => s + w.erledigt, 0), 1);
  assert.equal(r.daten.wochen.at(-1).neu, 3);
  assert.equal(JSON.stringify(r.daten).includes('Audit'), false, 'keine Titel');
  assert.equal((await jan.api('GET', '/api/statistik?wochen=8')).daten.wochen.reduce((s: number, w: { erledigt: number }) => s + w.erledigt, 0), 0);
  const g = await jan.api('GET', `/api/statistik?wochen=12&nach=rolle&filter=${encodeURIComponent(JSON.stringify({ rollen: ['S'] }))}`);
  assert.equal(g.daten.nach, 'rolle');
  assert.equal(g.daten.wochen.at(-1).gruppen[0].schluessel, 'S');
  assert.equal(g.daten.wochen.at(-1).neu, 1);
  assert.equal((await jan.api('GET', '/api/statistik?wochen=0')).status, 400);
  assert.equal((await jan.api('GET', '/api/statistik?nach=farbe')).status, 400);
  assert.equal((await jan.api('GET', '/api/statistik?filter=%7Bkaputt')).status, 400);
  assert.equal((await jan.api('GET', `/api/statistik?filter=${encodeURIComponent('{"rollen":["kk"]}')}`)).status, 400);
  assert.equal((await anna.api('GET', '/api/statistik?wochen=12')).daten.wochen.reduce((s: number, w: { neu: number }) => s + w.neu, 0), 0);
});

test('Kalender: Einträge im Zeitraum, höchstens 92 Tage', async () => {
  const r = await jan.api('GET', `/api/kalender?von=${T}&bis=${plusTage(T, 6)}`);
  assert.equal(r.status, 200);
  assert.deepEqual(
    r.daten.map((e: { art: string; aufgabe: { titel: string } }) => [e.art, e.aufgabe.titel]),
    [
      ['faellig', 'Bericht prüfen'],
      ['faellig', 'Personalgespräch Max'],
      ['nachhaken', 'Nachhaken Angebot'],
    ],
  );
  assert.equal((await jan.api('GET', `/api/kalender?von=${T}&bis=${plusTage(T, 91)}`)).status, 200);
  const zuLang = await jan.api('GET', `/api/kalender?von=${T}&bis=${plusTage(T, 92)}`);
  assert.equal(zuLang.status, 400);
  assert.match(zuLang.daten.fehler, /92 Tage/);
  assert.equal((await jan.api('GET', `/api/kalender?von=${T}`)).status, 400);
  assert.equal((await jan.api('GET', `/api/kalender?von=${plusTage(T, 1)}&bis=${T}`)).status, 400);
  assert.deepEqual((await anna.api('GET', `/api/kalender?von=${T}&bis=${plusTage(T, 6)}`)).daten, []);
  // ohne Recht „vertraulich“ verdeckt
  const v = (await bearer(tokens.lesen, 'GET', `/api/kalender?von=${T}&bis=${T}`)).daten.find((e: { aufgabe: { id: number } }) => e.aufgabe.id === geheim);
  assert.equal(v.aufgabe.verdeckt, true);
  assert.equal(v.aufgabe.titel, 'Vertraulich');
});

test('Vorlagen: Standard Wochenstart für neue Konten, Admin-Vorlage ohne Personen-Ids', async () => {
  const ohne = await jan.api('GET', '/api/admin/dashboard-vorlagen');
  assert.equal(ohne.status, 403, 'erst nach Bestätigung');
  assert.equal((await jan.api('POST', '/api/admin/bestaetigen', { code: code(jan.geheimnis, Date.now() + 30000) })).status, 200);
  const start = (await jan.api('GET', '/api/admin/dashboard-vorlagen')).daten;
  assert.deepEqual(start.neu, ['wochenstart']);
  assert.deepEqual(start.vorlagen.map((v: { id: string }) => v.id), ['wochenstart', 'team', 'kennzahlen']);

  // neues Konto ohne weitere Auswahl: Wochenstart
  const mia = await jan.api('POST', '/api/admin/benutzer', { benutzername: 'mia' });
  assert.equal(mia.status, 201);
  assert.deepEqual(leseDashboards(kontext(db, haupt, mia.daten.benutzer.id)).map((d) => d.name), ['Wochenstart']);

  // eigenes Dashboard mit Personenfilter freigeben
  await jan.api('PUT', '/api/dashboards', {
    dashboards: [
      montag(),
      {
        id: 'team',
        name: 'Team Martina',
        bausteine: [{ id: 'l1', art: 'liste', titel: 'Martinas Themen', filter: { personen: [martina], arten: ['thema'] }, groesse: 'halb' }],
      },
    ],
  });
  assert.equal((await jan.api('POST', '/api/admin/dashboard-vorlagen', { dashboard: 'gibtsnicht' })).status, 404);
  const frei = await jan.api('POST', '/api/admin/dashboard-vorlagen', { dashboard: 'team' });
  assert.equal(frei.status, 201);
  assert.equal(frei.daten.vorlage.id, 'admin-team');
  assert.deepEqual(frei.daten.vorlage.bausteine[0].filter, { arten: ['thema'] });
  assert.equal(JSON.stringify(frei.daten).includes('"personen"'), false);

  assert.equal((await jan.api('PUT', '/api/admin/dashboard-vorlagen', { neu: ['gibtsnicht'] })).status, 400);
  const auswahl = await jan.api('PUT', '/api/admin/dashboard-vorlagen', { neu: ['kennzahlen', 'admin-team'] });
  assert.deepEqual(auswahl.daten.neu, ['kennzahlen', 'admin-team']);

  const roh = db.prepare("SELECT value FROM settings WHERE user_id = 0 AND key = 'dashboard_vorlagen'").get() as { value: string };
  assert.match(roh.value, /^v1:/);
  assert.equal(roh.value.includes('Martina'), false);

  const max = await jan.api('POST', '/api/admin/benutzer', { benutzername: 'max' });
  const maxDs = leseDashboards(kontext(db, haupt, max.daten.benutzer.id));
  assert.deepEqual(maxDs.map((d) => d.name), ['Nur Kennzahlen', 'Team Martina']);
  assert.equal(maxDs.some((d) => d.bausteine.some((b) => b.filter.personen)), false);

  // jeder Benutzer sieht die freigegebene Vorlage für „Aus Vorlage“
  const fuerAnna = (await anna.api('GET', '/api/dashboard-vorlagen')).daten;
  assert.ok(fuerAnna.some((v: { id: string }) => v.id === 'admin-team'));

  // entfernen nimmt sie auch aus der Auswahl
  const weg = await jan.api('DELETE', '/api/admin/dashboard-vorlagen/admin-team');
  assert.deepEqual(weg.daten.neu, ['kennzahlen']);
  assert.equal((await jan.api('DELETE', '/api/admin/dashboard-vorlagen/wochenstart')).status, 404);
});

test('MCP: Dashboards anlegen, Bausteine hinzufügen, auswerten, Kalender; schreiben nur mit Recht', async () => {
  const verboten = await werkzeug(tokens.lesen, 'dashboard_anlegen', { name: 'Nein' });
  assert.equal(verboten.fehler, true);
  assert.match(verboten.daten, /schreiben/);

  const neu = await werkzeug(tokens.schreiben, 'dashboard_anlegen', { vorlage: 'Team und Führung', name: 'Führung' });
  assert.equal(neu.fehler, false);
  assert.equal(neu.daten.angelegt.name, 'Führung');
  assert.equal(neu.daten.angelegt.bausteine.length, 6);
  assert.equal((await werkzeug(tokens.schreiben, 'dashboard_anlegen', { name: 'führung' })).fehler, true, 'Name doppelt');
  assert.match((await werkzeug(tokens.schreiben, 'dashboard_anlegen', { vorlage: 'gibtsnicht' })).daten, /wochenstart/);

  const leer = await werkzeug(tokens.schreiben, 'dashboard_anlegen', { name: 'Heute kompakt', start: true });
  assert.equal(leer.daten.angelegt.start, true);
  const liste = (await werkzeug(tokens.lesen, 'dashboards')).daten;
  assert.deepEqual(liste.filter((d: { start: boolean }) => d.start).map((d: { name: string }) => d.name), ['Heute kompakt'], 'nur ein Start');

  const b = await werkzeug(tokens.schreiben, 'baustein_hinzufuegen', {
    dashboard: 'heute kompakt',
    art: 'liste',
    titel: 'Heute fällig',
    filter: { faellig: 'heute', rollen: ['s', 'p'] },
    optionen: { sortierung: 'faellig', max: 5 },
  });
  assert.equal(b.fehler, false, JSON.stringify(b.daten));
  assert.deepEqual(b.daten.baustein.filter.rollen, ['S', 'P']);
  assert.equal(b.daten.ergebnis.gesamt, 2);

  const p = await werkzeug(tokens.schreiben, 'baustein_hinzufuegen', { dashboard: 'Heute kompakt', art: 'kennzahl', titel: 'Martina', filter: { personen: ['Martina Beispiel'] } });
  assert.equal(p.daten.ergebnis.anzahl, 2);
  assert.equal(typeof p.daten.baustein.filter.personen[0], 'number');
  assert.equal((await werkzeug(tokens.schreiben, 'baustein_hinzufuegen', { dashboard: 'Heute kompakt', art: 'torte', titel: 'x' })).fehler, true);
  assert.equal((await werkzeug(tokens.schreiben, 'baustein_hinzufuegen', { dashboard: 'gibtsnicht', art: 'kennzahl', titel: 'x' })).fehler, true);

  // Auswerten ohne Angabe: das Start-Dashboard; vertrauliche Titel verdeckt, aber mitgezählt
  const ohneV = (await werkzeug(tokens.lesen, 'dashboard_auswerten')).daten;
  assert.equal(ohneV.dashboard.name, 'Heute kompakt');
  const lst = ohneV.bausteine[0].ergebnis;
  assert.equal(lst.gesamt, 2);
  const verdeckt = lst.aufgaben.find((x: { id: number }) => x.id === geheim);
  assert.equal(verdeckt.verdeckt, true);
  assert.equal(verdeckt.titel, 'Vertraulich');
  assert.equal(JSON.stringify(ohneV).includes('Personalgespräch'), false);
  const mitV = (await werkzeug(tokens.mitVertraulichem, 'dashboard_auswerten', { dashboard: 'Heute kompakt' })).daten;
  assert.ok(mitV.bausteine[0].ergebnis.aufgaben.some((x: { titel: string }) => x.titel === 'Personalgespräch Max'));

  // Vorlage mit Verlauf: rechnet über alle Aufgaben
  await werkzeug(tokens.schreiben, 'baustein_hinzufuegen', { dashboard: 'Führung', art: 'verlauf', titel: 'Erledigt', optionen: { wochen: 12 } });
  const f = (await werkzeug(tokens.lesen, 'dashboard_auswerten', { dashboard: 'Führung' })).daten;
  const verlauf = f.bausteine.find((x: { art: string }) => x.art === 'verlauf').ergebnis;
  assert.equal(verlauf.wochen.length, 12);
  assert.equal(verlauf.gesamt, 1);
  assert.match((await werkzeug(tokens.lesen, 'dashboard_auswerten', { dashboard: 'Urlaub' })).daten, /nicht gefunden/);

  const k = await werkzeug(tokens.lesen, 'kalender', { von: 'heute', bis: '+6' });
  assert.equal(k.daten.anzahl, 3);
  assert.ok(k.daten.eintraege.some((e: { art: string; aufgabe: { wartet_auf: string } }) => e.art === 'nachhaken' && e.aufgabe.wartet_auf === 'Martina Beispiel'));
  assert.equal(k.daten.eintraege.find((e: { aufgabe: { id: number } }) => e.aufgabe.id === geheim).aufgabe.verdeckt, true);
  assert.equal((await werkzeug(tokens.lesen, 'kalender', { von: T, bis: plusTage(T, 100) })).fehler, true);

  // Annas Zugang sieht nichts davon
  assert.deepEqual((await anna.api('GET', '/api/dashboards')).daten, []);
});
