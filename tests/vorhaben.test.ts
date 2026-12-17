// Vorhaben: Ampel, Mitgliedschaft und Rechte, Verschlüsselung mit eigenem Schlüssel, Zusammenarbeit,
// Austritt, Übergabe, Kontolöschung, Verschieben privater Aufgaben, MCP und Datenauskunft.
// Nur erfundene Namen.

import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { createServer, type Server } from 'node:http';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { randomBytes } from 'node:crypto';
import { oeffneDb, type DB } from '../server/db.ts';
import { legeBenutzerAn, loescheKonto, setzeEmail } from '../server/auth.ts';
import { erstelleApp } from '../server/app.ts';
import { MCP_PFAD } from '../server/mcp.ts';
import { legeTokenAn } from '../server/tokens.ts';
import { entschluessele } from '../server/crypto.ts';
import { alltagVorKontoLoeschen } from '../server/alltag/index.ts';
import { ausstehendeVorhabenMails, setzeVorhabenVersand, vorhabenFuerAuskunft, vorhabenSchluessel } from '../server/alltag/vorhaben.ts';
import { ampelAuto, type AmpelAufgabe, type AmpelMeilenstein } from '../shared/vorhaben.ts';
import { heute, plusTage } from '../shared/dates.ts';
import type { Nachricht } from '../server/mail.ts';

let server: Server;
let db: DB;
let basis = '';
const dir = mkdtempSync(join(tmpdir(), 'aufgaben-vorhaben-'));
const haupt = randomBytes(32);
const pw = randomBytes(12).toString('base64url');
const post: Nachricht[] = [];
const T = heute();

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
}

const max = new Client();
const martina = new Client();
const erika = new Client();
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

before(async () => {
  db = oeffneDb(dir);
  ids.max = legeBenutzerAn(db, haupt, 'max', pw, false, { anzeigename: 'Max Muster' }).id;
  ids.martina = legeBenutzerAn(db, haupt, 'martina', pw, false, { anzeigename: 'Martina Muster' }).id;
  ids.erika = legeBenutzerAn(db, haupt, 'erika', pw, false, { anzeigename: 'Erika Beispiel' }).id;
  setzeVorhabenVersand({ senden: async (n) => void post.push(n), adresse: 'https://app.example' });
  server = createServer(erstelleApp({ db, webDir: join(dir, 'web'), hauptschluessel: haupt, totpPflicht: false }));
  await new Promise<void>((ok) => server.listen(0, '127.0.0.1', ok));
  const adr = server.address();
  basis = `http://127.0.0.1:${typeof adr === 'object' && adr ? adr.port : 0}`;
  await anmelden(max, 'max');
  await anmelden(martina, 'martina');
  await anmelden(erika, 'erika');
});

after(async () => {
  await ausstehendeVorhabenMails();
  setzeVorhabenVersand({ senden: null, adresse: undefined });
  server.close();
  db.close();
  rmSync(dir, { recursive: true, force: true });
});

// ---------- Ampel ----------

test('Ampel: grün, gelb bei Meilenstein in 14 Tagen mit offenen Aufgaben oder Überfälligem, rot bei überfälligem Meilenstein oder > 25 %', () => {
  const ms = (id: number, tage: number, erledigt = false): AmpelMeilenstein => ({ id, datum: plusTage(T, tage), erledigt });
  const a = (tage: number | null, meilenstein_id: number | null = null, status: AmpelAufgabe['status'] = 'offen'): AmpelAufgabe => ({
    status,
    faellig: tage === null ? null : plusTage(T, tage),
    meilenstein_id,
  });
  assert.equal(ampelAuto([], [], T), 'gruen');
  assert.equal(ampelAuto([ms(1, 30)], [a(5, 1)], T), 'gruen');
  assert.equal(ampelAuto([ms(1, 10)], [a(5, 1)], T), 'gelb', 'Meilenstein in 10 Tagen mit offener Aufgabe');
  assert.equal(ampelAuto([ms(1, 10)], [a(5, 1, 'erledigt')], T), 'gruen', 'nur erledigte Aufgaben am Meilenstein');
  assert.equal(ampelAuto([ms(1, 10)], [a(5, null)], T), 'gruen', 'offene Aufgabe hängt nicht am Meilenstein');
  assert.equal(ampelAuto([ms(1, 14)], [a(5, 1)], T), 'gelb', 'Grenze 14 Tage gehört dazu');
  assert.equal(ampelAuto([ms(1, -1)], [], T), 'rot', 'Meilenstein überfällig');
  assert.equal(ampelAuto([ms(1, -1, true)], [], T), 'gruen', 'erreichter Meilenstein zählt nicht');
  // 1 von 4 überfällig = 25 %: gelb; 2 von 5 = 40 %: rot
  assert.equal(ampelAuto([], [a(-1), a(3), a(4), a(null)], T), 'gelb');
  assert.equal(ampelAuto([], [a(-1), a(-2), a(3), a(4), a(null)], T), 'rot');
  assert.equal(ampelAuto([], [a(-1, null, 'erledigt'), a(3)], T), 'gruen', 'erledigte zählen nicht als überfällig');
  assert.equal(ampelAuto([], [a(0)], T), 'gruen', 'heute fällig ist nicht überfällig');
});

// ---------- Zusammenarbeit über REST ----------

let vid = 0;

test('Anlegen, Mitglieder nur mit Zustimmung, Mail, Zusammenarbeit zweier Benutzer', async () => {
  const r = await max.api('POST', '/api/vorhaben', { name: 'Rezertifizierung ISO 27001', ziel: 'Zertifikat ohne Abweichungen', von: T, bis: plusTage(T, 90) });
  assert.equal(r.status, 201);
  vid = r.daten.id;
  assert.equal(r.daten.rolle, 'verantwortlich');
  assert.equal(r.daten.mitglieder_liste.length, 1);
  assert.equal(r.daten.ampel, 'gruen');

  // Martina hat „Aufgaben von Kollegen empfangen“ noch aus
  assert.equal((await max.api('POST', `/api/vorhaben/${vid}/mitglieder`, { user_id: ids.martina })).status, 404);
  setzeEmail(db, haupt, ids.martina, 'martina@example.org');
  assert.equal((await martina.api('PATCH', '/api/konto', { empfangen: true, zuweisungMail: true })).status, 200);
  const m = await max.api('POST', `/api/vorhaben/${vid}/mitglieder`, { user_id: ids.martina });
  assert.equal(m.status, 201);
  assert.deepEqual(
    m.daten.mitglieder_liste.map((x: any) => x.name),
    ['Max Muster', 'Martina Muster'],
  );
  await ausstehendeVorhabenMails();
  assert.equal(post.length, 1, 'Mail an das neue Mitglied');
  assert.equal(post[0].an, 'martina@example.org');
  assert.match(post[0].text, /Max Muster hat dich .* „Rezertifizierung ISO 27001“/);
  assert.match(post[0].text, new RegExp(`#/vorhaben/${vid}`));

  // Martina sieht es und darf alles im Vorhaben ändern
  const liste = (await martina.api('GET', '/api/vorhaben')).daten;
  assert.equal(liste.length, 1);
  assert.equal(liste[0].rolle, 'mitglied');
  const ms = await martina.api('POST', `/api/vorhaben/${vid}/meilensteine`, { titel: 'Internes Audit', datum: plusTage(T, 10) });
  assert.equal(ms.status, 201);
  const a1 = await martina.api('POST', `/api/vorhaben/${vid}/aufgaben`, { titel: 'Maßnahmenplan aktualisieren', zustaendig_id: ids.max, faellig: plusTage(T, 3), meilenstein_id: ms.daten.id, prio: 1 });
  assert.equal(a1.status, 201);
  assert.equal(a1.daten.zustaendig_name, 'Max Muster');
  const a2 = await max.api('POST', `/api/vorhaben/${vid}/aufgaben`, { titel: 'Auditor buchen', zustaendig_name: 'Erika Extern' });
  assert.equal(a2.daten.zustaendig_id, null);
  assert.equal(a2.daten.zustaendig_name, 'Erika Extern');
  // Zuständig nur Mitglieder
  assert.equal((await max.api('POST', `/api/vorhaben/${vid}/aufgaben`, { titel: 'X', zustaendig_id: ids.erika })).status, 400);
  // Meilenstein eines anderen Vorhabens: 404
  const anderes = (await max.api('POST', '/api/vorhaben', { name: 'Ausschreibung Netzwerk' })).daten;
  const fremdMs = (await max.api('POST', `/api/vorhaben/${anderes.id}/meilensteine`, { titel: 'Angebote', datum: plusTage(T, 20) })).daten;
  assert.equal((await max.api('POST', `/api/vorhaben/${vid}/aufgaben`, { titel: 'Y', meilenstein_id: fremdMs.id })).status, 404);

  // Ampel jetzt gelb (Meilenstein in 10 Tagen mit offener Aufgabe), Martina setzt sie von Hand
  let d = (await max.api('GET', `/api/vorhaben/${vid}`)).daten;
  assert.equal(d.ampel, 'gelb');
  assert.equal((await martina.api('PATCH', `/api/vorhaben/${vid}`, { ampel: 'rot' })).status, 400, 'Kommentar ist Pflicht');
  d = (await martina.api('PATCH', `/api/vorhaben/${vid}`, { ampel: 'rot', ampel_kommentar: 'Auditor noch nicht bestätigt' })).daten;
  assert.equal(d.ampel, 'rot');
  assert.equal(d.ampel_auto, 'gelb');
  assert.ok(d.verlauf.some((l: any) => l.art === 'status' && l.text.includes('Ampel von Hand auf Rot: Auditor noch nicht bestätigt') && l.autor === 'Martina Muster'));
  d = (await max.api('PATCH', `/api/vorhaben/${vid}`, { ampel: null })).daten;
  assert.equal(d.ampel, 'gelb');

  // Entscheidung im Verlauf
  const e = await martina.api('POST', `/api/vorhaben/${vid}/verlauf`, {
    art: 'entscheidung',
    text: 'Audit im Februar statt März',
    begruendung: 'Ressourcen im März knapp',
    entschieden_von: 'Max Muster',
  });
  assert.equal(e.status, 201);
  assert.equal(e.daten.begruendung, 'Ressourcen im März knapp');
  // eigene Einträge löschen ja, fremde nicht
  assert.equal((await max.api('DELETE', `/api/vorhaben/${vid}/verlauf/${e.daten.id}`)).status, 403);

  // Meine Aufgaben für „Heute“ und den Kalender
  const meine = (await max.api('GET', `/api/vorhaben/meine-aufgaben?bis=${plusTage(T, 7)}`)).daten;
  assert.deepEqual(
    meine.map((x: any) => [x.titel, x.vorhaben_name]),
    [['Maßnahmenplan aktualisieren', 'Rezertifizierung ISO 27001']],
  );
  const kal = (await martina.api('GET', `/api/vorhaben/kalender?von=${T}&bis=${plusTage(T, 31)}`)).daten;
  assert.deepEqual(
    kal.meilensteine.map((x: any) => x.titel),
    ['Internes Audit'],
  );
  assert.equal(kal.aufgaben.length, 0, 'Martina ist für nichts zuständig');

  // Abhaken
  const ok = await max.api('PATCH', `/api/vorhaben/${vid}/aufgaben/${a1.daten.id}`, { status: 'erledigt' });
  assert.equal(ok.daten.status, 'erledigt');
  assert.ok(ok.daten.erledigt_at);
  assert.equal((await max.api('GET', `/api/vorhaben/meine-aufgaben`)).daten.length, 0);
});

test('Nicht-Mitglieder: 404 ohne Inhalte, nur der Verantwortliche verwaltet', async () => {
  for (const [m, p, b] of [
    ['GET', `/api/vorhaben/${vid}`, undefined],
    ['PATCH', `/api/vorhaben/${vid}`, { name: 'Gekapert' }],
    ['DELETE', `/api/vorhaben/${vid}`, undefined],
    ['POST', `/api/vorhaben/${vid}/aufgaben`, { titel: 'X' }],
    ['POST', `/api/vorhaben/${vid}/meilensteine`, { titel: 'X', datum: T }],
    ['POST', `/api/vorhaben/${vid}/verlauf`, { text: 'X' }],
    ['POST', `/api/vorhaben/${vid}/mitglieder`, { user_id: ids.erika }],
    ['DELETE', `/api/vorhaben/${vid}/mitglieder/${ids.erika}`, undefined],
    ['POST', `/api/vorhaben/${vid}/uebergeben`, { user_id: ids.erika }],
    ['GET', '/api/vorhaben/999999', undefined],
  ] as const) {
    const r = await erika.api(m, p, b);
    assert.equal(r.status, 404, `${m} ${p}`);
    assert.doesNotMatch(JSON.stringify(r.daten), /Rezertifizierung|Maßnahmenplan|Audit/);
  }
  assert.deepEqual((await erika.api('GET', '/api/vorhaben')).daten, []);
  assert.deepEqual((await erika.api('GET', `/api/vorhaben/kalender?von=${T}&bis=${plusTage(T, 31)}`)).daten, { aufgaben: [], meilensteine: [] });
  assert.equal((await max.api('GET', `/api/vorhaben/${vid}`)).daten.name, 'Rezertifizierung ISO 27001', 'unverändert');

  // Mitglied, aber nicht verantwortlich
  assert.equal((await martina.api('DELETE', `/api/vorhaben/${vid}`)).status, 403);
  assert.equal((await martina.api('POST', `/api/vorhaben/${vid}/mitglieder`, { user_id: ids.erika })).status, 403);
  assert.equal((await martina.api('POST', `/api/vorhaben/${vid}/uebergeben`, { user_id: ids.martina })).status, 403);
  assert.equal((await martina.api('DELETE', `/api/vorhaben/${vid}/mitglieder/${ids.max}`)).status, 409, 'Verantwortlicher kann nicht entfernt werden');
});

test('Verschlüsselung mit dem Schlüssel des Vorhabens, nicht im Klartext', () => {
  const v = db.prepare('SELECT inhalt FROM vorhaben WHERE id = ?').get(vid) as { inhalt: string };
  assert.match(v.inhalt, /^v1:/);
  assert.doesNotMatch(v.inhalt, /Rezertifizierung/);
  const k = vorhabenSchluessel(haupt, vid);
  assert.equal(JSON.parse(entschluessele(k, v.inhalt, `vorhaben.inhalt:v${vid}`)).name, 'Rezertifizierung ISO 27001');
  // falsche Bindung (anderes Vorhaben) scheitert
  assert.throws(() => entschluessele(k, v.inhalt, `vorhaben.inhalt:v${vid + 1}`));
  assert.throws(() => entschluessele(vorhabenSchluessel(haupt, vid + 1), v.inhalt, `vorhaben.inhalt:v${vid}`));
  for (const tab of ['vorhaben_meilensteine', 'vorhaben_aufgaben', 'vorhaben_verlauf']) {
    const rows = db.prepare(`SELECT inhalt FROM ${tab} WHERE vorhaben_id = ?`).all(vid) as { inhalt: string }[];
    assert.ok(rows.length > 0, tab);
    for (const r of rows) {
      assert.match(r.inhalt, /^v1:/, tab);
      assert.doesNotMatch(r.inhalt, /Audit|Maßnahmenplan|Auditor|Ressourcen/, tab);
      assert.ok(entschluessele(k, r.inhalt, `${tab}.inhalt:v${vid}`).startsWith('{'));
    }
  }
  // HKDF: unterschiedlich je Vorhaben und je Hauptschlüssel
  assert.notDeepEqual(vorhabenSchluessel(haupt, vid), vorhabenSchluessel(haupt, vid + 1));
  assert.notDeepEqual(vorhabenSchluessel(haupt, vid), vorhabenSchluessel(randomBytes(32), vid));
  assert.equal(k.length, 32);
});

test('Private Aufgabe ins Vorhaben verschieben, vertrauliche nicht', async () => {
  const a = (await martina.api('POST', '/api/aufgaben', { titel: 'Schulungsnachweise sammeln', rolle: 'S', notiz: 'Liste von HR', faellig: plusTage(T, 5), prio: 2 })).daten;
  const r = await martina.api('POST', `/api/aufgaben/${a.id}/ins-vorhaben`, { vorhaben_id: vid });
  assert.equal(r.status, 201, JSON.stringify([a, r.daten]));
  assert.equal(r.daten.titel, 'Schulungsnachweise sammeln');
  assert.equal(r.daten.notiz, 'Liste von HR');
  assert.equal(r.daten.prio, 2);
  assert.equal(r.daten.zustaendig_id, ids.martina);
  assert.equal((await martina.api('GET', `/api/aufgaben/${a.id}`)).status, 404, 'private Aufgabe ist weg');
  const d = (await max.api('GET', `/api/vorhaben/${vid}`)).daten;
  assert.ok(d.aufgaben.some((x: any) => x.titel === 'Schulungsnachweise sammeln'), 'alle Mitglieder sehen sie');
  assert.ok(d.verlauf.some((l: any) => l.text.includes('aus der eigenen Liste übernommen')));

  const geheim = (await martina.api('POST', '/api/aufgaben', { titel: 'Personalgespräch vorbereiten', rolle: 'S', vertraulich: true })).daten;
  const nein = await martina.api('POST', `/api/aufgaben/${geheim.id}/ins-vorhaben`, { vorhaben_id: vid });
  assert.equal(nein.status, 400);
  assert.equal((await martina.api('GET', `/api/aufgaben/${geheim.id}`)).status, 200, 'bleibt privat');
  // fremdes Vorhaben: 404, private Aufgabe bleibt
  const b = (await erika.api('POST', '/api/aufgaben', { titel: 'Eigenes', rolle: 'S' })).daten;
  assert.equal((await erika.api('POST', `/api/aufgaben/${b.id}/ins-vorhaben`, { vorhaben_id: vid })).status, 404);
  assert.equal((await erika.api('GET', `/api/aufgaben/${b.id}`)).status, 200);
});

test('Gesprächsmodus: Vorhaben, an denen die verknüpfte Person beteiligt ist; beim Chef alle eigenen', async () => {
  const p = (await max.api('POST', '/api/personen', { name: 'Martina Muster', beziehung: 'mitarbeiter' })).daten;
  assert.equal((await max.api('PATCH', `/api/personen/${p.id}`, { benutzer_id: ids.martina })).status, 200);
  const liste = (await max.api('GET', `/api/vorhaben?person=${p.id}`)).daten;
  assert.deepEqual(
    liste.map((x: any) => x.name),
    ['Rezertifizierung ISO 27001'],
  );
  const runde = (await max.api('POST', '/api/personen', { name: 'Weekly', beziehung: 'kollege', mitglieder: [p.id] })).daten;
  assert.equal((await max.api('GET', `/api/vorhaben?person=${runde.id}`)).daten.length, 1);
  const chef = (await max.api('POST', '/api/personen', { name: 'Chef Beispiel', beziehung: 'chef' })).daten;
  assert.deepEqual(
    (await max.api('GET', `/api/vorhaben?person=${chef.id}`)).daten.map((x: any) => x.name).sort(),
    ['Ausschreibung Netzwerk', 'Rezertifizierung ISO 27001'],
  );
  const ohne = (await max.api('POST', '/api/personen', { name: 'Niemand Verknüpft', beziehung: 'kollege' })).daten;
  assert.deepEqual((await max.api('GET', `/api/vorhaben?person=${ohne.id}`)).daten, []);
  assert.equal((await erika.api('GET', `/api/vorhaben?person=${p.id}`)).status, 404, 'fremde Person');
});

test('MCP: lesen und schreiben, schreibende Werkzeuge nur mit Recht „schreiben“', async () => {
  const lesen = legeTokenAn(db, ids.martina, { name: 'Nur lesen', rechte: ['lesen'] }).token;
  const voll = legeTokenAn(db, ids.martina, { name: 'Claude', rechte: ['lesen', 'schreiben'] }).token;
  const l = await werkzeug(lesen, 'vorhaben');
  assert.equal(l.fehler, false);
  assert.equal(l.daten[0].name, 'Rezertifizierung ISO 27001');
  const det = await werkzeug(lesen, 'vorhaben_details', { vorhaben: 'rezert' });
  assert.equal(det.fehler, false);
  assert.ok(det.daten.meilensteine.some((m: any) => m.titel === 'Internes Audit'));
  assert.equal((await werkzeug(lesen, 'vorhaben_aufgabe_anlegen', { vorhaben: vid, titel: 'X' })).fehler, true, 'ohne Schreibrecht');

  const neu = await werkzeug(voll, 'vorhaben_aufgabe_anlegen', { vorhaben: 'Rezertifizierung', titel: 'Richtlinien prüfen', zustaendig: 'max', faellig: '+4', meilenstein: 'Internes Audit' });
  assert.equal(neu.fehler, false, JSON.stringify(neu.daten));
  assert.equal(neu.daten.angelegt.zustaendig, 'Max Muster');
  assert.equal(neu.daten.angelegt.faellig, plusTage(T, 4));
  assert.equal(neu.daten.angelegt.meilenstein, 'Internes Audit');
  const aid = neu.daten.angelegt.id;
  const ae = await werkzeug(voll, 'vorhaben_aufgabe_aendern', { vorhaben: vid, aufgabe: aid, status: 'erledigt', zustaendig: 'Externe Beratung' });
  assert.equal(ae.fehler, false, JSON.stringify(ae.daten));
  assert.equal(ae.daten.geaendert.status, 'erledigt');
  assert.equal(ae.daten.geaendert.zustaendig, 'Externe Beratung');
  assert.equal(ae.daten.geaendert.frei, true);
  const ms = await werkzeug(voll, 'meilenstein_setzen', { vorhaben: vid, titel: 'Zertifizierungsaudit', datum: plusTage(T, 60) });
  assert.equal(ms.fehler, false, JSON.stringify(ms.daten));
  const ms2 = await werkzeug(voll, 'meilenstein_setzen', { vorhaben: vid, meilenstein: 'Zertifizierungsaudit', erreicht: true });
  assert.equal(ms2.daten.geaendert.erreicht, true);
  const an = await werkzeug(voll, 'vorhaben_anlegen', { name: 'Notfallhandbuch', bis: plusTage(T, 30) });
  assert.equal(an.fehler, false);
  assert.equal(an.daten.meine_rolle, 'verantwortlich');
  // fremdes Vorhaben per MCP: nicht gefunden
  const erikaToken = legeTokenAn(db, ids.erika, { name: 'E', rechte: ['lesen', 'schreiben'] }).token;
  assert.equal((await werkzeug(erikaToken, 'vorhaben_details', { vorhaben: vid })).fehler, true);
  assert.equal((await werkzeug(erikaToken, 'vorhaben_aufgabe_anlegen', { vorhaben: vid, titel: 'X' })).fehler, true);
});

test('Datenauskunft: alle Vorhaben des Mitglieds entschlüsselt', () => {
  const a = vorhabenFuerAuskunft(db, haupt, ids.martina) as any[];
  assert.deepEqual(a.map((v) => v.name).sort(), ['Notfallhandbuch', 'Rezertifizierung ISO 27001']);
  const r = a.find((v) => v.name === 'Rezertifizierung ISO 27001');
  assert.equal(r.meine_rolle, 'mitglied');
  assert.ok(r.verlauf.some((l: any) => l.art === 'entscheidung' && l.begruendung === 'Ressourcen im März knapp'));
  assert.deepEqual(vorhabenFuerAuskunft(db, haupt, ids.erika), []);
});

test('Austritt und Übergabe', async () => {
  // Martina übernimmt eine Aufgabe, tritt aus: Name bleibt als freier Eintrag
  const a = (await max.api('POST', `/api/vorhaben/${vid}/aufgaben`, { titel: 'Lieferanten befragen', zustaendig_id: ids.martina })).daten;
  assert.equal((await martina.api('DELETE', `/api/vorhaben/${vid}/mitglieder/${ids.martina}`)).status, 200);
  assert.equal((await martina.api('GET', `/api/vorhaben/${vid}`)).status, 404, 'nach dem Austritt kein Zugriff mehr');
  let d = (await max.api('GET', `/api/vorhaben/${vid}`)).daten;
  const x = d.aufgaben.find((y: any) => y.id === a.id);
  assert.equal(x.zustaendig_id, null);
  assert.equal(x.zustaendig_name, 'Martina Muster');
  assert.ok(d.verlauf.some((l: any) => l.text === 'Martina Muster ist ausgetreten'));

  // wieder aufnehmen und Verantwortung übergeben
  await max.api('POST', `/api/vorhaben/${vid}/mitglieder`, { user_id: ids.martina });
  assert.equal((await max.api('POST', `/api/vorhaben/${vid}/uebergeben`, { user_id: ids.erika })).status, 400, 'nur an Mitglieder');
  d = (await max.api('POST', `/api/vorhaben/${vid}/uebergeben`, { user_id: ids.martina })).daten;
  assert.equal(d.verantwortlich_id, ids.martina);
  assert.equal(d.rolle, 'mitglied');
  assert.equal((await max.api('DELETE', `/api/vorhaben/${vid}`)).status, 403, 'Max ist nicht mehr verantwortlich');
  // Max kann jetzt austreten, Martina könnte ihn auch entfernen
  assert.equal((await martina.api('GET', `/api/vorhaben/${vid}`)).daten.rolle, 'verantwortlich');
});

test('Kontolöschung: Verantwortung an das am längsten beteiligte Mitglied, ohne Mitglieder gelöscht', async () => {
  // Martina ist verantwortlich für „Rezertifizierung“ (Mitglieder: Max seit Anfang, Martina) und für „Notfallhandbuch“ (allein)
  const notfall = (await martina.api('GET', '/api/vorhaben')).daten.find((v: any) => v.name === 'Notfallhandbuch');
  await martina.api('POST', `/api/vorhaben/${vid}/aufgaben`, { titel: 'Restpunkte klären', zustaendig_id: ids.martina });
  loescheKonto(db, ids.martina, () => alltagVorKontoLoeschen(db, haupt, ids.martina));
  const d = (await max.api('GET', `/api/vorhaben/${vid}`)).daten;
  assert.equal(d.verantwortlich_id, ids.max);
  assert.equal(d.mitglieder_liste.length, 1);
  assert.equal(d.aufgaben.find((a: any) => a.titel === 'Restpunkte klären').zustaendig_name, 'Martina Muster');
  assert.ok(d.verlauf.some((l: any) => l.text.includes('Verantwortung an Max Muster übergeben')));
  assert.ok(d.verlauf.find((l: any) => l.art === 'entscheidung').autor, 'Autor bleibt lesbar');
  assert.equal(db.prepare('SELECT 1 FROM vorhaben WHERE id = ?').get(notfall.id), undefined, 'ohne Mitglieder gelöscht');
  assert.equal((db.prepare('SELECT count(*) n FROM vorhaben_meilensteine WHERE vorhaben_id = ?').get(notfall.id) as { n: number }).n, 0);
});

test('Ids werden nie wiederverwendet (der Schlüssel hängt an der Id)', async () => {
  const a = (await max.api('POST', '/api/vorhaben', { name: 'Kurzlebig' })).daten as { id: number };
  assert.equal((await max.api('DELETE', `/api/vorhaben/${a.id}`)).status, 200);
  const b = (await max.api('POST', '/api/vorhaben', { name: 'Nachfolger' })).daten as { id: number };
  assert.ok(b.id > a.id, `neue Id ${b.id} muss größer sein als die gelöschte ${a.id}`);
  await max.api('DELETE', `/api/vorhaben/${b.id}`);
});
