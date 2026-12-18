// Übliche Nachhakfrist je Person über REST und MCP, „bis jf“ in den Server-Wegen und der Hinweis auf Doppeltes
// bei MCP aufgabe_anlegen. Nur erfundene Namen.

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
import { legeTokenAn } from '../server/tokens.ts';
import { MCP_PFAD } from '../server/mcp.ts';
import { heute, plusTage } from '../shared/dates.ts';
import { nachhakDatum } from '../shared/nachhakfrist.ts';
import { naechsterTermin } from '../shared/termin.ts';

let server: Server;
let db: DB;
let basis = '';
const dir = mkdtempSync(join(tmpdir(), 'aufgaben-nachhakfrist-'));
const haupt = randomBytes(32);
let cookie = '';
let schreiben = '';
let ohneGeheim = '';

async function api(methode: string, pfad: string, body?: unknown) {
  const res = await fetch(basis + pfad, {
    method: methode,
    headers: { 'Content-Type': 'application/json', 'X-Aufgaben': '1', Cookie: cookie },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const sc = res.headers.get('set-cookie');
  if (sc) cookie = sc.split(';')[0];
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

let max = 0;
let martina = 0;

before(async () => {
  db = oeffneDb(dir);
  const pw = randomBytes(12).toString('base64url');
  const id = legeBenutzerAn(db, haupt, 'jan', pw, false, { anzeigename: 'Jan' }).id;
  server = createServer(erstelleApp({ db, webDir: join(dir, 'web'), hauptschluessel: haupt }));
  await new Promise<void>((ok) => server.listen(0, '127.0.0.1', ok));
  const adr = server.address();
  basis = `http://127.0.0.1:${typeof adr === 'object' && adr ? adr.port : 0}`;
  assert.equal((await api('POST', '/api/login', { benutzername: 'jan', passwort: pw })).status, 200);
  schreiben = legeTokenAn(db, id, { name: 'Claude', rechte: ['schreiben', 'vertraulich'] }).token;
  ohneGeheim = legeTokenAn(db, id, { name: 'Skript', rechte: ['schreiben'] }).token;
  const m = await api('POST', '/api/personen', { name: 'Max Muster', kuerzel: 'MM', beziehung: 'mitarbeiter', nachhak_tage: 5 });
  assert.equal(m.status, 201);
  assert.equal(m.daten.nachhak_tage, 5);
  max = m.daten.id;
  martina = (await api('POST', '/api/personen', { name: 'Martina Muster', beziehung: 'chef' })).daten.id;
});

after(() => {
  server.close();
  db.close();
  rmSync(dir, { recursive: true, force: true });
});

test('REST: Frist an der Person setzen, prüfen und zurücksetzen', async () => {
  assert.equal((await api('PATCH', `/api/personen/${martina}`, { nachhak_tage: 0 })).status, 400);
  assert.equal((await api('PATCH', `/api/personen/${martina}`, { nachhak_tage: 61 })).status, 400);
  assert.equal((await api('PATCH', `/api/personen/${martina}`, { nachhak_tage: 'viel' })).status, 400);
  assert.equal((await api('PATCH', `/api/personen/${martina}`, { nachhak_tage: 2 })).daten.nachhak_tage, 2);
  assert.equal((await api('PATCH', `/api/personen/${martina}`, { nachhak_tage: null })).daten.nachhak_tage, null);
  const liste = (await api('GET', '/api/personen')).daten as { id: number; nachhak_tage: number | null }[];
  assert.equal(liste.find((p) => p.id === max)?.nachhak_tage, 5);
});

test('REST: Delegieren ohne Nachhak-Datum nimmt die Frist der Person', async () => {
  const a = (await api('POST', '/api/aufgaben', { titel: 'Angebot nachfassen', rolle: 'K' })).daten;
  const d = (await api('PATCH', `/api/aufgaben/${a.id}`, { wartet_auf_id: max })).daten;
  assert.equal(d.status, 'wartet');
  assert.equal(d.nachhaken, nachhakDatum({ nachhak_tage: 5 }, heute()));
  // ausdrückliches Datum bleibt, ebenso ein vorhandenes beim Weiterdelegieren
  const b = (await api('POST', '/api/aufgaben', { titel: 'Folien', rolle: 'K', wartet_auf_id: martina, nachhaken: plusTage(heute(), 9) })).daten;
  assert.equal(b.nachhaken, plusTage(heute(), 9));
  assert.equal((await api('PATCH', `/api/aufgaben/${b.id}`, { wartet_auf_id: max })).daten.nachhaken, plusTage(heute(), 9));
  // anlegen mit Delegation, Person ohne eigene Frist: Standard
  const c = (await api('POST', '/api/aufgaben', { titel: 'Budget', rolle: 'K', wartet_auf_id: martina })).daten;
  assert.equal(c.nachhaken, nachhakDatum(null, heute()));
  // mehrere Zeilen: >Name ohne Datum
  const z = (await api('POST', '/api/aufgaben/zeilen', { zeilen: ['K >Max Bericht liefern', 'K >Martina Zahlen liefern'] })).daten;
  assert.equal(z.aufgaben[0].nachhaken, nachhakDatum({ nachhak_tage: 5 }, heute()));
  assert.equal(z.aufgaben[1].nachhaken, nachhakDatum(null, heute()));
});

test('MCP: personen, person_aendern und Delegieren nutzen nachhak_tage', async () => {
  const liste = (await werkzeug(schreiben, 'personen')).daten as { name: string; nachhak_tage: number }[];
  assert.equal(liste.find((p) => p.name === 'Max Muster')?.nachhak_tage, 5);
  assert.equal(liste.find((p) => p.name === 'Martina Muster')?.nachhak_tage, 3, 'Standard');
  const g = await werkzeug(schreiben, 'person_aendern', { person: 'Martina Muster', nachhak_tage: 8 });
  assert.equal(g.daten.geaendert.nachhak_tage, 8);
  assert.equal((await werkzeug(schreiben, 'person_aendern', { person: 'Martina Muster', nachhak_tage: 99 })).fehler, true);
  const n = await werkzeug(schreiben, 'person_anlegen', { name: 'Moritz Muster', nachhak_tage: 2 });
  assert.equal(n.daten.angelegt.nachhak_tage, 2);

  const a = await werkzeug(schreiben, 'aufgabe_anlegen', { kurzschrift: 'K >Martina Lieferantenvertrag prüfen' });
  assert.equal(a.fehler, false);
  assert.equal(a.daten.angelegt.nachhaken, nachhakDatum({ nachhak_tage: 8 }, heute()));
  const f = await werkzeug(schreiben, 'aufgabe_anlegen', { titel: 'Schulung planen', rolle: 'K', wartet_auf: 'Moritz Muster' });
  assert.equal(f.daten.angelegt.nachhaken, nachhakDatum({ nachhak_tage: 2 }, heute()));
  const o = await werkzeug(schreiben, 'aufgabe_anlegen', { titel: 'Raum buchen', rolle: 'K' });
  const d = await werkzeug(schreiben, 'aufgabe_aendern', { id: o.daten.angelegt.id, wartet_auf: 'Max Muster' });
  assert.equal(d.daten.geaendert.nachhaken, nachhakDatum({ nachhak_tage: 5 }, heute()));
});

test('bis jf über Server-Wege: nächster Jour fixe bzw. Hinweis ohne Termin', async () => {
  const regel = { wochentag: 4, uhrzeit: '09:30' };
  assert.equal((await api('POST', '/api/termine', { person_id: max, regel })).status, 201);
  const jf = naechsterTermin(regel, plusTage(heute(), 1))!.datum;

  const a = await werkzeug(schreiben, 'aufgabe_anlegen', { kurzschrift: 'K >Max Quartalsbericht bis jf' });
  assert.equal(a.daten.angelegt.faellig, jf);
  assert.equal(a.daten.angelegt.nachhaken, jf);
  assert.equal(a.daten.hinweis, undefined);
  const b = await werkzeug(schreiben, 'aufgabe_anlegen', { kurzschrift: 'K @Martina Quartalszahlen bis jf' });
  assert.equal(b.daten.angelegt.faellig ?? null, null);
  assert.match(b.daten.hinweis, /Kein Regeltermin mit Martina Muster/);

  const z = (await api('POST', '/api/aufgaben/zeilen', { zeilen: ['K @Max Budgetentwurf bis zum nächsten JF', 'K @Martina Reisekosten bis jf'] })).daten;
  assert.equal(z.aufgaben[0].faellig, jf);
  assert.equal(z.aufgaben[1].faellig, null);
  assert.deepEqual(z.hinweise, ['Zeile 2: Kein Regeltermin mit Martina Muster; Fälligkeit bleibt leer']);
});

test('MCP aufgabe_anlegen meldet Ähnliches; vertrauliche nur mit Recht im Klartext; ausschaltbar', async () => {
  await api('POST', '/api/aufgaben', { titel: 'Pentest-Angebot nachfassen', rolle: 'K', personen: [max] });
  await api('POST', '/api/aufgaben', { titel: 'Gehaltsgespräch Max vorbereiten', rolle: 'K', vertraulich: true });

  const a = await werkzeug(schreiben, 'aufgabe_anlegen', { kurzschrift: 'K Angebot Pentest nachfassen' });
  // die ähnlichste zuerst (auch „Angebot nachfassen“ aus dem ersten Test ist ähnlich genug)
  assert.equal(a.daten.aehnlich[0].titel, 'Pentest-Angebot nachfassen');
  assert.equal(a.daten.aehnlich[0].aehnlichkeit, 100);
  assert.match(a.daten.aehnlich_hinweis, /verlauf_eintragen/);

  const g = await werkzeug(schreiben, 'aufgabe_anlegen', { kurzschrift: 'K Gehaltsgespräch mit Max vorbereiten' });
  assert.equal(g.daten.aehnlich[0].titel, 'Gehaltsgespräch Max vorbereiten');
  const v = await werkzeug(ohneGeheim, 'aufgabe_anlegen', { kurzschrift: 'K Gehaltsgespräch für Max vorbereiten' });
  const treffer = v.daten.aehnlich.find((x: { verdeckt?: boolean }) => x.verdeckt);
  assert.equal(treffer.titel, 'eine vertrauliche Aufgabe');
  assert.equal(JSON.stringify(treffer).includes('Gehalt'), false, 'kein Klartext ohne Recht');
  assert.equal(treffer.faellig, undefined);

  const neu = await werkzeug(schreiben, 'aufgabe_anlegen', { kurzschrift: 'K Steuererklärung abgeben' });
  assert.equal(neu.daten.aehnlich, undefined);

  assert.equal((await api('PUT', '/api/einstellungen/funktionen_aus', { value: JSON.stringify(['dubletten']) })).status, 200);
  const aus = await werkzeug(schreiben, 'aufgabe_anlegen', { kurzschrift: 'K Angebot Pentest nachfassen' });
  assert.equal(aus.daten.aehnlich, undefined);
});
