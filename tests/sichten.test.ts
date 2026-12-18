// Sichten: Auswahl der Warteschlange (undatiert, neu seit der letzten Sichtung, behaltene, blockierte,
// Unteraufgaben, Top 3), Datumsregeln der Knöpfe und die gemerkten Entscheidungen. Nur erfundene Namen.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  MAX_EINSTELLUNG,
  dieseWoche,
  istBehalten,
  leseBehalten,
  nachhakDatum,
  naechsteWoche,
  quelleText,
  schreibeBehalten,
  sichtenWarteschlange,
  stand,
  type SichtAufgabe,
} from '../shared/sichten.ts';

const TAG = '2026-12-18'; // Freitag
let naechsteId = 1;
const aufgabe = (e: Partial<SichtAufgabe> = {}): SichtAufgabe => ({
  id: naechsteId++,
  status: 'offen',
  art: 'aufgabe',
  faellig: null,
  parent_id: null,
  haengt_von: [],
  created_at: '2026-12-10T08:00:00.000Z',
  updated_at: '2026-12-10T08:00:00.000Z',
  fokus: null,
  ...e,
});
const ids = (l: SichtAufgabe[]) => l.map((a) => a.id);

test('Warteschlange: nur eigene offene Aufgaben ohne Datum', () => {
  const undatiert = aufgabe();
  const datiert = aufgabe({ faellig: '2026-12-20' });
  const wartet = aufgabe({ status: 'wartet' });
  const erledigt = aufgabe({ status: 'erledigt' });
  const thema = aufgabe({ art: 'thema' });
  const top = aufgabe({ fokus: TAG });
  const topGestern = aufgabe({ fokus: '2026-12-17' });
  const r = sichtenWarteschlange([undatiert, datiert, wartet, erledigt, thema, top, topGestern], { heute: TAG, zuletzt: null, behalten: new Map() });
  assert.deepEqual(ids(r), [undatiert.id, topGestern.id]);
});

test('Warteschlange: seit der letzten Sichtung Neues auch mit Datum, neue zuerst', () => {
  const alt = aufgabe({ created_at: '2026-12-01T08:00:00.000Z' });
  const altDatiert = aufgabe({ faellig: '2026-12-22', created_at: '2026-12-01T09:00:00.000Z' });
  const neuDatiert = aufgabe({ faellig: '2026-12-22', created_at: '2026-12-17T10:00:00.000Z' });
  const neuOhne = aufgabe({ created_at: '2026-12-17T09:00:00.000Z' });
  const r = sichtenWarteschlange([alt, altDatiert, neuDatiert, neuOhne], { heute: TAG, zuletzt: '2026-12-16T18:00:00.000Z', behalten: new Map() });
  assert.deepEqual(ids(r), [neuOhne.id, neuDatiert.id, alt.id]);
  // noch nie gesichtet: nichts gilt als neu
  assert.deepEqual(ids(sichtenWarteschlange([alt, altDatiert, neuDatiert, neuOhne], { heute: TAG, zuletzt: null, behalten: new Map() })), [alt.id, neuOhne.id]);
});

test('Warteschlange: blockierte und Unteraufgaben offener Aufgaben fehlen', () => {
  const voraus = aufgabe({ faellig: '2026-12-21' });
  const blockiert = aufgabe({ haengt_von: [voraus.id] });
  const fertigeVoraussetzung = aufgabe({ status: 'erledigt' });
  const frei = aufgabe({ haengt_von: [fertigeVoraussetzung.id] });
  const eltern = aufgabe({ faellig: '2026-12-21' });
  const kind = aufgabe({ parent_id: eltern.id });
  const elternFertig = aufgabe({ status: 'erledigt' });
  const waise = aufgabe({ parent_id: elternFertig.id });
  const r = sichtenWarteschlange([voraus, blockiert, fertigeVoraussetzung, frei, eltern, kind, elternFertig, waise], { heute: TAG, zuletzt: null, behalten: new Map() });
  assert.deepEqual(ids(r), [frei.id, waise.id]);
});

test('Ohne Datum behalten: bleibt weg, bis die Aufgabe geändert wird', () => {
  const a = aufgabe();
  const b = aufgabe();
  const behalten = new Map([[a.id, stand(a)]]);
  assert.equal(istBehalten(a, behalten), true);
  assert.deepEqual(ids(sichtenWarteschlange([a, b], { heute: TAG, zuletzt: null, behalten })), [b.id]);
  const geaendert = { ...a, updated_at: '2026-12-18T07:00:00.000Z' };
  assert.equal(istBehalten(geaendert, behalten), false);
  assert.deepEqual(ids(sichtenWarteschlange([geaendert, b], { heute: TAG, zuletzt: null, behalten })), [geaendert.id, b.id]);
  // auch neu angelegte mit Datum, die bewusst so behalten wurden
  const neu = aufgabe({ faellig: '2026-12-22', created_at: '2026-12-17T10:00:00.000Z', updated_at: '2026-12-17T10:00:00.000Z' });
  assert.deepEqual(ids(sichtenWarteschlange([neu], { heute: TAG, zuletzt: '2026-12-16T00:00:00.000Z', behalten: new Map([[neu.id, stand(neu)]]) })), []);
});

test('Behalten als Einstellung: lesen, schreiben, nur aktive, Längengrenze', () => {
  const m = new Map([
    [12, 1734500000],
    [7, 1734600000],
  ]);
  const text = schreibeBehalten(m);
  assert.deepEqual([...leseBehalten(text)], [...m]);
  assert.equal(schreibeBehalten(m, new Set([7])), `7.${(1734600000).toString(36)}`);
  assert.deepEqual([...leseBehalten('kaputt,3.zz,x.1')], [[3, parseInt('zz', 36)]]);
  assert.equal(leseBehalten(null).size, 0);
  const viele = new Map(Array.from({ length: 400 }, (_, i) => [100000 + i, 1734600000 + i] as [number, number]));
  const lang = schreibeBehalten(viele);
  assert.ok(lang.length <= MAX_EINSTELLUNG);
  // die zuletzt behaltenen bleiben
  assert.ok(leseBehalten(lang).has(100399));
  assert.ok(!leseBehalten(lang).has(100000));
});

test('Diese Woche wie im Kanban: Freitag, ab Freitag Sonntag, sonntags nichts', () => {
  assert.equal(dieseWoche('2026-12-14'), '2026-12-18'); // Montag → Freitag
  assert.equal(dieseWoche('2026-12-17'), '2026-12-18'); // Donnerstag → Freitag
  assert.equal(dieseWoche('2026-12-18'), '2026-12-20'); // Freitag → Sonntag
  assert.equal(dieseWoche('2026-12-19'), '2026-12-20'); // Samstag → Sonntag
  assert.equal(dieseWoche('2026-12-20'), null); // Sonntag
  assert.equal(naechsteWoche('2026-12-18'), '2026-12-21');
  assert.equal(naechsteWoche('2026-12-20'), '2026-12-21');
  assert.equal(naechsteWoche('2026-12-21'), '2026-12-28');
});

test('Nachhak-Datum beim Delegieren: Frist der Person, sonst 3 Werktage', () => {
  assert.equal(nachhakDatum(TAG), '2026-12-23');
  assert.equal(nachhakDatum(TAG, null), '2026-12-23');
  assert.equal(nachhakDatum(TAG, 1), '2026-12-21');
  assert.equal(nachhakDatum(TAG, 10), '2027-01-01');
  assert.equal(nachhakDatum(TAG, 0), '2026-12-23');
  assert.equal(quelleText('scan'), 'Notizbuch-Scan');
  assert.equal(quelleText('unbekannt'), 'unbekannt');
});
