// Aufgaben an Kollegen in der App zuweisen: Einwilligung, Verknüpfung, Annehmen/Ablehnen, Abgleich,
// Zurückziehen, Mail, Grenzen, fremde Ids, MCP und Sicherung. Nur erfundene Namen.

import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { createServer, type Server } from 'node:http';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { randomBytes } from 'node:crypto';
import { oeffneDb, type DB } from '../server/db.ts';
import { kontext, legeBenutzerAn, setzeAktiv } from '../server/auth.ts';
import { erstelleApp } from '../server/app.ts';
import { MCP_PFAD } from '../server/mcp.ts';
import { legeTokenAn } from '../server/tokens.ts';
import { ausstehendeMails, setzeZuweisungsVersand } from '../server/zuweisung.ts';
import { erstelleSicherung, spieleSicherungEin } from '../server/sicherung.ts';
import * as repo from '../server/repo.ts';
import type { Nachricht } from '../server/mail.ts';

let server: Server;
let db: DB;
let basis = '';
const dir = mkdtempSync(join(tmpdir(), 'aufgaben-zuweisung-'));
const haupt = randomBytes(32);
const pw = randomBytes(12).toString('base64url');

const post: Nachricht[] = [];
const testVersand = async (n: Nachricht) => void post.push(n);

class Client {
  cookie = '';
  token = '';
  async api(methode: string, pfad: string, body?: unknown) {
    const res = await fetch(basis + pfad, {
      method: methode,
      headers: {
        'Content-Type': 'application/json',
        ...(this.token ? { Authorization: `Bearer ${this.token}` } : { 'X-Aufgaben': '1', Cookie: this.cookie }),
      },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
    const sc = res.headers.get('set-cookie');
    if (sc) this.cookie = sc.split(';')[0];
    const typ = res.headers.get('content-type') ?? '';
    return { status: res.status, daten: typ.includes('json') ? await res.json() : await res.text() };
  }
}

const max = new Client();
const martina = new Client();
const anna = new Client();
const ids: Record<string, number> = {};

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

async function anmelden(c: Client, name: string) {
  const r = await c.api('POST', '/api/login', { benutzername: name, passwort: pw });
  assert.equal(r.status, 200, `Anmeldung ${name}`);
}

const verlaufVon = async (c: Client, id: number) => (await c.api('GET', `/api/aufgaben/${id}/verlauf`)).daten as { text: string; quelle: string }[];
const aufgabeVon = async (c: Client, id: number) => (await c.api('GET', `/api/aufgaben/${id}`)).daten;
const offeneVon = async (c: Client) => (await c.api('GET', '/api/daten')).daten.zuweisungen as any[];

before(async () => {
  db = oeffneDb(dir);
  ids.max = legeBenutzerAn(db, haupt, 'max', pw, false, { anzeigename: 'Max Muster' }).id;
  ids.martina = legeBenutzerAn(db, haupt, 'martina', pw, false, { anzeigename: 'Martina Beispiel' }).id;
  ids.anna = legeBenutzerAn(db, haupt, 'anna', pw, false, { anzeigename: 'Anna Beispiel' }).id;
  ids.still = legeBenutzerAn(db, haupt, 'still', pw).id; // ohne Anzeigenamen
  setzeZuweisungsVersand({ senden: testVersand, adresse: 'https://app.example' });
  server = createServer(erstelleApp({ db, webDir: join(dir, 'web'), hauptschluessel: haupt, totpPflicht: false }));
  await new Promise<void>((ok) => server.listen(0, '127.0.0.1', ok));
  const adr = server.address();
  basis = `http://127.0.0.1:${typeof adr === 'object' && adr ? adr.port : 0}`;
  await anmelden(max, 'max');
  await anmelden(martina, 'martina');
  await anmelden(anna, 'anna');
});

after(async () => {
  await ausstehendeMails();
  setzeZuweisungsVersand({ senden: null, adresse: undefined });
  server.close();
  db.close();
  rmSync(dir, { recursive: true, force: true });
});

test('Auffindbar nur mit Zustimmung: Schalter aus, gesperrt, man selbst, Benutzername ohne Anzeigename, höchstens 10', async () => {
  const konto = (await martina.api('GET', '/api/konto')).daten;
  assert.equal(konto.empfangen, false, 'standardmäßig aus');
  assert.equal(konto.zuweisungMail, false, 'standardmäßig aus');
  assert.deepEqual((await max.api('GET', '/api/benutzer-verzeichnis?suche=mart')).daten, []);
  assert.equal((await max.api('GET', '/api/benutzer-verzeichnis?suche=m')).status, 400, 'mindestens 2 Zeichen');

  assert.equal((await martina.api('PATCH', '/api/konto', { empfangen: true })).status, 200);
  assert.deepEqual((await max.api('GET', '/api/benutzer-verzeichnis?suche=mart')).daten, [{ id: ids.martina, anzeigename: 'Martina Beispiel' }]);
  assert.deepEqual((await martina.api('GET', '/api/benutzer-verzeichnis?suche=mart')).daten, [], 'sich selbst findet man nicht');
  // Gesucht wird im Anzeigenamen, nicht im Benutzernamen, solange es einen gibt
  assert.deepEqual((await max.api('GET', '/api/benutzer-verzeichnis?suche=martina%20b')).daten.length, 1);

  // gesperrt: nie auffindbar
  assert.equal((await anna.api('PATCH', '/api/konto', { empfangen: true })).status, 200);
  assert.equal((await max.api('GET', '/api/benutzer-verzeichnis?suche=anna')).daten.length, 1);
  setzeAktiv(db, ids.anna, false);
  assert.deepEqual((await max.api('GET', '/api/benutzer-verzeichnis?suche=anna')).daten, []);
  setzeAktiv(db, ids.anna, true);
  await anmelden(anna, 'anna'); // Sperren beendet die Sitzungen

  // ohne Anzeigenamen: über den Benutzernamen
  db.prepare('UPDATE users SET empfangen = 1 WHERE id = ?').run(ids.still);
  assert.deepEqual((await max.api('GET', '/api/benutzer-verzeichnis?suche=stil')).daten, [{ id: ids.still, anzeigename: 'still' }]);
  db.prepare('UPDATE users SET empfangen = 0 WHERE id = ?').run(ids.still);

  // höchstens 10 Treffer; eingeladene Konten (ohne Passwort) erscheinen nicht
  for (let i = 1; i <= 12; i++) {
    const b = legeBenutzerAn(db, haupt, `kollege${i}`, null, false, { anzeigename: `Kollege Beispiel ${i}` });
    if (i <= 11) db.prepare("UPDATE users SET empfangen = 1, password_hash = 'x' WHERE id = ?").run(b.id);
    else db.prepare('UPDATE users SET empfangen = 1 WHERE id = ?').run(b.id);
  }
  assert.equal((await max.api('GET', '/api/benutzer-verzeichnis?suche=kollege')).daten.length, 10);

  // Schalter nur in der Sitzung, nicht per API-Token
  const t = new Client();
  t.token = legeTokenAn(db, ids.martina, { name: 'Test', rechte: ['lesen', 'schreiben'] }).token;
  assert.equal((await t.api('PATCH', '/api/konto', { empfangen: false })).status, 403);
  assert.equal((await t.api('GET', '/api/benutzer-verzeichnis?suche=max')).status, 200, 'Suche mit Recht lesen');
});

test('Verknüpfen nur mit auffindbaren Benutzern, je Kollege eine Person', async () => {
  // Max muss auffindbar sein, damit Martina ihre Person „Max“ mit ihm verknüpfen kann
  assert.equal((await max.api('PATCH', '/api/konto', { empfangen: true })).status, 200);
  ids.pMartina = (await max.api('POST', '/api/personen', { name: 'Martina', beziehung: 'kollege' })).daten.id;
  ids.pTina = (await max.api('POST', '/api/personen', { name: 'Tina', beziehung: 'kollege' })).daten.id;
  ids.pAnna = (await max.api('POST', '/api/personen', { name: 'Anna', beziehung: 'mitarbeiter' })).daten.id;

  assert.equal((await max.api('PATCH', `/api/personen/${ids.pMartina}`, { benutzer_id: ids.still })).status, 404, 'Schalter aus');
  assert.equal((await max.api('PATCH', `/api/personen/${ids.pMartina}`, { benutzer_id: ids.max })).status, 404, 'nicht sich selbst');
  assert.equal((await max.api('PATCH', `/api/personen/${ids.pMartina}`, { benutzer_id: 99999 })).status, 404);
  assert.equal((await max.api('PATCH', `/api/personen/${ids.pMartina}`, { benutzer_id: 'martina' })).status, 400);
  const ok = await max.api('PATCH', `/api/personen/${ids.pMartina}`, { benutzer_id: ids.martina });
  assert.equal(ok.status, 200);
  assert.equal(ok.daten.benutzer_id, ids.martina);
  assert.equal(ok.daten.benutzer_name, 'Martina Beispiel');
  assert.equal(ok.daten.zuweisbar, true);
  assert.equal((await max.api('PATCH', `/api/personen/${ids.pTina}`, { benutzer_id: ids.martina })).status, 409, 'schon mit Martina verknüpft');
  const geloest = await max.api('PATCH', `/api/personen/${ids.pTina}`, { benutzer_id: null });
  assert.equal(geloest.daten.benutzer_id, null);

  // Martina verknüpft ihre Person „Max“ (Chef) mit Max
  ids.mMax = (await martina.api('POST', '/api/personen', { name: 'Max', beziehung: 'chef', benutzer_id: ids.max })).daten.id;
  const p = (await martina.api('GET', '/api/personen')).daten.find((x: any) => x.id === ids.mMax);
  assert.equal(p.benutzer_name, 'Max Muster');
  // Anna empfängt (aus dem ersten Test): Max verknüpft „Anna“
  assert.equal((await max.api('PATCH', `/api/personen/${ids.pAnna}`, { benutzer_id: ids.anna })).status, 200);
});

test('Ablauf: zuweisen → annehmen (Rolle aus der Beziehung) → Unteraufgaben → erledigen, wieder öffnen, verwerfen', async () => {
  // das bisherige Verhalten ohne Abnahme (Erledigt beim Kollegen hakt beim Absender gleich ab); die Abnahme hat einen eigenen Test
  assert.equal((await max.api('PUT', '/api/einstellungen/funktionen_aus', { value: '["abnahme"]' })).status, 200);
  const a = (await max.api('POST', '/api/aufgaben', { titel: 'Konzept prüfen', rolle: 'S', faellig: '2027-01-15', notiz: 'Bitte bis Mitte Januar' })).daten;
  ids.a = a.id;
  // nicht verknüpfte Person: 409, nichts wird geändert
  const ohne = await max.api('PATCH', `/api/aufgaben/${a.id}`, { wartet_auf_id: ids.pTina, zuweisen: true });
  assert.equal(ohne.status, 409);
  assert.equal((await aufgabeVon(max, a.id)).status, 'offen');

  const z = await max.api('PATCH', `/api/aufgaben/${a.id}`, { wartet_auf_id: ids.pMartina, nachhaken: '2027-01-10', zuweisen: true });
  assert.equal(z.status, 200);
  assert.equal(z.daten.status, 'wartet');
  assert.equal(z.daten.wartet_auf_id, ids.pMartina);
  assert.deepEqual(z.daten.zuweisung, { id: z.daten.zuweisung.id, status: 'offen', an_name: 'Martina' });
  ids.zA = z.daten.zuweisung.id;
  assert.ok((await verlaufVon(max, a.id)).some((e) => e.text === 'In Martinas App zugewiesen'));
  // nochmal zuweisen ändert nichts (liegt schon bei Martina)
  await max.api('PATCH', `/api/aufgaben/${a.id}`, { wartet_auf_id: ids.pMartina, zuweisen: true });
  assert.equal((await max.api('GET', '/api/zuweisungen')).daten.ausgehend.filter((x: any) => x.aufgabe_id === a.id).length, 1);

  const offen = await offeneVon(martina);
  assert.equal(offen.length, 1);
  assert.equal(offen[0].titel, 'Konzept prüfen');
  assert.equal(offen[0].notiz, 'Bitte bis Mitte Januar');
  assert.equal(offen[0].faellig, '2027-01-15');
  assert.equal(offen[0].von_name, 'Max', 'Name ihrer verknüpften Person');
  assert.deepEqual(offen[0].vorschlag, { rolle: 'C', person_id: ids.mMax }, 'Rolle aus der Beziehung Chef');
  // Martinas Aufgabenliste bleibt bis zur Annahme leer
  assert.equal((await martina.api('GET', '/api/aufgaben')).daten.length, 0);

  // fremde Ids: 404 (Anna, auch der Absender selbst)
  assert.equal((await anna.api('POST', `/api/zuweisungen/${ids.zA}/annehmen`, {})).status, 404);
  assert.equal((await anna.api('POST', `/api/zuweisungen/${ids.zA}/ablehnen`, {})).status, 404);
  assert.equal((await max.api('POST', `/api/zuweisungen/${ids.zA}/annehmen`, {})).status, 404);
  assert.equal((await anna.api('GET', '/api/zuweisungen')).daten.eingehend.length, 0);
  assert.equal((await martina.api('POST', `/api/zuweisungen/${ids.zA}/annehmen`, { rolle: 'Q' })).status, 400);

  const an = await martina.api('POST', `/api/zuweisungen/${ids.zA}/annehmen`, {});
  assert.equal(an.status, 200);
  const m = an.daten;
  ids.mA = m.id;
  assert.equal(m.titel, 'Konzept prüfen');
  assert.equal(m.rolle, 'C');
  assert.deepEqual(m.personen, [ids.mMax]);
  assert.equal(m.faellig, '2027-01-15');
  assert.equal(m.quelle, 'zuweisung');
  assert.equal(m.zuweisung.von_name, 'Max');
  assert.equal((await martina.api('POST', `/api/zuweisungen/${ids.zA}/annehmen`, {})).status, 409, 'nur einmal');
  assert.equal((await offeneVon(martina)).length, 0);
  // eigene Aufgabe: mit Martinas Schlüssel verschlüsselt
  const roh = db.prepare('SELECT titel, user_id FROM tasks WHERE id = ?').get(m.id) as { titel: string; user_id: number };
  assert.equal(roh.user_id, ids.martina);
  assert.match(roh.titel, /^v1:/);
  assert.equal(repo.holeAufgabe(kontext(db, haupt, ids.martina), m.id).titel, 'Konzept prüfen');
  assert.throws(() => repo.holeAufgabe(kontext(db, haupt, ids.max), m.id), /nicht gefunden/);

  assert.equal((await aufgabeVon(max, a.id)).zuweisung.status, 'angenommen');
  assert.ok((await verlaufVon(max, a.id)).some((e) => e.text === 'Angenommen von Martina'));

  // Unteraufgaben beim Empfänger: der Absender sieht nur Zahlen
  const u1 = (await martina.api('POST', '/api/aufgaben', { titel: 'Geheime Teilaufgabe eins', parent_id: m.id })).daten;
  await martina.api('POST', '/api/aufgaben', { titel: 'Geheime Teilaufgabe zwei', parent_id: m.id });
  const u3 = (await martina.api('POST', '/api/aufgaben', { titel: 'Geheime Teilaufgabe drei', parent_id: m.id })).daten;
  await martina.api('PATCH', `/api/aufgaben/${u1.id}`, { status: 'erledigt' });
  await martina.api('PATCH', `/api/aufgaben/${u3.id}`, { status: 'verworfen' }); // zählt nicht
  const beiMax = await max.api('GET', `/api/aufgaben/${a.id}`);
  assert.deepEqual(beiMax.daten.zuweisung.unteraufgaben, { erledigt: 1, gesamt: 2 });
  const daten = JSON.stringify((await max.api('GET', '/api/daten')).daten) + JSON.stringify((await max.api('GET', '/api/zuweisungen')).daten);
  assert.ok(!daten.includes('Geheime Teilaufgabe'), 'keine Titel der Unteraufgaben beim Absender');
  assert.equal((await max.api('GET', '/api/zuweisungen')).daten.ausgehend.find((x: any) => x.id === ids.zA).unteraufgaben.gesamt, 2);

  // Status zurück: erledigt
  await martina.api('PATCH', `/api/aufgaben/${m.id}`, { status: 'erledigt' });
  let s = await aufgabeVon(max, a.id);
  assert.equal(s.status, 'erledigt');
  assert.equal(s.zuweisung.status, 'erledigt');
  assert.ok((await verlaufVon(max, a.id)).some((e) => e.text === 'Erledigt von Martina'));
  // wieder geöffnet: wartet wieder auf Martina
  await martina.api('PATCH', `/api/aufgaben/${m.id}`, { status: 'offen' });
  s = await aufgabeVon(max, a.id);
  assert.equal(s.status, 'wartet');
  assert.equal(s.wartet_auf_id, ids.pMartina);
  assert.ok((await verlaufVon(max, a.id)).some((e) => e.text === 'Wieder geöffnet von Martina'));
  // verworfen: Delegation aufgehoben
  await martina.api('PATCH', `/api/aufgaben/${m.id}`, { status: 'verworfen' });
  s = await aufgabeVon(max, a.id);
  assert.equal(s.status, 'offen');
  assert.equal(s.wartet_auf_id, null);
  assert.ok((await verlaufVon(max, a.id)).some((e) => e.text === 'Verworfen von Martina'));
  // Martinas Aufgabe ist unverändert verworfen, nichts hat zurückgespiegelt
  assert.equal((await aufgabeVon(martina, m.id)).status, 'verworfen');
  await martina.api('PATCH', `/api/aufgaben/${m.id}`, { status: 'offen' });
  assert.equal((await aufgabeVon(max, a.id)).status, 'wartet', 'auch nach Verwerfen wieder geöffnet');
});

test('Ablehnen mit Grund: Delegation beim Absender aufgehoben, Grund im Verlauf und an der Aufgabe', async () => {
  const b = (await max.api('POST', '/api/aufgaben', { titel: 'Budget planen', rolle: 'K', wartet_auf_id: ids.pMartina, zuweisen: true })).daten;
  assert.equal(b.status, 'wartet');
  assert.equal(b.zuweisung.status, 'offen', 'Zuweisen auch beim Anlegen');
  const z = (await offeneVon(martina)).find((x) => x.titel === 'Budget planen');
  assert.equal((await martina.api('POST', `/api/zuweisungen/${z.id}/ablehnen`, { grund: 'x'.repeat(501) })).status, 400);
  assert.equal((await martina.api('POST', `/api/zuweisungen/${z.id}/ablehnen`, { grund: 'Keine Kapazität bis Februar' })).status, 200);
  const s = await aufgabeVon(max, b.id);
  assert.equal(s.status, 'offen');
  assert.equal(s.wartet_auf_id, null);
  assert.equal(s.zuweisung.status, 'abgelehnt');
  assert.equal(s.zuweisung.grund, 'Keine Kapazität bis Februar');
  assert.ok((await verlaufVon(max, b.id)).some((e) => e.text === 'Abgelehnt von Martina: Keine Kapazität bis Februar'));
  assert.ok(!(await offeneVon(martina)).some((x) => x.id === z.id));
  assert.equal((await martina.api('POST', `/api/zuweisungen/${z.id}/ablehnen`, {})).status, 409);
  // Grund liegt mit Max' Schlüssel verschlüsselt
  assert.match((db.prepare('SELECT grund FROM zuweisungen WHERE id = ?').get(z.id) as { grund: string }).grund, /^v1:/);
  // ohne Grund
  const c = (await max.api('POST', '/api/aufgaben', { titel: 'Ohne Grund', rolle: 'K', wartet_auf_id: ids.pMartina, zuweisen: true })).daten;
  await martina.api('POST', `/api/zuweisungen/${c.zuweisung.id}/ablehnen`, {});
  assert.ok((await verlaufVon(max, c.id)).some((e) => e.text === 'Abgelehnt von Martina'));
});

test('Zurückziehen: offen verschwindet, angenommen bleibt mit Hinweis; auch bei Weiterdelegieren, Verwerfen und Löschen', async () => {
  const neu = async (titel: string) =>
    (await max.api('POST', '/api/aufgaben', { titel, rolle: 'S', wartet_auf_id: ids.pMartina, zuweisen: true })).daten as { id: number; zuweisung: { id: number } };
  // offen, Delegation aufgehoben
  const a = await neu('Rückzug offen');
  assert.ok((await offeneVon(martina)).some((x) => x.id === a.zuweisung.id));
  await max.api('PATCH', `/api/aufgaben/${a.id}`, { wartet_auf_id: null });
  assert.ok(!(await offeneVon(martina)).some((x) => x.id === a.zuweisung.id));
  assert.equal((await aufgabeVon(max, a.id)).zuweisung, undefined);
  assert.ok(!(await max.api('GET', '/api/zuweisungen')).daten.ausgehend.some((x: any) => x.id === a.zuweisung.id));
  // offen, an jemand anderen delegiert
  const b = await neu('Rückzug weiterdelegiert');
  await max.api('PATCH', `/api/aufgaben/${b.id}`, { wartet_auf_id: ids.pTina });
  assert.ok(!(await offeneVon(martina)).some((x) => x.id === b.zuweisung.id));
  // offen, nur die Zuweisung zurückziehen (zuweisen: false): Delegation bleibt
  const w = await neu('Rückzug ohne Delegation aufzuheben');
  const nurZurueck = await max.api('PATCH', `/api/aufgaben/${w.id}`, { zuweisen: false });
  assert.equal(nurZurueck.daten.status, 'wartet');
  assert.equal(nurZurueck.daten.wartet_auf_id, ids.pMartina);
  assert.equal(nurZurueck.daten.zuweisung, undefined);
  assert.ok(!(await offeneVon(martina)).some((x) => x.id === w.zuweisung.id));
  // und wieder zuweisen
  const wieder = await max.api('PATCH', `/api/aufgaben/${w.id}`, { zuweisen: true });
  assert.equal(wieder.daten.zuweisung.status, 'offen');
  assert.ok((await offeneVon(martina)).some((x) => x.id === wieder.daten.zuweisung.id));
  // offen, gelöscht
  const d = await neu('Rückzug gelöscht');
  assert.equal((await max.api('DELETE', `/api/aufgaben/${d.id}`)).status, 200);
  assert.ok(!(await offeneVon(martina)).some((x) => x.id === d.zuweisung.id));

  // angenommen, dann verwirft Max: Martinas Aufgabe bleibt, Verknüpfung endet
  const c = await neu('Rückzug angenommen');
  const m = (await martina.api('POST', `/api/zuweisungen/${c.zuweisung.id}/annehmen`, {})).daten;
  await max.api('PATCH', `/api/aufgaben/${c.id}`, { status: 'verworfen' });
  const beiMartina = await aufgabeVon(martina, m.id);
  assert.equal(beiMartina.status, 'offen');
  assert.equal(beiMartina.zuweisung.status, 'zurueckgezogen');
  assert.ok((await verlaufVon(martina, m.id)).some((e) => e.text === 'Max hat die Zuweisung zurückgezogen' && e.quelle === 'zuweisung'));
  // danach kein Abgleich mehr
  await max.api('PATCH', `/api/aufgaben/${c.id}`, { titel: 'Rückzug angenommen, neuer Titel', status: 'offen' });
  assert.equal((await aufgabeVon(martina, m.id)).titel, 'Rückzug angenommen');
  await martina.api('PATCH', `/api/aufgaben/${m.id}`, { status: 'erledigt' });
  assert.notEqual((await aufgabeVon(max, c.id)).status, 'erledigt', 'Erledigen kommt nicht mehr an');

  // angenommen, dann löscht Max: Martinas Aufgabe bleibt mit Hinweis
  const e = await neu('Rückzug angenommen gelöscht');
  const m2 = (await martina.api('POST', `/api/zuweisungen/${e.zuweisung.id}/annehmen`, {})).daten;
  await max.api('DELETE', `/api/aufgaben/${e.id}`);
  assert.equal((await aufgabeVon(martina, m2.id)).titel, 'Rückzug angenommen gelöscht');
  assert.ok((await verlaufVon(martina, m2.id)).some((x) => x.text === 'Max hat die Zuweisung zurückgezogen'));

  // Empfänger löscht seine Aufgabe: beim Absender wird die Delegation aufgehoben
  const f = await neu('Empfänger löscht');
  const m3 = (await martina.api('POST', `/api/zuweisungen/${f.zuweisung.id}/annehmen`, {})).daten;
  await martina.api('DELETE', `/api/aufgaben/${m3.id}`);
  const s = await aufgabeVon(max, f.id);
  assert.equal(s.status, 'offen');
  assert.equal(s.wartet_auf_id, null);
  assert.ok((await verlaufVon(max, f.id)).some((x) => x.text === 'Gelöscht von Martina'));
});

test('Verlauf beidseitig, ohne Schleife; Systemeinträge werden nicht gespiegelt', async () => {
  const a = (await max.api('POST', '/api/aufgaben', { titel: 'Verlauf hin und her', rolle: 'S', wartet_auf_id: ids.pMartina, zuweisen: true })).daten;
  const m = (await martina.api('POST', `/api/zuweisungen/${a.zuweisung.id}/annehmen`, {})).daten;
  await max.api('POST', `/api/aufgaben/${a.id}/verlauf`, { text: 'Unterlagen liegen im Teams-Kanal' });
  await martina.api('POST', `/api/aufgaben/${m.id}/verlauf`, { text: 'Erster Entwurf fertig' });

  const vM = await verlaufVon(martina, m.id);
  const vX = await verlaufVon(max, a.id);
  assert.ok(vM.some((e) => e.text === 'Max: Unterlagen liegen im Teams-Kanal' && e.quelle === 'zuweisung'));
  assert.ok(vX.some((e) => e.text === 'Martina: Erster Entwurf fertig' && e.quelle === 'zuweisung'));
  // keine Schleife: jeder Text genau einmal je Seite, nichts doppelt gespiegelt
  assert.equal(vX.filter((e) => e.text.includes('Unterlagen liegen')).length, 1);
  assert.equal(vM.filter((e) => e.text.includes('Erster Entwurf')).length, 1);
  assert.ok(![...vM, ...vX].some((e) => /^(Max|Martina): (Max|Martina):/.test(e.text)));
  // Systemeinträge (Annahme, Zuweisen) bleiben auf ihrer Seite
  assert.ok(!vM.some((e) => e.text.includes('Angenommen von')));
  assert.ok(!vX.some((e) => e.text.includes('Zugewiesen von')));
});

test('Änderungen des Absenders: vor dem Annehmen in der offenen Zuweisung, danach mit Verlaufseintrag; nicht zurück', async () => {
  const a = (await max.api('POST', '/api/aufgaben', { titel: 'Erste Fassung', rolle: 'S', wartet_auf_id: ids.pMartina, zuweisen: true })).daten;
  await max.api('PATCH', `/api/aufgaben/${a.id}`, { titel: 'Zweite Fassung', notiz: 'Mit Anhang', faellig: '2027-02-01' });
  const z = (await offeneVon(martina)).find((x) => x.id === a.zuweisung.id);
  assert.equal(z.titel, 'Zweite Fassung');
  assert.equal(z.notiz, 'Mit Anhang');
  assert.equal(z.faellig, '2027-02-01');

  const m = (await martina.api('POST', `/api/zuweisungen/${a.zuweisung.id}/annehmen`, { rolle: 'k' })).daten;
  assert.equal(m.rolle, 'K', 'gewählte Rolle');
  assert.equal(m.titel, 'Zweite Fassung');
  await max.api('PATCH', `/api/aufgaben/${a.id}`, { faellig: '2027-03-01' });
  assert.equal((await aufgabeVon(martina, m.id)).faellig, '2027-03-01');
  assert.ok((await verlaufVon(martina, m.id)).some((e) => e.text === 'Max: Fälligkeit geändert'));
  await max.api('PATCH', `/api/aufgaben/${a.id}`, { titel: 'Dritte Fassung', notiz: 'Neue Notiz' });
  const neu = await aufgabeVon(martina, m.id);
  assert.equal(neu.titel, 'Dritte Fassung');
  assert.equal(neu.notiz, 'Neue Notiz');
  assert.ok((await verlaufVon(martina, m.id)).some((e) => e.text === 'Max: Titel und Notiz geändert'));
  // andere Felder (Priorität) und Änderungen des Empfängers gehen nicht hinüber
  await max.api('PATCH', `/api/aufgaben/${a.id}`, { prio: 2 });
  assert.equal((await aufgabeVon(martina, m.id)).prio, 0);
  await martina.api('PATCH', `/api/aufgaben/${m.id}`, { titel: 'Martinas Fassung', faellig: '2027-04-01' });
  const beiMax = await aufgabeVon(max, a.id);
  assert.equal(beiMax.titel, 'Dritte Fassung');
  assert.equal(beiMax.faellig, '2027-03-01');
});

test('Vertraulich: kein Titel in der Mail oder im fremden Verlauf, bleibt beim Empfänger vertraulich, Token ohne Recht sieht nichts', async () => {
  post.length = 0;
  assert.equal((await martina.api('PATCH', '/api/konto', { zuweisungMail: true })).status, 400, 'ohne E-Mail-Adresse');
  await martina.api('PATCH', '/api/konto', { email: 'martina@example.org', zuweisungMail: true });
  const g = (await max.api('POST', '/api/aufgaben', { titel: 'Personalgespräch Anna', rolle: 'P', vertraulich: true, wartet_auf_id: ids.pMartina, zuweisen: true })).daten;
  await ausstehendeMails();
  assert.equal(post.length, 1);
  const n = post[0];
  assert.equal(n.an, 'martina@example.org');
  assert.equal(n.betreff, 'Neue Aufgabe von Max');
  for (const teil of [n.betreff, n.text, n.html ?? '']) assert.ok(!teil.includes('Personalgespräch'), 'kein vertraulicher Titel');
  assert.match(n.text, /Vertrauliche Aufgabe/);
  assert.match(n.html ?? '', /href="https:\/\/app\.example\/#\/heute"/);
  assert.match(n.html ?? '', /Ansehen und annehmen/);

  // Token ohne Recht „vertraulich“: verdeckt und nicht annehmbar
  const t = new Client();
  t.token = legeTokenAn(db, ids.martina, { name: 'Ohne', rechte: ['lesen', 'schreiben'] }).token;
  const liste = (await t.api('GET', '/api/zuweisungen')).daten.eingehend;
  const verdeckt = liste.find((x: any) => x.id === g.zuweisung.id);
  assert.equal(verdeckt.titel, 'Vertraulich');
  assert.equal(verdeckt.verdeckt, true);
  assert.ok(!JSON.stringify((await t.api('GET', '/api/daten')).daten).includes('Personalgespräch'));
  assert.equal((await t.api('POST', `/api/zuweisungen/${g.zuweisung.id}/annehmen`, {})).status, 403);

  const m = (await martina.api('POST', `/api/zuweisungen/${g.zuweisung.id}/annehmen`, {})).daten;
  assert.equal(m.vertraulich, true, 'bleibt beim Empfänger vertraulich');
  assert.equal(m.rolle, 'C');
  // Martina hebt die Vertraulichkeit auf: Einträge von Max kommen nur als Hinweis an
  await martina.api('PATCH', `/api/aufgaben/${m.id}`, { vertraulich: false });
  await max.api('POST', `/api/aufgaben/${g.id}/verlauf`, { text: 'Gespräch mit Anna am Montag' });
  const v = await verlaufVon(martina, m.id);
  assert.ok(!v.some((e) => e.text.includes('Montag')));
  assert.ok(v.some((e) => e.text.startsWith('Max hat einen Eintrag ergänzt')));
  assert.ok(!v.some((e) => e.text.includes('Personalgespräch')));

  // nicht vertraulich: Titel in der Mail
  post.length = 0;
  await max.api('POST', '/api/aufgaben', { titel: 'Bericht abstimmen', rolle: 'S', faellig: '2027-01-20', wartet_auf_id: ids.pMartina, zuweisen: true });
  await ausstehendeMails();
  assert.equal(post.length, 1);
  assert.match(post[0].text, /Bericht abstimmen \(fällig 20\.01\.2027\)/);
  assert.match(post[0].html ?? '', /Bericht abstimmen/);
});

test('Mail nur bei Einwilligung; ein Fehler beim Versand blockiert das Zuweisen nicht', async () => {
  post.length = 0;
  await martina.api('PATCH', '/api/konto', { zuweisungMail: false });
  await max.api('POST', '/api/aufgaben', { titel: 'Ohne Mail', rolle: 'S', wartet_auf_id: ids.pMartina, zuweisen: true });
  await ausstehendeMails();
  assert.equal(post.length, 0, 'Martina hat Mails ausgeschaltet');
  // Anna: eingewilligt in Zuweisungen, aber keine Mail-Einwilligung und keine Adresse
  await max.api('POST', '/api/aufgaben', { titel: 'An Anna', rolle: 'S', wartet_auf_id: ids.pAnna, zuweisen: true });
  await ausstehendeMails();
  assert.equal(post.length, 0);

  const fehler: unknown[] = [];
  const log = console.error;
  console.error = (...x: unknown[]) => void fehler.push(x);
  try {
    await martina.api('PATCH', '/api/konto', { zuweisungMail: true });
    setzeZuweisungsVersand({ senden: async () => Promise.reject(new Error('SMTP nicht erreichbar')) });
    const r = await max.api('POST', '/api/aufgaben', { titel: 'Trotz Fehler', rolle: 'S', wartet_auf_id: ids.pMartina, zuweisen: true });
    assert.equal(r.status, 201);
    assert.equal(r.daten.zuweisung.status, 'offen');
    await ausstehendeMails();
    assert.equal(fehler.length, 1, 'nur protokolliert');
  } finally {
    console.error = log;
    setzeZuweisungsVersand({ senden: testVersand });
    await martina.api('PATCH', '/api/konto', { zuweisungMail: false });
  }
});

test('Grenzen: 50 neue Zuweisungen je Stunde und Absender, 200 offene je Empfänger (429, nichts geändert)', async () => {
  const viel = legeBenutzerAn(db, haupt, 'viel', null, false, { anzeigename: 'Viel Beispiel' });
  const voll = legeBenutzerAn(db, haupt, 'voll', null, false, { anzeigename: 'Voll Beispiel' });
  db.prepare("UPDATE users SET password_hash = 'x', empfangen = 1 WHERE id IN (?, ?)").run(viel.id, voll.id);
  const k = kontext(db, haupt, viel.id);
  const pAnna = repo.erstellePerson(k, { name: 'Anna', benutzer_id: ids.anna }).id;
  const pVoll = repo.erstellePerson(k, { name: 'Voll', benutzer_id: voll.id }).id;
  const jetzt = new Date().toISOString();
  const ins = db.prepare("INSERT INTO zuweisungen(von_user, an_user, status, created_at, updated_at) VALUES (?, ?, 'abgelehnt', ?, ?)");
  for (let i = 0; i < 50; i++) ins.run(viel.id, ids.anna, jetzt, jetzt);
  const a = repo.erstelleAufgabe(k, { titel: 'Eine zu viel', rolle: 'S' });
  assert.throws(
    () => repo.aendereAufgabe(k, a.id, { wartet_auf_id: pAnna, zuweisen: true }),
    (e: any) => e.status === 429 && /Höchstens 50 Zuweisungen pro Stunde/.test(e.message),
  );
  assert.equal(repo.holeAufgabe(k, a.id).status, 'offen', 'nichts halb gespeichert');
  assert.equal(repo.holeAufgabe(k, a.id).wartet_auf_id, null);
  // ältere als eine Stunde zählen nicht
  db.prepare('UPDATE zuweisungen SET created_at = ? WHERE von_user = ?').run(new Date(Date.now() - 2 * 3600_000).toISOString(), viel.id);

  const ins2 = db.prepare("INSERT INTO zuweisungen(von_user, an_user, status) VALUES (?, ?, 'offen')");
  for (let i = 0; i < 200; i++) ins2.run(ids.anna, voll.id); // Absender egal, zählt beim Empfänger
  assert.throws(
    () => repo.aendereAufgabe(k, a.id, { wartet_auf_id: pVoll, zuweisen: true }),
    (e: any) => e.status === 429 && /200 offene Zuweisungen/.test(e.message),
  );
  // bei Anna geht es wieder (Stunde vorbei)
  assert.equal(repo.aendereAufgabe(k, a.id, { wartet_auf_id: pAnna, zuweisen: true }).zuweisung?.status, 'offen');

  // REST: 429 mit deutscher Meldung
  for (let i = 0; i < 50; i++) ins.run(ids.max, ids.anna, new Date().toISOString(), new Date().toISOString());
  const r = await max.api('POST', '/api/aufgaben', { titel: 'Zu viel', rolle: 'S', wartet_auf_id: ids.pAnna, zuweisen: true });
  assert.equal(r.status, 429);
  assert.match(r.daten.fehler, /Höchstens 50 Zuweisungen pro Stunde/);
  db.prepare("DELETE FROM zuweisungen WHERE von_user = ? AND von_task IS NULL AND status = 'abgelehnt'").run(ids.max);
});

test('MCP: verknüpfen per Anzeigename, zuweisen, annehmen, ablehnen, Zuweisungen lesen, Verlauf', async () => {
  const tMax = legeTokenAn(db, ids.max, { name: 'Claude', rechte: ['lesen', 'schreiben', 'vertraulich'] }).token;
  const tMartina = legeTokenAn(db, ids.martina, { name: 'Claude', rechte: ['lesen', 'schreiben', 'vertraulich'] }).token;
  const tLesen = legeTokenAn(db, ids.max, { name: 'Nur lesen', rechte: ['lesen'] }).token;

  // person_aendern versteht benutzer (Anzeigename); nur auffindbare
  await werkzeug(tMax, 'person_anlegen', { name: 'Kollegin Still', beziehung: 'kollege' });
  assert.equal((await werkzeug(tMax, 'person_aendern', { person: 'Kollegin Still', benutzer: 'still' })).fehler, true, 'still empfängt nicht');
  const unklar = await werkzeug(tMax, 'person_aendern', { person: 'Kollegin Still', benutzer: 'Kollege Beispiel' });
  assert.equal(unklar.fehler, true);
  assert.match(unklar.daten, /nicht eindeutig/);
  const v = await werkzeug(tMax, 'person_aendern', { person: 'Kollegin Still', benutzer: 'Kollege Beispiel 3' });
  assert.equal(v.fehler, false);
  assert.equal(v.daten.geaendert.app_benutzer, 'Kollege Beispiel 3');
  assert.equal((await werkzeug(tMax, 'person_aendern', { person: 'Kollegin Still', benutzer: null })).daten.geaendert.app_benutzer, null);
  const personen = (await werkzeug(tMax, 'personen', {})).daten;
  assert.equal(personen.find((p: any) => p.name === 'Martina').app_benutzer, 'Martina Beispiel');

  const a = (await werkzeug(tMax, 'aufgabe_anlegen', { titel: 'Über MCP zugewiesen', rolle: 'S' })).daten.angelegt;
  assert.equal((await werkzeug(tLesen, 'aufgabe_zuweisen', { id: a.id, an: 'Martina' })).fehler, true, 'Recht schreiben nötig');
  const z = await werkzeug(tMax, 'aufgabe_zuweisen', { id: a.id, an: 'Martina' });
  assert.equal(z.fehler, false);
  assert.equal(z.daten.zugewiesen.status, 'wartet');
  assert.equal(z.daten.zugewiesen.wartet_auf, 'Martina');
  assert.ok(z.daten.zugewiesen.nachhaken, 'Nachhaken gesetzt');
  assert.deepEqual(z.daten.zugewiesen.zuweisung, { an: 'Martina', status: 'offen' });
  assert.equal((await werkzeug(tMax, 'aufgabe_zuweisen', { id: a.id, an: 'Tina' })).fehler, true, 'nicht verknüpft');

  const liste = (await werkzeug(tMartina, 'zuweisungen', {})).daten;
  const ein = liste.eingehend.find((x: any) => x.titel === 'Über MCP zugewiesen');
  assert.equal(ein.von, 'Max');
  assert.equal(ein.rolle_vorschlag, 'C');
  const an = await werkzeug(tMartina, 'zuweisung_annehmen', { id: ein.id, rolle: 'S' });
  assert.equal(an.fehler, false);
  assert.equal(an.daten.angenommen.rolle, 'S');
  assert.deepEqual(an.daten.angenommen.zuweisung, { von: 'Max' });
  assert.equal((await werkzeug(tMartina, 'zuweisung_annehmen', { id: ein.id })).fehler, true, 'nicht mehr offen');
  assert.ok((await werkzeug(tMartina, 'zuweisungen', {})).daten.angenommen.some((x: any) => x.id === ein.id && x.aufgabe_id === an.daten.angenommen.id));

  // Verlauf über MCP wird gespiegelt
  await werkzeug(tMax, 'verlauf_eintragen', { id: a.id, text: 'Rückfrage per MCP' });
  const det = (await werkzeug(tMartina, 'aufgabe_details', { id: an.daten.angenommen.id })).daten;
  assert.ok(det.verlauf.some((e: any) => e.text === 'Max: Rückfrage per MCP'));
  // erledigen über MCP meldet zurück
  await werkzeug(tMartina, 'aufgabe_erledigen', { id: an.daten.angenommen.id, ergebnis: 'Fertig abgestimmt' });
  const beiMax = (await werkzeug(tMax, 'aufgabe_details', { id: a.id })).daten;
  assert.equal(beiMax.status, 'erledigt');
  assert.ok(beiMax.verlauf.some((e: any) => e.text === 'Martina: Fertig abgestimmt'));
  assert.ok(beiMax.verlauf.some((e: any) => e.text === 'Erledigt von Martina'));

  // ablehnen über MCP
  const b = (await werkzeug(tMax, 'aufgabe_anlegen', { titel: 'MCP abgelehnt', rolle: 'S' })).daten.angelegt;
  await werkzeug(tMax, 'aufgabe_zuweisen', { id: b.id, an: 'Martina' });
  const zb = (await werkzeug(tMartina, 'zuweisungen', {})).daten.eingehend.find((x: any) => x.titel === 'MCP abgelehnt');
  assert.equal((await werkzeug(tMartina, 'zuweisung_ablehnen', { id: zb.id, grund: 'Falsche Ansprechpartnerin' })).fehler, false);
  const aus = (await werkzeug(tMax, 'zuweisungen', {})).daten.ausgehend.find((x: any) => x.id === zb.id);
  assert.equal(aus.status, 'abgelehnt');
  assert.equal(aus.grund, 'Falsche Ansprechpartnerin');
  assert.equal((await werkzeug(tMax, 'zuweisung_ablehnen', { id: zb.id })).fehler, true, 'fremde Zuweisung');
});

test('Abnahme: Erledigt beim Kollegen bleibt beim Absender markiert; Zurückgeben öffnet beim Kollegen, Abnehmen hakt ab', async () => {
  assert.equal((await max.api('PUT', '/api/einstellungen/funktionen_aus', { value: null })).status, 200);
  const a = (await max.api('POST', '/api/aufgaben', { titel: 'Bericht zur Abnahme', rolle: 'S', wartet_auf_id: ids.pMartina, zuweisen: true })).daten;
  const m = (await martina.api('POST', `/api/zuweisungen/${a.zuweisung.id}/annehmen`, {})).daten;
  await martina.api('PATCH', `/api/aufgaben/${m.id}`, { status: 'erledigt' });
  const x = await aufgabeVon(max, a.id);
  assert.equal(x.status, 'wartet', 'bleibt beim Absender in der Liste');
  assert.ok(x.gemeldet_at);
  assert.equal(x.gemeldet_person, ids.pMartina);
  assert.ok((await verlaufVon(max, a.id)).some((e) => e.text === 'Erledigt gemeldet von Martina – bitte abnehmen'));
  // zurückgeben: bei Martina wieder offen, mit Grund
  const zu = await max.api('POST', `/api/aufgaben/${a.id}/zurueckgeben`, { grund: 'Quellen fehlen' });
  assert.equal(zu.status, 200);
  assert.equal(zu.daten.gemeldet_at, null);
  assert.equal(zu.daten.status, 'wartet');
  assert.equal((await aufgabeVon(martina, m.id)).status, 'offen');
  assert.ok((await verlaufVon(martina, m.id)).some((e) => e.text === 'Max: Zurückgegeben, noch nicht abgenommen – Quellen fehlen'));
  assert.equal((await aufgabeVon(max, a.id)).zuweisung.status, 'angenommen');
  // erneut erledigt, dann abnehmen
  await martina.api('PATCH', `/api/aufgaben/${m.id}`, { status: 'erledigt' });
  assert.ok((await aufgabeVon(max, a.id)).gemeldet_at);
  const ab = await max.api('POST', `/api/aufgaben/${a.id}/abnehmen`);
  assert.equal(ab.status, 200);
  assert.equal(ab.daten.status, 'erledigt');
  assert.equal((await aufgabeVon(martina, m.id)).status, 'erledigt', 'beim Kollegen bleibt es erledigt');
});

test('Sicherung: Verknüpfungen werden nicht mitgesichert, Einspielen löst die Zuweisungen des Kontos', async () => {
  const kMax = kontext(db, haupt, ids.max);
  const a = (await max.api('POST', '/api/aufgaben', { titel: 'Vor der Sicherung', rolle: 'S', wartet_auf_id: ids.pMartina, zuweisen: true })).daten;
  const m = (await martina.api('POST', `/api/zuweisungen/${a.zuweisung.id}/annehmen`, {})).daten;
  const offen = (await max.api('POST', '/api/aufgaben', { titel: 'Noch offen vor der Sicherung', rolle: 'S', wartet_auf_id: ids.pMartina, zuweisen: true })).daten;

  const s = erstelleSicherung(kMax, 'max');
  spieleSicherungEin(kMax, s);
  assert.ok(repo.listePersonen(kMax).every((p) => p.benutzer_id == null), 'Verknüpfungen gelöst');
  assert.equal(
    (db.prepare("SELECT count(*) n FROM zuweisungen WHERE von_user = ? AND status IN ('offen', 'angenommen', 'erledigt', 'verworfen')").get(ids.max) as { n: number }).n,
    0,
  );
  assert.ok(!(await offeneVon(martina)).some((x) => x.id === offen.zuweisung.id));
  assert.ok((await verlaufVon(martina, m.id)).some((e) => e.text === 'Max hat die Zuweisung zurückgezogen'));
  assert.equal((await aufgabeVon(martina, m.id)).titel, 'Vor der Sicherung', 'Martinas Aufgabe bleibt');
});
