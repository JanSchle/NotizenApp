// Mehrere Personen je Aufgabe, Unteraufgaben und Abhängigkeiten: Datenschicht, Verlauf,
// Trennung der Benutzer, Verdecken vertraulicher Aufgaben, MCP-Werkzeuge, REST, Sicherung
// und die Migration einer Datenbank mit Schema 5.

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
import { entpackeSchluessel, entschluessele, verschluessele } from '../server/crypto.ts';
import { erstelleApp } from '../server/app.ts';
import * as repo from '../server/repo.ts';
import { Fehler, type Kontext } from '../server/repo.ts';
import { agendaMarkdown, exportCsv, exportMarkdown } from '../server/export.ts';
import { mcpVerarbeite } from '../server/mcp.ts';
import { erstelleSicherung, spieleSicherungEin } from '../server/sicherung.ts';
import type { Recht } from '../server/tokens.ts';

const dir = mkdtempSync(join(tmpdir(), 'aufgaben-struktur-'));
const haupt = randomBytes(32);
let db: DB;
let k: Kontext; // Konto max
let fremd: Kontext; // Konto carla
const pid: Record<string, number> = {};

/** Kontext ohne Cache (die Tests nutzen mehrere Datenbanken mit gleichen Benutzer-IDs). */
function kontextVon(d: DB, name: string): Kontext {
  const r = d.prepare('SELECT id, schluessel FROM users WHERE benutzername = ?').get(name) as { id: number; schluessel: string };
  return { db: d, userId: r.id, schluessel: entpackeSchluessel(haupt, r.schluessel, r.id) };
}

/** wie ein API-Token: Quelle mcp, ohne Recht „vertraulich“ verdeckt */
const perToken = (kx: Kontext, mitVertraulich = false): Kontext => ({ ...kx, zugang: { quelle: 'mcp', name: 'Test' }, verdecken: !mitVertraulich });

function wirft(fn: () => unknown, status: number, muster: RegExp) {
  assert.throws(fn, (err: unknown) => err instanceof Fehler && err.status === status && muster.test(err.message));
}

const verlauf = (id: number) => repo.listeEintraege(k, id).map((e) => e.text);

async function werkzeug(kx: Kontext, rechte: Recht[], name: string, args: Record<string, unknown> = {}) {
  const c = { k: { ...kx, zugang: { quelle: 'mcp' as const, name: 'Test' }, verdecken: !rechte.includes('vertraulich') }, rechte, benutzer: 'max' };
  const r = (await mcpVerarbeite({ jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name, arguments: args } }, c)) as any;
  const text: string = r.result.content[0].text;
  let daten: any = text;
  try {
    daten = JSON.parse(text);
  } catch {
    /* Text */
  }
  return { fehler: r.result.isError === true, text, daten };
}

before(() => {
  db = oeffneDb(join(dir, 'haupt'));
  legeBenutzerAn(db, haupt, 'max', null);
  legeBenutzerAn(db, haupt, 'carla', null);
  k = kontextVon(db, 'max');
  fremd = kontextVon(db, 'carla');
  for (const name of ['Martina', 'Max', 'Anna Beispiel', 'Bernd']) pid[name] = repo.erstellePerson(k, { name }).id;
  pid.fremd = repo.erstellePerson(fremd, { name: 'Carlo' }).id;
});

after(() => {
  db.close();
  rmSync(dir, { recursive: true, force: true });
});

test('Mehrere Personen: Liste, Hauptperson synchron, ältere Clients mit nur person_id', () => {
  const { Martina: m, Max: x, 'Anna Beispiel': an, Bernd: b } = pid;
  const a = repo.erstelleAufgabe(k, { titel: 'Jahresplanung', rolle: 'K', personen: [m, x, m] });
  assert.deepEqual(a.personen, [m, x], 'Doppelte fallen weg');
  assert.equal(a.person_id, m);
  // nur person_id: ersetzt die Hauptperson, die übrigen bleiben
  assert.deepEqual(repo.aendereAufgabe(k, a.id, { person_id: an }).personen, [an, x]);
  const ohne = repo.aendereAufgabe(k, a.id, { person_id: null });
  assert.deepEqual(ohne.personen, [x], 'null entfernt nur die Hauptperson');
  assert.equal(ohne.person_id, x);
  // personen hat Vorrang vor person_id
  const beide = repo.aendereAufgabe(k, a.id, { personen: [b, m], person_id: x });
  assert.deepEqual(beide.personen, [b, m]);
  assert.equal(beide.person_id, b);
  const leer = repo.aendereAufgabe(k, a.id, { personen: null as unknown as number[] });
  assert.deepEqual(leer.personen, []);
  assert.equal(leer.person_id, null);
  // Anlegen nur mit person_id (wie bisher)
  const alt = repo.erstelleAufgabe(k, { titel: 'Altes Format', rolle: 'K', person_id: m });
  assert.deepEqual(alt.personen, [m]);
  assert.deepEqual(repo.holeAufgabe(k, alt.id).personen, [m]);
  // Grenzen und Typen
  wirft(() => repo.erstelleAufgabe(k, { titel: 'x', rolle: 'K', personen: Array.from({ length: 21 }, (_, i) => i + 1) }), 400, /Höchstens 20 Personen/);
  wirft(() => repo.erstelleAufgabe(k, { titel: 'x', rolle: 'K', personen: ['Max'] as unknown as number[] }), 400, /Liste von Ids/);
  wirft(() => repo.erstelleAufgabe(k, { titel: 'x', rolle: 'K', personen: [999999] }), 400, /Unbekannte Person 999999/);
  // Themen stehen auf der Agenda jeder Person
  const t = repo.erstelleAufgabe(k, { titel: 'Teamtag planen', rolle: 'K', art: 'thema', personen: [m, b] });
  for (const p of [m, b]) assert.match(agendaMarkdown(k, p), /## Themen\n\n- \[ \] Teamtag planen/);
  assert.ok(!agendaMarkdown(k, x).includes('Teamtag'));
  assert.match(agendaMarkdown(k, b), /@Martina @Bernd/);
  repo.loescheAufgabe(k, t.id);
});

test('Unteraufgaben: Rolle und vertraulich erben, Tiefe und Zyklen', () => {
  const p = repo.erstelleAufgabe(k, { titel: 'Projekt Carlo', rolle: 'S', vertraulich: true });
  const c1 = repo.erstelleAufgabe(k, { titel: 'Teil 1', parent_id: p.id });
  assert.equal(c1.parent_id, p.id);
  assert.equal(c1.rolle, 'S', 'Rolle von der Eltern-Aufgabe');
  assert.equal(c1.vertraulich, true, 'vertraulich von der Eltern-Aufgabe');
  const eigen = repo.erstelleAufgabe(k, { titel: 'Teil 1b', parent_id: p.id, rolle: 'K', vertraulich: false });
  assert.equal(eigen.rolle, 'K');
  assert.equal(eigen.vertraulich, false);
  const c2 = repo.erstelleAufgabe(k, { titel: 'Teil 2', parent_id: c1.id });
  wirft(() => repo.erstelleAufgabe(k, { titel: 'zu tief', parent_id: c2.id }), 400, /Höchstens 3 Ebenen/);
  wirft(() => repo.aendereAufgabe(k, p.id, { parent_id: c2.id }), 400, /Zyklus/);
  wirft(() => repo.aendereAufgabe(k, p.id, { parent_id: p.id }), 400, /sich selbst/);
  wirft(() => repo.erstelleAufgabe(k, { titel: 'x', parent_id: 999999 }), 400, /nicht gefunden/);
  // der Teilbaum zählt beim Umhängen mit
  const x = repo.erstelleAufgabe(k, { titel: 'Oben', rolle: 'K' });
  repo.erstelleAufgabe(k, { titel: 'Unten', parent_id: x.id });
  wirft(() => repo.aendereAufgabe(k, x.id, { parent_id: c1.id }), 400, /Ebenen/);
  assert.equal(repo.aendereAufgabe(k, x.id, { parent_id: p.id }).parent_id, p.id, 'drei Ebenen sind erlaubt');
  assert.equal(repo.aendereAufgabe(k, c2.id, { parent_id: null }).parent_id, null);
  // Löschen der Eltern-Aufgabe löst die Unteraufgaben heraus
  repo.loescheAufgabe(k, x.id);
  assert.equal(repo.listeAufgaben(k).find((a) => a.titel === 'Unten')?.parent_id, null);
});

let A = 0;
let B = 0;
let C = 0;
let D = 0;

test('Abhängigkeiten: Zyklen, blockiert und frei, Verlauf', () => {
  A = repo.erstelleAufgabe(k, { titel: 'Angebot einholen', rolle: 'K' }).id;
  D = repo.erstelleAufgabe(k, { titel: 'Budget klären', rolle: 'K' }).id;
  B = repo.erstelleAufgabe(k, { titel: 'Bestellen', rolle: 'K', haengt_von: [A] }).id;
  C = repo.erstelleAufgabe(k, { titel: 'Einführen', rolle: 'K', haengt_von: [A, D, A] }).id;
  assert.deepEqual(repo.holeAufgabe(k, C).haengt_von, [A, D]);
  wirft(() => repo.aendereAufgabe(k, A, { haengt_von: [C] }), 400, /Zyklus/);
  wirft(() => repo.aendereAufgabe(k, A, { haengt_von: [A] }), 400, /von sich selbst/);
  wirft(() => repo.erstelleAufgabe(k, { titel: 'x', rolle: 'K', haengt_von: [999999] }), 400, /Aufgabe 999999 nicht gefunden/);
  wirft(() => repo.erstelleAufgabe(k, { titel: 'x', rolle: 'K', haengt_von: Array.from({ length: 21 }, (_, i) => i + 1) }), 400, /Höchstens 20/);

  // erledigt per Token: B ist frei (Verlauf), C wartet noch auf D
  repo.aendereAufgabe(perToken(k), A, { status: 'erledigt' });
  assert.ok(verlauf(B).includes('Voraussetzung erledigt: „Angebot einholen“'));
  assert.ok(!verlauf(C).some((t) => t.startsWith('Voraussetzung')));
  assert.deepEqual(repo.freieNachfolger(k, [A]), [B]);
  // verworfen zählt auch als frei
  repo.aendereAufgabe(k, D, { status: 'verworfen' });
  assert.ok(verlauf(C).includes('Voraussetzung erledigt (verworfen): „Budget klären“'));
  // wieder öffnen blockiert erneut, ohne Eintrag
  repo.aendereAufgabe(k, D, { status: 'offen' });
  assert.deepEqual(repo.freieNachfolger(k, [A]), [B]);

  // Protokoll per Token mit Namen statt Ids
  repo.aendereAufgabe(perToken(k), B, { haengt_von: [D], personen: [pid.Martina, pid.Max], prio: 1 });
  const t = verlauf(B)[0];
  assert.match(t, /^Geändert über MCP \(Test\): Priorität → 1; Personen: Martina, Max; Hängt ab von: „Budget klären“$/);
  repo.aendereAufgabe(perToken(k), B, { haengt_von: [], parent_id: D });
  assert.match(verlauf(B)[0], /Unteraufgabe von: „Budget klären“; Hängt ab von: nichts mehr/);
  repo.aendereAufgabe(k, B, { parent_id: null });
});

test('Benutzer getrennt: fremde Personen, Eltern und Voraussetzungen werden abgelehnt', () => {
  wirft(() => repo.erstelleAufgabe(fremd, { titel: 'x', rolle: 'K', parent_id: A }), 400, /nicht gefunden/);
  wirft(() => repo.erstelleAufgabe(fremd, { titel: 'x', rolle: 'K', haengt_von: [A] }), 400, /nicht gefunden/);
  wirft(() => repo.erstelleAufgabe(fremd, { titel: 'x', rolle: 'K', personen: [pid.Martina] }), 400, /Unbekannte Person/);
  const eigen = repo.erstelleAufgabe(fremd, { titel: 'Eigene', rolle: 'K', personen: [pid.fremd] });
  wirft(() => repo.aendereAufgabe(fremd, eigen.id, { parent_id: A }), 400, /nicht gefunden/);
  wirft(() => repo.aendereAufgabe(fremd, eigen.id, { haengt_von: [B] }), 400, /nicht gefunden/);
  wirft(() => repo.aendereAufgabe(k, A, { personen: [pid.fremd] }), 400, /Unbekannte Person/);
  assert.deepEqual(repo.holeAufgabe(fremd, eigen.id).personen, [pid.fremd]);
  assert.equal(repo.listeAufgaben(fremd, { status: 'alle' }).length, 1);
  assert.equal(repo.freieNachfolger(fremd, [A]).length, 0);
});

test('Ohne Recht vertraulich: Ids bleiben, Titel sickern nirgends durch', async () => {
  const geheim = repo.erstelleAufgabe(k, { titel: 'Geheimprojekt Bernd', rolle: 'P', vertraulich: true });
  const kind = repo.erstelleAufgabe(k, { titel: 'Offener Teil', parent_id: geheim.id, vertraulich: false });
  const nach = repo.erstelleAufgabe(k, { titel: 'Nachfolger', rolle: 'P', haengt_von: [geheim.id] });
  const kv = perToken(k);
  assert.equal(repo.holeAufgabe(kv, kind.id).parent_id, geheim.id);
  assert.deepEqual(repo.holeAufgabe(kv, nach.id).haengt_von, [geheim.id]);

  const lesen: Recht[] = ['lesen'];
  const d1 = await werkzeug(k, lesen, 'aufgabe_details', { id: kind.id });
  assert.equal(d1.fehler, false);
  assert.equal(d1.daten.unteraufgabe_von.titel, 'Vertraulich');
  assert.equal(d1.daten.unteraufgabe_von.verdeckt, true);
  const d2 = await werkzeug(k, lesen, 'aufgabe_details', { id: nach.id });
  assert.equal(d2.daten.voraussetzungen[0].titel, 'Vertraulich');
  assert.deepEqual(d2.daten.blockiert_durch, [geheim.id]);
  const d3 = await werkzeug(k, lesen, 'aufgabe_details', { id: geheim.id });
  assert.equal(d3.daten.titel, 'Vertraulich');
  assert.deepEqual(d3.daten.verlauf, []);
  assert.equal(d3.daten.unteraufgaben[0].titel, 'Offener Teil');
  assert.equal(d3.daten.wird_gebraucht_von[0].titel, 'Nachfolger');
  for (const [w, args] of [
    ['tagesueberblick', {}],
    ['aufgaben_suchen', { status: 'alle' }],
    ['aufgabe_details', { id: kind.id }],
    ['aufgabe_details', { id: nach.id }],
  ] as const)
    assert.ok(!(await werkzeug(k, lesen, w, args)).text.includes('Geheimprojekt'), w);
  for (const text of [exportCsv(kv, true), exportMarkdown(kv), agendaMarkdown(kv, pid.Bernd)]) assert.ok(!text.includes('Geheimprojekt'));
  assert.ok(exportCsv(kv, true).includes(`#${geheim.id} Vertraulich`));
  // mit Recht vertraulich sichtbar
  assert.equal((await werkzeug(k, ['lesen', 'vertraulich'], 'aufgabe_details', { id: kind.id })).daten.unteraufgabe_von.titel, 'Geheimprojekt Bernd');

  // Verlauf einer nicht vertraulichen Aufgabe nennt den Titel der vertraulichen nicht
  repo.aendereAufgabe(perToken(k, true), nach.id, { parent_id: geheim.id });
  assert.match(verlauf(nach.id)[0], new RegExp(`Unteraufgabe von: vertrauliche Aufgabe #${geheim.id}`));
  repo.aendereAufgabe(k, nach.id, { parent_id: null });
  // abschließen ohne Recht vertraulich: nichts wird halb geändert
  const r = await werkzeug(k, ['schreiben'], 'aufgabe_erledigen', { id: geheim.id, mit_unteraufgaben: true });
  assert.equal(r.fehler, true);
  const oben = repo.erstelleAufgabe(k, { titel: 'Oben offen', rolle: 'P' });
  repo.erstelleAufgabe(k, { titel: 'Vertrauliches Kind', parent_id: oben.id, vertraulich: true });
  const offenesKind = repo.erstelleAufgabe(k, { titel: 'Normales Kind', parent_id: oben.id });
  const r2 = await werkzeug(k, ['schreiben'], 'aufgabe_erledigen', { id: oben.id, mit_unteraufgaben: true });
  assert.equal(r2.fehler, true);
  assert.match(r2.text, /Nichts wurde geändert/);
  assert.equal(repo.holeAufgabe(k, offenesKind.id).status, 'offen');
  assert.equal(repo.holeAufgabe(k, oben.id).status, 'offen');

  repo.aendereAufgabe(k, geheim.id, { status: 'erledigt' });
  assert.ok(verlauf(nach.id).includes(`Voraussetzung erledigt: vertrauliche Aufgabe #${geheim.id}`));
  assert.ok(!verlauf(nach.id).join('\n').includes('Geheimprojekt'));
});

test('MCP: Personen, Unteraufgaben, Abhängigkeiten, Details, Erledigen und Tagesüberblick', async () => {
  const rw: Recht[] = ['lesen', 'schreiben'];
  const a = await werkzeug(k, rw, 'aufgabe_anlegen', { kurzschrift: 'K +Martina @Max @Carlo Budget abstimmen' });
  assert.equal(a.fehler, false, a.text);
  assert.equal(a.daten.angelegt.art, 'thema');
  assert.deepEqual(a.daten.angelegt.personen, ['Martina', 'Max', 'Carlo']);
  assert.deepEqual(a.daten.neue_personen, ['Carlo']);
  const id = a.daten.angelegt.id;
  assert.match((await werkzeug(k, rw, 'agenda', { person: 'Max' })).text, /## Themen\n\n- \[ \] Budget abstimmen/);

  const u = await werkzeug(k, rw, 'aufgabe_anlegen', { titel: 'Zahlen sammeln', unteraufgabe_von: id });
  assert.equal(u.fehler, false, u.text);
  assert.equal(u.daten.angelegt.rolle, 'K', 'Rolle von der Eltern-Aufgabe');
  assert.equal(u.daten.angelegt.unteraufgabe_von, id);
  assert.equal((await werkzeug(k, rw, 'aufgabe_anlegen', { titel: 'ohne Rolle' })).fehler, true);

  const n = await werkzeug(k, rw, 'aufgabe_anlegen', { titel: 'Beschluss umsetzen', rolle: 'K', haengt_von: [id], personen: ['Bernd', 'Anna Beispiel'], top3: true });
  assert.equal(n.fehler, false, n.text);
  assert.deepEqual(n.daten.angelegt.personen, ['Bernd', 'Anna Beispiel']);
  assert.deepEqual(n.daten.angelegt.blockiert_durch, [id]);
  const nid = n.daten.angelegt.id;

  assert.equal((await werkzeug(k, rw, 'aufgabe_aendern', { id: nid, haengt_von: null })).daten.geaendert.haengt_von, undefined);
  assert.deepEqual((await werkzeug(k, rw, 'aufgabe_aendern', { id: nid, haengt_von: [id] })).daten.geaendert.haengt_von, [id]);
  assert.deepEqual((await werkzeug(k, rw, 'aufgabe_aendern', { id: nid, person: 'Max' })).daten.geaendert.personen, ['Max', 'Anna Beispiel']);
  assert.equal((await werkzeug(k, rw, 'aufgabe_aendern', { id: nid, personen: [] })).daten.geaendert.person, undefined);
  const zyklus = await werkzeug(k, rw, 'aufgabe_aendern', { id, haengt_von: [nid] });
  assert.equal(zyklus.fehler, true);
  assert.match(zyklus.text, /Zyklus/);
  assert.match((await werkzeug(k, rw, 'aufgabe_aendern', { id: nid, unteraufgabe_von: nid })).text, /sich selbst/);

  const t1 = await werkzeug(k, rw, 'tagesueberblick');
  const alleZeilen = (t: any) => [...t.top3, ...t.ueberfaellig, ...t.heute_faellig, ...t.nachhaken, ...t.weitere_offen.auswahl];
  assert.deepEqual(alleZeilen(t1.daten).find((x: any) => x.id === nid)?.blockiert_durch, [id]);
  assert.ok(t1.daten.blockiert >= 1);

  const d = await werkzeug(k, rw, 'aufgabe_details', { id });
  assert.deepEqual(
    d.daten.personen.map((p: any) => p.name),
    ['Martina', 'Max', 'Carlo'],
  );
  assert.equal(d.daten.unteraufgaben[0].titel, 'Zahlen sammeln');
  assert.equal(d.daten.wird_gebraucht_von[0].id, nid);

  // ohne mit_unteraufgaben: Warnung, Unteraufgabe bleibt offen, Nachfolger wird frei
  const e = await werkzeug(k, rw, 'aufgabe_erledigen', { id, ergebnis: 'Beschlossen' });
  assert.equal(e.fehler, false, e.text);
  assert.match(e.daten.warnung, /1 Unteraufgabe ist noch offen/);
  assert.equal(e.daten.offene_unteraufgaben[0].titel, 'Zahlen sammeln');
  assert.deepEqual(e.daten.jetzt_frei, [{ id: nid, titel: 'Beschluss umsetzen' }]);
  assert.equal(repo.holeAufgabe(k, u.daten.angelegt.id).status, 'offen');
  const t2 = await werkzeug(k, rw, 'tagesueberblick');
  assert.ok(t2.daten.heute_frei_geworden.some((x: any) => x.id === nid));
  assert.equal(alleZeilen(t2.daten).find((x: any) => x.id === nid)?.blockiert_durch, undefined);
  const d2 = await werkzeug(k, rw, 'aufgabe_details', { id: nid });
  assert.equal(d2.daten.voraussetzungen[0].status, 'erledigt');
  assert.deepEqual(d2.daten.blockiert_durch, []);

  // mit_unteraufgaben: alle Ebenen werden mit abgeschlossen
  const oben = (await werkzeug(k, rw, 'aufgabe_anlegen', { titel: 'Umzug', rolle: 'X' })).daten.angelegt.id;
  const mitte = (await werkzeug(k, rw, 'aufgabe_anlegen', { titel: 'Kartons', unteraufgabe_von: oben })).daten.angelegt.id;
  const unten = (await werkzeug(k, rw, 'aufgabe_anlegen', { titel: 'Klebeband', unteraufgabe_von: mitte })).daten.angelegt.id;
  const m = await werkzeug(k, rw, 'aufgabe_erledigen', { id: oben, status: 'verworfen', mit_unteraufgaben: true });
  assert.equal(m.fehler, false, m.text);
  assert.deepEqual(
    m.daten.unteraufgaben_abgeschlossen.map((x: any) => x.id),
    [unten, mitte],
  );
  for (const x of [oben, mitte, unten]) assert.equal(repo.holeAufgabe(k, x).status, 'verworfen');
});

test('Export: CSV und Markdown mit Personen, Eltern-Aufgabe und Abhängigkeiten', () => {
  const p = repo.erstelleAufgabe(k, { titel: 'Messe vorbereiten', rolle: 'S', personen: [pid.Martina, pid.Bernd] });
  const c = repo.erstelleAufgabe(k, { titel: 'Stand buchen', parent_id: p.id });
  repo.erstelleAufgabe(k, { titel: 'Flyer drucken', rolle: 'S', haengt_von: [c.id] });
  const csv = exportCsv(k, false);
  assert.match(csv.split('\r\n')[0], /;Personen;Wartet auf;.*;Unteraufgabe von;Hängt ab von$/);
  assert.ok(csv.includes('Martina, Bernd'));
  assert.ok(csv.includes(`#${p.id} Messe vorbereiten`));
  assert.ok(csv.includes(`#${c.id} Stand buchen`));
  const md = exportMarkdown(k);
  assert.match(md, /- \[ \] Messe vorbereiten @Martina @Bernd\n {2}- \[ \] Stand buchen/, 'Unteraufgabe eingerückt');
  assert.match(md, /Flyer drucken \(nach „Stand buchen“, blockiert\)/);
});

test('REST: neue Felder in GET, POST und PATCH, Fehler als 400', async () => {
  const pw = randomBytes(12).toString('base64url');
  legeBenutzerAn(db, haupt, 'anna', pw);
  const server: Server = createServer(erstelleApp({ db, webDir: join(dir, 'web'), hauptschluessel: haupt, totpPflicht: true }));
  await new Promise<void>((ok) => server.listen(0, '127.0.0.1', ok));
  const adr = server.address();
  const basis = `http://127.0.0.1:${typeof adr === 'object' && adr ? adr.port : 0}`;
  let cookie = '';
  const api = async (methode: string, pfad: string, body?: unknown) => {
    const res = await fetch(basis + pfad, {
      method: methode,
      headers: { 'Content-Type': 'application/json', 'X-Aufgaben': '1', Cookie: cookie },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
    const sc = res.headers.get('set-cookie');
    if (sc) cookie = sc.split(';')[0];
    return { status: res.status, daten: (await res.json()) as any };
  };
  try {
    await api('POST', '/api/login', { benutzername: 'anna', passwort: pw });
    const v = await api('POST', '/api/totp/vorbereiten');
    await api('POST', '/api/totp/aktivieren', { code: code(v.daten.geheimnis) });
    const p1 = (await api('POST', '/api/personen', { name: 'Martina' })).daten.id;
    const p2 = (await api('POST', '/api/personen', { name: 'Max' })).daten.id;
    const eltern = await api('POST', '/api/aufgaben', { titel: 'Workshop', rolle: 'K', personen: [p1, p2] });
    assert.equal(eltern.status, 201);
    assert.deepEqual(eltern.daten.personen, [p1, p2]);
    assert.equal(eltern.daten.person_id, p1);
    assert.deepEqual(eltern.daten.haengt_von, []);
    assert.equal(eltern.daten.parent_id, null);
    const kind = await api('POST', '/api/aufgaben', { titel: 'Raum buchen', parent_id: eltern.daten.id });
    assert.equal(kind.status, 201);
    assert.equal(kind.daten.rolle, 'K');
    const danach = await api('POST', '/api/aufgaben', { titel: 'Einladen', rolle: 'K', haengt_von: [kind.daten.id] });
    assert.deepEqual(danach.daten.haengt_von, [kind.daten.id]);
    const z = await api('PATCH', `/api/aufgaben/${kind.daten.id}`, { haengt_von: [danach.daten.id] });
    assert.equal(z.status, 400);
    assert.match(z.daten.fehler, /Zyklus/);
    const fremdeEltern = await api('POST', '/api/aufgaben', { titel: 'x', parent_id: A });
    assert.equal(fremdeEltern.status, 400);
    assert.match(fremdeEltern.daten.fehler, /nicht gefunden/);
    assert.equal((await api('PATCH', `/api/aufgaben/${danach.daten.id}`, { personen: [pid.Martina] })).status, 400);
    const nur = await api('PATCH', `/api/aufgaben/${eltern.daten.id}`, { person_id: p2 });
    assert.deepEqual(nur.daten.personen, [p2], 'Hauptperson ersetzt, Doppelte entfernt');
    const daten = (await api('GET', '/api/daten')).daten;
    const k2 = daten.aufgaben.find((x: any) => x.id === kind.daten.id);
    assert.equal(k2.parent_id, eltern.daten.id);
    assert.ok(Array.isArray(k2.personen) && Array.isArray(k2.haengt_von));
  } finally {
    server.close();
  }
});

test('Sicherung: Rundlauf mit Verknüpfungen und alte Sicherung ohne', () => {
  legeBenutzerAn(db, haupt, 'bernd', null);
  const kb = kontextVon(db, 'bernd');
  const m = repo.erstellePerson(kb, { name: 'Martina' }).id;
  const x = repo.erstellePerson(kb, { name: 'Max' }).id;
  // Unteraufgabe mit kleinerer Id als ihre Eltern-Aufgabe (nachträglich umgehängt)
  const kind = repo.erstelleAufgabe(kb, { titel: 'Kind', rolle: 'K', personen: [x, m] });
  const eltern = repo.erstelleAufgabe(kb, { titel: 'Eltern', rolle: 'K', personen: [m] });
  repo.aendereAufgabe(kb, kind.id, { parent_id: eltern.id });
  repo.erstelleAufgabe(kb, { titel: 'Danach', rolle: 'K', haengt_von: [kind.id, eltern.id] });
  const datei = erstelleSicherung(kb, 'bernd');

  // Stand ändern, dann einspielen
  repo.erstelleAufgabe(kb, { titel: 'Später', rolle: 'K' });
  spieleSicherungEin(kb, datei);
  const nachTitel = () => new Map(repo.listeAufgaben(kb, { status: 'alle' }).map((a) => [a.titel, a]));
  const namen = () => new Map(repo.listePersonen(kb).map((p) => [p.id, p.name]));
  let t = nachTitel();
  let n = namen();
  assert.equal(t.size, 3);
  assert.deepEqual(t.get('Kind')!.personen.map((p) => n.get(p)), ['Max', 'Martina']);
  assert.equal(t.get('Kind')!.parent_id, t.get('Eltern')!.id);
  assert.deepEqual(t.get('Danach')!.haengt_von, [t.get('Kind')!.id, t.get('Eltern')!.id]);

  // alte Sicherung (Schema 5): ohne Verknüpfungen und ohne parent_id
  const aad = `sicherung:v1:${kb.userId}:${datei.erstellt}`;
  const inhalt = JSON.parse(entschluessele(kb.schluessel, datei.daten, aad));
  delete inhalt.aufgaben_personen;
  delete inhalt.abhaengigkeiten;
  for (const a of inhalt.aufgaben) delete a.parent_id;
  const alt = { ...datei, schema: 5, daten: verschluessele(kb.schluessel, JSON.stringify(inhalt), aad) };
  spieleSicherungEin(kb, alt);
  t = nachTitel();
  n = namen();
  assert.equal(t.size, 3);
  assert.deepEqual(t.get('Kind')!.personen.map((p) => n.get(p)), ['Max'], 'person_id wird zur einzigen Person');
  assert.equal(t.get('Kind')!.parent_id, null);
  assert.deepEqual(t.get('Danach')!.haengt_von, []);
  assert.equal(repo.listeAufgaben(k, { status: 'alle' }).some((a) => a.titel === 'Kind'), false, 'andere Konten unberührt');
});

test('Migration: Datenbank mit Schema 5 bekommt Personen-Tabelle aus person_id', () => {
  const pfad = join(dir, 'v5');
  const alt = oeffneDb(pfad, 5);
  assert.equal((alt.prepare('PRAGMA user_version').get() as { user_version: number }).user_version, 5);
  legeBenutzerAn(alt, haupt, 'carlo', null);
  const ka = kontextVon(alt, 'carlo');
  const enc = (feld: string, wert: string) => verschluessele(ka.schluessel, wert, `${feld}:${ka.userId}`);
  // direkt per SQL: repo.ts kennt bereits die Spalten späterer Migrationen (benutzer_id ab Schema 7)
  const p = (
    alt
      .prepare('INSERT INTO persons(user_id, name, kuerzel, bereich) VALUES (?, ?, ?, ?) RETURNING id')
      .get(ka.userId, enc('persons.name', 'Anna Beispiel'), enc('persons.kuerzel', ''), enc('persons.bereich', '')) as { id: number }
  ).id;
  const neu = alt.prepare('INSERT INTO tasks(user_id, titel, notiz, termin, tags, rolle, person_id) VALUES (?, ?, ?, ?, ?, ?, ?)');
  neu.run(ka.userId, enc('tasks.titel', 'Mit Person'), enc('tasks.notiz', ''), enc('tasks.termin', ''), enc('tasks.tags', '[]'), 'K', p);
  neu.run(ka.userId, enc('tasks.titel', 'Ohne Person'), enc('tasks.notiz', ''), enc('tasks.termin', ''), enc('tasks.tags', '[]'), 'K', null);
  alt.close();

  const db6 = oeffneDb(pfad);
  try {
    assert.equal((db6.prepare('PRAGMA user_version').get() as { user_version: number }).user_version, 16);
    const k6 = { ...ka, db: db6 };
    const liste = repo.listeAufgaben(k6);
    const mit = liste.find((a) => a.titel === 'Mit Person')!;
    assert.deepEqual(mit.personen, [p]);
    assert.equal(mit.parent_id, null);
    assert.deepEqual(mit.haengt_von, []);
    assert.deepEqual(liste.find((a) => a.titel === 'Ohne Person')!.personen, []);
    assert.equal((db6.prepare('SELECT count(*) n FROM task_personen').get() as { n: number }).n, 1);
    // nach der Migration funktionieren die neuen Felder
    const u = repo.erstelleAufgabe(k6, { titel: 'Unteraufgabe', parent_id: mit.id, haengt_von: [liste.find((a) => a.titel === 'Ohne Person')!.id] });
    assert.equal(u.rolle, 'K');
  } finally {
    db6.close();
  }
});
