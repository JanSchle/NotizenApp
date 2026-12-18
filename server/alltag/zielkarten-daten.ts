// Datenzugriff des Moduls „Zielkarten“: Prüfung, Verschlüsselung, Statuswechsel, Protokoll.
//
// Zugriff (für alle Funktionen hier): Funktion „zielkarten“ eingeschaltet und Kontext ohne verdecken
// (Sitzung oder API-Token mit Recht „vertraulich“). Jeder Benutzer sieht nur eigene Zielkarten.
// Was nur aus einer Sitzung geht (Stufen bewerten, Einschätzung, abschließen, zurücksetzen, löschen,
// beim Erfassen bestätigen), prüft der Akteur (sitzung = true nur aus der Oberfläche).
//
// Inhalte stehen als JSON in der Spalte „inhalt“, verschlüsselt mit dem Datenschlüssel des Benutzers
// (AES-256-GCM über crypto.ts, AAD „<tabelle>.inhalt:<userId>“). Berechnete Werte (Ist, Erreichung,
// Ampel, Summen) kommen immer aus auswerten() in shared/zielkarten.ts und werden nie gespeichert,
// außer dem beim Abschluss festgeschriebenen Gesamtergebnis.

import type { DB } from '../db.ts';
import { istRunde } from '../../shared/types.ts';
import { heute, plusTage } from '../../shared/dates.ts';
import {
  ANLASS_TEXT,
  ART_MANUELL,
  auswerten,
  MAX_ZIELE,
  prozent,
  STANDARD_STAMMDATEN,
  STATUS_TEXT,
  STUFENWERT,
  type Ampel,
  type Anlass,
  type BibliotheksZiel,
  type Herkunft,
  type KartenErgebnis,
  type KartenStatus,
  type Nachweis,
  type Stammdaten,
  type Stufe,
  type Uebersicht,
  type UebersichtKarte,
  type Ziel,
  type Zielanpassung,
  type Zielkarte,
  type ZielkarteDetail,
  type ZielVerlauf,
} from '../../shared/zielkarten.ts';
import { entschluessele, verschluessele } from '../crypto.ts';
import { funktionAn } from '../funktionen.ts';
import * as repo from '../repo.ts';
import { Fehler, type Kontext } from '../repo.ts';
import * as akte from './personalakte.ts';

// ---------- Zugriff ----------

export const TEXT_AUS = 'Zielkarten sind ausgeschaltet (Einstellungen → Funktionen).';
export const TEXT_KEIN_RECHT = 'Zielkarten sind vertraulich: Zugriff nur mit dem Recht „vertraulich“.';

/** Wer handelt: Name für „erfasst von“, Name für „bestätigt von“, und ob aus einer Sitzung der Oberfläche. */
export interface Akteur {
  name: string;
  bestaetiger: string;
  sitzung: boolean;
}

/** Wirft 403, wenn die Funktion aus ist oder der Zugang Vertrauliches nicht sehen darf. */
export function pruefeZugriff(k: Kontext): void {
  if (!funktionAn(k, 'zielkarten')) throw new Fehler(403, TEXT_AUS);
  if (k.verdecken) throw new Fehler(403, TEXT_KEIN_RECHT);
}

function nurSitzung(a: Akteur, was: string): void {
  if (!a.sitzung) throw new Fehler(403, `${was} geht nur in der Oberfläche der App, nicht über API-Token oder MCP.`);
}

// ---------- Hilfen ----------

const TAB = ['zielkarten', 'ziele', 'ziel_nachweise', 'ziel_verlauf'] as const;
type Tabelle = (typeof TAB)[number];
const enc = (k: Kontext, t: Tabelle, wert: object) => verschluessele(k.schluessel, JSON.stringify(wert), `${t}.inhalt:${k.userId}`);
const dec = <T>(k: Kontext, t: Tabelle, roh: string): T => JSON.parse(entschluessele(k.schluessel, roh, `${t}.inhalt:${k.userId}`)) as T;

const MAX_TEXT = 2000;
const jetzt = () => new Date().toISOString();

export const istDatum = (v: unknown): v is string =>
  typeof v === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(v) && !Number.isNaN(Date.parse(`${v}T00:00:00Z`)) && new Date(`${v}T00:00:00Z`).toISOString().slice(0, 10) === v;

/** 2027-07-15 → 15.07.2027 */
export const deDatum = (iso: string | null | undefined) => (iso ? `${iso.slice(8, 10)}.${iso.slice(5, 7)}.${iso.slice(0, 4)}` : '–');

/** Anteil als Prozent mit höchstens einer Nachkommastelle: 0,9 → „90 %“, 0,155 → „15,5 %“ */
export const pz = (x: number) => `${String(Math.round(x * 1000) / 10).replace('.', ',')} %`;

const FELDNAME: Record<string, string> = {
  bereich: 'Bereich',
  ziel: 'Ziel',
  messgroesse_nachweis: 'Messgröße und Nachweis',
  zieltyp: 'Zieltyp',
  zielwert: 'Zielwert',
  einheit: 'Einheit',
  stichtag: 'Stichtag',
  gewicht: 'Gewicht',
  stufe_120: '120 %-Stufe',
  stufe_100: '100 %-Stufe',
  stufe_50: '50 %-Stufe',
  abnahme_durch: 'Abnahme durch',
  ist_manuell: 'Ist manuell',
  bewertete_stufe: 'Bewertete Stufe',
  einschaetzung: 'Einschätzung',
  kommentar: 'Kommentar',
  nr: 'Nr.',
  funktion: 'Funktion',
  abteilung: 'Abteilung',
  fuehrungskraft: 'Führungskraft',
  datum: 'Datum',
  art: 'Art',
  titel: 'Titel',
  fundstelle: 'Fundstelle',
  wert: 'Wert',
  stand: 'Stand',
  massnahme: 'Maßnahme',
  wer: 'Wer',
  bis: 'Bis',
  grund: 'Grund',
  stand_per: 'Stand per',
  zeitraum_von: 'Zeitraum von',
  zeitraum_bis: 'Zeitraum bis',
  status: 'Status',
};
const nameVon = (feld: string) => FELDNAME[feld] ?? feld;

type Roh = Record<string, unknown>;

function objekt(e: unknown): Roh {
  if (e === undefined || e === null) return {};
  if (typeof e !== 'object' || Array.isArray(e)) throw new Fehler(400, 'Eingabe als JSON-Objekt erwartet');
  return e as Roh;
}

/** Text ≤ max Zeichen (getrimmt); null → ''; undefined → undefined. */
function text(e: Roh, feld: string, pflicht = false, max = MAX_TEXT): string | undefined {
  const v = e[feld];
  if (v === undefined) {
    if (pflicht) throw new Fehler(400, `${nameVon(feld)} fehlt.`);
    return undefined;
  }
  if (v !== null && typeof v !== 'string') throw new Fehler(400, `${nameVon(feld)}: Text erwartet.`);
  if (typeof v === 'string' && v.length > max) throw new Fehler(400, `${nameVon(feld)} ist zu lang (höchstens ${max} Zeichen).`);
  const t = (v ?? '').trim();
  if (pflicht && !t) throw new Fehler(400, `${nameVon(feld)} fehlt.`);
  return t;
}

/** Datum YYYY-MM-DD; null/'' → null (wenn erlaubt). */
function datum(e: Roh, feld: string, leerErlaubt = true): string | null | undefined {
  const v = e[feld];
  if (v === undefined) return undefined;
  if (v === null || v === '') {
    if (!leerErlaubt) throw new Fehler(400, `${nameVon(feld)} fehlt (YYYY-MM-DD).`);
    return null;
  }
  if (!istDatum(v)) throw new Fehler(400, `${nameVon(feld)}: Datum als YYYY-MM-DD erwartet, z. B. 2027-06-30.`);
  return v;
}

function zahl(e: Roh, feld: string): number | null | undefined {
  const v = e[feld];
  if (v === undefined) return undefined;
  if (v === null || v === '') return null;
  if (typeof v !== 'number' || !Number.isFinite(v)) throw new Fehler(400, `${nameVon(feld)}: Zahl erwartet.`);
  return v;
}

function herkunftAus(e: Roh, a: Akteur): Herkunft {
  const v = e.herkunft;
  if (v === undefined || v === null || v === '') return a.sitzung ? 'fakt_eigen' : 'ki_vorschlag';
  if (v !== 'fakt_eigen' && v !== 'fakt_system' && v !== 'ki_vorschlag') throw new Fehler(400, 'Herkunft: fakt_eigen, fakt_system oder ki_vorschlag.');
  return v;
}

function grundAus(e: Roh, was: string): string {
  const g = text(e, 'grund', false);
  if (!g) throw new Fehler(400, `${was} bitte einen Grund angeben.`);
  return g;
}

const gleich = (a: unknown, b: unknown) => a === b || JSON.stringify(a ?? null) === JSON.stringify(b ?? null);

// ---------- Zeilen und Umwandlung ----------

interface KarteInhalt {
  funktion: string;
  abteilung: string;
  fuehrungskraft: string;
  ergebnis_gesamt: number | null;
  /** Personalakte-Eintrag des Abschlusses (wird bei erneutem Abschluss aktualisiert) */
  akte_id?: number | null;
}

interface KarteZeile {
  id: number;
  person_id: number;
  zeitraum_von: string;
  zeitraum_bis: string;
  stand_per: string | null;
  status: KartenStatus;
  vereinbart_am: string | null;
  abgeschlossen_am: string | null;
  inhalt: string;
  created_at: string;
  updated_at: string;
}

const K_SPALTEN = 'id, person_id, zeitraum_von, zeitraum_bis, stand_per, status, vereinbart_am, abgeschlossen_am, inhalt, created_at, updated_at';

function karteInhalt(k: Kontext, r: KarteZeile): KarteInhalt {
  const i = dec<Partial<KarteInhalt>>(k, 'zielkarten', r.inhalt);
  return {
    funktion: i.funktion ?? '',
    abteilung: i.abteilung ?? '',
    fuehrungskraft: i.fuehrungskraft ?? '',
    ergebnis_gesamt: typeof i.ergebnis_gesamt === 'number' ? i.ergebnis_gesamt : null,
    akte_id: i.akte_id ?? null,
  };
}

function zuKarte(k: Kontext, r: KarteZeile): Zielkarte {
  const i = karteInhalt(k, r);
  return {
    id: r.id,
    person_id: r.person_id,
    zeitraum_von: r.zeitraum_von,
    zeitraum_bis: r.zeitraum_bis,
    stand_per: r.stand_per ?? null,
    status: r.status,
    vereinbart_am: r.vereinbart_am ?? null,
    abgeschlossen_am: r.abgeschlossen_am ?? null,
    ergebnis_gesamt: i.ergebnis_gesamt,
    funktion: i.funktion,
    abteilung: i.abteilung,
    fuehrungskraft: i.fuehrungskraft,
    created_at: r.created_at,
    updated_at: r.updated_at,
  };
}

function karteZeile(k: Kontext, id: number): KarteZeile {
  const r = k.db.prepare(`SELECT ${K_SPALTEN} FROM zielkarten WHERE id = ? AND user_id = ?`).get(id, k.userId) as KarteZeile | undefined;
  if (!r) throw new Fehler(404, 'Zielkarte nicht gefunden');
  return r;
}

function sperre(r: KarteZeile): void {
  if (r.status === 'abgeschlossen') throw new Fehler(409, 'Die Zielkarte ist abgeschlossen und nur noch lesbar. Zum Ändern zuerst zurücksetzen (mit Grund).');
}

function speichereKarteInhalt(k: Kontext, id: number, i: KarteInhalt, extra: Record<string, string | number | null> = {}): void {
  const s = { ...extra, inhalt: enc(k, 'zielkarten', i), updated_at: jetzt() };
  k.db.prepare(`UPDATE zielkarten SET ${Object.keys(s).map((x) => `${x} = ?`).join(', ')} WHERE id = ? AND user_id = ?`).run(...Object.values(s), id, k.userId);
}

type ZielDaten = Omit<Ziel, 'id' | 'zielkarte_id' | 'nr'>;
const ZIEL_LEER: ZielDaten = {
  bereich: '',
  ziel: '',
  messgroesse_nachweis: '',
  zieltyp: 'menge',
  zielwert: null,
  einheit: '',
  stichtag: null,
  gewicht: 0,
  stufe_120: '',
  stufe_100: '',
  stufe_50: '',
  abnahme_durch: '',
  ist_manuell: null,
  bewertete_stufe: null,
  einschaetzung: null,
  kommentar: '',
};
const ZIEL_FELDER = Object.keys(ZIEL_LEER) as (keyof ZielDaten)[];
/** Felder, deren Änderung nach der Vereinbarung einen Grund braucht und protokolliert wird */
export const VEREINBARTE_FELDER: (keyof ZielDaten)[] = [
  'ziel',
  'messgroesse_nachweis',
  'zieltyp',
  'zielwert',
  'einheit',
  'stichtag',
  'gewicht',
  'stufe_120',
  'stufe_100',
  'stufe_50',
  'abnahme_durch',
];

interface ZielZeile {
  id: number;
  zielkarte_id: number;
  nr: number;
  inhalt: string;
}

function zuZiel(k: Kontext, r: ZielZeile): Ziel {
  const i = dec<Partial<ZielDaten>>(k, 'ziele', r.inhalt);
  const z = { ...ZIEL_LEER } as Record<string, unknown>;
  for (const f of ZIEL_FELDER) if (i[f] !== undefined) z[f] = i[f];
  return { id: r.id, zielkarte_id: r.zielkarte_id, nr: r.nr, ...(z as ZielDaten) };
}

const zielDaten = (z: Ziel): ZielDaten => Object.fromEntries(ZIEL_FELDER.map((f) => [f, z[f]])) as unknown as ZielDaten;

function zieleVon(k: Kontext, karteId: number): Ziel[] {
  return (k.db.prepare('SELECT id, zielkarte_id, nr, inhalt FROM ziele WHERE zielkarte_id = ? ORDER BY nr').all(karteId) as unknown as ZielZeile[]).map((r) =>
    zuZiel(k, r),
  );
}

function zielMitKarte(k: Kontext, zielId: number): { ziel: Ziel; karte: KarteZeile } {
  const r = k.db
    .prepare('SELECT z.id, z.zielkarte_id, z.nr, z.inhalt FROM ziele z JOIN zielkarten c ON c.id = z.zielkarte_id WHERE z.id = ? AND c.user_id = ?')
    .get(zielId, k.userId) as ZielZeile | undefined;
  if (!r) throw new Fehler(404, 'Ziel nicht gefunden');
  return { ziel: zuZiel(k, r), karte: karteZeile(k, r.zielkarte_id) };
}

interface NachweisInhalt {
  datum: string;
  art: string;
  titel: string;
  fundstelle: string;
  wert: number;
  erfasst_von: string;
  bestaetigt_von: string | null;
  bestaetigt_am: string | null;
  ablehnungsgrund: string;
}

interface NachweisZeile {
  id: number;
  ziel_id: number;
  herkunft: Herkunft;
  bestaetigt: number | null;
  inhalt: string;
  zielkarte_id: number;
}

function zuNachweis(k: Kontext, r: NachweisZeile): Nachweis {
  const i = dec<Partial<NachweisInhalt>>(k, 'ziel_nachweise', r.inhalt);
  return {
    id: r.id,
    ziel_id: r.ziel_id,
    datum: i.datum ?? '',
    art: i.art ?? '',
    titel: i.titel ?? '',
    fundstelle: i.fundstelle ?? '',
    wert: typeof i.wert === 'number' ? i.wert : 0,
    erfasst_von: i.erfasst_von ?? '',
    herkunft: r.herkunft,
    bestaetigt: r.bestaetigt === null || r.bestaetigt === undefined ? null : r.bestaetigt === 1,
    bestaetigt_von: i.bestaetigt_von ?? null,
    bestaetigt_am: i.bestaetigt_am ?? null,
    ablehnungsgrund: i.ablehnungsgrund ?? '',
  };
}

const nachweisInhalt = (n: Nachweis): NachweisInhalt => ({
  datum: n.datum,
  art: n.art,
  titel: n.titel,
  fundstelle: n.fundstelle,
  wert: n.wert,
  erfasst_von: n.erfasst_von,
  bestaetigt_von: n.bestaetigt_von,
  bestaetigt_am: n.bestaetigt_am,
  ablehnungsgrund: n.ablehnungsgrund,
});

const N_SELECT = 'SELECT n.id, n.ziel_id, n.herkunft, n.bestaetigt, n.inhalt, z.zielkarte_id FROM ziel_nachweise n JOIN ziele z ON z.id = n.ziel_id';

function nachweiseVon(k: Kontext, karteId: number): Nachweis[] {
  return (k.db.prepare(`${N_SELECT} WHERE z.zielkarte_id = ?`).all(karteId) as unknown as NachweisZeile[])
    .map((r) => zuNachweis(k, r))
    .sort((a, b) => b.datum.localeCompare(a.datum) || b.id - a.id);
}

function nachweisMitKarte(k: Kontext, id: number): { nachweis: Nachweis; karte: KarteZeile } {
  const r = k.db.prepare(`${N_SELECT} JOIN zielkarten c ON c.id = z.zielkarte_id WHERE n.id = ? AND c.user_id = ?`).get(id, k.userId) as NachweisZeile | undefined;
  if (!r) throw new Fehler(404, 'Nachweis nicht gefunden');
  return { nachweis: zuNachweis(k, r), karte: karteZeile(k, r.zielkarte_id) };
}

function speichereNachweis(k: Kontext, n: Nachweis): void {
  k.db
    .prepare('UPDATE ziel_nachweise SET herkunft = ?, bestaetigt = ?, inhalt = ? WHERE id = ?')
    .run(n.herkunft, n.bestaetigt === null ? null : n.bestaetigt ? 1 : 0, enc(k, 'ziel_nachweise', nachweisInhalt(n)), n.id);
}

interface VerlaufInhalt {
  stand: string;
  massnahme: string;
  wer: string;
  bis: string | null;
  aenderung: Zielanpassung[] | null;
  erstellt_von: string;
}

interface VerlaufZeile {
  id: number;
  zielkarte_id: number;
  ziel_id: number | null;
  datum: string;
  anlass: Anlass;
  herkunft: Herkunft;
  aufgabe_id: number | null;
  inhalt: string;
  created_at: string;
}

const V_SPALTEN = 'v.id, v.zielkarte_id, v.ziel_id, v.datum, v.anlass, v.herkunft, v.aufgabe_id, v.inhalt, v.created_at';

function zuVerlauf(k: Kontext, r: VerlaufZeile): ZielVerlauf {
  const i = dec<Partial<VerlaufInhalt>>(k, 'ziel_verlauf', r.inhalt);
  return {
    id: r.id,
    zielkarte_id: r.zielkarte_id,
    ziel_id: r.ziel_id ?? null,
    datum: r.datum,
    anlass: r.anlass,
    stand: i.stand ?? '',
    massnahme: i.massnahme ?? '',
    wer: i.wer ?? '',
    bis: i.bis ?? null,
    herkunft: r.herkunft,
    aufgabe_id: r.aufgabe_id ?? null,
    aenderung: i.aenderung ?? null,
    erstellt_von: i.erstellt_von ?? '',
    created_at: r.created_at,
  };
}

function verlaufVon(k: Kontext, karteId: number): ZielVerlauf[] {
  return (
    k.db.prepare(`SELECT ${V_SPALTEN} FROM ziel_verlauf v WHERE v.zielkarte_id = ? ORDER BY v.datum DESC, v.id DESC`).all(karteId) as unknown as VerlaufZeile[]
  ).map((r) => zuVerlauf(k, r));
}

interface NeuerVerlauf {
  karteId: number;
  zielId?: number | null;
  datum?: string;
  anlass: Anlass;
  herkunft: Herkunft;
  aufgabeId?: number | null;
  stand?: string;
  massnahme?: string;
  wer?: string;
  bis?: string | null;
  aenderung?: Zielanpassung[] | null;
  erstelltVon: string;
}

function schreibeVerlauf(k: Kontext, v: NeuerVerlauf): number {
  const inhalt: VerlaufInhalt = {
    stand: v.stand ?? '',
    massnahme: v.massnahme ?? '',
    wer: v.wer ?? '',
    bis: v.bis ?? null,
    aenderung: v.aenderung ?? null,
    erstellt_von: v.erstelltVon,
  };
  const r = k.db
    .prepare('INSERT INTO ziel_verlauf(zielkarte_id, ziel_id, datum, anlass, herkunft, aufgabe_id, inhalt) VALUES (?, ?, ?, ?, ?, ?, ?) RETURNING id')
    .get(v.karteId, v.zielId ?? null, v.datum ?? heute(), v.anlass, v.herkunft, v.aufgabeId ?? null, enc(k, 'ziel_verlauf', inhalt)) as { id: number };
  return r.id;
}

/** Herkunft automatischer Protokolleinträge: aus der Oberfläche eigene Erfassung, über Token/MCP als KI markiert. */
const autoHerkunft = (a: Akteur): Herkunft => (a.sitzung ? 'fakt_eigen' : 'ki_vorschlag');

// ---------- Stammdaten (global, Klartext, keine Personendaten) ----------

export const STAMMDATEN_KEY = 'zielkarten:stammdaten';

/** Prüft Stammdaten; unbekannte Felder (z. B. aus der Übergabe-Datei) werden ignoriert. */
export function pruefeStammdaten(x: unknown): Stammdaten {
  const o = objekt(x);
  const liste = (feld: string, max: number): unknown[] => {
    const v = o[feld];
    if (!Array.isArray(v)) throw new Fehler(400, `Stammdaten: ${feld} muss eine Liste sein.`);
    if (v.length > max) throw new Fehler(400, `Stammdaten: höchstens ${max} Einträge in ${feld}.`);
    return v;
  };
  const t = (v: unknown, wo: string, pflicht: boolean, max = MAX_TEXT): string => {
    if (v === undefined || v === null) v = '';
    if (typeof v !== 'string') throw new Fehler(400, `Stammdaten: ${wo} muss Text sein.`);
    if (v.length > max) throw new Fehler(400, `Stammdaten: ${wo} ist zu lang (höchstens ${max} Zeichen).`);
    if (pflicht && !v.trim()) throw new Fehler(400, `Stammdaten: ${wo} fehlt.`);
    return v.trim();
  };
  const bereiche = liste('bereiche', 50).map((b, i) => t(b, `bereiche[${i}]`, true, 200));
  if (new Set(bereiche).size !== bereiche.length) throw new Fehler(400, 'Stammdaten: Bereiche doppelt.');
  // „Wert (manuell)“ ist fest eingebaut: in eingespielten Katalogen (z. B. aus der Excel-Vorlage) wird er übersprungen
  const punktekatalog = liste('punktekatalog', 201)
    .filter((p) => !(p && typeof p === 'object' && (p as Roh).art === ART_MANUELL))
    .map((p, i) => {
      const e = objekt(p);
      const art = t(e.art, `punktekatalog[${i}].art`, true, 200);
      if (typeof e.punkte !== 'number' || !Number.isFinite(e.punkte) || e.punkte < 0 || e.punkte > 1_000_000)
        throw new Fehler(400, `Stammdaten: Punkte für „${art}“ müssen eine Zahl ab 0 sein.`);
      if (e.aktiv !== undefined && typeof e.aktiv !== 'boolean') throw new Fehler(400, `Stammdaten: aktiv bei „${art}“: true oder false.`);
      return { art, punkte: e.punkte, was_zaehlt: t(e.was_zaehlt, `punktekatalog[${i}].was_zaehlt`, false), ...(e.aktiv === false ? { aktiv: false } : {}) };
    });
  if (punktekatalog.length > 200) throw new Fehler(400, 'Stammdaten: höchstens 200 Einträge in punktekatalog.');
  if (new Set(punktekatalog.map((p) => p.art)).size !== punktekatalog.length) throw new Fehler(400, 'Stammdaten: Arten im Punktekatalog doppelt.');
  const zielbibliothek = liste('zielbibliothek', 200).map((z, i): BibliotheksZiel => {
    const e = objekt(z);
    // „Menge“/„Stufe“ wie in der Excel-Vorlage werden mit angenommen
    const zieltyp = typeof e.zieltyp === 'string' ? e.zieltyp.trim().toLowerCase() : '';
    if (zieltyp !== 'menge' && zieltyp !== 'stufe') throw new Fehler(400, `Stammdaten: zielbibliothek[${i}].zieltyp: menge oder stufe.`);
    return {
      bereich: t(e.bereich, `zielbibliothek[${i}].bereich`, false, 200),
      ziel: t(e.ziel, `zielbibliothek[${i}].ziel`, true),
      zieltyp,
      messgroesse_nachweis: t(e.messgroesse_nachweis, `zielbibliothek[${i}].messgroesse_nachweis`, false),
      zielwert_beispiel: t(e.zielwert_beispiel, `zielbibliothek[${i}].zielwert_beispiel`, false, 200),
      stufe_120: t(e.stufe_120, `zielbibliothek[${i}].stufe_120`, false),
      stufe_100: t(e.stufe_100, `zielbibliothek[${i}].stufe_100`, false),
      stufe_50: t(e.stufe_50, `zielbibliothek[${i}].stufe_50`, false),
    };
  });
  return { bereiche, punktekatalog, zielbibliothek };
}

/** Gespeicherte Stammdaten oder die neutralen Startwerte (auch, wenn das Gespeicherte unlesbar ist). */
export function leseStammdaten(db: DB): Stammdaten {
  const r = db.prepare('SELECT value FROM settings WHERE user_id = 0 AND key = ?').get(STAMMDATEN_KEY) as { value: string } | undefined;
  if (!r) return STANDARD_STAMMDATEN;
  try {
    return pruefeStammdaten(JSON.parse(r.value));
  } catch {
    return STANDARD_STAMMDATEN;
  }
}

export function speichereStammdaten(db: DB, x: unknown): Stammdaten {
  const s = pruefeStammdaten(x);
  db.prepare('INSERT INTO settings(user_id, key, value) VALUES (0, ?, ?) ON CONFLICT(user_id, key) DO UPDATE SET value = excluded.value').run(
    STAMMDATEN_KEY,
    JSON.stringify(s),
  );
  return s;
}

/** Stammdaten für Benutzer des Moduls (Zugriff geprüft). */
export function stammdaten(k: Kontext): Stammdaten {
  pruefeZugriff(k);
  return leseStammdaten(k.db);
}

// ---------- Lesen ----------

function personKurz(k: Kontext, id: number): { id: number; name: string } {
  const p = repo.holePerson(k, id);
  return { id: p.id, name: p.name };
}

function baueDetail(k: Kontext, r: KarteZeile, standArg?: string): ZielkarteDetail {
  const karte = zuKarte(k, r);
  const ziele = zieleVon(k, r.id);
  const nachweise = nachweiseVon(k, r.id);
  const stand = standArg ?? karte.stand_per ?? heute();
  return {
    karte,
    person: personKurz(k, karte.person_id),
    ziele,
    nachweise,
    verlauf: verlaufVon(k, r.id),
    ergebnis: auswerten(karte, ziele, nachweise, stand),
    stand,
  };
}

export function detail(k: Kontext, id: number, stand?: string | null): ZielkarteDetail {
  pruefeZugriff(k);
  if (stand !== undefined && stand !== null && stand !== '' && !istDatum(stand)) throw new Fehler(400, 'stand: Datum als YYYY-MM-DD erwartet.');
  return baueDetail(k, karteZeile(k, id), stand || undefined);
}

export interface Filter {
  jahr?: number;
  person?: number;
  status?: KartenStatus;
}

export function uebersicht(k: Kontext, f: Filter = {}): Uebersicht {
  pruefeZugriff(k);
  const tag = heute();
  const bis30 = plusTage(tag, 30);
  const wo: string[] = ['user_id = ?'];
  const werte: (string | number)[] = [k.userId];
  if (f.jahr !== undefined) {
    wo.push('substr(zeitraum_von, 1, 4) = ?');
    werte.push(String(f.jahr));
  }
  if (f.person !== undefined) {
    wo.push('person_id = ?');
    werte.push(f.person);
  }
  if (f.status !== undefined) {
    wo.push('status = ?');
    werte.push(f.status);
  }
  const zeilen = k.db.prepare(`SELECT ${K_SPALTEN} FROM zielkarten WHERE ${wo.join(' AND ')} ORDER BY zeitraum_von DESC, id`).all(...werte) as unknown as KarteZeile[];
  const namen = new Map(repo.listePersonen(k).map((p) => [p.id, p.name]));
  const karten = zeilen.map((r): UebersichtKarte => {
    const karte = zuKarte(k, r);
    const ziele = zieleVon(k, r.id);
    const nachweise = nachweiseVon(k, r.id);
    return {
      karte,
      person: { id: karte.person_id, name: namen.get(karte.person_id) ?? '' },
      ziele: ziele.map((z) => ({ id: z.id, nr: z.nr, ziel: z.ziel, zieltyp: z.zieltyp, stichtag: z.stichtag, gewicht: z.gewicht })),
      ergebnis: auswerten(karte, ziele, nachweise, karte.stand_per ?? tag),
      stichtage_30:
        karte.status === 'abgeschlossen'
          ? []
          : ziele
              .filter((z) => z.stichtag !== null && z.stichtag >= tag && z.stichtag <= bis30)
              .map((z) => ({ ziel_id: z.id, nr: z.nr, ziel: z.ziel, stichtag: z.stichtag! })),
    };
  });
  karten.sort((a, b) => b.karte.zeitraum_von.localeCompare(a.karte.zeitraum_von) || a.person.name.localeCompare(b.person.name, 'de') || a.karte.id - b.karte.id);
  return { stand: tag, karten };
}

// ---------- Zielkarte anlegen, ändern, Status ----------

/** Zielwert-Beispiel der Bibliothek („20 Punkte“, „500 T€“, „4“) → Zahl und Einheit */
export function zielwertAus(beispiel: string): { zielwert: number | null; einheit: string } {
  const m = /^\s*(\d+(?:[.,]\d+)?)\s*(.*)$/.exec(beispiel);
  if (!m) return { zielwert: null, einheit: '' };
  const n = Number(m[1].replace(',', '.'));
  return { zielwert: n > 0 ? n : null, einheit: m[2].trim().slice(0, 100) };
}

function ausBibliothek(s: Stammdaten, index: unknown, stichtag: string | null): ZielDaten {
  if (typeof index !== 'number' || !Number.isInteger(index) || index < 0 || index >= s.zielbibliothek.length)
    throw new Fehler(400, `bibliothek: Index ${String(index)} gibt es nicht (0 bis ${s.zielbibliothek.length - 1}).`);
  const b = s.zielbibliothek[index];
  const w = b.zieltyp === 'menge' ? zielwertAus(b.zielwert_beispiel) : { zielwert: null, einheit: '' };
  return {
    ...ZIEL_LEER,
    bereich: b.bereich,
    ziel: b.ziel,
    zieltyp: b.zieltyp,
    messgroesse_nachweis: b.messgroesse_nachweis,
    zielwert: w.zielwert,
    einheit: w.einheit,
    stichtag,
    stufe_120: b.stufe_120,
    stufe_100: b.stufe_100,
    stufe_50: b.stufe_50,
  };
}

function karteTexte(e: Roh, alt: KarteInhalt | null): KarteInhalt {
  const i: KarteInhalt = alt ? { ...alt } : { funktion: '', abteilung: '', fuehrungskraft: '', ergebnis_gesamt: null, akte_id: null };
  for (const f of ['funktion', 'abteilung', 'fuehrungskraft'] as const) {
    const v = text(e, f);
    if (v !== undefined) i[f] = v;
  }
  return i;
}

function pruefeZeitraum(von: string, bis: string): void {
  if (bis <= von) throw new Fehler(400, `Der Zeitraum endet (${deDatum(bis)}) nicht nach seinem Beginn (${deDatum(von)}).`);
}

function pruefeDoppelt(k: Kontext, personId: number, von: string, ohne: number | null, name: string): void {
  const r = k.db.prepare('SELECT id FROM zielkarten WHERE user_id = ? AND person_id = ? AND zeitraum_von = ? AND id != ?').get(k.userId, personId, von, ohne ?? 0);
  if (r) throw new Fehler(409, `Für ${name} gibt es schon eine Zielkarte ab ${deDatum(von)}.`);
}

export function legeKarte(k: Kontext, eingabe: unknown): ZielkarteDetail {
  pruefeZugriff(k);
  const e = objekt(eingabe);
  if (typeof e.person_id !== 'number' || !Number.isInteger(e.person_id)) throw new Fehler(400, 'person_id fehlt: Für wen ist die Zielkarte?');
  const p = repo.holePerson(k, e.person_id);
  if (istRunde(p)) throw new Fehler(400, `„${p.name}“ ist eine Runde; Zielkarten gibt es nur für einzelne Mitarbeiter.`);
  if (p.beziehung !== 'mitarbeiter')
    throw new Fehler(400, `Zielkarten gibt es nur für Mitarbeiter. ${p.name} hat die Beziehung „${p.beziehung}“; das lässt sich an der Person ändern.`);
  let jahr = new Date().getFullYear();
  if (e.jahr !== undefined && e.jahr !== null) {
    if (typeof e.jahr !== 'number' || !Number.isInteger(e.jahr) || e.jahr < 2000 || e.jahr > 2200) throw new Fehler(400, 'jahr: vierstellige Jahreszahl, z. B. 2027.');
    jahr = e.jahr;
  }
  const von = datum(e, 'zeitraum_von') ?? `${jahr}-01-01`;
  const bis = datum(e, 'zeitraum_bis') ?? `${von.slice(0, 4)}-12-31`;
  pruefeZeitraum(von, bis);
  pruefeDoppelt(k, p.id, von, null, p.name);
  const inhalt = karteTexte(e, null);
  let vorlagen: ZielDaten[] = [];
  if (e.bibliothek !== undefined && e.bibliothek !== null) {
    if (!Array.isArray(e.bibliothek)) throw new Fehler(400, 'bibliothek: Liste von Indizes der Zielbibliothek.');
    if (e.bibliothek.length > MAX_ZIELE) throw new Fehler(400, `Eine Zielkarte hat höchstens ${MAX_ZIELE} Ziele.`);
    const s = leseStammdaten(k.db);
    vorlagen = e.bibliothek.map((i) => ausBibliothek(s, i, bis));
  }
  const id = repo.transaktion(k.db, () => {
    const r = k.db
      .prepare('INSERT INTO zielkarten(user_id, person_id, zeitraum_von, zeitraum_bis, inhalt) VALUES (?, ?, ?, ?, ?) RETURNING id')
      .get(k.userId, p.id, von, bis, enc(k, 'zielkarten', inhalt)) as { id: number };
    const ins = k.db.prepare('INSERT INTO ziele(zielkarte_id, nr, inhalt) VALUES (?, ?, ?)');
    vorlagen.forEach((z, i) => ins.run(r.id, i + 1, enc(k, 'ziele', z)));
    return r.id;
  });
  return baueDetail(k, karteZeile(k, id));
}

export function aendereKarte(k: Kontext, id: number, eingabe: unknown): ZielkarteDetail {
  pruefeZugriff(k);
  const e = objekt(eingabe);
  const r = karteZeile(k, id);
  sperre(r);
  const extra: Record<string, string | number | null> = {};
  const sp = datum(e, 'stand_per');
  if (sp !== undefined) extra.stand_per = sp;
  const von = datum(e, 'zeitraum_von', false);
  const bis = datum(e, 'zeitraum_bis', false);
  if ((von && von !== r.zeitraum_von) || (bis && bis !== r.zeitraum_bis)) {
    if (r.status !== 'entwurf') throw new Fehler(409, 'Der Zeitraum lässt sich nur im Entwurf ändern (vor der Vereinbarung).');
    const v = von ?? r.zeitraum_von;
    const b = bis ?? r.zeitraum_bis;
    pruefeZeitraum(v, b);
    if (v !== r.zeitraum_von) pruefeDoppelt(k, r.person_id, v, r.id, personKurz(k, r.person_id).name);
    extra.zeitraum_von = v;
    extra.zeitraum_bis = b;
  }
  speichereKarteInhalt(k, id, karteTexte(e, karteInhalt(k, r)), extra);
  return baueDetail(k, karteZeile(k, id));
}

export function vereinbaren(k: Kontext, id: number, a: Akteur): ZielkarteDetail {
  pruefeZugriff(k);
  const r = karteZeile(k, id);
  sperre(r);
  if (r.status === 'vereinbart') throw new Fehler(409, `Die Zielkarte ist schon vereinbart (am ${deDatum(r.vereinbart_am)}).`);
  const ziele = zieleVon(k, id);
  if (!ziele.length) throw new Fehler(400, 'Vereinbaren geht erst mit mindestens einem Ziel.');
  const erg = auswerten(zuKarte(k, r), ziele, nachweiseVon(k, id));
  if (!erg.gewichte_ok) throw new Fehler(400, `Vereinbaren geht erst, wenn die Gewichte genau 100 % ergeben (jetzt ${pz(erg.summe_gewichte)}).`);
  const ohneWert = ziele.filter((z) => z.zieltyp === 'menge' && !z.zielwert).map((z) => z.nr);
  if (ohneWert.length)
    throw new Fehler(400, `Vereinbaren geht erst, wenn jedes Mengenziel einen Zielwert hat (fehlt bei Ziel ${ohneWert.join(', ')}).`);
  const ohneTag = ziele.filter((z) => !z.stichtag).map((z) => z.nr);
  if (ohneTag.length) throw new Fehler(400, `Vereinbaren geht erst, wenn jedes Ziel einen Stichtag hat (fehlt bei Ziel ${ohneTag.join(', ')}).`);
  const tag = heute();
  repo.transaktion(k.db, () => {
    k.db.prepare("UPDATE zielkarten SET status = 'vereinbart', vereinbart_am = ?, updated_at = ? WHERE id = ? AND user_id = ?").run(tag, jetzt(), id, k.userId);
    schreibeVerlauf(k, {
      karteId: id,
      datum: tag,
      anlass: 'zielvereinbarung',
      herkunft: autoHerkunft(a),
      stand: `${ziele.length} ${ziele.length === 1 ? 'Ziel' : 'Ziele'} vereinbart, Gewichte 100 %.`,
      erstelltVon: a.name,
    });
  });
  return baueDetail(k, karteZeile(k, id));
}

const akteStatus = (g: number): akte.ZielStatus => (g >= 1 - 1e-9 ? 'erreicht' : g >= 0.5 - 1e-9 ? 'teilweise' : 'verfehlt');

export function abschliessen(k: Kontext, id: number, a: Akteur): ZielkarteDetail {
  pruefeZugriff(k);
  nurSitzung(a, 'Eine Zielkarte abschließen');
  const r = karteZeile(k, id);
  sperre(r);
  if (r.status !== 'vereinbart') throw new Fehler(409, 'Abschließen geht erst, wenn die Zielkarte vereinbart ist.');
  const karte = zuKarte(k, r);
  const ziele = zieleVon(k, id);
  const erg = auswerten(karte, ziele, nachweiseVon(k, id), karte.stand_per ?? heute());
  const g = erg.gesamtzielerreichung;
  const jahr = karte.zeitraum_von.slice(0, 4);
  const tag = heute();
  const zeilen = ziele.map((z, i) => {
    const e = erg.ziele[i];
    return `Ziel ${z.nr}: ${z.ziel} – Erreichung ${prozent(e.zielerreichung)}, Gewicht ${pz(z.gewicht)}, gewichtet ${prozent(e.gewichtet)}`;
  });
  const akteText = [
    `Gesamtzielerreichung ${prozent(g)} (offene Ziele zählen 0 %), festgeschrieben am ${deDatum(tag)}.`,
    `Zeitraum ${deDatum(karte.zeitraum_von)} bis ${deDatum(karte.zeitraum_bis)}, vereinbart am ${deDatum(karte.vereinbart_am)}.`,
    '',
    ...zeilen,
  ].join('\n');
  repo.transaktion(k.db, () => {
    const i = karteInhalt(k, r);
    const eintrag = { art: 'ziel', datum: jahr, status: akteStatus(g), titel: `Zielkarte ${jahr}: ${prozent(g)}`, text: akteText };
    let akteId: number | null = null;
    // früherer Abschluss (nach Zurücksetzen): denselben Eintrag aktualisieren. Nach dem Einspielen einer Sicherung
    // haben Einträge neue Ids; daher nur, wenn Person, Art und Jahr noch passen, sonst neu anlegen.
    const frueher =
      i.akte_id &&
      k.db
        .prepare("SELECT id FROM personalakte WHERE id = ? AND user_id = ? AND person_id = ? AND art = 'ziel' AND datum = ?")
        .get(i.akte_id, k.userId, karte.person_id, jahr);
    if (frueher) akteId = akte.aendere(k, i.akte_id!, eintrag).id;
    else akteId = akte.lege(k, karte.person_id, eintrag).id;
    speichereKarteInhalt(k, id, { ...i, ergebnis_gesamt: g, akte_id: akteId }, { status: 'abgeschlossen', abgeschlossen_am: tag });
    schreibeVerlauf(k, {
      karteId: id,
      datum: tag,
      anlass: 'jahresabschluss',
      herkunft: autoHerkunft(a),
      stand: `Gesamtzielerreichung ${prozent(g)} festgeschrieben (bisher bewertete Ziele ${prozent(erg.zielerreichung_bewertet)}; Ampel ${erg.ampel_zaehlung.gruen} / ${erg.ampel_zaehlung.gelb} / ${erg.ampel_zaehlung.rot}).`,
      erstelltVon: a.name,
    });
  });
  return baueDetail(k, karteZeile(k, id));
}

export function zuruecksetzen(k: Kontext, id: number, eingabe: unknown, a: Akteur): ZielkarteDetail {
  pruefeZugriff(k);
  nurSitzung(a, 'Eine Zielkarte zurücksetzen');
  const e = objekt(eingabe);
  const r = karteZeile(k, id);
  if (r.status === 'entwurf') throw new Fehler(409, 'Ein Entwurf lässt sich nicht weiter zurücksetzen.');
  const grund = grundAus(e, 'Zum Zurücksetzen');
  const neu: KartenStatus = r.status === 'abgeschlossen' ? 'vereinbart' : 'entwurf';
  repo.transaktion(k.db, () => {
    const i = karteInhalt(k, r);
    if (neu === 'vereinbart') speichereKarteInhalt(k, id, { ...i, ergebnis_gesamt: null }, { status: neu, abgeschlossen_am: null });
    else speichereKarteInhalt(k, id, i, { status: neu, vereinbart_am: null });
    schreibeVerlauf(k, {
      karteId: id,
      anlass: 'zielanpassung',
      herkunft: autoHerkunft(a),
      stand: `Status von „${STATUS_TEXT[r.status]}“ auf „${STATUS_TEXT[neu]}“ zurückgesetzt. Grund: ${grund}`,
      aenderung: [{ feld: 'status', alt: r.status, neu, grund }],
      erstelltVon: a.name,
    });
  });
  return baueDetail(k, karteZeile(k, id));
}

export function loescheKarte(k: Kontext, id: number, a: Akteur): void {
  pruefeZugriff(k);
  nurSitzung(a, 'Eine Zielkarte löschen');
  karteZeile(k, id);
  repo.transaktion(k.db, () => {
    k.db.prepare('DELETE FROM ziel_verlauf WHERE zielkarte_id = ?').run(id);
    k.db.prepare('DELETE FROM ziel_nachweise WHERE ziel_id IN (SELECT id FROM ziele WHERE zielkarte_id = ?)').run(id);
    k.db.prepare('DELETE FROM ziele WHERE zielkarte_id = ?').run(id);
    k.db.prepare('DELETE FROM zielkarten WHERE id = ? AND user_id = ?').run(id, k.userId);
  });
}

// ---------- Ziele ----------

const STUFEN_SCHLUESSEL = Object.keys(STUFENWERT) as Stufe[];
const AMPELN: Ampel[] = ['gruen', 'gelb', 'rot'];

/** Prüft die Felder eines Ziels und liefert die zusammengeführten Daten (alt + Änderungen). */
function pruefeZiel(e: Roh, alt: ZielDaten, a: Akteur): ZielDaten {
  const z: ZielDaten = { ...alt };
  for (const f of ['bereich', 'messgroesse_nachweis', 'einheit', 'stufe_120', 'stufe_100', 'stufe_50', 'abnahme_durch', 'kommentar'] as const) {
    const v = text(e, f);
    if (v !== undefined) z[f] = v;
  }
  if (e.ziel !== undefined) z.ziel = text(e, 'ziel', true)!;
  if (!z.ziel) throw new Fehler(400, 'Bitte das Ziel beschreiben (Feld „ziel“).');
  if (e.zieltyp !== undefined) {
    if (e.zieltyp !== 'menge' && e.zieltyp !== 'stufe') throw new Fehler(400, 'Zieltyp: menge oder stufe.');
    z.zieltyp = e.zieltyp;
  }
  const zw = zahl(e, 'zielwert');
  if (zw !== undefined) {
    if (zw !== null && z.zieltyp !== 'menge') throw new Fehler(400, 'Einen Zielwert gibt es nur bei Mengenzielen.');
    if (zw !== null && zw <= 0) throw new Fehler(400, 'Der Zielwert muss größer als 0 sein.');
    z.zielwert = zw;
  }
  const st = datum(e, 'stichtag');
  if (st !== undefined) z.stichtag = st;
  const gw = zahl(e, 'gewicht');
  if (gw !== undefined) {
    if (gw === null || gw < 0 || gw > 1) throw new Fehler(400, 'Gewicht: Anteil zwischen 0 und 1 (0,15 = 15 %).');
    z.gewicht = gw;
  }
  const im = zahl(e, 'ist_manuell');
  if (im !== undefined) {
    if (im !== null && z.zieltyp !== 'menge') throw new Fehler(400, 'Ein Ist gibt es nur bei Mengenzielen.');
    if (im !== null && im < 0) throw new Fehler(400, 'Ist manuell: Zahl ab 0 oder leer.');
    z.ist_manuell = im;
  }
  // Bewerten nur aus der Oberfläche; unveränderte Werte (z. B. ein ganzes Formular) stören nicht
  if (e.bewertete_stufe !== undefined) {
    const v = e.bewertete_stufe === '' ? null : e.bewertete_stufe;
    if (v !== alt.bewertete_stufe) nurSitzung(a, 'Stufen bewerten');
    if (v !== null && !STUFEN_SCHLUESSEL.includes(v as Stufe)) throw new Fehler(400, `Bewertete Stufe: ${STUFEN_SCHLUESSEL.join(', ')} oder leer.`);
    if (v !== null && z.zieltyp !== 'stufe') throw new Fehler(400, 'Eine Stufe gibt es nur bei Stufenzielen; Mengenziele rechnen aus dem Ist.');
    z.bewertete_stufe = v as Stufe | null;
  }
  if (e.einschaetzung !== undefined) {
    const v = e.einschaetzung === '' ? null : e.einschaetzung;
    if (v !== alt.einschaetzung) nurSitzung(a, 'Die Einschätzung setzen');
    if (v !== null && !AMPELN.includes(v as Ampel)) throw new Fehler(400, 'Einschätzung: gruen, gelb, rot oder leer.');
    if (v !== null && z.zieltyp !== 'stufe') throw new Fehler(400, 'Eine Einschätzung gibt es nur bei Stufenzielen.');
    z.einschaetzung = v as Ampel | null;
  }
  // Wechsel des Zieltyps: was zum anderen Typ gehört, fällt weg
  if (z.zieltyp === 'stufe') {
    z.zielwert = null;
    z.ist_manuell = null;
  } else {
    z.bewertete_stufe = null;
    z.einschaetzung = null;
  }
  return z;
}

function nrAus(e: Roh): number | undefined {
  const v = e.nr;
  if (v === undefined || v === null) return undefined;
  if (typeof v !== 'number' || !Number.isInteger(v) || v < 1 || v > MAX_ZIELE) throw new Fehler(400, `Nr.: ganze Zahl von 1 bis ${MAX_ZIELE}.`);
  return v;
}

const wertText = (feld: string, v: unknown): string => {
  if (v === null || v === undefined || v === '') return '–';
  if (feld === 'gewicht' && typeof v === 'number') return pz(v);
  if (feld === 'stichtag' && typeof v === 'string') return deDatum(v);
  if (typeof v === 'number') return String(v).replace('.', ',');
  const s = String(v);
  return `„${s.length > 80 ? s.slice(0, 79) + '…' : s}“`;
};

function anpassungText(nr: number, liste: Zielanpassung[], grund: string): string {
  return `Ziel ${nr}: ${liste.map((x) => `${nameVon(x.feld)} ${wertText(x.feld, x.alt)} → ${wertText(x.feld, x.neu)}`).join('; ')}. Grund: ${grund}`;
}

export function legeZiel(k: Kontext, karteId: number, eingabe: unknown, a: Akteur): Ziel {
  pruefeZugriff(k);
  const e = objekt(eingabe);
  const r = karteZeile(k, karteId);
  sperre(r);
  const vorhanden = zieleVon(k, karteId);
  if (vorhanden.length >= MAX_ZIELE) throw new Fehler(409, `Eine Zielkarte hat höchstens ${MAX_ZIELE} Ziele.`);
  const basis =
    e.bibliothek !== undefined && e.bibliothek !== null ? ausBibliothek(leseStammdaten(k.db), e.bibliothek, r.zeitraum_bis) : { ...ZIEL_LEER, stichtag: r.zeitraum_bis };
  const z = pruefeZiel(e, basis, a);
  const belegt = new Set(vorhanden.map((x) => x.nr));
  let nr = nrAus(e);
  if (nr !== undefined && belegt.has(nr)) throw new Fehler(409, `Nr. ${nr} ist auf dieser Zielkarte schon vergeben.`);
  nr ??= [1, 2, 3, 4, 5, 6, 7, 8].find((n) => !belegt.has(n))!;
  const grund = r.status === 'vereinbart' ? grundAus(e, 'Die Zielkarte ist vereinbart: Für ein neues Ziel') : null;
  const id = repo.transaktion(k.db, () => {
    const neu = k.db.prepare('INSERT INTO ziele(zielkarte_id, nr, inhalt) VALUES (?, ?, ?) RETURNING id').get(karteId, nr, enc(k, 'ziele', z)) as { id: number };
    if (grund !== null) {
      const aenderung = [{ feld: 'ziel', alt: null, neu: z.ziel, grund }];
      schreibeVerlauf(k, {
        karteId,
        zielId: neu.id,
        anlass: 'zielanpassung',
        herkunft: autoHerkunft(a),
        stand: `Ziel ${nr} neu: „${z.ziel}“ (Gewicht ${pz(z.gewicht)}). Grund: ${grund}`,
        aenderung,
        erstelltVon: a.name,
      });
    }
    k.db.prepare('UPDATE zielkarten SET updated_at = ? WHERE id = ?').run(jetzt(), karteId);
    return neu.id;
  });
  return zielMitKarte(k, id).ziel;
}

export function aendereZiel(k: Kontext, zielId: number, eingabe: unknown, a: Akteur): Ziel {
  pruefeZugriff(k);
  const e = objekt(eingabe);
  const { ziel: alt, karte } = zielMitKarte(k, zielId);
  sperre(karte);
  const z = pruefeZiel(e, zielDaten(alt), a);
  const nr = nrAus(e) ?? alt.nr;
  if (nr !== alt.nr && k.db.prepare('SELECT id FROM ziele WHERE zielkarte_id = ? AND nr = ?').get(karte.id, nr))
    throw new Fehler(409, `Nr. ${nr} ist auf dieser Zielkarte schon vergeben.`);
  let aenderung: Zielanpassung[] = [];
  let grund = '';
  if (karte.status === 'vereinbart') {
    const geaendert = VEREINBARTE_FELDER.filter((f) => !gleich(alt[f], z[f]));
    if (geaendert.length) {
      grund = grundAus(e, `Die Zielkarte ist vereinbart: Für die Änderung an ${geaendert.map(nameVon).join(', ')}`);
      aenderung = geaendert.map((f) => ({ feld: f, alt: alt[f], neu: z[f], grund }));
    }
  }
  repo.transaktion(k.db, () => {
    k.db.prepare('UPDATE ziele SET nr = ?, inhalt = ?, updated_at = ? WHERE id = ?').run(nr, enc(k, 'ziele', z), jetzt(), zielId);
    if (aenderung.length)
      schreibeVerlauf(k, {
        karteId: karte.id,
        zielId,
        anlass: 'zielanpassung',
        herkunft: autoHerkunft(a),
        stand: anpassungText(nr, aenderung, grund),
        aenderung,
        erstelltVon: a.name,
      });
    k.db.prepare('UPDATE zielkarten SET updated_at = ? WHERE id = ?').run(jetzt(), karte.id);
  });
  return zielMitKarte(k, zielId).ziel;
}

export function loescheZiel(k: Kontext, zielId: number, grundRoh: unknown, a: Akteur): void {
  pruefeZugriff(k);
  const { ziel, karte } = zielMitKarte(k, zielId);
  sperre(karte);
  const grund = karte.status === 'vereinbart' ? grundAus({ grund: grundRoh }, 'Die Zielkarte ist vereinbart: Zum Löschen eines Ziels') : null;
  repo.transaktion(k.db, () => {
    k.db.prepare('DELETE FROM ziel_nachweise WHERE ziel_id = ?').run(zielId);
    k.db.prepare('UPDATE ziel_verlauf SET ziel_id = NULL WHERE ziel_id = ?').run(zielId);
    k.db.prepare('DELETE FROM ziele WHERE id = ?').run(zielId);
    if (grund !== null)
      schreibeVerlauf(k, {
        karteId: karte.id,
        anlass: 'zielanpassung',
        herkunft: autoHerkunft(a),
        stand: `Ziel ${ziel.nr} „${ziel.ziel}“ gestrichen (Gewicht ${pz(ziel.gewicht)}). Grund: ${grund}`,
        aenderung: [{ feld: 'ziel', alt: ziel.ziel, neu: null, grund }],
        erstelltVon: a.name,
      });
    k.db.prepare('UPDATE zielkarten SET updated_at = ? WHERE id = ?').run(jetzt(), karte.id);
  });
}

// ---------- Nachweise ----------

/** Wert eines Nachweises: angegebener Wert vor Punktekatalog. */
function wertFuer(k: Kontext, art: string, wert: number | null | undefined, ziel: Ziel): number | null {
  if (wert !== undefined && wert !== null) return wert;
  if (art === ART_MANUELL) throw new Fehler(400, `Bei „${ART_MANUELL}“ bitte den Wert angeben.`);
  const p = leseStammdaten(k.db).punktekatalog.find((x) => x.art === art);
  if (p) return p.punkte;
  if (ziel.zieltyp === 'stufe') return 0;
  return null;
}

export function legeNachweis(k: Kontext, zielId: number, eingabe: unknown, a: Akteur): Nachweis {
  pruefeZugriff(k);
  const e = objekt(eingabe);
  const { ziel, karte } = zielMitKarte(k, zielId);
  sperre(karte);
  const d = datum(e, 'datum') ?? heute();
  const art = text(e, 'art', true, 200)!;
  const titel = text(e, 'titel', true)!;
  const fundstelle = text(e, 'fundstelle') ?? '';
  const wert = wertFuer(k, art, zahl(e, 'wert'), ziel);
  if (wert === null) throw new Fehler(400, `„${art}“ steht nicht im Punktekatalog. Bitte einen Wert angeben oder „${ART_MANUELL}“ wählen.`);
  const herkunft = herkunftAus(e, a);
  let bestaetigt: boolean | null = null;
  if (e.bestaetigen !== undefined && e.bestaetigen !== null && e.bestaetigen !== false) {
    if (e.bestaetigen !== true) throw new Fehler(400, 'bestaetigen: true oder false.');
    nurSitzung(a, 'Nachweise beim Erfassen bestätigen');
    bestaetigt = true;
  }
  const inhalt: NachweisInhalt = {
    datum: d,
    art,
    titel,
    fundstelle,
    wert,
    erfasst_von: a.name,
    bestaetigt_von: bestaetigt ? a.bestaetiger : null,
    bestaetigt_am: bestaetigt ? jetzt() : null,
    ablehnungsgrund: '',
  };
  const r = k.db
    .prepare('INSERT INTO ziel_nachweise(ziel_id, herkunft, bestaetigt, inhalt) VALUES (?, ?, ?, ?) RETURNING id')
    .get(zielId, herkunft, bestaetigt ? 1 : null, enc(k, 'ziel_nachweise', inhalt)) as { id: number };
  return nachweisMitKarte(k, r.id).nachweis;
}

export function aendereNachweis(k: Kontext, id: number, eingabe: unknown, a: Akteur): Nachweis {
  pruefeZugriff(k);
  const e = objekt(eingabe);
  const { nachweis: alt, karte } = nachweisMitKarte(k, id);
  sperre(karte);
  const n: Nachweis = { ...alt };
  const d = datum(e, 'datum', false);
  if (d) n.datum = d;
  const art = text(e, 'art', false, 200);
  if (art !== undefined) {
    if (!art) throw new Fehler(400, 'Art fehlt.');
    n.art = art;
  }
  const titel = text(e, 'titel');
  if (titel !== undefined) {
    if (!titel) throw new Fehler(400, 'Titel fehlt.');
    n.titel = titel;
  }
  const fundstelle = text(e, 'fundstelle');
  if (fundstelle !== undefined) n.fundstelle = fundstelle;
  const w = zahl(e, 'wert');
  if (w !== undefined && w !== null) n.wert = w;
  else if (art !== undefined && art !== alt.art) {
    // andere Art ohne eigenen Wert: Punkte aus dem Katalog, sonst bleibt der bisherige Wert
    const p = leseStammdaten(k.db).punktekatalog.find((x) => x.art === art);
    if (p) n.wert = p.punkte;
  }
  // Ändert ein API-Zugang einen schon entschiedenen Nachweis, muss neu bestätigt werden
  const anders = (['datum', 'art', 'titel', 'fundstelle', 'wert'] as const).some((f) => n[f] !== alt[f]);
  if (!a.sitzung && anders && alt.bestaetigt !== null) {
    n.bestaetigt = null;
    n.bestaetigt_von = null;
    n.bestaetigt_am = null;
    n.ablehnungsgrund = '';
  }
  speichereNachweis(k, n);
  return nachweisMitKarte(k, id).nachweis;
}

export function bestaetigeNachweis(k: Kontext, id: number, ausdruecklich: boolean, a: Akteur): Nachweis {
  pruefeZugriff(k);
  const { nachweis, karte } = nachweisMitKarte(k, id);
  sperre(karte);
  if (!a.sitzung && ausdruecklich !== true)
    throw new Fehler(
      400,
      'Nachweise bestätigt der Benutzer selbst. Über API-Token oder MCP nur mit ausdruecklich: true und nur, nachdem der Benutzer es im Chat ausdrücklich bestätigt hat.',
    );
  speichereNachweis(k, { ...nachweis, bestaetigt: true, bestaetigt_von: a.bestaetiger, bestaetigt_am: jetzt(), ablehnungsgrund: '' });
  return nachweisMitKarte(k, id).nachweis;
}

export function lehneNachweisAb(k: Kontext, id: number, eingabe: unknown, a: Akteur): Nachweis {
  pruefeZugriff(k);
  const e = objekt(eingabe);
  const { nachweis, karte } = nachweisMitKarte(k, id);
  sperre(karte);
  const grund = grundAus(e, 'Zum Ablehnen');
  speichereNachweis(k, { ...nachweis, bestaetigt: false, bestaetigt_von: a.bestaetiger, bestaetigt_am: jetzt(), ablehnungsgrund: grund });
  return nachweisMitKarte(k, id).nachweis;
}

export function loescheNachweis(k: Kontext, id: number, a: Akteur): void {
  pruefeZugriff(k);
  const { nachweis, karte } = nachweisMitKarte(k, id);
  sperre(karte);
  if (!a.sitzung && nachweis.bestaetigt !== null)
    throw new Fehler(403, 'Über API-Token oder MCP lassen sich nur offene Nachweise löschen; bestätigte und abgelehnte nur in der Oberfläche.');
  k.db.prepare('DELETE FROM ziel_nachweise WHERE id = ?').run(id);
}

// ---------- Verlauf ----------

const ANLAESSE = Object.keys(ANLASS_TEXT) as Anlass[];
/** automatisch erzeugte Protokolleinträge: nicht löschbar */
export const FESTE_ANLAESSE: Anlass[] = ['zielanpassung', 'zielvereinbarung', 'jahresabschluss'];

export function legeVerlauf(k: Kontext, karteId: number, eingabe: unknown, a: Akteur): ZielVerlauf {
  pruefeZugriff(k);
  const e = objekt(eingabe);
  const r = karteZeile(k, karteId);
  sperre(r);
  const d = datum(e, 'datum') ?? heute();
  if (!ANLAESSE.includes(e.anlass as Anlass)) throw new Fehler(400, `Anlass: ${ANLAESSE.join(', ')}.`);
  const anlass = e.anlass as Anlass;
  let zielId: number | null = null;
  if (e.ziel_id !== undefined && e.ziel_id !== null) {
    if (typeof e.ziel_id !== 'number' || !Number.isInteger(e.ziel_id)) throw new Fehler(400, 'ziel_id: Id eines Ziels dieser Zielkarte oder leer.');
    if (!k.db.prepare('SELECT id FROM ziele WHERE id = ? AND zielkarte_id = ?').get(e.ziel_id, karteId)) throw new Fehler(400, 'Dieses Ziel gehört nicht zu der Zielkarte.');
    zielId = e.ziel_id;
  }
  const stand = text(e, 'stand') ?? '';
  const massnahme = text(e, 'massnahme') ?? '';
  const wer = text(e, 'wer', false, 200) ?? '';
  const bis = datum(e, 'bis') ?? null;
  const herkunft = herkunftAus(e, a);
  if (!stand && !massnahme) throw new Fehler(400, 'Bitte Stand oder Maßnahme eintragen.');
  const alsAufgabe = e.als_aufgabe === true;
  if (e.als_aufgabe !== undefined && e.als_aufgabe !== null && typeof e.als_aufgabe !== 'boolean') throw new Fehler(400, 'als_aufgabe: true oder false.');
  if (alsAufgabe && !massnahme) throw new Fehler(400, 'Für eine Aufgabe bitte eine Maßnahme angeben (sie wird der Titel).');
  const id = repo.transaktion(k.db, () => {
    let aufgabeId: number | null = null;
    if (alsAufgabe) {
      const p = repo.holePerson(k, r.person_id);
      const rl = repo.rollen(k);
      const rolle = rl.find((x) => x.beziehung.includes(p.beziehung))?.code ?? rl[0]?.code;
      const t = repo.erstelleAufgabe(k, {
        titel: massnahme.slice(0, 500),
        rolle,
        person_id: p.id,
        ...(bis ? { faellig: bis } : {}),
        tags: [`ziel${r.zeitraum_von.slice(0, 4)}`],
        vertraulich: true,
      });
      aufgabeId = t.id;
    }
    return schreibeVerlauf(k, { karteId, zielId, datum: d, anlass, herkunft, aufgabeId, stand, massnahme, wer, bis, erstelltVon: a.name });
  });
  k.db.prepare('UPDATE zielkarten SET updated_at = ? WHERE id = ?').run(jetzt(), karteId);
  const v = k.db.prepare(`SELECT ${V_SPALTEN} FROM ziel_verlauf v WHERE v.id = ?`).get(id) as unknown as VerlaufZeile;
  return zuVerlauf(k, v);
}

export function loescheVerlauf(k: Kontext, id: number, a: Akteur): void {
  pruefeZugriff(k);
  nurSitzung(a, 'Verlaufseinträge löschen');
  const v = k.db
    .prepare(`SELECT ${V_SPALTEN} FROM ziel_verlauf v JOIN zielkarten c ON c.id = v.zielkarte_id WHERE v.id = ? AND c.user_id = ?`)
    .get(id, k.userId) as VerlaufZeile | undefined;
  if (!v) throw new Fehler(404, 'Verlaufseintrag nicht gefunden');
  sperre(karteZeile(k, v.zielkarte_id));
  if (FESTE_ANLAESSE.includes(v.anlass))
    throw new Fehler(409, `Einträge „${ANLASS_TEXT[v.anlass]}“ gehören zum Protokoll der Zielkarte und lassen sich nicht löschen.`);
  k.db.prepare('DELETE FROM ziel_verlauf WHERE id = ?').run(id);
}

// ---------- Kurzformen für MCP ----------

export function kurzErgebnis(e: KartenErgebnis) {
  return {
    gewichte: pz(e.summe_gewichte),
    ...(e.gewichte_ok ? {} : { gewichte_pruefen: true }),
    bisher_bewertet: prozent(e.zielerreichung_bewertet),
    gesamt: prozent(e.gesamtzielerreichung),
    ampel: `${e.ampel_zaehlung.gruen} grün / ${e.ampel_zaehlung.gelb} gelb / ${e.ampel_zaehlung.rot} rot`,
    unbestaetigte_nachweise: e.unbestaetigt,
  };
}
