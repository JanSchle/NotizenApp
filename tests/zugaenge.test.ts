// API-Tokens (Bearer) und MCP-Server: Rechte, Verdecken vertraulicher Aufgaben, Widerruf,
// Trennung der Benutzer, JSON-RPC über den MCP-Pfad und den stdio-Einstieg.

import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { createServer, type Server } from 'node:http';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { randomBytes } from 'node:crypto';
import { spawn } from 'node:child_process';
import { createInterface } from 'node:readline';
import { oeffneDb, type DB } from '../server/db.ts';
import { legeBenutzerAn } from '../server/auth.ts';
import { code } from '../server/totp.ts';
import { erstelleApp } from '../server/app.ts';
import { Ratenbegrenzung, TOKEN_PRAEFIX } from '../server/tokens.ts';
import { MCP_PFAD } from '../server/mcp.ts';
import { undokumentierteRouten, type RoutenInfo } from '../server/openapi.ts';

let server: Server;
let routenInfo: () => RoutenInfo[];
let db: DB;
let basis = '';
const dir = mkdtempSync(join(tmpdir(), 'aufgaben-zugang-'));
const haupt = randomBytes(32);
const pw = randomBytes(12).toString('base64url');
const pw2 = randomBytes(12).toString('base64url');
const pw3 = randomBytes(12).toString('base64url');

class Client {
  cookie = '';
  async api(methode: string, pfad: string, body?: unknown, extra: Record<string, string> = {}) {
    const res = await fetch(basis + pfad, {
      method: methode,
      headers: { 'Content-Type': 'application/json', 'X-Aufgaben': '1', Cookie: this.cookie, ...extra },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
    const sc = res.headers.get('set-cookie');
    if (sc) this.cookie = sc.split(';')[0];
    const typ = res.headers.get('content-type') ?? '';
    return { status: res.status, headers: res.headers, daten: typ.includes('json') ? await res.json() : await res.text() };
  }
  async anmeldenMitTotp(name: string, passwort: string) {
    await this.api('POST', '/api/login', { benutzername: name, passwort });
    const v = await this.api('POST', '/api/totp/vorbereiten');
    assert.equal((await this.api('POST', '/api/totp/aktivieren', { code: code(v.daten.geheimnis) })).status, 200);
  }
}

// Jede Anfrage bekommt eine eigene Absender-IP, damit absichtlich ungültige Tokens die
// Login-Bremse nicht für die übrigen Tests auslösen (der Server läuft im Test hinterProxy).
let ipZaehler = 0;
const neueIp = () => ({ 'X-Real-IP': `198.51.100.${++ipZaehler % 250}` });

/** Anfrage nur mit API-Token: kein Cookie, kein CSRF-Header. */
async function bearer(token: string, methode: string, pfad: string, body?: unknown, extra: Record<string, string> = {}) {
  const res = await fetch(basis + pfad, {
    method: methode,
    headers: { Authorization: `Bearer ${token}`, ...(body !== undefined ? { 'Content-Type': 'application/json' } : {}), ...neueIp(), ...extra },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const typ = res.headers.get('content-type') ?? '';
  return { status: res.status, headers: res.headers, daten: typ.includes('json') ? await res.json() : await res.text() };
}

let rpcId = 0;
async function mcp(token: string, method: string, params?: unknown) {
  const r = await bearer(token, 'POST', MCP_PFAD, { jsonrpc: '2.0', id: ++rpcId, method, ...(params !== undefined ? { params } : {}) });
  return r;
}
async function werkzeug(token: string, name: string, args: Record<string, unknown> = {}) {
  const r = await mcp(token, 'tools/call', { name, arguments: args });
  assert.equal(r.status, 200);
  const res = r.daten.result;
  const text: string = res.content[0].text;
  let daten: any = text;
  try {
    daten = JSON.parse(text);
  } catch {
    /* Markdown oder Fehlermeldung */
  }
  return { fehler: !!res.isError, text, daten };
}

const jan = new Client();
const anna = new Client();
const tokens: Record<string, string> = {};
const tokenIds: Record<string, number> = {};
let geheim = 0; // vertrauliche Aufgabe von jan
let normal = 0;
let person = 0;

before(async () => {
  db = oeffneDb(dir);
  legeBenutzerAn(db, haupt, 'jan', pw, true);
  legeBenutzerAn(db, haupt, 'anna', pw2);
  legeBenutzerAn(db, haupt, 'otto', pw3);
  // hinterProxy, damit der Test der Login-Bremse eine eigene IP (X-Real-IP) nutzen kann
  const app = erstelleApp({ db, webDir: join(dir, 'web'), hauptschluessel: haupt, totpPflicht: true, hinterProxy: true });
  routenInfo = app.routenInfo;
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

test('Tokens nur aus einer Sitzung mit erledigtem TOTP anlegen', async () => {
  await jan.api('POST', '/api/login', { benutzername: 'jan', passwort: pw });
  assert.equal((await jan.api('POST', '/api/tokens', { name: 'x', rechte: ['lesen'] })).status, 403, 'TOTP noch nicht eingerichtet');
  const v = await jan.api('POST', '/api/totp/vorbereiten');
  await jan.api('POST', '/api/totp/aktivieren', { code: code(v.daten.geheimnis) });
  await anna.anmeldenMitTotp('anna', pw2);

  for (const [name, rechte] of [
    ['lesen', ['lesen']],
    ['schreiben', ['schreiben']],
    ['alles', ['lesen', 'schreiben', 'vertraulich']],
  ] as const) {
    const r = await jan.api('POST', '/api/tokens', { name, rechte, ablaufTage: 30 });
    assert.equal(r.status, 201);
    assert.ok(r.daten.token.startsWith(TOKEN_PRAEFIX));
    assert.equal(r.daten.token.length, TOKEN_PRAEFIX.length + 43, '256 Bit base64url');
    tokens[name] = r.daten.token;
    tokenIds[name] = r.daten.eintrag.id;
  }
  const a = await anna.api('POST', '/api/tokens', { name: 'anna', rechte: ['lesen', 'schreiben', 'vertraulich'] });
  tokens.anna = a.daten.token;
  tokenIds.anna = a.daten.eintrag.id;

  assert.equal((await jan.api('POST', '/api/tokens', { name: 'x', rechte: ['admin'] })).status, 400, 'unbekanntes Recht');
  assert.equal((await jan.api('POST', '/api/tokens', { name: '', rechte: ['lesen'] })).status, 400);
  assert.equal((await jan.api('POST', '/api/tokens', { name: 'x', rechte: ['lesen'], ablaufTage: 0 })).status, 400);
});

test('Klartext nur einmal: Liste und Datenbank enthalten nur Kennung und Hash', async () => {
  const l = await jan.api('GET', '/api/tokens');
  assert.equal(l.status, 200);
  assert.equal(l.daten.length, 3);
  assert.deepEqual(l.daten.find((t: any) => t.name === 'schreiben').rechte, ['lesen', 'schreiben'], 'schreiben schließt lesen ein');
  const roh = JSON.stringify(db.prepare('SELECT * FROM api_tokens').all()) + JSON.stringify(l.daten);
  for (const t of Object.values(tokens)) assert.ok(!roh.includes(t));
  const row = db.prepare('SELECT token_hash FROM api_tokens WHERE id = ?').get(tokenIds.lesen) as { token_hash: string };
  assert.match(row.token_hash, /^[0-9a-f]{64}$/);
});

test('Tokens können keine Tokens verwalten und keine Sitzungsfunktionen nutzen', async () => {
  assert.equal((await bearer(tokens.alles, 'POST', '/api/tokens', { name: 'y', rechte: ['lesen'] })).status, 403);
  assert.equal((await bearer(tokens.alles, 'GET', '/api/tokens')).status, 403);
  assert.equal((await bearer(tokens.alles, 'DELETE', `/api/tokens/${tokenIds.lesen}`)).status, 403);
  assert.equal((await bearer(tokens.alles, 'POST', '/api/passwort', { alt: pw, neu: 'x'.repeat(20) })).status, 403);
});

test('Testdaten über die Oberfläche anlegen', async () => {
  person = (await jan.api('POST', '/api/personen', { name: 'Martina Muster', beziehung: 'mitarbeiter' })).daten.id;
  const g = await jan.api('POST', '/api/aufgaben', {
    titel: 'Personalgespräch Kündigung Meier',
    rolle: 'P',
    notiz: 'streng geheim',
    vertraulich: true,
    tags: ['hr'],
    person_id: person,
  });
  geheim = g.daten.id;
  await jan.api('POST', `/api/aufgaben/${geheim}/verlauf`, { text: 'Gesprächsnotiz geheim' });
  normal = (await jan.api('POST', '/api/aufgaben', { titel: 'Firewall-Review', rolle: 'S', faellig: '2026-01-05' })).daten.id;
});

test('Recht lesen: lesen erlaubt, schreiben verboten, ohne CSRF-Header', async () => {
  const r = await bearer(tokens.lesen, 'GET', '/api/aufgaben');
  assert.equal(r.status, 200);
  assert.equal(r.daten.length, 2);
  assert.equal((await bearer(tokens.lesen, 'GET', '/api/zugang')).daten.token.name, 'lesen');
  const w = await bearer(tokens.lesen, 'POST', '/api/aufgaben', { titel: 'x', rolle: 'S' });
  assert.equal(w.status, 403);
  assert.match(w.daten.fehler, /schreiben/);
  assert.equal((await bearer(tokens.lesen, 'PATCH', `/api/aufgaben/${normal}`, { prio: 2 })).status, 403);
  assert.equal((await bearer(tokens.lesen, 'DELETE', `/api/aufgaben/${normal}`)).status, 403);
});

test('Recht schreiben: Quelle api und Änderungsprotokoll im Verlauf', async () => {
  const a = await bearer(tokens.schreiben, 'POST', '/api/aufgaben', { titel: 'Per API', rolle: 'S', quelle: 'manuell' });
  assert.equal(a.status, 201);
  assert.equal(a.daten.quelle, 'api');
  const p = await bearer(tokens.schreiben, 'PATCH', `/api/aufgaben/${normal}`, { prio: 2, notiz: 'Inhalt' });
  assert.equal(p.status, 200);
  const v = await jan.api('GET', `/api/aufgaben/${normal}/verlauf`);
  assert.equal(v.daten[0].quelle, 'api');
  assert.match(v.daten[0].text, /^Geändert über API \(schreiben\): /);
  assert.match(v.daten[0].text, /Priorität → 2/);
  assert.match(v.daten[0].text, /Notiz/);
  assert.ok(!v.daten[0].text.includes('Inhalt'), 'Inhalte nicht ins Protokoll kopieren');
});

test('Ohne Recht vertraulich: verdeckt wie in der Oberfläche, auch in Export und Agenda', async () => {
  for (const t of [tokens.lesen, tokens.schreiben]) {
    const liste = (await bearer(t, 'GET', '/api/aufgaben')).daten;
    const g = liste.find((a: any) => a.id === geheim);
    assert.equal(g.titel, 'Vertraulich');
    assert.equal(g.notiz, '');
    assert.deepEqual(g.tags, []);
    assert.equal(g.verdeckt, true);
    assert.equal((await bearer(t, 'GET', `/api/aufgaben/${geheim}`)).daten.titel, 'Vertraulich');
    assert.equal((await bearer(t, 'GET', `/api/aufgaben/${geheim}/verlauf`)).status, 403);
    const alles = JSON.stringify((await bearer(t, 'GET', '/api/daten')).daten);
    assert.ok(!alles.includes('Kündigung') && !alles.includes('geheim'));
    for (const pfad of ['/api/export/csv?alle=1', '/api/export/markdown', '/api/export/json', `/api/agenda/${person}`]) {
      const r = await bearer(t, 'GET', pfad);
      assert.equal(r.status, 200, pfad);
      const text = typeof r.daten === 'string' ? r.daten : JSON.stringify(r.daten);
      assert.ok(!text.includes('Kündigung') && !text.includes('geheim'), pfad);
    }
  }
  // auch nicht ändern, löschen oder entsperren
  assert.equal((await bearer(tokens.schreiben, 'PATCH', `/api/aufgaben/${geheim}`, { vertraulich: false })).status, 403);
  assert.equal((await bearer(tokens.schreiben, 'PATCH', `/api/aufgaben/${geheim}`, { status: 'erledigt' })).status, 403);
  assert.equal((await bearer(tokens.schreiben, 'POST', `/api/aufgaben/${geheim}/verlauf`, { text: 'x' })).status, 403);
  assert.equal((await bearer(tokens.schreiben, 'DELETE', `/api/aufgaben/${geheim}`)).status, 403);
  // mit Recht vertraulich im Klartext
  const k = await bearer(tokens.alles, 'GET', `/api/aufgaben/${geheim}`);
  assert.equal(k.daten.titel, 'Personalgespräch Kündigung Meier');
  assert.equal(k.daten.verdeckt, undefined);
  assert.equal((await bearer(tokens.alles, 'GET', `/api/aufgaben/${geheim}/verlauf`)).daten[0].text, 'Gesprächsnotiz geheim');
});

test('Bearer wertet das Cookie nicht aus', async () => {
  const ungueltig = await fetch(basis + '/api/aufgaben', { headers: { Authorization: 'Bearer aufg_falsch', Cookie: jan.cookie, ...neueIp() } });
  assert.equal(ungueltig.status, 401);
  assert.equal(ungueltig.headers.get('www-authenticate'), 'Bearer');
  const kaputt = await fetch(basis + '/api/aufgaben', { headers: { Authorization: 'Basic abc', Cookie: jan.cookie, ...neueIp() } });
  assert.equal(kaputt.status, 401);
  // Sitzung ohne Authorization-Header funktioniert weiter
  assert.equal((await jan.api('GET', '/api/aufgaben')).status, 200);
});

test('Benutzer sind auch per Token getrennt', async () => {
  assert.equal((await bearer(tokens.anna, 'GET', '/api/aufgaben')).daten.length, 0);
  assert.equal((await bearer(tokens.anna, 'GET', `/api/aufgaben/${normal}`)).status, 404);
  assert.equal((await bearer(tokens.anna, 'PATCH', `/api/aufgaben/${normal}`, { titel: 'übernommen' })).status, 404);
  assert.equal((await bearer(tokens.anna, 'GET', `/api/agenda/${person}`)).daten.includes('Martina'), false);
  const t = await werkzeug(tokens.anna, 'aufgaben_suchen', { status: 'alle' });
  assert.equal(t.daten.anzahl, 0);
  assert.equal((await werkzeug(tokens.anna, 'aufgabe_erledigen', { id: normal })).fehler, true);
  // fremde Tokens weder sehen noch widerrufen
  assert.equal((await anna.api('GET', '/api/tokens')).daten.length, 1);
  assert.equal((await anna.api('DELETE', `/api/tokens/${tokenIds.lesen}`)).status, 404);
});

test('MCP: initialize, ping, Benachrichtigungen, falsche Methoden', async () => {
  const i = await mcp(tokens.lesen, 'initialize', { protocolVersion: '2025-06-18', capabilities: {}, clientInfo: { name: 'test', version: '1' } });
  assert.equal(i.status, 200);
  assert.equal(i.daten.jsonrpc, '2.0');
  assert.equal(i.daten.result.protocolVersion, '2025-06-18');
  assert.ok(i.daten.result.capabilities.tools);
  assert.equal(i.daten.result.serverInfo.name, 'aufgaben');
  assert.equal((await mcp(tokens.lesen, 'initialize', { protocolVersion: '1999-01-01' })).daten.result.protocolVersion, '2025-06-18');
  assert.deepEqual((await mcp(tokens.lesen, 'ping')).daten.result, {});
  const n = await bearer(tokens.lesen, 'POST', MCP_PFAD, { jsonrpc: '2.0', method: 'notifications/initialized' });
  assert.equal(n.status, 202);
  assert.equal((await mcp(tokens.lesen, 'gibtsnicht')).daten.error.code, -32601);
  assert.equal((await bearer(tokens.lesen, 'GET', MCP_PFAD)).status, 405);
  const ohne = await fetch(basis + MCP_PFAD, { method: 'POST', headers: { 'Content-Type': 'application/json', Cookie: jan.cookie }, body: '{}' });
  assert.equal(ohne.status, 401, 'MCP nur mit Token, nie mit Sitzung');
  const fremd = await bearer(tokens.lesen, 'POST', MCP_PFAD, { jsonrpc: '2.0', id: 1, method: 'ping' }, { Origin: 'https://boese.example' });
  assert.equal(fremd.status, 403);
  // der übliche Pfad /mcp ist kein MCP-Endpunkt (wie jeder unbekannte Pfad)
  assert.equal(MCP_PFAD, '/roboter');
  assert.equal((await bearer(tokens.lesen, 'POST', '/mcp', { jsonrpc: '2.0', id: 1, method: 'ping' })).status, 405);
  const stapel = await bearer(tokens.lesen, 'POST', MCP_PFAD, [
    { jsonrpc: '2.0', id: 'a', method: 'ping' },
    { jsonrpc: '2.0', method: 'notifications/initialized' },
  ]);
  assert.equal(stapel.daten.length, 1);
  assert.equal(stapel.daten[0].id, 'a');
});

test('MCP tools/list richtet sich nach den Rechten, schreibende Werkzeuge sind gekennzeichnet', async () => {
  const lesen = (await mcp(tokens.lesen, 'tools/list')).daten.result.tools.map((t: any) => t.name).sort();
  assert.deepEqual(lesen, [
    'agenda',
    'alles_suchen',
    'aufgabe_details',
    'aufgaben_suchen',
    'chef_mappe',
    'dashboard_auswerten',
    'dashboards',
    'doppelte_pruefen',
    'entscheidungen',
    'gespraech_vorbereiten',
    'gespraeche',
    'kalender',
    'liegengeblieben',
    'nachhaken_text',
    'personalakte',
    'personen',
    'scans_status',
    'tagesueberblick',
    'team_uebersicht',
    'termine',
    'vorhaben',
    'vorhaben_details',
    'wartet_auf',
    'wochenplanung',
    'wochenrueckblick',
    'zielbibliothek',
    'zielkarte',
    'zielkarten',
    'zielkarten_uebersicht',
    'zusagen_text',
    'zuweisungen',
  ]);
  const alle = (await mcp(tokens.schreiben, 'tools/list')).daten.result.tools;
  // lesende und schreibende; die schreibenden der Alltagsmodule: nachgehakt, gespraech_protokoll_speichern, personalakte_eintrag, termin_*, Zielkarten, Vorhaben (4), Entscheidungen (2), Sammelaktion (aufgaben_sammel)
  assert.equal(alle.length, lesen.length + 32);
  for (const t of alle) {
    assert.equal(t.inputSchema.type, 'object');
    const schreibt = [
      'zielkarte_anlegen',
      'ziel_aendern',
      'nachweis_erfassen',
      'nachweis_bestaetigen',
      'verlauf_eintragen_ziel',
      'termin_anlegen',
      'termin_aendern',
      'termin_loeschen',
      'nachgehakt',
      'gespraech_protokoll_speichern',
      'personalakte_eintrag',
      'aufgabe_anlegen',
      'aufgabe_aendern',
      'aufgabe_erledigen',
      'verlauf_eintragen',
      'person_anlegen',
      'person_aendern',
      'scan_hochladen',
      'dashboard_anlegen',
      'baustein_hinzufuegen',
      'aufgabe_zuweisen',
      'zuweisung_annehmen',
      'zuweisung_ablehnen',
      'vorhaben_anlegen',
      'vorhaben_aufgabe_anlegen',
      'vorhaben_aufgabe_aendern',
      'meilenstein_setzen',
      'entscheidung_anlegen',
      'entscheidung_aendern',
      'aufgaben_sammel',
      'abnehmen',
      'zurueckgeben',
    ].includes(t.name);
    assert.equal(t.annotations.readOnlyHint, !schreibt, t.name);
    assert.equal(t.description.startsWith('[schreibt]'), schreibt, t.name);
  }
  const verboten = await werkzeug(tokens.lesen, 'aufgabe_anlegen', { kurzschrift: 'S Test' });
  assert.equal(verboten.fehler, true);
  assert.match(verboten.text, /schreiben/);
  assert.equal((await mcp(tokens.lesen, 'tools/call', { name: 'gibtsnicht', arguments: {} })).daten.error.code, -32602);
});

let mcpAufgabe = 0;

test('MCP tools/call: anlegen per Kurzschrift, ändern, Verlauf, erledigen', async () => {
  const a = await werkzeug(tokens.schreiben, 'aufgabe_anlegen', { kurzschrift: 'S >Martina IR-Playbook aktualisieren bis kw2 ! #ir' });
  assert.equal(a.fehler, false, a.text);
  const x = a.daten.angelegt;
  mcpAufgabe = x.id;
  assert.equal(x.titel, 'IR-Playbook aktualisieren');
  assert.equal(x.rolle, 'S');
  assert.equal(x.status, 'wartet');
  assert.equal(x.wartet_auf, 'Martina Muster');
  assert.equal(x.prio, 'hoch');
  assert.deepEqual(x.tags, ['ir']);
  const roh = (await jan.api('GET', `/api/aufgaben/${mcpAufgabe}`)).daten;
  assert.equal(roh.quelle, 'mcp');

  // Auf Doppeltes prüfen: findet die eben angelegte, legt nichts an (auch keine Person), geht mit Recht „lesen“
  const personenVorher = (await jan.api('GET', '/api/personen')).daten.length;
  const aufgabenVorher = (await jan.api('GET', '/api/aufgaben')).daten.length;
  const pr = await werkzeug(tokens.lesen, 'doppelte_pruefen', { kurzschrift: 'S >Martina IR-Playbook aktualisieren @Unbekannter' });
  assert.equal(pr.fehler, false, pr.text);
  assert.equal(pr.daten.vorschau.titel, 'IR-Playbook aktualisieren');
  assert.equal(pr.daten.vorschau.wartet_auf, 'Martina Muster');
  assert.equal(pr.daten.doppelt_wahrscheinlich, true);
  assert.equal(pr.daten.aehnlich[0].id, mcpAufgabe);
  assert.deepEqual(pr.daten.unbekannte_personen, ['Unbekannter']);
  assert.equal((await jan.api('GET', '/api/personen')).daten.length, personenVorher, 'keine Person angelegt');
  assert.equal((await jan.api('GET', '/api/aufgaben')).daten.length, aufgabenVorher, 'keine Aufgabe angelegt');
  const keins = await werkzeug(tokens.lesen, 'doppelte_pruefen', { titel: 'Weihnachtsfeier Bowling organisieren' });
  assert.equal(keins.daten.doppelt_wahrscheinlich, false);
  assert.equal((await werkzeug(tokens.lesen, 'doppelte_pruefen', {})).fehler, true);

  const neu = await werkzeug(tokens.schreiben, 'aufgabe_anlegen', { titel: 'Budget 2027', rolle: 'K', person: 'Neuer Kollege', faellig: '2026-12-31' });
  assert.deepEqual(neu.daten.neue_personen, ['Neuer Kollege']);
  assert.equal((await werkzeug(tokens.schreiben, 'aufgabe_anlegen', { titel: 'ohne Rolle' })).fehler, true);
  assert.equal((await werkzeug(tokens.schreiben, 'aufgabe_anlegen', { titel: 'x', rolle: 'S', faellig: 'irgendwann' })).fehler, true);

  const g = await werkzeug(tokens.schreiben, 'aufgabe_aendern', { id: mcpAufgabe, wartet_auf: null, faellig: '2027-01-15' });
  assert.equal(g.daten.geaendert.status, 'offen');
  assert.equal(g.daten.geaendert.faellig, '2027-01-15');

  assert.equal((await werkzeug(tokens.schreiben, 'verlauf_eintragen', { id: mcpAufgabe, text: 'Entwurf liegt vor' })).fehler, false);
  const e = await werkzeug(tokens.schreiben, 'aufgabe_erledigen', { id: mcpAufgabe, ergebnis: 'Freigegeben' });
  assert.equal(e.daten.geaendert.status, 'erledigt');

  const v = (await jan.api('GET', `/api/aufgaben/${mcpAufgabe}/verlauf`)).daten;
  assert.ok(v.every((x: any) => x.quelle === 'mcp'));
  const texte = v.map((x: any) => x.text);
  assert.ok(texte.includes('Entwurf liegt vor') && texte.includes('Freigegeben'));
  assert.ok(texte.some((t: string) => /^Geändert über MCP \(schreiben\): .*Status → erledigt/.test(t)));
});

test('MCP lesende Werkzeuge und Verdecken', async () => {
  const t = await werkzeug(tokens.lesen, 'tagesueberblick', { datum: '2026-12-14' });
  assert.equal(t.fehler, false);
  assert.equal(t.daten.datum, '2026-12-14');
  assert.ok(t.daten.ueberfaellig.some((a: any) => a.id === normal), 'Firewall-Review ist überfällig');

  const s = await werkzeug(tokens.lesen, 'aufgaben_suchen', { text: 'Kündigung', status: 'alle' });
  assert.equal(s.daten.anzahl, 0, 'verdeckte Inhalte sind nicht durchsuchbar');
  const alle = await werkzeug(tokens.lesen, 'aufgaben_suchen', { rolle: 'P' });
  assert.equal(alle.daten.aufgaben[0].titel, 'Vertraulich');
  assert.equal(alle.daten.aufgaben[0].verdeckt, true);
  assert.ok(!alle.text.includes('geheim'));
  const mitRecht = await werkzeug(tokens.alles, 'aufgaben_suchen', { text: 'kündigung' });
  assert.equal(mitRecht.daten.aufgaben[0].titel, 'Personalgespräch Kündigung Meier');

  const agenda = await werkzeug(tokens.lesen, 'agenda', { person: 'Martina' });
  assert.equal(agenda.fehler, false);
  assert.match(agenda.text, /^# Agenda Martina Muster/);
  assert.ok(!agenda.text.includes('Kündigung'));
  assert.equal((await werkzeug(tokens.lesen, 'agenda', { person: 'Niemand' })).fehler, true);

  await werkzeug(tokens.schreiben, 'aufgabe_anlegen', { kurzschrift: 'C >Martina Bericht liefern' });
  const w = await werkzeug(tokens.lesen, 'wartet_auf', {});
  assert.equal(w.daten.personen[0].person, 'Martina Muster');
  assert.ok(w.daten.personen[0].aufgaben[0].nachhaken);

  const r = await werkzeug(tokens.lesen, 'wochenrueckblick', {});
  assert.equal(r.fehler, false);
  assert.match(r.daten.woche, /^\d{4}-W\d{2}$/);
  assert.equal(typeof r.daten.kennzahlen.erledigt, 'number');

  const aendern = await werkzeug(tokens.schreiben, 'aufgabe_aendern', { id: geheim, status: 'erledigt' });
  assert.equal(aendern.fehler, true);
  assert.match(aendern.text, /vertraulich/);
});

test('stdio-Einstieg reicht JSON-RPC an den MCP-Pfad weiter', async () => {
  const kind = spawn(process.execPath, [join(import.meta.dirname, '..', 'mcp', 'stdio.ts')], {
    env: { ...process.env, AUFGABEN_URL: basis, AUFGABEN_TOKEN: tokens.lesen, AUFGABEN_SSH: '' },
    stdio: ['pipe', 'pipe', 'pipe'],
  });
  const zeilen = createInterface({ input: kind.stdout! });
  const antworten: any[] = [];
  const fertig = new Promise<void>((ok) =>
    zeilen.on('line', (l) => {
      antworten.push(JSON.parse(l));
      if (antworten.length === 2) ok();
    }),
  );
  kind.stdin!.write(JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'initialize', params: { protocolVersion: '2025-06-18' } }) + '\n');
  kind.stdin!.write(JSON.stringify({ jsonrpc: '2.0', method: 'notifications/initialized' }) + '\n');
  kind.stdin!.write(JSON.stringify({ jsonrpc: '2.0', id: 2, method: 'tools/list' }) + '\n');
  await Promise.race([fertig, new Promise((_, nein) => setTimeout(() => nein(new Error('Zeitüberschreitung')), 10000).unref())]);
  kind.stdin!.end();
  await new Promise((ok) => kind.once('exit', ok));
  const nachId = new Map(antworten.map((a) => [a.id, a]));
  assert.equal(nachId.get(1).result.serverInfo.name, 'aufgaben');
  assert.equal(nachId.get(2).result.tools.length, 31); // nur lesende (Token mit Recht „lesen“), davon 1 doppelte_pruefen, 2 aus Vorhaben, 1 aus Entscheidungen, 1 aus der Suche (alles_suchen), 1 aus dem Team (team_uebersicht), 1 aus dem Gesprächsmodus (zusagen_text)
});

test('stdio-Einstieg: ungültiges Token wird als JSON-RPC-Fehler gemeldet', async () => {
  const kind = spawn(process.execPath, [join(import.meta.dirname, '..', 'mcp', 'stdio.ts')], {
    env: { ...process.env, AUFGABEN_URL: basis, AUFGABEN_TOKEN: 'aufg_ungueltig', AUFGABEN_SSH: '' },
    stdio: ['pipe', 'pipe', 'ignore'],
  });
  const zeile = new Promise<string>((ok) => createInterface({ input: kind.stdout! }).once('line', ok));
  kind.stdin!.write(JSON.stringify({ jsonrpc: '2.0', id: 7, method: 'tools/list' }) + '\n');
  const a = JSON.parse(await zeile);
  kind.stdin!.end();
  await new Promise((ok) => kind.once('exit', ok));
  assert.equal(a.id, 7);
  assert.match(a.error.message, /ungültig/);
});

test('Widerruf und Ablauf beenden den Zugang sofort', async () => {
  assert.equal((await bearer(tokens.lesen, 'GET', '/api/aufgaben')).status, 200);
  const w = await jan.api('DELETE', `/api/tokens/${tokenIds.lesen}`);
  assert.equal(w.status, 200);
  assert.ok(w.daten.revoked_at);
  assert.equal((await bearer(tokens.lesen, 'GET', '/api/aufgaben')).status, 401);
  assert.equal((await mcp(tokens.lesen, 'tools/list')).status, 401);

  db.prepare('UPDATE api_tokens SET expires_at = ? WHERE id = ?').run('2020-01-01T00:00:00.000Z', tokenIds.schreiben);
  assert.equal((await bearer(tokens.schreiben, 'GET', '/api/aufgaben')).status, 401);

  const l = (await jan.api('GET', '/api/tokens')).daten;
  assert.ok(l.find((t: any) => t.id === tokenIds.alles).last_used_at, 'letzte Nutzung wird vermerkt');
});

test('Deaktivierter Benutzer und Passwortwechsel sperren Tokens', async () => {
  const otto = new Client();
  await otto.anmeldenMitTotp('otto', pw3);
  const t = (await otto.api('POST', '/api/tokens', { name: 'o', rechte: ['lesen'] })).daten.token;
  assert.equal((await bearer(t, 'GET', '/api/aufgaben')).status, 200);
  db.prepare('UPDATE users SET aktiv = 0 WHERE benutzername = ?').run('otto');
  assert.equal((await bearer(t, 'GET', '/api/aufgaben')).status, 401);
  db.prepare('UPDATE users SET aktiv = 1 WHERE benutzername = ?').run('otto');
  assert.equal((await bearer(t, 'GET', '/api/aufgaben')).status, 200);

  assert.equal((await anna.api('POST', '/api/passwort', { alt: pw2, neu: randomBytes(12).toString('base64url') })).status, 200);
  assert.equal((await bearer(tokens.anna, 'GET', '/api/aufgaben')).status, 401);
});

test('Login-Bremse greift auch bei ungültigen Tokens', async () => {
  const ip = { 'X-Real-IP': '203.0.113.9' };
  for (let i = 0; i < 5; i++) assert.equal((await bearer('aufg_' + 'x'.repeat(43), 'GET', '/api/aufgaben', undefined, ip)).status, 401);
  assert.equal((await bearer(tokens.alles, 'GET', '/api/aufgaben', undefined, ip)).status, 429, 'auch gültige Tokens von dieser IP warten');
  assert.equal((await bearer(tokens.alles, 'POST', MCP_PFAD, { jsonrpc: '2.0', id: 1, method: 'ping' }, ip)).status, 429);
  const login = await fetch(basis + '/api/login', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'X-Aufgaben': '1', ...ip },
    body: JSON.stringify({ benutzername: 'jan', passwort: pw }),
  });
  assert.equal(login.status, 429, 'gemeinsame Bremse mit der Passwort-Anmeldung');
  assert.equal((await bearer(tokens.alles, 'GET', '/api/aufgaben')).status, 200, 'andere IP nicht betroffen');
});

test('OpenAPI-Beschreibung nur nach Anmeldung, vollständig und ohne MCP-Pfad', async () => {
  const ohne = await fetch(basis + '/api/openapi.json', { headers: neueIp() });
  assert.equal(ohne.status, 401);
  const halb = new Client();
  await halb.api('POST', '/api/login', { benutzername: 'otto', passwort: pw3 }, neueIp());
  assert.notEqual((await halb.api('GET', '/api/openapi.json', undefined, neueIp())).status, 200, 'ohne zweiten Faktor nicht');

  const r = await jan.api('GET', '/api/openapi.json', undefined, neueIp());
  assert.equal(r.status, 200);
  const doc = r.daten;
  assert.equal(doc.openapi, '3.1.0');
  assert.ok(doc.components.securitySchemes.bearer);
  assert.deepEqual(undokumentierteRouten(routenInfo()), [], 'jede Route ist beschrieben');
  for (const route of routenInfo()) {
    const op = doc.paths[route.pfad.replace(/:(\w+)/g, '{$1}')]?.[route.methode.toLowerCase()];
    assert.ok(op, `${route.methode} ${route.pfad}`);
    if (route.recht === 'sitzung') assert.equal(op['x-nur-sitzung'], true);
    else assert.equal(op['x-recht'], route.recht);
  }
  assert.equal(doc.paths['/api/aufgaben/{id}'].patch['x-recht'], 'schreiben');
  assert.ok(!JSON.stringify(doc).includes(MCP_PFAD), 'MCP-Pfad wird nicht verraten');
  // auch mit API-Token (Recht lesen)
  assert.equal((await bearer(tokens.alles, 'GET', '/api/openapi.json')).status, 200);
});

test('Anfragerate je Token begrenzt', () => {
  const r = new Ratenbegrenzung(3);
  assert.equal(r.pruefe(1), 0);
  assert.equal(r.pruefe(1), 0);
  assert.equal(r.pruefe(1), 0);
  assert.ok(r.pruefe(1) > 0);
  assert.equal(r.pruefe(2), 0, 'anderes Token unabhängig');
});
