// Vorhaben: gemeinsame Themen mehrerer Benutzer mit Meilensteinen, Ampel, Aufgaben und Verlauf
// (KONZEPT.md Abschnitt 21.2).
//
// Grundsätze:
// - Jedes Vorhaben hat einen eigenen Datenschlüssel, abgeleitet mit HKDF-SHA-256 aus dem Hauptschlüssel
//   und der Vorhaben-Id (AES-256-GCM, AAD „<tabelle>.inhalt:v<vorhabenId>“). Das schützt gegen einen
//   Diebstahl der Datenbank, nicht gegen den Betreiber des Servers, der den Hauptschlüssel hat.
// - Inhalte gibt der Server nur an Mitglieder heraus. Für alle anderen gibt es ein Vorhaben nicht (404).
//   Der Verantwortliche ist immer Mitglied.
// - Alle Mitglieder dürfen alles im Vorhaben ändern. Löschen, Mitglieder verwalten und die Verantwortung
//   übergeben darf nur der Verantwortliche (403). Jedes Mitglied außer dem Verantwortlichen kann austreten.
// - Mitglieder werden können nur Kollegen, die „Aufgaben von Kollegen empfangen“ eingeschaltet haben.
// - Gemeinsame Aufgaben liegen im Vorhaben, nicht in den privaten Listen. „Ins Vorhaben verschieben“
//   legt eine gemeinsame Aufgabe an und löscht die private (der private Verlauf bleibt privat und geht
//   mit ihr); vertrauliche Aufgaben nie.
// - Vorhaben gehören nicht in die Sicherung eines Benutzers (geteilte Daten).

import { hkdfSync } from 'node:crypto';
import type { DB } from '../db.ts';
import type { AlltagModul } from './basis.ts';
import type { McpHilfen, Werkzeug } from '../mcp.ts';
import { entschluessele, verschluessele } from '../crypto.ts';
import { leseEmail } from '../auth.ts';
import { mailBereit, sende, type Nachricht } from '../mail.ts';
import { absatz, esc, F, karte, knopf, mailRahmen } from '../mail-html.ts';
import * as repo from '../repo.ts';
import { Fehler, type Kontext } from '../repo.ts';
import { anzeigeName, istAuffindbar } from '../zuweisung.ts';
import { funktionAn } from '../funktionen.ts';
import { heute as heuteIso, plusTage } from '../../shared/dates.ts';
import { istRunde, STANDARD_ROLLEN } from '../../shared/types.ts';
import {
  AMPELN,
  AMPEL_TEXT,
  ampelAuto,
  istOffen,
  MAX_MEILENSTEINE,
  MAX_VORHABEN_AUFGABEN,
  MAX_VORHABEN_JE_BENUTZER,
  MAX_VORHABEN_MITGLIEDER,
  VORHABEN_STATUS,
  type Ampel,
  type KalenderMeilenstein,
  type MeineVorhabenAufgabe,
  type VerlaufArt,
  parseVorhabenKurzschrift,
  type VorhabenAufgabe,
  type VorhabenAufgabeStatus,
  type VorhabenBeteiligter,
  type VorhabenDetail,
  type VorhabenKurz,
  type VorhabenMeilenstein,
  type VorhabenPerson,
  type VorhabenStatus,
  type VorhabenVerlauf,
} from '../../shared/vorhaben.ts';

const DATUM = /^\d{4}-\d{2}-\d{2}$/;
const jetzt = () => new Date().toISOString();
const AUFGABE_STATUS: VorhabenAufgabeStatus[] = ['offen', 'wartet', 'erledigt', 'verworfen'];

/** Was die Funktionen hier vom Kontext brauchen (auch ohne Benutzerschlüssel, z. B. beim Löschen eines Kontos). */
type VK = Pick<Kontext, 'db' | 'userId' | 'haupt'>;

// ---------- Schlüssel ----------

const SALZ = Buffer.from('aufgaben/vorhaben/v1', 'utf8');
const schluesselCache = new WeakMap<Buffer, Map<number, Buffer>>();

/** Datenschlüssel eines Vorhabens: HKDF-SHA-256(Hauptschlüssel, Salz, „vorhaben:<id>“), 32 Byte. */
export function vorhabenSchluessel(haupt: Buffer, vorhabenId: number): Buffer {
  let m = schluesselCache.get(haupt);
  if (!m) schluesselCache.set(haupt, (m = new Map()));
  let k = m.get(vorhabenId);
  if (!k) {
    k = Buffer.from(hkdfSync('sha256', haupt, SALZ, Buffer.from(`vorhaben:${vorhabenId}`, 'utf8'), 32));
    m.set(vorhabenId, k);
  }
  return k;
}

function haupt(k: VK): Buffer {
  if (!k.haupt) throw new Fehler(500, 'Vorhaben nicht verfügbar (Hauptschlüssel fehlt)');
  return k.haupt;
}

type Tabelle = 'vorhaben' | 'vorhaben_meilensteine' | 'vorhaben_aufgaben' | 'vorhaben_verlauf' | 'vorhaben_personen';
const enc = (k: VK, tab: Tabelle, vid: number, wert: unknown) => verschluessele(vorhabenSchluessel(haupt(k), vid), JSON.stringify(wert), `${tab}.inhalt:v${vid}`);
function dec<T>(k: VK, tab: Tabelle, vid: number, wert: string): T {
  return JSON.parse(entschluessele(vorhabenSchluessel(haupt(k), vid), wert, `${tab}.inhalt:v${vid}`)) as T;
}

// ---------- Zeilen ----------

interface VRow {
  id: number;
  verantwortlich_id: number;
  status: VorhabenStatus;
  ampel: Ampel | null;
  von: string | null;
  bis: string | null;
  inhalt: string;
  created_at: string;
  updated_at: string;
}
interface VInhalt {
  name: string;
  ziel: string;
  ampel_kommentar?: string;
}
interface MRow {
  id: number;
  vorhaben_id: number;
  datum: string;
  erledigt_at: string | null;
  pos: number;
  inhalt: string;
}
interface MInhalt {
  titel: string;
  notiz?: string;
}
interface ARow {
  id: number;
  vorhaben_id: number;
  meilenstein_id: number | null;
  zustaendig_id: number | null;
  zustaendig_person: number | null;
  gemeldet_at: string | null;
  erstellt_von: number | null;
  status: VorhabenAufgabeStatus;
  prio: number;
  faellig: string | null;
  erledigt_at: string | null;
  inhalt: string;
  created_at: string;
  updated_at: string;
}
interface AInhalt {
  titel: string;
  notiz?: string;
  /** frei eingetragener Name, wenn kein Mitglied zuständig ist (auch der Name einer ausgeschiedenen Person) */
  zustaendig_name?: string;
  /** Abnahme: Name der Person, die die Aufgabe als erledigt gemeldet hat */
  gemeldet_von?: string;
}
interface PRow {
  vorhaben_id: number;
  person_id: number;
  user_id: number;
  inhalt: string;
  seit: string;
}
interface PInhalt {
  name: string;
}
interface LRow {
  id: number;
  vorhaben_id: number;
  user_id: number | null;
  art: VerlaufArt;
  datum: string;
  inhalt: string;
  created_at: string;
}
interface LInhalt {
  text: string;
  autor: string;
  begruendung?: string;
  entschieden_von?: string;
}

const name = (k: VK, userId: number) => anzeigeName(k.db, userId);

function zeile(k: VK, id: unknown): VRow {
  if (typeof id !== 'number' || !Number.isInteger(id)) throw new Fehler(404, 'Vorhaben nicht gefunden');
  const r = k.db
    .prepare('SELECT v.* FROM vorhaben v JOIN vorhaben_mitglieder m ON m.vorhaben_id = v.id AND m.user_id = ? WHERE v.id = ?')
    .get(k.userId, id) as VRow | undefined;
  if (!r) throw new Fehler(404, 'Vorhaben nicht gefunden');
  return r;
}

function nurVerantwortlich(k: VK, v: VRow, was: string): void {
  if (v.verantwortlich_id !== k.userId) throw new Fehler(403, `Nur der Verantwortliche des Vorhabens kann ${was}.`);
}

const beruehre = (k: VK, vid: number) => k.db.prepare('UPDATE vorhaben SET updated_at = ? WHERE id = ?').run(jetzt(), vid);

function protokolliere(k: VK, vid: number, art: VerlaufArt, text: string, extra: Partial<LInhalt> = {}, datum = heuteIso()): number {
  const inhalt: LInhalt = { text, autor: k.userId ? name(k, k.userId) : '', ...extra };
  const r = k.db
    .prepare('INSERT INTO vorhaben_verlauf(vorhaben_id, user_id, art, datum, inhalt) VALUES (?, ?, ?, ?, ?) RETURNING id')
    .get(vid, k.userId || null, art, datum, enc(k, 'vorhaben_verlauf', vid, inhalt)) as { id: number };
  return r.id;
}

// ---------- Prüfen ----------

function textFeld(e: Record<string, unknown>, feld: string, max: number, pflicht = false): string | undefined {
  const v = e[feld];
  if (v === undefined || (v === null && !pflicht)) return v === null ? '' : undefined;
  if (typeof v !== 'string') throw new Fehler(400, `${feld}: Text erwartet`);
  const t = v.trim();
  if (t.length > max) throw new Fehler(400, `${feld}: höchstens ${max} Zeichen`);
  if (pflicht && !t) throw new Fehler(400, `${feld} fehlt`);
  return t;
}

function datumFeld(e: Record<string, unknown>, feld: string, pflicht = false): string | null | undefined {
  const v = e[feld];
  if (v === undefined) {
    if (pflicht) throw new Fehler(400, `${feld} fehlt (YYYY-MM-DD)`);
    return undefined;
  }
  if (v === null) {
    if (pflicht) throw new Fehler(400, `${feld} fehlt (YYYY-MM-DD)`);
    return null;
  }
  if (typeof v !== 'string' || !DATUM.test(v)) throw new Fehler(400, `${feld}: YYYY-MM-DD${pflicht ? '' : ' oder null'}`);
  return v;
}

function objekt(body: unknown): Record<string, unknown> {
  if (!body || typeof body !== 'object' || Array.isArray(body)) throw new Fehler(400, 'Objekt erwartet');
  return body as Record<string, unknown>;
}

const istMitglied = (db: DB, vid: number, userId: number) => !!db.prepare('SELECT 1 FROM vorhaben_mitglieder WHERE vorhaben_id = ? AND user_id = ?').get(vid, userId);

// ---------- Lesen ----------

function personenZeilen(k: VK, vid: number): PRow[] {
  return k.db.prepare('SELECT * FROM vorhaben_personen WHERE vorhaben_id = ? ORDER BY seit, person_id').all(vid) as unknown as PRow[];
}
function zuPerson(k: VK, r: PRow): VorhabenPerson {
  return {
    person_id: r.person_id,
    name: dec<PInhalt>(k, 'vorhaben_personen', r.vorhaben_id, r.inhalt).name,
    seit: r.seit,
    eingebunden_von: r.user_id,
    eingebunden_von_name: name(k, r.user_id),
  };
}

function meilensteinZeilen(k: VK, vid: number): MRow[] {
  return k.db.prepare('SELECT * FROM vorhaben_meilensteine WHERE vorhaben_id = ? ORDER BY datum, pos, id').all(vid) as unknown as MRow[];
}
function aufgabenZeilen(k: VK, vid: number): ARow[] {
  return k.db.prepare('SELECT * FROM vorhaben_aufgaben WHERE vorhaben_id = ? ORDER BY id').all(vid) as unknown as ARow[];
}

function zuMeilenstein(k: VK, r: MRow): VorhabenMeilenstein {
  const i = dec<MInhalt>(k, 'vorhaben_meilensteine', r.vorhaben_id, r.inhalt);
  return { id: r.id, titel: i.titel, notiz: i.notiz ?? '', datum: r.datum, erledigt_at: r.erledigt_at, pos: r.pos };
}

/** Name einer eingebundenen Person (verschlüsselt mit dem Schlüssel des Vorhabens) */
function personName(k: VK, vid: number, personId: number): string | null {
  const r = k.db.prepare('SELECT inhalt FROM vorhaben_personen WHERE vorhaben_id = ? AND person_id = ?').get(vid, personId) as { inhalt: string } | undefined;
  return r ? dec<PInhalt>(k, 'vorhaben_personen', vid, r.inhalt).name : null;
}

function zuAufgabe(k: VK, r: ARow): VorhabenAufgabe {
  const i = dec<AInhalt>(k, 'vorhaben_aufgaben', r.vorhaben_id, r.inhalt);
  const gemeldet = r.gemeldet_at && istOffen(r.status) ? r.gemeldet_at : null;
  return {
    id: r.id,
    vorhaben_id: r.vorhaben_id,
    meilenstein_id: r.meilenstein_id,
    titel: i.titel,
    notiz: i.notiz ?? '',
    zustaendig_id: r.zustaendig_id,
    zustaendig_person_id: r.zustaendig_person ?? null,
    gemeldet_at: gemeldet,
    gemeldet_von: gemeldet ? (i.gemeldet_von ?? null) : null,
    zustaendig_name:
      r.zustaendig_id != null
        ? name(k, r.zustaendig_id)
        : r.zustaendig_person != null
          ? (personName(k, r.vorhaben_id, r.zustaendig_person) ?? i.zustaendig_name ?? '')
          : (i.zustaendig_name ?? ''),
    status: r.status,
    prio: Math.min(2, Math.max(0, r.prio)) as 0 | 1 | 2,
    faellig: r.faellig,
    erledigt_at: r.erledigt_at,
    erstellt_von: r.erstellt_von,
    created_at: r.created_at,
    updated_at: r.updated_at,
  };
}

function zuVerlauf(k: VK, r: LRow): VorhabenVerlauf {
  const i = dec<LInhalt>(k, 'vorhaben_verlauf', r.vorhaben_id, r.inhalt);
  return {
    id: r.id,
    user_id: r.user_id,
    autor: r.user_id != null ? name(k, r.user_id) : i.autor || 'ehemaliges Mitglied',
    art: r.art,
    datum: r.datum,
    text: i.text,
    ...(r.art === 'entscheidung' ? { begruendung: i.begruendung ?? '', entschieden_von: i.entschieden_von ?? '' } : {}),
    created_at: r.created_at,
  };
}

function kurz(k: VK, v: VRow, tag: string): VorhabenKurz {
  const i = dec<VInhalt>(k, 'vorhaben', v.id, v.inhalt);
  const ms = meilensteinZeilen(k, v.id);
  const aufg = k.db.prepare('SELECT status, faellig, meilenstein_id, zustaendig_id FROM vorhaben_aufgaben WHERE vorhaben_id = ?').all(v.id) as unknown as Pick<
    ARow,
    'status' | 'faellig' | 'meilenstein_id' | 'zustaendig_id'
  >[];
  const auto = ampelAuto(
    ms.map((m) => ({ id: m.id, datum: m.datum, erledigt: m.erledigt_at != null })),
    aufg,
    tag,
  );
  const offen = aufg.filter((a) => istOffen(a.status));
  const naechster = ms.find((m) => m.erledigt_at == null);
  const anzahl = (k.db.prepare('SELECT count(*) n FROM vorhaben_mitglieder WHERE vorhaben_id = ?').get(v.id) as { n: number }).n;
  return {
    id: v.id,
    name: i.name,
    ziel: i.ziel ?? '',
    status: v.status,
    von: v.von,
    bis: v.bis,
    ampel: v.ampel ?? auto,
    ampel_auto: auto,
    ampel_manuell: v.ampel,
    ampel_kommentar: v.ampel ? (i.ampel_kommentar ?? '') : '',
    verantwortlich_id: v.verantwortlich_id,
    verantwortlich_name: name(k, v.verantwortlich_id),
    rolle: v.verantwortlich_id === k.userId ? 'verantwortlich' : 'mitglied',
    mitglieder: anzahl,
    naechster_meilenstein: naechster ? { id: naechster.id, titel: zuMeilenstein(k, naechster).titel, datum: naechster.datum } : null,
    offen: offen.length,
    ueberfaellig: offen.filter((a) => a.faellig !== null && a.faellig < tag).length,
    meine_offen: offen.filter((a) => a.zustaendig_id === k.userId).length,
  };
}

const STATUS_REIHE: Record<VorhabenStatus, number> = { aktiv: 0, pausiert: 1, abgeschlossen: 2 };
const AMPEL_REIHE: Record<Ampel, number> = { rot: 0, gelb: 1, gruen: 2 };

export interface ListenFilter {
  status?: 'alle' | VorhabenStatus;
  /** Gesprächsmodus: Vorhaben, an denen diese Person bzw. Runde (über verknüpfte App-Benutzer) beteiligt ist */
  person?: number;
}

/** Vorhaben, in denen ich Mitglied bin (aktive zuerst, dann nach Ampel und Name). */
export function listeVorhaben(k: VK & Partial<Kontext>, f: ListenFilter = {}, tag = heuteIso()): VorhabenKurz[] {
  let rows = k.db
    .prepare('SELECT v.* FROM vorhaben v JOIN vorhaben_mitglieder m ON m.vorhaben_id = v.id AND m.user_id = ? ORDER BY v.id')
    .all(k.userId) as unknown as VRow[];
  if (f.status && f.status !== 'alle') rows = rows.filter((r) => r.status === f.status);
  if (f.person !== undefined) {
    if (!k.schluessel) throw new Fehler(500, 'Personen nicht verfügbar');
    const kk = k as Kontext;
    const p = repo.holePerson(kk, f.person);
    const benutzer = new Set<number>();
    if (istRunde(p)) {
      const alle = repo.listePersonen(kk);
      for (const id of p.mitglieder ?? []) {
        const b = alle.find((x) => x.id === id)?.benutzer_id;
        if (b != null) benutzer.add(b);
      }
    } else if (p.benutzer_id != null) benutzer.add(p.benutzer_id);
    benutzer.delete(k.userId);
    const mitDabei = (vid: number) => [...benutzer].some((b) => istMitglied(k.db, vid, b));
    rows = rows.filter((r) => r.status === 'aktiv' && (mitDabei(r.id) || (p.beziehung === 'chef' && r.verantwortlich_id === k.userId)));
  }
  return rows
    .map((r) => kurz(k, r, tag))
    // aktive zuerst, dann nach dem nächsten Datum (offener Meilenstein, sonst Ende des Zeitraums), ohne Datum zuletzt
    .sort(
      (a, b) =>
        STATUS_REIHE[a.status] - STATUS_REIHE[b.status] ||
        (a.naechster_meilenstein?.datum ?? a.bis ?? '9999').localeCompare(b.naechster_meilenstein?.datum ?? b.bis ?? '9999') ||
        AMPEL_REIHE[a.ampel] - AMPEL_REIHE[b.ampel] ||
        a.name.localeCompare(b.name, 'de'),
    );
}

export function holeVorhaben(k: VK, id: unknown, tag = heuteIso()): VorhabenDetail {
  const v = zeile(k, id);
  const mitglieder = k.db.prepare('SELECT user_id, seit FROM vorhaben_mitglieder WHERE vorhaben_id = ? ORDER BY seit, user_id').all(v.id) as unknown as {
    user_id: number;
    seit: string;
  }[];
  const verlauf = k.db.prepare('SELECT * FROM vorhaben_verlauf WHERE vorhaben_id = ? ORDER BY datum DESC, id DESC').all(v.id) as unknown as LRow[];
  return {
    ...kurz(k, v, tag),
    ich: k.userId,
    mitglieder_liste: mitglieder.map((m) => ({ user_id: m.user_id, name: name(k, m.user_id), seit: m.seit, verantwortlich: m.user_id === v.verantwortlich_id })),
    personen_liste: personenZeilen(k, v.id).map((pr) => zuPerson(k, pr)),
    meilensteine: meilensteinZeilen(k, v.id).map((m) => zuMeilenstein(k, m)),
    aufgaben: aufgabenZeilen(k, v.id).map((a) => zuAufgabe(k, a)),
    verlauf: verlauf.map((l) => zuVerlauf(k, l)),
  };
}

// ---------- Vorhaben anlegen, ändern, löschen ----------

export function erstelleVorhaben(k: VK, body: unknown): VorhabenDetail {
  const e = objekt(body);
  const n = (k.db.prepare('SELECT count(*) n FROM vorhaben_mitglieder WHERE user_id = ?').get(k.userId) as { n: number }).n;
  if (n >= MAX_VORHABEN_JE_BENUTZER) throw new Fehler(400, `Höchstens ${MAX_VORHABEN_JE_BENUTZER} Vorhaben je Benutzer`);
  const vname = textFeld(e, 'name', 200, true)!;
  const ziel = textFeld(e, 'ziel', 5000) ?? '';
  const von = datumFeld(e, 'von') ?? null;
  const bis = datumFeld(e, 'bis') ?? null;
  if (von && bis && bis < von) throw new Fehler(400, 'bis liegt vor von');
  return repo.transaktion(k.db, () => {
    // Der Schlüssel hängt an der Id: eine Id wird nie zweimal vergeben, auch nicht nach dem Löschen
    // des letzten Vorhabens (Höchststand in settings, user_id = 0). Sonst könnte ein neues Vorhaben
    // alte Chiffrate (z. B. aus einer Server-Sicherung) eines gelöschten entschlüsseln.
    const hoch = k.db.prepare("SELECT value FROM settings WHERE user_id = 0 AND key = 'vorhaben_hoechste_id'").get() as { value: string } | undefined;
    const max = (k.db.prepare('SELECT coalesce(max(id), 0) m FROM vorhaben').get() as { m: number }).m;
    const neueId = Math.max(max, Number(hoch?.value ?? 0) || 0) + 1;
    k.db
      .prepare("INSERT INTO settings(user_id, key, value) VALUES (0, 'vorhaben_hoechste_id', ?) ON CONFLICT(user_id, key) DO UPDATE SET value = excluded.value")
      .run(String(neueId));
    // Inhalt erst nach der Id verschlüsselbar: Platzhalter, dann setzen
    const r = k.db.prepare("INSERT INTO vorhaben(id, verantwortlich_id, von, bis, inhalt) VALUES (?, ?, ?, ?, '') RETURNING id").get(neueId, k.userId, von, bis) as { id: number };
    k.db.prepare('UPDATE vorhaben SET inhalt = ? WHERE id = ?').run(enc(k, 'vorhaben', r.id, { name: vname, ziel } satisfies VInhalt), r.id);
    k.db.prepare('INSERT INTO vorhaben_mitglieder(vorhaben_id, user_id) VALUES (?, ?)').run(r.id, k.userId);
    protokolliere(k, r.id, 'system', 'Vorhaben angelegt');
    return holeVorhaben(k, r.id);
  });
}

export function aendereVorhaben(k: VK, id: unknown, body: unknown): VorhabenDetail {
  const v = zeile(k, id);
  const e = objekt(body);
  const i = dec<VInhalt>(k, 'vorhaben', v.id, v.inhalt);
  const neu: VInhalt = { ...i };
  const s: Record<string, string | null> = {};
  const vname = textFeld(e, 'name', 200);
  if (vname !== undefined) {
    if (!vname) throw new Fehler(400, 'name fehlt');
    neu.name = vname;
  }
  const ziel = textFeld(e, 'ziel', 5000);
  if (ziel !== undefined) neu.ziel = ziel;
  const von = datumFeld(e, 'von');
  if (von !== undefined) s.von = von;
  const bis = datumFeld(e, 'bis');
  if (bis !== undefined) s.bis = bis;
  const vonNeu = s.von !== undefined ? s.von : v.von;
  const bisNeu = s.bis !== undefined ? s.bis : v.bis;
  if (vonNeu && bisNeu && bisNeu < vonNeu) throw new Fehler(400, 'bis liegt vor von');
  const eintraege: [VerlaufArt, string][] = [];
  if (e.status !== undefined) {
    if (!VORHABEN_STATUS.includes(e.status as VorhabenStatus)) throw new Fehler(400, `status: ${VORHABEN_STATUS.join(', ')}`);
    if (e.status !== v.status) {
      s.status = e.status as VorhabenStatus;
      eintraege.push(['status', `Status: ${v.status} → ${s.status}`]);
    }
  }
  if (e.ampel !== undefined) {
    if (e.ampel !== null && !AMPELN.includes(e.ampel as Ampel)) throw new Fehler(400, 'ampel: gruen, gelb, rot oder null (automatisch)');
    if (e.ampel === null) {
      if (v.ampel !== null) {
        s.ampel = null;
        delete neu.ampel_kommentar;
        eintraege.push(['status', 'Ampel wieder automatisch']);
      }
    } else {
      const kommentar = textFeld(e, 'ampel_kommentar', 1000);
      if (!kommentar) throw new Fehler(400, 'ampel_kommentar: Wer die Ampel von Hand setzt, nennt den Grund');
      s.ampel = e.ampel as Ampel;
      neu.ampel_kommentar = kommentar;
      eintraege.push(['status', `Ampel von Hand auf ${AMPEL_TEXT[s.ampel as Ampel]}: ${kommentar}`]);
    }
  }
  const inhaltNeu = JSON.stringify(neu) !== JSON.stringify(i);
  if (!inhaltNeu && !Object.keys(s).length) return holeVorhaben(k, v.id);
  repo.transaktion(k.db, () => {
    if (inhaltNeu) s.inhalt = enc(k, 'vorhaben', v.id, neu);
    s.updated_at = jetzt();
    k.db.prepare(`UPDATE vorhaben SET ${Object.keys(s).map((x) => `${x} = ?`).join(', ')} WHERE id = ?`).run(...Object.values(s), v.id);
    for (const [art, text] of eintraege) protokolliere(k, v.id, art, text);
  });
  return holeVorhaben(k, v.id);
}

export function loescheVorhaben(k: VK, id: unknown): void {
  const v = zeile(k, id);
  nurVerantwortlich(k, v, 'es löschen');
  k.db.prepare('DELETE FROM vorhaben WHERE id = ?').run(v.id); // alles andere per Kaskade
}

// ---------- Mitglieder ----------

/** Aufgaben eines ausscheidenden Mitglieds behalten seinen Namen als freien Eintrag. */
function zustaendigkeitLoesen(k: VK, vid: number, userId: number): void {
  const n = name(k, userId);
  const rows = k.db.prepare('SELECT * FROM vorhaben_aufgaben WHERE vorhaben_id = ? AND zustaendig_id = ?').all(vid, userId) as unknown as ARow[];
  for (const r of rows) {
    const i = dec<AInhalt>(k, 'vorhaben_aufgaben', vid, r.inhalt);
    k.db
      .prepare('UPDATE vorhaben_aufgaben SET zustaendig_id = NULL, inhalt = ?, updated_at = ? WHERE id = ?')
      .run(enc(k, 'vorhaben_aufgaben', vid, { ...i, zustaendig_name: n } satisfies AInhalt), jetzt(), r.id);
  }
}

export function fuegeMitgliedHinzu(k: VK, id: unknown, body: unknown): VorhabenDetail {
  const v = zeile(k, id);
  nurVerantwortlich(k, v, 'Mitglieder verwalten');
  const uid = objekt(body).user_id;
  if (typeof uid !== 'number' || !Number.isInteger(uid)) throw new Fehler(400, 'user_id: Id eines App-Benutzers');
  if (istMitglied(k.db, v.id, uid)) return holeVorhaben(k, v.id);
  if (!istAuffindbar(k.db, uid, k.userId))
    throw new Fehler(404, 'App-Benutzer nicht gefunden. Mitglied werden können nur Kollegen, die „Aufgaben von Kollegen empfangen“ eingeschaltet haben.');
  const n = (k.db.prepare('SELECT count(*) n FROM vorhaben_mitglieder WHERE vorhaben_id = ?').get(v.id) as { n: number }).n;
  if (n >= MAX_VORHABEN_MITGLIEDER) throw new Fehler(400, `Höchstens ${MAX_VORHABEN_MITGLIEDER} Mitglieder je Vorhaben`);
  const anzahl = (k.db.prepare('SELECT count(*) n FROM vorhaben_mitglieder WHERE user_id = ?').get(uid) as { n: number }).n;
  if (anzahl >= MAX_VORHABEN_JE_BENUTZER) throw new Fehler(409, 'Dieser Kollege ist schon in zu vielen Vorhaben');
  repo.transaktion(k.db, () => {
    k.db.prepare('INSERT INTO vorhaben_mitglieder(vorhaben_id, user_id) VALUES (?, ?)').run(v.id, uid);
    protokolliere(k, v.id, 'system', `${name(k, uid)} ist jetzt Mitglied`);
    beruehre(k, v.id);
  });
  planeMitgliedMail(k.db, haupt(k), v.id, uid, k.userId);
  return holeVorhaben(k, v.id);
}

/** Mitglied entfernen (nur der Verantwortliche) oder selbst austreten (jedes Mitglied außer dem Verantwortlichen). */
export function entferneMitglied(k: VK, id: unknown, userId: number): { ok: true } {
  const v = zeile(k, id);
  if (userId === v.verantwortlich_id) throw new Fehler(409, 'Der Verantwortliche kann nicht austreten. Bitte zuerst die Verantwortung übergeben oder das Vorhaben löschen.');
  if (userId !== k.userId) nurVerantwortlich(k, v, 'Mitglieder verwalten');
  if (!istMitglied(k.db, v.id, userId)) throw new Fehler(404, 'Kein Mitglied dieses Vorhabens');
  repo.transaktion(k.db, () => {
    zustaendigkeitLoesen(k, v.id, userId);
    personenLoesen(k, v.id, userId);
    protokolliere(k, v.id, 'system', userId === k.userId ? `${name(k, userId)} ist ausgetreten` : `${name(k, userId)} ist kein Mitglied mehr`);
    k.db.prepare('DELETE FROM vorhaben_mitglieder WHERE vorhaben_id = ? AND user_id = ?').run(v.id, userId);
    beruehre(k, v.id);
  });
  return { ok: true };
}

// ---------- Personen ohne Konto (Zugang für Tools) ----------

const MAX_VORHABEN_PERSONEN = 20;

/** Eigene aktive Personen mit gültigem Personen-Schlüssel: nur sie lassen sich in ein Vorhaben einbinden. */
export function personenAuswahl(k: Kontext): { id: number; name: string }[] {
  if (!funktionAn(k, 'personenzugang')) return [];
  const mitSchluessel = new Set(
    (
      k.db
        .prepare('SELECT DISTINCT person_id FROM person_zugaenge WHERE user_id = ? AND revoked_at IS NULL AND (expires_at IS NULL OR expires_at > ?)')
        .all(k.userId, jetzt()) as { person_id: number }[]
    ).map((r) => r.person_id),
  );
  return repo
    .listePersonen(k)
    .filter((p) => p.aktiv && !istRunde(p) && mitSchluessel.has(p.id))
    .map((p) => ({ id: p.id, name: p.name }))
    .sort((a, b) => a.name.localeCompare(b.name, 'de'));
}

/** Jedes Mitglied kann eigene Personen mit gültigem Schlüssel einbinden; sie rufen das Vorhaben über ihren Zugang ab. */
export function fuegePersonHinzu(k: Kontext, id: unknown, body: unknown): VorhabenDetail {
  const v = zeile(k, id);
  const pid = objekt(body).person_id;
  if (typeof pid !== 'number' || !Number.isInteger(pid)) throw new Fehler(400, 'person_id: Id einer eigenen Person mit Zugang für Tools');
  const p = personenAuswahl(k).find((x) => x.id === pid);
  if (!p) throw new Fehler(404, 'Person nicht gefunden. Einbinden lassen sich nur eigene aktive Personen mit gültigem Schlüssel (Zugang für Tools).');
  const schon = k.db.prepare('SELECT user_id FROM vorhaben_personen WHERE vorhaben_id = ? AND person_id = ?').get(v.id, pid) as { user_id: number } | undefined;
  if (schon) return holeVorhaben(k, v.id);
  const n = (k.db.prepare('SELECT count(*) n FROM vorhaben_personen WHERE vorhaben_id = ?').get(v.id) as { n: number }).n;
  if (n >= MAX_VORHABEN_PERSONEN) throw new Fehler(400, `Höchstens ${MAX_VORHABEN_PERSONEN} eingebundene Personen je Vorhaben`);
  repo.transaktion(k.db, () => {
    k.db
      .prepare('INSERT INTO vorhaben_personen(vorhaben_id, person_id, user_id, inhalt) VALUES (?, ?, ?, ?)')
      .run(v.id, pid, k.userId, enc(k, 'vorhaben_personen', v.id, { name: p.name } satisfies PInhalt));
    protokolliere(k, v.id, 'system', `${p.name} ist eingebunden (Zugang für Tools)`);
    beruehre(k, v.id);
  });
  return holeVorhaben(k, v.id);
}

/** Aufgaben einer ausscheidenden Person behalten ihren Namen als freien Eintrag. */
function personZustaendigkeitLoesen(k: VK, vid: number, personId: number, n: string): void {
  const rows = k.db.prepare('SELECT * FROM vorhaben_aufgaben WHERE vorhaben_id = ? AND zustaendig_person = ?').all(vid, personId) as unknown as ARow[];
  for (const r of rows) {
    const i = dec<AInhalt>(k, 'vorhaben_aufgaben', vid, r.inhalt);
    k.db
      .prepare('UPDATE vorhaben_aufgaben SET zustaendig_person = NULL, inhalt = ?, updated_at = ? WHERE id = ?')
      .run(enc(k, 'vorhaben_aufgaben', vid, { ...i, zustaendig_name: n } satisfies AInhalt), jetzt(), r.id);
  }
}

/** Personen, die ein ausscheidendes Mitglied eingebunden hat, scheiden mit aus (ihr Schlüssel gehört zu seinem Konto). */
function personenLoesen(k: VK, vid: number, userId: number): void {
  for (const r of k.db.prepare('SELECT * FROM vorhaben_personen WHERE vorhaben_id = ? AND user_id = ?').all(vid, userId) as unknown as PRow[]) {
    const n = dec<PInhalt>(k, 'vorhaben_personen', vid, r.inhalt).name;
    personZustaendigkeitLoesen(k, vid, r.person_id, n);
    k.db.prepare('DELETE FROM vorhaben_personen WHERE vorhaben_id = ? AND person_id = ?').run(vid, r.person_id);
    protokolliere(k, vid, 'system', `${n} ist nicht mehr eingebunden`);
  }
}

/** Entfernen: wer die Person eingebunden hat oder der Verantwortliche. */
export function entfernePerson(k: VK, id: unknown, personId: number): { ok: true } {
  const v = zeile(k, id);
  const r = k.db.prepare('SELECT * FROM vorhaben_personen WHERE vorhaben_id = ? AND person_id = ?').get(v.id, personId) as PRow | undefined;
  if (!r) throw new Fehler(404, 'Diese Person ist nicht eingebunden');
  if (r.user_id !== k.userId && v.verantwortlich_id !== k.userId) throw new Fehler(403, 'Nur wer die Person eingebunden hat oder der Verantwortliche kann sie entfernen.');
  const n = dec<PInhalt>(k, 'vorhaben_personen', v.id, r.inhalt).name;
  repo.transaktion(k.db, () => {
    personZustaendigkeitLoesen(k, v.id, personId, n);
    k.db.prepare('DELETE FROM vorhaben_personen WHERE vorhaben_id = ? AND person_id = ?').run(v.id, personId);
    protokolliere(k, v.id, 'system', `${n} ist nicht mehr eingebunden`);
    beruehre(k, v.id);
  });
  return { ok: true };
}

// ---------- Abnahme gemeldeter Vorhaben-Aufgaben ----------

function gemeldeteVorhabenAufgabe(k: VK, id: unknown, aid: unknown): { v: VRow; a: ARow; i: AInhalt } {
  const v = zeile(k, id);
  const a = aufgabeZeile(k, v.id, aid);
  if (!a.gemeldet_at || !istOffen(a.status)) throw new Fehler(409, 'Die Aufgabe ist nicht als erledigt gemeldet');
  return { v, a, i: dec<AInhalt>(k, 'vorhaben_aufgaben', v.id, a.inhalt) };
}

export function nimmVorhabenAufgabeAb(k: VK, id: unknown, aid: unknown): VorhabenAufgabe {
  const { v, a, i } = gemeldeteVorhabenAufgabe(k, id, aid);
  protokolliere(k, v.id, 'status', `Aufgabe „${i.titel}“ abgenommen${i.gemeldet_von ? ` (gemeldet von ${i.gemeldet_von})` : ''}`);
  return aendereVorhabenAufgabe(k, v.id, a.id, { status: 'erledigt' });
}

export function gibVorhabenAufgabeZurueck(k: VK, id: unknown, aid: unknown, grundRoh: unknown): VorhabenAufgabe {
  const { v, a, i } = gemeldeteVorhabenAufgabe(k, id, aid);
  const grund = textFeld({ grund: grundRoh }, 'grund', 2000) ?? '';
  repo.transaktion(k.db, () => {
    const neu: AInhalt = { ...i };
    delete neu.gemeldet_von;
    k.db.prepare('UPDATE vorhaben_aufgaben SET gemeldet_at = NULL, inhalt = ?, updated_at = ? WHERE id = ?').run(enc(k, 'vorhaben_aufgaben', v.id, neu), jetzt(), a.id);
    protokolliere(k, v.id, 'notiz', `Aufgabe „${i.titel}“ zurückgegeben, noch nicht abgenommen${grund ? ` – ${grund}` : ''}`);
    beruehre(k, v.id);
  });
  return zuAufgabe(k, aufgabeZeile(k, v.id, a.id));
}

// ---------- Sicht einer eingebundenen Person (über ihren Schlüssel, /api/extern und MCP) ----------

/** k: Konto des Benutzers, dem die Person gehört. Prüft, dass sie eingebunden ist und er noch Mitglied ist. */
function personZeile(k: VK, personId: number, id: unknown): VRow {
  if (typeof id !== 'number' || !Number.isInteger(id)) throw new Fehler(404, 'Vorhaben nicht gefunden');
  const r = k.db
    .prepare(
      `SELECT v.* FROM vorhaben v JOIN vorhaben_personen p ON p.vorhaben_id = v.id AND p.person_id = ? AND p.user_id = ?
       JOIN vorhaben_mitglieder m ON m.vorhaben_id = v.id AND m.user_id = p.user_id WHERE v.id = ?`,
    )
    .get(personId, k.userId, id) as VRow | undefined;
  if (!r) throw new Fehler(404, 'Vorhaben nicht gefunden');
  return r;
}

function fuerPersonKurz(k: VK, personId: number, v: VRow, tag: string) {
  const x = kurz(k, v, tag);
  const meine = (k.db.prepare("SELECT count(*) n FROM vorhaben_aufgaben WHERE vorhaben_id = ? AND zustaendig_person = ? AND status IN ('offen', 'wartet')").get(v.id, personId) as {
    n: number;
  }).n;
  return {
    id: x.id,
    name: x.name,
    ziel: x.ziel,
    status: x.status,
    ampel: x.ampel,
    ...(x.ampel_kommentar ? { ampel_kommentar: x.ampel_kommentar } : {}),
    von: x.von,
    bis: x.bis,
    verantwortlich: x.verantwortlich_name,
    naechster_meilenstein: x.naechster_meilenstein ? { titel: x.naechster_meilenstein.titel, datum: x.naechster_meilenstein.datum } : null,
    offen: x.offen,
    ueberfaellig: x.ueberfaellig,
    meine_offen: meine,
  };
}

function fuerPersonAufgabe(a: VorhabenAufgabe, personId: number, d: { meilensteine: VorhabenMeilenstein[] }) {
  const ms = d.meilensteine.find((m) => m.id === a.meilenstein_id);
  return {
    id: a.id,
    titel: a.titel,
    ...(a.notiz ? { notiz: a.notiz } : {}),
    status: a.status,
    zustaendig: a.zustaendig_name || null,
    ich_zustaendig: a.zustaendig_person_id === personId,
    faellig: a.faellig,
    prio: a.prio,
    ...(ms ? { meilenstein: ms.titel } : {}),
    ...(a.gemeldet_at ? { wartet_auf_abnahme: true, gemeldet_am: a.gemeldet_at } : {}),
  };
}

export function vorhabenFuerPerson(k: VK, personId: number, tag = heuteIso()) {
  const rows = k.db
    .prepare(
      `SELECT v.* FROM vorhaben v JOIN vorhaben_personen p ON p.vorhaben_id = v.id AND p.person_id = ? AND p.user_id = ?
       JOIN vorhaben_mitglieder m ON m.vorhaben_id = v.id AND m.user_id = p.user_id ORDER BY v.id`,
    )
    .all(personId, k.userId) as unknown as VRow[];
  return rows
    .map((v) => fuerPersonKurz(k, personId, v, tag))
    .sort((a, b) => STATUS_REIHE[a.status] - STATUS_REIHE[b.status] || (a.naechster_meilenstein?.datum ?? a.bis ?? '9999').localeCompare(b.naechster_meilenstein?.datum ?? b.bis ?? '9999'));
}

export function vorhabenDetailFuerPerson(k: VK, personId: number, id: unknown, tag = heuteIso()) {
  const v = personZeile(k, personId, id);
  const meilensteine = meilensteinZeilen(k, v.id).map((m) => zuMeilenstein(k, m));
  const mitglieder = k.db.prepare('SELECT user_id FROM vorhaben_mitglieder WHERE vorhaben_id = ? ORDER BY seit, user_id').all(v.id) as unknown as { user_id: number }[];
  const verlauf = k.db.prepare('SELECT * FROM vorhaben_verlauf WHERE vorhaben_id = ? ORDER BY datum DESC, id DESC LIMIT 20').all(v.id) as unknown as LRow[];
  return {
    ...fuerPersonKurz(k, personId, v, tag),
    beteiligte: [...mitglieder.map((m) => name(k, m.user_id)), ...personenZeilen(k, v.id).map((p) => zuPerson(k, p).name)],
    meilensteine: meilensteine.map((m) => ({ titel: m.titel, datum: m.datum, erreicht: m.erledigt_at != null })),
    aufgaben: aufgabenZeilen(k, v.id).map((a) => fuerPersonAufgabe(zuAufgabe(k, a), personId, { meilensteine })),
    verlauf: verlauf.map((l) => {
      const x = zuVerlauf(k, l);
      return { datum: x.datum, art: x.art, von: x.autor, text: x.text };
    }),
  };
}

/** Eintrag der Person im Verlauf des Vorhabens (ohne Benutzerkonto, mit ihrem Namen als Autor) */
function personEintrag(k: VK, vid: number, personName: string, text: string): void {
  protokolliere({ db: k.db, userId: 0, haupt: k.haupt }, vid, 'notiz', text, { autor: personName });
  beruehre(k, vid);
}

/** Erledigt melden: nur eigene Aufgaben (zuständig die Person). Mit Abnahme des Benutzers markiert, sonst erledigt. */
export function personMeldetVorhabenErledigt(k: Kontext, personId: number, personName: string, id: unknown, aid: unknown, kommentar: string) {
  const v = personZeile(k, personId, id);
  const a = aufgabeZeile(k, v.id, aid);
  if (a.zustaendig_person !== personId) throw new Fehler(403, 'Erledigt melden geht nur bei Aufgaben, für die du zuständig bist');
  if (!istOffen(a.status)) throw new Fehler(409, `Die Aufgabe ist schon ${a.status}`);
  if (a.gemeldet_at) throw new Fehler(409, 'Die Aufgabe ist schon als erledigt gemeldet und wartet auf die Abnahme');
  const i = dec<AInhalt>(k, 'vorhaben_aufgaben', v.id, a.inhalt);
  repo.transaktion(k.db, () => {
    if (funktionAn(k, 'abnahme')) {
      k.db
        .prepare('UPDATE vorhaben_aufgaben SET gemeldet_at = ?, inhalt = ?, updated_at = ? WHERE id = ?')
        .run(jetzt(), enc(k, 'vorhaben_aufgaben', v.id, { ...i, gemeldet_von: personName } satisfies AInhalt), jetzt(), a.id);
      personEintrag(k, v.id, personName, `Aufgabe „${i.titel}“ erledigt gemeldet${kommentar ? ` – ${kommentar}` : ''} – wartet auf Abnahme`);
    } else {
      k.db.prepare("UPDATE vorhaben_aufgaben SET status = 'erledigt', erledigt_at = ?, updated_at = ? WHERE id = ?").run(jetzt(), jetzt(), a.id);
      personEintrag(k, v.id, personName, `Aufgabe „${i.titel}“ erledigt${kommentar ? ` – ${kommentar}` : ''}`);
    }
  });
  return vorhabenDetailFuerPerson(k, personId, v.id);
}

/** Kommentar der Person im Verlauf, optional zu einer Aufgabe */
export function personKommentiertVorhaben(k: VK, personId: number, personName: string, id: unknown, text: string, aid?: unknown) {
  const v = personZeile(k, personId, id);
  const titel = aid !== undefined && aid !== null ? dec<AInhalt>(k, 'vorhaben_aufgaben', v.id, aufgabeZeile(k, v.id, aid).inhalt).titel : null;
  personEintrag(k, v.id, personName, titel ? `Zu „${titel}“: ${text}` : text);
  return vorhabenDetailFuerPerson(k, personId, v.id);
}

/** Neue Aufgabe der Person im Vorhaben; zuständig ist sie selbst. */
export function personLegtVorhabenAufgabeAn(k: VK, personId: number, personName: string, id: unknown, body: Record<string, unknown>) {
  const v = personZeile(k, personId, id);
  const n = (k.db.prepare('SELECT count(*) n FROM vorhaben_aufgaben WHERE vorhaben_id = ?').get(v.id) as { n: number }).n;
  if (n >= MAX_VORHABEN_AUFGABEN) throw new Fehler(400, `Höchstens ${MAX_VORHABEN_AUFGABEN} Aufgaben je Vorhaben`);
  const roh: Record<string, unknown> = { titel: body.titel, notiz: body.notiz, faellig: body.faellig, kurzschrift: body.kurzschrift };
  for (const f of Object.keys(roh)) if (roh[f] === undefined) delete roh[f];
  const e = mitKurzschrift(k, v.id, roh);
  // ohne >Name in der Kurzschrift ist die Person selbst zuständig
  if (e.zustaendig_id === undefined && e.zustaendig_person_id === undefined && e.zustaendig_name === undefined) e.zustaendig_person_id = personId;
  const { s, neu } = aufgabeSpalten(k, v.id, e, null, null);
  const aid = repo.transaktion(k.db, () => {
    const spalten = { ...s, vorhaben_id: v.id, erstellt_von: null, inhalt: enc(k, 'vorhaben_aufgaben', v.id, neu) };
    const namen = Object.keys(spalten);
    const r = k.db
      .prepare(`INSERT INTO vorhaben_aufgaben(${namen.join(', ')}) VALUES (${namen.map(() => '?').join(', ')}) RETURNING id`)
      .get(...Object.values(spalten)) as { id: number };
    personEintrag(k, v.id, personName, `Aufgabe „${neu.titel}“ angelegt`);
    return r.id;
  });
  return fuerPersonAufgabe(zuAufgabe(k, aufgabeZeile(k, v.id, aid)), personId, { meilensteine: meilensteinZeilen(k, v.id).map((m) => zuMeilenstein(k, m)) });
}

export function uebergebe(k: VK, id: unknown, body: unknown): VorhabenDetail {
  const v = zeile(k, id);
  nurVerantwortlich(k, v, 'die Verantwortung übergeben');
  const uid = objekt(body).user_id;
  if (typeof uid !== 'number' || !Number.isInteger(uid)) throw new Fehler(400, 'user_id: Id eines Mitglieds');
  if (uid === k.userId) return holeVorhaben(k, v.id);
  if (!istMitglied(k.db, v.id, uid)) throw new Fehler(400, 'Die Verantwortung kann nur an ein Mitglied übergeben werden');
  repo.transaktion(k.db, () => {
    k.db.prepare('UPDATE vorhaben SET verantwortlich_id = ?, updated_at = ? WHERE id = ?').run(uid, jetzt(), v.id);
    protokolliere(k, v.id, 'system', `Verantwortung an ${name(k, uid)} übergeben`);
  });
  return holeVorhaben(k, v.id);
}

// ---------- Meilensteine ----------

function meilensteinZeile(k: VK, vid: number, mid: unknown): MRow {
  if (typeof mid !== 'number' || !Number.isInteger(mid)) throw new Fehler(404, 'Meilenstein nicht gefunden');
  const r = k.db.prepare('SELECT * FROM vorhaben_meilensteine WHERE id = ? AND vorhaben_id = ?').get(mid, vid) as MRow | undefined;
  if (!r) throw new Fehler(404, 'Meilenstein nicht gefunden');
  return r;
}

export function erstelleMeilenstein(k: VK, id: unknown, body: unknown): VorhabenMeilenstein {
  const v = zeile(k, id);
  const e = objekt(body);
  const n = (k.db.prepare('SELECT count(*) n FROM vorhaben_meilensteine WHERE vorhaben_id = ?').get(v.id) as { n: number }).n;
  if (n >= MAX_MEILENSTEINE) throw new Fehler(400, `Höchstens ${MAX_MEILENSTEINE} Meilensteine je Vorhaben`);
  const titel = textFeld(e, 'titel', 200, true)!;
  const notiz = textFeld(e, 'notiz', 5000) ?? '';
  const datum = datumFeld(e, 'datum', true)!;
  const pos = typeof e.pos === 'number' && Number.isInteger(e.pos) ? e.pos : n;
  return repo.transaktion(k.db, () => {
    const r = k.db
      .prepare('INSERT INTO vorhaben_meilensteine(vorhaben_id, datum, pos, erledigt_at, inhalt) VALUES (?, ?, ?, ?, ?) RETURNING id')
      .get(v.id, datum, pos, e.erledigt === true ? jetzt() : null, enc(k, 'vorhaben_meilensteine', v.id, { titel, notiz } satisfies MInhalt)) as { id: number };
    protokolliere(k, v.id, 'system', `Meilenstein „${titel}“ angelegt (${datum})`);
    beruehre(k, v.id);
    return zuMeilenstein(k, meilensteinZeile(k, v.id, r.id));
  });
}

export function aendereMeilenstein(k: VK, id: unknown, mid: unknown, body: unknown): VorhabenMeilenstein {
  const v = zeile(k, id);
  const m = meilensteinZeile(k, v.id, mid);
  const e = objekt(body);
  const i = dec<MInhalt>(k, 'vorhaben_meilensteine', v.id, m.inhalt);
  const neu: MInhalt = { ...i };
  const s: Record<string, string | number | null> = {};
  const titel = textFeld(e, 'titel', 200);
  if (titel !== undefined) {
    if (!titel) throw new Fehler(400, 'titel fehlt');
    neu.titel = titel;
  }
  const notiz = textFeld(e, 'notiz', 5000);
  if (notiz !== undefined) neu.notiz = notiz;
  const datum = datumFeld(e, 'datum');
  if (datum === null) throw new Fehler(400, 'datum: Ein Meilenstein braucht ein Datum');
  if (datum !== undefined) s.datum = datum;
  if (e.pos !== undefined) {
    if (typeof e.pos !== 'number' || !Number.isInteger(e.pos)) throw new Fehler(400, 'pos: ganze Zahl');
    s.pos = e.pos;
  }
  let erledigtText = '';
  if (e.erledigt !== undefined) {
    if (typeof e.erledigt !== 'boolean') throw new Fehler(400, 'erledigt: true oder false');
    if (e.erledigt !== (m.erledigt_at != null)) {
      s.erledigt_at = e.erledigt ? jetzt() : null;
      erledigtText = e.erledigt ? `Meilenstein „${neu.titel}“ erreicht` : `Meilenstein „${neu.titel}“ wieder offen`;
    }
  }
  if (JSON.stringify(neu) !== JSON.stringify(i)) s.inhalt = enc(k, 'vorhaben_meilensteine', v.id, neu);
  if (Object.keys(s).length)
    repo.transaktion(k.db, () => {
      k.db.prepare(`UPDATE vorhaben_meilensteine SET ${Object.keys(s).map((x) => `${x} = ?`).join(', ')} WHERE id = ?`).run(...Object.values(s), m.id);
      if (erledigtText) protokolliere(k, v.id, 'status', erledigtText);
      else if (s.datum && s.datum !== m.datum) protokolliere(k, v.id, 'system', `Meilenstein „${neu.titel}“ verschoben auf ${s.datum}`);
      beruehre(k, v.id);
    });
  return zuMeilenstein(k, meilensteinZeile(k, v.id, m.id));
}

export function loescheMeilenstein(k: VK, id: unknown, mid: unknown): { ok: true } {
  const v = zeile(k, id);
  const m = meilensteinZeile(k, v.id, mid);
  const titel = zuMeilenstein(k, m).titel;
  repo.transaktion(k.db, () => {
    k.db.prepare('DELETE FROM vorhaben_meilensteine WHERE id = ?').run(m.id); // Aufgaben bleiben ohne Meilenstein
    protokolliere(k, v.id, 'system', `Meilenstein „${titel}“ gelöscht`);
    beruehre(k, v.id);
  });
  return { ok: true };
}

// ---------- Aufgaben ----------

function aufgabeZeile(k: VK, vid: number, aid: unknown): ARow {
  if (typeof aid !== 'number' || !Number.isInteger(aid)) throw new Fehler(404, 'Aufgabe nicht gefunden');
  const r = k.db.prepare('SELECT * FROM vorhaben_aufgaben WHERE id = ? AND vorhaben_id = ?').get(aid, vid) as ARow | undefined;
  if (!r) throw new Fehler(404, 'Aufgabe nicht gefunden');
  return r;
}

/** Prüft die Felder einer gemeinsamen Aufgabe; liefert Spalten (ohne inhalt) und den neuen Inhalt. */
function aufgabeSpalten(k: VK, vid: number, e: Record<string, unknown>, alt: ARow | null, altInhalt: AInhalt | null) {
  const s: Record<string, string | number | null> = {};
  const neu: AInhalt = altInhalt ? { ...altInhalt } : { titel: '' };
  const titel = textFeld(e, 'titel', 500, !alt);
  if (titel !== undefined) {
    if (!titel) throw new Fehler(400, 'titel fehlt');
    neu.titel = titel;
  }
  const notiz = textFeld(e, 'notiz', 20000);
  if (notiz !== undefined) neu.notiz = notiz;
  if (e.zustaendig_id !== undefined) {
    if (e.zustaendig_id !== null) {
      if (typeof e.zustaendig_id !== 'number' || !Number.isInteger(e.zustaendig_id)) throw new Fehler(400, 'zustaendig_id: Id eines Mitglieds oder null');
      if (!istMitglied(k.db, vid, e.zustaendig_id)) throw new Fehler(400, 'Zuständig kann nur ein Mitglied des Vorhabens sein (sonst zustaendig_name)');
      delete neu.zustaendig_name;
      s.zustaendig_person = null;
    }
    s.zustaendig_id = e.zustaendig_id as number | null;
  }
  // eingebundene Person ohne Konto (Zugang für Tools)
  if (e.zustaendig_person_id !== undefined) {
    if (e.zustaendig_person_id !== null) {
      if (typeof e.zustaendig_person_id !== 'number' || !Number.isInteger(e.zustaendig_person_id)) throw new Fehler(400, 'zustaendig_person_id: Id einer eingebundenen Person oder null');
      if (e.zustaendig_id != null) throw new Fehler(400, 'Entweder zustaendig_id oder zustaendig_person_id');
      const n = personName(k, vid, e.zustaendig_person_id);
      if (n === null) throw new Fehler(400, 'Zuständig kann nur eine im Vorhaben eingebundene Person sein');
      neu.zustaendig_name = n; // bleibt als Name stehen, falls die Person später ausscheidet
      s.zustaendig_id = null;
    }
    s.zustaendig_person = e.zustaendig_person_id as number | null;
  }
  const frei = textFeld(e, 'zustaendig_name', 100);
  if (frei !== undefined && (e.zustaendig_id === undefined || e.zustaendig_id === null) && (e.zustaendig_person_id === undefined || e.zustaendig_person_id === null)) {
    if (frei) {
      neu.zustaendig_name = frei;
      s.zustaendig_id = null;
      s.zustaendig_person = null;
    } else delete neu.zustaendig_name;
  }
  // Abnahme: neuer Status oder neue Zuständigkeit beenden die Meldung „erledigt gemeldet“
  if (alt?.gemeldet_at && ((e.status !== undefined && e.status !== alt.status) || s.zustaendig_person !== undefined || s.zustaendig_id !== undefined)) {
    s.gemeldet_at = null;
    delete neu.gemeldet_von;
  }
  if (e.status !== undefined) {
    if (!AUFGABE_STATUS.includes(e.status as VorhabenAufgabeStatus)) throw new Fehler(400, `status: ${AUFGABE_STATUS.join(', ')}`);
    s.status = e.status as string;
    const warErledigt = alt?.status === 'erledigt';
    if (e.status === 'erledigt' && !warErledigt) s.erledigt_at = jetzt();
    if (e.status !== 'erledigt' && (warErledigt || !alt)) s.erledigt_at = null;
  }
  if (e.prio !== undefined) {
    if (e.prio !== 0 && e.prio !== 1 && e.prio !== 2) throw new Fehler(400, 'prio: 0, 1 oder 2');
    s.prio = e.prio;
  }
  const faellig = datumFeld(e, 'faellig');
  if (faellig !== undefined) s.faellig = faellig;
  if (e.meilenstein_id !== undefined) {
    if (e.meilenstein_id !== null) meilensteinZeile(k, vid, e.meilenstein_id);
    s.meilenstein_id = e.meilenstein_id as number | null;
  }
  return { s, neu };
}

/** Mitglieder und eingebundene Personen eines Vorhabens (für die Kurzschrift) */
function beteiligte(k: VK, vid: number): VorhabenBeteiligter[] {
  const mitglieder = k.db.prepare('SELECT user_id FROM vorhaben_mitglieder WHERE vorhaben_id = ? ORDER BY seit, user_id').all(vid) as unknown as { user_id: number }[];
  return [
    ...mitglieder.map((m) => ({ art: 'mitglied' as const, id: m.user_id, name: name(k, m.user_id) })),
    ...personenZeilen(k, vid).map((p) => ({ art: 'person' as const, id: p.person_id, name: zuPerson(k, p).name })),
  ];
}

/**
 * Kurzschrift wie überall in der App („>Martina Lagebild bis fr !“): füllt titel, faellig, prio und die Zuständigkeit,
 * soweit sie nicht ausdrücklich angegeben sind. Unbekannte Namen werden zum freien Namen.
 */
function mitKurzschrift(k: VK & Partial<Kontext>, vid: number, e: Record<string, unknown>): Record<string, unknown> {
  if (e.kurzschrift === undefined || e.kurzschrift === null) return e;
  if (typeof e.kurzschrift !== 'string' || !e.kurzschrift.trim()) throw new Fehler(400, 'kurzschrift: Text erwartet');
  if (e.kurzschrift.length > 1000) throw new Fehler(400, 'kurzschrift: höchstens 1000 Zeichen');
  const rollen = k.schluessel ? repo.rollen(k as Kontext) : STANDARD_ROLLEN;
  const x = parseVorhabenKurzschrift(e.kurzschrift, beteiligte(k, vid), heuteIso(), rollen);
  const aus: Record<string, unknown> = { ...e };
  delete aus.kurzschrift;
  if (aus.titel === undefined) aus.titel = x.titel;
  if (aus.faellig === undefined && x.faellig) aus.faellig = x.faellig;
  if (aus.prio === undefined && x.prio) aus.prio = x.prio;
  const ausdruecklich = aus.zustaendig_id !== undefined || aus.zustaendig_person_id !== undefined || aus.zustaendig_name !== undefined;
  if (!ausdruecklich) {
    if (x.zustaendig?.art === 'mitglied') aus.zustaendig_id = x.zustaendig.id;
    else if (x.zustaendig?.art === 'person') aus.zustaendig_person_id = x.zustaendig.id;
    else if (x.zustaendig_frei) aus.zustaendig_name = x.zustaendig_frei;
  }
  return aus;
}

export function erstelleVorhabenAufgabe(k: VK, id: unknown, body: unknown): VorhabenAufgabe {
  const v = zeile(k, id);
  const n = (k.db.prepare('SELECT count(*) n FROM vorhaben_aufgaben WHERE vorhaben_id = ?').get(v.id) as { n: number }).n;
  if (n >= MAX_VORHABEN_AUFGABEN) throw new Fehler(400, `Höchstens ${MAX_VORHABEN_AUFGABEN} Aufgaben je Vorhaben`);
  const { s, neu } = aufgabeSpalten(k, v.id, mitKurzschrift(k, v.id, objekt(body)), null, null);
  return repo.transaktion(k.db, () => {
    const spalten = { ...s, vorhaben_id: v.id, erstellt_von: k.userId, inhalt: enc(k, 'vorhaben_aufgaben', v.id, neu) };
    const namen = Object.keys(spalten);
    const r = k.db
      .prepare(`INSERT INTO vorhaben_aufgaben(${namen.join(', ')}) VALUES (${namen.map(() => '?').join(', ')}) RETURNING id`)
      .get(...Object.values(spalten)) as { id: number };
    beruehre(k, v.id);
    return zuAufgabe(k, aufgabeZeile(k, v.id, r.id));
  });
}

export function aendereVorhabenAufgabe(k: VK, id: unknown, aid: unknown, body: unknown): VorhabenAufgabe {
  const v = zeile(k, id);
  const alt = aufgabeZeile(k, v.id, aid);
  const altInhalt = dec<AInhalt>(k, 'vorhaben_aufgaben', v.id, alt.inhalt);
  const { s, neu } = aufgabeSpalten(k, v.id, mitKurzschrift(k, v.id, objekt(body)), alt, altInhalt);
  if (JSON.stringify(neu) !== JSON.stringify(altInhalt)) s.inhalt = enc(k, 'vorhaben_aufgaben', v.id, neu);
  if (!Object.keys(s).length) return zuAufgabe(k, alt);
  s.updated_at = jetzt();
  repo.transaktion(k.db, () => {
    k.db.prepare(`UPDATE vorhaben_aufgaben SET ${Object.keys(s).map((x) => `${x} = ?`).join(', ')} WHERE id = ?`).run(...Object.values(s), alt.id);
    if (s.status !== undefined && s.status !== alt.status && (s.status === 'erledigt' || s.status === 'verworfen'))
      protokolliere(k, v.id, 'status', `Aufgabe „${neu.titel}“ ${s.status}`);
    beruehre(k, v.id);
  });
  return zuAufgabe(k, aufgabeZeile(k, v.id, alt.id));
}

export function loescheVorhabenAufgabe(k: VK, id: unknown, aid: unknown): { ok: true } {
  const v = zeile(k, id);
  const a = aufgabeZeile(k, v.id, aid);
  const titel = dec<AInhalt>(k, 'vorhaben_aufgaben', v.id, a.inhalt).titel;
  repo.transaktion(k.db, () => {
    k.db.prepare('DELETE FROM vorhaben_aufgaben WHERE id = ?').run(a.id);
    protokolliere(k, v.id, 'system', `Aufgabe „${titel}“ gelöscht`);
    beruehre(k, v.id);
  });
  return { ok: true };
}

/** Meine offenen Vorhaben-Aufgaben (zuständig ich), optional nur fällig bis zu einem Tag. */
export function meineVorhabenAufgaben(k: VK, bis?: string): MeineVorhabenAufgabe[] {
  const rows = k.db
    .prepare(
      `SELECT a.* FROM vorhaben_aufgaben a JOIN vorhaben_mitglieder m ON m.vorhaben_id = a.vorhaben_id AND m.user_id = ?
       WHERE a.zustaendig_id = ? AND a.status IN ('offen', 'wartet') ${bis ? 'AND a.faellig IS NOT NULL AND a.faellig <= ?' : ''}
       ORDER BY a.faellig IS NULL, a.faellig, a.prio DESC, a.id`,
    )
    .all(...([k.userId, k.userId, ...(bis ? [bis] : [])] as number[])) as unknown as ARow[];
  const namen = new Map<number, string>();
  const vname = (vid: number) => {
    if (!namen.has(vid)) {
      const r = k.db.prepare('SELECT inhalt FROM vorhaben WHERE id = ?').get(vid) as { inhalt: string };
      namen.set(vid, dec<VInhalt>(k, 'vorhaben', vid, r.inhalt).name);
    }
    return namen.get(vid)!;
  };
  return rows.map((r) => ({ ...zuAufgabe(k, r), vorhaben_name: vname(r.vorhaben_id) }));
}

/** Kalender: Fälligkeiten meiner Vorhaben-Aufgaben und Meilensteine meiner aktiven Vorhaben im Zeitraum. */
export function vorhabenKalender(k: VK, von: string, bis: string): { aufgaben: MeineVorhabenAufgabe[]; meilensteine: KalenderMeilenstein[] } {
  const aufgaben = meineVorhabenAufgaben(k, bis).filter((a) => a.faellig! >= von);
  const rows = k.db
    .prepare(
      `SELECT ms.*, v.inhalt AS v_inhalt FROM vorhaben_meilensteine ms JOIN vorhaben v ON v.id = ms.vorhaben_id
       JOIN vorhaben_mitglieder m ON m.vorhaben_id = v.id AND m.user_id = ?
       WHERE v.status = 'aktiv' AND ms.datum BETWEEN ? AND ? ORDER BY ms.datum, ms.pos, ms.id`,
    )
    .all(k.userId, von, bis) as unknown as (MRow & { v_inhalt: string })[];
  return {
    aufgaben,
    meilensteine: rows.map((r) => ({
      id: r.id,
      vorhaben_id: r.vorhaben_id,
      vorhaben_name: dec<VInhalt>(k, 'vorhaben', r.vorhaben_id, r.v_inhalt).name,
      titel: zuMeilenstein(k, r).titel,
      datum: r.datum,
      erledigt: r.erledigt_at != null,
    })),
  };
}

// ---------- Verlauf ----------

export function erstelleVerlauf(k: VK, id: unknown, body: unknown): VorhabenVerlauf {
  const v = zeile(k, id);
  const e = objekt(body);
  const art = e.art ?? 'notiz';
  if (art !== 'notiz' && art !== 'entscheidung') throw new Fehler(400, 'art: notiz oder entscheidung');
  const text = textFeld(e, 'text', 20000, true)!;
  const datum = datumFeld(e, 'datum') ?? heuteIso();
  const extra: Partial<LInhalt> =
    art === 'entscheidung' ? { begruendung: textFeld(e, 'begruendung', 20000) ?? '', entschieden_von: textFeld(e, 'entschieden_von', 200) ?? '' } : {};
  return repo.transaktion(k.db, () => {
    const lid = protokolliere(k, v.id, art, text, extra, datum);
    beruehre(k, v.id);
    return zuVerlauf(k, k.db.prepare('SELECT * FROM vorhaben_verlauf WHERE id = ?').get(lid) as unknown as LRow);
  });
}

/** Eigene Notizen und Entscheidungen lassen sich löschen; Status- und Systemeinträge nicht. */
export function loescheVerlauf(k: VK, id: unknown, lid: unknown): { ok: true } {
  const v = zeile(k, id);
  const r = (typeof lid === 'number' ? k.db.prepare('SELECT * FROM vorhaben_verlauf WHERE id = ? AND vorhaben_id = ?').get(lid, v.id) : undefined) as LRow | undefined;
  if (!r) throw new Fehler(404, 'Eintrag nicht gefunden');
  if (r.art !== 'notiz' && r.art !== 'entscheidung') throw new Fehler(403, 'Status- und Systemeinträge bleiben im Verlauf');
  if (r.user_id !== k.userId) throw new Fehler(403, 'Nur eigene Einträge lassen sich löschen');
  k.db.prepare('DELETE FROM vorhaben_verlauf WHERE id = ?').run(r.id);
  return { ok: true };
}

// ---------- Private Aufgabe ins Vorhaben verschieben ----------

/**
 * Legt aus einer eigenen Aufgabe eine gemeinsame Aufgabe im Vorhaben an (Titel, Notiz, Fälligkeit,
 * Priorität; zuständig: ich) und löscht die private Aufgabe. Ihr Verlauf bleibt privat und wird nicht
 * übernommen. Nie für vertrauliche Aufgaben, nur für offene ohne Unteraufgaben.
 */
export function insVorhaben(k: Kontext, taskId: number, body: unknown): VorhabenAufgabe {
  const e = objekt(body);
  const a = repo.holeAufgabe(k, taskId);
  if (a.vertraulich || a.verdeckt) throw new Fehler(400, 'Vertrauliche Aufgaben lassen sich nicht in ein Vorhaben verschieben');
  if (a.status !== 'offen' && a.status !== 'wartet') throw new Fehler(400, 'Nur offene Aufgaben lassen sich in ein Vorhaben verschieben');
  if (k.db.prepare('SELECT 1 FROM tasks WHERE parent_id = ? AND user_id = ?').get(taskId, k.userId))
    throw new Fehler(400, 'Aufgaben mit Unteraufgaben lassen sich nicht verschieben. Bitte die Unteraufgaben vorher lösen oder einzeln verschieben.');
  const v = zeile(k, e.vorhaben_id);
  return repo.transaktion(k.db, () => {
    const neu = erstelleVorhabenAufgabe(k, v.id, {
      titel: a.titel.slice(0, 500),
      notiz: a.notiz,
      faellig: a.faellig,
      prio: a.prio,
      zustaendig_id: k.userId,
      ...(e.meilenstein_id !== undefined ? { meilenstein_id: e.meilenstein_id } : {}),
    });
    protokolliere(k, v.id, 'system', `Aufgabe „${neu.titel}“ aus der eigenen Liste übernommen`);
    repo.loescheAufgabe(k, taskId);
    return neu;
  });
}

// ---------- Datenauskunft und Kontolöschung ----------

/**
 * Vorhaben, in denen der Benutzer Mitglied ist, entschlüsselt für die Datenauskunft (Datenschutz-Modul).
 * Feste Schnittstelle: Liste mit Vorhaben, Meilensteinen, Aufgaben und Verlauf als einfache Objekte.
 */
export function vorhabenFuerAuskunft(db: DB, hauptschluessel: Buffer, userId: number): unknown[] {
  const k: VK = { db, userId, haupt: hauptschluessel };
  const ids = db.prepare('SELECT vorhaben_id AS id FROM vorhaben_mitglieder WHERE user_id = ? ORDER BY vorhaben_id').all(userId) as unknown as { id: number }[];
  return ids.map(({ id }) => {
    const d = holeVorhaben(k, id);
    return {
      id: d.id,
      name: d.name,
      ziel: d.ziel,
      status: d.status,
      von: d.von,
      bis: d.bis,
      ampel: d.ampel,
      ampel_kommentar: d.ampel_kommentar,
      meine_rolle: d.rolle,
      verantwortlich: d.verantwortlich_name,
      mitglieder: d.mitglieder_liste.map((m) => ({ name: m.name, seit: m.seit })),
      meilensteine: d.meilensteine.map((m) => ({ titel: m.titel, notiz: m.notiz, datum: m.datum, erledigt_at: m.erledigt_at })),
      aufgaben: d.aufgaben.map((a) => ({
        titel: a.titel,
        notiz: a.notiz,
        zustaendig: a.zustaendig_name,
        status: a.status,
        prio: a.prio,
        faellig: a.faellig,
        erledigt_at: a.erledigt_at,
        meilenstein: d.meilensteine.find((m) => m.id === a.meilenstein_id)?.titel ?? null,
      })),
      verlauf: d.verlauf.map((l) => ({
        datum: l.datum,
        art: l.art,
        autor: l.autor,
        text: l.text,
        ...(l.art === 'entscheidung' ? { begruendung: l.begruendung, entschieden_von: l.entschieden_von } : {}),
      })),
    };
  });
}

/**
 * Vor dem Löschen eines Kontos: Die Verantwortung geht an das am längsten beteiligte andere Mitglied;
 * ohne weitere Mitglieder wird das Vorhaben gelöscht. Zuständigkeiten bleiben als Name erhalten.
 */
function vorKontoLoeschen(db: DB, hauptschluessel: Buffer, userId: number): void {
  const system: VK = { db, userId: 0, haupt: hauptschluessel }; // Einträge ohne Autor
  const wer = anzeigeName(db, userId);
  const eigene = db.prepare('SELECT id FROM vorhaben WHERE verantwortlich_id = ?').all(userId) as unknown as { id: number }[];
  for (const { id } of eigene) {
    const nach = db
      .prepare('SELECT user_id FROM vorhaben_mitglieder WHERE vorhaben_id = ? AND user_id != ? ORDER BY seit, user_id LIMIT 1')
      .get(id, userId) as { user_id: number } | undefined;
    if (!nach) {
      db.prepare('DELETE FROM vorhaben WHERE id = ?').run(id);
      continue;
    }
    db.prepare('UPDATE vorhaben SET verantwortlich_id = ?, updated_at = ? WHERE id = ?').run(nach.user_id, jetzt(), id);
    protokolliere(system, id, 'system', `Konto von ${wer} gelöscht, Verantwortung an ${anzeigeName(db, nach.user_id)} übergeben`);
  }
  const mitglied = db.prepare('SELECT vorhaben_id AS id FROM vorhaben_mitglieder WHERE user_id = ?').all(userId) as unknown as { id: number }[];
  for (const { id } of mitglied) {
    zustaendigkeitLoesen(system, id, userId);
    personenLoesen(system, id, userId);
    if (!eigene.some((x) => x.id === id)) protokolliere(system, id, 'system', `Konto von ${wer} gelöscht, kein Mitglied mehr`);
  }
  // Mitgliedschaften, erstellt_von und Autor im Verlauf erledigen die Fremdschlüssel (CASCADE / SET NULL)
}

// ---------- Mail an neue Mitglieder ----------

type Versand = (n: Nachricht) => Promise<void>;
let versand: Versand | null = null;
let mailAdresse: string | undefined = process.env.OEFFENTLICHE_ADRESSE || undefined;
const unterwegs = new Set<Promise<void>>();

/** Für Tests: Versand austauschen (null = SMTP) und Adresse für den Knopf setzen. */
export function setzeVorhabenVersand(opt: { senden?: Versand | null; adresse?: string }): void {
  if (opt.senden !== undefined) versand = opt.senden;
  if ('adresse' in opt) mailAdresse = opt.adresse;
}

/** Wartet, bis alle angestoßenen Mails versendet oder gescheitert sind (für Tests). */
export async function ausstehendeVorhabenMails(): Promise<void> {
  while (unterwegs.size) await Promise.all([...unterwegs]);
}

export function mitgliedMail(o: { vonName: string; anName: string; vorhaben: string; vorhabenId: number }, adresse?: string): Omit<Nachricht, 'an'> {
  const basis = adresse?.replace(/\/+$/, '');
  const ziel = basis ? `${basis}/#/vorhaben/${o.vorhabenId}` : '';
  const fuss = 'Diese Mail kommt, weil du in der App unter Konto → Zusammenarbeit „E-Mail bei neuen Zuweisungen“ eingeschaltet hast. Dort kannst du sie wieder ausschalten.';
  return {
    betreff: `Neues Vorhaben: ${o.vorhaben}`,
    html: mailRahmen({
      titel: 'Neues Vorhaben',
      unterzeile: 'Vorhaben',
      anrede: `Hallo ${o.anName},`,
      einleitung: `${o.vonName} hat dich in der App zum Vorhaben hinzugefügt.`,
      inhalt:
        karte(`<span style="font-weight:bold">${esc(o.vorhaben)}</span>`, { ueberschrift: 'Vorhaben', farbe: F.petrol }) +
        absatz('Du siehst jetzt Meilensteine, Aufgaben und Verlauf des Vorhabens und kannst alles mit bearbeiten. Austreten geht jederzeit im Vorhaben.') +
        (ziel ? knopf('Vorhaben ansehen', ziel) : ''),
      fuss,
    }),
    text:
      `Hallo ${o.anName},\n\n${o.vonName} hat dich in der App zum Vorhaben „${o.vorhaben}“ hinzugefügt.\n\n` +
      'Du siehst jetzt Meilensteine, Aufgaben und Verlauf des Vorhabens und kannst alles mit bearbeiten. Austreten geht jederzeit im Vorhaben.' +
      (ziel ? `\n\nVorhaben ansehen: ${ziel}` : '') +
      `\n\n--\n${fuss}`,
  };
}

/** Nach der Transaktion senden, nur mit Einwilligung (wie bei Zuweisungen); Fehler werden nur protokolliert. */
function planeMitgliedMail(db: DB, hauptschluessel: Buffer, vid: number, an: number, von: number): void {
  const p: Promise<void> = new Promise<void>((ok) => setImmediate(ok))
    .then(async () => {
      if (!istMitglied(db, vid, an)) return; // zurückgerollt oder schon wieder entfernt
      const u = db.prepare('SELECT zuweisung_mail, aktiv FROM users WHERE id = ?').get(an) as { zuweisung_mail: number; aktiv: number } | undefined;
      if (!u || u.zuweisung_mail !== 1 || u.aktiv !== 1) return;
      if (!versand && !mailBereit(db)) return;
      const adresse = leseEmail(db, hauptschluessel, an);
      if (!adresse) return;
      const k: VK = { db, userId: an, haupt: hauptschluessel };
      const r = db.prepare('SELECT inhalt FROM vorhaben WHERE id = ?').get(vid) as { inhalt: string } | undefined;
      if (!r) return;
      const n = mitgliedMail({ vonName: anzeigeName(db, von), anName: anzeigeName(db, an), vorhaben: dec<VInhalt>(k, 'vorhaben', vid, r.inhalt).name, vorhabenId: vid }, mailAdresse);
      await (versand ?? ((x: Nachricht) => sende(db, hauptschluessel, x)))({ an: adresse, ...n });
    })
    .catch((err) => console.error('Mail zum Vorhaben nicht gesendet:', (err as Error).message))
    .finally(() => unterwegs.delete(p));
  unterwegs.add(p);
}

// ---------- MCP-Hilfen ----------

/** Vorhaben per Id oder Name (genau, sonst eindeutiger Teil). */
function findeVorhaben(k: VK, wert: unknown): VorhabenKurz {
  const liste = listeVorhaben(k, { status: 'alle' });
  if (typeof wert === 'number') {
    const v = liste.find((x) => x.id === wert);
    if (!v) throw new Fehler(404, 'Vorhaben nicht gefunden');
    return v;
  }
  if (typeof wert !== 'string' || !wert.trim()) throw new Fehler(400, 'vorhaben: Id oder Name');
  const s = wert.trim().toLowerCase();
  const genau = liste.filter((v) => v.name.toLowerCase() === s);
  if (genau.length === 1) return genau[0];
  const teil = genau.length ? genau : liste.filter((v) => v.name.toLowerCase().includes(s));
  if (teil.length === 1) return teil[0];
  if (teil.length > 1) throw new Fehler(400, `„${wert}“ ist nicht eindeutig: ${teil.map((v) => `${v.name} (${v.id})`).join(', ')}`);
  throw new Fehler(404, `Kein Vorhaben „${wert}“`);
}

/** Zuständig per Name: Mitglied (Anzeigename, „ich“) oder frei eingetragener Name; null = niemand. */
function zustaendigAus(k: VK, d: VorhabenDetail, wert: unknown): Record<string, unknown> {
  if (wert === null || wert === '') return { zustaendig_id: null, zustaendig_name: '' };
  if (typeof wert !== 'string') throw new Fehler(400, 'zustaendig: Name als Text oder null');
  const s = wert.trim().toLowerCase();
  if (s === 'ich' || s === 'mir' || s === 'mich') return { zustaendig_id: k.userId };
  const treffer = d.mitglieder_liste.filter((m) => m.name.toLowerCase() === s);
  const teil = treffer.length ? treffer : d.mitglieder_liste.filter((m) => m.name.toLowerCase().includes(s));
  if (teil.length === 1) return { zustaendig_id: teil[0].user_id };
  // eingebundene Personen ohne Konto
  const pt = d.personen_liste.filter((p) => p.name.toLowerCase() === s);
  const pteil = pt.length ? pt : d.personen_liste.filter((p) => p.name.toLowerCase().includes(s));
  if (pteil.length === 1) return { zustaendig_person_id: pteil[0].person_id };
  return { zustaendig_id: null, zustaendig_name: wert.trim() };
}

function meilensteinAus(d: VorhabenDetail, wert: unknown): number | null {
  if (wert === null || wert === '') return null;
  if (typeof wert === 'number') {
    if (!d.meilensteine.some((m) => m.id === wert)) throw new Fehler(404, 'Meilenstein nicht gefunden');
    return wert;
  }
  if (typeof wert !== 'string') throw new Fehler(400, 'meilenstein: Id oder Titel');
  const s = wert.trim().toLowerCase();
  const genau = d.meilensteine.filter((m) => m.titel.toLowerCase() === s);
  const teil = genau.length ? genau : d.meilensteine.filter((m) => m.titel.toLowerCase().includes(s));
  if (teil.length === 1) return teil[0].id;
  if (teil.length > 1) throw new Fehler(400, `Meilenstein „${wert}“ ist nicht eindeutig`);
  throw new Fehler(404, `Kein Meilenstein „${wert}“`);
}

function kompaktKurz(v: VorhabenKurz) {
  return {
    id: v.id,
    name: v.name,
    ...(v.ziel ? { ziel: v.ziel } : {}),
    status: v.status,
    ampel: v.ampel,
    ...(v.ampel_manuell ? { ampel_von_hand: v.ampel_kommentar || true } : {}),
    ...(v.von || v.bis ? { zeitraum: `${v.von ?? '…'} bis ${v.bis ?? '…'}` } : {}),
    verantwortlich: v.verantwortlich_name,
    meine_rolle: v.rolle,
    ...(v.naechster_meilenstein ? { naechster_meilenstein: { titel: v.naechster_meilenstein.titel, datum: v.naechster_meilenstein.datum } } : {}),
    offene_aufgaben: v.offen,
    ...(v.ueberfaellig ? { ueberfaellig: v.ueberfaellig } : {}),
    ...(v.meine_offen ? { meine_offenen: v.meine_offen } : {}),
  };
}

function kompaktAufgabe(a: VorhabenAufgabe, d?: VorhabenDetail) {
  const ms = d?.meilensteine.find((m) => m.id === a.meilenstein_id);
  return {
    id: a.id,
    titel: a.titel,
    ...(a.notiz ? { notiz: a.notiz.length > 300 ? a.notiz.slice(0, 300) + ' …' : a.notiz } : {}),
    status: a.status,
    ...(a.zustaendig_name
      ? { zustaendig: a.zustaendig_name, ...(a.zustaendig_person_id != null ? { person_ohne_konto: true } : a.zustaendig_id == null ? { frei: true } : {}) }
      : {}),
    ...(a.gemeldet_at ? { erledigt_gemeldet: { am: a.gemeldet_at.slice(0, 10), von: a.gemeldet_von } } : {}),
    ...(a.faellig ? { faellig: a.faellig } : {}),
    ...(a.prio ? { prio: a.prio } : {}),
    ...(ms ? { meilenstein: ms.titel } : {}),
  };
}

function kompaktDetail(d: VorhabenDetail) {
  return {
    ...kompaktKurz(d),
    mitglieder: d.mitglieder_liste.map((m) => m.name + (m.verantwortlich ? ' (verantwortlich)' : '')),
    ...(d.personen_liste.length ? { eingebundene_personen: d.personen_liste.map((p) => `${p.name} (über ${p.eingebunden_von_name})`) } : {}),
    meilensteine: d.meilensteine.map((m) => ({ id: m.id, titel: m.titel, datum: m.datum, ...(m.erledigt_at ? { erreicht: true } : {}) })),
    aufgaben: d.aufgaben.map((a) => kompaktAufgabe(a, d)),
    verlauf: d.verlauf.slice(0, 30).map((l) => ({
      datum: l.datum,
      art: l.art,
      von: l.autor,
      text: l.text,
      ...(l.art === 'entscheidung' ? { begruendung: l.begruendung, entschieden_von: l.entschieden_von } : {}),
    })),
  };
}

const VORHABEN_ARG = { type: ['string', 'integer'], description: 'Id oder Name des Vorhabens' };

function werkzeuge(h: McpHilfen): Werkzeug[] {
  const datumArg = (args: Record<string, unknown>, feld: string) => h.datum(args, feld, heuteIso());
  return [
    {
      name: 'vorhaben',
      title: 'Vorhaben',
      description:
        'Meine Vorhaben (gemeinsam mit Kollegen in der App): Ampel (automatisch oder von Hand mit Grund), nächster Meilenstein, offene und überfällige Aufgaben, meine Rolle (verantwortlich oder mitglied). Standard: nur aktive.',
      recht: 'lesen' as const,
      schreibend: false,
      inputSchema: h.obj({ status: { type: 'string', enum: ['aktiv', 'pausiert', 'abgeschlossen', 'alle'], description: 'Standard: aktiv' } }),
      aufruf: (args: Record<string, unknown>, c: { k: Kontext }) => {
        const status = (args.status ?? 'aktiv') as ListenFilter['status'];
        if (status !== 'alle' && !VORHABEN_STATUS.includes(status as VorhabenStatus)) throw new Fehler(400, 'status: aktiv, pausiert, abgeschlossen oder alle');
        return listeVorhaben(c.k, { status }).map(kompaktKurz);
      },
    },
    {
      name: 'vorhaben_details',
      title: 'Vorhaben im Detail',
      description: 'Ein Vorhaben mit Mitgliedern, Meilensteinen, gemeinsamen Aufgaben (mit Id für vorhaben_aufgabe_aendern) und den letzten 30 Verlaufseinträgen inkl. Entscheidungen.',
      recht: 'lesen' as const,
      schreibend: false,
      inputSchema: h.obj({ vorhaben: VORHABEN_ARG }, ['vorhaben']),
      aufruf: (args: Record<string, unknown>, c: { k: Kontext }) => kompaktDetail(holeVorhaben(c.k, findeVorhaben(c.k, args.vorhaben).id)),
    },
    {
      name: 'vorhaben_anlegen',
      title: 'Vorhaben anlegen',
      description: 'Legt ein Vorhaben an; ich bin verantwortlich. Mitglieder fügt der Verantwortliche in der App hinzu.',
      recht: 'schreiben' as const,
      schreibend: true,
      inputSchema: h.obj(
        {
          name: { type: 'string', description: 'z. B. "Rezertifizierung ISO 27001"' },
          ziel: { type: 'string' },
          von: h.S.datum,
          bis: h.S.datum,
        },
        ['name'],
      ),
      aufruf: (args: Record<string, unknown>, c: { k: Kontext }) =>
        kompaktDetail(
          erstelleVorhaben(c.k, {
            name: h.text(args, 'name', 200),
            ziel: h.text(args, 'ziel', 5000) ?? '',
            von: datumArg(args, 'von') ?? null,
            bis: datumArg(args, 'bis') ?? null,
          }),
        ),
    },
    {
      name: 'vorhaben_aufgabe_anlegen',
      title: 'Gemeinsame Aufgabe im Vorhaben anlegen',
      description:
        'Legt eine gemeinsame Aufgabe in einem Vorhaben an (sichtbar für alle Mitglieder). Per kurzschrift wie überall in der App, z. B. ">Martina Lagebild liefern bis fr !" (>Name oder @Name = zuständig: Mitglied oder eingebundene Person, Datum, ! / !! Priorität), oder mit Feldern, die die Kurzschrift ergänzen bzw. überschreiben. zustaendig: Name eines Mitglieds oder einer eingebundenen Person, "ich" oder ein frei eingetragener Name; meilenstein: Id oder Titel.',
      recht: 'schreiben' as const,
      schreibend: true,
      inputSchema: h.obj(
        {
          vorhaben: VORHABEN_ARG,
          kurzschrift: { type: 'string', description: 'z. B. ">Martina Lagebild liefern bis fr !"' },
          titel: { type: 'string' },
          notiz: { type: 'string' },
          zustaendig: { type: ['string', 'null'] },
          faellig: h.S.datum,
          prio: { type: 'integer', enum: [0, 1, 2] },
          meilenstein: { type: ['string', 'integer', 'null'] },
        },
        ['vorhaben'],
      ),
      aufruf: (args: Record<string, unknown>, c: { k: Kontext }) => {
        const d = holeVorhaben(c.k, findeVorhaben(c.k, args.vorhaben).id);
        const kurz = h.text(args, 'kurzschrift', 1000);
        const titel = h.text(args, 'titel', 500);
        if (!kurz && !titel) throw new Fehler(400, 'kurzschrift oder titel angeben');
        const e: Record<string, unknown> = { notiz: h.text(args, 'notiz', 20000) ?? '' };
        if (kurz) e.kurzschrift = kurz;
        if (titel) e.titel = titel;
        if (args.zustaendig !== undefined) Object.assign(e, zustaendigAus(c.k, d, args.zustaendig));
        const f = datumArg(args, 'faellig');
        if (f !== undefined) e.faellig = f;
        if (args.prio !== undefined) e.prio = args.prio;
        if (args.meilenstein !== undefined) e.meilenstein_id = meilensteinAus(d, args.meilenstein);
        return { angelegt: kompaktAufgabe(erstelleVorhabenAufgabe(c.k, d.id, e), d), vorhaben: d.name };
      },
    },
    {
      name: 'vorhaben_aufgabe_aendern',
      title: 'Gemeinsame Aufgabe im Vorhaben ändern',
      description: 'Ändert eine gemeinsame Aufgabe (Id aus vorhaben_details): titel, notiz, zustaendig, faellig (null entfernt), prio, status (offen, wartet, erledigt, verworfen), meilenstein.',
      recht: 'schreiben' as const,
      schreibend: true,
      inputSchema: h.obj(
        {
          vorhaben: VORHABEN_ARG,
          aufgabe: { type: 'integer', description: 'Id der gemeinsamen Aufgabe' },
          titel: { type: 'string' },
          notiz: { type: 'string' },
          zustaendig: { type: ['string', 'null'] },
          faellig: h.S.datumOderNull,
          prio: { type: 'integer', enum: [0, 1, 2] },
          status: { type: 'string', enum: AUFGABE_STATUS },
          meilenstein: { type: ['string', 'integer', 'null'] },
        },
        ['vorhaben', 'aufgabe'],
      ),
      aufruf: (args: Record<string, unknown>, c: { k: Kontext }) => {
        const d = holeVorhaben(c.k, findeVorhaben(c.k, args.vorhaben).id);
        const e: Record<string, unknown> = {};
        for (const f of ['titel', 'notiz'] as const) if (args[f] !== undefined) e[f] = h.text(args, f, f === 'titel' ? 500 : 20000);
        if (args.zustaendig !== undefined) Object.assign(e, zustaendigAus(c.k, d, args.zustaendig));
        if (args.faellig !== undefined) e.faellig = args.faellig === null ? null : datumArg(args, 'faellig');
        if (args.prio !== undefined) e.prio = args.prio;
        if (args.status !== undefined) e.status = args.status;
        if (args.meilenstein !== undefined) e.meilenstein_id = meilensteinAus(d, args.meilenstein);
        if (!Object.keys(e).length) throw new Fehler(400, 'Nichts zu ändern');
        return { geaendert: kompaktAufgabe(aendereVorhabenAufgabe(c.k, d.id, args.aufgabe, e), d) };
      },
    },
    {
      name: 'meilenstein_setzen',
      title: 'Meilenstein setzen',
      description:
        'Legt einen Meilenstein im Vorhaben an oder ändert ihn: meilenstein (Id oder Titel) nennt einen bestehenden, sonst entsteht ein neuer mit titel und datum. erreicht: true hakt ihn ab, false öffnet ihn wieder.',
      recht: 'schreiben' as const,
      schreibend: true,
      inputSchema: h.obj(
        {
          vorhaben: VORHABEN_ARG,
          meilenstein: { type: ['string', 'integer'], description: 'bestehender Meilenstein; weglassen für einen neuen' },
          titel: { type: 'string' },
          datum: h.S.datum,
          notiz: { type: 'string' },
          erreicht: { type: 'boolean' },
        },
        ['vorhaben'],
      ),
      aufruf: (args: Record<string, unknown>, c: { k: Kontext }) => {
        const d = holeVorhaben(c.k, findeVorhaben(c.k, args.vorhaben).id);
        const e: Record<string, unknown> = {};
        if (args.titel !== undefined) e.titel = h.text(args, 'titel', 200);
        if (args.notiz !== undefined) e.notiz = h.text(args, 'notiz', 5000);
        const datum = datumArg(args, 'datum');
        if (datum) e.datum = datum;
        const erreicht = h.bool(args, 'erreicht');
        if (erreicht !== undefined) e.erledigt = erreicht;
        if (args.meilenstein !== undefined && args.meilenstein !== null) {
          const mid = meilensteinAus(d, args.meilenstein)!;
          if (!Object.keys(e).length) throw new Fehler(400, 'Nichts zu ändern');
          const m = aendereMeilenstein(c.k, d.id, mid, e);
          return { geaendert: { id: m.id, titel: m.titel, datum: m.datum, ...(m.erledigt_at ? { erreicht: true } : {}) }, vorhaben: d.name };
        }
        if (!e.titel || !e.datum) throw new Fehler(400, 'Für einen neuen Meilenstein titel und datum angeben');
        const m = erstelleMeilenstein(c.k, d.id, e);
        return { angelegt: { id: m.id, titel: m.titel, datum: m.datum }, vorhaben: d.name };
      },
    },
  ];
}

// ---------- Modul ----------

const J = (description: string, schema: Record<string, unknown> = { type: 'object' }) => ({ description, content: { 'application/json': { schema } } });
const LISTE = { type: 'array', items: { type: 'object' } };
const ZUGRIFF =
  ' Nur für Mitglieder des Vorhabens; für alle anderen 404. Ändern dürfen alle Mitglieder, Löschen, Mitglieder verwalten und Übergeben nur der Verantwortliche (sonst 403).';
const tag = 'Vorhaben';
const num = (v: string) => Number(v);

export const modul: AlltagModul = {
  name: 'vorhaben',

  routen: (r) => {
    r.voll('GET', '/api/vorhaben', (c) => {
      const s = c.query.get('status') ?? 'alle';
      if (s !== 'alle' && !VORHABEN_STATUS.includes(s as VorhabenStatus)) throw new Fehler(400, 'status: aktiv, pausiert, abgeschlossen oder alle');
      const p = c.query.get('person');
      return { json: listeVorhaben(c.k, { status: s as ListenFilter['status'], ...(p ? { person: num(p) } : {}) }) };
    });
    r.voll('POST', '/api/vorhaben', async (c) => ({ status: 201, json: erstelleVorhaben(c.k, await c.body()) }));
    r.voll('GET', '/api/vorhaben/meine-aufgaben', (c) => {
      const bis = c.query.get('bis');
      if (bis && !DATUM.test(bis)) throw new Fehler(400, 'bis: YYYY-MM-DD');
      return { json: meineVorhabenAufgaben(c.k, bis ?? undefined) };
    });
    r.voll('GET', '/api/vorhaben/kalender', (c) => {
      const von = c.query.get('von') ?? '';
      const bis = c.query.get('bis') ?? '';
      if (!DATUM.test(von) || !DATUM.test(bis) || bis < von) throw new Fehler(400, 'von und bis: YYYY-MM-DD');
      if (bis > plusTage(von, 400)) throw new Fehler(400, 'Zeitraum höchstens 400 Tage');
      return { json: vorhabenKalender(c.k, von, bis) };
    });
    r.voll('GET', '/api/vorhaben/personen-auswahl', (c) => ({ json: personenAuswahl(c.k) }));
    r.voll('GET', '/api/vorhaben/:id', (c) => ({ json: holeVorhaben(c.k, num(c.params.id)) }));
    r.voll('PATCH', '/api/vorhaben/:id', async (c) => ({ json: aendereVorhaben(c.k, num(c.params.id), await c.body()) }));
    r.voll('DELETE', '/api/vorhaben/:id', (c) => {
      loescheVorhaben(c.k, num(c.params.id));
      return { json: { ok: true } };
    });
    r.voll('POST', '/api/vorhaben/:id/mitglieder', async (c) => ({ status: 201, json: fuegeMitgliedHinzu(c.k, num(c.params.id), await c.body()) }));
    r.voll('DELETE', '/api/vorhaben/:id/mitglieder/:uid', (c) => ({ json: entferneMitglied(c.k, num(c.params.id), num(c.params.uid)) }));
    r.voll('POST', '/api/vorhaben/:id/personen', async (c) => ({ status: 201, json: fuegePersonHinzu(c.k, num(c.params.id), await c.body()) }));
    r.voll('DELETE', '/api/vorhaben/:id/personen/:pid', (c) => ({ json: entfernePerson(c.k, num(c.params.id), num(c.params.pid)) }));
    r.voll('POST', '/api/vorhaben/:id/aufgaben/:aid/abnehmen', (c) => ({ json: nimmVorhabenAufgabeAb(c.k, num(c.params.id), num(c.params.aid)) }));
    r.voll('POST', '/api/vorhaben/:id/aufgaben/:aid/zurueckgeben', async (c) => ({
      json: gibVorhabenAufgabeZurueck(c.k, num(c.params.id), num(c.params.aid), objekt((await c.body()) ?? {}).grund),
    }));
    r.voll('POST', '/api/vorhaben/:id/uebergeben', async (c) => ({ json: uebergebe(c.k, num(c.params.id), await c.body()) }));
    r.voll('POST', '/api/vorhaben/:id/meilensteine', async (c) => ({ status: 201, json: erstelleMeilenstein(c.k, num(c.params.id), await c.body()) }));
    r.voll('PATCH', '/api/vorhaben/:id/meilensteine/:mid', async (c) => ({ json: aendereMeilenstein(c.k, num(c.params.id), num(c.params.mid), await c.body()) }));
    r.voll('DELETE', '/api/vorhaben/:id/meilensteine/:mid', (c) => ({ json: loescheMeilenstein(c.k, num(c.params.id), num(c.params.mid)) }));
    r.voll('POST', '/api/vorhaben/:id/aufgaben', async (c) => ({ status: 201, json: erstelleVorhabenAufgabe(c.k, num(c.params.id), await c.body()) }));
    r.voll('PATCH', '/api/vorhaben/:id/aufgaben/:aid', async (c) => ({ json: aendereVorhabenAufgabe(c.k, num(c.params.id), num(c.params.aid), await c.body()) }));
    r.voll('DELETE', '/api/vorhaben/:id/aufgaben/:aid', (c) => ({ json: loescheVorhabenAufgabe(c.k, num(c.params.id), num(c.params.aid)) }));
    r.voll('POST', '/api/vorhaben/:id/verlauf', async (c) => ({ status: 201, json: erstelleVerlauf(c.k, num(c.params.id), await c.body()) }));
    r.voll('DELETE', '/api/vorhaben/:id/verlauf/:eid', (c) => ({ json: loescheVerlauf(c.k, num(c.params.id), num(c.params.eid)) }));
    r.voll('POST', '/api/aufgaben/:id/ins-vorhaben', async (c) => ({ status: 201, json: insVorhaben(c.k, num(c.params.id), await c.body()) }));
  },

  doku: {
    'GET /api/vorhaben': {
      tag,
      summary: 'Meine Vorhaben mit Ampel, nächstem Meilenstein, offenen und überfälligen Aufgaben und meiner Rolle',
      description:
        'Query `status` (aktiv, pausiert, abgeschlossen, alle; Standard alle). `person` (Id einer eigenen Person oder Runde): nur aktive Vorhaben, in denen der verknüpfte App-Benutzer bzw. ein Mitglied der Runde Mitglied ist; bei Beziehung „chef“ zusätzlich alle aktiven, für die ich verantwortlich bin (Gesprächsmodus).',
      parameters: [
        { name: 'status', in: 'query', schema: { type: 'string', enum: ['aktiv', 'pausiert', 'abgeschlossen', 'alle'] } },
        { name: 'person', in: 'query', schema: { type: 'integer' } },
      ],
      antwort: { 200: J('Liste', LISTE) },
    },
    'POST /api/vorhaben': {
      tag,
      summary: 'Vorhaben anlegen (ich bin verantwortlich)',
      description: 'Felder: `name` (Pflicht), `ziel`, `von`, `bis` (YYYY-MM-DD).',
      body: { type: 'object', required: ['name'] },
      antwort: { 201: J('angelegt (Detail)') },
    },
    'GET /api/vorhaben/meine-aufgaben': {
      tag,
      summary: 'Offene gemeinsame Aufgaben, für die ich zuständig bin, mit Name des Vorhabens',
      description: 'Query `bis` (YYYY-MM-DD): nur mit Fälligkeit bis zu diesem Tag (z. B. heute + 7 für „Heute“).',
      parameters: [{ name: 'bis', in: 'query', schema: { type: 'string' } }],
      antwort: { 200: J('Liste', LISTE) },
    },
    'GET /api/vorhaben/kalender': {
      tag,
      summary: 'Kalender: Fälligkeiten meiner gemeinsamen Aufgaben und Meilensteine meiner aktiven Vorhaben im Zeitraum',
      parameters: [
        { name: 'von', in: 'query', required: true, schema: { type: 'string' } },
        { name: 'bis', in: 'query', required: true, schema: { type: 'string' } },
      ],
      antwort: { 200: J('{aufgaben, meilensteine}') },
    },
    'GET /api/vorhaben/{id}': {
      tag,
      summary: 'Vorhaben im Detail: Mitglieder, Meilensteine, Aufgaben, Verlauf',
      description: ZUGRIFF.trim(),
      antwort: { 200: J('Detail') },
    },
    'PATCH /api/vorhaben/{id}': {
      tag,
      summary: 'Vorhaben ändern: name, ziel, von, bis, status (aktiv, pausiert, abgeschlossen), ampel',
      description: '`ampel` gruen, gelb oder rot setzt die Ampel von Hand und braucht `ampel_kommentar` (steht im Verlauf); `ampel: null` schaltet zurück auf automatisch.' + ZUGRIFF,
      body: { type: 'object' },
      antwort: { 200: J('geändert (Detail)') },
    },
    'DELETE /api/vorhaben/{id}': {
      tag,
      summary: 'Vorhaben mit allen Meilensteinen, Aufgaben und dem Verlauf löschen (nur der Verantwortliche)',
      antwort: { 200: J('gelöscht') },
    },
    'POST /api/vorhaben/{id}/mitglieder': {
      tag,
      summary: 'Mitglied hinzufügen (nur der Verantwortliche)',
      description:
        '`user_id` aus dem Benutzerverzeichnis (`GET /api/benutzer-verzeichnis`); nur Kollegen mit „Aufgaben von Kollegen empfangen“. Mit ihrer Einwilligung („E-Mail bei neuen Zuweisungen“) bekommen sie eine Mail.',
      body: { type: 'object', required: ['user_id'] },
      antwort: { 201: J('Detail') },
    },
    'DELETE /api/vorhaben/{id}/mitglieder/{uid}': {
      tag,
      summary: 'Mitglied entfernen (Verantwortlicher) oder mit der eigenen Id austreten',
      description: 'Der Verantwortliche kann nicht austreten (409), erst übergeben. Aufgaben des Mitglieds behalten seinen Namen als freien Eintrag.',
      antwort: { 200: J('ok') },
    },
    'GET /api/vorhaben/personen-auswahl': {
      tag,
      summary: 'Eigene Personen, die sich in ein Vorhaben einbinden lassen',
      description: 'Aktive Personen mit gültigem Personen-Schlüssel (Zugang für Tools, Funktion „Zugänge für Personen“). Leer, wenn die Funktion aus ist.',
      antwort: { 200: J('Liste', { type: 'array', items: { type: 'object', properties: { id: { type: 'integer' }, name: { type: 'string' } } } }) },
    },
    'POST /api/vorhaben/{id}/personen': {
      tag,
      summary: 'Eigene Person ohne Konto einbinden (jedes Mitglied)',
      description:
        '`person_id` aus `GET /api/vorhaben/personen-auswahl`. Die Person ruft das Vorhaben mit ihrem Schlüssel über `/api/extern/vorhaben` bzw. MCP ab, meldet eigene Aufgaben als erledigt, kommentiert und legt Aufgaben an. Höchstens 20 je Vorhaben.',
      body: { type: 'object', required: ['person_id'], properties: { person_id: { type: 'integer' } } },
      antwort: { 201: J('Detail') },
    },
    'DELETE /api/vorhaben/{id}/personen/{pid}': {
      tag,
      summary: 'Eingebundene Person entfernen (wer sie eingebunden hat oder der Verantwortliche)',
      description: 'Ihre Aufgaben behalten ihren Namen als freien Eintrag. Tritt das Mitglied aus, das sie eingebunden hat, scheidet sie mit aus.',
      antwort: { 200: J('ok') },
    },
    'POST /api/vorhaben/{id}/aufgaben/{aid}/abnehmen': {
      tag,
      summary: 'Von einer eingebundenen Person als erledigt gemeldete Aufgabe abnehmen',
      description: 'Die Aufgabe wird erledigt, im Verlauf steht „abgenommen“. 409, wenn sie nicht gemeldet ist.',
      antwort: { 200: J('Aufgabe') },
    },
    'POST /api/vorhaben/{id}/aufgaben/{aid}/zurueckgeben': {
      tag,
      summary: 'Gemeldete Aufgabe zurückgeben statt abnehmen',
      description: 'Entfernt die Meldung und schreibt den Grund in den Verlauf des Vorhabens; die Person sieht ihn über ihren Zugang.',
      body: { type: 'object', properties: { grund: { type: 'string', maxLength: 2000 } } },
      antwort: { 200: J('Aufgabe') },
    },
    'POST /api/vorhaben/{id}/uebergeben': {
      tag,
      summary: 'Verantwortung an ein Mitglied übergeben (nur der Verantwortliche)',
      body: { type: 'object', required: ['user_id'] },
      antwort: { 200: J('Detail') },
    },
    'POST /api/vorhaben/{id}/meilensteine': {
      tag,
      summary: 'Meilenstein anlegen: titel, datum (Pflicht), notiz, pos, erledigt',
      body: { type: 'object', required: ['titel', 'datum'] },
      antwort: { 201: J('Meilenstein') },
    },
    'PATCH /api/vorhaben/{id}/meilensteine/{mid}': {
      tag,
      summary: 'Meilenstein ändern: titel, notiz, datum, pos, erledigt (true/false)',
      body: { type: 'object' },
      antwort: { 200: J('Meilenstein') },
    },
    'DELETE /api/vorhaben/{id}/meilensteine/{mid}': {
      tag,
      summary: 'Meilenstein löschen (seine Aufgaben bleiben ohne Meilenstein)',
      antwort: { 200: J('ok') },
    },
    'POST /api/vorhaben/{id}/aufgaben': {
      tag,
      summary: 'Gemeinsame Aufgabe anlegen',
      description:
        'Felder: `titel` (Pflicht), `notiz`, `zustaendig_id` (Mitglied) oder `zustaendig_name` (frei eingetragener Name), `faellig`, `prio` (0–2), `status` (offen, wartet, erledigt, verworfen), `meilenstein_id`.',
      body: { type: 'object', required: ['titel'] },
      antwort: { 201: J('Aufgabe') },
    },
    'PATCH /api/vorhaben/{id}/aufgaben/{aid}': {
      tag,
      summary: 'Gemeinsame Aufgabe ändern (Felder wie beim Anlegen)',
      body: { type: 'object' },
      antwort: { 200: J('Aufgabe') },
    },
    'DELETE /api/vorhaben/{id}/aufgaben/{aid}': {
      tag,
      summary: 'Gemeinsame Aufgabe löschen',
      antwort: { 200: J('ok') },
    },
    'POST /api/vorhaben/{id}/verlauf': {
      tag,
      summary: 'Notiz oder Entscheidung im Verlauf festhalten',
      description: '`art` notiz (Standard) oder entscheidung, `text` (Pflicht), `datum`; bei Entscheidungen zusätzlich `begruendung` und `entschieden_von`.',
      body: { type: 'object', required: ['text'] },
      antwort: { 201: J('Eintrag') },
    },
    'DELETE /api/vorhaben/{id}/verlauf/{eid}': {
      tag,
      summary: 'Eigene Notiz oder Entscheidung löschen (Status- und Systemeinträge bleiben)',
      antwort: { 200: J('ok') },
    },
    'POST /api/aufgaben/{id}/ins-vorhaben': {
      tag,
      summary: 'Eigene Aufgabe ins Vorhaben verschieben',
      description:
        'Body `vorhaben_id`, optional `meilenstein_id`. Legt eine gemeinsame Aufgabe an (Titel, Notiz, Fälligkeit, Priorität; zuständig: ich) und löscht die private Aufgabe; ihr Verlauf wird nicht übernommen. Vertrauliche Aufgaben, erledigte und solche mit Unteraufgaben: 400.',
      body: { type: 'object', required: ['vorhaben_id'] },
      antwort: { 201: J('gemeinsame Aufgabe') },
    },
  },

  werkzeuge: (h) => werkzeuge(h),

  vorKontoLoeschen,
};
