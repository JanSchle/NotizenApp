// Mehrfachauswahl mit Sammelaktionen: jede Aktion, Rückgängig, Trennung der Benutzer, Vertrauliches,
// Vorhaben, Wiederholung, Transaktion (eine ungültige Id → nichts geändert) und Höchstzahl. Nur erfundene Namen.

import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { createServer, type Server } from 'node:http';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { randomBytes } from 'node:crypto';
import { oeffneDb, type DB } from '../server/db.ts';
import { legeBenutzerAn } from '../server/auth.ts';
import { erstelleApp } from '../server/app.ts';
import { MCP_PFAD } from '../server/mcp.ts';
import { legeTokenAn } from '../server/tokens.ts';
import { setzeVorhabenVersand, ausstehendeVorhabenMails } from '../server/alltag/vorhaben.ts';
import { heute, plusTage, plusWerktage } from '../shared/dates.ts';
import { MAX_SAMMEL, naechsterMontag, plusMonate, verschobenesDatum } from '../shared/sammel.ts';

let server: Server;
let db: DB;
let basis = '';
const dir = mkdtempSync(join(tmpdir(), 'aufgaben-sammel-'));
const haupt = randomBytes(32);
const pw = randomBytes(12).toString('base64url');
const T = heute();
const ids: Record<string, number> = {};

class Client {
  cookie = '';
  async api(methode: string, pfad: string, body?: unknown, extra: Record<string, string> = {}) {
    const res = await fetch(basis + pfad, {
      method: methode,
      headers: { 'Content-Type': 'application/json', 'X-Aufgaben': '1', ...(this.cookie ? { Cookie: this.cookie } : {}), ...extra },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
    const sc = res.headers.get('set-cookie');
    if (sc) this.cookie = sc.split(';')[0];
    const typ = res.headers.get('content-type') ?? '';
    return { status: res.status, daten: typ.includes('json') ? await res.json() : await res.text() };
  }
}

const max = new Client();
const erika = new Client();

async function anmelden(c: Client, name: string) {
  const r = await c.api('POST', '/api/login', { benutzername: name, passwort: pw });
  assert.equal(r.status, 200, `Anmeldung ${name}`);
}

async function neu(c: Client, e: Record<string, unknown>): Promise<any> {
  const r = await c.api('POST', '/api/aufgaben', { rolle: 'S', ...e });
  assert.equal(r.status, 201, JSON.stringify(r.daten));
  return r.daten;
}

const hole = async (c: Client, id: number) => (await c.api('GET', `/api/aufgaben/${id}`)).daten;
const sammel = (c: Client, ids: number[], aktion: string, werte?: Record<string, unknown>) => c.api('POST', '/api/aufgaben/sammel', { ids, aktion, ...(werte ? { werte } : {}) });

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

before(async () => {
  db = oeffneDb(dir);
  ids.max = legeBenutzerAn(db, haupt, 'max', pw, false, { anzeigename: 'Max Muster' }).id;
  ids.erika = legeBenutzerAn(db, haupt, 'erika', pw, false, { anzeigename: 'Erika Beispiel' }).id;
  setzeVorhabenVersand({ senden: async () => {}, adresse: 'https://app.example' });
  server = createServer(erstelleApp({ db, webDir: join(dir, 'web'), hauptschluessel: haupt, totpPflicht: false }));
  await new Promise<void>((ok) => server.listen(0, '127.0.0.1', ok));
  const adr = server.address();
  basis = `http://127.0.0.1:${typeof adr === 'object' && adr ? adr.port : 0}`;
  await anmelden(max, 'max');
  await anmelden(erika, 'erika');
});

after(async () => {
  await ausstehendeVorhabenMails();
  setzeVorhabenVersand({ senden: null, adresse: undefined });
  server.close();
  db.close();
  rmSync(dir, { recursive: true, force: true });
});

test('Rechenhilfen: Monate am Monatsende, relatives Verschieben ab heute, nächster Montag', () => {
  assert.equal(plusMonate('2027-01-31', 1), '2027-02-28');
  assert.equal(plusMonate('2028-01-31', 1), '2028-02-29');
  assert.equal(plusMonate('2026-12-15', 1), '2027-01-15');
  assert.equal(verschobenesDatum(null, { tage: 7 }, '2026-12-18'), '2026-12-25', 'ohne Datum ab heute');
  assert.equal(verschobenesDatum('2026-12-01', { tage: 7 }, '2026-12-18'), '2026-12-25', 'Überfälliges ab heute');
  assert.equal(verschobenesDatum('2027-01-10', { tage: 7 }, '2026-12-18'), '2027-01-17', 'ab der eigenen Fälligkeit');
  assert.equal(verschobenesDatum('2027-01-10', { monate: 1 }, '2026-12-18'), '2027-02-10');
  assert.equal(naechsterMontag('2026-12-18'), '2026-12-21', 'Freitag → Montag');
  assert.equal(naechsterMontag('2026-12-21'), '2026-12-28', 'Montag → Montag in einer Woche');
});

test('erledigen und verwerfen mit Rückgängig; Abgeschlossenes wird übersprungen', async () => {
  const a = await neu(max, { titel: 'Firewall-Regeln prüfen' });
  const b = await neu(max, { titel: 'Lieferantenliste aktualisieren', prio: 1 });
  const c = await neu(max, { titel: 'Altes Thema', status: 'erledigt' });
  const r = await sammel(max, [a.id, b.id, c.id], 'erledigen');
  assert.equal(r.status, 200, JSON.stringify(r.daten));
  assert.deepEqual(r.daten.geaendert, [a.id, b.id]);
  assert.deepEqual(r.daten.uebersprungen, [c.id]);
  assert.equal((await hole(max, a.id)).status, 'erledigt');
  assert.equal((await hole(max, b.id)).status, 'erledigt');
  assert.ok(r.daten.rueckgaengig, 'Rückgängig möglich');
  const z = await max.api('POST', '/api/aufgaben/sammel', r.daten.rueckgaengig);
  assert.equal(z.status, 200, JSON.stringify(z.daten));
  assert.equal((await hole(max, a.id)).status, 'offen');
  assert.equal((await hole(max, b.id)).status, 'offen');
  assert.equal(z.daten.rueckgaengig, null, 'Rückgängig vom Rückgängig gibt es nicht');

  const v = await sammel(max, [a.id], 'verwerfen');
  assert.equal(v.status, 200);
  assert.equal((await hole(max, a.id)).status, 'verworfen');
  await max.api('POST', '/api/aufgaben/sammel', v.daten.rueckgaengig);
  assert.equal((await hole(max, a.id)).status, 'offen');
});

test('erledigen: wiederkehrende Aufgabe legt ihre nächste an, delegierte kommen beim Rückgängig als „wartet“ zurück', async () => {
  const p = (await max.api('POST', '/api/personen', { name: 'Martina Muster' })).daten;
  ids.martinaPerson = p.id;
  const serie = await neu(max, { titel: 'Backup prüfen', faellig: T, wiederholung: { einheit: 'woche', alle: 1 } });
  const deleg = await neu(max, { titel: 'Angebot einholen', wartet_auf_id: p.id, nachhaken: plusTage(T, 2) });
  assert.equal(deleg.status, 'wartet');
  const r = await sammel(max, [serie.id, deleg.id], 'erledigen');
  assert.equal(r.status, 200, JSON.stringify(r.daten));
  assert.equal(r.daten.neu.length, 1, 'Folgeaufgabe angelegt');
  const folge = await hole(max, r.daten.neu[0]);
  assert.equal(folge.titel, 'Backup prüfen');
  assert.equal(folge.status, 'offen');
  assert.equal(folge.faellig, plusTage(T, 7));
  await max.api('POST', '/api/aufgaben/sammel', r.daten.rueckgaengig);
  assert.equal((await hole(max, deleg.id)).status, 'wartet');
  assert.equal((await hole(max, serie.id)).status, 'offen');
});

test('verschieben: festes Datum, ohne Datum, relativ; Rückgängig stellt die alten Daten wieder her', async () => {
  const a = await neu(max, { titel: 'Notfallplan lesen', faellig: plusTage(T, -3) });
  const b = await neu(max, { titel: 'Schulung planen', faellig: plusTage(T, 10) });
  const c = await neu(max, { titel: 'Ohne Datum' });
  let r = await sammel(max, [a.id, b.id, c.id], 'verschieben', { tage: 7 });
  assert.equal(r.status, 200, JSON.stringify(r.daten));
  assert.equal((await hole(max, a.id)).faellig, plusTage(T, 7));
  assert.equal((await hole(max, b.id)).faellig, plusTage(T, 17));
  assert.equal((await hole(max, c.id)).faellig, plusTage(T, 7));
  await max.api('POST', '/api/aufgaben/sammel', r.daten.rueckgaengig);
  assert.equal((await hole(max, a.id)).faellig, plusTage(T, -3));
  assert.equal((await hole(max, b.id)).faellig, plusTage(T, 10));
  assert.equal((await hole(max, c.id)).faellig, null);

  r = await sammel(max, [a.id, b.id], 'verschieben', { faellig: '2027-03-01' });
  assert.equal((await hole(max, a.id)).faellig, '2027-03-01');
  r = await sammel(max, [a.id, b.id], 'verschieben', { faellig: null });
  assert.equal((await hole(max, b.id)).faellig, null);
  r = await sammel(max, [a.id], 'verschieben', { monate: 1 });
  assert.equal((await hole(max, a.id)).faellig, plusMonate(T, 1));
  assert.equal((await sammel(max, [a.id], 'verschieben', { faellig: 'morgen' })).status, 400);
  assert.equal((await sammel(max, [a.id], 'verschieben', {})).status, 400);
});

test('delegieren mit Nachhaken, Rolle, Priorität, Top 3 (höchstens 3)', async () => {
  const a = await neu(max, { titel: 'Pentest beauftragen' });
  const b = await neu(max, { titel: 'Zugänge prüfen', nachhaken: plusTage(T, 9) });
  let r = await sammel(max, [a.id, b.id], 'delegieren', { person_id: ids.martinaPerson });
  assert.equal(r.status, 200, JSON.stringify(r.daten));
  let x = await hole(max, a.id);
  assert.equal(x.status, 'wartet');
  assert.equal(x.wartet_auf_id, ids.martinaPerson);
  assert.equal(x.nachhaken, plusWerktage(T, 3), 'Standard +3 Werktage');
  assert.equal((await hole(max, b.id)).nachhaken, plusTage(T, 9), 'vorhandenes Nachhaken bleibt');
  await max.api('POST', '/api/aufgaben/sammel', r.daten.rueckgaengig);
  x = await hole(max, a.id);
  assert.equal(x.status, 'offen');
  assert.equal(x.wartet_auf_id, null);
  r = await sammel(max, [a.id, b.id], 'delegieren', { person_id: ids.martinaPerson, nachhaken: plusTage(T, 5) });
  assert.equal((await hole(max, b.id)).nachhaken, plusTage(T, 5));
  // fremde Person: 404, nichts geändert
  const fremd = (await erika.api('POST', '/api/personen', { name: 'Karl Beispiel' })).daten;
  assert.equal((await sammel(max, [a.id], 'delegieren', { person_id: fremd.id })).status, 404);

  r = await sammel(max, [a.id, b.id], 'rolle', { rolle: 'k' });
  assert.equal(r.status, 200);
  assert.equal((await hole(max, a.id)).rolle, 'K');
  await max.api('POST', '/api/aufgaben/sammel', r.daten.rueckgaengig);
  assert.equal((await hole(max, a.id)).rolle, 'S');
  assert.equal((await sammel(max, [a.id], 'rolle', { rolle: 'Q' })).status, 400);

  r = await sammel(max, [a.id, b.id], 'prio', { prio: 2 });
  assert.equal((await hole(max, b.id)).prio, 2);
  await max.api('POST', '/api/aufgaben/sammel', r.daten.rueckgaengig);
  assert.equal((await hole(max, b.id)).prio, 0);
  assert.equal((await sammel(max, [a.id], 'prio', { prio: 3 })).status, 400);

  const c = await neu(max, { titel: 'Drei' });
  const d = await neu(max, { titel: 'Vier' });
  r = await sammel(max, [a.id, b.id, c.id], 'top3', { an: true });
  assert.equal(r.status, 200, JSON.stringify(r.daten));
  assert.equal((await hole(max, c.id)).fokus, T);
  const zuviel = await sammel(max, [d.id], 'top3', { an: true });
  assert.equal(zuviel.status, 400);
  assert.match(zuviel.daten.fehler, /Höchstens 3/);
  assert.equal((await hole(max, d.id)).fokus, null);
  r = await sammel(max, [a.id, b.id, c.id, d.id], 'top3', { an: false });
  assert.deepEqual(r.daten.uebersprungen, [d.id]);
  assert.equal((await hole(max, a.id)).fokus, null);
  await max.api('POST', '/api/aufgaben/sammel', r.daten.rueckgaengig);
  assert.equal((await hole(max, a.id)).fokus, T);
  await sammel(max, [a.id, b.id, c.id], 'top3', { an: false });
});

test('delegieren mit Zuweisung in der App: beim Kollegen zum Annehmen, ohne Rückgängig', async () => {
  assert.equal((await erika.api('PATCH', '/api/konto', { empfangen: true })).status, 200);
  const p = (await max.api('POST', '/api/personen', { name: 'Erika Beispiel', benutzer_id: ids.erika })).daten;
  const a = await neu(max, { titel: 'Audit vorbereiten' });
  const b = await neu(max, { titel: 'Richtlinie entwerfen' });
  const r = await sammel(max, [a.id, b.id], 'delegieren', { person_id: p.id, zuweisen: true });
  assert.equal(r.status, 200, JSON.stringify(r.daten));
  assert.equal(r.daten.rueckgaengig, null);
  assert.ok((await hole(max, a.id)).zuweisung, 'Zuweisung an der Aufgabe');
  const daten = (await erika.api('GET', '/api/daten')).daten;
  assert.equal(daten.zuweisungen.length, 2, 'beide bei Erika zum Annehmen');
});

test('Trennung der Benutzer: fremde Ids → 404, nichts geändert', async () => {
  const eigene = await neu(max, { titel: 'Eigene Aufgabe' });
  const fremde = await neu(erika, { titel: 'Fremde Aufgabe' });
  const r = await sammel(max, [eigene.id, fremde.id], 'erledigen');
  assert.equal(r.status, 404);
  assert.match(r.daten.fehler, new RegExp(`#${fremde.id}`));
  assert.match(r.daten.fehler, /Nichts wurde geändert/);
  assert.equal((await hole(max, eigene.id)).status, 'offen');
  assert.equal((await hole(erika, fremde.id)).status, 'offen');
  assert.equal((await sammel(max, [fremde.id], 'loeschen')).status, 404);
  assert.equal((await hole(erika, fremde.id)).titel, 'Fremde Aufgabe');
});

test('Transaktion: scheitert eine Aufgabe, bleibt alles unverändert (Rückgängig auf gelöschte Aufgabe)', async () => {
  const a = await neu(max, { titel: 'Eins', faellig: plusTage(T, 1) });
  const b = await neu(max, { titel: 'Zwei', faellig: plusTage(T, 2) });
  const r = await sammel(max, [a.id, b.id], 'verschieben', { faellig: plusTage(T, 30) });
  const zurueck = r.daten.rueckgaengig;
  await sammel(max, [a.id, b.id], 'verschieben', { faellig: plusTage(T, 40) });
  // b verschwindet, dann scheitert das Zurücksetzen von b → auch a bleibt unverändert
  await max.api('DELETE', `/api/aufgaben/${b.id}`);
  const z = await max.api('POST', '/api/aufgaben/sammel', zurueck);
  assert.equal(z.status, 404);
  assert.equal((await hole(max, a.id)).faellig, plusTage(T, 40), 'nichts geändert');
  // ungültiger Stand
  const f = await sammel(max, [a.id], 'zuruecksetzen', { stand: [{ id: a.id, titel: 'x' }] });
  assert.equal(f.status, 400);
  // Fehler mitten in der Transaktion: die erste Aufgabe ist schon geändert, die zweite scheitert → beide unverändert
  const c = await neu(max, { titel: 'Drei', faellig: plusTage(T, 3) });
  const mitten = await sammel(max, [a.id, c.id], 'zuruecksetzen', {
    stand: [
      { id: a.id, faellig: plusTage(T, 1) },
      { id: c.id, rolle: 'Q' },
    ],
  });
  assert.equal(mitten.status, 400);
  assert.match(mitten.daten.fehler, new RegExp(`Aufgabe #${c.id}: .*Nichts wurde geändert`));
  assert.equal((await hole(max, a.id)).faellig, plusTage(T, 40), 'erste Aufgabe zurückgerollt');
});

test('Höchstzahl, leere und ungültige Anfragen', async () => {
  const zuviel = Array.from({ length: MAX_SAMMEL + 1 }, (_, i) => i + 1);
  const r = await sammel(max, zuviel, 'erledigen');
  assert.equal(r.status, 400);
  assert.match(r.daten.fehler, /Höchstens 200/);
  assert.equal((await sammel(max, [], 'erledigen')).status, 400);
  assert.equal((await sammel(max, [1.5], 'erledigen')).status, 400);
  assert.equal((await max.api('POST', '/api/aufgaben/sammel', { ids: [1], aktion: 'zaubern' })).status, 400);
  // 200 auf einmal gehen
  const viele: number[] = [];
  for (let i = 0; i < MAX_SAMMEL; i++) viele.push((await neu(max, { titel: `Massenaufgabe ${i}` })).id);
  const ok = await sammel(max, viele, 'prio', { prio: 1 });
  assert.equal(ok.status, 200, JSON.stringify(ok.daten));
  assert.equal(ok.daten.geaendert.length, MAX_SAMMEL);
  const weg = await sammel(max, viele, 'loeschen');
  assert.equal(weg.status, 200);
  assert.equal(weg.daten.rueckgaengig, null, 'Löschen ist nicht umkehrbar');
  assert.equal((await max.api('GET', `/api/aufgaben/${viele[0]}`)).status, 404);
});

test('löschen: Unteraufgaben bleiben als eigenständige Aufgaben', async () => {
  const eltern = await neu(max, { titel: 'Eltern' });
  const kind = await neu(max, { titel: 'Kind', parent_id: eltern.id });
  const r = await sammel(max, [eltern.id], 'loeschen');
  assert.equal(r.status, 200);
  assert.equal((await hole(max, kind.id)).parent_id, null);
});

test('Vertrauliches: API-Token ohne Recht „vertraulich“ → 403 und nichts geändert; Sitzung darf', async () => {
  const offen = await neu(max, { titel: 'Normal' });
  const geheim = await neu(max, { titel: 'Personalgespräch vorbereiten', vertraulich: true });
  const token = legeTokenAn(db, ids.max, { name: 'Skript', rechte: ['lesen', 'schreiben'] }).token;
  const res = await fetch(basis + '/api/aufgaben/sammel', {
    method: 'POST',
    headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ ids: [offen.id, geheim.id], aktion: 'prio', werte: { prio: 2 } }),
  });
  assert.equal(res.status, 403);
  assert.equal((await hole(max, offen.id)).prio, 0, 'nichts geändert');
  const mitRecht = legeTokenAn(db, ids.max, { name: 'Voll', rechte: ['lesen', 'schreiben', 'vertraulich'] }).token;
  const ok = await fetch(basis + '/api/aufgaben/sammel', {
    method: 'POST',
    headers: { Authorization: `Bearer ${mitRecht}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ ids: [offen.id, geheim.id], aktion: 'prio', werte: { prio: 2 } }),
  });
  assert.equal(ok.status, 200);
  assert.equal((await hole(max, geheim.id)).prio, 2);
  const s = await sammel(max, [geheim.id], 'prio', { prio: 0 });
  assert.equal(s.status, 200);

  // MCP: dasselbe Werkzeug, gleiche Regeln
  const w = await werkzeug(token, 'aufgaben_sammel', { ids: [offen.id, geheim.id], aktion: 'verschieben', faellig: 'morgen' });
  assert.equal(w.fehler, true);
  assert.equal((await hole(max, offen.id)).faellig, null);
  const w2 = await werkzeug(token, 'aufgaben_sammel', { ids: [offen.id], aktion: 'verschieben', faellig: 'morgen' });
  assert.equal(w2.fehler, false, JSON.stringify(w2.daten));
  assert.equal((await hole(max, offen.id)).faellig, plusTage(T, 1));
  const w3 = await werkzeug(token, 'aufgaben_sammel', { ids: [offen.id], aktion: 'delegieren', person: 'Martina Muster' });
  assert.equal(w3.fehler, false, JSON.stringify(w3.daten));
  assert.equal((await hole(max, offen.id)).wartet_auf_id, ids.martinaPerson);
  assert.equal((await werkzeug(token, 'aufgaben_sammel', { ids: [offen.id], aktion: 'loeschen' })).fehler, true, 'Löschen nicht über MCP');
  const lesen = legeTokenAn(db, ids.max, { name: 'Lesen', rechte: ['lesen'] }).token;
  assert.equal((await werkzeug(lesen, 'aufgaben_sammel', { ids: [offen.id], aktion: 'erledigen' })).fehler, true);
});

test('ins Vorhaben: nur mit eingeschalteter Funktion, Vertrauliches abgelehnt, Unteraufgaben zuerst', async () => {
  const v = (await max.api('POST', '/api/vorhaben', { name: 'Rezertifizierung ISO 27001' })).daten;
  const a = await neu(max, { titel: 'Scope festlegen', prio: 1 });
  const eltern = await neu(max, { titel: 'Dokumentation sammeln' });
  const kind = await neu(max, { titel: 'Richtlinien zusammentragen', parent_id: eltern.id });
  const geheim = await neu(max, { titel: 'Kandidat prüfen', vertraulich: true });

  const nein = await sammel(max, [a.id, geheim.id], 'vorhaben', { vorhaben_id: v.id });
  assert.equal(nein.status, 400);
  assert.match(nein.daten.fehler, /vertraulich/);
  assert.equal((await max.api('GET', `/api/aufgaben/${a.id}`)).status, 200, 'nichts verschoben');

  assert.equal((await max.api('PUT', '/api/einstellungen/funktionen_aus', { value: '["vorhaben"]' })).status, 200);
  assert.equal((await sammel(max, [a.id], 'vorhaben', { vorhaben_id: v.id })).status, 403);
  assert.equal((await max.api('PUT', '/api/einstellungen/funktionen_aus', { value: '[]' })).status, 200);

  const r = await sammel(max, [eltern.id, a.id, kind.id], 'vorhaben', { vorhaben_id: v.id });
  assert.equal(r.status, 200, JSON.stringify(r.daten));
  assert.equal(r.daten.rueckgaengig, null);
  for (const id of [a.id, eltern.id, kind.id]) assert.equal((await max.api('GET', `/api/aufgaben/${id}`)).status, 404);
  const d = (await max.api('GET', `/api/vorhaben/${v.id}`)).daten;
  assert.deepEqual(d.aufgaben.map((x: any) => x.titel).sort(), ['Dokumentation sammeln', 'Richtlinien zusammentragen', 'Scope festlegen']);
  // fremdes Vorhaben: 404, nichts geändert
  const b = await neu(erika, { titel: 'Erikas Aufgabe' });
  assert.equal((await sammel(erika, [b.id], 'vorhaben', { vorhaben_id: v.id })).status, 404);
  assert.equal((await erika.api('GET', `/api/aufgaben/${b.id}`)).status, 200);
});
