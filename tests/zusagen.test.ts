// Zusagen je Teilnehmer: Text je Person (du/Sie), Mitglieder einer Runde, vertrauliche Aufgaben,
// vertagte und neu vorgemerkte Themen, Entscheidungen, übrige offene Delegationen; MCP-Werkzeug
// zusagen_text mit Verdecken ohne Recht „vertraulich“. Nur erfundene Namen.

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
import { entpackeSchluessel } from '../server/crypto.ts';
import { erstelleApp } from '../server/app.ts';
import { MCP_PFAD } from '../server/mcp.ts';
import * as repo from '../server/repo.ts';
import type { Kontext } from '../server/repo.ts';
import type { Protokoll } from '../shared/nachhaken.ts';
import { alleZusagenText, nameTrifft, zusagenJeTeilnehmer, zusagenText, type ZusagenAufgabe, type ZusagenPerson } from '../shared/zusagen.ts';

// ---------- Text ----------

const BEGINN = new Date(2026, 11, 18, 10, 0).toISOString();
const NACH = new Date(2026, 11, 18, 10, 20).toISOString();
const martina: ZusagenPerson = { id: 1, name: 'Martina Muster', kuerzel: 'MM', anrede: 'du' };
const max: ZusagenPerson = { id: 2, name: 'Max Muster', kuerzel: 'MX', anrede: 'sie' };
const weekly: ZusagenPerson = { id: 3, name: 'Weekly Führungskräfte', kuerzel: 'WF', anrede: 'du', mitglieder: [1, 2] };
const personen = [martina, max, weekly];

let id = 100;
const aufgabe = (e: Partial<ZusagenAufgabe>): ZusagenAufgabe => ({
  id: id++,
  titel: 'Aufgabe',
  status: 'wartet',
  art: 'aufgabe',
  faellig: null,
  wartet_auf_id: null,
  personen: [],
  vertraulich: false,
  created_at: '2026-12-01T08:00:00.000Z',
  ...e,
});
const protokoll = (p: Partial<Protokoll>): Protokoll => ({ titel: '1:1 Martina Muster', teilnehmer: [], besprochen: [], vertagt: [], stand: [], neu: [], notizen: '', ...p });

test('1:1 mit du: neue Aufgabe mit Termin, Vorgemerktes, Entscheidung, übrige offene mit Überfälligem', () => {
  const neu = aufgabe({ titel: 'Schulung planen', faellig: '2027-01-15', wartet_auf_id: 1, created_at: NACH });
  const alt = aufgabe({ titel: 'Lagebild SOC', faellig: '2026-12-14', wartet_auf_id: 1 });
  const spaeter = aufgabe({ titel: 'Notfallhandbuch', faellig: '2026-12-22', wartet_auf_id: 1 });
  const fremd = aufgabe({ titel: 'Für Max', wartet_auf_id: 2 });
  const p = protokoll({
    neu: [{ titel: 'Schulung planen', wer: 'Martina Muster' }, { titel: 'Weiterbildung 2027', wer: 'Thema für Martina Muster' }, { titel: 'Selbst erledigen', wer: 'Jan' }],
    vertagt: [{ titel: 'Urlaubsplanung' }],
    entscheidungen: [{ titel: 'Pilot startet im Januar', wer: 'Martina Muster', notiz: 'Budget steht' }],
  });
  const [z, ...rest] = zusagenJeTeilnehmer({ protokoll: p, person: martina, personen, aufgaben: [neu, alt, spaeter, fremd], beginn: BEGINN, absender: 'Jan', heute: '2026-12-18' });
  assert.equal(rest.length, 0);
  assert.deepEqual(z.neu, [{ titel: 'Schulung planen', faellig: '2027-01-15' }]);
  assert.deepEqual(z.themen.map((x) => x.titel), ['Weiterbildung 2027', 'Urlaubsplanung']);
  assert.deepEqual(z.offen.map((x) => [x.titel, x.ueberfaellig]), [
    ['Lagebild SOC', true],
    ['Notfallhandbuch', false],
  ]);
  assert.equal(
    z.text,
    [
      'Hallo Martina,',
      '',
      'kurz zusammengefasst aus unserem Gespräch am 18.12.:',
      '',
      'Deine Aufgaben aus dem Gespräch:',
      '• Schulung planen (bis Fr 15.01.)',
      '',
      'Für unser nächstes Gespräch vorgemerkt:',
      '• Weiterbildung 2027',
      '• Urlaubsplanung',
      '',
      'Entscheidungen:',
      '• Pilot startet im Januar (entschieden von Martina Muster), Begründung: Budget steht',
      '',
      'Außerdem noch offen bei dir:',
      '• Lagebild SOC (bis Mo 14.12., überfällig)',
      '• Notfallhandbuch (bis Di 22.12.)',
      '',
      'Wenn etwas nicht passt, gib mir bitte kurz Bescheid.',
      '',
      'Danke und Gruß',
      'Jan',
    ].join('\n'),
  );
  // ohne übrige offene
  const ohne = zusagenJeTeilnehmer({ protokoll: p, person: martina, personen, aufgaben: [neu, alt], beginn: BEGINN, absender: 'Jan', heute: '2026-12-18', offeneMitnehmen: false });
  assert.deepEqual(ohne[0].offen, []);
  assert.doesNotMatch(ohne[0].text, /Außerdem/);
});

test('Runde: je Mitglied eigene Punkte, Themen der Runde für alle, Sie-Form', () => {
  const fuerMartina = aufgabe({ titel: 'Budgetvorschlag', faellig: '2026-12-23', wartet_auf_id: 1, created_at: NACH });
  const fuerMax = aufgabe({ titel: 'Schulung planen', wartet_auf_id: 2, created_at: NACH });
  const p = protokoll({
    titel: 'Weekly Führungskräfte',
    neu: [
      { titel: 'Budgetvorschlag', wer: 'Martina Muster' },
      { titel: 'Schulung planen', wer: 'Max Muster' },
      { titel: 'Jahresplanung', wer: 'Thema für Weekly Führungskräfte' },
      { titel: 'Rufbereitschaft', wer: 'Thema für Max Muster' },
    ],
    vertagt: [{ titel: 'Teamevent' }, { titel: 'Urlaub Martina', wer: 'Martina Muster' }],
  });
  const z = zusagenJeTeilnehmer({ protokoll: p, person: weekly, personen, aufgaben: [fuerMartina, fuerMax], beginn: BEGINN, absender: 'Jan', heute: '2026-12-18' });
  assert.deepEqual(z.map((x) => x.person.name), ['Martina Muster', 'Max Muster']);
  const [m, x] = z;
  assert.deepEqual(m.neu.map((a) => a.titel), ['Budgetvorschlag']);
  assert.deepEqual(m.themen.map((a) => a.titel), ['Jahresplanung', 'Teamevent', 'Urlaub Martina']);
  assert.deepEqual(x.neu, [{ titel: 'Schulung planen', faellig: null }]);
  assert.deepEqual(x.themen.map((a) => a.titel), ['Jahresplanung', 'Rufbereitschaft', 'Teamevent']);
  assert.match(m.text, /^Hallo Martina,\n\nkurz zusammengefasst aus dem Weekly Führungskräfte am 18\.12\.:/);
  assert.match(x.text, /^Hallo Max Muster,/);
  assert.match(x.text, /Ihre Aufgaben aus dem Gespräch:\n• Schulung planen\n/);
  assert.match(x.text, /Für das nächste Mal vorgemerkt:/);
  assert.match(x.text, /geben Sie mir bitte kurz Bescheid/);
  assert.match(alleZusagenText(z), /^--- Martina Muster ---\nHallo Martina,[\s\S]*\n\n--- Max Muster ---\nHallo Max Muster,/);
});

test('Vertraulich: Titel nur bei offenem Auge, sonst „Vertraulicher Punkt“; ohne Punkte kein Text', () => {
  const geheim = aufgabe({ titel: 'Abmahnung vorbereiten', wartet_auf_id: 1, vertraulich: true, created_at: NACH, faellig: '2026-12-21' });
  const offen = aufgabe({ titel: 'Gehaltsrunde', wartet_auf_id: 1, vertraulich: true });
  const thema = aufgabe({ titel: 'Personalgespräch', art: 'thema', status: 'offen', vertraulich: true, personen: [1] });
  const p = protokoll({ neu: [{ titel: 'Abmahnung vorbereiten', wer: 'Martina Muster' }], vertagt: [{ id: thema.id, titel: 'Personalgespräch' }] });
  const e = { protokoll: p, person: martina, personen, aufgaben: [geheim, offen, thema], beginn: BEGINN, absender: 'Jan', heute: '2026-12-18' };
  const [zu] = zusagenJeTeilnehmer(e);
  assert.deepEqual(zu.neu, [{ titel: 'Vertraulicher Punkt', faellig: '2026-12-21' }]);
  assert.deepEqual(zu.themen, [{ titel: 'Vertraulicher Punkt' }]);
  assert.deepEqual(zu.offen.map((x) => x.titel), ['Vertraulicher Punkt']);
  assert.doesNotMatch(zu.text, /Abmahnung|Gehalt|Personalgespräch/);
  const [auf] = zusagenJeTeilnehmer({ ...e, vertraulichZeigen: true });
  assert.match(auf.text, /Abmahnung vorbereiten \(bis Mo 21\.12\.\)/);
  assert.match(auf.text, /• Personalgespräch/);
  // verdeckt (API ohne Recht) bleibt verdeckt, auch mit vertraulichZeigen
  const [vd] = zusagenJeTeilnehmer({ ...e, aufgaben: [{ ...offen, verdeckt: true }], protokoll: protokoll({}), vertraulichZeigen: true });
  assert.deepEqual(vd.offen.map((x) => x.titel), ['Vertraulicher Punkt']);
  // nichts für Martina: kein Text
  assert.deepEqual(zusagenJeTeilnehmer({ ...e, aufgaben: [], protokoll: protokoll({}) }), []);
});

test('Namen im Protokoll: voller Name, Kürzel oder Vorname; Text ohne Punkte bleibt knapp', () => {
  assert.ok(nameTrifft('martina muster', martina));
  assert.ok(nameTrifft('MM', martina));
  assert.ok(nameTrifft('Martina', martina));
  assert.ok(!nameTrifft('Max', martina));
  assert.ok(!nameTrifft(undefined, martina));
  const t = zusagenText({ neu: [], themen: [], entscheidungen: [], offen: [] }, max, { titel: 'X', beginn: BEGINN, runde: false, absender: 'Jan' });
  assert.equal(t, 'Hallo Max Muster,\n\nkurz zusammengefasst aus unserem Gespräch am 18.12.:\n\nWenn etwas nicht passt, geben Sie mir bitte kurz Bescheid.\n\nDanke und Gruß\nJan');
});

// ---------- MCP ----------

const dir = mkdtempSync(join(tmpdir(), 'aufgaben-zusagen-'));
const haupt = randomBytes(32);
const pw = randomBytes(12).toString('base64url');
let db: DB;
let server: Server;
let basis = '';
let cookie = '';
let k: Kontext;
let voll = '';
let ohne = '';

async function api(methode: string, pfad: string, body?: unknown) {
  const res = await fetch(basis + pfad, {
    method: methode,
    headers: { 'Content-Type': 'application/json', 'X-Aufgaben': '1', Cookie: cookie },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const sc = res.headers.get('set-cookie');
  if (sc) cookie = sc.split(';')[0];
  return { status: res.status, daten: (await res.json()) as any };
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

before(async () => {
  db = oeffneDb(dir);
  legeBenutzerAn(db, haupt, 'nutzer', pw, true);
  db.prepare("UPDATE users SET anzeigename = 'Jan' WHERE benutzername = 'nutzer'").run();
  server = createServer(erstelleApp({ db, webDir: join(dir, 'web'), hauptschluessel: haupt, totpPflicht: true }));
  await new Promise<void>((ok) => server.listen(0, '127.0.0.1', ok));
  const adr = server.address();
  basis = `http://127.0.0.1:${typeof adr === 'object' && adr ? adr.port : 0}`;
  await api('POST', '/api/login', { benutzername: 'nutzer', passwort: pw });
  const v = await api('POST', '/api/totp/vorbereiten');
  await api('POST', '/api/totp/aktivieren', { code: code(v.daten.geheimnis) });
  voll = (await api('POST', '/api/tokens', { name: 'Voll', rechte: ['lesen', 'schreiben', 'vertraulich'] })).daten.token;
  ohne = (await api('POST', '/api/tokens', { name: 'Ohne', rechte: ['lesen'] })).daten.token;
  const r = db.prepare('SELECT id, schluessel FROM users WHERE benutzername = ?').get('nutzer') as { id: number; schluessel: string };
  k = { db, userId: r.id, schluessel: entpackeSchluessel(haupt, r.schluessel, r.id) };
});

after(() => {
  server.close();
  db.close();
  rmSync(dir, { recursive: true, force: true });
});

test('MCP zusagen_text: letztes Gespräch einer Runde, je Mitglied ein Text; ohne Recht „vertraulich“ 403', async () => {
  const rolle = repo.rollen(k)[0].code;
  const m = repo.erstellePerson(k, { name: 'Martina Muster', beziehung: 'mitarbeiter' }).id;
  const x = repo.erstellePerson(k, { name: 'Max Muster', beziehung: 'mitarbeiter', anrede: 'sie' }).id;
  const w = repo.erstellePerson(k, { name: 'Weekly', beziehung: 'mitarbeiter', mitglieder: [m, x] }).id;
  const beginn = new Date(Date.now() - 30 * 60_000).toISOString();
  repo.erstelleAufgabe(k, { titel: 'Budgetvorschlag', rolle, wartet_auf_id: m, faellig: '2027-01-08' });
  repo.erstelleAufgabe(k, { titel: 'Alte Sache', rolle, wartet_auf_id: x, faellig: '2026-01-05' });
  const g = await werkzeug(voll, 'gespraech_protokoll_speichern', {
    person: 'Weekly',
    beginn,
    neu: [{ titel: 'Budgetvorschlag', wer: 'Martina Muster' }],
    vertagt: ['Teamevent'],
  });
  assert.equal(g.fehler, false, String(g.daten));

  const r = await werkzeug(voll, 'zusagen_text', { person: 'Weekly' });
  assert.equal(r.fehler, false, String(r.daten));
  assert.equal(r.daten.gespraech.id, g.daten.gespeichert.id);
  assert.deepEqual(r.daten.zusagen.map((z: any) => z.person), ['Martina Muster', 'Max Muster']);
  const [zm, zx] = r.daten.zusagen;
  assert.match(zm.text, /Deine Aufgaben aus dem Gespräch:\n• Budgetvorschlag \(bis Fr 08\.01\.\)/);
  assert.match(zm.text, /Danke und Gruß\nJan$/);
  assert.match(zx.text, /^Hallo Max Muster,/);
  assert.match(zx.text, /• Teamevent/);
  assert.match(zx.text, /Außerdem noch offen bei Ihnen:\n• Alte Sache \(bis Mo 05\.01\., überfällig\)/);
  assert.match(r.daten.alle, /--- Martina Muster ---/);

  const ohneOffene = await werkzeug(voll, 'zusagen_text', { gespraech: g.daten.gespeichert.id, offene: false });
  assert.doesNotMatch(ohneOffene.daten.zusagen[1].text, /Alte Sache/);

  const verdeckt = await werkzeug(ohne, 'zusagen_text', { person: w });
  assert.equal(verdeckt.fehler, true);
  assert.match(String(verdeckt.daten), /vertraulich/);
  assert.equal((await werkzeug(voll, 'zusagen_text', {})).fehler, true);
});
