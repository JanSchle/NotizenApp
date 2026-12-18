// Suche über alles (GET /api/suche, MCP alles_suchen): Treffer in Entscheidungen, Vorhaben,
// Gesprächsprotokollen und Personalakte, alle Wörter, Akzente und Groß-/Kleinschreibung, Trennung je
// Benutzer, Vorhaben nur für Mitglieder, Vertrauliches (Auge zu, Token ohne Recht) nur als Anzahl,
// ausgeschaltete Funktionen, Höchstzahl der Treffer, Ausschnitt und Markieren. Nur erfundene Namen.

import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { createServer, type Server } from 'node:http';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { randomBytes } from 'node:crypto';
import { oeffneDb, type DB } from '../server/db.ts';
import { kontext, legeBenutzerAn } from '../server/auth.ts';
import { erstelleApp } from '../server/app.ts';
import { legeTokenAn } from '../server/tokens.ts';
import { MCP_PFAD } from '../server/mcp.ts';
import * as repo from '../server/repo.ts';
import { heute, plusTage } from '../shared/dates.ts';
import { ausschnitt, markiere, normal, passtAlle, suchWoerter } from '../shared/suche.ts';

let server: Server;
let db: DB;
let basis = '';
const dir = mkdtempSync(join(tmpdir(), 'aufgaben-suche-'));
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
let janId = 0;
let annaId = 0;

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

const suche = async (c: Client, q: string, extra = '') => {
  const r = await c.api('GET', `/api/suche?q=${encodeURIComponent(q)}${extra}`);
  assert.equal(r.status, 200, JSON.stringify(r.daten));
  return r.daten;
};

let martina = 0;
let vid = 0;
let entscheidung = 0;
let geheim = 0;
let gespraech = 0;
let akte = 0;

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

  // Daten von Jan: in jedem Bereich etwas mit „Kranich“
  martina = (await jan.api('POST', '/api/personen', { name: 'Martina Muster', beziehung: 'mitarbeiter' })).daten.id;
  const chef = (await jan.api('POST', '/api/personen', { name: 'Max Muster', beziehung: 'chef' })).daten.id;
  const e = await jan.api('POST', '/api/entscheidungen', {
    text: 'Projekt Kranich startet im Frühjahr',
    begruendung: 'Verfügbarkeit der Prüfer ist dann gesichert',
    beteiligte: ['Martina Muster'],
    person_id: chef,
  });
  assert.equal(e.status, 201, JSON.stringify(e.daten));
  entscheidung = e.daten.id;
  // Entscheidung aus einer vertraulichen Aufgabe
  const thema = repo.erstelleAufgabe(kontext(db, haupt, janId), { titel: 'Umbau Team Nord', rolle: 'C', art: 'thema', vertraulich: true, personen: [chef] });
  geheim = (await jan.api('POST', '/api/entscheidungen', { text: 'Kranich-Team wird geteilt', aufgabe_id: thema.id, person_id: chef })).daten.id;

  const v = await jan.api('POST', '/api/vorhaben', { name: 'Vorhaben Kranich', ziel: 'Neues Rechenzentrum bis Sommer', von: heute(), bis: plusTage(heute(), 90) });
  assert.equal(v.status, 201, JSON.stringify(v.daten));
  vid = v.daten.id;
  const ms = await jan.api('POST', `/api/vorhaben/${vid}/meilensteine`, { titel: 'Abnahme Klimatechnik', datum: plusTage(heute(), 30) });
  assert.equal(ms.status, 201, JSON.stringify(ms.daten));
  const va = await jan.api('POST', `/api/vorhaben/${vid}/aufgaben`, { titel: 'Angebote Stromversorgung einholen', notiz: 'mindestens drei Anbieter' });
  assert.equal(va.status, 201, JSON.stringify(va.daten));
  const vl = await jan.api('POST', `/api/vorhaben/${vid}/verlauf`, { art: 'entscheidung', text: 'Standort Süd gewählt', begruendung: 'kürzere Leitungswege' });
  assert.equal(vl.status, 201, JSON.stringify(vl.daten));

  const g = await jan.api('POST', '/api/gespraeche', {
    person_id: martina,
    protokoll: {
      titel: '1:1 Martina',
      teilnehmer: ['Martina Muster', 'Jan'],
      besprochen: [{ titel: 'Zertifikatsschulung', notiz: 'Kranich-Schulung im März buchen' }],
      vertagt: [],
      stand: [],
      neu: [],
      notizen: 'Urlaubsplanung angesprochen',
    },
  });
  assert.equal(g.status, 201, JSON.stringify(g.daten));
  gespraech = g.daten.id;

  const a = await jan.api('POST', `/api/personen/${martina}/akte`, { art: 'feedback', titel: 'Starke Moderation', text: 'Moderierte den Kranich-Workshop souverän' });
  assert.equal(a.status, 201, JSON.stringify(a.daten));
  akte = a.daten.id;
});

after(() => {
  server.close();
  db.close();
  rmSync(dir, { recursive: true, force: true });
});

test('Treffer in allen Bereichen mit Titel, Ausschnitt, Datum und Link', async () => {
  const r = await suche(jan, 'kranich');
  assert.deepEqual(Object.keys(r.bereiche).sort(), ['entscheidungen', 'gespraeche', 'personalakte', 'vorhaben']);
  assert.deepEqual(r.aus, []);

  const ent = r.bereiche.entscheidungen;
  assert.equal(ent.anzahl, 2);
  assert.equal(ent.verdeckt, 0);
  const t = ent.treffer.find((x: any) => x.id === entscheidung);
  assert.equal(t.art, 'entscheidung');
  assert.equal(t.titel, 'Projekt Kranich startet im Frühjahr');
  assert.equal(t.link, `/entscheidungen/${entscheidung}`);
  assert.equal(t.datum, heute());
  assert.equal(t.kontext, 'Max Muster');

  const vor = r.bereiche.vorhaben;
  assert.equal(vor.anzahl, 1);
  assert.equal(vor.treffer[0].art, 'vorhaben');
  assert.equal(vor.treffer[0].link, `/vorhaben/${vid}`);

  const ges = r.bereiche.gespraeche;
  assert.equal(ges.anzahl, 1);
  assert.equal(ges.treffer[0].id, gespraech);
  assert.equal(ges.treffer[0].titel, '1:1 Martina');
  assert.equal(ges.treffer[0].link, `/personen/${martina}`);
  assert.match(ges.treffer[0].ausschnitt, /Kranich-Schulung/);

  const ak = r.bereiche.personalakte;
  assert.equal(ak.anzahl, 1);
  assert.equal(ak.treffer[0].id, akte);
  assert.equal(ak.treffer[0].art, 'akte');
  assert.equal(ak.treffer[0].link, `/personen/${martina}`);
  assert.match(ak.treffer[0].kontext, /Martina Muster · Feedback/);
  assert.match(ak.treffer[0].ausschnitt, /Kranich-Workshop/);
});

test('Unterpunkte von Vorhaben: Meilenstein, gemeinsame Aufgabe, Verlauf mit vorhaben_id', async () => {
  const ms = (await suche(jan, 'klimatechnik')).bereiche.vorhaben.treffer;
  assert.equal(ms.length, 1);
  assert.equal(ms[0].art, 'meilenstein');
  assert.equal(ms[0].vorhaben_id, vid);
  assert.equal(ms[0].kontext, 'Vorhaben Kranich');
  assert.equal(ms[0].link, `/vorhaben/${vid}`);
  // der Name des Vorhabens zählt als Kontext mit, allein findet er nur das Vorhaben selbst
  assert.deepEqual(
    (await suche(jan, 'kranich klimatechnik')).bereiche.vorhaben.treffer.map((x: any) => x.art),
    ['meilenstein'],
  );
  const auf = (await suche(jan, 'drei anbieter')).bereiche.vorhaben.treffer;
  assert.equal(auf.length, 1);
  assert.equal(auf[0].art, 'vorhaben_aufgabe');
  assert.equal(auf[0].titel, 'Angebote Stromversorgung einholen');
  assert.match(auf[0].ausschnitt, /drei Anbieter/);
  const verl = (await suche(jan, 'leitungswege')).bereiche.vorhaben.treffer;
  assert.equal(verl.length, 1);
  assert.equal(verl[0].art, 'vorhaben_verlauf');
  assert.equal(verl[0].titel, 'Standort Süd gewählt');
});

test('Alle Wörter müssen vorkommen; Akzente und Groß-/Kleinschreibung egal', async () => {
  const beide = await suche(jan, 'kranich workshop');
  assert.equal(beide.bereiche.personalakte.anzahl, 1);
  assert.equal(beide.bereiche.entscheidungen.anzahl, 0);
  assert.equal(beide.bereiche.gespraeche.anzahl, 0);
  assert.equal(beide.bereiche.vorhaben.anzahl, 0);
  const keins = await suche(jan, 'kranich nirgendwo');
  for (const b of Object.values(keins.bereiche) as any[]) assert.equal(b.anzahl, 0);

  for (const q of ['VERFUGBARKEIT prüfer', 'verfügbarkeit PRUFER', 'Frühjahr', 'FRUHJAHR']) {
    const r = await suche(jan, q);
    assert.equal(r.bereiche.entscheidungen.anzahl, 1, q);
    assert.equal(r.bereiche.entscheidungen.treffer[0].id, entscheidung, q);
  }
  // Ausschnitt aus der Begründung, wenn der Treffer dort steht
  const b = await suche(jan, 'prufer');
  assert.match(b.bereiche.entscheidungen.treffer[0].ausschnitt, /Verfügbarkeit der Prüfer/);
  // Wörter in verschiedenen Feldern (Text und Begründung)
  assert.equal((await suche(jan, 'projekt gesichert')).bereiche.entscheidungen.anzahl, 1);
  // Süd findet „Süd“ auch als „sud“
  assert.equal((await suche(jan, 'standort sud')).bereiche.vorhaben.anzahl, 1);
});

test('Trennung je Benutzer, Vorhaben nur für Mitglieder', async () => {
  let r = await suche(anna, 'kranich');
  for (const b of Object.values(r.bereiche) as any[]) {
    assert.equal(b.anzahl, 0);
    assert.equal(b.verdeckt, 0);
  }
  // Anna wird Mitglied im Vorhaben: dann findet sie es, sonst weiter nichts von Jan
  assert.equal((await anna.api('PATCH', '/api/konto', { empfangen: true })).status, 200);
  const mit = await jan.api('POST', `/api/vorhaben/${vid}/mitglieder`, { user_id: annaId });
  assert.ok(mit.status === 200 || mit.status === 201, JSON.stringify(mit.daten));
  r = await suche(anna, 'kranich');
  assert.equal(r.bereiche.vorhaben.anzahl, 1);
  assert.equal(r.bereiche.entscheidungen.anzahl, 0);
  assert.equal(r.bereiche.gespraeche.anzahl, 0);
  assert.equal(r.bereiche.personalakte.anzahl, 0);
  // Annas eigenes Vorhaben sieht Jan nicht
  assert.equal((await anna.api('POST', '/api/vorhaben', { name: 'Kranich intern bei Anna' })).status, 201);
  assert.equal((await suche(anna, 'kranich intern')).bereiche.vorhaben.anzahl, 1);
  assert.equal((await suche(jan, 'kranich intern')).bereiche.vorhaben.anzahl, 0);
  // Austritt: wieder weg
  assert.equal((await anna.api('DELETE', `/api/vorhaben/${vid}/mitglieder/${annaId}`)).status, 200);
  assert.equal((await suche(anna, 'rechenzentrum')).bereiche.vorhaben.anzahl, 0);
});

test('Vertrauliches: Auge zu in der Sitzung und Token ohne Recht nur als Anzahl', async () => {
  // Sitzung mit Auge zu: Personalakte und Entscheidung aus vertraulicher Aufgabe ausgeblendet, gezählt
  const zu = await suche(jan, 'kranich', '&vertrauliche=0');
  assert.equal(zu.bereiche.personalakte.anzahl, 0);
  assert.equal(zu.bereiche.personalakte.verdeckt, 1);
  assert.deepEqual(zu.bereiche.personalakte.treffer, []);
  assert.equal(zu.bereiche.entscheidungen.anzahl, 1);
  assert.equal(zu.bereiche.entscheidungen.verdeckt, 1);
  assert.ok(!zu.bereiche.entscheidungen.treffer.some((x: any) => x.id === geheim));
  // Protokolle zeigt die Sitzung wie auf der Personenseite
  assert.equal(zu.bereiche.gespraeche.anzahl, 1);
  // ausgeblendet zählt nur, was auch passt
  assert.equal((await suche(jan, 'nirgendwo', '&vertrauliche=0')).bereiche.personalakte.verdeckt, 0);
  // Auge offen: alles
  const auf = await suche(jan, 'kranich', '&vertrauliche=1');
  assert.equal(auf.bereiche.personalakte.anzahl, 1);
  assert.ok(auf.bereiche.entscheidungen.treffer.some((x: any) => x.id === geheim));

  // Token ohne Recht: Personalakte, Protokolle und vertrauliche Entscheidungen werden nicht durchsucht;
  // verdeckt zählt die nicht durchsuchten Einträge (unabhängig vom Suchbegriff, keine Abfrage des Inhalts)
  for (const q of ['kranich', 'nirgendwo']) {
    const o = await suche(ohne, q, '&vertrauliche=1');
    assert.equal(o.bereiche.personalakte.anzahl, 0, q);
    assert.equal(o.bereiche.personalakte.verdeckt, 1, q);
    assert.equal(o.bereiche.gespraeche.anzahl, 0, q);
    assert.equal(o.bereiche.gespraeche.verdeckt, 1, q);
    assert.equal(o.bereiche.entscheidungen.verdeckt, 1, q);
    assert.ok(!JSON.stringify(o).includes('Moderation'));
    assert.ok(!JSON.stringify(o).includes('geteilt'));
  }
  assert.equal((await suche(ohne, 'kranich')).bereiche.entscheidungen.anzahl, 1);
  // Token mit Recht: alles
  const v = await suche(voll, 'kranich');
  assert.equal(v.bereiche.personalakte.anzahl, 1);
  assert.equal(v.bereiche.gespraeche.anzahl, 1);
  assert.equal(v.bereiche.entscheidungen.anzahl, 2);
});

test('Ausgeschaltete Funktionen werden nicht durchsucht; Auswahl der Bereiche; Eingaben prüfen', async () => {
  assert.equal((await jan.api('PUT', '/api/einstellungen/funktionen_aus', { value: '["personalakte","vorhaben"]' })).status, 200);
  let r = await suche(jan, 'kranich');
  assert.deepEqual(Object.keys(r.bereiche).sort(), ['entscheidungen', 'gespraeche']);
  assert.deepEqual(r.aus, ['vorhaben', 'personalakte']);
  const m = await werkzeug(voll, 'alles_suchen', { suche: 'kranich' });
  assert.deepEqual(Object.keys(m.daten.bereiche).sort(), ['entscheidungen', 'gespraeche']);
  assert.deepEqual(m.daten.ausgeschaltet, ['vorhaben', 'personalakte']);
  assert.equal((await jan.api('PUT', '/api/einstellungen/funktionen_aus', { value: null })).status, 200);

  r = await suche(jan, 'kranich', '&bereiche=gespraeche,entscheidungen');
  assert.deepEqual(Object.keys(r.bereiche).sort(), ['entscheidungen', 'gespraeche']);
  assert.deepEqual(r.aus, []);

  assert.equal((await jan.api('GET', '/api/suche?q=k')).status, 400);
  assert.equal((await jan.api('GET', '/api/suche')).status, 400);
  assert.equal((await jan.api('GET', '/api/suche?q=kranich&bereiche=aufgaben')).status, 400);
  assert.equal((await jan.api('GET', `/api/suche?q=${'x'.repeat(201)}`)).status, 400);
});

test('Höchstens 50 Treffer je Bereich, neueste zuerst', async () => {
  for (let i = 0; i < 55; i++) {
    const datum = plusTage('2025-01-01', i);
    const r = await jan.api('POST', '/api/entscheidungen', { text: `Reihe Albatros Nummer ${i}`, datum });
    assert.equal(r.status, 201, JSON.stringify(r.daten));
  }
  const e = (await suche(jan, 'albatros')).bereiche.entscheidungen;
  assert.equal(e.anzahl, 55);
  assert.equal(e.treffer.length, 50);
  assert.equal(e.treffer[0].titel, 'Reihe Albatros Nummer 54');
  for (let i = 1; i < e.treffer.length; i++) assert.ok(e.treffer[i - 1].datum >= e.treffer[i].datum);
});

test('MCP alles_suchen: kompakte Treffer, Vertrauliches nur mit Recht', async () => {
  const v = await werkzeug(voll, 'alles_suchen', { suche: 'Kranich', bereiche: ['personalakte', 'vorhaben'] });
  assert.equal(v.fehler, false, v.text);
  assert.deepEqual(Object.keys(v.daten.bereiche).sort(), ['personalakte', 'vorhaben']);
  const t = v.daten.bereiche.personalakte.treffer[0];
  assert.equal(t.id, akte);
  assert.equal(t.person_id, martina);
  assert.equal(t.link, undefined, 'kompakt ohne Link');
  assert.match(t.ausschnitt, /Kranich-Workshop/);

  const o = await werkzeug(ohne, 'alles_suchen', { suche: 'Kranich' });
  assert.equal(o.fehler, false, o.text);
  assert.equal(o.daten.bereiche.personalakte.anzahl, 0);
  assert.equal(o.daten.bereiche.personalakte.verdeckt, 1);
  assert.ok(!o.text.includes('Moderation'));

  assert.equal((await werkzeug(voll, 'alles_suchen', { suche: 'k' })).fehler, true);
  assert.equal((await werkzeug(voll, 'alles_suchen', { suche: 'kranich', bereiche: ['aufgaben'] })).fehler, true);
});

test('Hilfsfunktionen: normal, alle Wörter, Ausschnitt um den Treffer, Markieren', () => {
  assert.equal(normal('Prüfung ÉTÉ'), 'prufung ete');
  assert.deepEqual(suchWoerter('  Kranich   Süd '), ['kranich', 'sud']);
  assert.ok(passtAlle('Abnahme der Klimatechnik in Süd', ['sud', 'klima']));
  assert.ok(!passtAlle('Abnahme der Klimatechnik', ['sud', 'klima']));

  const lang = `${'Vorlauf '.repeat(40)}hier steht der Kranich mitten im Text ${'Nachlauf '.repeat(40)}`;
  const a = ausschnitt(lang, ['kranich']);
  assert.ok(a.includes('Kranich'));
  assert.ok(a.length <= 170, String(a.length));
  assert.ok(a.startsWith('… ') && a.endsWith(' …'));
  assert.equal(ausschnitt('kurz und gut', ['gut']), 'kurz und gut');

  const teile = markiere('Größe der Prüfer, prufer', ['prufer']);
  assert.deepEqual(
    teile.filter((x) => x.treffer).map((x) => x.text),
    ['Prüfer', 'prufer'],
  );
  assert.equal(teile.map((x) => x.text).join(''), 'Größe der Prüfer, prufer');
  // Zeichen, die normalisiert länger werden, verschieben die Markierung nicht
  const lig = markiere('ﬁnden und Kranich', ['kranich']);
  assert.deepEqual(lig, [
    { text: 'ﬁnden und ', treffer: false },
    { text: 'Kranich', treffer: true },
  ]);
});
