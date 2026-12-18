// Dashboards: Prüfung und Grenzen, Auswertung der Bausteine, Wochenstatistik, Kalender, Vorlagen.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  alsVorlage,
  ausVorlage,
  kalenderEintraege,
  MAX_BAUSTEINE,
  MAX_DASHBOARDS,
  pruefeDashboards,
  pruefeZeitraum,
  statistik,
  VORLAGEN,
  werteAus,
  type Baustein,
  type Dashboard,
} from '../shared/dashboard.ts';
import type { Aufgabe, RollenDef } from '../shared/types.ts';

const HEUTE = '2026-12-16'; // Mittwoch, KW 51

function a(id: number, x: Partial<Aufgabe> = {}): Aufgabe {
  return {
    id, titel: `A${id}`, notiz: '', rolle: 'A', art: 'aufgabe', status: 'offen', prio: 0, faellig: null,
    person_id: null, personen: [], wartet_auf_id: null, parent_id: null, haengt_von: [], nachhaken: null,
    delegiert_at: null, termin: '', termin_datum: null, vertraulich: false, fokus: null, tags: [], quelle: 'test',
    created_at: '2026-12-01T09:00:00.000Z', updated_at: '', erledigt_at: null, wiederholung: null, serie_id: null, ruhe_bis: null, mappe: null, nachgehakt_at: null, nachgehakt_n: 0, gemeldet_at: null, gemeldet_person: null, ...x,
  };
}

const ROLLEN: RollenDef[] = [
  { code: 'A', name: 'Arbeit', kurz: 'Arbeit', farbe: '#447c92', beziehung: [] },
  { code: 'T', name: 'Team', kurz: 'Team', farbe: '#68a2b9', beziehung: [] },
];
const PERSONEN = [
  { id: 7, name: 'Martina' },
  { id: 8, name: 'Max' },
];
const K = { rollen: ROLLEN, personen: PERSONEN };

const b = (art: Baustein['art'], x: Partial<Baustein> = {}): Baustein => ({ id: 'b1', art, titel: 'Test', filter: {}, groesse: 'halb', optionen: {}, ...x });
const d = (id: string, x: Partial<Dashboard> = {}): Dashboard => ({ id, name: `D ${id}`, start: false, bausteine: [], ...x });

test('Prüfung: Standardwerte, fremde Felder fallen weg, Optionen je Art', () => {
  const [x] = pruefeDashboards([
    {
      id: 'montag',
      name: '  Montag  ',
      bausteine: [
        { id: 'k1', art: 'kennzahl', titel: 'Überfällig', filter: { faellig: 'ueberfaellig' }, optionen: { schwelle: 3, wochen: 8 }, unsinn: 1 },
        { id: 'v1', art: 'verlauf', titel: 'Verlauf', groesse: 'voll' },
        { id: 'l1', art: 'liste', titel: 'Liste', optionen: { max: 5 } },
      ],
    },
  ]);
  assert.equal(x.name, 'Montag');
  assert.equal(x.start, false);
  assert.deepEqual(x.bausteine[0].optionen, { schwelle: 3 });
  assert.equal(x.bausteine[0].groesse, 'halb');
  assert.equal('unsinn' in x.bausteine[0], false);
  assert.deepEqual(x.bausteine[1].optionen, { messgroesse: 'erledigt', wochen: 8, darstellung: 'flaeche' });
  assert.deepEqual(x.bausteine[2].optionen, { sortierung: 'faellig', max: 5 });
});

test('Prüfung: Grenzen und Fehler mit deutscher Meldung', () => {
  assert.throws(() => pruefeDashboards({}), /Liste erwartet/);
  assert.throws(() => pruefeDashboards(Array.from({ length: MAX_DASHBOARDS + 1 }, (_, i) => d(`d${i}`))), /Höchstens 20 Dashboards/);
  assert.doesNotThrow(() => pruefeDashboards(Array.from({ length: MAX_DASHBOARDS }, (_, i) => d(`d${i}`))));
  const viele = Array.from({ length: MAX_BAUSTEINE + 1 }, (_, i) => b('kennzahl', { id: `b${i}` }));
  assert.throws(() => pruefeDashboards([d('x', { bausteine: viele })]), /höchstens 24 Bausteine/);
  assert.doesNotThrow(() => pruefeDashboards([d('x', { bausteine: viele.slice(1) })]));
  assert.throws(() => pruefeDashboards([d('a', { start: true }), d('b', { start: true })]), /Startseite/);
  assert.throws(() => pruefeDashboards([d('a'), d('a')]), /doppelt/);
  assert.throws(() => pruefeDashboards([d('a b')]), /id ungültig/);
  assert.throws(() => pruefeDashboards([d('a', { name: ' ' })]), /Name fehlt/);
  assert.throws(() => pruefeDashboards([d('a', { bausteine: [b('torte' as Baustein['art'])] })]), /art eine von/);
  assert.throws(() => pruefeDashboards([d('a', { bausteine: [b('kennzahl', { filter: { rollen: ['kk'] } })] })]), /Baustein „Test“: Filter: rollen ungültig/);
  assert.throws(() => pruefeDashboards([d('a', { bausteine: [b('verlauf', { optionen: { wochen: 9 as 8 } })] })]), /wochen ungültig/);
  assert.throws(() => pruefeDashboards([d('a', { bausteine: [b('liste', { optionen: { max: 51 } })] })]), /max/);
  assert.throws(() => pruefeDashboards([d('a', { bausteine: [b('kennzahl', { optionen: { schwelle: -1 } })] })]), /schwelle/);
  assert.throws(() => pruefeDashboards([d('a', { bausteine: [b('kennzahl', { titel: '' })] })]), /Titel fehlt/);
});

test('Kennzahl: zählt Vertrauliches mit, rot ab der Schwelle', () => {
  const L = [a(1, { faellig: '2026-12-10' }), a(2, { faellig: '2026-12-01', vertraulich: true }), a(3, { faellig: '2026-12-20' }), a(4, { status: 'erledigt', faellig: '2026-12-01' })];
  const e = werteAus(b('kennzahl', { filter: { faellig: 'ueberfaellig' }, optionen: { schwelle: 2 } }), L, K, HEUTE);
  assert.deepEqual(e, { typ: 'zahl', wert: 2, ids: [1, 2], ueberSchwelle: true });
  const e2 = werteAus(b('kennzahl', { filter: { faellig: 'ueberfaellig' }, optionen: { schwelle: 3 } }), L, K, HEUTE);
  assert.equal(e2.typ === 'zahl' && e2.ueberSchwelle, false);
});

test('Balken und Anteil: Gruppen mit Ids für den Drill-down', () => {
  const L = [
    a(1, { rolle: 'T', person_id: 7, personen: [7] }),
    a(2, { rolle: 'A' }),
    a(3, { rolle: 'T', status: 'wartet', wartet_auf_id: 8 }),
    a(4, { status: 'erledigt', wartet_auf_id: 7, erledigt_at: '2026-12-15T10:00:00Z' }),
    a(5, { status: 'erledigt', erledigt_at: '2026-12-14T10:00:00Z' }),
  ];
  const balken = werteAus(b('balken', { optionen: { nach: 'rolle' } }), L, K, HEUTE);
  assert.equal(balken.typ, 'gruppen');
  if (balken.typ === 'gruppen') {
    assert.deepEqual(balken.gruppen.map((g) => [g.schluessel, g.label, g.ids]), [['A', 'Arbeit', [2]], ['T', 'Team', [1, 3]]]);
    assert.equal(balken.gesamt, 3);
  }
  const anteil = werteAus(b('anteil', { filter: { status: ['erledigt'] }, optionen: { vergleich: 'delegiert' } }), L, K, HEUTE);
  assert.equal(anteil.typ, 'gruppen');
  if (anteil.typ === 'gruppen') assert.deepEqual(anteil.gruppen.map((g) => [g.label, g.ids]), [['Delegiert', [4]], ['Selbst', [5]]]);
  const person = werteAus(b('anteil', { optionen: { nach: 'person' } }), L, K, HEUTE);
  if (person.typ === 'gruppen') assert.deepEqual(person.gruppen.map((g) => g.label), ['Martina', 'Ohne Person']);
});

test('Liste: sortiert, begrenzt, gesamt zählt alle', () => {
  const L = [a(1, { faellig: '2026-12-20' }), a(2, { faellig: '2026-12-17', prio: 2 }), a(3), a(4, { faellig: '2026-12-17', prio: 1 })];
  const f = werteAus(b('liste', { optionen: { sortierung: 'faellig', max: 2 } }), L, K, HEUTE);
  assert.deepEqual(f, { typ: 'liste', ids: [2, 4], gesamt: 4 });
  const p = werteAus(b('liste', { optionen: { sortierung: 'prio', max: 10 } }), L, K, HEUTE);
  assert.deepEqual(p.typ === 'liste' && p.ids, [2, 4, 1, 3]);
});

test('Mini-Kanban und Mini-Kalender', () => {
  const L = [
    a(1, { faellig: HEUTE }),
    a(2, { faellig: '2026-12-19' }),
    a(3),
    a(4, { status: 'wartet', wartet_auf_id: 7, nachhaken: '2026-12-18' }),
    a(5, { status: 'erledigt', erledigt_at: '2026-12-15T08:00:00Z', faellig: '2026-12-15' }),
    a(6, { termin_datum: '2026-12-29' }),
  ];
  const k = werteAus(b('kanban', { optionen: { spaltenNach: 'fluss' } }), L, K, HEUTE);
  assert.equal(k.typ, 'spalten');
  if (k.typ === 'spalten') assert.deepEqual(k.spalten.map((s) => [s.schluessel, s.ids]), [['eingang', [3, 6]], ['woche', [2]], ['heute', [1]], ['wartet', [4]], ['erledigt', [5]]]);
  const c7 = werteAus(b('kalender', { optionen: { tage: 7 } }), L, K, HEUTE);
  assert.equal(c7.typ, 'termine');
  if (c7.typ === 'termine') assert.deepEqual(c7.eintraege.map((e) => [e.datum, e.art, e.aufgabe]), [[HEUTE, 'faellig', 1], ['2026-12-18', 'nachhaken', 4], ['2026-12-19', 'faellig', 2]]);
  const c14 = werteAus(b('kalender', { optionen: { tage: 14 } }), L, K, HEUTE);
  if (c14.typ === 'termine') assert.equal(c14.eintraege.at(-1)?.art, 'termin');
});

test('Verlauf und Statistik: erledigt nach Erledigt-Datum, neu nach Anlage, auch weit zurück', () => {
  const L = [
    a(1, { status: 'erledigt', erledigt_at: '2026-12-15T10:00:00Z', created_at: '2026-12-14T10:00:00Z' }), // diese Woche
    a(2, { status: 'erledigt', erledigt_at: '2026-10-20T10:00:00Z', created_at: '2026-10-01T10:00:00Z', rolle: 'T' }), // vor 8 Wochen
    a(3, { created_at: '2026-12-08T10:00:00Z' }), // letzte Woche neu
    a(4, { status: 'verworfen', erledigt_at: '2026-12-15T10:00:00Z', created_at: '2026-12-15T10:00:00Z' }),
  ];
  const w = statistik(L, {}, 12, HEUTE, K);
  assert.equal(w.length, 12);
  assert.equal(w[11].start, '2026-12-14');
  assert.equal(w[11].kw, 51);
  assert.equal(w[11].erledigt, 1);
  assert.equal(w[11].neu, 2); // 1 und 4 (neu zählt alle Status)
  assert.equal(w[10].neu, 1);
  const okt = w.find((x) => x.start === '2026-10-19')!;
  assert.equal(okt.erledigt, 1);
  assert.equal(w.reduce((s, x) => s + x.erledigt, 0), 2);
  // nur 8 Wochen: Oktober fällt heraus
  assert.equal(statistik(L, {}, 8, HEUTE, K).reduce((s, x) => s + x.erledigt, 0), 1);
  // gruppiert und gefiltert
  const g = statistik(L, { rollen: ['T'] }, 12, HEUTE, K, 'rolle');
  assert.equal(g.reduce((s, x) => s + x.erledigt, 0), 1);
  assert.deepEqual(g.find((x) => x.start === '2026-10-19')!.gruppen, [{ schluessel: 'T', label: 'Team', erledigt: 1, neu: 0 }]);
  const v = werteAus(b('verlauf', { optionen: { messgroesse: 'neu', wochen: 8 } }), L, K, HEUTE);
  assert.equal(v.typ === 'verlauf' && v.gesamt, 3);
});

test('Kalender: Arten, Erledigtes bleibt, Verworfenes fehlt; Zeitraum höchstens 92 Tage', () => {
  const L = [
    a(1, { faellig: '2027-01-05', termin_datum: '2027-01-02' }),
    a(2, { status: 'erledigt', faellig: '2027-01-03' }),
    a(3, { status: 'verworfen', faellig: '2027-01-03' }),
    a(4, { status: 'offen', nachhaken: '2027-01-04' }), // nicht delegiert: kein Nachhaken
  ];
  assert.deepEqual(kalenderEintraege(L, '2027-01-01', '2027-01-31').map((e) => [e.datum, e.art, e.aufgabe.id]), [
    ['2027-01-02', 'termin', 1],
    ['2027-01-03', 'faellig', 2],
    ['2027-01-05', 'faellig', 1],
  ]);
  assert.deepEqual(pruefeZeitraum('2027-01-01', '2027-04-02'), { von: '2027-01-01', bis: '2027-04-02' }); // 92 Tage
  assert.throws(() => pruefeZeitraum('2027-01-01', '2027-04-03'), /höchstens 92 Tage/);
  assert.throws(() => pruefeZeitraum('2027-01-05', '2027-01-01'), /vor von/);
  assert.throws(() => pruefeZeitraum('2027-02-30', '2027-03-01'), /Ungültiges Datum/);
  assert.throws(() => pruefeZeitraum('heute', '2027-03-01'), /YYYY-MM-DD/);
});

test('Vorlagen: gültig, ohne Personen und Rollen-Buchstaben; Freigabe entfernt Personen-Ids', () => {
  assert.deepEqual(VORLAGEN.map((v) => v.name), ['Wochenstart', 'Team und Führung', 'Nur Kennzahlen']);
  const aus = VORLAGEN.map((v, i) => ausVorlage(v, [], `V${i}`));
  assert.doesNotThrow(() => pruefeDashboards(aus));
  for (const v of VORLAGEN) for (const x of v.bausteine) assert.equal(x.filter.personen ?? x.filter.rollen, undefined, `${v.name}: ${x.titel}`);
  const eigen = d('team', { name: 'Team Martina', bausteine: [b('liste', { filter: { personen: [7], tags: ['audit'] } })] });
  const v = alsVorlage(eigen);
  assert.equal(v.id, 'admin-team');
  assert.equal(v.herkunft, 'admin');
  assert.deepEqual(v.bausteine[0].filter, { tags: ['audit'] });
  assert.equal(JSON.stringify(v).includes('"personen"'), false);
  const neu = ausVorlage(v, ['x']);
  assert.notEqual(neu.id, 'team');
  assert.equal(neu.start, false);
  assert.equal(neu.bausteine.length, 1);
});
