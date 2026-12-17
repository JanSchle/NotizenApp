// Modul „Zielkarten“ über REST und MCP: Schalter, Recht „vertraulich“, Trennung je Benutzer, Anlegen,
// Vereinbaren, Zielanpassung, Nachweise (FAKT/KI, Bestätigung), Abschluss mit Personalakte, Zurücksetzen,
// Verlauf als Aufgabe, Sicherung, Excel, Stammdaten und die Beispielkarte der fachlichen Übergabe.
// Nur erfundene Namen.

import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { createServer, type Server } from 'node:http';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { randomBytes } from 'node:crypto';
import { inflateRawSync } from 'node:zlib';
import { oeffneDb, type DB } from '../server/db.ts';
import { kontext, legeBenutzerAn } from '../server/auth.ts';
import { erstelleApp } from '../server/app.ts';
import { legeTokenAn } from '../server/tokens.ts';
import { MCP_PFAD } from '../server/mcp.ts';
import * as repo from '../server/repo.ts';
import { erstelleSicherung, spieleSicherungEin } from '../server/sicherung.ts';
import { heute } from '../shared/dates.ts';
import { prozent, STANDARD_STAMMDATEN, type ZielkarteDetail } from '../shared/zielkarten.ts';
import { excelDatum } from '../server/alltag/zielkarten-excel.ts';

let server: Server;
let db: DB;
let basis = '';
const dir = mkdtempSync(join(tmpdir(), 'aufgaben-zielkarten-'));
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
    return { status: res.status, headers: res.headers, daten: typ.includes('json') ? await res.json() : await res.text() };
  }
  async roh(pfad: string) {
    const res = await fetch(basis + pfad, { headers: this.token ? { Authorization: `Bearer ${this.token}` } : { Cookie: this.cookie } });
    return { status: res.status, headers: res.headers, daten: Buffer.from(await res.arrayBuffer()) };
  }
}

const jan = new Client(); // Sitzung, Admin
const anna = new Client(); // Sitzung, kein Admin
const ohne = new Client(); // Token ohne „vertraulich“
const voll = new Client(); // Token mit „vertraulich“
let janId = 0;
let annaId = 0;

let rpc = 0;
async function werkzeug(c: Client, name: string, args: Record<string, unknown> = {}) {
  const r = await c.api('POST', MCP_PFAD, { jsonrpc: '2.0', id: ++rpc, method: 'tools/call', params: { name, arguments: args } });
  assert.equal(r.status, 200);
  const res = r.daten.result;
  const text: string = res.content[0].text;
  let daten: any = text;
  try {
    daten = JSON.parse(text);
  } catch {
    /* Fehlermeldung */
  }
  return { fehler: !!res.isError, text, daten };
}

const einschalten = (userId: number) => repo.setzeEinstellung(kontext(db, haupt, userId), 'funktionen_an', JSON.stringify(['zielkarten']));

before(async () => {
  db = oeffneDb(dir);
  janId = legeBenutzerAn(db, haupt, 'jan', pw, true, { anzeigename: 'Jan' }).id;
  annaId = legeBenutzerAn(db, haupt, 'anna', pw2, false, { anzeigename: 'Anna' }).id;
  server = createServer(erstelleApp({ db, webDir: join(dir, 'web'), hauptschluessel: haupt }));
  await new Promise<void>((ok) => server.listen(0, '127.0.0.1', ok));
  const adr = server.address();
  basis = `http://127.0.0.1:${typeof adr === 'object' && adr ? adr.port : 0}`;
  assert.equal((await jan.api('POST', '/api/login', { benutzername: 'jan', passwort: pw })).status, 200);
  assert.equal((await anna.api('POST', '/api/login', { benutzername: 'anna', passwort: pw2 })).status, 200);
  ohne.token = legeTokenAn(db, janId, { name: 'Ohne', rechte: ['lesen', 'schreiben'] }).token;
  voll.token = legeTokenAn(db, janId, { name: 'Alles', rechte: ['lesen', 'schreiben', 'vertraulich'] }).token;
});

after(() => {
  server.close();
  db.close();
  rmSync(dir, { recursive: true, force: true });
});

let martina = 0;
let karte = 0;
let ziel1 = 0;
let ziel2 = 0;

const detail = async (id = karte, stand?: string): Promise<ZielkarteDetail> => {
  const r = await jan.api('GET', `/api/zielkarten/${id}${stand ? `?stand=${stand}` : ''}`);
  assert.equal(r.status, 200, JSON.stringify(r.daten));
  return r.daten;
};

test('Schalter aus: REST und MCP antworten mit 403', async () => {
  const r = await jan.api('GET', '/api/zielkarten');
  assert.equal(r.status, 403);
  assert.match(r.daten.fehler, /ausgeschaltet/);
  assert.equal((await jan.api('GET', '/api/zielkarten-stammdaten')).status, 403);
  const m = await werkzeug(voll, 'zielkarten');
  assert.equal(m.fehler, true);
  assert.match(m.text, /ausgeschaltet/);
  einschalten(janId);
  einschalten(annaId);
  assert.equal((await jan.api('GET', '/api/zielkarten')).status, 200);
});

test('Token ohne Recht „vertraulich“: 403 über REST und MCP', async () => {
  const r = await ohne.api('GET', '/api/zielkarten');
  assert.equal(r.status, 403);
  assert.match(r.daten.fehler, /vertraulich/);
  assert.equal((await ohne.api('POST', '/api/zielkarten', { person_id: 1 })).status, 403);
  assert.equal((await ohne.api('GET', '/api/zielkarten-stammdaten')).status, 403);
  for (const name of ['zielkarten', 'zielkarte', 'zielkarten_uebersicht', 'zielbibliothek']) {
    const m = await werkzeug(ohne, name, name === 'zielkarte' ? { zielkarte_id: 1 } : {});
    assert.equal(m.fehler, true, name);
    assert.match(m.text, /vertraulich/, name);
  }
  // mit Recht „vertraulich“ geht es
  assert.equal((await voll.api('GET', '/api/zielkarten')).status, 200);
});

test('Anlegen nur für Mitarbeiter, doppelte Karte 409, getrennt je Benutzer', async () => {
  martina = (await jan.api('POST', '/api/personen', { name: 'Martina Muster', beziehung: 'mitarbeiter' })).daten.id;
  const max = (await jan.api('POST', '/api/personen', { name: 'Max Kollege', beziehung: 'kollege' })).daten.id;
  const nein = await jan.api('POST', '/api/zielkarten', { person_id: max, jahr: 2027 });
  assert.equal(nein.status, 400);
  assert.match(nein.daten.fehler, /nur für Mitarbeiter/);

  const r = await jan.api('POST', '/api/zielkarten', { person_id: martina, jahr: 2027, funktion: 'Abteilungsleitung', bibliothek: [0, 1] });
  assert.equal(r.status, 201, JSON.stringify(r.daten));
  const d: ZielkarteDetail = r.daten;
  karte = d.karte.id;
  assert.equal(d.karte.status, 'entwurf');
  assert.equal(d.karte.zeitraum_von, '2027-01-01');
  assert.equal(d.karte.zeitraum_bis, '2027-12-31');
  assert.equal(d.karte.funktion, 'Abteilungsleitung');
  assert.equal(d.person.name, 'Martina Muster');
  assert.equal(d.ziele.length, 2);
  assert.deepEqual([d.ziele[0].nr, d.ziele[0].zieltyp, d.ziele[0].zielwert, d.ziele[0].einheit], [1, 'menge', 20, 'Punkte']);
  assert.equal(d.ziele[1].zieltyp, 'stufe');
  assert.equal(d.ziele[1].stichtag, '2027-12-31');
  [ziel1, ziel2] = d.ziele.map((z) => z.id);

  const doppelt = await jan.api('POST', '/api/zielkarten', { person_id: martina, jahr: 2027 });
  assert.equal(doppelt.status, 409);
  assert.match(doppelt.daten.fehler, /schon eine Zielkarte/);

  // verschlüsselt in der Datenbank
  const roh = db.prepare('SELECT inhalt FROM zielkarten WHERE id = ?').get(karte) as { inhalt: string };
  assert.match(roh.inhalt, /^v1:/);
  assert.ok(!roh.inhalt.includes('Abteilungsleitung'));
  assert.match((db.prepare('SELECT inhalt FROM ziele WHERE id = ?').get(ziel1) as { inhalt: string }).inhalt, /^v1:/);

  // Anna sieht nichts von Jan und hat eigene Karten
  assert.deepEqual((await anna.api('GET', '/api/zielkarten')).daten.karten, []);
  assert.equal((await anna.api('GET', `/api/zielkarten/${karte}`)).status, 404);
  assert.equal((await anna.api('PATCH', `/api/ziele/${ziel1}`, { kommentar: 'fremd' })).status, 404);
  assert.equal((await anna.api('POST', '/api/zielkarten', { person_id: martina })).status, 404);
  const annasPerson = (await anna.api('POST', '/api/personen', { name: 'Max Team', beziehung: 'mitarbeiter' })).daten.id;
  assert.equal((await anna.api('POST', '/api/zielkarten', { person_id: annasPerson, jahr: 2027 })).status, 201);
  assert.equal((await anna.api('GET', '/api/zielkarten')).daten.karten.length, 1);
  assert.equal((await jan.api('GET', '/api/zielkarten')).daten.karten.length, 1);
});

test('Prüfung der Ziel-Felder', async () => {
  const fall = async (body: Record<string, unknown>, muster: RegExp) => {
    const r = await jan.api('PATCH', `/api/ziele/${ziel1}`, body);
    assert.equal(r.status, 400, JSON.stringify(body));
    assert.match(r.daten.fehler, muster);
  };
  await fall({ gewicht: 1.5 }, /Gewicht/);
  await fall({ zielwert: 0 }, /größer als 0/);
  await fall({ stichtag: '31.12.2027' }, /YYYY-MM-DD/);
  await fall({ zieltyp: 'irgendwas' }, /menge oder stufe/);
  await fall({ ziel: 'x'.repeat(2001) }, /zu lang/);
  const stufe = await jan.api('PATCH', `/api/ziele/${ziel2}`, { zielwert: 5 });
  assert.equal(stufe.status, 400);
  assert.match(stufe.daten.fehler, /nur bei Mengenzielen/);
  // Nummer schon vergeben
  assert.equal((await jan.api('PATCH', `/api/ziele/${ziel1}`, { nr: 2 })).status, 409);
  // neues Ziel bekommt die nächste freie Nummer
  const neu = await jan.api('POST', `/api/zielkarten/${karte}/ziele`, { ziel: 'Testziel', zieltyp: 'stufe', gewicht: 0 });
  assert.equal(neu.status, 201);
  assert.equal(neu.daten.nr, 3);
  assert.equal((await jan.api('DELETE', `/api/ziele/${neu.daten.id}`)).status, 200, 'im Entwurf ohne Grund');
});

test('Vereinbaren erst bei 100 %, Zielanpassung mit Grund im Verlauf', async () => {
  await jan.api('PATCH', `/api/ziele/${ziel1}`, { gewicht: 0.5 });
  await jan.api('PATCH', `/api/ziele/${ziel2}`, { gewicht: 0.4 });
  const nein = await jan.api('POST', `/api/zielkarten/${karte}/vereinbaren`);
  assert.equal(nein.status, 400);
  assert.equal(nein.daten.fehler, 'Vereinbaren geht erst, wenn die Gewichte genau 100 % ergeben (jetzt 90 %).');
  await jan.api('PATCH', `/api/ziele/${ziel2}`, { gewicht: 0.5 });
  const ja = await jan.api('POST', `/api/zielkarten/${karte}/vereinbaren`);
  assert.equal(ja.status, 200, JSON.stringify(ja.daten));
  assert.equal(ja.daten.karte.status, 'vereinbart');
  assert.equal(ja.daten.karte.vereinbart_am, heute());
  assert.equal(ja.daten.verlauf[0].anlass, 'zielvereinbarung');
  assert.equal((await jan.api('POST', `/api/zielkarten/${karte}/vereinbaren`)).status, 409);

  // Änderung an einem vereinbarten Feld nur mit Grund
  const ohneGrund = await jan.api('PATCH', `/api/ziele/${ziel1}`, { zielwert: 25 });
  assert.equal(ohneGrund.status, 400);
  assert.match(ohneGrund.daten.fehler, /Grund/);
  const mitGrund = await jan.api('PATCH', `/api/ziele/${ziel1}`, { zielwert: 25, gewicht: 0.5, grund: 'Mehr Kapazität im Team' });
  assert.equal(mitGrund.status, 200);
  assert.equal(mitGrund.daten.zielwert, 25);
  let d = await detail();
  const anpassung = d.verlauf.find((v) => v.anlass === 'zielanpassung')!;
  assert.equal(anpassung.ziel_id, ziel1);
  assert.deepEqual(anpassung.aenderung, [{ feld: 'zielwert', alt: 20, neu: 25, grund: 'Mehr Kapazität im Team' }], 'unveränderte Felder (gewicht) zählen nicht');
  assert.match(anpassung.stand, /Zielwert 20 → 25/);
  assert.equal(anpassung.erstellt_von, 'Jan');

  // Kommentar und Ist manuell ohne Grund, ohne Verlaufseintrag
  const vorher = d.verlauf.length;
  assert.equal((await jan.api('PATCH', `/api/ziele/${ziel1}`, { kommentar: 'Fachartikel angefragt' })).status, 200);
  d = await detail();
  assert.equal(d.verlauf.length, vorher);

  // neues Ziel und Löschen nach der Vereinbarung nur mit Grund
  assert.equal((await jan.api('POST', `/api/zielkarten/${karte}/ziele`, { ziel: 'Zusatz', gewicht: 0 })).status, 400);
  const zusatz = await jan.api('POST', `/api/zielkarten/${karte}/ziele`, { ziel: 'Zusatz', zieltyp: 'stufe', gewicht: 0, grund: 'Neues Thema' });
  assert.equal(zusatz.status, 201);
  assert.equal((await jan.api('DELETE', `/api/ziele/${zusatz.daten.id}`)).status, 400);
  assert.equal((await jan.api('DELETE', `/api/ziele/${zusatz.daten.id}?grund=${encodeURIComponent('doch nicht')}`)).status, 200);
  d = await detail();
  assert.equal(d.ziele.length, 2);
  assert.equal(d.verlauf.filter((v) => v.anlass === 'zielanpassung').length, 3);
});

let kiNachweis = 0;

test('Nachweise: unbestätigt und KI zählen nicht, nach dem Bestätigen sofort', async () => {
  const n = await jan.api('POST', `/api/ziele/${ziel1}/nachweise`, { datum: '2027-03-18', art: 'Blogbeitrag', titel: 'Die ersten 24 Stunden', fundstelle: 'Blog' });
  assert.equal(n.status, 201, JSON.stringify(n.daten));
  assert.equal(n.daten.wert, 3, 'Punkte aus dem Katalog');
  assert.equal(n.daten.herkunft, 'fakt_eigen');
  assert.equal(n.daten.bestaetigt, null);
  assert.equal(n.daten.erfasst_von, 'Jan');
  let d = await detail();
  assert.equal(d.ergebnis.ziele[0].ist, 0);
  assert.equal(d.ergebnis.unbestaetigt, 1);

  const b = await jan.api('POST', `/api/nachweise/${n.daten.id}/bestaetigen`);
  assert.equal(b.status, 200);
  assert.equal(b.daten.bestaetigt, true);
  assert.equal(b.daten.bestaetigt_von, 'Jan');
  d = await detail();
  assert.equal(d.ergebnis.ziele[0].ist, 3);
  assert.equal(d.ergebnis.unbestaetigt, 0);

  // MCP: immer KI-Vorschlag und unbestätigt
  const m = await werkzeug(voll, 'nachweis_erfassen', { ziel_id: ziel1, datum: '2027-07-08', art: 'Fachartikel extern', titel: 'Artikel im Fachmagazin' });
  assert.equal(m.fehler, false, m.text);
  assert.equal(m.daten.erfasst.herkunft, 'ki_vorschlag');
  assert.equal(m.daten.erfasst.bestaetigt, null);
  assert.equal(m.daten.erfasst.erfasst_von, 'KI-Assistent (Alles)');
  kiNachweis = m.daten.erfasst.id;
  d = await detail();
  assert.equal(d.ergebnis.ziele[0].ist, 3, 'KI-Vorschlag zählt nicht');

  // bestätigen über MCP nur mit ausdruecklich_bestaetigt: true
  const ohneJa = await werkzeug(voll, 'nachweis_bestaetigen', { nachweis_id: kiNachweis });
  assert.equal(ohneJa.fehler, true);
  assert.match(ohneJa.text, /ausdr/);
  assert.equal((await werkzeug(voll, 'nachweis_bestaetigen', { nachweis_id: kiNachweis, ausdruecklich_bestaetigt: false })).fehler, true);
  assert.equal((await voll.api('POST', `/api/nachweise/${kiNachweis}/bestaetigen`, {})).status, 400, 'REST-Token ohne ausdruecklich');
  d = await detail();
  assert.equal(d.ergebnis.ziele[0].ist, 3);
  const ja = await werkzeug(voll, 'nachweis_bestaetigen', { nachweis_id: kiNachweis, ausdruecklich_bestaetigt: true });
  assert.equal(ja.fehler, false, ja.text);
  assert.equal(ja.daten.bestaetigt.herkunft, 'ki_vorschlag', 'Herkunft bleibt');
  assert.equal(ja.daten.bestaetigt.bestaetigt_von, 'jan über Alles');
  d = await detail();
  assert.equal(d.ergebnis.ziele[0].ist, 8, 'nach dem Bestätigen sofort');

  // eigene Erfassung nur auf ausdrückliche Angabe
  const eigen = await werkzeug(voll, 'nachweis_erfassen', { ziel_id: ziel1, art: 'Wert (manuell)', wert: 2, titel: 'Sonstiges', eigene_erfassung: true });
  assert.equal(eigen.daten.erfasst.herkunft, 'fakt_eigen');
  assert.equal(eigen.daten.erfasst.bestaetigt, null);

  // Wert (manuell) braucht einen Wert, unbekannte Art auch
  assert.equal((await jan.api('POST', `/api/ziele/${ziel1}/nachweise`, { art: 'Wert (manuell)', titel: 'x' })).status, 400);
  assert.equal((await jan.api('POST', `/api/ziele/${ziel1}/nachweise`, { art: 'Unbekannt', titel: 'x' })).status, 400);
  // bestätigen beim Erfassen nur in der Oberfläche
  assert.equal((await voll.api('POST', `/api/ziele/${ziel1}/nachweise`, { art: 'Blogbeitrag', titel: 'x', bestaetigen: true })).status, 403);
  const sofort = await jan.api('POST', `/api/ziele/${ziel1}/nachweise`, { art: 'Wert (manuell)', wert: 1, titel: 'sofort', bestaetigen: true });
  assert.equal(sofort.daten.bestaetigt, true);

  // ablehnen mit Grund: zählt nicht
  assert.equal((await jan.api('POST', `/api/nachweise/${eigen.daten.erfasst.id}/ablehnen`, {})).status, 400);
  const ab = await jan.api('POST', `/api/nachweise/${eigen.daten.erfasst.id}/ablehnen`, { grund: 'Kein Fachbezug' });
  assert.equal(ab.daten.bestaetigt, false);
  assert.equal(ab.daten.ablehnungsgrund, 'Kein Fachbezug');
  d = await detail();
  assert.equal(d.ergebnis.ziele[0].ist, 9);
  // über Token nur offene Nachweise löschen
  assert.equal((await voll.api('DELETE', `/api/nachweise/${sofort.daten.id}`)).status, 403);
});

test('Über MCP und Token keine Stufe und kein Abschluss', async () => {
  const m = await werkzeug(voll, 'ziel_aendern', { ziel_id: ziel2, bewertete_stufe: 'erfuellt' });
  assert.equal(m.fehler, true);
  assert.match(m.text, /Oberfläche/);
  assert.equal((await voll.api('PATCH', `/api/ziele/${ziel2}`, { bewertete_stufe: 'erfuellt' })).status, 403);
  assert.equal((await voll.api('PATCH', `/api/ziele/${ziel2}`, { einschaetzung: 'gelb' })).status, 403);
  assert.equal((await voll.api('POST', `/api/zielkarten/${karte}/abschliessen`)).status, 403);
  assert.equal((await voll.api('POST', `/api/zielkarten/${karte}/zuruecksetzen`, { grund: 'x' })).status, 403);
  assert.equal((await voll.api('DELETE', `/api/zielkarten/${karte}`)).status, 403);
  const liste = await voll.api('POST', MCP_PFAD, { jsonrpc: '2.0', id: ++rpc, method: 'tools/list' });
  const namen: string[] = liste.daten.result.tools.map((t: { name: string }) => t.name);
  assert.ok(!namen.some((n) => /abschl|stufe|bewert/.test(n)), namen.join(', '));
  // MCP darf Ziele ändern, nach der Vereinbarung mit Grund
  const ohneGrund = await werkzeug(voll, 'ziel_aendern', { ziel_id: ziel2, stichtag: '2027-06-30' });
  assert.equal(ohneGrund.fehler, true);
  const mitGrund = await werkzeug(voll, 'ziel_aendern', { ziel_id: ziel2, stichtag: '2027-06-30', grund: 'Liefertermin vorgezogen' });
  assert.equal(mitGrund.fehler, false, mitGrund.text);
  const d = await detail();
  const v = d.verlauf.find((x) => x.anlass === 'zielanpassung' && x.ziel_id === ziel2)!;
  assert.equal(v.herkunft, 'ki_vorschlag');
  assert.equal(v.erstellt_von, 'KI-Assistent (Alles)');
});

test('Verlauf: als_aufgabe legt eine vertrauliche Aufgabe an; Protokolleinträge nicht löschbar', async () => {
  const r = await jan.api('POST', `/api/zielkarten/${karte}/verlauf`, {
    datum: '2027-04-08',
    anlass: 'quartalsreview',
    ziel_id: ziel1,
    stand: 'Auf Kurs',
    massnahme: 'Fachartikel einreichen',
    wer: 'Martina',
    bis: '2027-05-15',
    als_aufgabe: true,
  });
  assert.equal(r.status, 201, JSON.stringify(r.daten));
  assert.ok(r.daten.aufgabe_id);
  const a = repo.holeAufgabe(kontext(db, haupt, janId), r.daten.aufgabe_id);
  assert.equal(a.titel, 'Fachartikel einreichen');
  assert.equal(a.vertraulich, true);
  assert.deepEqual(a.tags, ['ziel2027']);
  assert.equal(a.person_id, martina);
  assert.equal(a.faellig, '2027-05-15');
  const rolle = repo.rollen(kontext(db, haupt, janId)).find((x) => x.beziehung.includes('mitarbeiter'))?.code;
  if (rolle) assert.equal(a.rolle, rolle);
  assert.equal((await jan.api('POST', `/api/zielkarten/${karte}/verlauf`, { anlass: 'jour_fixe', stand: 'x', als_aufgabe: true })).status, 400, 'ohne Maßnahme');
  assert.equal((await jan.api('POST', `/api/zielkarten/${karte}/verlauf`, { anlass: 'kaffeeklatsch', stand: 'x' })).status, 400);

  // MCP: KI-Vorschlag
  const m = await werkzeug(voll, 'verlauf_eintragen_ziel', { zielkarte_id: karte, anlass: 'jour_fixe', stand: 'Zusammenfassung als Entwurf' });
  assert.equal(m.fehler, false, m.text);
  assert.equal(m.daten.eingetragen.herkunft, 'ki_vorschlag');

  // löschen: nur Sitzung, automatische Einträge nie
  assert.equal((await voll.api('DELETE', `/api/ziel-verlauf/${m.daten.eingetragen.id}`)).status, 403);
  assert.equal((await jan.api('DELETE', `/api/ziel-verlauf/${m.daten.eingetragen.id}`)).status, 200);
  const d = await detail();
  const auto = d.verlauf.find((v) => v.anlass === 'zielvereinbarung')!;
  assert.equal((await jan.api('DELETE', `/api/ziel-verlauf/${auto.id}`)).status, 409);
});

test('Abschluss schreibt das Ergebnis fest, legt einen Personalakte-Eintrag an und sperrt; zurücksetzen mit Grund', async () => {
  assert.equal((await jan.api('PATCH', `/api/ziele/${ziel2}`, { bewertete_stufe: 'erfuellt' })).status, 200, 'Bewerten ohne Grund');
  const vorher = await detail();
  const erwartet = vorher.ergebnis.gesamtzielerreichung; // 9/25 × 0,5 + 1,0 × 0,5 = 0,68
  assert.ok(Math.abs(erwartet - 0.68) < 1e-9, String(erwartet));

  const r = await jan.api('POST', `/api/zielkarten/${karte}/abschliessen`);
  assert.equal(r.status, 200, JSON.stringify(r.daten));
  assert.equal(r.daten.karte.status, 'abgeschlossen');
  assert.equal(r.daten.karte.abgeschlossen_am, heute());
  assert.ok(Math.abs(r.daten.karte.ergebnis_gesamt - erwartet) < 1e-9);
  const abschluss = r.daten.verlauf.find((v: { anlass: string }) => v.anlass === 'jahresabschluss');
  assert.equal(abschluss.datum, heute());
  assert.match(abschluss.stand, /festgeschrieben/);

  const akte = (await jan.api('GET', `/api/personen/${martina}/akte`)).daten;
  assert.equal(akte.length, 1);
  assert.equal(akte[0].art, 'ziel');
  assert.equal(akte[0].status, 'teilweise');
  assert.equal(akte[0].titel, `Zielkarte 2027: ${prozent(erwartet)}`);

  // gesperrt
  assert.equal((await jan.api('PATCH', `/api/ziele/${ziel1}`, { kommentar: 'x' })).status, 409);
  assert.equal((await jan.api('POST', `/api/ziele/${ziel1}/nachweise`, { art: 'Blogbeitrag', titel: 'x' })).status, 409);
  assert.equal((await jan.api('POST', `/api/zielkarten/${karte}/verlauf`, { anlass: 'jour_fixe', stand: 'x' })).status, 409);
  assert.equal((await jan.api('PATCH', `/api/zielkarten/${karte}`, { funktion: 'x' })).status, 409);
  assert.equal((await jan.api('POST', `/api/zielkarten/${karte}/ziele`, { ziel: 'x', grund: 'x' })).status, 409);
  assert.equal((await jan.api('POST', `/api/nachweise/${kiNachweis}/ablehnen`, { grund: 'x' })).status, 409);
  // das festgeschriebene Ergebnis bleibt, auch wenn sich der Katalog später ändert; Lesen geht
  assert.equal((await detail()).karte.ergebnis_gesamt, r.daten.karte.ergebnis_gesamt);

  // zurücksetzen nur mit Grund
  assert.equal((await jan.api('POST', `/api/zielkarten/${karte}/zuruecksetzen`, {})).status, 400);
  const z = await jan.api('POST', `/api/zielkarten/${karte}/zuruecksetzen`, { grund: 'Nachweis vergessen' });
  assert.equal(z.status, 200);
  assert.equal(z.daten.karte.status, 'vereinbart');
  assert.equal(z.daten.karte.ergebnis_gesamt, null);
  assert.ok(
    z.daten.verlauf.some(
      (v: { anlass: string; aenderung: unknown }) =>
        v.anlass === 'zielanpassung' && JSON.stringify(v.aenderung) === JSON.stringify([{ feld: 'status', alt: 'abgeschlossen', neu: 'vereinbart', grund: 'Nachweis vergessen' }]),
    ),
  );
  // erneuter Abschluss aktualisiert denselben Personalakte-Eintrag
  assert.equal((await jan.api('POST', `/api/zielkarten/${karte}/abschliessen`)).status, 200);
  assert.equal((await jan.api('GET', `/api/personen/${martina}/akte`)).daten.length, 1);
  assert.equal((await jan.api('POST', `/api/zielkarten/${karte}/zuruecksetzen`, { grund: 'weiter bearbeiten' })).status, 200);
});

test('Excel: Arbeitsmappe mit vier Blättern, Werte statt Formeln', async () => {
  const d = await detail();
  const r = await jan.roh(`/api/zielkarten/${karte}/excel`);
  assert.equal(r.status, 200);
  assert.match(r.headers.get('content-type') ?? '', /spreadsheetml/);
  assert.match(r.headers.get('content-disposition') ?? '', /Zielkarte_2027_Martina_Muster\.xlsx/);
  const dateien = entpacke(r.daten);
  assert.ok(dateien.has('[Content_Types].xml'));
  assert.ok(dateien.has('xl/workbook.xml'));
  const wb = dateien.get('xl/workbook.xml')!;
  assert.deepEqual([...wb.matchAll(/<sheet name="([^"]+)"/g)].map((m) => m[1]), ['Zielkarte', 'Nachweise', 'Verlauf', 'Punktekatalog']);
  for (let i = 1; i <= 4; i++) assert.ok(dateien.has(`xl/worksheets/sheet${i}.xml`), `Blatt ${i}`);
  const blatt = dateien.get('xl/worksheets/sheet1.xml')!;
  assert.ok(!/<f>/.test(blatt), 'keine Formeln');
  const zelle = (xml: string, ref: string) => {
    const m = new RegExp(`<c r="${ref}"[^>]*>(?:<v>([^<]*)</v>|<is><t[^>]*>([^<]*)</t></is>)</c>`).exec(xml);
    return m ? (m[1] ?? m[2]) : undefined;
  };
  assert.equal(zelle(blatt, 'A1'), 'Zielkarte 2027');
  assert.equal(zelle(blatt, 'B4'), 'Martina Muster');
  assert.equal(zelle(blatt, 'B5'), 'Abteilungsleitung');
  assert.equal(Number(zelle(blatt, 'B8')), excelDatum('2027-01-01'));
  assert.equal(Number(zelle(blatt, 'B11')), excelDatum(d.karte.vereinbart_am!));
  assert.equal(zelle(blatt, 'J4'), 'Summe Gewichte');
  assert.equal(Number(zelle(blatt, 'M4')), 1);
  assert.ok(Math.abs(Number(zelle(blatt, 'M7')) - d.ergebnis.gesamtzielerreichung) < 1e-12);
  assert.equal(zelle(blatt, 'M8'), `${d.ergebnis.ampel_zaehlung.gruen} / ${d.ergebnis.ampel_zaehlung.gelb} / ${d.ergebnis.ampel_zaehlung.rot}`);
  // Zieltabelle: Kopf in Zeile 14, Ziel 1 in Zeile 15, Zeilen für alle 8 Nummern
  assert.equal(zelle(blatt, 'C14'), 'Ziel');
  assert.equal(zelle(blatt, 'C15'), d.ziele[0].ziel);
  assert.equal(Number(zelle(blatt, 'F15')), 25);
  assert.equal(zelle(blatt, 'G15'), 'Punkte');
  assert.equal(Number(zelle(blatt, 'I15')), 0.5);
  assert.equal(Number(zelle(blatt, 'N15')), 9, 'Ist aus bestätigten Nachweisen');
  assert.equal(Number(zelle(blatt, 'P15')), d.ergebnis.ziele[0].ist);
  assert.ok(Math.abs(Number(zelle(blatt, 'S15')) - d.ergebnis.ziele[0].zielerreichung!) < 1e-12);
  assert.ok(Math.abs(Number(zelle(blatt, 'T15')) - d.ergebnis.ziele[0].gewichtet!) < 1e-12);
  assert.equal(zelle(blatt, 'Q16'), 'erfüllt (100 %)');
  assert.equal(zelle(blatt, 'U16'), 'grün');
  assert.equal(zelle(blatt, 'A22'), '8');
  // Prozentformat
  assert.match(dateien.get('xl/styles.xml')!, /formatCode="0\.0%"/);
  assert.match(dateien.get('xl/worksheets/sheet2.xml')!, /Die ersten 24 Stunden/);
  assert.match(dateien.get('xl/worksheets/sheet3.xml')!, /Fachartikel einreichen/);
  assert.match(dateien.get('xl/worksheets/sheet4.xml')!, /Blogbeitrag/);
  // ohne Recht kein Export
  assert.equal((await ohne.roh(`/api/zielkarten/${karte}/excel`)).status, 403);
});

test('Sicherung im Rundlauf: Zielkarten mit neuen Ids, Bezüge stimmen', async () => {
  const k = kontext(db, haupt, janId);
  const vorher = await detail();
  const annaKarte = (await anna.api('GET', '/api/zielkarten')).daten.karten[0].karte.id;
  const ohneIds = (d: ZielkarteDetail) => {
    const nr = new Map(d.ziele.map((z) => [z.id, z.nr]));
    return {
      karte: { ...d.karte, id: 0, person_id: 0 },
      ziele: d.ziele.map((z) => ({ ...z, id: 0, zielkarte_id: 0 })),
      nachweise: d.nachweise.map((n) => ({ ...n, id: 0, ziel_id: nr.get(n.ziel_id) })),
      verlauf: d.verlauf.map((v) => ({
        ...v,
        id: 0,
        zielkarte_id: 0,
        ziel_id: v.ziel_id === null ? null : nr.get(v.ziel_id),
        aufgabe_id: v.aufgabe_id === null ? null : repo.holeAufgabe(k, v.aufgabe_id).titel,
      })),
      ergebnis: { ...d.ergebnis, ziele: d.ergebnis.ziele.map((e) => ({ ...e, ziel_id: 0 })) },
    };
  };
  const erwartet = ohneIds(vorher);
  const s = erstelleSicherung(k, 'jan');
  spieleSicherungEin(k, s);
  const liste = (await jan.api('GET', '/api/zielkarten')).daten.karten;
  assert.equal(liste.length, 1);
  const neuId = liste[0].karte.id;
  assert.notEqual(neuId, karte);
  assert.ok(neuId > annaKarte);
  const nachher = await detail(neuId);
  assert.equal(nachher.person.name, 'Martina Muster');
  assert.notEqual(nachher.person.id, martina);
  assert.ok(nachher.verlauf.some((v) => v.aufgabe_id !== null), 'Verknüpfung zur Aufgabe bleibt');
  assert.deepEqual(ohneIds(nachher), erwartet);
  // Annas Karte ist unberührt
  assert.equal((await anna.api('GET', `/api/zielkarten/${annaKarte}`)).status, 200);
  karte = neuId;
  martina = nachher.person.id;
  [ziel1, ziel2] = nachher.ziele.map((z) => z.id);
});

test('Stammdaten: Standard, Pflege nur durch Admins', async () => {
  const g = await jan.api('GET', '/api/zielkarten-stammdaten');
  assert.equal(g.status, 200);
  assert.deepEqual(g.daten, STANDARD_STAMMDATEN);
  const neu = { ...STANDARD_STAMMDATEN, punktekatalog: [...STANDARD_STAMMDATEN.punktekatalog, { art: 'Podcast', punkte: 2, was_zaehlt: 'Eigene Folge' }] };
  assert.equal((await anna.api('PUT', '/api/zielkarten-stammdaten', neu)).status, 403, 'kein Admin');
  assert.equal((await voll.api('PUT', '/api/zielkarten-stammdaten', neu)).status, 403, 'nie mit Token');
  const falsch = await jan.api('PUT', '/api/zielkarten-stammdaten', { ...neu, punktekatalog: [{ art: 'X', punkte: -1, was_zaehlt: '' }] });
  assert.equal(falsch.status, 400);
  assert.match(falsch.daten.fehler, /Punkte/);
  const p = await jan.api('PUT', '/api/zielkarten-stammdaten', { ...neu, _hinweis: 'wird ignoriert' });
  assert.equal(p.status, 200, JSON.stringify(p.daten));
  assert.deepEqual(p.daten, neu);
  assert.deepEqual((await anna.api('GET', '/api/zielkarten-stammdaten')).daten, neu, 'global für alle');
  const bib = await werkzeug(voll, 'zielbibliothek', { suche: 'zertifizierung' });
  assert.equal(bib.daten.zielbibliothek.length, 1);
  assert.equal(bib.daten.zielbibliothek[0].index, 3);
  assert.ok(bib.daten.punktekatalog.some((x: { art: string }) => x.art === 'Podcast'));
  // Punkte aus dem neuen Katalog werden beim Anlegen festgeschrieben
  const n = await jan.api('POST', `/api/ziele/${ziel1}/nachweise`, { art: 'Podcast', titel: 'Folge 1' });
  assert.equal(n.daten.wert, 2);
});

test('Beispielkarte der Übergabe über REST: 3 / 2 / 1, 58,9 % bisher, 44,2 % gesamt', async () => {
  const person = (await jan.api('POST', '/api/personen', { name: 'Max Beispiel', beziehung: 'mitarbeiter' })).daten.id;
  const k = await jan.api('POST', '/api/zielkarten', { person_id: person, jahr: 2027, funktion: 'Abteilungsleitung', fuehrungskraft: 'Bereichsleitung' });
  assert.equal(k.status, 201);
  const kid = k.daten.karte.id;
  const ziele = [
    { ziel: 'Sichtbarkeit durch Veröffentlichungen', zieltyp: 'menge', zielwert: 20, einheit: 'Punkte', stichtag: '2027-12-31', gewicht: 0.15 },
    { ziel: 'Playbook bereitstellen', zieltyp: 'stufe', stichtag: '2027-06-30', gewicht: 0.2, stufe_100: 'Bis 30.06.' },
    { ziel: 'Auftragseingang', zieltyp: 'menge', zielwert: 600, einheit: 'T€', stichtag: '2027-12-31', gewicht: 0.25 },
    { ziel: 'Zertifizierungen im Team', zieltyp: 'menge', zielwert: 4, stichtag: '2027-12-31', gewicht: 0.15 },
    { ziel: 'Triage im Pilotbetrieb', zieltyp: 'stufe', stichtag: '2027-09-30', gewicht: 0.15 },
    { ziel: 'Kundenfeedback', zieltyp: 'stufe', stichtag: '2027-12-31', gewicht: 0.1 },
  ];
  const ids: number[] = [];
  for (const z of ziele) {
    const r = await jan.api('POST', `/api/zielkarten/${kid}/ziele`, z);
    assert.equal(r.status, 201, JSON.stringify(r.daten));
    ids.push(r.daten.id);
  }
  assert.equal((await jan.api('POST', `/api/zielkarten/${kid}/vereinbaren`)).status, 200);
  // Bewertung und Einschätzungen (nur Oberfläche)
  await jan.api('PATCH', `/api/ziele/${ids[1]}`, { bewertete_stufe: 'erfuellt' });
  await jan.api('PATCH', `/api/ziele/${ids[4]}`, { einschaetzung: 'gelb' });
  await jan.api('PATCH', `/api/ziele/${ids[5]}`, { einschaetzung: 'gruen' });
  const nachweise: [number, string, number | null][] = [
    [0, 'Social-Media-Beitrag', null],
    [0, 'Blogbeitrag', null],
    [0, 'Vortrag Kundenevent / Meetup', null],
    [0, 'Vortrag Konferenz / Messe', null],
    [2, 'Wert (manuell)', 180],
    [2, 'Wert (manuell)', 95],
    [3, 'Wert (manuell)', 1],
  ];
  for (const [i, art, wert] of nachweise) {
    const r = await jan.api('POST', `/api/ziele/${ids[i]}/nachweise`, { datum: '2027-04-01', art, titel: 'Beleg', ...(wert !== null ? { wert } : {}), bestaetigen: true });
    assert.equal(r.status, 201, JSON.stringify(r.daten));
  }
  // KI-Vorschlag über MCP: zählt nicht
  assert.equal((await werkzeug(voll, 'nachweis_erfassen', { ziel_id: ids[0], datum: '2027-07-08', art: 'Social-Media-Beitrag', titel: 'Vorschlag' })).fehler, false);

  const pruefe = (d: ZielkarteDetail) => {
    assert.deepEqual(d.ergebnis.ampel_zaehlung, { gruen: 3, gelb: 2, rot: 1 });
    assert.equal(prozent(d.ergebnis.zielerreichung_bewertet), '58,9 %');
    assert.equal(prozent(d.ergebnis.gesamtzielerreichung), '44,2 %');
    assert.deepEqual(
      d.ergebnis.ziele.map((e) => e.ampel),
      ['gruen', 'gruen', 'gelb', 'rot', 'gelb', 'gruen'],
    );
    assert.deepEqual(
      d.ergebnis.ziele.map((e) => e.ist),
      [12, null, 275, 1, null, null],
    );
    assert.equal(d.ergebnis.unbestaetigt, 1);
  };
  pruefe(await detail(kid, '2027-07-15'));
  // Stand per an der Karte: gleiche Werte ohne Parameter, auch in der Übersicht
  assert.equal((await jan.api('PATCH', `/api/zielkarten/${kid}`, { stand_per: '2027-07-15' })).status, 200);
  pruefe(await detail(kid));
  const u = (await jan.api('GET', '/api/zielkarten?jahr=2027&status=vereinbart')).daten;
  const zeile = u.karten.find((x: { karte: { id: number } }) => x.karte.id === kid);
  assert.deepEqual(zeile.ergebnis.ampel_zaehlung, { gruen: 3, gelb: 2, rot: 1 });
  assert.equal(zeile.ziele.length, 6);
  // MCP liest dieselben Werte
  const m = await werkzeug(voll, 'zielkarte', { zielkarte_id: kid });
  assert.equal(m.fehler, false, m.text);
  assert.equal(m.daten.summen.bisher_bewertet, '58,9 %');
  assert.equal(m.daten.summen.gesamt, '44,2 %');
  assert.equal(m.daten.offene_nachweise.length, 1);
  const ue = await werkzeug(voll, 'zielkarten_uebersicht', { jahr: 2027 });
  assert.equal(ue.fehler, false, ue.text);
  assert.ok(ue.daten.personen.some((p: { person: string; ampel: string }) => p.person === 'Max Beispiel' && p.ampel === '3 grün / 2 gelb / 1 rot'));
});

test('MCP: Zielkarte anlegen mit Bibliothek, Ziel ändern ohne Grund im Entwurf', async () => {
  const person = (await jan.api('POST', '/api/personen', { name: 'Martina Zwei', beziehung: 'mitarbeiter' })).daten.id;
  const a = await werkzeug(voll, 'zielkarte_anlegen', { person, jahr: 2028, bibliothek: [1, 3] });
  assert.equal(a.fehler, false, a.text);
  assert.equal(a.daten.angelegt.ziele.length, 2);
  const zid = a.daten.angelegt.ziele[0].id;
  const g = await werkzeug(voll, 'ziel_aendern', { ziel_id: zid, gewicht: 0.6 });
  assert.equal(g.fehler, false, g.text);
  assert.equal(g.daten.geaendert.gewicht, 0.6);
  const neu = await werkzeug(voll, 'ziel_aendern', { zielkarte_id: a.daten.angelegt.id, bibliothek: 0, gewicht: 0.4 });
  assert.equal(neu.fehler, false, neu.text);
  assert.equal(neu.daten.angelegt.nr, 3);
  const weg = await werkzeug(voll, 'ziel_aendern', { ziel_id: neu.daten.angelegt.id, loeschen: true });
  assert.equal(weg.fehler, false, weg.text);
  const nichtMitarbeiter = (await jan.api('POST', '/api/personen', { name: 'Max Kunde', beziehung: 'kunde' })).daten.id;
  assert.equal((await werkzeug(voll, 'zielkarte_anlegen', { person: nichtMitarbeiter })).fehler, true);
});

// ---------- Zip lesen (für den Excel-Test) ----------

function entpacke(buf: Buffer): Map<string, string> {
  const m = new Map<string, string>();
  let i = 0;
  while (i + 30 <= buf.length && buf.readUInt32LE(i) === 0x04034b50) {
    const methode = buf.readUInt16LE(i + 8);
    const groesse = buf.readUInt32LE(i + 18);
    const nl = buf.readUInt16LE(i + 26);
    const xl = buf.readUInt16LE(i + 28);
    const name = buf.subarray(i + 30, i + 30 + nl).toString('utf8');
    const start = i + 30 + nl + xl;
    const daten = buf.subarray(start, start + groesse);
    m.set(name, (methode === 8 ? inflateRawSync(daten) : daten).toString('utf8'));
    i = start + groesse;
  }
  return m;
}
