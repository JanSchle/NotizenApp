// Gemeinsamer Aufgabenfilter für Kanban, Kalender, Dashboards, Statistik und MCP.
// Gespeicherte Filter (Dashboards) enthalten nur relative Zeiträume, damit sie jeden Tag stimmen.

import type { Aufgabe, Art, Person, RollenDef, Status } from './types.ts';
import { plusTage, wochenStart } from './dates.ts';
import { blockiertDurch } from './struktur.ts';

/** Relative Fälligkeit. `woche` = bis Sonntag dieser Woche, `naechste7`/`naechste30` = ab heute. */
export type FaelligBereich = 'ueberfaellig' | 'heute' | 'woche' | 'naechste7' | 'naechste30' | 'ohne' | 'mit';

export interface AufgabenFilter {
  rollen?: string[]; // Rollen-Codes; leer/fehlend = alle
  personen?: number[]; // trifft, wenn eine davon in personen steht oder wartet_auf_id ist
  status?: Status[]; // leer/fehlend = offen und wartet
  arten?: Art[];
  prio?: (0 | 1 | 2)[];
  tags?: string[]; // trifft, wenn einer der Tags vorkommt
  faellig?: FaelligBereich | null;
  /** Nur bei erledigt/verworfen: abgeschlossen in den letzten N Tagen. */
  erledigtTage?: number | null;
  nurBlockiert?: boolean;
  nurDelegiert?: boolean; // status wartet
  /** alle (Standard), ohne = Unteraufgaben ausblenden, nur = nur Unteraufgaben */
  unteraufgaben?: 'alle' | 'ohne' | 'nur';
  /** Freitext in Titel und Notiz (verdeckte Aufgaben werden dabei nie getroffen). */
  suche?: string;
}

export const STANDARD_STATUS: Status[] = ['offen', 'wartet'];

/** Sonntag der Woche von `iso` (Woche beginnt Montag). */
export function wochenEnde(iso: string): string {
  return plusTage(wochenStart(iso), 6);
}

export function trifftFaellig(a: Pick<Aufgabe, 'faellig'>, bereich: FaelligBereich, heute: string): boolean {
  const f = a.faellig;
  switch (bereich) {
    case 'ohne':
      return !f;
    case 'mit':
      return !!f;
    case 'ueberfaellig':
      return !!f && f < heute;
    case 'heute':
      return !!f && f <= heute;
    case 'woche':
      return !!f && f <= wochenEnde(heute);
    case 'naechste7':
      return !!f && f <= plusTage(heute, 7);
    case 'naechste30':
      return !!f && f <= plusTage(heute, 30);
  }
}

/** Wendet den Filter an. `alle` dient zum Erkennen blockierter Aufgaben (Voraussetzungen). */
export function filtere<T extends Aufgabe>(aufgaben: T[], f: AufgabenFilter, heute: string, alle: Aufgabe[] = aufgaben): T[] {
  const status = f.status?.length ? f.status : STANDARD_STATUS;
  const nachId = new Map(alle.map((x) => [x.id, x]));
  const suche = f.suche?.trim().toLowerCase();
  const seit = f.erledigtTage ? plusTage(heute, -f.erledigtTage) : null;
  return aufgaben.filter((a) => {
    if (!status.includes(a.status)) return false;
    if (f.rollen?.length && !f.rollen.includes(a.rolle)) return false;
    if (f.personen?.length && !f.personen.some((p) => a.personen.includes(p) || a.wartet_auf_id === p)) return false;
    if (f.arten?.length && !f.arten.includes(a.art)) return false;
    if (f.prio?.length && !f.prio.includes(a.prio)) return false;
    if (f.tags?.length && !f.tags.some((t) => a.tags.includes(t))) return false;
    if (f.faellig && !trifftFaellig(a, f.faellig, heute)) return false;
    if (seit && (a.status === 'erledigt' || a.status === 'verworfen') && (a.erledigt_at ?? '').slice(0, 10) < seit) return false;
    if (f.nurDelegiert && a.status !== 'wartet') return false;
    if (f.nurBlockiert && blockiertDurch(a, nachId).length === 0) return false;
    if (f.unteraufgaben === 'ohne' && a.parent_id != null) return false;
    if (f.unteraufgaben === 'nur' && a.parent_id == null) return false;
    if (suche) {
      if (a.verdeckt) return false;
      if (!`${a.titel} ${a.notiz}`.toLowerCase().includes(suche)) return false;
    }
    return true;
  });
}

// ---------- Gruppieren (Balken, Kanban-Spalten nach Wert) ----------

export type GruppierNach = 'rolle' | 'person' | 'status' | 'prio' | 'tag';

export interface Gruppe {
  schluessel: string; // z. B. "K", "12", "offen", "2", "audit", "ohne"
  label: string;
  ids: number[];
}

export const STATUS_LABEL: Record<Status, string> = { offen: 'Offen', wartet: 'Wartet auf', erledigt: 'Erledigt', verworfen: 'Verworfen' };
export const PRIO_LABEL: Record<0 | 1 | 2, string> = { 0: 'normal', 1: 'hoch', 2: 'sehr hoch' };

/**
 * Gruppiert Aufgaben. Person gruppiert nach Hauptperson (person_id), Tag nach jedem Tag
 * (eine Aufgabe mit zwei Tags zählt in beiden). Reihenfolge: Rollen wie eingestellt,
 * Status und Priorität fest, Personen und Tags nach Anzahl absteigend; „ohne“ zuletzt.
 */
export function gruppiere(
  aufgaben: Aufgabe[],
  nach: GruppierNach,
  kontext: { rollen: RollenDef[]; personen: Pick<Person, 'id' | 'name'>[] },
): Gruppe[] {
  const m = new Map<string, Gruppe>();
  const rein = (k: string, label: string, id: number) => {
    const g = m.get(k) ?? { schluessel: k, label, ids: [] };
    g.ids.push(id);
    m.set(k, g);
  };
  for (const a of aufgaben) {
    switch (nach) {
      case 'rolle':
        rein(a.rolle, kontext.rollen.find((r) => r.code === a.rolle)?.kurz ?? a.rolle, a.id);
        break;
      case 'person':
        if (a.person_id == null) rein('ohne', 'Ohne Person', a.id);
        else rein(String(a.person_id), kontext.personen.find((p) => p.id === a.person_id)?.name ?? `Person ${a.person_id}`, a.id);
        break;
      case 'status':
        rein(a.status, STATUS_LABEL[a.status], a.id);
        break;
      case 'prio':
        rein(String(a.prio), PRIO_LABEL[a.prio], a.id);
        break;
      case 'tag':
        if (!a.tags.length) rein('ohne', 'Ohne Tag', a.id);
        for (const t of a.tags) rein(t, `#${t}`, a.id);
        break;
    }
  }
  const gruppen = [...m.values()];
  const ohneZuletzt = (x: Gruppe, y: Gruppe) => Number(x.schluessel === 'ohne') - Number(y.schluessel === 'ohne');
  if (nach === 'rolle') {
    const pos = (k: string) => {
      const i = kontext.rollen.findIndex((r) => r.code === k);
      return i < 0 ? 99 : i;
    };
    return gruppen.sort((x, y) => pos(x.schluessel) - pos(y.schluessel));
  }
  if (nach === 'status') {
    const o: Status[] = ['offen', 'wartet', 'erledigt', 'verworfen'];
    return gruppen.sort((x, y) => o.indexOf(x.schluessel as Status) - o.indexOf(y.schluessel as Status));
  }
  if (nach === 'prio') return gruppen.sort((x, y) => Number(y.schluessel) - Number(x.schluessel));
  return gruppen.sort((x, y) => ohneZuletzt(x, y) || y.ids.length - x.ids.length || x.label.localeCompare(y.label, 'de'));
}

// ---------- Kanban: Status-Fluss ----------

export type FlussSpalte = 'eingang' | 'woche' | 'heute' | 'wartet' | 'erledigt';

export const FLUSS_SPALTEN: { id: FlussSpalte; label: string }[] = [
  { id: 'eingang', label: 'Eingang' },
  { id: 'woche', label: 'Diese Woche' },
  { id: 'heute', label: 'Heute' },
  { id: 'wartet', label: 'Wartet auf' },
  { id: 'erledigt', label: 'Erledigt' },
];

/** Tage, die die Spalte „Erledigt“ zurückreicht. */
export const ERLEDIGT_TAGE = 14;

/**
 * Spalte im Status-Fluss, oder null (verworfen bzw. zu lange erledigt).
 * Heute = fällig heute/überfällig oder Top 3 von heute; Diese Woche = fällig bis Sonntag.
 */
export function flussSpalte(a: Pick<Aufgabe, 'status' | 'faellig' | 'fokus' | 'erledigt_at'>, heute: string): FlussSpalte | null {
  if (a.status === 'verworfen') return null;
  if (a.status === 'erledigt') return (a.erledigt_at ?? '').slice(0, 10) >= plusTage(heute, -ERLEDIGT_TAGE) ? 'erledigt' : null;
  if (a.status === 'wartet') return 'wartet';
  if (a.fokus === heute || (a.faellig && a.faellig <= heute)) return 'heute';
  if (a.faellig && a.faellig <= wochenEnde(heute)) return 'woche';
  return 'eingang';
}

// ---------- Prüfung gespeicherter Filter (Server, Import) ----------

const FAELLIG: FaelligBereich[] = ['ueberfaellig', 'heute', 'woche', 'naechste7', 'naechste30', 'ohne', 'mit'];
const STATUS: Status[] = ['offen', 'wartet', 'erledigt', 'verworfen'];

/** Prüft und bereinigt einen Filter aus fremder Quelle. Wirft bei falschen Typen einen Fehler mit deutscher Meldung. */
export function pruefeFilter(x: unknown): AufgabenFilter {
  if (x == null) return {};
  if (typeof x !== 'object' || Array.isArray(x)) throw new Error('Filter: Objekt erwartet');
  const o = x as Record<string, unknown>;
  const f: AufgabenFilter = {};
  const liste = <T>(k: string, ok: (v: unknown) => v is T, max = 50): T[] | undefined => {
    const v = o[k];
    if (v == null) return undefined;
    if (!Array.isArray(v) || v.length > max || !v.every(ok)) throw new Error(`Filter: ${k} ungültig`);
    return v;
  };
  f.rollen = liste('rollen', (v): v is string => typeof v === 'string' && /^[A-Z]$/.test(v));
  f.personen = liste('personen', (v): v is number => Number.isInteger(v) && (v as number) > 0, 100);
  f.status = liste('status', (v): v is Status => STATUS.includes(v as Status));
  f.arten = liste('arten', (v): v is Art => v === 'aufgabe' || v === 'thema');
  f.prio = liste('prio', (v): v is 0 | 1 | 2 => v === 0 || v === 1 || v === 2);
  f.tags = liste('tags', (v): v is string => typeof v === 'string' && v.length > 0 && v.length <= 40);
  if (o.faellig != null) {
    if (!FAELLIG.includes(o.faellig as FaelligBereich)) throw new Error('Filter: faellig ungültig');
    f.faellig = o.faellig as FaelligBereich;
  }
  if (o.erledigtTage != null) {
    if (!Number.isInteger(o.erledigtTage) || (o.erledigtTage as number) < 1 || (o.erledigtTage as number) > 3660) throw new Error('Filter: erledigtTage ungültig');
    f.erledigtTage = o.erledigtTage as number;
  }
  if (o.nurBlockiert != null) f.nurBlockiert = o.nurBlockiert === true;
  if (o.nurDelegiert != null) f.nurDelegiert = o.nurDelegiert === true;
  if (o.unteraufgaben != null) {
    if (!['alle', 'ohne', 'nur'].includes(o.unteraufgaben as string)) throw new Error('Filter: unteraufgaben ungültig');
    f.unteraufgaben = o.unteraufgaben as 'alle' | 'ohne' | 'nur';
  }
  if (o.suche != null) {
    if (typeof o.suche !== 'string' || o.suche.length > 200) throw new Error('Filter: suche ungültig');
    f.suche = o.suche;
  }
  for (const k of Object.keys(f) as (keyof AufgabenFilter)[]) if (f[k] === undefined) delete f[k];
  return f;
}
