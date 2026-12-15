// Notizbuch-Scan (M2): Eingang für Seitenfotos je Benutzer, Abholung durch den Leser (Claude Code des
// Benutzers über API-Token mit Recht "scan"), Vorschläge, Abschluss. Der Server erkennt selbst nichts.
// Foto, Ergebnis und Hinweise liegen mit dem Datenschlüssel des Benutzers verschlüsselt (AES-256-GCM).

import { createHmac } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import type { DB } from './db.ts';
import { entschluessele, verschluessele } from './crypto.ts';
import { Fehler, listeAufgaben, listePersonen, rollen, type Kontext } from './repo.ts';
import { berlin } from './erinnerung.ts';

export type ScanStatus = 'neu' | 'in_arbeit' | 'vorschlag' | 'erledigt' | 'fehler';

export const MAX_BILD = 8 * 1024 * 1024;
const SPERRE_MIN = 30; // so lange gehört ein abgeholter Scan einem Leser
const MAX_VERSUCHE = 3;

const jetzt = () => new Date().toISOString();
const enc = (k: Kontext, feld: string, wert: string) => verschluessele(k.schluessel, wert, `scans.${feld}:${k.userId}`);
const dec = (k: Kontext, feld: string, wert: string) => entschluessele(k.schluessel, wert, `scans.${feld}:${k.userId}`);

// Anleitung und Schema für den Leser liegen im Repo (scan/), damit sie versioniert sind.
const wurzel = fileURLToPath(new URL('..', import.meta.url));
let anleitungCache: { anleitung: string; schema: unknown } | null = null;
export function leserAnleitung(): { anleitung: string; schema: unknown } {
  if (!anleitungCache)
    anleitungCache = {
      anleitung: readFileSync(`${wurzel}scan/prompt.md`, 'utf8'),
      schema: JSON.parse(readFileSync(`${wurzel}scan/schema.json`, 'utf8')),
    };
  return anleitungCache;
}

export interface ScanInfo {
  id: number;
  status: ScanStatus;
  groesse: number;
  mime: string;
  created_at: string;
  erkannt_at: string | null;
  abgeschlossen_at: string | null;
  bild_vorhanden: boolean;
  leser: string | null;
  versuche: number;
  hinweis: string | null;
  zeilen: number | null;
  seite: { datum: string | null; termin: string | null } | null;
}

interface ScanRow {
  id: number;
  status: ScanStatus;
  groesse: number;
  mime: string;
  created_at: string;
  erkannt_at: string | null;
  abgeschlossen_at: string | null;
  bild_da: number;
  leser: string | null;
  versuche: number;
  hinweis: string | null;
  ergebnis: string | null;
  gesperrt_bis: string | null;
}

const SPALTEN = `id, status, groesse, mime, created_at, erkannt_at, abgeschlossen_at, (bild IS NOT NULL) AS bild_da,
  leser, versuche, hinweis, ergebnis, gesperrt_bis`;

function leseErgebnis(k: Kontext, r: ScanRow): Ergebnis | null {
  if (!r.ergebnis) return null;
  try {
    return JSON.parse(dec(k, 'ergebnis', r.ergebnis)) as Ergebnis;
  } catch {
    return null;
  }
}

function zuInfo(k: Kontext, r: ScanRow): ScanInfo {
  const e = leseErgebnis(k, r);
  // Ein abgeholter Scan, dessen Sperre abgelaufen ist, gilt wieder als neu
  const status = r.status === 'in_arbeit' && r.gesperrt_bis && r.gesperrt_bis < jetzt() ? 'neu' : r.status;
  return {
    id: r.id,
    status,
    groesse: r.groesse,
    mime: r.mime,
    created_at: r.created_at,
    erkannt_at: r.erkannt_at,
    abgeschlossen_at: r.abgeschlossen_at,
    bild_vorhanden: r.bild_da === 1,
    leser: r.leser,
    versuche: r.versuche,
    hinweis: r.hinweis ? dec(k, 'hinweis', r.hinweis) : null,
    zeilen: e ? e.zeilen.length : null,
    seite: e ? { datum: e.kopf.datum, termin: e.kopf.termin } : null,
  };
}

function row(k: Kontext, id: number): ScanRow {
  const r = k.db.prepare(`SELECT ${SPALTEN} FROM scans WHERE id = ? AND user_id = ?`).get(id, k.userId) as ScanRow | undefined;
  if (!r) throw new Fehler(404, 'Scan nicht gefunden');
  return r;
}

// ---------- Eingang ----------

function erkenneMime(b: Buffer): string | null {
  if (b.length > 3 && b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff) return 'image/jpeg';
  if (b.length > 8 && b.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))) return 'image/png';
  if (b.length > 12 && b.subarray(0, 4).toString('latin1') === 'RIFF' && b.subarray(8, 12).toString('latin1') === 'WEBP') return 'image/webp';
  return null;
}

/** Nimmt ein Foto an (Base64 oder data-URL). Doppelte Fotos desselben Benutzers werden abgelehnt. */
export function speichereScan(k: Kontext, eingabe: unknown): ScanInfo {
  if (typeof eingabe !== 'string' || !eingabe) throw new Fehler(400, 'bild fehlt (Base64 oder data-URL)');
  const b64 = eingabe.replace(/^data:image\/[a-z+.-]+;base64,/i, '');
  if (!/^[A-Za-z0-9+/]+={0,2}$/.test(b64)) throw new Fehler(400, 'bild ist kein gültiges Base64');
  const bytes = Buffer.from(b64, 'base64');
  if (bytes.length > MAX_BILD) throw new Fehler(413, 'Foto zu groß (höchstens 8 MB)');
  const mime = erkenneMime(bytes);
  if (!mime) throw new Fehler(415, 'Nur JPEG, PNG oder WebP');
  // Keyed Hash: erkennt Doppel-Scans, ohne dass sich Fotos über Benutzer hinweg vergleichen lassen
  const hash = createHmac('sha256', k.schluessel).update(bytes).digest('hex');
  const doppelt = k.db.prepare('SELECT id FROM scans WHERE user_id = ? AND hash = ?').get(k.userId, hash) as { id: number } | undefined;
  if (doppelt) throw new Fehler(409, `Dieses Foto wurde schon hochgeladen (Scan ${doppelt.id})`);
  const r = k.db
    .prepare('INSERT INTO scans(user_id, mime, groesse, hash, bild) VALUES (?, ?, ?, ?, ?) RETURNING id')
    .get(k.userId, mime, bytes.length, hash, enc(k, 'bild', bytes.toString('base64'))) as { id: number };
  return zuInfo(k, row(k, r.id));
}

export function listeScans(k: Kontext): ScanInfo[] {
  const rows = k.db.prepare(`SELECT ${SPALTEN} FROM scans WHERE user_id = ? ORDER BY id DESC LIMIT 200`).all(k.userId) as unknown as ScanRow[];
  return rows.map((r) => zuInfo(k, r));
}

export function zaehleScans(k: Kontext): { neu: number; pruefen: number } {
  const n = jetzt();
  const r = k.db
    .prepare(
      `SELECT sum(status = 'neu' OR (status = 'in_arbeit' AND gesperrt_bis < ?)) AS neu, sum(status = 'vorschlag') AS pruefen
       FROM scans WHERE user_id = ?`,
    )
    .get(n, k.userId) as { neu: number | null; pruefen: number | null };
  return { neu: r.neu ?? 0, pruefen: r.pruefen ?? 0 };
}

export function holeScan(k: Kontext, id: number): ScanInfo & { ergebnis: Ergebnis | null } {
  const r = row(k, id);
  return { ...zuInfo(k, r), ergebnis: leseErgebnis(k, r) };
}

export function holeBild(k: Kontext, id: number): { mime: string; bytes: Buffer } {
  const r = k.db.prepare('SELECT mime, bild FROM scans WHERE id = ? AND user_id = ?').get(id, k.userId) as { mime: string; bild: string | null } | undefined;
  if (!r) throw new Fehler(404, 'Scan nicht gefunden');
  if (!r.bild) throw new Fehler(410, 'Das Foto wurde nach der Übernahme gelöscht');
  return { mime: r.mime, bytes: Buffer.from(dec(k, 'bild', r.bild), 'base64') };
}

export function loescheScan(k: Kontext, id: number): void {
  row(k, id);
  k.db.prepare('DELETE FROM scans WHERE id = ? AND user_id = ?').run(id, k.userId);
}

/** Erneut erkennen lassen (z. B. nach einem Fehler oder um es nochmal zu versuchen). */
export function setzeZurueck(k: Kontext, id: number): ScanInfo {
  const r = row(k, id);
  if (r.status === 'erledigt') throw new Fehler(409, 'Bereits übernommen');
  k.db.prepare("UPDATE scans SET status = 'neu', ergebnis = NULL, hinweis = NULL, versuche = 0, gesperrt_bis = NULL WHERE id = ?").run(id);
  return zuInfo(k, row(k, id));
}

export function schliesseAb(k: Kontext, id: number): ScanInfo {
  const r = row(k, id);
  if (r.status !== 'vorschlag' && r.status !== 'fehler') throw new Fehler(409, 'Nur geprüfte Scans können abgeschlossen werden');
  // Nach der Übernahme wird das Foto sofort gelöscht; Transkription und Hash (gegen Doppel-Uploads) bleiben.
  k.db.prepare("UPDATE scans SET status = 'erledigt', abgeschlossen_at = ?, bild = NULL WHERE id = ?").run(jetzt(), id);
  return zuInfo(k, row(k, id));
}

/** Sicherheitsnetz: Fotos abgeschlossener Scans löschen, falls noch eines übrig ist (z. B. aus älteren Versionen). */
export function raeumeScansAuf(db: DB): number {
  return Number(db.prepare("UPDATE scans SET bild = NULL WHERE status = 'erledigt' AND bild IS NOT NULL").run().changes);
}

// ---------- Leser ----------

/** Kontext für den Leser: Rollen, Personen, offene Aufgaben (vertrauliche ohne Titel, wenn das Token sie verdeckt). */
export function leserKontext(k: Kontext) {
  const personen = listePersonen(k).filter((p) => p.aktiv);
  const name = new Map(personen.map((p) => [p.id, p.name]));
  return {
    rollen: rollen(k).map((r) => ({ code: r.code, name: r.name, kurz: r.kurz, beziehung: r.beziehung })),
    personen: personen.map((p) => ({ name: p.name, kuerzel: p.kuerzel || null, beziehung: p.beziehung })),
    offene_aufgaben: listeAufgaben(k, { status: 'aktiv' }).map((a) => {
      const verdeckt = a.vertraulich;
      return {
        id: a.id,
        titel: verdeckt ? null : a.titel,
        vertraulich: verdeckt || undefined,
        rolle: a.rolle,
        status: a.status,
        person: a.person_id ? (name.get(a.person_id) ?? null) : null,
        weitere_personen: a.personen.length > 1 ? a.personen.slice(1).map((p) => name.get(p)).filter(Boolean) : undefined,
        wartet_auf: a.wartet_auf_id ? (name.get(a.wartet_auf_id) ?? null) : null,
        faellig: a.faellig,
      };
    }),
  };
}

/** Holt bis zu `max` neue Scans ab und sperrt sie 30 Minuten für diesen Leser. */
export function holeAb(k: Kontext, leser: string, max = 5) {
  const n = jetzt();
  const bis = new Date(Date.now() + SPERRE_MIN * 60000).toISOString();
  const rows = k.db
    .prepare(
      `SELECT id, created_at FROM scans WHERE user_id = ? AND bild IS NOT NULL
         AND (status = 'neu' OR (status = 'in_arbeit' AND gesperrt_bis < ?))
       ORDER BY id LIMIT ?`,
    )
    .all(k.userId, n, Math.min(Math.max(max, 1), 10)) as unknown as { id: number; created_at: string }[];
  const scans = [];
  for (const r of rows) {
    const v = k.db.prepare('SELECT versuche FROM scans WHERE id = ?').get(r.id) as { versuche: number };
    if (v.versuche >= MAX_VERSUCHE) {
      ersatzVorschlag(k, r.id, 'Nach mehreren Versuchen nicht erkannt');
      continue;
    }
    k.db.prepare("UPDATE scans SET status = 'in_arbeit', gesperrt_bis = ?, leser = ?, versuche = versuche + 1 WHERE id = ?").run(bis, leser.slice(0, 80), r.id);
    scans.push({ scan_id: r.id, scan_datum: berlin(new Date(r.created_at)).tag });
  }
  return scans;
}

function abgeholt(k: Kontext, id: number): ScanRow {
  const r = row(k, id);
  if (r.status !== 'in_arbeit') throw new Fehler(409, `Scan ${id} ist nicht abgeholt (Status ${r.status}). Zuerst scans_abholen.`);
  return r;
}

// ---------- Ergebnis prüfen ----------

const ARTEN = ['neu', 'erledigt', 'nachtrag', 'delegiert', 'frage', 'notiz'] as const;
const MARKIERUNGEN = ['kaestchen_offen', 'kaestchen_kreuz', 'kaestchen_haken', 'durchgestrichen', 'strich', 'nummer', 'keine'] as const;
const FARBEN = ['blau', 'schwarz', 'rot', 'gruen', 'andere'] as const;

export interface Zeile {
  roh: string;
  abschnitt: string | null;
  markierung: (typeof MARKIERUNGEN)[number];
  farbe: (typeof FARBEN)[number];
  art: (typeof ARTEN)[number];
  aufgabe_id: number | null;
  felder: {
    titel: string | null;
    rolle: string | null;
    person: string | null;
    wartet_auf: string | null;
    faellig: string | null;
    prio: number;
    tags: string[];
  };
  unterpunkte: string[];
  sicherheit: number;
  hinweis: string | null;
}

export interface Ergebnis {
  kopf: { datum: string | null; termin: string | null; rolle: string | null; person: string | null };
  zeilen: Zeile[];
  seitenhinweis: string | null;
}

/** Prüft das Ergebnis des Lesers streng genug, dass die Prüfansicht sich darauf verlassen kann. */
export function pruefeErgebnis(k: Kontext, roh: unknown): Ergebnis {
  const fehler = (pfad: string, was: string): never => {
    throw new Fehler(400, `Ergebnis ungültig bei ${pfad}: ${was}`);
  };
  const obj = (v: unknown, pfad: string) => (v && typeof v === 'object' && !Array.isArray(v) ? (v as Record<string, unknown>) : fehler(pfad, 'Objekt erwartet'));
  const textOderNull = (v: unknown, pfad: string, max = 500): string | null =>
    v === null || v === undefined ? null : typeof v === 'string' ? v.slice(0, max) : fehler(pfad, 'Text oder null erwartet');
  const datum = (v: unknown, pfad: string): string | null => {
    const t = textOderNull(v, pfad, 10);
    if (t !== null && !/^\d{4}-\d{2}-\d{2}$/.test(t)) fehler(pfad, 'Datum als YYYY-MM-DD');
    return t;
  };
  const codes = new Set(rollen(k).map((r) => r.code));
  const rolle = (v: unknown, pfad: string): string | null => {
    const t = textOderNull(v, pfad, 1);
    return t && codes.has(t.toUpperCase()) ? t.toUpperCase() : null; // unbekannte Rolle: weglassen statt ablehnen
  };
  const enumWert = <T extends string>(v: unknown, erlaubt: readonly T[], pfad: string, standard?: T): T =>
    typeof v === 'string' && (erlaubt as readonly string[]).includes(v) ? (v as T) : standard ?? fehler(pfad, `eines von ${erlaubt.join(', ')}`);

  const e = obj(typeof roh === 'string' ? JSON.parse(roh) : roh, 'ergebnis');
  const kopf = obj(e.kopf ?? {}, 'kopf');
  if (!Array.isArray(e.zeilen)) fehler('zeilen', 'Liste erwartet');
  const zeilenRoh = e.zeilen as unknown[];
  if (zeilenRoh.length > 300) fehler('zeilen', 'höchstens 300 Zeilen');

  const eigeneIds = new Set(
    (k.db.prepare('SELECT id FROM tasks WHERE user_id = ?').all(k.userId) as unknown as { id: number }[]).map((r) => r.id),
  );
  const zeilen: Zeile[] = zeilenRoh.map((zr, i) => {
    const p = `zeilen[${i}]`;
    const z = obj(zr, p);
    const f = obj(z.felder ?? {}, `${p}.felder`);
    const id = z.aufgabe_id;
    if (id !== null && id !== undefined && (typeof id !== 'number' || !Number.isInteger(id) || !eigeneIds.has(id)))
      fehler(`${p}.aufgabe_id`, `Aufgabe ${String(id)} gibt es nicht; nur IDs aus offene_aufgaben oder null`);
    const prio = typeof f.prio === 'number' && [0, 1, 2].includes(f.prio) ? f.prio : 0;
    const sicherheit = typeof z.sicherheit === 'number' && z.sicherheit >= 0 && z.sicherheit <= 1 ? z.sicherheit : 0.5;
    const tags = Array.isArray(f.tags) ? f.tags.filter((t): t is string => typeof t === 'string').slice(0, 5).map((t) => t.replace(/^#/, '').slice(0, 40)) : [];
    const unterpunkte = Array.isArray(z.unterpunkte) ? z.unterpunkte.filter((t): t is string => typeof t === 'string').slice(0, 30).map((t) => t.slice(0, 500)) : [];
    if (typeof z.roh !== 'string') fehler(`${p}.roh`, 'Text erwartet');
    const art = enumWert(z.art, ARTEN, `${p}.art`);
    const rohText = (z.roh as string).slice(0, 1000);
    // Immer eine Aufgabe: ohne lesbaren Titel die Rohzeile, sonst ein Platzhalter (nie eine leere Aufgabe)
    let titel = textOderNull(f.titel, `${p}.felder.titel`);
    if (art !== 'notiz' && !titel?.trim()) titel = rohText.trim().slice(0, 500) || 'Unleserliche Zeile nachlesen';
    return {
      roh: rohText,
      abschnitt: textOderNull(z.abschnitt, `${p}.abschnitt`, 200),
      markierung: enumWert(z.markierung, MARKIERUNGEN, `${p}.markierung`, 'keine'),
      farbe: enumWert(z.farbe, FARBEN, `${p}.farbe`, 'andere'),
      art,
      aufgabe_id: (id as number | null | undefined) ?? null,
      felder: {
        titel,
        rolle: rolle(f.rolle, `${p}.felder.rolle`),
        person: textOderNull(f.person, `${p}.felder.person`, 80),
        wartet_auf: textOderNull(f.wartet_auf, `${p}.felder.wartet_auf`, 80),
        faellig: datum(f.faellig, `${p}.felder.faellig`),
        prio,
        tags,
      },
      unterpunkte,
      sicherheit,
      hinweis: textOderNull(z.hinweis, `${p}.hinweis`),
    };
  });
  return {
    kopf: {
      datum: datum(kopf.datum, 'kopf.datum'),
      termin: textOderNull(kopf.termin, 'kopf.termin', 200),
      rolle: rolle(kopf.rolle, 'kopf.rolle'),
      person: textOderNull(kopf.person, 'kopf.person', 80),
    },
    zeilen,
    seitenhinweis: textOderNull(e.seitenhinweis, 'seitenhinweis'),
  };
}

export function speichereVorschlag(k: Kontext, id: number, ergebnis: unknown): ScanInfo {
  abgeholt(k, id);
  let e: Ergebnis;
  try {
    e = pruefeErgebnis(k, ergebnis);
  } catch (err) {
    if (err instanceof SyntaxError) throw new Fehler(400, 'Ergebnis ist kein gültiges JSON');
    throw err;
  }
  k.db
    .prepare("UPDATE scans SET status = 'vorschlag', ergebnis = ?, erkannt_at = ?, gesperrt_bis = NULL, hinweis = NULL WHERE id = ?")
    .run(enc(k, 'ergebnis', JSON.stringify(e)), jetzt(), id);
  return zuInfo(k, row(k, id));
}

export function meldeFehler(k: Kontext, id: number, grund: unknown): ScanInfo {
  abgeholt(k, id);
  const text = typeof grund === 'string' && grund.trim() ? grund.trim().slice(0, 300) : 'Nicht lesbar';
  ersatzVorschlag(k, id, text);
  return zuInfo(k, row(k, id));
}

/**
 * Immer eine Aufgabe (Vorgabe 13.12.2026): Kann der Leser eine Seite nicht lesen, entsteht statt eines
 * Fehlers ein Vorschlag mit einer Aufgabe „Notizbuchseite nachlesen“. Übernommen wird erst nach Prüfung.
 */
function ersatzVorschlag(k: Kontext, id: number, grund: string): void {
  const r = row(k, id);
  const tag = berlin(new Date(r.created_at)).tag;
  const [j, m, t] = tag.split('-');
  const e: Ergebnis = {
    kopf: { datum: null, termin: null, rolle: null, person: null },
    zeilen: [
      {
        roh: '',
        abschnitt: null,
        markierung: 'keine',
        farbe: 'andere',
        art: 'neu',
        aufgabe_id: null,
        felder: { titel: `Notizbuchseite nachlesen (Scan vom ${t}.${m}.${j}, nicht lesbar)`, rolle: null, person: null, wartet_auf: null, faellig: null, prio: 0, tags: [] },
        unterpunkte: [],
        sicherheit: 0,
        hinweis: grund,
      },
    ],
    seitenhinweis: `Nicht lesbar: ${grund}`,
  };
  k.db
    .prepare("UPDATE scans SET status = 'vorschlag', ergebnis = ?, erkannt_at = ?, gesperrt_bis = NULL, hinweis = ? WHERE id = ?")
    .run(enc(k, 'ergebnis', JSON.stringify(e)), jetzt(), enc(k, 'hinweis', grund), id);
}
