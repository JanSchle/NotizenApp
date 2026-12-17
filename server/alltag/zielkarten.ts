// Modul „Zielkarten“: Zielvereinbarung je Mitarbeiter und Zeitraum (Ausbaustufe 1) mit Zielen, Nachweisen,
// Verlauf, Auswertung (Ampel, Summen) und Excel-Export. REST-Routen, OpenAPI-Beschreibung und MCP-Werkzeuge.
//
// Zugriff: Funktion „zielkarten“ muss eingeschaltet sein (Opt-in je Benutzer), API-Tokens brauchen das Recht
// „vertraulich“. Stufen bewerten, Einschätzung, abschließen, zurücksetzen und löschen nur aus einer Sitzung;
// die KI (MCP) liest und legt Nachweise und Verlaufseinträge nur als Vorschlag an. Datenschicht: zielkarten-daten.ts.

import type { AngemeldeteAnfrage } from '../app.ts';
import type { McpKontext } from '../mcp.ts';
import type { Doku } from '../openapi.ts';
import type { AlltagModul } from './basis.ts';
import { heute } from '../../shared/dates.ts';
import { AMPEL_TEXT, ANLASS_TEXT, HERKUNFT_TEXT, prozent, STATUS_TEXT, STUFEN, type Anlass, type KartenStatus } from '../../shared/zielkarten.ts';
import { Fehler } from '../repo.ts';
import * as z from './zielkarten-daten.ts';
import { deDatum, kurzErgebnis, pz, type Akteur } from './zielkarten-daten.ts';
import { excelDateiname, XLSX_TYP, zielkarteExcel } from './zielkarten-excel.ts';

// ---------- Hilfen ----------

/** Akteur aus einer REST-Anfrage: Sitzung = Anzeigename, Token = „KI-Assistent (<Zugang>)“. */
export function akteurAus(c: AngemeldeteAnfrage): Akteur {
  if (c.api) return { name: `KI-Assistent (${c.api.name})`, bestaetiger: `${c.sitzung.benutzername} über ${c.api.name}`, sitzung: false };
  const n = c.sitzung.anzeigename || c.sitzung.benutzername;
  return { name: n, bestaetiger: n, sitzung: true };
}

const mcpAkteur = (c: McpKontext): Akteur => {
  const zugang = c.k.zugang?.name ?? 'MCP';
  return { name: `KI-Assistent (${zugang})`, bestaetiger: `${c.benutzer} über ${zugang}`, sitzung: false };
};

const id = (s: string) => {
  const n = Number(s);
  if (!Number.isInteger(n) || n <= 0) throw new Fehler(400, 'Ungültige ID');
  return n;
};

const STATUS: KartenStatus[] = ['entwurf', 'vereinbart', 'abgeschlossen'];

function filterAus(q: URLSearchParams): z.Filter {
  const f: z.Filter = {};
  const jahr = q.get('jahr');
  if (jahr) {
    const n = Number(jahr);
    if (!Number.isInteger(n) || n < 2000 || n > 2200) throw new Fehler(400, 'jahr: vierstellige Jahreszahl');
    f.jahr = n;
  }
  const person = q.get('person');
  if (person) f.person = id(person);
  const status = q.get('status');
  if (status) {
    if (!STATUS.includes(status as KartenStatus)) throw new Fehler(400, `status: ${STATUS.join(', ')}`);
    f.status = status as KartenStatus;
  }
  return f;
}

// ---------- OpenAPI ----------

const json = (schema: Record<string, unknown>, description = 'OK') => ({ description, content: { 'application/json': { schema } } });
const OBJ = { type: 'object' };
const SCHUTZ =
  'Nur bei eingeschalteter Funktion „Zielkarten“ (sonst 403) und nur aus einer Sitzung oder mit API-Token mit Recht „vertraulich“ (sonst 403). Jeder Benutzer sieht nur eigene Zielkarten.';
const NUR_SITZUNG = 'Nur aus der angemeldeten Oberfläche, nie mit API-Token.';
const ZIEL_FELDER = {
  type: 'object',
  properties: {
    nr: { type: 'integer', minimum: 1, maximum: 8, description: 'Standard: nächste freie Nummer' },
    bereich: { type: 'string', maxLength: 2000 },
    ziel: { type: 'string', maxLength: 2000 },
    messgroesse_nachweis: { type: 'string', maxLength: 2000 },
    zieltyp: { type: 'string', enum: ['menge', 'stufe'] },
    zielwert: { type: ['number', 'null'], exclusiveMinimum: 0, description: 'nur bei Menge' },
    einheit: { type: 'string' },
    stichtag: { type: ['string', 'null'], format: 'date' },
    gewicht: { type: 'number', minimum: 0, maximum: 1, description: 'Anteil, 0,15 = 15 %' },
    stufe_120: { type: 'string' },
    stufe_100: { type: 'string' },
    stufe_50: { type: 'string' },
    abnahme_durch: { type: 'string' },
    ist_manuell: { type: ['number', 'null'], description: 'nur bei Menge; Vorrang vor der Summe der Nachweise' },
    bewertete_stufe: { type: ['string', 'null'], enum: ['uebertroffen', 'erfuellt', 'teilweise', 'nicht_erfuellt', null], description: NUR_SITZUNG },
    einschaetzung: { type: ['string', 'null'], enum: ['gruen', 'gelb', 'rot', null], description: `unterjährig, nur Stufenziele. ${NUR_SITZUNG}` },
    kommentar: { type: 'string' },
    grund: { type: 'string', description: 'Pflicht nach der Vereinbarung bei Änderungen an vereinbarten Feldern' },
  },
};
const ID_KARTE = 'Zielkarte';

const doku: Record<string, Doku> = {
  'GET /api/zielkarten': {
    tag: ID_KARTE,
    summary: 'Übersicht der eigenen Zielkarten mit Auswertung (Ampel, Summen, unbestätigte Nachweise, Stichtage in 30 Tagen)',
    description: SCHUTZ,
    parameters: [
      { name: 'jahr', in: 'query', schema: { type: 'integer' } },
      { name: 'person', in: 'query', schema: { type: 'integer' }, description: 'Id der Person' },
      { name: 'status', in: 'query', schema: { type: 'string', enum: STATUS } },
    ],
    antwort: { 200: json({ type: 'object', properties: { stand: { type: 'string', format: 'date' }, karten: { type: 'array', items: OBJ } } }) },
  },
  'POST /api/zielkarten': {
    tag: ID_KARTE,
    summary: 'Zielkarte für eine Person mit Beziehung „mitarbeiter“ anlegen (Standard: Kalenderjahr), optional mit Zielen aus der Zielbibliothek',
    description: `${SCHUTZ} Eine Karte je Person und Beginn des Zeitraums, sonst 409.`,
    body: {
      type: 'object',
      required: ['person_id'],
      properties: {
        person_id: { type: 'integer' },
        jahr: { type: 'integer' },
        zeitraum_von: { type: 'string', format: 'date' },
        zeitraum_bis: { type: 'string', format: 'date' },
        funktion: { type: 'string' },
        abteilung: { type: 'string' },
        fuehrungskraft: { type: 'string' },
        bibliothek: { type: 'array', items: { type: 'integer' }, maxItems: 8, description: 'Indizes in stammdaten.zielbibliothek' },
      },
    },
    antwort: { 201: json(OBJ, 'Angelegt (ZielkarteDetail)') },
  },
  'GET /api/zielkarten/{id}': {
    tag: ID_KARTE,
    summary: 'Zielkarte mit Zielen, Nachweisen, Verlauf (neueste zuerst) und Auswertung',
    description: SCHUTZ,
    parameters: [{ name: 'stand', in: 'query', schema: { type: 'string', format: 'date' }, description: 'Stichtag der Auswertung; Standard stand_per der Karte, sonst heute' }],
    antwort: { 200: json(OBJ) },
  },
  'PATCH /api/zielkarten/{id}': {
    tag: ID_KARTE,
    summary: 'Kopf der Zielkarte ändern: stand_per, funktion, abteilung, fuehrungskraft; Zeitraum nur im Entwurf',
    description: `${SCHUTZ} Abgeschlossene Karten: 409.`,
    body: {
      type: 'object',
      properties: {
        stand_per: { type: ['string', 'null'], format: 'date' },
        funktion: { type: 'string' },
        abteilung: { type: 'string' },
        fuehrungskraft: { type: 'string' },
        zeitraum_von: { type: 'string', format: 'date' },
        zeitraum_bis: { type: 'string', format: 'date' },
      },
    },
    antwort: { 200: json(OBJ) },
  },
  'DELETE /api/zielkarten/{id}': {
    tag: ID_KARTE,
    summary: 'Zielkarte mit Zielen, Nachweisen und Verlauf löschen',
    description: `${SCHUTZ} ${NUR_SITZUNG}`,
    antwort: { 200: json({ type: 'object', properties: { ok: { const: true } } }) },
  },
  'POST /api/zielkarten/{id}/vereinbaren': {
    tag: ID_KARTE,
    summary: 'Entwurf vereinbaren: erst bei Gewichten von genau 100 %, mindestens einem Ziel, Zielwert bei jedem Mengenziel und Stichtag bei jedem Ziel',
    description: `${SCHUTZ} Setzt vereinbart_am auf heute und trägt „Zielvereinbarung“ in den Verlauf ein.`,
    antwort: { 200: json(OBJ) },
  },
  'POST /api/zielkarten/{id}/abschliessen': {
    tag: ID_KARTE,
    summary: 'Jahresabschluss: Gesamtzielerreichung festschreiben, Verlauf „Jahresabschluss“, Eintrag in der Personalakte; danach nur lesbar',
    description: `${SCHUTZ} ${NUR_SITZUNG}`,
    antwort: { 200: json(OBJ) },
  },
  'POST /api/zielkarten/{id}/zuruecksetzen': {
    tag: ID_KARTE,
    summary: 'Status zurücksetzen (abgeschlossen → vereinbart, vereinbart → Entwurf) mit Grund im Verlauf',
    description: `${SCHUTZ} ${NUR_SITZUNG}`,
    body: { type: 'object', required: ['grund'], properties: { grund: { type: 'string' } } },
    antwort: { 200: json(OBJ) },
  },
  'POST /api/zielkarten/{id}/ziele': {
    tag: ID_KARTE,
    summary: 'Ziel anlegen (höchstens 8), auch aus der Zielbibliothek ({bibliothek: index}); nach der Vereinbarung mit Grund',
    description: SCHUTZ,
    body: { ...ZIEL_FELDER, properties: { ...ZIEL_FELDER.properties, bibliothek: { type: 'integer', description: 'Index in stammdaten.zielbibliothek' } } },
    antwort: { 201: json(OBJ, 'Angelegt (Ziel)') },
  },
  'PATCH /api/ziele/{id}': {
    tag: ID_KARTE,
    summary: 'Ziel ändern; nach der Vereinbarung brauchen Änderungen an vereinbarten Feldern einen Grund und erscheinen als „Zielanpassung“ im Verlauf',
    description: `${SCHUTZ} Vereinbarte Felder: ziel, messgroesse_nachweis, zieltyp, zielwert, einheit, stichtag, gewicht, stufe_120/100/50, abnahme_durch. ist_manuell und kommentar ohne Grund. bewertete_stufe und einschaetzung: ${NUR_SITZUNG}`,
    body: ZIEL_FELDER,
    antwort: { 200: json(OBJ, 'Ziel') },
  },
  'DELETE /api/ziele/{id}': {
    tag: ID_KARTE,
    summary: 'Ziel löschen (mit seinen Nachweisen); nach der Vereinbarung mit Grund (?grund=)',
    description: SCHUTZ,
    parameters: [{ name: 'grund', in: 'query', schema: { type: 'string' } }],
    antwort: { 200: json({ type: 'object', properties: { ok: { const: true } } }) },
  },
  'POST /api/ziele/{id}/nachweise': {
    tag: ID_KARTE,
    summary: 'Nachweis erfassen; Wert: angegeben vor Punktekatalog (beim Anlegen festgeschrieben). Zählt erst nach Bestätigung',
    description: `${SCHUTZ} Herkunft Standard: aus der Sitzung fakt_eigen, mit API-Token ki_vorschlag. bestaetigen: true ${NUR_SITZUNG}`,
    body: {
      type: 'object',
      required: ['art', 'titel'],
      properties: {
        datum: { type: 'string', format: 'date', description: 'Standard heute' },
        art: { type: 'string', description: 'Art aus dem Punktekatalog oder „Wert (manuell)“ (dann ist wert Pflicht)' },
        titel: { type: 'string' },
        fundstelle: { type: 'string' },
        wert: { type: 'number' },
        herkunft: { type: 'string', enum: ['fakt_eigen', 'fakt_system', 'ki_vorschlag'] },
        bestaetigen: { type: 'boolean' },
      },
    },
    antwort: { 201: json(OBJ, 'Angelegt (Nachweis)') },
  },
  'PATCH /api/nachweise/{id}': {
    tag: ID_KARTE,
    summary: 'Nachweis ändern (datum, art, titel, fundstelle, wert); über API-Token wird ein schon entschiedener Nachweis wieder offen',
    description: SCHUTZ,
    body: { type: 'object', properties: { datum: { type: 'string', format: 'date' }, art: { type: 'string' }, titel: { type: 'string' }, fundstelle: { type: 'string' }, wert: { type: 'number' } } },
    antwort: { 200: json(OBJ, 'Nachweis') },
  },
  'DELETE /api/nachweise/{id}': {
    tag: ID_KARTE,
    summary: 'Nachweis löschen (über API-Token nur offene)',
    description: SCHUTZ,
    antwort: { 200: json({ type: 'object', properties: { ok: { const: true } } }) },
  },
  'POST /api/nachweise/{id}/bestaetigen': {
    tag: ID_KARTE,
    summary: 'Nachweis bestätigen: zählt ab sofort ins Ist; Herkunft bleibt',
    description: `${SCHUTZ} Mit API-Token nur mit {ausdruecklich: true} nach ausdrücklicher Bestätigung durch den Benutzer.`,
    body: { type: 'object', properties: { ausdruecklich: { type: 'boolean' } } },
    antwort: { 200: json(OBJ, 'Nachweis') },
  },
  'POST /api/nachweise/{id}/ablehnen': {
    tag: ID_KARTE,
    summary: 'Nachweis ablehnen (mit Grund); zählt nicht',
    description: SCHUTZ,
    body: { type: 'object', required: ['grund'], properties: { grund: { type: 'string' } } },
    antwort: { 200: json(OBJ, 'Nachweis') },
  },
  'POST /api/zielkarten/{id}/verlauf': {
    tag: ID_KARTE,
    summary: 'Verlaufseintrag (Gespräch, Zwischenstand, Maßnahme); mit als_aufgabe wird die Maßnahme eine Aufgabe (Person der Karte, Tag ziel<Jahr>, immer vertraulich)',
    description: `${SCHUTZ} Herkunft Standard wie bei Nachweisen.`,
    body: {
      type: 'object',
      required: ['anlass'],
      properties: {
        datum: { type: 'string', format: 'date' },
        anlass: { type: 'string', enum: Object.keys(ANLASS_TEXT) },
        ziel_id: { type: ['integer', 'null'] },
        stand: { type: 'string' },
        massnahme: { type: 'string' },
        wer: { type: 'string' },
        bis: { type: ['string', 'null'], format: 'date' },
        als_aufgabe: { type: 'boolean' },
        herkunft: { type: 'string', enum: ['fakt_eigen', 'fakt_system', 'ki_vorschlag'] },
      },
    },
    antwort: { 201: json(OBJ, 'Angelegt (ZielVerlauf)') },
  },
  'DELETE /api/ziel-verlauf/{id}': {
    tag: ID_KARTE,
    summary: 'Verlaufseintrag löschen; Zielanpassung, Zielvereinbarung und Jahresabschluss gehören zum Protokoll (409)',
    description: `${SCHUTZ} ${NUR_SITZUNG}`,
    antwort: { 200: json({ type: 'object', properties: { ok: { const: true } } }) },
  },
  'GET /api/zielkarten/{id}/excel': {
    tag: ID_KARTE,
    summary: 'Zielkarte als Excel (.xlsx) mit den Blättern Zielkarte, Nachweise, Verlauf und Punktekatalog; nur Werte, keine Formeln',
    description: SCHUTZ,
    parameters: [{ name: 'stand', in: 'query', schema: { type: 'string', format: 'date' } }],
    antwort: { 200: { description: 'Arbeitsmappe', content: { [XLSX_TYP]: { schema: { type: 'string', format: 'binary' } } } } },
  },
  'GET /api/zielkarten-stammdaten': {
    tag: ID_KARTE,
    summary: 'Stammdaten (global): Bereiche, Punktekatalog, Zielbibliothek; ohne gespeicherte Werte die neutralen Startwerte',
    description: SCHUTZ,
    antwort: { 200: json(OBJ) },
  },
  'PUT /api/zielkarten-stammdaten': {
    tag: ID_KARTE,
    summary: 'Stammdaten ersetzen (geprüft); nur Admins',
    description: `${SCHUTZ} ${NUR_SITZUNG}`,
    body: { type: 'object', required: ['bereiche', 'punktekatalog', 'zielbibliothek'] },
    antwort: { 200: json(OBJ) },
  },
};

// ---------- MCP: Kurzformen ----------

const zeitraum = (von: string, bis: string) => `${deDatum(von)} – ${deDatum(bis)}`;

function kompaktDetail(d: ReturnType<typeof z.detail>) {
  const nr = new Map(d.ziele.map((x) => [x.id, x.nr]));
  return {
    id: d.karte.id,
    person: d.person.name,
    zeitraum: zeitraum(d.karte.zeitraum_von, d.karte.zeitraum_bis),
    status: STATUS_TEXT[d.karte.status],
    ...(d.karte.vereinbart_am ? { vereinbart_am: d.karte.vereinbart_am } : {}),
    ...(d.karte.abgeschlossen_am ? { abgeschlossen_am: d.karte.abgeschlossen_am, ergebnis_festgeschrieben: prozent(d.karte.ergebnis_gesamt) } : {}),
    ...(d.karte.funktion ? { funktion: d.karte.funktion } : {}),
    ...(d.karte.abteilung ? { abteilung: d.karte.abteilung } : {}),
    ...(d.karte.fuehrungskraft ? { fuehrungskraft: d.karte.fuehrungskraft } : {}),
    stand: d.stand,
    summen: kurzErgebnis(d.ergebnis),
    ziele: d.ziele.map((x, i) => {
      const e = d.ergebnis.ziele[i];
      return {
        id: x.id,
        nr: x.nr,
        ...(x.bereich ? { bereich: x.bereich } : {}),
        ziel: x.ziel,
        zieltyp: x.zieltyp,
        ...(x.messgroesse_nachweis ? { messgroesse_nachweis: x.messgroesse_nachweis } : {}),
        ...(x.zielwert !== null ? { zielwert: x.zielwert } : {}),
        ...(x.einheit ? { einheit: x.einheit } : {}),
        ...(x.stichtag ? { stichtag: x.stichtag } : {}),
        gewicht: pz(x.gewicht),
        ...(x.stufe_120 || x.stufe_100 || x.stufe_50 ? { stufen: { '120 %': x.stufe_120, '100 %': x.stufe_100, '50 %': x.stufe_50 } } : {}),
        ...(x.abnahme_durch ? { abnahme_durch: x.abnahme_durch } : {}),
        ...(e.ist !== null ? { ist: e.ist } : {}),
        ...(x.ist_manuell !== null ? { ist_manuell: true } : {}),
        zielerreichung: prozent(e.zielerreichung),
        gewichtet: prozent(e.gewichtet),
        ampel: e.ampel ? AMPEL_TEXT[e.ampel] : 'keine',
        ...(x.bewertete_stufe ? { bewertete_stufe: STUFEN.find((s) => s.schluessel === x.bewertete_stufe)?.bezeichnung } : {}),
        ...(x.einschaetzung ? { einschaetzung: AMPEL_TEXT[x.einschaetzung] } : {}),
        ...(e.unbestaetigt ? { unbestaetigte_nachweise: e.unbestaetigt } : {}),
        ...(x.kommentar ? { kommentar: x.kommentar } : {}),
      };
    }),
    offene_nachweise: d.nachweise
      .filter((n) => n.bestaetigt === null)
      .map((n) => ({ id: n.id, ziel_nr: nr.get(n.ziel_id), datum: n.datum, art: n.art, titel: n.titel, wert: n.wert, herkunft: HERKUNFT_TEXT[n.herkunft] })),
    letzte_verlaufseintraege: d.verlauf.slice(0, 10).map((v) => ({
      id: v.id,
      datum: v.datum,
      anlass: ANLASS_TEXT[v.anlass],
      ...(v.ziel_id !== null ? { ziel_nr: nr.get(v.ziel_id) } : {}),
      ...(v.stand ? { stand: v.stand } : {}),
      ...(v.massnahme ? { massnahme: v.massnahme } : {}),
      ...(v.wer ? { wer: v.wer } : {}),
      ...(v.bis ? { bis: v.bis } : {}),
      herkunft: HERKUNFT_TEXT[v.herkunft],
      ...(v.aufgabe_id ? { aufgabe_id: v.aufgabe_id } : {}),
    })),
  };
}

const ANLAESSE = Object.keys(ANLASS_TEXT) as Anlass[];

export const modul: AlltagModul = {
  name: 'zielkarten',
  doku,

  routen: (r) => {
    r.voll('GET', '/api/zielkarten', (c) => ({ json: z.uebersicht(c.k, filterAus(c.query)) }));
    r.voll('POST', '/api/zielkarten', async (c) => {
      z.pruefeZugriff(c.k);
      return { status: 201, json: z.legeKarte(c.k, await c.body()) };
    });
    r.voll('GET', '/api/zielkarten/:id', (c) => ({ json: z.detail(c.k, id(c.params.id), c.query.get('stand')) }));
    r.voll('PATCH', '/api/zielkarten/:id', async (c) => {
      z.pruefeZugriff(c.k);
      return { json: z.aendereKarte(c.k, id(c.params.id), await c.body()) };
    });
    r.nurSitzung('DELETE', '/api/zielkarten/:id', (c) => {
      z.loescheKarte(c.k, id(c.params.id), akteurAus(c));
      return { json: { ok: true } };
    });
    r.voll('POST', '/api/zielkarten/:id/vereinbaren', (c) => ({ json: z.vereinbaren(c.k, id(c.params.id), akteurAus(c)) }));
    r.nurSitzung('POST', '/api/zielkarten/:id/abschliessen', (c) => ({ json: z.abschliessen(c.k, id(c.params.id), akteurAus(c)) }));
    r.nurSitzung('POST', '/api/zielkarten/:id/zuruecksetzen', async (c) => {
      z.pruefeZugriff(c.k);
      return { json: z.zuruecksetzen(c.k, id(c.params.id), await c.body(), akteurAus(c)) };
    });
    r.voll('POST', '/api/zielkarten/:id/ziele', async (c) => {
      z.pruefeZugriff(c.k);
      return { status: 201, json: z.legeZiel(c.k, id(c.params.id), await c.body(), akteurAus(c)) };
    });
    r.voll('PATCH', '/api/ziele/:id', async (c) => {
      z.pruefeZugriff(c.k);
      return { json: z.aendereZiel(c.k, id(c.params.id), await c.body(), akteurAus(c)) };
    });
    r.voll('DELETE', '/api/ziele/:id', (c) => {
      z.loescheZiel(c.k, id(c.params.id), c.query.get('grund') ?? undefined, akteurAus(c));
      return { json: { ok: true } };
    });
    r.voll('POST', '/api/ziele/:id/nachweise', async (c) => {
      z.pruefeZugriff(c.k);
      return { status: 201, json: z.legeNachweis(c.k, id(c.params.id), await c.body(), akteurAus(c)) };
    });
    r.voll('PATCH', '/api/nachweise/:id', async (c) => {
      z.pruefeZugriff(c.k);
      return { json: z.aendereNachweis(c.k, id(c.params.id), await c.body(), akteurAus(c)) };
    });
    r.voll('DELETE', '/api/nachweise/:id', (c) => {
      z.loescheNachweis(c.k, id(c.params.id), akteurAus(c));
      return { json: { ok: true } };
    });
    r.voll('POST', '/api/nachweise/:id/bestaetigen', async (c) => {
      z.pruefeZugriff(c.k);
      const b = (await c.body()) ?? {};
      return { json: z.bestaetigeNachweis(c.k, id(c.params.id), b?.ausdruecklich === true, akteurAus(c)) };
    });
    r.voll('POST', '/api/nachweise/:id/ablehnen', async (c) => {
      z.pruefeZugriff(c.k);
      return { json: z.lehneNachweisAb(c.k, id(c.params.id), await c.body(), akteurAus(c)) };
    });
    r.voll('POST', '/api/zielkarten/:id/verlauf', async (c) => {
      z.pruefeZugriff(c.k);
      return { status: 201, json: z.legeVerlauf(c.k, id(c.params.id), await c.body(), akteurAus(c)) };
    });
    r.nurSitzung('DELETE', '/api/ziel-verlauf/:id', (c) => {
      z.loescheVerlauf(c.k, id(c.params.id), akteurAus(c));
      return { json: { ok: true } };
    });
    r.voll('GET', '/api/zielkarten/:id/excel', (c) => {
      const d = z.detail(c.k, id(c.params.id), c.query.get('stand'));
      return {
        daten: zielkarteExcel(d, z.leseStammdaten(c.k.db)),
        typ: XLSX_TYP,
        header: { 'Content-Disposition': `attachment; filename="${excelDateiname(d)}"` },
      };
    });
    r.voll('GET', '/api/zielkarten-stammdaten', (c) => ({ json: z.stammdaten(c.k) }));
    r.nurSitzung('PUT', '/api/zielkarten-stammdaten', async (c) => {
      z.pruefeZugriff(c.k);
      if (!c.sitzung.admin) throw new Fehler(403, 'Die Stammdaten der Zielkarten pflegen nur Admins (Verwaltung).');
      return { json: z.speichereStammdaten(c.k.db, await c.body()) };
    });
  },

  werkzeuge: (h) => {
    const karteVon = (c: McpKontext, args: Record<string, unknown>): number => {
      const kid = h.zahl(args, 'zielkarte_id');
      if (kid !== undefined) return kid;
      if (args.person === undefined) throw new Fehler(400, 'zielkarte_id oder person angeben');
      const p = h.personen(c.k).muss(args.person, 'person');
      const jahr = h.zahl(args, 'jahr');
      const karten = z.uebersicht(c.k, { person: p.id, ...(jahr !== undefined ? { jahr } : {}) }).karten;
      if (!karten.length) throw new Fehler(404, `Keine Zielkarte für ${p.name}${jahr ? ` im Jahr ${jahr}` : ''}`);
      if (jahr === undefined) {
        const dieses = karten.filter((x) => x.karte.zeitraum_von.slice(0, 4) === String(new Date().getFullYear()));
        if (dieses.length === 1) return dieses[0].karte.id;
      }
      if (karten.length > 1) throw new Fehler(400, `${p.name} hat mehrere Zielkarten (${karten.map((x) => `${x.karte.id}: ${x.karte.zeitraum_von.slice(0, 4)}`).join(', ')}); bitte jahr oder zielkarte_id angeben`);
      return karten[0].karte.id;
    };
    const ZIEL_EIGENSCHAFTEN = {
      nr: { type: 'integer', minimum: 1, maximum: 8 },
      bereich: { type: 'string' },
      ziel: { type: 'string', description: 'Text des Ziels' },
      messgroesse_nachweis: { type: 'string', description: 'Was zählt? Woran wird es nachgewiesen?' },
      zieltyp: { type: 'string', enum: ['menge', 'stufe'] },
      zielwert: { type: ['number', 'null'], description: 'nur bei Menge, > 0' },
      einheit: { type: 'string', description: 'z. B. Punkte, T€, Anzahl' },
      stichtag: { type: ['string', 'null'], description: 'YYYY-MM-DD oder Kurzform' },
      gewicht: { type: 'number', minimum: 0, maximum: 1, description: 'Anteil 0–1 (0,15 = 15 %); alle Gewichte zusammen 1' },
      stufe_120: { type: 'string', description: '120 % – übertroffen, wenn …' },
      stufe_100: { type: 'string', description: '100 % – erfüllt, wenn …' },
      stufe_50: { type: 'string', description: '50 % – teilweise, wenn …' },
      abnahme_durch: { type: 'string' },
      ist_manuell: { type: ['number', 'null'], description: 'nur Menge; ersetzt die Summe der Nachweise' },
      kommentar: { type: 'string' },
    };
    const zielEingabe = (args: Record<string, unknown>): Record<string, unknown> => {
      if (args.bewertete_stufe !== undefined || args.einschaetzung !== undefined)
        throw new Fehler(403, 'Stufen bewerten und einschätzen geht nur in der Oberfläche der App, nicht über MCP. Die KI bewertet keine Ziele.');
      const e: Record<string, unknown> = {};
      for (const f of Object.keys(ZIEL_EIGENSCHAFTEN)) if (args[f] !== undefined) e[f] = args[f];
      if (args.stichtag !== undefined) e.stichtag = h.datum(args, 'stichtag', heute());
      if (args.grund !== undefined) e.grund = h.text(args, 'grund', 2000);
      if (args.bibliothek !== undefined) e.bibliothek = h.zahl(args, 'bibliothek');
      return e;
    };
    const herkunft = (args: Record<string, unknown>) => (h.bool(args, 'eigene_erfassung') ? 'fakt_eigen' : 'ki_vorschlag');

    return [
      {
        name: 'zielkarten',
        title: 'Zielkarten',
        description:
          'Liste der eigenen Zielkarten (Filter jahr, person, status) mit Gesamtwerten: Summe der Gewichte, Zielerreichung der bisher bewerteten Ziele, Gesamtzielerreichung, Ampel-Zählung, unbestätigte Nachweise. Vertraulich: nur mit Recht „vertraulich“ und eingeschalteter Funktion.',
        recht: 'lesen',
        schreibend: false,
        inputSchema: h.obj({
          jahr: { type: 'integer' },
          person: h.S.person,
          status: { type: 'string', enum: STATUS },
        }),
        aufruf: (args, c) => {
          z.pruefeZugriff(c.k);
          const f: z.Filter = {};
          const jahr = h.zahl(args, 'jahr');
          if (jahr !== undefined) f.jahr = jahr;
          if (args.person !== undefined) f.person = h.personen(c.k).muss(args.person, 'person').id;
          const status = h.text(args, 'status', 20);
          if (status !== undefined) {
            if (!STATUS.includes(status as KartenStatus)) throw new Fehler(400, `status: ${STATUS.join(', ')}`);
            f.status = status as KartenStatus;
          }
          const u = z.uebersicht(c.k, f);
          return {
            stand: u.stand,
            anzahl: u.karten.length,
            karten: u.karten.map((x) => ({
              id: x.karte.id,
              person: x.person.name,
              zeitraum: zeitraum(x.karte.zeitraum_von, x.karte.zeitraum_bis),
              status: STATUS_TEXT[x.karte.status],
              ziele: x.ziele.length,
              ...kurzErgebnis(x.ergebnis),
              ...(x.karte.ergebnis_gesamt !== null ? { ergebnis_festgeschrieben: prozent(x.karte.ergebnis_gesamt) } : {}),
            })),
          };
        },
      },
      {
        name: 'zielkarte',
        title: 'Zielkarte lesen',
        description:
          'Eine Zielkarte (per zielkarte_id oder person und jahr) mit Zielen, berechneten Werten (Ist, Zielerreichung, gewichtet, Ampel), offenen Nachweisen und den letzten Verlaufseinträgen. stand setzt den Stichtag der Auswertung. Vertraulich: nur mit Recht „vertraulich“.',
        recht: 'lesen',
        schreibend: false,
        inputSchema: h.obj({
          zielkarte_id: { type: 'integer' },
          person: h.S.person,
          jahr: { type: 'integer' },
          stand: { type: 'string', description: 'Stichtag der Auswertung (YYYY-MM-DD oder Kurzform); Standard Stand per der Karte, sonst heute' },
        }),
        aufruf: (args, c) => {
          z.pruefeZugriff(c.k);
          const stand = h.datum(args, 'stand', heute());
          return kompaktDetail(z.detail(c.k, karteVon(c, args), stand));
        },
      },
      {
        name: 'zielkarten_uebersicht',
        title: 'Zielkarten: Übersicht aller Mitarbeitenden',
        description:
          'Matrix für alle eigenen Mitarbeitenden eines Jahres (Standard: aktuelles Jahr): je Person die Ziele mit Ampel und Zielerreichung, Zielerreichung bisher, unbestätigte Nachweise und Ziele mit Stichtag in den nächsten 30 Tagen. Kein Ranking. Vertraulich: nur mit Recht „vertraulich“.',
        recht: 'lesen',
        schreibend: false,
        inputSchema: h.obj({ jahr: { type: 'integer' } }),
        aufruf: (args, c) => {
          z.pruefeZugriff(c.k);
          const jahr = h.zahl(args, 'jahr') ?? new Date().getFullYear();
          const u = z.uebersicht(c.k, { jahr });
          return {
            jahr,
            stand: u.stand,
            personen: u.karten
              .slice()
              .sort((a, b) => a.person.name.localeCompare(b.person.name, 'de'))
              .map((x) => ({
                person: x.person.name,
                zielkarte_id: x.karte.id,
                status: STATUS_TEXT[x.karte.status],
                bisher_bewertet: prozent(x.ergebnis.zielerreichung_bewertet),
                gesamt: prozent(x.ergebnis.gesamtzielerreichung),
                ampel: `${x.ergebnis.ampel_zaehlung.gruen} grün / ${x.ergebnis.ampel_zaehlung.gelb} gelb / ${x.ergebnis.ampel_zaehlung.rot} rot`,
                unbestaetigte_nachweise: x.ergebnis.unbestaetigt,
                ziele: x.ziele.map((zz, i) => ({
                  nr: zz.nr,
                  ziel: zz.ziel,
                  ampel: x.ergebnis.ziele[i].ampel ? AMPEL_TEXT[x.ergebnis.ziele[i].ampel!] : 'keine',
                  zielerreichung: prozent(x.ergebnis.ziele[i].zielerreichung),
                })),
                ...(x.stichtage_30.length ? { stichtage_30_tage: x.stichtage_30.map((s) => ({ nr: s.nr, ziel: s.ziel, stichtag: s.stichtag })) } : {}),
              })),
          };
        },
      },
      {
        name: 'zielbibliothek',
        title: 'Zielbibliothek und Punktekatalog',
        description:
          'Vorlagen für Ziele (mit index für zielkarte_anlegen bzw. ziel_aendern), Bereiche und den Punktekatalog (Punkte je Veröffentlichungsart). suche filtert nach Text, bereich nach Bereich.',
        recht: 'lesen',
        schreibend: false,
        inputSchema: h.obj({ suche: { type: 'string' }, bereich: { type: 'string' } }),
        aufruf: (args, c) => {
          const s = z.stammdaten(c.k);
          const suche = h.text(args, 'suche', 200)?.trim().toLowerCase();
          const bereich = h.text(args, 'bereich', 200)?.trim().toLowerCase();
          return {
            bereiche: s.bereiche,
            zielbibliothek: s.zielbibliothek
              .map((b, index) => ({ index, ...b }))
              .filter((b) => !bereich || b.bereich.toLowerCase().includes(bereich))
              .filter((b) => !suche || JSON.stringify(b).toLowerCase().includes(suche)),
            punktekatalog: s.punktekatalog.filter((p) => p.aktiv !== false),
          };
        },
      },
      {
        name: 'zielkarte_anlegen',
        title: 'Zielkarte anlegen',
        description:
          'Legt eine Zielkarte für einen Mitarbeiter (Beziehung „mitarbeiter“) an, Standard: Kalenderjahr. bibliothek übernimmt Ziele aus der Zielbibliothek (Indizes aus zielbibliothek). Gewichte setzt man danach mit ziel_aendern; vereinbart wird in der App.',
        recht: 'schreiben',
        schreibend: true,
        inputSchema: h.obj(
          {
            person: h.S.person,
            jahr: { type: 'integer' },
            funktion: { type: 'string' },
            abteilung: { type: 'string' },
            fuehrungskraft: { type: 'string' },
            bibliothek: { type: 'array', items: { type: 'integer' }, maxItems: 8 },
          },
          ['person'],
        ),
        aufruf: (args, c) => {
          z.pruefeZugriff(c.k);
          const p = h.personen(c.k).muss(args.person, 'person');
          const e: Record<string, unknown> = { person_id: p.id };
          for (const f of ['funktion', 'abteilung', 'fuehrungskraft'] as const) {
            const v = h.text(args, f, 2000);
            if (v !== undefined) e[f] = v;
          }
          const jahr = h.zahl(args, 'jahr');
          if (jahr !== undefined) e.jahr = jahr;
          if (args.bibliothek !== undefined) e.bibliothek = args.bibliothek;
          return { angelegt: kompaktDetail(z.legeKarte(c.k, e)) };
        },
      },
      {
        name: 'ziel_aendern',
        title: 'Ziel anlegen, ändern oder löschen',
        description:
          'Ziel einer Zielkarte anlegen (zielkarte_id, Felder oder bibliothek), ändern (ziel_id, nur genannte Felder) oder löschen (ziel_id, loeschen: true). Nach der Vereinbarung ist grund Pflicht; die Änderung erscheint dann automatisch als „Zielanpassung“ im Verlauf. Stufen bewerten und einschätzen geht nur in der App.',
        recht: 'schreiben',
        schreibend: true,
        destruktiv: true,
        inputSchema: h.obj({
          zielkarte_id: { type: 'integer', description: 'zum Anlegen' },
          ziel_id: { type: 'integer', description: 'zum Ändern oder Löschen' },
          loeschen: { type: 'boolean' },
          grund: { type: 'string', description: 'Pflicht nach der Vereinbarung' },
          bibliothek: { type: 'integer', description: 'Index der Zielbibliothek (nur beim Anlegen)' },
          ...ZIEL_EIGENSCHAFTEN,
        }),
        aufruf: (args, c) => {
          z.pruefeZugriff(c.k);
          const a = mcpAkteur(c);
          const zielId = h.zahl(args, 'ziel_id');
          const e = zielEingabe(args);
          if (zielId !== undefined) {
            if (h.bool(args, 'loeschen')) {
              z.loescheZiel(c.k, zielId, e.grund, a);
              return { geloescht: zielId };
            }
            return { geaendert: z.aendereZiel(c.k, zielId, e, a) };
          }
          const kid = h.zahl(args, 'zielkarte_id');
          if (kid === undefined) throw new Fehler(400, 'zielkarte_id (zum Anlegen) oder ziel_id (zum Ändern/Löschen) angeben');
          return { angelegt: z.legeZiel(c.k, kid, e, a) };
        },
      },
      {
        name: 'nachweis_erfassen',
        title: 'Nachweis zu einem Ziel erfassen',
        description:
          'Legt einen Nachweis an (Datum, Art aus dem Punktekatalog oder „Wert (manuell)“ mit wert, Titel, Fundstelle). Über MCP immer unbestätigt und mit Herkunft „KI – Vorschlag, ungeprüft“; nur wenn der Benutzer im Chat ausdrücklich sagt, dass es seine eigene Erfassung ist, eigene_erfassung: true. Zählt erst, wenn der Benutzer ihn bestätigt.',
        recht: 'schreiben',
        schreibend: true,
        inputSchema: h.obj(
          {
            ziel_id: { type: 'integer' },
            datum: { type: 'string', description: 'Datum des Ereignisses (YYYY-MM-DD oder Kurzform), Standard heute' },
            art: { type: 'string', description: 'Art laut Punktekatalog oder „Wert (manuell)“' },
            titel: { type: 'string' },
            fundstelle: { type: 'string', description: 'Link oder Ablageort' },
            wert: { type: 'number', description: 'Pflicht bei „Wert (manuell)“; sonst Punkte aus dem Katalog' },
            eigene_erfassung: { type: 'boolean', description: 'nur wenn der Benutzer es im Chat ausdrücklich so angibt' },
          },
          ['ziel_id', 'art', 'titel'],
        ),
        aufruf: (args, c) => {
          z.pruefeZugriff(c.k);
          const e: Record<string, unknown> = {
            art: h.text(args, 'art', 200),
            titel: h.text(args, 'titel', 2000),
            herkunft: herkunft(args),
          };
          const d = h.datum(args, 'datum', heute());
          if (d) e.datum = d;
          const fundstelle = h.text(args, 'fundstelle', 2000);
          if (fundstelle !== undefined) e.fundstelle = fundstelle;
          if (args.wert !== undefined) e.wert = args.wert;
          const zielId = h.zahl(args, 'ziel_id');
          if (zielId === undefined) throw new Fehler(400, 'ziel_id angeben');
          return { erfasst: z.legeNachweis(c.k, zielId, e, mcpAkteur(c)), hinweis: 'Unbestätigt: zählt erst, wenn der Benutzer den Nachweis bestätigt.' };
        },
      },
      {
        name: 'nachweis_bestaetigen',
        title: 'Nachweis bestätigen',
        description:
          'Bestätigt einen Nachweis, damit er ins Ist zählt (Herkunft bleibt). Nur aufrufen, nachdem der Benutzer im Chat ausdrücklich bestätigt hat, dass genau dieser Nachweis zählen soll; dann ausdruecklich_bestaetigt: true. Nie aus eigenem Antrieb.',
        recht: 'schreiben',
        schreibend: true,
        inputSchema: h.obj(
          {
            nachweis_id: { type: 'integer' },
            ausdruecklich_bestaetigt: { type: 'boolean', const: true, description: 'true nur nach ausdrücklicher Bestätigung durch den Benutzer im Chat' },
          },
          ['nachweis_id', 'ausdruecklich_bestaetigt'],
        ),
        aufruf: (args, c) => {
          z.pruefeZugriff(c.k);
          if (args.ausdruecklich_bestaetigt !== true)
            throw new Fehler(400, 'Nachweise bestätigt der Benutzer selbst: nur nach seiner ausdrücklichen Bestätigung im Chat und mit ausdruecklich_bestaetigt: true.');
          const nid = h.zahl(args, 'nachweis_id');
          if (nid === undefined) throw new Fehler(400, 'nachweis_id angeben');
          return { bestaetigt: z.bestaetigeNachweis(c.k, nid, true, mcpAkteur(c)) };
        },
      },
      {
        name: 'verlauf_eintragen_ziel',
        title: 'Verlaufseintrag zur Zielkarte',
        description:
          'Trägt in den Verlauf einer Zielkarte ein: anlass (zielvereinbarung, jour_fixe, quartalsreview, halbjahresgespraech, zielanpassung, jahresabschluss), optional ziel_id, stand, massnahme, wer, bis. als_aufgabe legt die Maßnahme als vertrauliche Aufgabe mit der Person an. Über MCP mit Herkunft „KI – Vorschlag, ungeprüft“, außer eigene_erfassung: true auf ausdrückliche Angabe des Benutzers.',
        recht: 'schreiben',
        schreibend: true,
        inputSchema: h.obj(
          {
            zielkarte_id: { type: 'integer' },
            anlass: { type: 'string', enum: ANLAESSE },
            ziel_id: { type: 'integer' },
            datum: { type: 'string', description: 'YYYY-MM-DD oder Kurzform, Standard heute' },
            stand: { type: 'string' },
            massnahme: { type: 'string' },
            wer: { type: 'string' },
            bis: { type: 'string', description: 'YYYY-MM-DD oder Kurzform' },
            als_aufgabe: { type: 'boolean' },
            eigene_erfassung: { type: 'boolean' },
          },
          ['zielkarte_id', 'anlass'],
        ),
        aufruf: (args, c) => {
          z.pruefeZugriff(c.k);
          const tag = heute();
          const e: Record<string, unknown> = { anlass: args.anlass, herkunft: herkunft(args) };
          for (const f of ['stand', 'massnahme', 'wer'] as const) {
            const v = h.text(args, f, 2000);
            if (v !== undefined) e[f] = v;
          }
          const d = h.datum(args, 'datum', tag);
          if (d) e.datum = d;
          const bis = h.datum(args, 'bis', tag);
          if (bis !== undefined) e.bis = bis;
          const zid = h.zahl(args, 'ziel_id');
          if (zid !== undefined) e.ziel_id = zid;
          const auf = h.bool(args, 'als_aufgabe');
          if (auf !== undefined) e.als_aufgabe = auf;
          const kid = h.zahl(args, 'zielkarte_id');
          if (kid === undefined) throw new Fehler(400, 'zielkarte_id angeben');
          return { eingetragen: z.legeVerlauf(c.k, kid, e, mcpAkteur(c)) };
        },
      },
    ];
  },
};
