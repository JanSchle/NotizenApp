// Datenschutz: Datenauskunft, Konto selbst löschen, Löschfristen mit Vorwarnung und Aufschub.
//
// - Löschfristen stellt der Admin global ein (settings mit user_id = 0, Schlüssel „datenschutz:loeschfristen“,
//   Klartext, nur Zahlen). Je Art Monate oder null = nie.
// - Ein täglicher Lauf je Konto (Job alle 10 Minuten, Einstellung „datenschutz:lauf“ = Tag) löscht Fälliges
//   und meldet, was in den nächsten 30 Tagen gelöscht wird (Abschnitt „Wird gelöscht“ auf Heute, Mail nur
//   bei eingeschalteter Erinnerung und nur für neu hinzugekommene Einträge, ohne Titel).
// - Aufschub um ein Jahr mit Grund (Tabelle loeschaufschub, Grund verschlüsselt mit AAD
//   „loeschaufschub.grund:<userId>“), im Sicherheitsprotokoll und bei Aufgaben im Verlauf vermerkt.
// - Aufgaben: Eine Aufgabe wird nur gelöscht, wenn auch alle ihre Unteraufgaben fällig sind; sonst bleibt
//   sie stehen (zurückgestellt), bis der ganze Teilbaum fällig ist. Verlauf, Personen-Zuordnung und
//   Abhängigkeiten gehen per Kaskade mit.
// - Datenauskunft (Zip mit daten.json und daten.md, entschlüsselt) und Konto löschen gibt es nur aus einer
//   angemeldeten Sitzung nach erneuter Bestätigung, nie mit API-Token.

import type { DB } from '../db.ts';
import type { AlltagModul, JobOptionen } from './basis.ts';
import type { Doku } from '../openapi.ts';
import type { Aufgabe, Eintrag } from '../../shared/types.ts';
import { entschluessele, istVerschluesselt, verschluessele } from '../crypto.ts';
import { anzahlAktiveAdmins, holeBenutzer, kontext, leseEmail, listeSitzungen, LoginBremse, pruefePasswort } from '../auth.ts';
import { pruefeCode } from '../totp.ts';
import { globaleEinstellungen, leseProtokoll, protokolliere, type ProtokollEintrag } from '../konten.ts';
import { einstellung, Fehler, listeAufgaben, listeEintraege, listePersonen, loescheAufgabe, setzeEinstellung, transaktion, type Kontext } from '../repo.ts';
import { berlin, erinnerungAn } from '../erinnerung.ts';
import { mailBereit, sende, type Nachricht } from '../mail.ts';
import { esc, F, karte, knopf, mailRahmen, absatz } from '../mail-html.ts';
import { mailAnAdmins } from '../adminmail.ts';
import { zip } from '../paket.ts';
import { listeTokens } from '../tokens.ts';
import { listePersonZugaenge } from './personenzugang.ts';
import { leseDashboards } from '../dashboards.ts';
import { listeScans } from '../scans.ts';
import * as zuweisung from '../zuweisung.ts';
import { listeTermine } from './termine.ts';
import { vorhabenFuerAuskunft } from './vorhaben.ts';
import { protokollText, type Protokoll } from '../../shared/nachhaken.ts';

// ---------- Löschfristen ----------

export const LOESCH_ARTEN = ['aufgabe', 'gespraech', 'entscheidung', 'zielkarte', 'personalakte'] as const;
export type LoeschArt = (typeof LOESCH_ARTEN)[number];
/** Monate je Art; null = nie löschen */
export type Loeschfristen = Record<LoeschArt, number | null>;

export const STANDARD_FRISTEN: Loeschfristen = { aufgabe: 24, gespraech: 24, entscheidung: null, zielkarte: 36, personalakte: 36 };
export const FRIST_MIN = 6;
export const FRIST_MAX = 240;
export const VORWARNUNG_TAGE = 30;
export const AUFSCHUB_MONATE = 12;
export const FRISTEN_KEY = 'datenschutz:loeschfristen';
const LAUF_KEY = 'datenschutz:lauf';
const GEMELDET_KEY = 'datenschutz:gemeldet';
/** frühestens ab dieser Stunde (Berlin) läuft der tägliche Lauf, damit die Mail nicht nachts kommt */
const LAUF_STUNDE = 6;

export const ART_NAMEN: Record<LoeschArt, string> = {
  aufgabe: 'Erledigte und verworfene Aufgaben',
  gespraech: 'Gesprächsprotokolle',
  entscheidung: 'Entscheidungen',
  zielkarte: 'Zielkarten',
  personalakte: 'Personalakten inaktiver Personen',
};
/** Wovon an die Frist zählt (für Oberfläche und Hilfe) */
export const ART_BASIS: Record<LoeschArt, string> = {
  aufgabe: 'nach Erledigung bzw. Verwerfen',
  gespraech: 'nach dem Gespräch',
  entscheidung: 'nach dem Datum der Entscheidung',
  zielkarte: 'nach Ende des Zielzeitraums',
  personalakte: 'nach dem Inaktiv-Setzen der Person',
};

export function leseFristen(db: DB): Loeschfristen {
  const r = db.prepare('SELECT value FROM settings WHERE user_id = 0 AND key = ?').get(FRISTEN_KEY) as { value: string } | undefined;
  const aus: Loeschfristen = { ...STANDARD_FRISTEN };
  if (!r) return aus;
  try {
    const x = JSON.parse(r.value) as Record<string, unknown>;
    for (const a of LOESCH_ARTEN) {
      const v = x[a];
      if (v === null) aus[a] = null;
      else if (typeof v === 'number' && Number.isInteger(v) && v >= FRIST_MIN && v <= FRIST_MAX) aus[a] = v;
    }
  } catch {
    /* ungültig gespeichert: Standard */
  }
  return aus;
}

/** Ändert einzelne Fristen (Monate oder null = nie); liefert die neuen Fristen und die geänderten Arten. */
export function setzeFristen(db: DB, teil: unknown): { fristen: Loeschfristen; geaendert: LoeschArt[] } {
  if (!teil || typeof teil !== 'object' || Array.isArray(teil)) throw new Fehler(400, 'fristen: Objekt mit Monaten je Art');
  const alt = leseFristen(db);
  const neu = { ...alt };
  for (const [k, v] of Object.entries(teil as Record<string, unknown>)) {
    if (!LOESCH_ARTEN.includes(k as LoeschArt)) throw new Fehler(400, `Unbekannte Art: ${k}`);
    if (v !== null && (typeof v !== 'number' || !Number.isInteger(v) || v < FRIST_MIN || v > FRIST_MAX))
      throw new Fehler(400, `${k}: Monate zwischen ${FRIST_MIN} und ${FRIST_MAX} oder null (nie)`);
    neu[k as LoeschArt] = v as number | null;
  }
  db.prepare('INSERT INTO settings(user_id, key, value) VALUES (0, ?, ?) ON CONFLICT(user_id, key) DO UPDATE SET value = excluded.value').run(
    FRISTEN_KEY,
    JSON.stringify(neu),
  );
  return { fristen: neu, geaendert: LOESCH_ARTEN.filter((a) => alt[a] !== neu[a]) };
}

// ---------- Datumsrechnung ----------

const DATUM = /^\d{4}-\d{2}-\d{2}$/;

/** Addiert Monate zu einem Tag (YYYY-MM-DD); am Monatsende wird gekappt (29.02. + 12 Monate = 28.02.). */
export function plusMonate(tag: string, n: number): string {
  const y = Number(tag.slice(0, 4));
  const m = Number(tag.slice(5, 7)) - 1;
  const d = Number(tag.slice(8, 10));
  const gesamt = m + n;
  const ny = y + Math.floor(gesamt / 12);
  const nm = ((gesamt % 12) + 12) % 12;
  const letzter = new Date(Date.UTC(ny, nm + 1, 0)).getUTCDate();
  return `${String(ny).padStart(4, '0')}-${String(nm + 1).padStart(2, '0')}-${String(Math.min(d, letzter)).padStart(2, '0')}`;
}

export function plusTage(tag: string, n: number): string {
  const d = new Date(`${tag}T12:00:00Z`);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
}

const deDatum = (iso: string) => `${iso.slice(8, 10)}.${iso.slice(5, 7)}.${iso.slice(0, 4)}`;

/** Tag (YYYY-MM-DD) in Berlin, aus einem ISO-Zeitpunkt oder Tag. */
function tagAus(wert: string | null | undefined): string | null {
  if (!wert) return null;
  if (DATUM.test(wert)) return wert;
  const t = Date.parse(wert);
  return Number.isNaN(t) ? null : berlin(new Date(t)).tag;
}

// ---------- Fällige Einträge ----------

/** Ein Eintrag mit Löschdatum (ohne Inhalte). */
export interface Faellig {
  art: LoeschArt;
  id: number;
  /** Löschdatum (nach Frist, ggf. durch Aufschub später) */
  datum: string;
  /** Datum, ab dem die Frist zählt */
  basis: string;
  aufgeschoben_bis: string | null;
  person_id: number | null;
  /** nur Aufgaben */
  vertraulich?: boolean;
}

interface Aufschub {
  bis: string;
  grund: string;
}

function aufschuebe(db: DB, userId: number): Map<string, Aufschub> {
  const rows = db.prepare('SELECT art, objekt_id, bis, grund FROM loeschaufschub WHERE user_id = ?').all(userId) as unknown as {
    art: string;
    objekt_id: number;
    bis: string;
    grund: string;
  }[];
  return new Map(rows.map((r) => [`${r.art}:${r.objekt_id}`, { bis: r.bis, grund: r.grund }]));
}

/** Alle Einträge mit Löschfrist (unabhängig vom Datum), mit wirksamem Löschdatum. */
function alleMitFrist(db: DB, userId: number, fristen: Loeschfristen): { eintraege: Faellig[]; eltern: Map<number, number[]> } {
  const auf = aufschuebe(db, userId);
  const aus: Faellig[] = [];
  const neu = (art: LoeschArt, id: number, basis: string | null, person_id: number | null, extra: Partial<Faellig> = {}) => {
    const n = fristen[art];
    if (n === null || !basis) return;
    const frist = plusMonate(basis, n);
    const a = auf.get(`${art}:${id}`);
    const datum = a && a.bis > frist ? a.bis : frist;
    aus.push({ art, id, datum, basis, aufgeschoben_bis: a ? a.bis : null, person_id, ...extra });
  };

  // Aufgaben: alle lesen (für die Unteraufgaben-Regel), nur erledigte und verworfene haben eine Frist
  const eltern = new Map<number, number[]>();
  if (fristen.aufgabe !== null) {
    const tasks = db
      .prepare('SELECT id, parent_id, status, erledigt_at, updated_at, vertraulich, person_id FROM tasks WHERE user_id = ?')
      .all(userId) as unknown as { id: number; parent_id: number | null; status: string; erledigt_at: string | null; updated_at: string; vertraulich: number; person_id: number | null }[];
    for (const t of tasks) {
      if (t.parent_id != null) eltern.set(t.parent_id, [...(eltern.get(t.parent_id) ?? []), t.id]);
      if (t.status === 'erledigt' || t.status === 'verworfen') neu('aufgabe', t.id, tagAus(t.erledigt_at ?? t.updated_at), t.person_id, { vertraulich: t.vertraulich === 1 });
    }
  }
  if (fristen.gespraech !== null)
    for (const g of db.prepare('SELECT id, person_id, beginn FROM gespraeche WHERE user_id = ?').all(userId) as unknown as { id: number; person_id: number | null; beginn: string }[])
      neu('gespraech', g.id, tagAus(g.beginn), g.person_id);
  if (fristen.entscheidung !== null)
    for (const e of db.prepare('SELECT id, person_id, datum FROM entscheidungen WHERE user_id = ?').all(userId) as unknown as { id: number; person_id: number | null; datum: string }[])
      neu('entscheidung', e.id, tagAus(e.datum), e.person_id);
  if (fristen.zielkarte !== null)
    for (const z of db.prepare('SELECT id, person_id, zeitraum_bis FROM zielkarten WHERE user_id = ?').all(userId) as unknown as { id: number; person_id: number; zeitraum_bis: string }[])
      neu('zielkarte', z.id, tagAus(z.zeitraum_bis), z.person_id);
  if (fristen.personalakte !== null)
    for (const p of db
      .prepare(
        `SELECT p.id, p.inaktiv_seit FROM persons p WHERE p.user_id = ? AND p.aktiv = 0 AND p.inaktiv_seit IS NOT NULL
         AND EXISTS (SELECT 1 FROM personalakte a WHERE a.user_id = p.user_id AND a.person_id = p.id)`,
      )
      .all(userId) as unknown as { id: number; inaktiv_seit: string }[])
      neu('personalakte', p.id, tagAus(p.inaktiv_seit), p.id);
  return { eintraege: aus, eltern };
}

/**
 * Einträge, deren Löschdatum spätestens `grenze` ist. Aufgaben mit einer Unteraufgabe, die bis dahin nicht
 * fällig ist (noch offen oder jünger), bleiben stehen und werden nur gezählt (zurueckgestellt).
 */
export function faelligBis(db: DB, userId: number, fristen: Loeschfristen, grenze: string): { eintraege: Faellig[]; zurueckgestellt: number } {
  const { eintraege, eltern } = alleMitFrist(db, userId, fristen);
  const kandidaten = eintraege.filter((e) => e.datum <= grenze);
  const aufgaben = new Set(kandidaten.filter((e) => e.art === 'aufgabe').map((e) => e.id));
  const ok = new Map<number, boolean>();
  const teilbaumFaellig = (id: number, tiefe = 0): boolean => {
    if (ok.has(id)) return ok.get(id)!;
    const r = aufgaben.has(id) && tiefe < 20 && (eltern.get(id) ?? []).every((kind) => teilbaumFaellig(kind, tiefe + 1));
    ok.set(id, r);
    return r;
  };
  const aus = kandidaten.filter((e) => e.art !== 'aufgabe' || teilbaumFaellig(e.id));
  return { eintraege: aus.sort((a, b) => a.datum.localeCompare(b.datum) || a.art.localeCompare(b.art) || a.id - b.id), zurueckgestellt: kandidaten.length - aus.length };
}

// ---------- Anzeige (mit Titeln, nur für den Benutzer selbst) ----------

export interface VorschauEintrag {
  id: number;
  /** null, wenn vertraulich bzw. für diesen Zugang verdeckt */
  titel: string | null;
  datum: string;
  aufgeschoben_bis: string | null;
  person_id: number | null;
}
export interface VorschauGruppe {
  art: LoeschArt;
  name: string;
  anzahl: number;
  erstes: string;
  letztes: string;
  eintraege: VorschauEintrag[];
}
export interface Vorschau {
  heute: string;
  grenze: string;
  fristen: Loeschfristen;
  gruppen: VorschauGruppe[];
  /** Aufgaben, die wegen nicht fälliger Unteraufgaben stehen bleiben */
  zurueckgestellt: number;
}

const kurz = (s: string, max = 80) => (s.length > max ? `${s.slice(0, max - 1)}…` : s);

function entscheidungsTitel(k: Kontext, roh: string): string {
  try {
    const x = JSON.parse(entschluessele(k.schluessel, roh, `entscheidungen.inhalt:${k.userId}`)) as Record<string, unknown>;
    for (const f of ['text', 'entscheidung', 'titel']) if (typeof x[f] === 'string' && (x[f] as string).trim()) return kurz((x[f] as string).trim());
  } catch {
    /* unlesbar: allgemeiner Titel */
  }
  return 'Entscheidung';
}

function titelFuer(k: Kontext, e: Faellig, personen: Map<number, string>): string | null {
  const person = e.person_id != null ? (personen.get(e.person_id) ?? null) : null;
  switch (e.art) {
    case 'aufgabe': {
      if (e.vertraulich) return null;
      const r = k.db.prepare('SELECT titel FROM tasks WHERE id = ? AND user_id = ?').get(e.id, k.userId) as { titel: string } | undefined;
      return r ? kurz(entschluessele(k.schluessel, r.titel, `tasks.titel:${k.userId}`)) : null;
    }
    case 'gespraech':
      return k.verdecken ? null : `Gespräch${person ? ` mit ${person}` : ''} vom ${deDatum(e.basis)}`;
    case 'entscheidung': {
      if (k.verdecken) return null;
      const r = k.db.prepare('SELECT inhalt FROM entscheidungen WHERE id = ? AND user_id = ?').get(e.id, k.userId) as { inhalt: string } | undefined;
      return r ? entscheidungsTitel(k, r.inhalt) : null;
    }
    case 'zielkarte':
      return k.verdecken ? null : `Zielkarte${person ? ` ${person}` : ''} bis ${deDatum(e.basis)}`;
    case 'personalakte': {
      if (k.verdecken) return null;
      const n = (k.db.prepare('SELECT count(*) n FROM personalakte WHERE user_id = ? AND person_id = ?').get(k.userId, e.id) as { n: number }).n;
      return `Personalakte${person ? ` ${person}` : ''} (${n} ${n === 1 ? 'Eintrag' : 'Einträge'})`;
    }
  }
}

/** Was in den nächsten 30 Tagen gelöscht wird, gruppiert nach Art (nur eigene Daten). */
export function vorschau(k: Kontext, tag: string, fristen = leseFristen(k.db)): Vorschau {
  const grenze = plusTage(tag, VORWARNUNG_TAGE);
  const { eintraege, zurueckgestellt } = faelligBis(k.db, k.userId, fristen, grenze);
  const personen = eintraege.length ? new Map(listePersonen(k).map((p) => [p.id, p.name])) : new Map<number, string>();
  const gruppen: VorschauGruppe[] = [];
  for (const art of LOESCH_ARTEN) {
    const teil = eintraege.filter((e) => e.art === art);
    if (!teil.length) continue;
    gruppen.push({
      art,
      name: ART_NAMEN[art],
      anzahl: teil.length,
      erstes: teil[0].datum,
      letztes: teil[teil.length - 1].datum,
      eintraege: teil.map((e) => ({ id: e.id, titel: titelFuer(k, e, personen), datum: e.datum, aufgeschoben_bis: e.aufgeschoben_bis, person_id: e.person_id })),
    });
  }
  return { heute: tag, grenze, fristen, gruppen, zurueckgestellt };
}

/** Für den Admin: nur Zahlen über alle Konten, keine Inhalte. */
export function adminVorschau(db: DB, tag: string, fristen = leseFristen(db)): { eintraege: number; konten: number; je_art: Record<LoeschArt, number> } {
  const grenze = plusTage(tag, VORWARNUNG_TAGE);
  const je_art = Object.fromEntries(LOESCH_ARTEN.map((a) => [a, 0])) as Record<LoeschArt, number>;
  let eintraege = 0;
  let konten = 0;
  for (const { id } of db.prepare('SELECT id FROM users').all() as unknown as { id: number }[]) {
    const f = faelligBis(db, id, fristen, grenze).eintraege;
    if (!f.length) continue;
    konten++;
    eintraege += f.length;
    for (const e of f) je_art[e.art]++;
  }
  return { eintraege, konten, je_art };
}

// ---------- Löschen ----------

/** Löscht alle bis `tag` fälligen Einträge des Kontos; liefert die Zahl je Art. */
export function loescheFaellige(k: Kontext, tag: string, fristen = leseFristen(k.db)): { je_art: Record<LoeschArt, number>; zurueckgestellt: number } {
  const { eintraege, zurueckgestellt } = faelligBis(k.db, k.userId, fristen, tag);
  const je_art = Object.fromEntries(LOESCH_ARTEN.map((a) => [a, 0])) as Record<LoeschArt, number>;
  if (!eintraege.length) return { je_art, zurueckgestellt };
  const voll: Kontext = { ...k, verdecken: false, zugang: undefined };
  const db = k.db;
  transaktion(db, () => {
    for (const e of eintraege) {
      switch (e.art) {
        case 'aufgabe':
          // kann schon mit einer früheren Aufgabe weg sein? Nein: Unteraufgaben verlieren nur den Verweis (SET NULL)
          if (db.prepare('SELECT 1 FROM tasks WHERE id = ? AND user_id = ?').get(e.id, k.userId)) loescheAufgabe(voll, e.id);
          break;
        case 'gespraech':
          db.prepare('DELETE FROM gespraeche WHERE id = ? AND user_id = ?').run(e.id, k.userId);
          break;
        case 'entscheidung':
          db.prepare('DELETE FROM entscheidungen WHERE id = ? AND user_id = ?').run(e.id, k.userId);
          break;
        case 'zielkarte':
          db.prepare('DELETE FROM zielkarten WHERE id = ? AND user_id = ?').run(e.id, k.userId); // Ziele, Nachweise, Verlauf per Kaskade
          break;
        case 'personalakte':
          db.prepare('DELETE FROM personalakte WHERE person_id = ? AND user_id = ?').run(e.id, k.userId);
          break;
      }
      db.prepare('DELETE FROM loeschaufschub WHERE user_id = ? AND art = ? AND objekt_id = ?').run(k.userId, e.art, e.id);
      je_art[e.art]++;
    }
  });
  return { je_art, zurueckgestellt };
}

// ---------- Aufschub ----------

export interface AufschubErgebnis {
  art: LoeschArt;
  id: number;
  bis: string;
}

/** Schiebt die Löschung eines Eintrags um ein Jahr ab dem bisherigen Löschdatum auf (mit Grund). */
export function schiebeAuf(k: Kontext, artRoh: unknown, idRoh: unknown, grundRoh: unknown, tag: string): AufschubErgebnis {
  if (!LOESCH_ARTEN.includes(artRoh as LoeschArt)) throw new Fehler(400, `art: ${LOESCH_ARTEN.join(', ')}`);
  const art = artRoh as LoeschArt;
  if (typeof idRoh !== 'number' || !Number.isInteger(idRoh) || idRoh <= 0) throw new Fehler(400, 'id: Zahl');
  if (typeof grundRoh !== 'string' || grundRoh.trim().length < 3) throw new Fehler(400, 'Bitte einen Grund angeben (mindestens 3 Zeichen)');
  if (grundRoh.length > 500) throw new Fehler(400, 'Grund zu lang (höchstens 500 Zeichen)');
  const grund = grundRoh.trim();
  const fristen = leseFristen(k.db);
  if (fristen[art] === null) throw new Fehler(400, `Für ${ART_NAMEN[art]} gibt es keine Löschfrist.`);
  const e = alleMitFrist(k.db, k.userId, fristen).eintraege.find((x) => x.art === art && x.id === idRoh);
  if (!e) throw new Fehler(404, 'Eintrag nicht gefunden oder ohne Löschdatum');
  const ab = e.datum > tag ? e.datum : tag;
  const bis = plusMonate(ab, AUFSCHUB_MONATE);
  transaktion(k.db, () => {
    k.db
      .prepare(
        `INSERT INTO loeschaufschub(user_id, art, objekt_id, bis, grund) VALUES (?, ?, ?, ?, ?)
         ON CONFLICT(user_id, art, objekt_id) DO UPDATE SET bis = excluded.bis, grund = excluded.grund, created_at = strftime('%Y-%m-%dT%H:%M:%fZ','now')`,
      )
      .run(k.userId, art, e.id, bis, verschluessele(k.schluessel, grund, `loeschaufschub.grund:${k.userId}`));
    // bei Aufgaben im Verlauf vermerken (direkt, ohne Spiegelung zu Kollegen und ohne „geändert“-Zeitpunkt)
    if (art === 'aufgabe')
      k.db
        .prepare('INSERT INTO entries(task_id, text, quelle) VALUES (?, ?, ?)')
        .run(e.id, verschluessele(k.schluessel, `Löschung aufgeschoben bis ${deDatum(bis)}: ${grund}`, `entries.text:${k.userId}`), 'manuell');
  });
  return { art, id: e.id, bis };
}

// ---------- Täglicher Lauf ----------

function mailInhalt(name: string, gruppen: VorschauGruppe[], adresse?: string): Omit<Nachricht, 'an'> {
  const basis = adresse?.replace(/\/+$/, '');
  const zeilen = gruppen.map((g) => ({
    text: `${g.anzahl} × ${g.name}`,
    wann: g.erstes === g.letztes ? `am ${deDatum(g.erstes)}` : `zwischen ${deDatum(g.erstes)} und ${deDatum(g.letztes)}`,
  }));
  const tabelle = `<table role="presentation" width="100%" cellpadding="0" cellspacing="0">${zeilen
    .map(
      (z) =>
        `<tr><td style="padding:9px 0;border-top:1px solid ${F.linie};font-size:15px;line-height:21px;color:${F.text}"><b>${esc(z.text)}</b><br><span style="font-size:13px;color:${F.grau}">${esc(z.wann)}</span></td></tr>`,
    )
    .join('')}</table>`;
  const fuss =
    'Diese Mail kommt, weil du die E-Mail-Erinnerung eingeschaltet hast. Die Löschfristen legt der Admin fest. Titel stehen nur in der App.';
  return {
    betreff: 'Wird gelöscht: Daten mit abgelaufener Löschfrist',
    text:
      `Hallo ${name},\n\nnach den Löschfristen werden in den nächsten ${VORWARNUNG_TAGE} Tagen gelöscht:\n\n` +
      zeilen.map((z) => `- ${z.text} (${z.wann})`).join('\n') +
      `\n\nIn der App steht auf „Heute“ unter „Wird gelöscht“, was genau betroffen ist. Einzelnes kannst du dort mit Grund um ein Jahr aufschieben.` +
      (basis ? `\n\nZur App: ${basis}/#/heute` : '') +
      `\n\n--\n${fuss}`,
    html: mailRahmen({
      titel: 'Wird gelöscht',
      unterzeile: 'Löschfristen',
      anrede: `Hallo ${name},`,
      einleitung: `nach den Löschfristen werden in den nächsten ${VORWARNUNG_TAGE} Tagen gelöscht:`,
      inhalt:
        karte(tabelle, { ueberschrift: 'Wird gelöscht', farbe: F.rot }) +
        absatz(esc('Auf „Heute“ unter „Wird gelöscht“ siehst du, was genau betroffen ist. Einzelnes kannst du dort mit Grund um ein Jahr aufschieben.')) +
        (basis ? knopf('In der App ansehen', `${basis}/#/heute`) : ''),
      fuss,
    }),
  };
}

export interface LaufErgebnis {
  konten: number;
  geloescht: number;
  mails: number;
}

/**
 * Täglicher Lauf über alle Konten: höchstens einmal pro Tag und Konto (ab 6 Uhr Berliner Zeit).
 * Löscht Fälliges und meldet neu in die 30-Tage-Vorwarnung gekommene Einträge per Mail. `senden` für Tests.
 */
export async function taeglicherLauf(db: DB, haupt: Buffer, opt: JobOptionen & { senden?: (n: Nachricht) => Promise<void> } = {}): Promise<LaufErgebnis> {
  const { tag, stunde } = berlin(opt.jetzt);
  const erg: LaufErgebnis = { konten: 0, geloescht: 0, mails: 0 };
  if (stunde < LAUF_STUNDE) return erg;
  const fristen = leseFristen(db);
  const konten = db.prepare("SELECT id, benutzername, anzeigename, aktiv FROM users WHERE password_hash != ''").all() as unknown as {
    id: number;
    benutzername: string;
    anzeigename: string;
    aktiv: number;
  }[];
  const senden = opt.senden ?? ((n: Nachricht) => sende(db, haupt, n));
  for (const u of konten) {
    try {
      const k = kontext(db, haupt, u.id);
      if (einstellung(k, LAUF_KEY) === tag) continue;
      setzeEinstellung(k, LAUF_KEY, tag); // vor dem Löschen: ein Fehler soll nicht alle 10 Minuten wiederholt werden
      erg.konten++;
      const r = loescheFaellige(k, tag, fristen);
      erg.geloescht += Object.values(r.je_art).reduce((s, n) => s + n, 0);

      const v = vorschau(k, tag, fristen);
      const schluessel = v.gruppen.flatMap((g) => g.eintraege.map((e) => `${g.art}:${e.id}:${e.datum}`));
      let gemeldet: string[] = [];
      try {
        gemeldet = JSON.parse(einstellung(k, GEMELDET_KEY) ?? '[]');
      } catch {
        /* leer */
      }
      const alt = new Set(gemeldet);
      const neu = schluessel.filter((s) => !alt.has(s));
      setzeEinstellung(k, GEMELDET_KEY, schluessel.length ? JSON.stringify(schluessel) : null);
      if (!neu.length || u.aktiv !== 1 || !erinnerungAn(k) || (!opt.senden && !mailBereit(db))) continue;
      const an = leseEmail(db, haupt, u.id);
      if (!an) continue;
      // nur die Gruppen mit neuen Einträgen, Zahlen und Daten ohne Titel
      const neuSet = new Set(neu);
      const gruppen = v.gruppen
        .map((g): VorschauGruppe | null => {
          const teil = g.eintraege.filter((e) => neuSet.has(`${g.art}:${e.id}:${e.datum}`));
          return teil.length ? { ...g, anzahl: teil.length, erstes: teil[0].datum, letztes: teil[teil.length - 1].datum, eintraege: [] } : null;
        })
        .filter((g): g is VorschauGruppe => g !== null);
      await senden({ an, ...mailInhalt(u.anzeigename || u.benutzername, gruppen, opt.adresse) });
      erg.mails++;
    } catch (err) {
      console.error(`Löschfristen für Konto ${u.id}:`, (err as Error).message);
    }
  }
  return erg;
}

// ---------- Löschdaten einer Person (beim Inaktiv-Setzen) ----------

export interface PersonLoeschdaten {
  aktiv: boolean;
  inaktiv_seit: string | null;
  /** Löschdatum der Personalakte (null: aktiv, keine Einträge oder Frist „nie“) */
  personalakte: string | null;
  personalakte_eintraege: number;
  /** Löschdaten der Zielkarten der Person */
  zielkarten: { id: number; zeitraum_bis: string; datum: string }[];
  fristen: Pick<Loeschfristen, 'personalakte' | 'zielkarte'>;
}

export function personLoeschdaten(k: Kontext, personId: number): PersonLoeschdaten {
  const p = k.db.prepare('SELECT id, aktiv, inaktiv_seit FROM persons WHERE id = ? AND user_id = ?').get(personId, k.userId) as
    | { id: number; aktiv: number; inaktiv_seit: string | null }
    | undefined;
  if (!p) throw new Fehler(404, 'Person nicht gefunden');
  const fristen = leseFristen(k.db);
  const alle = alleMitFrist(k.db, k.userId, fristen).eintraege;
  const n = (k.db.prepare('SELECT count(*) n FROM personalakte WHERE user_id = ? AND person_id = ?').get(k.userId, personId) as { n: number }).n;
  const akte = alle.find((e) => e.art === 'personalakte' && e.id === personId);
  return {
    aktiv: p.aktiv === 1,
    inaktiv_seit: p.inaktiv_seit,
    personalakte: akte?.datum ?? null,
    personalakte_eintraege: n,
    zielkarten: alle.filter((e) => e.art === 'zielkarte' && e.person_id === personId).map((e) => ({ id: e.id, zeitraum_bis: e.basis, datum: e.datum })),
    fristen: { personalakte: fristen.personalakte, zielkarte: fristen.zielkarte },
  };
}

// ---------- Bestätigung (Passwort, Code) ----------

const bremse = new LoginBremse();

interface KontoZeile {
  id: number;
  benutzername: string;
  password_hash: string;
  totp_aktiv: number;
  totp_geheimnis: string | null;
  totp_letzter_schritt: number;
  admin: number;
  aktiv: number;
}

function kontoZeile(db: DB, userId: number): KontoZeile {
  const r = db
    .prepare('SELECT id, benutzername, password_hash, totp_aktiv, totp_geheimnis, totp_letzter_schritt, admin, aktiv FROM users WHERE id = ?')
    .get(userId) as KontoZeile | undefined;
  if (!r) throw new Fehler(404, 'Konto nicht gefunden');
  return r;
}

function pruefeBremse(userId: number): void {
  const warte = bremse.wartezeitMs(`datenschutz:${userId}`);
  if (warte > 0) throw new Fehler(429, `Zu viele Fehlversuche. Bitte ${Math.ceil(warte / 1000)} s warten.`);
}

function pruefePasswortVon(r: KontoZeile, passwort: unknown): void {
  if (typeof passwort !== 'string' || !passwort || passwort.length > 1000 || !r.password_hash || !pruefePasswort(passwort, r.password_hash)) {
    bremse.fehlversuch(`datenschutz:${r.id}`);
    throw new Fehler(400, 'Das Passwort stimmt nicht');
  }
}

/** Aktueller Code aus der Authenticator-App (kein Wiederherstellungscode), jeder Code gilt nur einmal. */
function pruefeTotp(db: DB, haupt: Buffer, r: KontoZeile, code: unknown): boolean {
  if (r.totp_aktiv !== 1 || !r.totp_geheimnis || typeof code !== 'string') return false;
  const schritt = pruefeCode(entschluessele(haupt, r.totp_geheimnis, `totp:${r.id}`), code.trim());
  if (schritt === null || schritt <= r.totp_letzter_schritt) return false;
  db.prepare('UPDATE users SET totp_letzter_schritt = ? WHERE id = ?').run(schritt, r.id);
  return true;
}

// ---------- Datenauskunft ----------

/** Entschlüsselt einen Wert, wenn er verschlüsselt ist; sonst unverändert. */
function klar(k: Kontext, wert: unknown, aad: string): unknown {
  if (!istVerschluesselt(wert)) return wert;
  try {
    return entschluessele(k.schluessel, wert as string, `${aad}:${k.userId}`);
  } catch {
    return '(nicht lesbar)';
  }
}
const jsonOder = (s: unknown) => {
  if (typeof s !== 'string') return s;
  try {
    return JSON.parse(s);
  } catch {
    return s;
  }
};

type Zeile = Record<string, unknown>;

export interface Auskunft {
  format: 'aufgaben-datenauskunft';
  version: 1;
  erstellt: string;
  hinweis: string;
  konto: Record<string, unknown>;
  aufgaben: (Aufgabe & { verlauf: Eintrag[] })[];
  personen: Zeile[];
  gespraeche: Zeile[];
  personalakte: Zeile[];
  termine: unknown[];
  zielkarten: Zeile[];
  entscheidungen: Zeile[];
  vorhaben: unknown[];
  zuweisungen: unknown;
  dashboards: unknown[];
  scans: unknown[];
  einstellungen: Record<string, unknown>;
  mitteilungen: Zeile[];
  api_zugaenge: unknown[];
  /** Zugänge für Personen (Schlüssel ohne Hash und Klartext) */
  personen_zugaenge: unknown[];
  sitzungen: unknown[];
  sicherheitsprotokoll: ProtokollEintrag[];
  loeschaufschub: Zeile[];
}

/** Alle Daten des Kontos, entschlüsselt. Enthält nur eigene Daten (Vorhaben: die, in denen man Mitglied ist). */
export function auskunft(k: Kontext, haupt: Buffer): Auskunft {
  const db = k.db;
  const uid = k.userId;
  const b = holeBenutzer(db, uid);
  const voll: Kontext = { ...k, verdecken: false, zugang: undefined };

  const aufgaben = listeAufgaben(voll, { status: 'alle' }).map((a) => ({ ...a, verlauf: listeEintraege(voll, a.id) }));
  const inaktiv = new Map(
    (db.prepare('SELECT id, inaktiv_seit FROM persons WHERE user_id = ?').all(uid) as unknown as { id: number; inaktiv_seit: string | null }[]).map((r) => [
      r.id,
      r.inaktiv_seit,
    ]),
  );
  const personen = listePersonen(voll).map((p) => ({ ...p, inaktiv_seit: inaktiv.get(p.id) ?? null }));

  const gespraeche = (db.prepare('SELECT id, person_id, beginn, ende, protokoll, created_at, updated_at FROM gespraeche WHERE user_id = ? ORDER BY beginn').all(uid) as Zeile[]).map(
    (r) => ({ ...r, protokoll: jsonOder(klar(voll, r.protokoll, 'gespraeche.protokoll')) }),
  );
  const personalakte = (db.prepare('SELECT * FROM personalakte WHERE user_id = ? ORDER BY person_id, datum').all(uid) as Zeile[]).map(({ user_id: _, ...r }) => ({
    ...r,
    titel: klar(voll, r.titel, 'personalakte.titel'),
    text: klar(voll, r.text, 'personalakte.text'),
  }));
  const inhalt = (r: Zeile, tabelle: string) => ({ ...r, inhalt: jsonOder(klar(voll, r.inhalt, `${tabelle}.inhalt`)) });
  const zielkarten = (db.prepare('SELECT * FROM zielkarten WHERE user_id = ? ORDER BY zeitraum_von').all(uid) as Zeile[]).map(({ user_id: _, ...karte }) => ({
    ...inhalt(karte, 'zielkarten'),
    ziele: (db.prepare('SELECT * FROM ziele WHERE zielkarte_id = ? ORDER BY nr').all(karte.id as number) as Zeile[]).map((z) => ({
      ...inhalt(z, 'ziele'),
      nachweise: (db.prepare('SELECT * FROM ziel_nachweise WHERE ziel_id = ? ORDER BY id').all(z.id as number) as Zeile[]).map((n) => inhalt(n, 'ziel_nachweise')),
    })),
    verlauf: (db.prepare('SELECT * FROM ziel_verlauf WHERE zielkarte_id = ? ORDER BY datum, id').all(karte.id as number) as Zeile[]).map((v) => inhalt(v, 'ziel_verlauf')),
  }));
  const entscheidungen = (db.prepare('SELECT * FROM entscheidungen WHERE user_id = ? ORDER BY datum, id').all(uid) as Zeile[]).map(({ user_id: _, ...r }) => ({
    ...inhalt(r, 'entscheidungen'),
    aufgaben: (db.prepare('SELECT task_id FROM entscheidung_aufgaben WHERE entscheidung_id = ?').all(r.id as number) as { task_id: number }[]).map((x) => x.task_id),
  }));

  const einstellungen: Record<string, unknown> = {};
  for (const r of db.prepare('SELECT key, value FROM settings WHERE user_id = ? ORDER BY key').all(uid) as { key: string; value: string }[])
    einstellungen[r.key] = jsonOder(klar(voll, r.value, 'settings.value'));

  const protokoll: ProtokollEintrag[] = [];
  for (let vorId: number | undefined; ; ) {
    const teil = leseProtokoll(db, { userId: uid, limit: 500, vorId });
    protokoll.push(...teil);
    if (teil.length < 500) break;
    vorId = teil[teil.length - 1].id;
  }

  return {
    format: 'aufgaben-datenauskunft',
    version: 1,
    erstellt: new Date().toISOString(),
    hinweis:
      'Alle in der Aufgaben-App zu diesem Konto gespeicherten Daten, entschlüsselt. Nicht enthalten: Inhalte anderer Konten (auch nicht deren Kopien von Zuweisungen), Geheimnisse (Passwort-Hash, Zwei-Faktor-Geheimnis, Tokens im Klartext) und Server-Sicherungen.',
    konto: {
      benutzername: b.benutzername,
      anzeigename: b.anzeigename,
      email: leseEmail(db, haupt, uid) || null,
      admin: b.admin,
      aktiv: b.aktiv,
      zwei_faktor: b.totp_aktiv,
      erstellt: b.created_at,
      letzte_anmeldung: b.letzte_anmeldung,
      erinnerung_mail: erinnerungAn(voll),
      ...zuweisung.zusammenarbeit(db, uid),
    },
    aufgaben,
    personen,
    gespraeche,
    personalakte,
    termine: listeTermine(voll),
    zielkarten,
    entscheidungen,
    vorhaben: vorhabenFuerAuskunft(db, haupt, uid),
    zuweisungen: zuweisung.liste(voll),
    dashboards: leseDashboards(voll),
    scans: listeScans(voll),
    einstellungen,
    mitteilungen: db.prepare('SELECT id, geraet, created_at, zuletzt_ok FROM push_abos WHERE user_id = ? ORDER BY id').all(uid) as Zeile[],
    api_zugaenge: listeTokens(db, uid),
    personen_zugaenge: listePersonZugaenge(db, uid),
    sitzungen: listeSitzungen(db, uid),
    sicherheitsprotokoll: protokoll,
    loeschaufschub: (db.prepare('SELECT art, objekt_id, bis, grund, created_at FROM loeschaufschub WHERE user_id = ? ORDER BY id').all(uid) as Zeile[]).map((r) => ({
      ...r,
      grund: klar(voll, r.grund, 'loeschaufschub.grund'),
    })),
  };
}

const md = (s: unknown) => String(s ?? '').replace(/\r?\n/g, ' ').trim();
const zeitDe = (iso: unknown) => (typeof iso === 'string' && iso.length >= 10 ? deDatum(iso.slice(0, 10)) : '–');

/** Lesbare Fassung der Auskunft (Markdown). */
export function auskunftMarkdown(a: Auskunft): string {
  const z: string[] = [];
  const pName = new Map(a.personen.map((p) => [p.id as number, String(p.name)]));
  const k = a.konto;
  z.push(`# Datenauskunft: ${md(k.benutzername)}`, '', `Erstellt am ${zeitDe(a.erstellt)}. ${a.hinweis}`, '', 'Die vollständigen Daten stehen maschinenlesbar in `daten.json`.', '');
  z.push('## Konto', '');
  z.push(`- Benutzername: ${md(k.benutzername)}`, `- Anzeigename: ${md(k.anzeigename) || '–'}`, `- E-Mail: ${md(k.email) || '–'}`);
  z.push(`- Admin: ${k.admin ? 'ja' : 'nein'}`, `- Zwei-Faktor: ${k.zwei_faktor ? 'eingerichtet' : 'nicht eingerichtet'}`, `- Angelegt: ${zeitDe(k.erstellt)}`);
  z.push(`- Letzte Anmeldung: ${zeitDe(k.letzte_anmeldung)}`, `- E-Mail-Erinnerung: ${k.erinnerung_mail ? 'an' : 'aus'}`, '');

  const offen = a.aufgaben.filter((x) => x.status === 'offen' || x.status === 'wartet');
  const fertig = a.aufgaben.filter((x) => x.status === 'erledigt' || x.status === 'verworfen');
  const aufgabe = (x: Aufgabe & { verlauf: Eintrag[] }) => {
    const teile = [
      x.status,
      x.faellig ? `fällig ${deDatum(x.faellig)}` : '',
      x.erledigt_at ? `${x.status} am ${zeitDe(x.erledigt_at)}` : '',
      x.vertraulich ? 'vertraulich' : '',
      x.personen.length ? `Personen: ${x.personen.map((p) => pName.get(p) ?? `#${p}`).join(', ')}` : '',
    ].filter(Boolean);
    const zeilen = [`- **${md(x.titel)}** (#${x.id}; ${teile.join('; ')})`];
    if (x.notiz) zeilen.push(`  Notiz: ${md(x.notiz)}`);
    for (const e of x.verlauf) zeilen.push(`  - ${zeitDe(e.created_at)}: ${md(e.text)}`);
    return zeilen.join('\n');
  };
  z.push(`## Aufgaben (${a.aufgaben.length})`, '', `### Offen und wartend (${offen.length})`, '', ...(offen.length ? offen.map(aufgabe) : ['keine']), '');
  z.push(`### Erledigt und verworfen (${fertig.length})`, '', ...(fertig.length ? fertig.map(aufgabe) : ['keine']), '');

  z.push(`## Personen (${a.personen.length})`, '');
  for (const p of a.personen)
    z.push(`- ${md(p.name)}${p.kuerzel ? ` (${md(p.kuerzel)})` : ''}: ${md(p.beziehung)}${p.bereich ? `, ${md(p.bereich)}` : ''}${p.aktiv ? '' : `, inaktiv seit ${zeitDe(p.inaktiv_seit)}`}`);
  z.push('');

  z.push(`## Gesprächsprotokolle (${a.gespraeche.length})`, '');
  for (const g of a.gespraeche) {
    const p = g.protokoll as Protokoll | string;
    if (p && typeof p === 'object' && Array.isArray(p.besprochen)) {
      try {
        z.push('```', protokollText(p, String(g.beginn), (g.ende as string | null) ?? null).trim(), '```', '');
        continue;
      } catch {
        /* unten als JSON */
      }
    }
    z.push(`- ${zeitDe(g.beginn)}: ${md(JSON.stringify(p))}`, '');
  }

  z.push(`## Personalakte (${a.personalakte.length})`, '');
  for (const e of a.personalakte)
    z.push(`- ${md(pName.get(e.person_id as number) ?? `#${e.person_id}`)} · ${md(e.art)} · ${md(e.datum)}${e.status ? ` · ${md(e.status)}` : ''}: **${md(e.titel)}**${e.text ? ` – ${md(e.text)}` : ''}`);
  z.push('');

  z.push(`## Zielkarten (${a.zielkarten.length})`, '');
  for (const c of a.zielkarten) {
    const ziele = c.ziele as Zeile[];
    z.push(`- ${md(pName.get(c.person_id as number) ?? `#${c.person_id}`)}: ${zeitDe(c.zeitraum_von)}–${zeitDe(c.zeitraum_bis)}, ${md(c.status)}, ${ziele.length} Ziele (Inhalte in daten.json)`);
  }
  z.push('');

  z.push(`## Entscheidungen (${a.entscheidungen.length})`, '');
  for (const e of a.entscheidungen) {
    const i = e.inhalt as Record<string, unknown> | string;
    const text = typeof i === 'object' && i ? (i.text ?? i.entscheidung ?? i.titel ?? JSON.stringify(i)) : i;
    z.push(`- ${zeitDe(e.datum)} (${md(e.status)}): ${md(text)}`);
  }
  z.push('');

  z.push(`## Regeltermine (${a.termine.length})`, '', ...a.termine.map((t) => `- ${md((t as { titel?: string }).titel) || 'Termin'}`), '');
  z.push(`## Vorhaben (${a.vorhaben.length})`, '', ...a.vorhaben.map((v) => `- ${md((v as { name?: string }).name) || 'Vorhaben'} (Details in daten.json)`), '');
  z.push(`## Dashboards (${a.dashboards.length})`, '', ...a.dashboards.map((d) => `- ${md((d as { name?: string }).name)}`), '');
  z.push(`## API-Zugänge (${a.api_zugaenge.length})`, '');
  for (const t of a.api_zugaenge as { name: string; kennung: string; rechte: string[]; created_at: string; revoked_at: string | null }[])
    z.push(`- ${md(t.name)} (${md(t.kennung)}…): ${t.rechte.join(', ')}; angelegt ${zeitDe(t.created_at)}${t.revoked_at ? `, widerrufen ${zeitDe(t.revoked_at)}` : ''}`);
  z.push('');
  z.push(`## Zugänge für Personen (${a.personen_zugaenge.length})`, '');
  for (const t of a.personen_zugaenge as { name: string; kennung: string; person_id: number; schreiben: boolean; created_at: string; revoked_at: string | null }[])
    z.push(`- ${md(t.name)} (${md(t.kennung)}…), Person #${t.person_id}: ${t.schreiben ? 'lesen, schreiben' : 'lesen'}; angelegt ${zeitDe(t.created_at)}${t.revoked_at ? `, widerrufen ${zeitDe(t.revoked_at)}` : ''}`);
  z.push('');
  z.push(`## Sicherheitsprotokoll (${a.sicherheitsprotokoll.length})`, '');
  for (const e of a.sicherheitsprotokoll) z.push(`- ${md(e.created_at.slice(0, 16).replace('T', ' '))} UTC · ${md(e.ereignis)}${e.geraet ? ` · ${md(e.geraet)}` : ''}${e.ip ? ` · ${md(e.ip)}` : ''}`);
  z.push('');
  z.push(`## Aufgeschobene Löschungen (${a.loeschaufschub.length})`, '');
  for (const l of a.loeschaufschub) z.push(`- ${md(l.art)} #${md(l.objekt_id)} bis ${zeitDe(l.bis)}: ${md(l.grund)}`);
  z.push('', `Einstellungen: ${Object.keys(a.einstellungen).length} Werte (in daten.json).`, '');
  return z.join('\n');
}

/** Zip mit daten.json und daten.md. */
export function auskunftZip(k: Kontext, haupt: Buffer): { daten: Buffer; dateiname: string } {
  const a = auskunft(k, haupt);
  const tag = berlin().tag;
  const daten = zip([
    { name: 'daten.json', daten: Buffer.from(JSON.stringify(a, null, 2), 'utf8') },
    { name: 'daten.md', daten: Buffer.from(auskunftMarkdown(a), 'utf8') },
  ]);
  return { daten, dateiname: `datenauskunft-${String(a.konto.benutzername).replace(/[^a-z0-9._-]/gi, '_')}-${tag}.zip` };
}

// ---------- REST, OpenAPI ----------

const ok = (s: Record<string, unknown>) => ({ description: 'OK', content: { 'application/json': { schema: s } } });
const FRISTEN_SCHEMA = {
  type: 'object',
  description: `Monate je Art (${FRIST_MIN}–${FRIST_MAX}) oder null = nie`,
  properties: Object.fromEntries(LOESCH_ARTEN.map((a) => [a, { type: ['integer', 'null'], minimum: FRIST_MIN, maximum: FRIST_MAX }])),
};
const VORSCHAU_SCHEMA = {
  type: 'object',
  properties: {
    heute: { type: 'string', format: 'date' },
    grenze: { type: 'string', format: 'date' },
    fristen: FRISTEN_SCHEMA,
    zurueckgestellt: { type: 'integer', description: 'Aufgaben, die wegen nicht fälliger Unteraufgaben stehen bleiben' },
    gruppen: {
      type: 'array',
      items: {
        type: 'object',
        properties: {
          art: { type: 'string', enum: [...LOESCH_ARTEN] },
          name: { type: 'string' },
          anzahl: { type: 'integer' },
          erstes: { type: 'string', format: 'date' },
          letztes: { type: 'string', format: 'date' },
          eintraege: {
            type: 'array',
            items: {
              type: 'object',
              properties: {
                id: { type: 'integer' },
                titel: { type: ['string', 'null'], description: 'null bei vertraulichen Aufgaben und ohne Recht „vertraulich“' },
                datum: { type: 'string', format: 'date' },
                aufgeschoben_bis: { type: ['string', 'null'], format: 'date' },
                person_id: { type: ['integer', 'null'] },
              },
            },
          },
        },
      },
    },
  },
};

const doku: Record<string, Doku> = {
  'GET /api/datenschutz/vorschau': {
    tag: 'Datenschutz',
    summary: 'Was in den nächsten 30 Tagen nach Löschfrist gelöscht wird (nur eigene Daten), gruppiert nach Art',
    description: 'Ohne Recht „vertraulich“ ohne Titel von Gesprächen, Zielkarten, Personalakten, Entscheidungen und vertraulichen Aufgaben.',
    antwort: { 200: ok(VORSCHAU_SCHEMA) },
  },
  'POST /api/datenschutz/aufschieben': {
    tag: 'Datenschutz',
    summary: 'Löschung eines Eintrags mit Grund um ein Jahr aufschieben (im Sicherheitsprotokoll, bei Aufgaben auch im Verlauf vermerkt)',
    body: {
      type: 'object',
      required: ['art', 'id', 'grund'],
      properties: { art: { type: 'string', enum: [...LOESCH_ARTEN] }, id: { type: 'integer', description: 'bei personalakte die Id der Person' }, grund: { type: 'string', minLength: 3, maxLength: 500 } },
    },
    antwort: { 200: ok({ type: 'object', properties: { art: { type: 'string' }, id: { type: 'integer' }, bis: { type: 'string', format: 'date' } } }) },
  },
  'GET /api/personen/{id}/loeschdaten': {
    tag: 'Datenschutz',
    summary: 'Löschdaten einer Person: Personalakte (ab Inaktiv-Setzen) und Zielkarten (ab Ende des Zeitraums)',
    antwort: { 200: ok({ type: 'object', properties: { aktiv: { type: 'boolean' }, inaktiv_seit: { type: ['string', 'null'] }, personalakte: { type: ['string', 'null'] }, personalakte_eintraege: { type: 'integer' }, zielkarten: { type: 'array' } } }) },
  },
  'POST /api/datenschutz/auskunft': {
    tag: 'Datenschutz',
    summary: 'Datenauskunft als Zip (daten.json und daten.md, entschlüsselt) nach Bestätigung mit dem Passwort',
    description: 'Nur aus der angemeldeten Oberfläche. Wird im Sicherheitsprotokoll vermerkt.',
    body: { type: 'object', required: ['passwort'], properties: { passwort: { type: 'string' } } },
    antwort: { 200: { description: 'Zip-Datei', content: { 'application/zip': { schema: { type: 'string', format: 'binary' } } } } },
  },
  'POST /api/datenschutz/konto-loeschen': {
    tag: 'Datenschutz',
    summary: 'Eigenes Konto mit allen Daten löschen (Passwort, aktueller Code aus der Authenticator-App, Benutzername zur Bestätigung)',
    description:
      'Nur aus der angemeldeten Oberfläche. Nicht möglich für den letzten aktiven Admin. Geteilte Vorhaben gehen an ein anderes Mitglied; die Admins bekommen eine Mail ohne Inhalte.',
    body: {
      type: 'object',
      required: ['passwort', 'benutzername'],
      properties: { passwort: { type: 'string' }, code: { type: 'string', description: 'Pflicht, wenn Zwei-Faktor eingerichtet ist' }, benutzername: { type: 'string' } },
    },
    antwort: { 200: ok({ type: 'object', properties: { ok: { const: true } } }) },
  },
  'GET /api/admin/datenschutz': {
    tag: 'Verwaltung',
    summary: 'Löschfristen und Vorschau (nur Anzahlen: in den nächsten 30 Tagen fällige Einträge und Konten)',
    antwort: { 200: ok({ type: 'object', properties: { fristen: FRISTEN_SCHEMA, standard: FRISTEN_SCHEMA, protokoll_tage: { type: 'integer' }, vorschau: { type: 'object' } } }) },
  },
  'PUT /api/admin/datenschutz': {
    tag: 'Verwaltung',
    summary: 'Löschfristen ändern (Monate oder null = nie)',
    body: { type: 'object', required: ['fristen'], properties: { fristen: FRISTEN_SCHEMA } },
    antwort: { 200: ok({ type: 'object', properties: { fristen: FRISTEN_SCHEMA } }) },
  },
};

const idAus = (s: string) => {
  const n = Number(s);
  if (!Number.isInteger(n) || n <= 0) throw new Fehler(400, 'Ungültige ID');
  return n;
};
const heuteBerlin = () => berlin().tag;

function adminAntwort(db: DB) {
  const fristen = leseFristen(db);
  return {
    fristen,
    standard: STANDARD_FRISTEN,
    grenzen: { min: FRIST_MIN, max: FRIST_MAX },
    namen: ART_NAMEN,
    basis: ART_BASIS,
    protokoll_tage: globaleEinstellungen(db).protokoll_tage,
    vorwarnung_tage: VORWARNUNG_TAGE,
    vorschau: adminVorschau(db, heuteBerlin(), fristen),
  };
}

export const modul: AlltagModul = {
  name: 'datenschutz',
  doku,
  routen: (r) => {
    const { db, haupt } = r;
    r.voll('GET', '/api/datenschutz/vorschau', (c) => ({ json: vorschau(c.k, heuteBerlin()) }));
    r.nurSitzung('POST', '/api/datenschutz/aufschieben', async (c) => {
      const b = (await c.body()) ?? {};
      const e = schiebeAuf(c.k, b.art, b.id, b.grund, heuteBerlin());
      protokolliere(db, 'loeschung_aufgeschoben', { userId: c.sitzung.userId, herkunft: c.herkunft, details: { art: e.art, id: e.id, bis: e.bis } });
      return { json: e };
    });
    r.voll('GET', '/api/personen/:id/loeschdaten', (c) => ({ json: personLoeschdaten(c.k, idAus(c.params.id)) }));

    r.nurSitzung('POST', '/api/datenschutz/auskunft', async (c) => {
      const uid = c.sitzung.userId;
      pruefeBremse(uid);
      const b = (await c.body()) ?? {};
      pruefePasswortVon(kontoZeile(db, uid), b.passwort);
      bremse.erfolg(`datenschutz:${uid}`);
      const z = auskunftZip(c.k, haupt);
      protokolliere(db, 'datenauskunft', { userId: uid, herkunft: c.herkunft, details: { bytes: z.daten.length } });
      return {
        daten: z.daten,
        typ: 'application/zip',
        header: { 'Content-Disposition': `attachment; filename="${z.dateiname}"`, 'Cache-Control': 'no-store' },
      };
    });

    r.nurSitzung('POST', '/api/datenschutz/konto-loeschen', async (c) => {
      const uid = c.sitzung.userId;
      pruefeBremse(uid);
      const b = (await c.body()) ?? {};
      const konto = kontoZeile(db, uid);
      if (typeof b.benutzername !== 'string' || b.benutzername.trim() !== konto.benutzername) throw new Fehler(400, 'Zur Bestätigung den eigenen Benutzernamen eingeben');
      if (konto.admin === 1 && konto.aktiv === 1 && anzahlAktiveAdmins(db) <= 1)
        throw new Fehler(409, 'Du bist der letzte aktive Admin. Ernenne zuerst einen anderen Admin, dann kannst du dein Konto löschen.');
      pruefePasswortVon(konto, b.passwort);
      if (konto.totp_aktiv === 1 && !pruefeTotp(db, haupt, konto, b.code)) {
        bremse.fehlversuch(`datenschutz:${uid}`);
        protokolliere(db, 'code_falsch', { userId: uid, herkunft: c.herkunft, details: { bei: 'konto_loeschen' } });
        throw new Fehler(400, 'Der Code aus der Authenticator-App stimmt nicht');
      }
      bremse.erfolg(`datenschutz:${uid}`);
      const zeitpunkt = new Date();
      r.kontoLoeschen(uid);
      protokolliere(db, 'konto_selbst_geloescht', { userId: uid, akteurId: uid, herkunft: c.herkunft, details: { benutzername: konto.benutzername } });
      const wann = zeitpunkt.toLocaleString('de-DE', { timeZone: 'Europe/Berlin', dateStyle: 'medium', timeStyle: 'short' });
      const text = `Das Konto „${konto.benutzername}“ wurde am ${wann} von seinem Inhaber selbst gelöscht (mit Passwort und Zwei-Faktor-Code bestätigt).`;
      mailAnAdmins(db, haupt, {
        betreff: `Konto gelöscht: ${konto.benutzername}`,
        text: `${text}\n\nDie Daten des Kontos sind gelöscht; in den Server-Sicherungen bleiben sie bis zu 14 Tage. Der Eintrag steht im Sicherheitsprotokoll der Verwaltung.`,
        html: mailRahmen({
          titel: 'Konto gelöscht',
          unterzeile: 'Verwaltung',
          anrede: 'Hallo,',
          inhalt: karte(esc(text), { farbe: F.petrol }) + absatz(esc('Die Daten des Kontos sind gelöscht; in den Server-Sicherungen bleiben sie bis zu 14 Tage.'), true),
          fuss: 'Diese Mail geht an alle Admins mit hinterlegter Adresse.',
        }),
      }).catch((err) => console.error('Admin-Mail (Konto gelöscht) fehlgeschlagen:', (err as Error).message));
      return { json: { ok: true } };
    });

    r.nurAdmin('GET', '/api/admin/datenschutz', () => ({ json: adminAntwort(db) }));
    r.nurAdmin('PUT', '/api/admin/datenschutz', async (c) => {
      const b = (await c.body()) ?? {};
      const { geaendert, fristen } = setzeFristen(db, b.fristen);
      if (geaendert.length)
        protokolliere(db, 'loeschfristen_geaendert', {
          akteurId: c.sitzung.userId,
          herkunft: c.herkunft,
          details: Object.fromEntries(geaendert.map((a) => [a, fristen[a] ?? 'nie'])),
        });
      return { json: adminAntwort(db) };
    });
  },
  job: async (db, haupt, opt) => {
    await taeglicherLauf(db, haupt, opt);
  },
};
