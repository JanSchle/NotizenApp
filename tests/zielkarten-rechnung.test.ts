// Rechenregeln des Moduls „Zielkarten“: Beispielkarte der fachlichen Referenz (Stand per 15.07.2027,
// in Excel nachgerechnet) und Randfälle T1–T16. Titel sind hier neutral, nur die Werte zählen.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { ampel, auswerten, istVon, prozent, zeitanteil, zielerreichung, type Nachweis, type Ziel } from '../shared/zielkarten.ts';

const nah = (a: number | null, b: number | null, tol = 1e-4) => (a === null || b === null ? a === b : Math.abs(a - b) <= tol);

function ziel(id: number, x: Partial<Ziel>): Ziel {
  return {
    id,
    zielkarte_id: 1,
    nr: id,
    bereich: '',
    ziel: `Ziel ${id}`,
    messgroesse_nachweis: '',
    zieltyp: 'menge',
    zielwert: null,
    einheit: '',
    stichtag: '2027-12-31',
    gewicht: 0,
    stufe_120: '',
    stufe_100: '',
    stufe_50: '',
    abnahme_durch: '',
    ist_manuell: null,
    bewertete_stufe: null,
    einschaetzung: null,
    kommentar: '',
    ...x,
  };
}
const nw = (ziel_id: number, wert: number, bestaetigt: boolean | null, herkunft: Nachweis['herkunft'] = 'fakt_eigen') => ({ ziel_id, wert, bestaetigt, herkunft });

test('Beispiel-Zielkarte: 3 grün, 2 gelb, 1 rot, 58,9 % bewertet, 44,2 % gesamt', () => {
  const karte = { zeitraum_von: '2027-01-01', stand_per: '2027-07-15' };
  const ziele = [
    ziel(1, { zieltyp: 'menge', zielwert: 20, gewicht: 0.15 }),
    ziel(2, { zieltyp: 'stufe', stichtag: '2027-06-30', gewicht: 0.2, bewertete_stufe: 'erfuellt' }),
    ziel(3, { zieltyp: 'menge', zielwert: 600, gewicht: 0.25 }),
    ziel(4, { zieltyp: 'menge', zielwert: 4, gewicht: 0.15 }),
    ziel(5, { zieltyp: 'stufe', stichtag: '2027-09-30', gewicht: 0.15, einschaetzung: 'gelb' }),
    ziel(6, { zieltyp: 'stufe', gewicht: 0.1, einschaetzung: 'gruen' }),
  ];
  const nachweise = [
    nw(1, 1, true),
    nw(1, 3, true),
    nw(1, 3, true),
    nw(1, 5, true),
    nw(1, 1, null, 'ki_vorschlag'), // KI-Vorschlag, unbestätigt: zählt nicht
    nw(3, 120, true),
    nw(3, 60, true),
    nw(3, 95, true),
    nw(4, 1, true),
  ];
  const e = auswerten(karte, ziele, nachweise);
  const erwartet = [
    { ist: 12, zielerreichung: 0.6, gewichtet: 0.09, ampel: 'gruen' },
    { ist: null, zielerreichung: 1.0, gewichtet: 0.2, ampel: 'gruen' },
    { ist: 275, zielerreichung: 0.458333, gewichtet: 0.114583, ampel: 'gelb' },
    { ist: 1, zielerreichung: 0.25, gewichtet: 0.0375, ampel: 'rot' },
    { ist: null, zielerreichung: null, gewichtet: null, ampel: 'gelb' },
    { ist: null, zielerreichung: null, gewichtet: null, ampel: 'gruen' },
  ];
  e.ziele.forEach((r, i) => {
    const x = erwartet[i];
    assert.ok(nah(r.ist, x.ist), `Ziel ${i + 1} ist ${r.ist}`);
    assert.ok(nah(r.zielerreichung, x.zielerreichung), `Ziel ${i + 1} Erreichung ${r.zielerreichung}`);
    assert.ok(nah(r.gewichtet, x.gewichtet), `Ziel ${i + 1} gewichtet ${r.gewichtet}`);
    assert.equal(r.ampel, x.ampel, `Ziel ${i + 1} Ampel`);
  });
  assert.ok(nah(e.summe_gewichte, 1));
  assert.equal(e.gewichte_ok, true);
  assert.ok(nah(e.zielerreichung_bewertet, 0.589444));
  assert.ok(nah(e.gesamtzielerreichung, 0.442083));
  assert.deepEqual(e.ampel_zaehlung, { gruen: 3, gelb: 2, rot: 1 });
  assert.equal(e.unbestaetigt, 1);
  assert.equal(prozent(e.zielerreichung_bewertet), '58,9 %');
  assert.equal(prozent(e.gesamtzielerreichung), '44,2 %');
  assert.ok(nah(zeitanteil('2027-01-01', '2027-07-15', '2027-12-31'), 195 / 364));
});

test('Randfälle T1–T8: Mengenziel (Zielwert 20, ab 01.01.2027)', () => {
  const b = '2027-01-01';
  const menge = ziel(1, { zieltyp: 'menge', zielwert: 20, gewicht: 0.2 });
  const faelle: [string, Partial<Ziel>, number, string, number | null, string | null][] = [
    ['T1 übererfüllt → Deckel 120 %', {}, 26, '2027-07-15', 1.2, 'gruen'],
    ['T2 genau erreicht vor Stichtag', {}, 20, '2027-03-01', 1.0, 'gruen'],
    ['T3 Stichtag überschritten, nicht erreicht', {}, 18, '2028-01-10', 0.9, 'rot'],
    ['T4 Stand per = Beginn', {}, 0, b, 0.0, 'gruen'],
    ['T5 Quote genau 0,9', { stichtag: '2027-01-11' }, 9, '2027-01-06', 0.45, 'gruen'],
    ['T6 Quote genau 0,6', { stichtag: '2027-01-11' }, 6, '2027-01-06', 0.3, 'gelb'],
    ['T7 Quote unter 0,6', { stichtag: '2027-01-11' }, 5, '2027-01-06', 0.25, 'rot'],
    ['T8 Zielwert fehlt', { zielwert: null }, 5, '2027-07-01', null, null],
  ];
  for (const [name, aend, ist, stand, erwE, erwA] of faelle) {
    const z = { ...menge, ...aend };
    const e = zielerreichung(z, ist);
    assert.ok(nah(e, erwE), `${name}: Erreichung ${e}`);
    assert.equal(ampel(z, ist, e, b, stand), erwA, `${name}: Ampel`);
  }
});

test('Randfälle T9–T13: Stufenziel', () => {
  const stufe = ziel(2, { zieltyp: 'stufe', gewicht: 0.2, stichtag: '2027-06-30' });
  const faelle: [string, Partial<Ziel>, number | null, string | null][] = [
    ['T9 übertroffen', { bewertete_stufe: 'uebertroffen' }, 1.2, 'gruen'],
    ['T10 teilweise', { bewertete_stufe: 'teilweise' }, 0.5, 'gelb'],
    ['T11 nicht erfüllt', { bewertete_stufe: 'nicht_erfuellt' }, 0, 'rot'],
    ['T12 offen, Einschätzung gelb', { einschaetzung: 'gelb' }, null, 'gelb'],
    ['T13 offen, keine Einschätzung', {}, null, null],
  ];
  for (const [name, aend, erwE, erwA] of faelle) {
    const z = { ...stufe, ...aend };
    const e = zielerreichung(z, null);
    assert.ok(nah(e, erwE), `${name}: Erreichung ${e}`);
    assert.equal(ampel(z, null, e, '2027-01-01', '2027-07-01'), erwA, `${name}: Ampel`);
  }
});

test('Randfälle T14–T16: nur bestätigte Nachweise, Ist manuell, Gewichte ≠ 100 %', () => {
  const menge = ziel(1, { zieltyp: 'menge', zielwert: 20, gewicht: 0.5 });
  const nachweise = [nw(1, 5, true), nw(1, 3, null, 'ki_vorschlag'), nw(2, 7, true), nw(1, 2, false)];
  assert.equal(istVon(menge, nachweise), 5, 'T14');
  assert.equal(istVon({ ...menge, ist_manuell: 11 }, nachweise), 11, 'T15');
  const e = auswerten({ zeitraum_von: '2027-01-01', stand_per: '2027-07-01' }, [menge, ziel(2, { zieltyp: 'stufe', gewicht: 0.4 })], nachweise);
  assert.equal(e.gewichte_ok, false, 'T16');
  assert.equal(e.zielerreichung_bewertet !== null, true);
  // Stufenziele haben kein Ist
  assert.equal(istVon(ziel(3, { zieltyp: 'stufe' }), nachweise), null);
});
