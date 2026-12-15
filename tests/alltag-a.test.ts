// Alltagsfunktionen Teil A: Sammel-Nachhaken (Text, Vermerken, Verdecken), Gesprächsprotokolle
// (Speichern, Verschlüsselung, Verdecken), Runden über MCP und die Chef-Mappe.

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
import { agendaMarkdown } from '../server/export.ts';
import { heute, plusWerktage } from '../shared/dates.ts';
import { parseErfassung } from '../shared/parse.ts';
import { mappeText, nachhakText, nachhakZeile, protokollText, pruefeProtokoll } from '../shared/nachhaken.ts';

const dir = mkdtempSync(join(tmpdir(), 'aufgaben-alltag-a-'));
const haupt = randomBytes(32);
const pw = randomBytes(12).toString('base64url');
let db: DB;
let server: Server;
let basis = '';
let cookie = '';
let k: Kontext;
let rolle = '';
let voll = ''; // Token mit allen Rechten
let ohne = ''; // Token ohne Recht auf vertrauliche Inhalte
const pid: Record<string, number> = {};

async function api(methode: string, pfad: string, body?: unknown, token?: string) {
  const res = await fetch(basis + pfad, {
    method: methode,
    headers: {
      'Content-Type': 'application/json',
      ...(token ? { Authorization: `Bearer ${token}` } : { 'X-Aufgaben': '1', Cookie: cookie }),
    },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const sc = res.headers.get('set-cookie');
  if (sc && !token) cookie = sc.split(';')[0];
  const typ = res.headers.get('content-type') ?? '';
  return { status: res.status, daten: (typ.includes('json') ? await res.json() : await res.text()) as any };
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
  db.prepare("UPDATE users SET anzeigename = 'Max' WHERE benutzername = 'nutzer'").run();
  server = createServer(erstelleApp({ db, webDir: join(dir, 'web'), hauptschluessel: haupt, totpPflicht: true }));
  await new Promise<void>((ok) => server.listen(0, '127.0.0.1', ok));
  const adr = server.address();
  basis = `http://127.0.0.1:${typeof adr === 'object' && adr ? adr.port : 0}`;
  await api('POST', '/api/login', { benutzername: 'nutzer', passwort: pw });
  const v = await api('POST', '/api/totp/vorbereiten');
  await api('POST', '/api/totp/aktivieren', { code: code(v.daten.geheimnis) });
  voll = (await api('POST', '/api/tokens', { name: 'Voll', rechte: ['lesen', 'schreiben', 'vertraulich'] })).daten.token;
  ohne = (await api('POST', '/api/tokens', { name: 'Ohne', rechte: ['lesen', 'schreiben'] })).daten.token;
  assert.ok(voll && ohne);

  const r = db.prepare('SELECT id, schluessel FROM users WHERE benutzername = ?').get('nutzer') as { id: number; schluessel: string };
  k = { db, userId: r.id, schluessel: entpackeSchluessel(haupt, r.schluessel, r.id) };
  rolle = repo.rollen(k)[0].code;
  pid.martina = repo.erstellePerson(k, { name: 'Martina Muster', beziehung: 'mitarbeiter' }).id;
  pid.max = repo.erstellePerson(k, { name: 'Max', beziehung: 'mitarbeiter', anrede: 'sie' }).id;
  pid.chef = repo.erstellePerson(k, { name: 'Chef', beziehung: 'chef', anrede: 'sie' }).id;
});

after(() => {
  server.close();
  db.close();
  rmSync(dir, { recursive: true, force: true });
});

const delegiere = (titel: string, an: number, extra: Partial<Parameters<typeof repo.erstelleAufgabe>[1]> = {}) =>
  repo.erstelleAufgabe(k, { titel, rolle, wartet_auf_id: an, nachhaken: heute(), ...extra });

// ---------- Textbaustein ----------

test('Nachhak-Text: du, Sie und Runde, Zeile mit seit und fällig', () => {
  const punkt = { titel: 'Lagebild SOC', faellig: '2026-12-18', delegiert_at: new Date(2026, 11, 11, 9, 0).toISOString() };
  assert.equal(nachhakZeile(punkt), 'Lagebild SOC (seit 11.12., fällig Fr 18.12.)');
  assert.equal(nachhakZeile({ titel: 'Ohne Daten', faellig: null, delegiert_at: null }), 'Ohne Daten');

  const du = nachhakText({ person: { name: 'Martina Muster', anrede: 'du' }, aufgaben: [punkt, { ...punkt, titel: 'Awareness' }], absender: 'Max' });
  assert.equal(
    du,
    'Hallo Martina,\n\nkurzer Stand-Check zu folgenden Punkten:\n• Lagebild SOC (seit 11.12., fällig Fr 18.12.)\n• Awareness (seit 11.12., fällig Fr 18.12.)\n\nGib mir bitte kurz Bescheid, wie der Stand ist.\n\nDanke und Gruß\nMax',
  );
  const sie = nachhakText({ person: { name: 'Martina Muster', anrede: 'sie' }, aufgaben: [punkt], absender: 'Max' });
  assert.match(sie, /^Hallo Martina Muster,\n/);
  assert.match(sie, /zu folgendem Punkt:/);
  assert.match(sie, /Geben Sie mir bitte kurz Bescheid/);
  const runde = nachhakText({ person: { name: 'Weekly', anrede: 'du', mitglieder: [1, 2] }, aufgaben: [punkt], absender: 'Max' });
  assert.match(runde, /^Hallo zusammen,/);
  assert.match(runde, /Gebt mir bitte/);
});

test('Protokoll: Prüfung und Text', () => {
  assert.throws(() => pruefeProtokoll('x'), /Objekt/);
  assert.throws(() => pruefeProtokoll({ besprochen: [{ notiz: 'ohne Titel' }] }), /titel fehlt/);
  const p = pruefeProtokoll({
    titel: 'Weekly',
    teilnehmer: ['Martina', 'Max'],
    besprochen: [{ titel: 'Budget', ergebnis: 'freigegeben' }, 'Urlaubsplanung'],
    vertagt: [{ titel: 'Schulung' }],
    neu: [{ titel: 'Konzept schreiben', wer: 'Martina' }],
    notizen: '  Gute Runde  ',
  });
  assert.equal(p.besprochen[0].notiz, 'freigegeben');
  assert.equal(p.besprochen[1].titel, 'Urlaubsplanung');
  assert.equal(p.notizen, 'Gute Runde');
  const t = protokollText(p, new Date(2026, 11, 15, 9, 0).toISOString(), new Date(2026, 11, 15, 9, 45).toISOString());
  assert.match(t, /^Protokoll Weekly\n\nDatum: 15\.12\.2026, 09:00–09:45 \(45 min\)\nTeilnehmer: Martina, Max/);
  assert.match(t, /Besprochen:\n• Budget: freigegeben\n• Urlaubsplanung/);
  assert.match(t, /Vertagt:\n• Schulung/);
  assert.match(t, /Neue Aufgaben und Zusagen:\n• Konzept schreiben \(Martina\)/);
  assert.match(t, /Notizen:\nGute Runde$/);
});

// ---------- Sammel-Nachhaken ----------

test('Nachhaken: Text ohne vertrauliche Punkte, bewusst mit ihnen', async () => {
  const a = delegiere('Lagebild SOC', pid.martina, { faellig: '2026-12-18' });
  const b = delegiere('Personalgespräch vorbereiten', pid.martina, { vertraulich: true });
  repo.erstelleAufgabe(k, { titel: 'Eigenes', rolle }); // wartet nicht

  const r = await api('GET', `/api/nachhaken/${pid.martina}/text`);
  assert.equal(r.status, 200);
  assert.deepEqual(r.daten.punkte.map((x: any) => x.id), [a.id]);
  assert.equal(r.daten.vertraulich_ausgelassen, 1);
  assert.equal(r.daten.absender, 'Max');
  assert.match(r.daten.text, /^Hallo Martina,/);
  assert.match(r.daten.text, /• Lagebild SOC \(seit \d\d\.\d\d\., fällig Fr 18\.12\.\)/);
  assert.ok(!r.daten.text.includes('Personalgespräch'));
  assert.match(r.daten.text, /Danke und Gruß\nMax$/);

  const mit = await api('GET', `/api/nachhaken/${pid.martina}/text?vertrauliche=1`);
  assert.equal(mit.daten.punkte.length, 2);
  assert.ok(mit.daten.text.includes('Personalgespräch'));
  assert.equal(mit.daten.vertraulich_ausgelassen, 0);

  // Token ohne Recht: vertrauliche nie im Text, nur gezählt
  const t = await api('GET', `/api/nachhaken/${pid.martina}/text?vertrauliche=1`, undefined, ohne);
  assert.equal(t.status, 200);
  assert.equal(t.daten.punkte.length, 1);
  assert.equal(t.daten.vertraulich_verdeckt, 1);
  assert.ok(!t.daten.text.includes('Personalgespräch') && !t.daten.text.includes('Vertraulich'));

  const fremd = await api('GET', '/api/nachhaken/999999/text');
  assert.equal(fremd.status, 404);
  repo.aendereAufgabe(k, a.id, { status: 'erledigt' });
  repo.aendereAufgabe(k, b.id, { status: 'erledigt' });
});

test('Nachgehakt: Zähler, Datum, Verlauf, Standard +3 Werktage', async () => {
  const a = delegiere('Richtlinie Cloud', pid.max);
  const b = delegiere('Pentest-Bericht', pid.max);
  const r1 = await api('POST', `/api/nachhaken/${pid.max}`, {});
  assert.equal(r1.status, 200);
  assert.equal(r1.daten.naechstes, plusWerktage(heute(), 3));
  assert.deepEqual(r1.daten.aufgaben.map((x: any) => x.id).sort(), [a.id, b.id].sort());
  for (const x of r1.daten.aufgaben) {
    assert.equal(x.nachgehakt_n, 1);
    assert.equal(x.nachhaken, plusWerktage(heute(), 3));
    assert.ok(x.nachgehakt_at);
  }
  const r2 = await api('POST', `/api/nachhaken/${pid.max}`, { aufgaben: [a.id], naechstes: '2027-01-08' });
  assert.equal(r2.status, 200);
  assert.equal(r2.daten.aufgaben[0].nachgehakt_n, 2);
  assert.equal(r2.daten.aufgaben[0].nachhaken, '2027-01-08');
  const verlauf = repo.listeEintraege(k, a.id).map((e) => e.text);
  assert.ok(verlauf.includes('Nachgehakt (1. Mal)'));
  assert.ok(verlauf.includes('Nachgehakt (2. Mal)'));
  assert.equal(repo.holeAufgabe(k, b.id).nachgehakt_n, 1, 'b nur einmal');
  // verschlüsselt gespeichert
  const roh = db.prepare('SELECT text FROM entries WHERE task_id = ? ORDER BY id DESC LIMIT 1').get(a.id) as { text: string };
  assert.ok(!roh.text.includes('Nachgehakt'));

  // Fehler: Aufgabe wartet nicht auf diese Person, ungültiges Datum
  assert.equal((await api('POST', `/api/nachhaken/${pid.martina}`, { aufgaben: [a.id] })).status, 400);
  assert.equal((await api('POST', `/api/nachhaken/${pid.max}`, { naechstes: 'morgen' })).status, 400);
});

test('Nachgehakt mit Token ohne Recht: vertrauliche übersprungen bzw. 403', async () => {
  const offen = delegiere('Audit-Plan', pid.chef);
  const geheim = delegiere('Abmahnung', pid.chef, { vertraulich: true });
  const r = await api('POST', `/api/nachhaken/${pid.chef}`, {}, ohne);
  assert.equal(r.status, 200);
  assert.deepEqual(r.daten.aufgaben.map((x: any) => x.id), [offen.id]);
  assert.equal(r.daten.uebersprungen, 1);
  assert.equal(repo.holeAufgabe(k, geheim.id).nachgehakt_n, 0);
  const verboten = await api('POST', `/api/nachhaken/${pid.chef}`, { aufgaben: [geheim.id] }, ohne);
  assert.equal(verboten.status, 403);
  assert.equal(repo.holeAufgabe(k, geheim.id).nachgehakt_n, 0);

  // MCP: Text und Vermerken
  const t = await werkzeug(voll, 'nachhaken_text', { person: 'Chef' });
  assert.equal(t.fehler, false);
  assert.match(t.daten.text, /^Hallo Chef,/);
  assert.match(t.daten.text, /Geben Sie mir bitte/);
  assert.equal(t.daten.vertraulich_nicht_im_text, 1);
  const sammel = await werkzeug(voll, 'nachhaken_text', { nur_faellig: false });
  assert.ok(sammel.daten.personen.some((p: any) => p.person === 'Chef'));
  const v = await werkzeug(ohne, 'nachgehakt', { person: 'Chef', naechstes: '2027-01-11' });
  assert.equal(v.fehler, false);
  assert.equal(v.daten.vermerkt.length, 1);
  assert.equal(v.daten.vertraulich_uebersprungen, 1);
  assert.equal(repo.holeAufgabe(k, offen.id).nachgehakt_n, 2);
  assert.ok(repo.listeEintraege(k, offen.id).some((e) => e.text === 'Nachgehakt (2. Mal)'));
  repo.aendereAufgabe(k, offen.id, { status: 'erledigt' });
  repo.aendereAufgabe(k, geheim.id, { status: 'erledigt' });
});

// ---------- Runden über MCP ----------

test('Runden: anlegen, ändern und auflisten über MCP; +Weekly in der Kurzschrift', async () => {
  const neu = await werkzeug(voll, 'person_anlegen', { name: 'Weekly Führungskräfte', beziehung: 'mitarbeiter', mitglieder: ['Martina', 'Max', pid.chef] });
  assert.equal(neu.fehler, false, String(neu.daten));
  assert.equal(neu.daten.angelegt.runde, true);
  assert.deepEqual(neu.daten.angelegt.mitglieder, ['Martina Muster', 'Max', 'Chef']);
  pid.weekly = neu.daten.angelegt.id;

  const falsch = await werkzeug(voll, 'person_anlegen', { name: 'Runde X', mitglieder: ['Niemand'] });
  assert.equal(falsch.fehler, true);
  assert.match(falsch.daten, /nicht gefunden/);
  const verschachtelt = await werkzeug(voll, 'person_anlegen', { name: 'Runde Y', mitglieder: ['Weekly'] });
  assert.equal(verschachtelt.fehler, true);

  const geaendert = await werkzeug(voll, 'person_aendern', { person: 'Weekly', mitglieder: ['Martina', 'Max'] });
  assert.deepEqual(geaendert.daten.geaendert.mitglieder, ['Martina Muster', 'Max']);
  const anrede = await werkzeug(voll, 'person_aendern', { person: 'Martina', anrede: 'sie' });
  assert.equal(anrede.daten.geaendert.anrede, 'sie');
  assert.equal(repo.holePerson(k, pid.martina).anrede, 'sie');
  await werkzeug(voll, 'person_aendern', { person: 'Martina', anrede: 'du' });
  assert.equal((await werkzeug(voll, 'person_aendern', { person: 'Martina', anrede: 'ihr' })).fehler, true);

  const liste = (await werkzeug(ohne, 'personen')).daten as any[];
  const w = liste.find((p) => p.id === pid.weekly);
  assert.equal(w.runde, true);
  assert.deepEqual(w.mitglieder, ['Martina Muster', 'Max']);
  assert.equal(liste.find((p) => p.id === pid.max).anrede, 'sie');
  assert.equal(liste.find((p) => p.id === pid.martina).runde, undefined);

  // Kurzschrift: eine Runde ist eine Person
  const e = parseErfassung('+Weekly Budget 2027', repo.listePersonen(k), heute());
  assert.equal(e.thema?.id, pid.weekly);
  assert.equal(e.titel, 'Budget 2027');
});

test('Gespräch vorbereiten: Runde mit Themen der Mitglieder und Delegiertem', async () => {
  const t1 = repo.erstelleAufgabe(k, { titel: 'Budget 2027', rolle, art: 'thema', personen: [pid.weekly] });
  const t2 = repo.erstelleAufgabe(k, { titel: 'Urlaubsplanung Team', rolle, art: 'thema', personen: [pid.martina] });
  const d = delegiere('Notfallhandbuch', pid.martina);
  const r = await werkzeug(voll, 'gespraech_vorbereiten', { person: 'Weekly' });
  assert.equal(r.fehler, false, String(r.daten));
  assert.equal(r.daten.art, 'runde');
  assert.deepEqual(r.daten.mitglieder, ['Martina Muster', 'Max']);
  assert.deepEqual(r.daten.themen.map((x: any) => x.id), [t1.id]);
  const m = r.daten.themen_der_mitglieder.find((g: any) => g.person === 'Martina Muster');
  assert.deepEqual(m.themen.map((x: any) => x.id), [t2.id]);
  const dm = r.daten.delegiert.find((g: any) => g.person === 'Martina Muster');
  assert.ok(dm.aufgaben.some((x: any) => x.id === d.id));
  assert.equal(r.daten.letztes_gespraech, null);
  const ohneMitglieder = await werkzeug(voll, 'gespraech_vorbereiten', { person: 'Weekly', mitglieder: false });
  assert.equal(ohneMitglieder.daten.themen_der_mitglieder, undefined);
});

// ---------- Gesprächsprotokolle ----------

test('Protokolle: speichern, verschlüsselt, Liste und Verdecken ohne Recht', async () => {
  const neu = await api('POST', '/api/gespraeche', {
    person_id: pid.martina,
    beginn: new Date(Date.now() - 30 * 60000).toISOString(),
    protokoll: { titel: '1:1 Martina', teilnehmer: ['Martina'], besprochen: [{ titel: 'Zielvereinbarung', notiz: 'Gehaltswunsch besprochen' }], notizen: 'Personalthema' },
  });
  assert.equal(neu.status, 201, JSON.stringify(neu.daten));
  assert.equal(neu.daten.protokoll.besprochen[0].notiz, 'Gehaltswunsch besprochen');
  const roh = db.prepare('SELECT protokoll FROM gespraeche WHERE id = ?').get(neu.daten.id) as { protokoll: string };
  assert.ok(!roh.protokoll.includes('Gehaltswunsch') && roh.protokoll.startsWith('v1:'), 'verschlüsselt');

  const liste = await api('GET', `/api/gespraeche?person=${pid.martina}`);
  assert.equal(liste.daten.anzahl, 1);
  assert.equal(liste.daten.gespraeche[0].protokoll.notizen, 'Personalthema');
  assert.equal((await api('GET', `/api/gespraeche/${neu.daten.id}`)).daten.protokoll.titel, '1:1 Martina');

  // Token ohne Recht: nur Anzahl und Datum, nie Inhalte; Einzelabruf und Löschen 403
  const verdeckt = await api('GET', `/api/gespraeche?person=${pid.martina}`, undefined, ohne);
  assert.equal(verdeckt.status, 200);
  assert.equal(verdeckt.daten.verdeckt, true);
  assert.equal(verdeckt.daten.anzahl, 1);
  assert.equal(verdeckt.daten.gespraeche[0].protokoll, undefined);
  assert.ok(!JSON.stringify(verdeckt.daten).includes('Gehaltswunsch'));
  assert.equal((await api('GET', `/api/gespraeche/${neu.daten.id}`, undefined, ohne)).status, 403);
  assert.equal((await api('DELETE', `/api/gespraeche/${neu.daten.id}`, undefined, ohne)).status, 403);
  const mcpOhne = await werkzeug(ohne, 'gespraeche', { person: 'Martina' });
  assert.equal(mcpOhne.daten.anzahl, 1);
  assert.ok(!JSON.stringify(mcpOhne.daten).includes('Gehaltswunsch'));
  const mcpVoll = await werkzeug(voll, 'gespraeche', { person: 'Martina' });
  assert.match(mcpVoll.daten.gespraeche[0].text, /Zielvereinbarung: Gehaltswunsch besprochen/);

  // Fehler
  assert.equal((await api('POST', '/api/gespraeche', { person_id: 999999, protokoll: {} })).status, 404);
  assert.equal((await api('POST', '/api/gespraeche', { person_id: pid.martina, protokoll: { besprochen: 'x' } })).status, 400);
  assert.equal((await api('POST', '/api/gespraeche', { person_id: pid.martina, beginn: 'gestern', protokoll: {} })).status, 400);

  // Löschen mit Sitzung
  assert.equal((await api('DELETE', `/api/gespraeche/${neu.daten.id}`)).status, 200);
  assert.equal((await api('GET', `/api/gespraeche/${neu.daten.id}`)).status, 404);
});

test('Protokoll über MCP speichern (z. B. aus einer Copilot-Zusammenfassung)', async () => {
  const r = await werkzeug(voll, 'gespraech_protokoll_speichern', {
    person: 'Weekly',
    beginn: '2026-12-14',
    besprochen: [{ titel: 'Budget 2027', ergebnis: 'Vorschlag geht an Chef' }],
    neu: [{ titel: 'Budgetvorlage', wer: 'Max' }],
    notizen: 'Nächstes Weekly fällt aus',
  });
  assert.equal(r.fehler, false, String(r.daten));
  assert.match(r.daten.text, /^Protokoll Weekly Führungskräfte/);
  assert.match(r.daten.text, /Teilnehmer: Martina Muster, Max/);
  assert.match(r.daten.text, /Budget 2027: Vorschlag geht an Chef/);
  const lesen = await werkzeug(ohne, 'gespraeche', { person: 'Weekly' });
  assert.equal(lesen.daten.anzahl, 1);
  assert.equal(lesen.daten.gespraeche[0].datum, '2026-12-14');
  assert.equal(lesen.daten.gespraeche[0].protokoll, undefined);
  const vorbereitet = await werkzeug(voll, 'gespraech_vorbereiten', { person: 'Weekly' });
  assert.equal(vorbereitet.daten.letztes_gespraech.datum, '2026-12-14');
});

// ---------- Chef-Mappe ----------

test('Chef-Mappe: MCP gruppiert nach Kategorie, Agenda-Markdown ebenso', async () => {
  const e = repo.erstelleAufgabe(k, { titel: 'Budget freigeben', rolle, art: 'thema', personen: [pid.chef], mappe: 'entscheiden', faellig: '2026-12-18' });
  const s = repo.erstelleAufgabe(k, { titel: 'Dienstleister liefert nicht', rolle, art: 'thema', personen: [pid.chef] });
  repo.aendereAufgabe(k, s.id, { mappe: 'eskalieren' });
  const i = repo.erstelleAufgabe(k, { titel: 'Audit bestanden', rolle, art: 'thema', personen: [pid.chef], mappe: 'informieren' });
  repo.erstelleAufgabe(k, { titel: 'Sonstiges', rolle, art: 'thema', personen: [pid.chef] });
  const geheim = repo.erstelleAufgabe(k, { titel: 'Personalie', rolle, art: 'thema', personen: [pid.chef], mappe: 'informieren', vertraulich: true });

  const r = await werkzeug(voll, 'chef_mappe');
  assert.equal(r.fehler, false, String(r.daten));
  assert.equal(r.daten.person, 'Chef');
  assert.deepEqual(r.daten.entscheiden.map((x: any) => x.id), [e.id]);
  assert.deepEqual(r.daten.eskalieren.map((x: any) => x.id), [s.id]);
  assert.deepEqual(r.daten.informieren.map((x: any) => x.id).sort(), [i.id, geheim.id].sort());
  assert.equal(r.daten.ohne_kategorie, 1);
  assert.match(r.daten.text, /Entscheiden lassen:\n• Budget freigeben \(bis Fr 18\.12\.\)\n\nEskalieren:\n• Dienstleister liefert nicht\n\nInformieren:/);

  const o = await werkzeug(ohne, 'chef_mappe', { person: 'Chef' });
  assert.ok(!JSON.stringify(o.daten).includes('Personalie'), 'vertrauliche Themen verdeckt');

  const md = agendaMarkdown(k, pid.chef);
  assert.match(md, /## Entscheiden lassen\n\n- \[ \] Budget freigeben/);
  assert.match(md, /## Eskalieren\n\n- \[ \] Dienstleister liefert nicht/);
  assert.match(md, /## Informieren\n/);
  assert.match(md, /## Weitere Themen\n\n- \[ \] Sonstiges/);
  // ohne Mappe bleibt die Überschrift „Themen“
  assert.match(agendaMarkdown(k, pid.weekly), /## Themen\n/);
  assert.equal(mappeText('Chef', [], '2026-12-15'), 'Mappe für Chef, Stand 15.12.2026');

  const vor = await werkzeug(voll, 'gespraech_vorbereiten', { person: 'Chef' });
  assert.equal(vor.daten.chef_mappe.entscheiden[0].id, e.id);
  assert.equal(vor.daten.ohne_mappe, 1);
});
