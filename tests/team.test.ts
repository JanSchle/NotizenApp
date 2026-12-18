// Team-Übersicht: Rechnung (Ampel, Liegezeit, Median der Durchlaufzeit, Erledigtes in 30 Tagen,
// Runden ausgelassen), Route mit Trennung je Benutzer, vertrauliche Aufgaben, MCP-Werkzeug und
// ausgeschaltete Funktion (API und MCP bleiben nutzbar). Nur erfundene Namen.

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
import { median, teamAmpel, teamUebersicht, type TeamEingabe, type TeamPersonEingabe } from '../shared/team.ts';

// ---------- Rechnung ----------

const TAG = '2026-12-18';
/** Zeitpunkt mittags (lokal) an einem Tag, wie ihn der Server speichert. */
const um = (tag: string) => {
  const [y, m, d] = tag.split('-').map(Number);
  return new Date(y, m - 1, d, 12).toISOString();
};
let naechsteId = 1;
const aufgabe = (e: Partial<TeamEingabe>): TeamEingabe => ({
  id: naechsteId++,
  status: 'wartet',
  art: 'aufgabe',
  prio: 0,
  wartet_auf_id: null,
  faellig: null,
  nachhaken: null,
  delegiert_at: null,
  erledigt_at: null,
  created_at: um('2026-01-01'),
  person_id: null,
  ...e,
});
const person = (id: number, name: string, e: Partial<TeamPersonEingabe> = {}): TeamPersonEingabe => ({
  id,
  name,
  bereich: '',
  beziehung: 'mitarbeiter',
  aktiv: true,
  ...e,
});

test('Ampel: Schwellen für überfällig, Nachhaken und älteste Delegation', () => {
  const a = (ueberfaellig: number, nachhaken_faellig: number, aelteste_tage: number | null) => teamAmpel({ ueberfaellig, nachhaken_faellig, aelteste_tage }).ampel;
  assert.equal(a(0, 0, null), 'gruen');
  assert.equal(a(0, 0, 14), 'gruen');
  assert.equal(a(0, 0, 15), 'gelb');
  assert.equal(a(0, 0, 30), 'gelb');
  assert.equal(a(0, 0, 31), 'rot');
  assert.equal(a(1, 0, 0), 'gelb');
  assert.equal(a(2, 0, 0), 'rot');
  assert.equal(a(0, 1, 0), 'gelb');
  assert.deepEqual(teamAmpel({ ueberfaellig: 2, nachhaken_faellig: 0, aelteste_tage: 40 }).gruende, ['2 überfällig', 'älteste seit 40 Tagen']);
  assert.deepEqual(teamAmpel({ ueberfaellig: 0, nachhaken_faellig: 0, aelteste_tage: 3 }).gruende, []);
});

test('Median: ungerade, gerade, leer', () => {
  assert.equal(median([]), null);
  assert.equal(median([5]), 5);
  assert.equal(median([31, 10]), 20.5);
  assert.equal(median([1, 9, 3]), 3);
});

test('Übersicht: Liegezeit, Überfälliges, Durchlaufzeit, 30 Tage, Runden ausgelassen, Reihenfolge', () => {
  const personen = [
    person(1, 'Max Muster', { bereich: 'Netz' }),
    person(2, 'Martina Muster'),
    person(3, 'Weekly', { beziehung: 'sonstige', mitglieder: [1, 2] }),
    person(4, 'Erika Beispiel', { beziehung: 'kollege' }),
    person(5, 'Kunde ohne Delegation', { beziehung: 'kunde' }),
    person(6, 'Ehemaliger Mitarbeiter', { aktiv: false }),
  ];
  const aufgaben = [
    // an Max offen: 8 Tage (überfällig, Nachhaken heute), 38 Tage, 2 Tage
    aufgabe({ wartet_auf_id: 1, delegiert_at: um('2026-12-10'), faellig: '2026-12-17', nachhaken: TAG }),
    aufgabe({ wartet_auf_id: 1, delegiert_at: um('2026-11-10'), nachhaken: '2026-12-22' }),
    aufgabe({ wartet_auf_id: 1, delegiert_at: um('2026-12-16'), faellig: TAG }),
    // an Max erledigt: 10 Tage Durchlauf (vor 7 Tagen), 31 Tage (vor 47 Tagen), außerhalb 90 Tage, ohne delegiert_at
    aufgabe({ status: 'erledigt', wartet_auf_id: 1, delegiert_at: um('2026-12-01'), erledigt_at: um('2026-12-11') }),
    aufgabe({ status: 'erledigt', wartet_auf_id: 1, delegiert_at: um('2026-10-01'), erledigt_at: um('2026-11-01') }),
    aufgabe({ status: 'erledigt', wartet_auf_id: 1, delegiert_at: um('2026-07-01'), erledigt_at: um('2026-08-01') }),
    aufgabe({ status: 'erledigt', wartet_auf_id: 1, delegiert_at: null, erledigt_at: um('2026-12-15') }),
    // verworfen zählt nicht, Delegation aufgehoben zählt nicht
    aufgabe({ status: 'verworfen', wartet_auf_id: 1, delegiert_at: um('2026-12-01'), erledigt_at: um('2026-12-12') }),
    aufgabe({ status: 'erledigt', wartet_auf_id: null, delegiert_at: null, erledigt_at: um('2026-12-12'), person_id: 1 }),
    // an die Runde delegiert: Runde fehlt in der Übersicht
    aufgabe({ wartet_auf_id: 3, delegiert_at: um('2026-12-01') }),
    // Thema für Martina (zweite Person) und Max (Hauptperson)
    aufgabe({ status: 'offen', art: 'thema', person_id: 1, personen: [1, 2] }),
    aufgabe({ status: 'erledigt', art: 'thema', person_id: 2, personen: [2], erledigt_at: um('2026-12-10') }),
    // Kollegin: eine frische Delegation ohne delegiert_at (älterer Bestand: seit created_at)
    aufgabe({ wartet_auf_id: 4, created_at: um('2026-12-14') }),
  ];
  const t = teamUebersicht(aufgaben, personen, TAG);
  assert.deepEqual(
    t.personen.map((p) => p.name),
    ['Max Muster', 'Erika Beispiel', 'Martina Muster'],
  );
  const max = t.personen[0];
  assert.equal(max.ampel, 'rot');
  assert.equal(max.offen, 3);
  assert.equal(max.ueberfaellig, 1);
  assert.equal(max.nachhaken_faellig, 1);
  assert.equal(max.aelteste_tage, 38);
  assert.equal(max.median_tage, 8);
  assert.deepEqual(max.alter, { bis7: 1, bis14: 1, bis30: 0, ueber30: 1 });
  assert.equal(max.erledigt_30, 2);
  assert.equal(max.durchlauf_median, 20.5);
  assert.equal(max.durchlauf_n, 2);
  assert.equal(max.themen, 1);
  assert.equal(max.bereich, 'Netz');
  assert.ok(max.gruende.includes('älteste seit 38 Tagen'));
  // Punkte nach Datum: Nachhaken heute, fällig heute, Nachhaken am 22.
  assert.deepEqual(
    max.punkte.map((x) => [x.tage, x.ueberfaellig, x.nachhaken_faellig]),
    [
      [8, true, true],
      [2, false, false],
      [38, false, false],
    ],
  );

  const erika = t.personen[1];
  assert.equal(erika.mitarbeiter, false);
  assert.equal(erika.ampel, 'gruen');
  assert.equal(erika.aelteste_tage, 4);
  assert.equal(erika.durchlauf_median, null);

  const martina = t.personen[2];
  assert.equal(martina.offen, 0);
  assert.equal(martina.ampel, 'gruen');
  assert.equal(martina.aelteste_tage, null);
  assert.equal(martina.themen, 1);
  assert.equal(martina.erledigt_30, 0);

  assert.deepEqual(t.summen, { offen: 4, ueberfaellig: 1, nachhaken_faellig: 1, personen: 3, rot: 1, gelb: 0 });
});

test('Übersicht: Gelb vor Grün, dann mehr Offenes, dann Name; erledigt vor genau 30 Tagen zählt nicht mehr', () => {
  const personen = [person(1, 'Bea Beispiel'), person(2, 'Anton Beispiel'), person(3, 'Carla Beispiel'), person(4, 'Dora Beispiel', { beziehung: 'kollege' })];
  const t = teamUebersicht(
    [
      aufgabe({ wartet_auf_id: 1, delegiert_at: um('2026-12-15') }),
      aufgabe({ wartet_auf_id: 2, delegiert_at: um('2026-12-15') }),
      aufgabe({ wartet_auf_id: 3, delegiert_at: um('2026-12-15') }),
      aufgabe({ wartet_auf_id: 3, delegiert_at: um('2026-12-01') }), // 17 Tage: gelb
      aufgabe({ status: 'erledigt', wartet_auf_id: 4, delegiert_at: um('2026-11-01'), erledigt_at: um('2026-11-19') }), // vor 29 Tagen
      aufgabe({ status: 'erledigt', wartet_auf_id: 1, delegiert_at: um('2026-11-01'), erledigt_at: um('2026-11-18') }), // vor 30 Tagen
    ],
    personen,
    TAG,
  );
  assert.deepEqual(
    t.personen.map((p) => [p.name, p.ampel]),
    [
      ['Carla Beispiel', 'gelb'],
      ['Anton Beispiel', 'gruen'],
      ['Bea Beispiel', 'gruen'],
      ['Dora Beispiel', 'gruen'],
    ],
  );
  assert.equal(t.personen.find((p) => p.name === 'Dora Beispiel')!.erledigt_30, 1);
  const bea = t.personen.find((p) => p.name === 'Bea Beispiel')!;
  assert.equal(bea.erledigt_30, 0);
  assert.equal(bea.durchlauf_median, 17, 'im 90-Tage-Fenster für die Durchlaufzeit');
});

// ---------- Server, REST und MCP ----------

let server: Server;
let db: DB;
let basis = '';
const dir = mkdtempSync(join(tmpdir(), 'aufgaben-team-'));
const haupt = randomBytes(32);
const pw = randomBytes(12).toString('base64url');
const pw2 = randomBytes(12).toString('base64url');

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

const jan = new Client();
const anna = new Client();
const ohne = new Client(); // Token ohne Recht „vertraulich“
const voll = new Client(); // Token mit allen Rechten
const leser = new Client(); // Token nur „lesen“
let janId = 0;

let rpc = 0;
async function werkzeug(c: Client, name: string, args: Record<string, unknown> = {}) {
  const r = await c.api('POST', MCP_PFAD, { jsonrpc: '2.0', id: ++rpc, method: 'tools/call', params: { name, arguments: args } });
  assert.equal(r.status, 200);
  const res = r.daten.result ?? r.daten.error;
  const text: string = res.content?.[0]?.text ?? res.message ?? '';
  let daten: any = text;
  try {
    daten = JSON.parse(text);
  } catch {
    /* Fehlermeldung */
  }
  return { fehler: !!res.isError || !!r.daten.error, text, daten };
}

before(async () => {
  db = oeffneDb(dir);
  janId = legeBenutzerAn(db, haupt, 'jan', pw, true, { anzeigename: 'Jan' }).id;
  legeBenutzerAn(db, haupt, 'anna', pw2, false, { anzeigename: 'Anna' });
  server = createServer(erstelleApp({ db, webDir: join(dir, 'web'), hauptschluessel: haupt }));
  await new Promise<void>((ok) => server.listen(0, '127.0.0.1', ok));
  const adr = server.address();
  basis = `http://127.0.0.1:${typeof adr === 'object' && adr ? adr.port : 0}`;
  assert.equal((await jan.api('POST', '/api/login', { benutzername: 'jan', passwort: pw })).status, 200);
  assert.equal((await anna.api('POST', '/api/login', { benutzername: 'anna', passwort: pw2 })).status, 200);
  ohne.token = legeTokenAn(db, janId, { name: 'Ohne', rechte: ['lesen', 'schreiben'] }).token;
  voll.token = legeTokenAn(db, janId, { name: 'Alles', rechte: ['lesen', 'schreiben', 'vertraulich'] }).token;
  leser.token = legeTokenAn(db, janId, { name: 'Leser', rechte: ['lesen'] }).token;
});

after(() => {
  server.close();
  db.close();
  rmSync(dir, { recursive: true, force: true });
});

let max = 0;
let martina = 0;
let weekly = 0;
let geheim = 0;

/** Setzt delegiert_at bzw. erledigt_at direkt (die API setzt sie immer auf jetzt). */
const zurueck = (id: number, spalte: 'delegiert_at' | 'erledigt_at', tage: number) =>
  db.prepare(`UPDATE tasks SET ${spalte} = ? WHERE id = ?`).run(um(plusTage(heute(), -tage)), id);

test('GET /api/team rechnet über alle Aufgaben, getrennt je Benutzer', async () => {
  max = (await jan.api('POST', '/api/personen', { name: 'Max Muster', beziehung: 'mitarbeiter', bereich: 'Netz' })).daten.id;
  martina = (await jan.api('POST', '/api/personen', { name: 'Martina Muster', beziehung: 'mitarbeiter' })).daten.id;
  weekly = (await jan.api('POST', '/api/personen', { name: 'Weekly', beziehung: 'sonstige', mitglieder: [max, martina] })).daten.id;
  const neu = async (e: Record<string, unknown>) => {
    const r = await jan.api('POST', '/api/aufgaben', { rolle: 'S', ...e });
    assert.equal(r.status, 201, JSON.stringify(r.daten));
    return r.daten.id as number;
  };
  const a1 = await neu({ titel: 'Firewall-Regeln prüfen', wartet_auf_id: max, faellig: plusTage(heute(), -2) });
  const a2 = await neu({ titel: 'Pentest-Bericht lesen', wartet_auf_id: max, faellig: plusTage(heute(), -1) });
  zurueck(a1, 'delegiert_at', 20);
  zurueck(a2, 'delegiert_at', 5);
  await neu({ titel: 'Notfallplan', wartet_auf_id: weekly });

  // erledigt: wartet_auf_id und delegiert_at bleiben stehen (das Kriterium für „delegiert und erledigt“)
  const e1 = await neu({ titel: 'Zertifikat erneuern', wartet_auf_id: max });
  const fertig = (await jan.api('PATCH', `/api/aufgaben/${e1}`, { status: 'erledigt' })).daten;
  assert.equal(fertig.status, 'erledigt');
  assert.equal(fertig.wartet_auf_id, max);
  assert.ok(fertig.delegiert_at);
  zurueck(e1, 'delegiert_at', 31);
  zurueck(e1, 'erledigt_at', 25); // älter als das, was die Oberfläche lädt
  const e2 = await neu({ titel: 'Altes Projekt', wartet_auf_id: max });
  await jan.api('PATCH', `/api/aufgaben/${e2}`, { status: 'erledigt' });
  zurueck(e2, 'delegiert_at', 80);
  zurueck(e2, 'erledigt_at', 60);

  const r = await jan.api('GET', '/api/team');
  assert.equal(r.status, 200);
  const t = r.daten;
  assert.equal(t.tag, heute());
  assert.deepEqual(
    t.personen.map((p: any) => p.name),
    ['Max Muster', 'Martina Muster'],
    'Runde fehlt, Max (rot) vor Martina',
  );
  const m = t.personen[0];
  assert.equal(m.ampel, 'rot');
  assert.equal(m.offen, 2);
  assert.equal(m.ueberfaellig, 2);
  assert.equal(m.aelteste_tage, 20);
  assert.equal(m.erledigt_30, 1);
  assert.equal(m.durchlauf_n, 2);
  assert.equal(m.durchlauf_median, 13); // (6 + 20) / 2
  assert.deepEqual(
    m.punkte.map((x: any) => x.titel),
    ['Firewall-Regeln prüfen', 'Pentest-Bericht lesen'],
  );
  assert.deepEqual(t.summen, { offen: 2, ueberfaellig: 2, nachhaken_faellig: 0, personen: 2, rot: 1, gelb: 0 });

  // Anna sieht nichts von Jan
  const fremd = await anna.api('GET', '/api/team');
  assert.equal(fremd.status, 200);
  assert.deepEqual(fremd.daten.personen, []);
  assert.equal(fremd.daten.summen.offen, 0);
});

test('Vertrauliche Aufgaben zählen mit, Titel nur mit Recht', async () => {
  const r = await jan.api('POST', '/api/aufgaben', { titel: 'Abmahnung vorbereiten', rolle: 'P', wartet_auf_id: martina, vertraulich: true });
  assert.equal(r.status, 201);
  geheim = r.daten.id;

  const sitzung = (await jan.api('GET', '/api/team')).daten.personen.find((p: any) => p.person_id === martina);
  assert.equal(sitzung.offen, 1);
  assert.equal(sitzung.punkte[0].titel, 'Abmahnung vorbereiten');
  assert.equal(sitzung.punkte[0].vertraulich, true);

  const verdeckt = await ohne.api('GET', '/api/team');
  assert.equal(verdeckt.status, 200);
  const p = verdeckt.daten.personen.find((x: any) => x.person_id === martina);
  assert.equal(p.offen, 1, 'zählt mit');
  assert.equal(p.punkte[0].id, geheim);
  assert.equal(p.punkte[0].titel, 'Vertraulich');
  assert.equal(p.punkte[0].verdeckt, true);
  assert.ok(!JSON.stringify(verdeckt.daten).includes('Abmahnung'));

  const mitRecht = (await voll.api('GET', '/api/team')).daten.personen.find((x: any) => x.person_id === martina);
  assert.equal(mitRecht.punkte[0].titel, 'Abmahnung vorbereiten');

  // MCP ohne Recht „vertraulich“: ebenfalls nur gezählt
  const w = await werkzeug(ohne, 'team_uebersicht', { person: 'Martina Muster' });
  assert.equal(w.fehler, false, w.text);
  assert.equal(w.daten.personen[0].offen, 1);
  assert.equal(w.daten.personen[0].aufgaben[0].verdeckt, true);
  assert.ok(!w.text.includes('Abmahnung'));
});

test('MCP team_uebersicht: lesend, alle, eine Person, eine Runde, nur Mitarbeiter', async () => {
  const liste = (await leser.api('POST', MCP_PFAD, { jsonrpc: '2.0', id: ++rpc, method: 'tools/list' })).daten.result.tools;
  const tool = liste.find((t: any) => t.name === 'team_uebersicht');
  assert.ok(tool, 'mit Recht „lesen“ sichtbar');
  assert.equal(tool.annotations.readOnlyHint, true);

  const alle = await werkzeug(leser, 'team_uebersicht');
  assert.equal(alle.fehler, false, alle.text);
  assert.equal(alle.daten.datum, heute());
  assert.deepEqual(
    alle.daten.personen.map((p: any) => p.name),
    ['Max Muster', 'Martina Muster'],
  );
  assert.equal(alle.daten.personen[0].aufgaben, undefined, 'ohne person keine Aufgabenliste');
  assert.equal(alle.daten.summen.offen, 3);

  const einzeln = await werkzeug(voll, 'team_uebersicht', { person: 'Max Muster' });
  assert.equal(einzeln.daten.personen.length, 1);
  assert.equal(einzeln.daten.personen[0].aufgaben.length, 2);
  assert.equal(einzeln.daten.personen[0].aufgaben[0].liegt_seit_tagen, 20);
  assert.equal(einzeln.daten.personen[0].aufgaben[0].ueberfaellig, true);

  const runde = await werkzeug(voll, 'team_uebersicht', { person: 'Weekly', mit_aufgaben: false });
  assert.equal(runde.daten.runde, 'Weekly');
  assert.deepEqual(
    runde.daten.personen.map((p: any) => p.name),
    ['Max Muster', 'Martina Muster'],
  );
  assert.equal(runde.daten.personen[0].aufgaben, undefined);

  // nur Mitarbeiter: eine Kollegin mit Delegation fällt heraus
  const erika = (await jan.api('POST', '/api/personen', { name: 'Erika Beispiel', beziehung: 'kollege' })).daten.id;
  await jan.api('POST', '/api/aufgaben', { titel: 'Termin abstimmen', rolle: 'S', wartet_auf_id: erika });
  const mit = await werkzeug(voll, 'team_uebersicht');
  assert.ok(mit.daten.personen.some((p: any) => p.name === 'Erika Beispiel'));
  const nur = await werkzeug(voll, 'team_uebersicht', { nur_mitarbeiter: true });
  assert.ok(!nur.daten.personen.some((p: any) => p.name === 'Erika Beispiel'));

  const unbekannt = await werkzeug(voll, 'team_uebersicht', { person: 'Niemand Unbekannt' });
  assert.equal(unbekannt.fehler, true);
});

test('Ausgeschaltete Team-Übersicht: API und MCP bleiben nutzbar', async () => {
  assert.equal((await jan.api('PUT', '/api/einstellungen/funktionen_aus', { value: '["team"]' })).status, 200);
  const r = await jan.api('GET', '/api/team');
  assert.equal(r.status, 200);
  assert.ok(r.daten.personen.length >= 2);
  const w = await werkzeug(leser, 'team_uebersicht');
  assert.equal(w.fehler, false, w.text);
  assert.equal((await jan.api('PUT', '/api/einstellungen/funktionen_aus', { value: null })).status, 200);
});
