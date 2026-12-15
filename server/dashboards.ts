// Dashboards je Benutzer (verschlüsselte Einstellung „dashboards“), Vorlagen für neue Konten,
// Wochenstatistik und Kalender für REST und MCP. Die Rechenlogik liegt in shared/dashboard.ts.

import type { DB } from './db.ts';
import type { Aufgabe } from '../shared/types.ts';
import { heute } from '../shared/dates.ts';
import { pruefeFilter, type AufgabenFilter, type GruppierNach } from '../shared/filter.ts';
import {
  alsVorlage,
  ausVorlage,
  kalenderEintraege,
  MAX_DASHBOARDS,
  MAX_STATISTIK_WOCHEN,
  pruefeDashboards,
  pruefeZeitraum,
  statistik,
  VORLAGEN,
  type Dashboard,
  type DashboardVorlage,
  type KalenderEintrag,
  type WochenWert,
} from '../shared/dashboard.ts';
import { entschluessele, verschluessele } from './crypto.ts';
import * as repo from './repo.ts';
import { Fehler, type Kontext } from './repo.ts';

export const DASHBOARDS_KEY = 'dashboards';

/** Wandelt Prüffehler aus shared/ in HTTP-400 um. */
function geprueft<T>(fn: () => T): T {
  try {
    return fn();
  } catch (err) {
    if (err instanceof Fehler) throw err;
    throw new Fehler(400, (err as Error).message);
  }
}

// ---------- Dashboards je Benutzer ----------

export function leseDashboards(k: Kontext): Dashboard[] {
  const roh = repo.einstellung(k, DASHBOARDS_KEY);
  if (!roh) return [];
  try {
    return pruefeDashboards(JSON.parse(roh));
  } catch {
    return []; // beschädigt gespeichert: lieber leer als Fehler auf jeder Seite
  }
}

/** Ersetzt die ganze Liste (geprüft) und liefert sie normalisiert zurück. */
export function speichereDashboards(k: Kontext, roh: unknown): Dashboard[] {
  const liste = geprueft(() => pruefeDashboards(roh));
  repo.setzeEinstellung(k, DASHBOARDS_KEY, liste.length ? JSON.stringify(liste) : null);
  return liste;
}

// ---------- Vorlagen (global, vom Admin verwaltet) ----------
// Gespeichert in settings mit user_id 0, verschlüsselt mit dem Hauptschlüssel (eigene AAD), weil
// Namen und Tags in den Filtern etwas über die Arbeit des Admins verraten können.

const VORLAGEN_KEY = 'dashboard_vorlagen';
const AAD = 'settings.dashboard_vorlagen:0';

export interface VorlagenEinstellung {
  /** Ids der Vorlagen, die neue Konten bekommen */
  neu: string[];
  /** Vom Admin freigegebene eigene Dashboards (nur Aufbau, ohne Personen-Ids) */
  eigene: DashboardVorlage[];
}

const STANDARD: VorlagenEinstellung = { neu: ['wochenstart'], eigene: [] };

export function leseVorlagenEinstellung(db: DB, haupt: Buffer): VorlagenEinstellung {
  const r = db.prepare('SELECT value FROM settings WHERE user_id = 0 AND key = ?').get(VORLAGEN_KEY) as { value: string } | undefined;
  if (!r) return { ...STANDARD };
  try {
    const o = JSON.parse(entschluessele(haupt, r.value, AAD)) as VorlagenEinstellung;
    const eigene = Array.isArray(o.eigene) ? o.eigene.filter((v) => v && typeof v.id === 'string' && Array.isArray(v.bausteine)) : [];
    const ids = new Set([...VORLAGEN, ...eigene].map((v) => v.id));
    return { neu: Array.isArray(o.neu) ? o.neu.filter((x) => ids.has(x)) : STANDARD.neu, eigene };
  } catch {
    return { ...STANDARD };
  }
}

function schreibeVorlagenEinstellung(db: DB, haupt: Buffer, e: VorlagenEinstellung): void {
  db.prepare('INSERT INTO settings(user_id, key, value) VALUES (0, ?, ?) ON CONFLICT(user_id, key) DO UPDATE SET value = excluded.value').run(
    VORLAGEN_KEY,
    verschluessele(haupt, JSON.stringify(e), AAD),
  );
}

/** Mitgelieferte und vom Admin freigegebene Vorlagen. */
export function verfuegbareVorlagen(db: DB, haupt: Buffer): DashboardVorlage[] {
  return [...VORLAGEN, ...leseVorlagenEinstellung(db, haupt).eigene];
}

export function setzeVorlagenAuswahl(db: DB, haupt: Buffer, neu: unknown): VorlagenEinstellung {
  const e = leseVorlagenEinstellung(db, haupt);
  const ids = new Set(verfuegbareVorlagen(db, haupt).map((v) => v.id));
  if (!Array.isArray(neu) || neu.some((x) => typeof x !== 'string' || !ids.has(x))) throw new Fehler(400, 'neu: Liste bekannter Vorlagen-Ids');
  if (neu.length > MAX_DASHBOARDS) throw new Fehler(400, `Höchstens ${MAX_DASHBOARDS} Vorlagen`);
  const neuE = { ...e, neu: [...new Set(neu as string[])] };
  schreibeVorlagenEinstellung(db, haupt, neuE);
  return neuE;
}

/** Gibt ein eigenes Dashboard des Admins als Vorlage frei (ersetzt eine frühere Freigabe desselben Dashboards). */
export function gibAlsVorlageFrei(db: DB, haupt: Buffer, k: Kontext, dashboardId: unknown): DashboardVorlage {
  const d = leseDashboards(k).find((x) => x.id === dashboardId);
  if (!d) throw new Fehler(404, 'Dashboard nicht gefunden');
  const v = alsVorlage(d);
  const e = leseVorlagenEinstellung(db, haupt);
  const eigene = [...e.eigene.filter((x) => x.id !== v.id), v];
  if (eigene.length > MAX_DASHBOARDS) throw new Fehler(400, `Höchstens ${MAX_DASHBOARDS} eigene Vorlagen`);
  schreibeVorlagenEinstellung(db, haupt, { ...e, eigene });
  return v;
}

export function entferneVorlage(db: DB, haupt: Buffer, id: string): VorlagenEinstellung {
  const e = leseVorlagenEinstellung(db, haupt);
  if (!e.eigene.some((v) => v.id === id)) throw new Fehler(404, 'Nur freigegebene eigene Vorlagen lassen sich entfernen');
  const neu = { neu: e.neu.filter((x) => x !== id), eigene: e.eigene.filter((v) => v.id !== id) };
  schreibeVorlagenEinstellung(db, haupt, neu);
  return neu;
}

/** Dashboards, die ein neues Konto bekommt (in der gewählten Reihenfolge). */
export function dashboardsFuerNeuesKonto(db: DB, haupt: Buffer): Dashboard[] {
  const e = leseVorlagenEinstellung(db, haupt);
  const alle = [...VORLAGEN, ...e.eigene];
  const aus: Dashboard[] = [];
  for (const id of e.neu) {
    const v = alle.find((x) => x.id === id);
    if (v) aus.push(ausVorlage(v, aus.map((d) => d.id)));
  }
  return aus;
}

export function findeVorlage(vorlagen: DashboardVorlage[], wert: string): DashboardVorlage | undefined {
  const w = wert.trim().toLowerCase();
  return vorlagen.find((v) => v.id === wert) ?? vorlagen.find((v) => v.name.toLowerCase() === w);
}

// ---------- Statistik und Kalender ----------

const GRUPPIER: GruppierNach[] = ['rolle', 'person', 'status', 'prio', 'tag'];

/** Filter aus einem Query-Parameter (JSON). */
export function filterAusText(roh: string | null): AufgabenFilter {
  if (!roh) return {};
  let x: unknown;
  try {
    x = JSON.parse(roh);
  } catch {
    throw new Fehler(400, 'filter: ungültiges JSON');
  }
  return geprueft(() => pruefeFilter(x));
}

/** Alle Aufgaben des Benutzers, auch älteres Erledigtes (über die 21 Tage von /api/daten hinaus). */
const alleAufgaben = (k: Kontext): Aufgabe[] => repo.listeAufgaben(k, { status: 'alle' });

export function wochenStatistik(k: Kontext, opt: { wochen?: number; filter?: AufgabenFilter; nach?: string | null }, tag = heute()): { wochen: WochenWert[]; nach: GruppierNach | null } {
  const wochen = opt.wochen ?? 8;
  if (!Number.isInteger(wochen) || wochen < 1 || wochen > MAX_STATISTIK_WOCHEN) throw new Fehler(400, `wochen: 1 bis ${MAX_STATISTIK_WOCHEN}`);
  const nach = opt.nach || null;
  if (nach && !GRUPPIER.includes(nach as GruppierNach)) throw new Fehler(400, `nach: eines von ${GRUPPIER.join(', ')}`);
  const aufgaben = alleAufgaben(k);
  const werte = statistik(aufgaben, opt.filter ?? {}, wochen, tag, { rollen: repo.rollen(k), personen: repo.listePersonen(k), alle: aufgaben }, (nach as GruppierNach) ?? undefined);
  return { wochen: werte, nach: nach as GruppierNach | null };
}

export function kalender(k: Kontext, von: unknown, bis: unknown): KalenderEintrag[] {
  const z = geprueft(() => pruefeZeitraum(von, bis));
  return kalenderEintraege(alleAufgaben(k), z.von, z.bis);
}
