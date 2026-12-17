// Excel-Export einer Zielkarte (SpreadsheetML, .xlsx) ohne Fremdbibliothek: vier Blätter (Zielkarte,
// Nachweise, Verlauf, Punktekatalog) mit den Spalten der fachlichen Vorlage, Kopfbereich mit Person,
// Zeitraum, Stand und Summen. Nur Werte, keine Formeln: alles kommt aus auswerten() (ZielkarteDetail).
// Prozente sind Zahlen mit Prozentformat, Daten echte Excel-Daten. Kein Logo, kein Firmenname.

import { zip } from '../paket.ts';
import {
  AMPEL_TEXT,
  ANLASS_TEXT,
  ART_MANUELL,
  HERKUNFT_TEXT,
  istVon,
  STATUS_TEXT,
  STUFEN,
  type Ampel,
  type Stammdaten,
  type ZielkarteDetail,
} from '../../shared/zielkarten.ts';

// ---------- Zellen ----------

/** Stile (Index in cellXfs von styles.xml) */
const ST = { normal: 0, fett: 1, prozent: 2, datum: 3, kopf: 4, titel: 5, umbruch: 6, gruen: 7, gelb: 8, rot: 9, prozentFett: 10, hinweis: 11 } as const;
const AMPEL_STIL: Record<Ampel, number> = { gruen: ST.gruen, gelb: ST.gelb, rot: ST.rot };

type Zelle = { t: 's'; v: string; s?: number } | { t: 'n'; v: number; s?: number } | null | undefined;

const T = (v: string | null | undefined, s?: number): Zelle => (v === null || v === undefined || v === '' ? null : { t: 's', v, s });
const N = (v: number | null | undefined, s?: number): Zelle => (v === null || v === undefined || !Number.isFinite(v) ? null : { t: 'n', v, s });
const P = (v: number | null | undefined, s: number = ST.prozent): Zelle => N(v, s);
/** Excel-Datum: Tage seit 30.12.1899 */
export const excelDatum = (iso: string) => (Date.UTC(+iso.slice(0, 4), +iso.slice(5, 7) - 1, +iso.slice(8, 10)) - Date.UTC(1899, 11, 30)) / 86400000;
const D = (iso: string | null | undefined): Zelle => (iso && /^\d{4}-\d{2}-\d{2}/.test(iso) ? { t: 'n', v: excelDatum(iso.slice(0, 10)), s: ST.datum } : null);

const xml = (s: string) =>
  s
    // eslint-disable-next-line no-control-regex
    .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F￾￿]/g, '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');

export function spalte(n: number): string {
  let s = '';
  for (; n > 0; n = Math.floor((n - 1) / 26)) s = String.fromCharCode(65 + ((n - 1) % 26)) + s;
  return s;
}

interface Blatt {
  name: string;
  breiten: number[];
  zeilen: Map<number, { zellen: Map<number, Zelle>; hoehe?: number }>;
}

function blatt(name: string, breiten: number[]): Blatt {
  return { name, breiten, zeilen: new Map() };
}

/** Schreibt Zellen ab Spalte `ab` in Zeile `r` (1-basiert). */
function setze(b: Blatt, r: number, ab: number, zellen: Zelle[], hoehe?: number): void {
  const z = b.zeilen.get(r) ?? { zellen: new Map<number, Zelle>() };
  zellen.forEach((c, i) => {
    if (c) z.zellen.set(ab + i, c);
  });
  if (hoehe) z.hoehe = hoehe;
  b.zeilen.set(r, z);
}

function blattXml(b: Blatt): string {
  const cols = b.breiten.map((w, i) => `<col min="${i + 1}" max="${i + 1}" width="${w}" customWidth="1"/>`).join('');
  const rows = [...b.zeilen.entries()]
    .sort((x, y) => x[0] - y[0])
    .map(([r, z]) => {
      const zellen = [...z.zellen.entries()]
        .sort((x, y) => x[0] - y[0])
        .map(([c, v]) => {
          const ref = `${spalte(c)}${r}`;
          const s = v!.s ? ` s="${v!.s}"` : '';
          return v!.t === 'n' ? `<c r="${ref}"${s}><v>${v!.v}</v></c>` : `<c r="${ref}"${s} t="inlineStr"><is><t xml:space="preserve">${xml(v!.v)}</t></is></c>`;
        })
        .join('');
      return `<row r="${r}"${z.hoehe ? ` ht="${z.hoehe}" customHeight="1"` : ''}>${zellen}</row>`;
    })
    .join('');
  return (
    '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n' +
    '<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships">' +
    `<sheetViews><sheetView workbookViewId="0"/></sheetViews><sheetFormatPr defaultRowHeight="15"/><cols>${cols}</cols><sheetData>${rows}</sheetData>` +
    '<pageMargins left="0.4" right="0.4" top="0.5" bottom="0.5" header="0.3" footer="0.3"/><pageSetup orientation="landscape" paperSize="9" fitToHeight="0"/>' +
    '</worksheet>'
  );
}

const STYLES =
  '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n' +
  '<styleSheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">' +
  '<numFmts count="2"><numFmt numFmtId="164" formatCode="0.0%"/><numFmt numFmtId="165" formatCode="dd.mm.yyyy"/></numFmts>' +
  '<fonts count="5">' +
  '<font><sz val="11"/><name val="Calibri"/><family val="2"/></font>' +
  '<font><b/><sz val="11"/><name val="Calibri"/><family val="2"/></font>' +
  '<font><b/><sz val="11"/><color rgb="FFFFFFFF"/><name val="Calibri"/><family val="2"/></font>' +
  '<font><b/><sz val="16"/><color rgb="FF457B8F"/><name val="Calibri"/><family val="2"/></font>' +
  '<font><i/><sz val="10"/><color rgb="FF6F6F6F"/><name val="Calibri"/><family val="2"/></font>' +
  '</fonts>' +
  '<fills count="6">' +
  '<fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill>' +
  '<fill><patternFill patternType="solid"><fgColor rgb="FF457B8F"/><bgColor indexed="64"/></patternFill></fill>' +
  '<fill><patternFill patternType="solid"><fgColor rgb="FFD9EAD3"/><bgColor indexed="64"/></patternFill></fill>' +
  '<fill><patternFill patternType="solid"><fgColor rgb="FFFFF2CC"/><bgColor indexed="64"/></patternFill></fill>' +
  '<fill><patternFill patternType="solid"><fgColor rgb="FFF4CCCC"/><bgColor indexed="64"/></patternFill></fill>' +
  '</fills>' +
  '<borders count="1"><border><left/><right/><top/><bottom/><diagonal/></border></borders>' +
  '<cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs>' +
  '<cellXfs count="12">' +
  '<xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0" applyAlignment="1"><alignment vertical="top"/></xf>' + // 0 normal
  '<xf numFmtId="0" fontId="1" fillId="0" borderId="0" xfId="0" applyFont="1" applyAlignment="1"><alignment vertical="top"/></xf>' + // 1 fett
  '<xf numFmtId="164" fontId="0" fillId="0" borderId="0" xfId="0" applyNumberFormat="1" applyAlignment="1"><alignment vertical="top"/></xf>' + // 2 Prozent
  '<xf numFmtId="165" fontId="0" fillId="0" borderId="0" xfId="0" applyNumberFormat="1" applyAlignment="1"><alignment horizontal="left" vertical="top"/></xf>' + // 3 Datum
  '<xf numFmtId="0" fontId="2" fillId="2" borderId="0" xfId="0" applyFont="1" applyFill="1" applyAlignment="1"><alignment vertical="center" wrapText="1"/></xf>' + // 4 Kopf
  '<xf numFmtId="0" fontId="3" fillId="0" borderId="0" xfId="0" applyFont="1"/>' + // 5 Titel
  '<xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0" applyAlignment="1"><alignment vertical="top" wrapText="1"/></xf>' + // 6 Umbruch
  '<xf numFmtId="0" fontId="0" fillId="3" borderId="0" xfId="0" applyFill="1" applyAlignment="1"><alignment horizontal="center" vertical="top"/></xf>' + // 7 grün
  '<xf numFmtId="0" fontId="0" fillId="4" borderId="0" xfId="0" applyFill="1" applyAlignment="1"><alignment horizontal="center" vertical="top"/></xf>' + // 8 gelb
  '<xf numFmtId="0" fontId="0" fillId="5" borderId="0" xfId="0" applyFill="1" applyAlignment="1"><alignment horizontal="center" vertical="top"/></xf>' + // 9 rot
  '<xf numFmtId="164" fontId="1" fillId="0" borderId="0" xfId="0" applyNumberFormat="1" applyFont="1" applyAlignment="1"><alignment horizontal="left" vertical="top"/></xf>' + // 10 Prozent fett
  '<xf numFmtId="0" fontId="4" fillId="0" borderId="0" xfId="0" applyFont="1"/>' + // 11 Hinweis
  '</cellXfs>' +
  '<cellStyles count="1"><cellStyle name="Normal" xfId="0" builtinId="0"/></cellStyles>' +
  '</styleSheet>';

// ---------- Blätter ----------

const ZIEL_SPALTEN: [string, number][] = [
  ['Nr.', 5],
  ['Bereich', 18],
  ['Ziel', 30],
  ['Messgröße und Nachweis (was zählt?)', 30],
  ['Zieltyp', 9],
  ['Zielwert (nur Menge)', 10],
  ['Einheit', 9],
  ['Stichtag', 11],
  ['Gewicht', 9],
  ['120 % – übertroffen, wenn …', 26],
  ['100 % – erfüllt, wenn …', 26],
  ['50 % – teilweise, wenn …', 26],
  ['Abnahme durch', 16],
  ['Ist aus Nachweisen', 11],
  ['Ist manuell (optional)', 11],
  ['Ist', 10],
  ['Bewertete Stufe (nur Stufe)', 18],
  ['Einschätzung (nur Stufe, unterjährig)', 14],
  ['Zielerreichung', 12],
  ['Gewichtet', 10],
  ['Ampel', 9],
  ['Kommentar', 30],
];

const stufeText = (s: string | null) => STUFEN.find((x) => x.schluessel === s)?.bezeichnung ?? '';

function blattZielkarte(d: ZielkarteDetail): Blatt {
  const b = blatt(
    'Zielkarte',
    ZIEL_SPALTEN.map(([, w]) => w),
  );
  const { karte, ergebnis: e } = d;
  setze(b, 1, 1, [T(`Zielkarte ${karte.zeitraum_von.slice(0, 4)}`, ST.titel)], 24);
  setze(b, 2, 1, [T('Zielvereinbarung · vertraulich', ST.hinweis)]);

  const links: [string, Zelle][] = [
    ['Name', T(d.person.name)],
    ['Funktion', T(karte.funktion)],
    ['Abteilung', T(karte.abteilung)],
    ['Führungskraft', T(karte.fuehrungskraft)],
    ['Zeitraum von', D(karte.zeitraum_von)],
    ['Zeitraum bis', D(karte.zeitraum_bis)],
    ['Stand per', D(d.stand)],
    ['Vereinbart am', D(karte.vereinbart_am)],
  ];
  const rechts: [string, Zelle][] = [
    ['Summe Gewichte', P(e.summe_gewichte, ST.prozentFett)],
    ['Prüfung', T(e.gewichte_ok ? 'Gewichte ergeben 100 %' : 'Gewichte ergeben nicht 100 %, bitte anpassen')],
    ['Zielerreichung der bisher bewerteten Ziele', e.zielerreichung_bewertet === null ? T('–') : P(e.zielerreichung_bewertet, ST.prozentFett)],
    ['Gesamtzielerreichung (offene Ziele zählen 0 %)', P(e.gesamtzielerreichung, ST.prozentFett)],
    ['Ampel grün / gelb / rot', T(`${e.ampel_zaehlung.gruen} / ${e.ampel_zaehlung.gelb} / ${e.ampel_zaehlung.rot}`, ST.fett)],
    ['Unbestätigte Nachweise', N(e.unbestaetigt)],
    ['Status', T(STATUS_TEXT[karte.status])],
  ];
  if (karte.status === 'abgeschlossen') {
    rechts.push(['Abgeschlossen am', D(karte.abgeschlossen_am)]);
    rechts.push(['Festgeschriebenes Ergebnis', P(karte.ergebnis_gesamt, ST.prozentFett)]);
  }
  links.forEach(([l, v], i) => setze(b, 4 + i, 1, [T(l, ST.fett), v]));
  rechts.forEach(([l, v], i) => setze(b, 4 + i, 10, [T(l, ST.fett), null, null, v]));

  const kopf = 4 + Math.max(links.length, rechts.length) + 2;
  setze(b, kopf - 1, 1, [T('Ziele', ST.fett)]);
  setze(b, kopf - 1, 14, [T('Stand und Bewertung', ST.fett)]);
  setze(
    b,
    kopf,
    1,
    ZIEL_SPALTEN.map(([t]) => T(t, ST.kopf)),
    32,
  );
  for (let nr = 1; nr <= 8; nr++) {
    const r = kopf + nr;
    const i = d.ziele.findIndex((z) => z.nr === nr);
    if (i < 0) {
      setze(b, r, 1, [N(nr)]);
      continue;
    }
    const z = d.ziele[i];
    const ez = e.ziele[i];
    const menge = z.zieltyp === 'menge';
    setze(b, r, 1, [
      N(z.nr),
      T(z.bereich, ST.umbruch),
      T(z.ziel, ST.umbruch),
      T(z.messgroesse_nachweis, ST.umbruch),
      T(menge ? 'Menge' : 'Stufe'),
      N(z.zielwert),
      T(z.einheit),
      D(z.stichtag),
      P(z.gewicht),
      T(z.stufe_120, ST.umbruch),
      T(z.stufe_100, ST.umbruch),
      T(z.stufe_50, ST.umbruch),
      T(z.abnahme_durch, ST.umbruch),
      menge ? N(istVon({ ...z, ist_manuell: null }, d.nachweise)) : null,
      N(z.ist_manuell),
      N(ez.ist),
      T(stufeText(z.bewertete_stufe)),
      T(z.einschaetzung ? AMPEL_TEXT[z.einschaetzung] : ''),
      P(ez.zielerreichung),
      P(ez.gewichtet),
      ez.ampel ? T(AMPEL_TEXT[ez.ampel], AMPEL_STIL[ez.ampel]) : null,
      T(z.kommentar, ST.umbruch),
    ]);
  }
  return b;
}

function blattNachweise(d: ZielkarteDetail, s: Stammdaten): Blatt {
  const spalten: [string, number][] = [
    ['Datum', 11],
    ['Ziel-Nr.', 8],
    ['Art', 26],
    ['Titel / Beschreibung', 40],
    ['Link / Fundstelle', 30],
    ['Punkte laut Katalog', 10],
    ['Wert manuell', 10],
    ['Wert', 10],
    ['Erfasst von', 18],
    ['Herkunft', 24],
    ['Bestätigt', 10],
    ['Bestätigt von / am', 24],
    ['Ablehnungsgrund', 30],
  ];
  const b = blatt(
    'Nachweise',
    spalten.map(([, w]) => w),
  );
  setze(b, 1, 1, [T('Nachweise', ST.titel)], 24);
  setze(b, 2, 1, [T('Jeder Beleg einzeln mit Fundstelle. In die Zielkarte fließen nur bestätigte Nachweise; KI-Vorschläge gelten bis zur Bestätigung als ungeprüft.', ST.hinweis)]);
  setze(
    b,
    4,
    1,
    spalten.map(([t]) => T(t, ST.kopf)),
    32,
  );
  const nr = new Map(d.ziele.map((z) => [z.id, z.nr]));
  d.nachweise.forEach((n, i) => {
    const katalog = n.art === ART_MANUELL ? undefined : s.punktekatalog.find((p) => p.art === n.art);
    const manuell = !katalog || katalog.punkte !== n.wert;
    const von = [n.bestaetigt_von, n.bestaetigt_am ? n.bestaetigt_am.slice(8, 10) + '.' + n.bestaetigt_am.slice(5, 7) + '.' + n.bestaetigt_am.slice(0, 4) : '']
      .filter(Boolean)
      .join(' ');
    setze(b, 5 + i, 1, [
      D(n.datum),
      N(nr.get(n.ziel_id)),
      T(n.art, ST.umbruch),
      T(n.titel, ST.umbruch),
      T(n.fundstelle, ST.umbruch),
      N(katalog?.punkte ?? 0),
      manuell ? N(n.wert) : null,
      N(n.wert),
      T(n.erfasst_von),
      T(HERKUNFT_TEXT[n.herkunft]),
      n.bestaetigt === null ? null : n.bestaetigt ? T('ja', ST.gruen) : T('nein', ST.rot),
      T(von),
      T(n.ablehnungsgrund, ST.umbruch),
    ]);
  });
  return b;
}

function blattVerlauf(d: ZielkarteDetail): Blatt {
  const spalten: [string, number][] = [
    ['Datum', 11],
    ['Anlass', 20],
    ['Ziel-Nr. (leer = alle)', 10],
    ['Stand / Einschätzung', 50],
    ['Vereinbarte Maßnahme', 36],
    ['Wer', 16],
    ['Bis', 11],
    ['Herkunft', 24],
    ['Erfasst von', 18],
  ];
  const b = blatt(
    'Verlauf',
    spalten.map(([, w]) => w),
  );
  setze(b, 1, 1, [T('Verlauf', ST.titel)], 24);
  setze(b, 2, 1, [T('Gespräche, Zwischenstände und Zielanpassungen.', ST.hinweis)]);
  setze(
    b,
    4,
    1,
    spalten.map(([t]) => T(t, ST.kopf)),
    32,
  );
  const nr = new Map(d.ziele.map((z) => [z.id, z.nr]));
  const chronologisch = [...d.verlauf].sort((a, x) => a.datum.localeCompare(x.datum) || a.id - x.id);
  chronologisch.forEach((v, i) =>
    setze(b, 5 + i, 1, [
      D(v.datum),
      T(ANLASS_TEXT[v.anlass]),
      v.ziel_id !== null ? N(nr.get(v.ziel_id)) : null,
      T(v.stand, ST.umbruch),
      T(v.massnahme, ST.umbruch),
      T(v.wer),
      D(v.bis),
      T(HERKUNFT_TEXT[v.herkunft]),
      T(v.erstellt_von),
    ]),
  );
  return b;
}

function blattPunktekatalog(s: Stammdaten): Blatt {
  const b = blatt('Punktekatalog', [36, 10, 70]);
  setze(b, 1, 1, [T('Punktekatalog', ST.titel)], 24);
  setze(b, 3, 1, [T('Art', ST.kopf), T('Punkte', ST.kopf), T('Was zählt?', ST.kopf)], 20);
  s.punktekatalog.forEach((p, i) => setze(b, 4 + i, 1, [T(p.art + (p.aktiv === false ? ' (nicht mehr aktiv)' : ''), ST.umbruch), N(p.punkte), T(p.was_zaehlt, ST.umbruch)]));
  return b;
}

// ---------- Arbeitsmappe ----------

export function zielkarteExcel(d: ZielkarteDetail, s: Stammdaten, jetzt = new Date()): Buffer {
  const blaetter = [blattZielkarte(d), blattNachweise(d, s), blattVerlauf(d), blattPunktekatalog(s)];
  const kopf = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n';
  const dateien: { name: string; daten: Buffer }[] = [
    {
      name: '[Content_Types].xml',
      daten: Buffer.from(
        kopf +
          '<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">' +
          '<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>' +
          '<Default Extension="xml" ContentType="application/xml"/>' +
          '<Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/>' +
          blaetter
            .map((_, i) => `<Override PartName="/xl/worksheets/sheet${i + 1}.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>`)
            .join('') +
          '<Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/>' +
          '</Types>',
      ),
    },
    {
      name: '_rels/.rels',
      daten: Buffer.from(
        kopf +
          '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">' +
          '<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/>' +
          '</Relationships>',
      ),
    },
    {
      name: 'xl/workbook.xml',
      daten: Buffer.from(
        kopf +
          '<workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships">' +
          '<bookViews><workbookView/></bookViews><sheets>' +
          blaetter.map((b, i) => `<sheet name="${xml(b.name)}" sheetId="${i + 1}" r:id="rId${i + 1}"/>`).join('') +
          '</sheets></workbook>',
      ),
    },
    {
      name: 'xl/_rels/workbook.xml.rels',
      daten: Buffer.from(
        kopf +
          '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">' +
          blaetter
            .map(
              (_, i) =>
                `<Relationship Id="rId${i + 1}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet${i + 1}.xml"/>`,
            )
            .join('') +
          `<Relationship Id="rId${blaetter.length + 1}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/>` +
          '</Relationships>',
      ),
    },
    { name: 'xl/styles.xml', daten: Buffer.from(STYLES) },
    ...blaetter.map((b, i) => ({ name: `xl/worksheets/sheet${i + 1}.xml`, daten: Buffer.from(blattXml(b)) })),
  ];
  return zip(dateien, jetzt);
}

/** Dateiname ohne Sonderzeichen, z. B. Zielkarte_2027_Martina_Muster.xlsx */
export function excelDateiname(d: ZielkarteDetail): string {
  const name = d.person.name
    .replace(/ä/g, 'ae')
    .replace(/ö/g, 'oe')
    .replace(/ü/g, 'ue')
    .replace(/Ä/g, 'Ae')
    .replace(/Ö/g, 'Oe')
    .replace(/Ü/g, 'Ue')
    .replace(/ß/g, 'ss')
    .normalize('NFKD')
    .replace(/[^A-Za-z0-9]+/g, '_')
    .replace(/^_+|_+$/g, '')
    .slice(0, 60);
  return `Zielkarte_${d.karte.zeitraum_von.slice(0, 4)}${name ? `_${name}` : ''}.xlsx`;
}

export const XLSX_TYP = 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';
