// Wochenplanung und Liegengebliebenes: gemeinsame Logik (shared/liegengeblieben.ts), MCP-Werkzeuge
// wochenplanung und liegengeblieben, Zeilen in der Erinnerungs-Mail am Planungstag.

import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { randomBytes } from 'node:crypto';
import { oeffneDb } from '../server/db.ts';
import { kontext, legeBenutzerAn } from '../server/auth.ts';
import * as repo from '../server/repo.ts';
import type { Kontext } from '../server/repo.ts';
import { mcpVerarbeite } from '../server/mcp.ts';
import { erinnerungsText } from '../server/erinnerung.ts';
import type { Aufgabe } from '../shared/types.ts';
import {
  LIEGEN_TAGE_KEY,
  PLANUNG_KEY,
  PLANUNG_TAG_KEY,
  ZIEL_FOKUS_KEY,
  ersterTag,
  istPlanungstag,
  liegenTage,
  liegengeblieben,
  mitPlanung,
  mitZielFokus,
  planungTag,
  planungen,
  planungsWoche,
  planungsZeitraum,
  zeigePlanungHinweis,
  zielFokus,
} from '../shared/liegengeblieben.ts';

const dir = mkdtempSync(join(tmpdir(), 'aufgaben-alltag-b-'));
const db = oeffneDb(dir);
const haupt = randomBytes(32);
after(() => {
  db.close();
  rmSync(dir, { recursive: true, force: true });
});

// ---------- Liegengebliebenes (rein) ----------

let naechsteId = 1;
function aufgabe(teil: Partial<Aufgabe>): Aufgabe {
  return {
    id: naechsteId++,
    titel: 'x',
    notiz: '',
    rolle: 'S',
    art: 'aufgabe',
    status: 'offen',
    prio: 0,
    faellig: null,
    person_id: null,
    personen: [],
    wartet_auf_id: null,
    parent_id: null,
    haengt_von: [],
    nachhaken: null,
    delegiert_at: null,
    termin: '',
    termin_datum: null,
    vertraulich: false,
    fokus: null,
    tags: [],
    quelle: 'manuell',
    created_at: '2026-10-01T08:00:00.000Z',
    updated_at: '2026-10-01T08:00:00.000Z',
    erledigt_at: null,
    wiederholung: null,
    serie_id: null,
    ruhe_bis: null,
    mappe: null,
    nachgehakt_at: null,
    nachgehakt_n: 0,
    gemeldet_at: null,
    gemeldet_person: null,
    ...teil,
  };
}

test('liegengeblieben: Auswahl, Ausnahmen, Schwelle, Reihenfolge', () => {
  const tag = '2026-12-15';
  const alt = aufgabe({ titel: 'alt', updated_at: '2026-11-01T10:00:00.000Z' });
  const aelter = aufgabe({ titel: 'älter', updated_at: '2026-10-01T10:00:00.000Z' });
  const grenze = aufgabe({ titel: 'genau 14', updated_at: '2026-12-01T10:00:00.000Z' });
  const frisch = aufgabe({ titel: 'frisch', updated_at: '2026-12-02T10:00:00.000Z' });
  const ueberfaellig = aufgabe({ titel: 'überfällig', faellig: '2026-11-20', updated_at: '2026-11-01T10:00:00.000Z' });
  const heuteFaellig = aufgabe({ titel: 'heute', faellig: tag, updated_at: '2026-11-01T10:00:00.000Z' });
  const raus = [
    aufgabe({ titel: 'geplant', faellig: '2026-12-20', updated_at: '2026-11-01T10:00:00.000Z' }),
    aufgabe({ titel: 'top3', fokus: tag, updated_at: '2026-11-01T10:00:00.000Z' }),
    aufgabe({ titel: 'ruhe', ruhe_bis: '2026-12-20', updated_at: '2026-11-01T10:00:00.000Z' }),
    aufgabe({ titel: 'thema', art: 'thema', updated_at: '2026-11-01T10:00:00.000Z' }),
    aufgabe({ titel: 'wartet', status: 'wartet', wartet_auf_id: 1, updated_at: '2026-11-01T10:00:00.000Z' }),
    aufgabe({ titel: 'erledigt', status: 'erledigt', updated_at: '2026-11-01T10:00:00.000Z' }),
    aufgabe({ titel: 'verworfen', status: 'verworfen', updated_at: '2026-11-01T10:00:00.000Z' }),
  ];
  const ruheVorbei = aufgabe({ titel: 'ruhe vorbei', ruhe_bis: '2026-12-14', updated_at: '2026-11-01T10:00:00.000Z' });
  const alle = [frisch, alt, ...raus, grenze, aelter, ueberfaellig, heuteFaellig, ruheVorbei];
  const titel = (l: Aufgabe[]) => l.map((a) => a.titel);
  assert.deepEqual(titel(liegengeblieben(alle, tag)), ['älter', 'alt', 'überfällig', 'heute', 'ruhe vorbei', 'genau 14']);
  assert.deepEqual(titel(liegengeblieben(alle, tag, 30)), ['älter', 'alt', 'überfällig', 'heute', 'ruhe vorbei']);
  assert.deepEqual(titel(liegengeblieben(alle, tag, 7)).length, 7, 'mit 7 Tagen auch „frisch“ (13 Tage)');
  assert.deepEqual(liegengeblieben([], tag), []);
});

test('liegenTage: nur 7, 14, 21, 30', () => {
  assert.equal(liegenTage(null), 14);
  assert.equal(liegenTage('7'), 7);
  assert.equal(liegenTage('30'), 30);
  assert.equal(liegenTage('10'), 14);
  assert.equal(liegenTage('abc'), 14);
});

// ---------- Wochenplanung (rein) ----------

test('Planungstag, geplante Woche, Hinweis-Tage, erster Tag', () => {
  // 14.12.2026 ist ein Montag (KW 51)
  assert.equal(planungTag(null), 'mo');
  assert.equal(planungTag('fr'), 'fr');
  assert.equal(planungTag('so'), 'mo');
  assert.ok(istPlanungstag('2026-12-14', 'mo'));
  assert.ok(!istPlanungstag('2026-12-15', 'mo'));
  assert.ok(istPlanungstag('2026-12-18', 'fr'));
  assert.ok(zeigePlanungHinweis('2026-12-14', 'mo') && zeigePlanungHinweis('2026-12-15', 'mo'));
  assert.ok(!zeigePlanungHinweis('2026-12-16', 'mo'));
  assert.ok(zeigePlanungHinweis('2026-12-18', 'fr') && zeigePlanungHinweis('2026-12-19', 'fr'));
  assert.ok(!zeigePlanungHinweis('2026-12-14', 'fr'));

  assert.equal(planungsWoche('2026-12-14', 'mo'), '2026-W51');
  assert.equal(planungsWoche('2026-12-18', 'mo'), '2026-W51');
  assert.equal(planungsWoche('2026-12-18', 'fr'), '2026-W52', 'freitags die nächste Woche');
  assert.equal(planungsWoche('2026-12-19', 'mo'), '2026-W52', 'am Wochenende immer die nächste');
  assert.equal(planungsWoche('2026-12-31', 'mo'), '2026-W53');
  assert.equal(planungsWoche('2027-01-02', 'fr'), '2027-W01');
  assert.deepEqual(planungsZeitraum('2026-12-18', 'fr'), { von: '2026-12-21', bis: '2026-12-27' });
  assert.deepEqual(planungsZeitraum('2026-12-15', 'mo'), { von: '2026-12-14', bis: '2026-12-20' });

  assert.equal(ersterTag('2026-12-14', 'mo'), '2026-12-14');
  assert.equal(ersterTag('2026-12-15', 'mo'), '2026-12-15');
  assert.equal(ersterTag('2026-12-18', 'fr'), '2026-12-21');
  assert.equal(ersterTag('2026-12-20', 'mo'), '2026-12-21');
});

test('Gespeicherte Planungen und Schwerpunkte: robust und begrenzt', () => {
  assert.deepEqual(planungen(null), {});
  assert.deepEqual(planungen('kaputt'), {});
  assert.deepEqual(planungen('[1]'), {});
  assert.deepEqual(planungen('{"2026-W51":"t","x":"y","2026-W50":3}'), { '2026-W51': 't' });
  let wert: string | null = null;
  for (let i = 1; i <= 30; i++) wert = mitPlanung(wert, `2026-W${String(i).padStart(2, '0')}`, `z${i}`);
  const p = planungen(wert);
  assert.equal(Object.keys(p).length, 26);
  assert.equal(p['2026-W30'], 'z30');
  assert.equal(p['2026-W04'], undefined);
  assert.ok(wert!.length < 2000, 'passt in eine Einstellung');

  let f = mitZielFokus(null, '2026-W51', ['S', 'P', 'K', 'C']);
  assert.deepEqual(zielFokus(f, '2026-W51'), ['S', 'P', 'K'], 'höchstens drei');
  f = mitZielFokus(f, '2026-W52', ['C']);
  assert.deepEqual(zielFokus(f, '2026-W51'), ['S', 'P', 'K']);
  assert.deepEqual(zielFokus(f, '2026-W52'), ['C']);
  f = mitZielFokus(f, '2026-W52', []);
  assert.deepEqual(zielFokus(f, '2026-W52'), []);
  assert.deepEqual(zielFokus('{"2026-W51":["s","SS",1,"T"]}', '2026-W51'), ['T']);
  assert.deepEqual(zielFokus('kaputt', '2026-W51'), []);
});

// ---------- Datenbank, MCP, Mail ----------

function konto(name: string): { k: Kontext; rolle: string } {
  const u = legeBenutzerAn(db, haupt, name, randomBytes(12).toString('base64url'));
  const k = kontext(db, haupt, u.id);
  return { k, rolle: repo.rollen(k)[0].code };
}

/** updated_at zurückdatieren (wie eine Aufgabe, an der sich lange nichts getan hat) */
const altern = (k: Kontext, id: number, zeit: string) => k.db.prepare('UPDATE tasks SET updated_at = ? WHERE id = ? AND user_id = ?').run(zeit, id, k.userId);

async function werkzeug(k: Kontext, name: string, args: Record<string, unknown> = {}, mitVertraulich = true) {
  const c = { k: { ...k, zugang: { quelle: 'mcp' as const, name: 'Test' }, verdecken: !mitVertraulich }, rechte: ['lesen'] as never, benutzer: 'test' };
  const r = (await mcpVerarbeite({ jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name, arguments: args } }, c)) as {
    result: { isError?: boolean; content: { text: string }[] };
  };
  const text = r.result.content[0].text;
  let daten: any = text;
  try {
    daten = JSON.parse(text);
  } catch {
    /* Text */
  }
  return { fehler: r.result.isError === true, text, daten };
}

test('MCP liegengeblieben: Schwelle aus der Einstellung, Ruhe, verdeckte Titel', async () => {
  const { k, rolle } = konto('liegen');
  const a = repo.erstelleAufgabe(k, { titel: 'Konzept Netzsegmentierung', rolle });
  const b = repo.erstelleAufgabe(k, { titel: 'Personalthema', rolle, vertraulich: true });
  const c = repo.erstelleAufgabe(k, { titel: 'Zwanzig Tage', rolle });
  const d = repo.erstelleAufgabe(k, { titel: 'Mit Ruhe', rolle });
  repo.aendereAufgabe(k, d.id, { ruhe_bis: '2027-01-10' });
  altern(k, a.id, '2026-11-01T10:00:00.000Z');
  altern(k, b.id, '2026-11-02T10:00:00.000Z');
  altern(k, c.id, '2026-11-25T10:00:00.000Z');
  altern(k, d.id, '2026-11-01T10:00:00.000Z');

  let r = await werkzeug(k, 'liegengeblieben', { datum: '2026-12-15' });
  assert.equal(r.fehler, false, r.text);
  assert.equal(r.daten.tage, 14);
  assert.deepEqual(
    r.daten.aufgaben.map((x: any) => x.titel),
    ['Konzept Netzsegmentierung', 'Personalthema', 'Zwanzig Tage'],
  );
  assert.equal(r.daten.aufgaben[0].ohne_bewegung_seit_tagen, 44);

  repo.setzeEinstellung(k, LIEGEN_TAGE_KEY, '21');
  r = await werkzeug(k, 'liegengeblieben', { datum: '2026-12-15' });
  assert.equal(r.daten.tage, 21);
  assert.equal(r.daten.anzahl, 2);
  r = await werkzeug(k, 'liegengeblieben', { datum: '2026-12-15', tage: 7 });
  assert.equal(r.daten.anzahl, 3);
  assert.equal((await werkzeug(k, 'liegengeblieben', { tage: 0 })).fehler, true);

  // ohne Recht „vertraulich“: Titel verdeckt, aber mitgezählt
  r = await werkzeug(k, 'liegengeblieben', { datum: '2026-12-15' }, false);
  assert.equal(r.daten.anzahl, 2);
  assert.ok(!r.text.includes('Personalthema'));
});

test('MCP wochenplanung: Überfälliges, Wartet auf, Ziele, Woche, Gespräche, Top 3, Status', async () => {
  const { k, rolle } = konto('planer');
  const martina = repo.erstellePerson(k, { name: 'Martina', beziehung: 'mitarbeiter' });
  const max = repo.erstellePerson(k, { name: 'Max', beziehung: 'chef' });
  repo.erstelleAufgabe(k, { titel: 'Überfälliger Bericht', rolle, faellig: '2026-12-10' });
  repo.erstelleAufgabe(k, { titel: 'Playbook prüfen', rolle, wartet_auf_id: martina.id, nachhaken: '2026-12-11' });
  repo.erstelleAufgabe(k, { titel: 'Rückmeldung Audit', rolle, wartet_auf_id: martina.id, nachhaken: '2026-12-20' });
  repo.erstelleAufgabe(k, { titel: 'Budget 2027', rolle, art: 'thema', personen: [max.id] });
  repo.erstelleAufgabe(k, { titel: 'Freitags-Report', rolle, faellig: '2026-12-18' });
  repo.erstelleAufgabe(k, { titel: 'Nächste Woche', rolle, faellig: '2026-12-22' });
  repo.erstelleAufgabe(k, { titel: 'Top heute', rolle, fokus: '2026-12-14' });
  const liegt = repo.erstelleAufgabe(k, { titel: 'Liegt', rolle });
  altern(k, liegt.id, '2026-11-01T10:00:00.000Z');
  repo.setzeEinstellung(k, `wochenziel:2026-W51:${rolle}`, 'Lagebild fertig');
  repo.setzeEinstellung(k, ZIEL_FOKUS_KEY, mitZielFokus(null, '2026-W51', [rolle]));

  let r = await werkzeug(k, 'wochenplanung', { datum: '2026-12-14' });
  assert.equal(r.fehler, false, r.text);
  const d = r.daten;
  assert.equal(d.planung.woche, '2026-W51');
  assert.equal(d.planung.von, '2026-12-14');
  assert.equal(d.planung.erledigt, false);
  assert.equal(d.planung.heute_planungstag, true);
  assert.deepEqual(d.ueberfaellig.map((x: any) => x.titel), ['Überfälliger Bericht']);
  assert.equal(d.wartet_auf.anzahl, 2);
  assert.equal(d.wartet_auf.nachhaken_faellig, 1);
  assert.equal(d.wartet_auf.personen[0].person, 'Martina');
  assert.equal(d.liegengeblieben.anzahl, 1);
  assert.equal(Object.values(d.wochenziele)[0], 'Lagebild fertig');
  assert.equal(d.wochenziele_schwerpunkt.length, 1);
  assert.deepEqual(
    d.woche_faellig.map((x: any) => x.titel),
    ['Freitags-Report'],
  );
  assert.deepEqual(d.gespraeche, [{ person: 'Max', themen: 1 }]);
  assert.equal(d.top3_erster_tag.datum, '2026-12-14');
  assert.deepEqual(d.top3_erster_tag.aufgaben.map((x: any) => x.titel), ['Top heute']);

  // Planungstag Freitag: plant die nächste Woche
  repo.setzeEinstellung(k, PLANUNG_TAG_KEY, 'fr');
  repo.setzeEinstellung(k, PLANUNG_KEY, mitPlanung(null, '2026-W52', '2026-12-18T08:00:00.000Z'));
  r = await werkzeug(k, 'wochenplanung', { datum: '2026-12-18' });
  assert.equal(r.daten.planung.woche, '2026-W52');
  assert.equal(r.daten.planung.erledigt, true);
  assert.equal(r.daten.top3_erster_tag.datum, '2026-12-21');
  assert.deepEqual(r.daten.woche_faellig.map((x: any) => x.titel), ['Nächste Woche']);
});

test('Erinnerungs-Mail: am Planungstag Wochenplanung und Liegengebliebenes, je nach Schalter', () => {
  const { k, rolle } = konto('mail');
  const a = repo.erstelleAufgabe(k, { titel: 'Lange liegend', rolle });
  const b = repo.erstelleAufgabe(k, { titel: 'Auch liegend', rolle });
  altern(k, a.id, '2026-11-01T10:00:00.000Z');
  altern(k, b.id, '2026-11-01T10:00:00.000Z');

  // Dienstag: kein Planungstag, sonst nichts an → keine Mail
  assert.equal(erinnerungsText(k, 'Max', '2026-12-15', 'https://app.example'), null);

  // Montag: beide Zeilen, Mail auch ohne fällige Aufgaben
  let m = erinnerungsText(k, 'Max', '2026-12-14', 'https://app.example/')!;
  assert.ok(m);
  assert.equal(m.betreff, 'Heute ist Wochenplanung');
  assert.match(m.text, /Heute ist Wochenplanung.*https:\/\/app\.example\/#\/wochenplanung/);
  assert.match(m.text, /2 Aufgaben liegen seit über 14 Tagen/);
  assert.ok(!m.text.includes('Lange liegend'), 'nur die Zahl, keine Titel');
  assert.match(m.html ?? '', /href="https:\/\/app\.example\/#\/wochenplanung"/);
  assert.match(m.html ?? '', /Heute ist Wochenplanung/);

  // Planung erledigt: nur noch Liegengebliebenes
  repo.setzeEinstellung(k, PLANUNG_KEY, mitPlanung(null, '2026-W51', '2026-12-14T06:00:00.000Z'));
  m = erinnerungsText(k, 'Max', '2026-12-14')!;
  assert.ok(!m.text.includes('Wochenplanung'));
  assert.match(m.text, /2 Aufgaben liegen/);
  assert.equal(m.betreff, 'Liegengebliebene Aufgaben');

  // Funktion ausgeschaltet: keine Zeile, keine Mail
  repo.setzeEinstellung(k, 'funktionen_aus', JSON.stringify(['liegengeblieben']));
  assert.equal(erinnerungsText(k, 'Max', '2026-12-14'), null);
  repo.setzeEinstellung(k, PLANUNG_KEY, null);
  repo.setzeEinstellung(k, 'funktionen_aus', JSON.stringify(['liegengeblieben', 'wochenplanung']));
  assert.equal(erinnerungsText(k, 'Max', '2026-12-14'), null);

  // Planungstag Freitag
  repo.setzeEinstellung(k, 'funktionen_aus', null);
  repo.setzeEinstellung(k, PLANUNG_TAG_KEY, 'fr');
  assert.equal(erinnerungsText(k, 'Max', '2026-12-14'), null, 'Montag ist dann kein Planungstag');
  m = erinnerungsText(k, 'Max', '2026-12-18')!;
  assert.match(m.text, /Heute ist Wochenplanung: 15 Minuten für die nächste Woche/);

  // mit fälligen Aufgaben: Betreff wie bisher, Hinweis oben
  repo.erstelleAufgabe(k, { titel: 'Bericht', rolle, faellig: '2026-12-18' });
  m = erinnerungsText(k, 'Max', '2026-12-18')!;
  assert.equal(m.betreff, 'Aufgaben heute: 1 Punkt');
  assert.ok(m.text.indexOf('Wochenplanung') < m.text.indexOf('Heute fällig'));
});
