// Dashboards: Typen, Prüfung, Auswertung, Wochenstatistik, Kalendereinträge und mitgelieferte Vorlagen.
// Browser, REST-Server und MCP rechnen mit denselben Funktionen, damit überall dieselben Zahlen stehen.
// Ein Dashboard besteht nur aus Filtern und Layout, nie aus Aufgabeninhalten.

import type { Aufgabe, Person, RollenDef, Status } from './types.ts';
import { filtere, FLUSS_SPALTEN, flussSpalte, gruppiere, PRIO_LABEL, pruefeFilter, type AufgabenFilter, type Gruppe, type GruppierNach } from './filter.ts';
import { isoTag, kalenderwoche, plusTage, tageZwischen, wochenStart } from './dates.ts';
import { blockiertDurch } from './struktur.ts';
import { datumVon } from './logik.ts';

export const MAX_DASHBOARDS = 20;
export const MAX_BAUSTEINE = 24;
export const MAX_LISTE = 50;
/** Längster Zeitraum für Kalenderabfragen (REST und MCP), in Tagen einschließlich. */
export const MAX_KALENDER_TAGE = 92;
export const MAX_STATISTIK_WOCHEN = 104;

// ---------- Typen ----------

export type BausteinArt = 'kennzahl' | 'balken' | 'verlauf' | 'anteil' | 'liste' | 'kanban' | 'kalender';
export type Groesse = 'viertel' | 'halb' | 'voll';
/** Feste Vergleiche für den Ring (Anteil). */
export type Vergleich = 'delegiert' | 'ueberfaellig' | 'blockiert' | 'art';
export type ListenSortierung = 'faellig' | 'prio' | 'neu' | 'erledigt';
export type SpaltenNach = 'fluss' | 'rolle' | 'person' | 'prio';
export type Messgroesse = 'erledigt' | 'neu';

export interface BausteinOptionen {
  /** Kennzahl: ab dieser Anzahl rot */
  schwelle?: number | null;
  /** Balken, Anteil: gruppiert nach */
  nach?: GruppierNach;
  /** Anteil: fester Vergleich statt Gruppierung */
  vergleich?: Vergleich;
  /** Verlauf */
  messgroesse?: Messgroesse;
  wochen?: 8 | 12 | 26;
  darstellung?: 'linie' | 'flaeche';
  /** Liste */
  sortierung?: ListenSortierung;
  max?: number;
  /** Mini-Kanban */
  spaltenNach?: SpaltenNach;
  /** Mini-Kalender */
  tage?: 7 | 14;
}

export interface Baustein {
  id: string;
  art: BausteinArt;
  titel: string;
  filter: AufgabenFilter;
  groesse: Groesse;
  optionen: BausteinOptionen;
}

export interface Dashboard {
  id: string;
  name: string;
  /** Startseite der App (höchstens ein Dashboard) */
  start: boolean;
  bausteine: Baustein[];
}

export interface DashboardVorlage {
  id: string;
  name: string;
  beschreibung: string;
  herkunft: 'mitgeliefert' | 'admin';
  bausteine: Omit<Baustein, 'id'>[];
}

export const BAUSTEIN_ARTEN: { id: BausteinArt; label: string; beschreibung: string }[] = [
  { id: 'kennzahl', label: 'Kennzahl', beschreibung: 'Anzahl, optional rot ab einer Schwelle' },
  { id: 'balken', label: 'Balken', beschreibung: 'gruppiert nach Rolle, Person, Status, Priorität oder Tag' },
  { id: 'verlauf', label: 'Verlauf', beschreibung: 'erledigt bzw. neu pro Woche' },
  { id: 'anteil', label: 'Anteil', beschreibung: 'Ring, z. B. delegiert gegen selbst' },
  { id: 'liste', label: 'Liste', beschreibung: 'sortiert, höchstens N Einträge' },
  { id: 'kanban', label: 'Mini-Kanban', beschreibung: 'Spalten wie im Kanban' },
  { id: 'kalender', label: 'Mini-Kalender', beschreibung: 'die nächsten 7 oder 14 Tage' },
];

export const GROESSEN: { id: Groesse; label: string }[] = [
  { id: 'viertel', label: 'Viertel' },
  { id: 'halb', label: 'Halb' },
  { id: 'voll', label: 'Voll' },
];

export const GRUPPIER_LABEL: Record<GruppierNach, string> = { rolle: 'Rolle', person: 'Person', status: 'Status', prio: 'Priorität', tag: 'Tag' };

export const VERGLEICHE: Record<Vergleich, { label: string; ja: string; nein: string }> = {
  delegiert: { label: 'Delegiert gegen selbst', ja: 'Delegiert', nein: 'Selbst' },
  ueberfaellig: { label: 'Überfällig gegen rechtzeitig', ja: 'Überfällig', nein: 'Rechtzeitig' },
  blockiert: { label: 'Blockiert gegen frei', ja: 'Blockiert', nein: 'Frei' },
  art: { label: 'Gesprächsthemen gegen Aufgaben', ja: 'Themen', nein: 'Aufgaben' },
};

export const SORTIERUNG_LABEL: Record<ListenSortierung, string> = {
  faellig: 'Fälligkeit',
  prio: 'Priorität',
  neu: 'Neueste zuerst',
  erledigt: 'Zuletzt erledigt',
};

export const SPALTEN_LABEL: Record<SpaltenNach, string> = { fluss: 'Status-Fluss', rolle: 'Rolle', person: 'Person', prio: 'Priorität' };

const ARTEN = BAUSTEIN_ARTEN.map((a) => a.id);
const GRUPPIER: GruppierNach[] = ['rolle', 'person', 'status', 'prio', 'tag'];
const ALLE_STATUS: Status[] = ['offen', 'wartet', 'erledigt', 'verworfen'];

// ---------- Prüfung (Server, MCP, Import) ----------

const ID = /^[A-Za-z0-9][A-Za-z0-9_-]{0,39}$/;

function eins<T>(wert: unknown, erlaubt: readonly T[], feld: string, standard: T): T {
  if (wert === undefined || wert === null) return standard;
  if (!erlaubt.includes(wert as T)) throw new Error(`${feld} ungültig`);
  return wert as T;
}

/** Normalisiert die Optionen zur Art: fehlende bekommen den Standard, fremde Felder fallen weg. */
export function pruefeOptionen(art: BausteinArt, x: unknown): BausteinOptionen {
  if (x != null && (typeof x !== 'object' || Array.isArray(x))) throw new Error('optionen: Objekt erwartet');
  const o = (x ?? {}) as Record<string, unknown>;
  switch (art) {
    case 'kennzahl': {
      if (o.schwelle == null) return {};
      if (!Number.isInteger(o.schwelle) || (o.schwelle as number) < 0 || (o.schwelle as number) > 100000) throw new Error('schwelle: ganze Zahl ab 0');
      return { schwelle: o.schwelle as number };
    }
    case 'balken':
      return { nach: eins(o.nach, GRUPPIER, 'nach', 'rolle') };
    case 'verlauf':
      return {
        messgroesse: eins(o.messgroesse, ['erledigt', 'neu'] as const, 'messgroesse', 'erledigt'),
        wochen: eins(o.wochen, [8, 12, 26] as const, 'wochen', 8),
        darstellung: eins(o.darstellung, ['linie', 'flaeche'] as const, 'darstellung', 'flaeche'),
      };
    case 'anteil':
      if (o.nach != null && o.vergleich == null) return { nach: eins(o.nach, GRUPPIER, 'nach', 'rolle') };
      return { vergleich: eins(o.vergleich, Object.keys(VERGLEICHE) as Vergleich[], 'vergleich', 'delegiert') };
    case 'liste': {
      const max = o.max ?? 10;
      if (!Number.isInteger(max) || (max as number) < 1 || (max as number) > MAX_LISTE) throw new Error(`max: 1 bis ${MAX_LISTE}`);
      return { sortierung: eins(o.sortierung, Object.keys(SORTIERUNG_LABEL) as ListenSortierung[], 'sortierung', 'faellig'), max: max as number };
    }
    case 'kanban':
      return { spaltenNach: eins(o.spaltenNach, Object.keys(SPALTEN_LABEL) as SpaltenNach[], 'spaltenNach', 'fluss') };
    case 'kalender':
      return { tage: eins(o.tage, [7, 14] as const, 'tage', 7) };
  }
}

export function standardOptionen(art: BausteinArt): BausteinOptionen {
  return pruefeOptionen(art, {});
}

export function pruefeBaustein(x: unknown): Baustein {
  if (!x || typeof x !== 'object' || Array.isArray(x)) throw new Error('Baustein: Objekt erwartet');
  const o = x as Record<string, unknown>;
  if (typeof o.id !== 'string' || !ID.test(o.id)) throw new Error('Baustein: id ungültig');
  if (!ARTEN.includes(o.art as BausteinArt)) throw new Error(`Baustein: art eine von ${ARTEN.join(', ')}`);
  const art = o.art as BausteinArt;
  const titel = typeof o.titel === 'string' ? o.titel.trim().slice(0, 80) : '';
  if (!titel) throw new Error('Baustein: Titel fehlt');
  let filter: AufgabenFilter;
  let optionen: BausteinOptionen;
  try {
    filter = pruefeFilter(o.filter);
    optionen = pruefeOptionen(art, o.optionen);
  } catch (err) {
    throw new Error(`Baustein „${titel}“: ${(err as Error).message}`);
  }
  return { id: o.id, art, titel, filter, groesse: eins(o.groesse, ['viertel', 'halb', 'voll'] as const, 'groesse', 'halb'), optionen };
}

export function pruefeDashboard(x: unknown): Dashboard {
  if (!x || typeof x !== 'object' || Array.isArray(x)) throw new Error('Dashboard: Objekt erwartet');
  const o = x as Record<string, unknown>;
  if (typeof o.id !== 'string' || !ID.test(o.id)) throw new Error('Dashboard: id ungültig');
  const name = typeof o.name === 'string' ? o.name.trim().slice(0, 60) : '';
  if (!name) throw new Error('Dashboard: Name fehlt');
  const roh = o.bausteine ?? [];
  if (!Array.isArray(roh)) throw new Error(`Dashboard „${name}“: bausteine muss eine Liste sein`);
  if (roh.length > MAX_BAUSTEINE) throw new Error(`Dashboard „${name}“: höchstens ${MAX_BAUSTEINE} Bausteine`);
  const bausteine = roh.map(pruefeBaustein);
  if (new Set(bausteine.map((b) => b.id)).size !== bausteine.length) throw new Error(`Dashboard „${name}“: Baustein-id doppelt`);
  return { id: o.id, name, start: o.start === true, bausteine };
}

/** Prüft und normalisiert die Dashboards eines Benutzers. Wirft bei Fehlern mit deutscher Meldung. */
export function pruefeDashboards(x: unknown): Dashboard[] {
  if (!Array.isArray(x)) throw new Error('Dashboards: Liste erwartet');
  if (x.length > MAX_DASHBOARDS) throw new Error(`Höchstens ${MAX_DASHBOARDS} Dashboards`);
  const liste = x.map(pruefeDashboard);
  if (new Set(liste.map((d) => d.id)).size !== liste.length) throw new Error('Dashboard-id doppelt');
  if (liste.filter((d) => d.start).length > 1) throw new Error('Nur ein Dashboard kann die Startseite sein');
  return liste;
}

// ---------- Ids ----------

/** Kurze zufällige Id, die in `vorhanden` noch nicht vorkommt. */
export function neueId(praefix: string, vorhanden: Iterable<string> = []): string {
  const belegt = new Set(vorhanden);
  for (;;) {
    const id = `${praefix}${Math.random().toString(36).slice(2, 10)}`;
    if (!belegt.has(id) && ID.test(id)) return id;
  }
}

// ---------- Vorlagen ----------

const kz = (titel: string, filter: AufgabenFilter, schwelle?: number): Omit<Baustein, 'id'> => ({
  art: 'kennzahl',
  titel,
  filter,
  groesse: 'viertel',
  optionen: schwelle != null ? { schwelle } : {},
});

/** Mitgelieferte Vorlagen. Sie nennen keine Rollen-Buchstaben und keine Personen, damit sie in jedem Konto passen. */
export const VORLAGEN: DashboardVorlage[] = [
  {
    id: 'wochenstart',
    name: 'Wochenstart',
    beschreibung: 'Überblick für Montagmorgen: was drängt, was wartet, was diese Woche ansteht.',
    herkunft: 'mitgeliefert',
    bausteine: [
      kz('Überfällig', { faellig: 'ueberfaellig' }, 1),
      kz('Diese Woche fällig', { faellig: 'woche' }),
      kz('Wartet auf andere', { nurDelegiert: true }),
      kz('Blockiert', { nurBlockiert: true }, 3),
      { art: 'liste', titel: 'Fällig bis Sonntag', filter: { faellig: 'woche', status: ['offen'] }, groesse: 'halb', optionen: { sortierung: 'faellig', max: 8 } },
      { art: 'kalender', titel: 'Nächste 7 Tage', filter: {}, groesse: 'halb', optionen: { tage: 7 } },
      { art: 'balken', titel: 'Offen nach Rolle', filter: {}, groesse: 'halb', optionen: { nach: 'rolle' } },
      { art: 'verlauf', titel: 'Erledigt pro Woche', filter: {}, groesse: 'halb', optionen: { messgroesse: 'erledigt', wochen: 8, darstellung: 'flaeche' } },
    ],
  },
  {
    id: 'team',
    name: 'Team und Führung',
    beschreibung: 'Delegiertes, Gesprächsthemen und Aufgaben je Person.',
    herkunft: 'mitgeliefert',
    bausteine: [
      kz('Delegiert', { nurDelegiert: true }),
      kz('Offene Gesprächsthemen', { arten: ['thema'] }),
      { art: 'anteil', titel: 'Erledigt: delegiert gegen selbst (30 Tage)', filter: { status: ['erledigt'], erledigtTage: 30 }, groesse: 'halb', optionen: { vergleich: 'delegiert' } },
      { art: 'balken', titel: 'Offen nach Person', filter: {}, groesse: 'halb', optionen: { nach: 'person' } },
      { art: 'liste', titel: 'Wartet auf', filter: { nurDelegiert: true }, groesse: 'halb', optionen: { sortierung: 'faellig', max: 10 } },
      { art: 'kanban', titel: 'Kanban nach Person', filter: {}, groesse: 'voll', optionen: { spaltenNach: 'person' } },
    ],
  },
  {
    id: 'kennzahlen',
    name: 'Nur Kennzahlen',
    beschreibung: 'Acht Zahlen auf einen Blick, ohne Listen.',
    herkunft: 'mitgeliefert',
    bausteine: [
      kz('Offen gesamt', {}),
      kz('Heute fällig', { faellig: 'heute' }),
      kz('Überfällig', { faellig: 'ueberfaellig' }, 1),
      kz('Diese Woche', { faellig: 'woche' }),
      kz('Wartet auf', { nurDelegiert: true }),
      kz('Blockiert', { nurBlockiert: true }),
      kz('Sehr hohe Priorität', { prio: [2] }),
      kz('Erledigt (7 Tage)', { status: ['erledigt'], erledigtTage: 7 }),
    ],
  },
];

/** Entfernt Personen-Ids aus allen Filtern (sie gelten nur im eigenen Konto). */
export function ohnePersonen<T extends { filter: AufgabenFilter }>(bausteine: T[]): T[] {
  return bausteine.map((b) => {
    const { personen: _p, ...filter } = b.filter;
    return { ...b, filter };
  });
}

/** Macht aus einem eigenen Dashboard eine Vorlage: nur Aufbau, ohne Personen-Ids. */
export function alsVorlage(d: Dashboard): DashboardVorlage {
  return {
    id: `admin-${d.id}`.slice(0, 40),
    name: d.name,
    beschreibung: `${d.bausteine.length} Baustein${d.bausteine.length === 1 ? '' : 'e'}`,
    herkunft: 'admin',
    bausteine: ohnePersonen(d.bausteine).map(({ id: _id, ...rest }) => rest),
  };
}

/** Neues Dashboard aus einer Vorlage, mit frischen Ids. */
export function ausVorlage(v: DashboardVorlage, vorhandeneIds: Iterable<string> = [], name = v.name): Dashboard {
  const ids: string[] = [];
  return {
    id: neueId('d', vorhandeneIds),
    name: name.trim().slice(0, 60) || v.name,
    start: false,
    bausteine: ohnePersonen(v.bausteine).map((b) => {
      const id = neueId('b', ids);
      ids.push(id);
      return { ...b, id, filter: { ...b.filter }, optionen: { ...b.optionen } };
    }),
  };
}

// ---------- Auswertung ----------

export interface AuswertKontext {
  rollen: RollenDef[];
  personen: Pick<Person, 'id' | 'name'>[];
  /** Alle bekannten Aufgaben (für „blockiert“); Standard: die übergebene Liste */
  alle?: Aufgabe[];
}

export interface WochenWert {
  /** Montag der Woche */
  start: string;
  kw: number;
  erledigt: number;
  neu: number;
  gruppen?: { schluessel: string; label: string; erledigt: number; neu: number }[];
}

export type Ergebnis =
  | { typ: 'zahl'; wert: number; ids: number[]; ueberSchwelle: boolean }
  | { typ: 'gruppen'; gruppen: Gruppe[]; gesamt: number }
  | { typ: 'verlauf'; messgroesse: Messgroesse; wochen: WochenWert[]; gesamt: number }
  | { typ: 'liste'; ids: number[]; gesamt: number }
  | { typ: 'spalten'; spalten: Gruppe[]; gesamt: number }
  | { typ: 'termine'; eintraege: KalenderEintrag<number>[]; gesamt: number };

/** Sortiert für Listen-Bausteine. */
export function sortiereListe<T extends Aufgabe>(liste: T[], sortierung: ListenSortierung = 'faellig'): T[] {
  const f = (a: Aufgabe) => datumVon(a) ?? '9999';
  return [...liste].sort((a, b) => {
    switch (sortierung) {
      case 'prio':
        return b.prio - a.prio || f(a).localeCompare(f(b)) || a.id - b.id;
      case 'neu':
        return b.created_at.localeCompare(a.created_at) || b.id - a.id;
      case 'erledigt':
        return (b.erledigt_at ?? '').localeCompare(a.erledigt_at ?? '') || b.id - a.id;
      default:
        return f(a).localeCompare(f(b)) || b.prio - a.prio || a.id - b.id;
    }
  });
}

/** Lokaler Kalendertag eines Zeitstempels (ISO mit Uhrzeit) oder eines Datums. */
const tagVon = (iso: string | null): string | null => (iso ? (iso.length === 10 ? iso : isoTag(new Date(iso))) : null);

/**
 * Zahlen je Woche (Montag bis Sonntag), die laufende Woche zuletzt. „Erledigt“ zählt nach dem
 * Erledigt-Datum (Status erledigt), „neu“ nach dem Anlagedatum (Status laut Filter, sonst alle).
 * Mit `nach` zusätzlich je Gruppe. Liefert nur Zahlen und Gruppennamen, nie Titel.
 */
export function statistik(
  aufgaben: Aufgabe[],
  filter: AufgabenFilter,
  wochen: number,
  heute: string,
  kontext: AuswertKontext,
  nach?: GruppierNach,
): WochenWert[] {
  const n = Math.max(1, Math.min(MAX_STATISTIK_WOCHEN, Math.floor(wochen)));
  const erste = plusTage(wochenStart(heute), -7 * (n - 1));
  const woche = (iso: string | null): number => {
    const t = tagVon(iso);
    if (!t || t < erste) return -1;
    const i = Math.floor(tageZwischen(erste, t) / 7);
    return i < n ? i : -1;
  };
  const alle = kontext.alle ?? aufgaben;
  const erledigt = filtere(aufgaben, { ...filter, status: ['erledigt'], erledigtTage: null }, heute, alle);
  const neu = filtere(aufgaben, { ...filter, status: filter.status?.length ? filter.status : ALLE_STATUS, erledigtTage: null }, heute, alle);
  const werte: WochenWert[] = Array.from({ length: n }, (_, i) => {
    const start = plusTage(erste, 7 * i);
    return { start, kw: kalenderwoche(start), erledigt: 0, neu: 0 };
  });
  let gruppeVon: Map<number, string[]> | null = null;
  if (nach) {
    const gruppen = gruppiere([...new Map([...erledigt, ...neu].map((a) => [a.id, a])).values()], nach, kontext);
    gruppeVon = new Map();
    for (const g of gruppen) for (const id of g.ids) gruppeVon.set(id, [...(gruppeVon.get(id) ?? []), g.schluessel]);
    for (const w of werte) w.gruppen = gruppen.map((g) => ({ schluessel: g.schluessel, label: g.label, erledigt: 0, neu: 0 }));
  }
  const zaehle = (liste: Aufgabe[], feld: 'erledigt' | 'neu', zeit: (a: Aufgabe) => string | null) => {
    for (const a of liste) {
      const i = woche(zeit(a));
      if (i < 0) continue;
      werte[i][feld]++;
      for (const k of gruppeVon?.get(a.id) ?? []) {
        const g = werte[i].gruppen!.find((x) => x.schluessel === k);
        if (g) g[feld]++;
      }
    }
  };
  zaehle(erledigt, 'erledigt', (a) => a.erledigt_at);
  zaehle(neu, 'neu', (a) => a.created_at);
  return werte;
}

/** Filter, mit dem ein Baustein Aufgaben auswählt (Mini-Kanban im Status-Fluss zeigt auch Erledigtes). */
export function bausteinFilter(b: Pick<Baustein, 'art' | 'filter' | 'optionen'>): AufgabenFilter {
  if (b.art === 'kanban' && (b.optionen.spaltenNach ?? 'fluss') === 'fluss' && !b.filter.status?.length)
    return { ...b.filter, status: ['offen', 'wartet', 'erledigt'] };
  return b.filter;
}

/**
 * Rechnet einen Baustein aus. `aufgaben` sind die Aufgaben, über die gerechnet wird (im Browser die
 * geladenen, auf dem Server alle). Vertrauliche Aufgaben zählen mit; das Verdecken ist Sache der Anzeige.
 */
export function werteAus(b: Pick<Baustein, 'art' | 'filter' | 'optionen'>, aufgaben: Aufgabe[], kontext: AuswertKontext, heute: string): Ergebnis {
  const alle = kontext.alle ?? aufgaben;
  const o = b.optionen;
  if (b.art === 'verlauf') {
    const m = o.messgroesse ?? 'erledigt';
    const wochen = statistik(aufgaben, b.filter, o.wochen ?? 8, heute, kontext);
    return { typ: 'verlauf', messgroesse: m, wochen, gesamt: wochen.reduce((s, w) => s + w[m], 0) };
  }
  const treffer = filtere(aufgaben, bausteinFilter(b), heute, alle);
  switch (b.art) {
    case 'kennzahl':
      return { typ: 'zahl', wert: treffer.length, ids: treffer.map((a) => a.id), ueberSchwelle: o.schwelle != null && treffer.length >= o.schwelle };
    case 'balken':
      return { typ: 'gruppen', gruppen: gruppiere(treffer, o.nach ?? 'rolle', kontext), gesamt: treffer.length };
    case 'anteil': {
      if (!o.vergleich && o.nach) return { typ: 'gruppen', gruppen: gruppiere(treffer, o.nach, kontext), gesamt: treffer.length };
      const v = o.vergleich ?? 'delegiert';
      const nachId = new Map(alle.map((a) => [a.id, a]));
      const ja = (a: Aufgabe): boolean => {
        switch (v) {
          case 'delegiert':
            return a.wartet_auf_id != null;
          case 'ueberfaellig':
            return !!a.faellig && a.faellig < (tagVon(a.erledigt_at) ?? heute);
          case 'blockiert':
            return blockiertDurch(a, nachId).length > 0;
          case 'art':
            return a.art === 'thema';
        }
      };
      const L = VERGLEICHE[v];
      const gruppen: Gruppe[] = [
        { schluessel: 'ja', label: L.ja, ids: treffer.filter(ja).map((a) => a.id) },
        { schluessel: 'nein', label: L.nein, ids: treffer.filter((a) => !ja(a)).map((a) => a.id) },
      ];
      return { typ: 'gruppen', gruppen, gesamt: treffer.length };
    }
    case 'liste':
      return { typ: 'liste', ids: sortiereListe(treffer, o.sortierung).slice(0, o.max ?? 10).map((a) => a.id), gesamt: treffer.length };
    case 'kanban': {
      const nach = o.spaltenNach ?? 'fluss';
      if (nach === 'fluss') {
        const spalten: Gruppe[] = FLUSS_SPALTEN.map((s) => ({ schluessel: s.id, label: s.label, ids: [] }));
        for (const a of sortiereListe(treffer, 'faellig')) {
          const s = flussSpalte(a, heute);
          if (s) spalten.find((x) => x.schluessel === s)!.ids.push(a.id);
        }
        return { typ: 'spalten', spalten, gesamt: spalten.reduce((n, s) => n + s.ids.length, 0) };
      }
      let spalten = gruppiere(sortiereListe(treffer, 'faellig'), nach, kontext);
      if (nach === 'prio') {
        // alle drei Spalten zeigen, auch leere, normal links
        spalten = ([0, 1, 2] as const).map((p) => spalten.find((s) => s.schluessel === String(p)) ?? { schluessel: String(p), label: PRIO_LABEL[p], ids: [] });
      }
      return { typ: 'spalten', spalten, gesamt: treffer.length };
    }
    case 'kalender': {
      const tage = o.tage ?? 7;
      const eintraege = kalenderEintraege(treffer, heute, plusTage(heute, tage - 1)).map((e) => ({ ...e, aufgabe: e.aufgabe.id }));
      return { typ: 'termine', eintraege, gesamt: new Set(eintraege.map((e) => e.aufgabe)).size };
    }
  }
}

/** Anzahl der Aufgaben, auf die ein Baustein passt (Hinweis im Assistenten). */
export function passtAuf(b: Pick<Baustein, 'art' | 'filter' | 'optionen'>, aufgaben: Aufgabe[], kontext: AuswertKontext, heute: string): number {
  const e = werteAus(b, aufgaben, kontext, heute);
  return e.typ === 'zahl' ? e.wert : e.gesamt;
}

/** Ids der Aufgaben hinter einem Ergebnis (Drill-down auf den ganzen Baustein). */
export function idsVon(e: Ergebnis): number[] {
  switch (e.typ) {
    case 'zahl':
    case 'liste':
      return e.ids;
    case 'gruppen':
    case 'spalten':
      return [...new Set((e.typ === 'gruppen' ? e.gruppen : e.spalten).flatMap((g) => g.ids))];
    case 'termine':
      return [...new Set(e.eintraege.map((x) => x.aufgabe))];
    case 'verlauf':
      return [];
  }
}

// ---------- Kalender ----------

export type KalenderArt = 'faellig' | 'nachhaken' | 'termin';
export interface KalenderEintrag<T = Aufgabe> {
  datum: string;
  art: KalenderArt;
  aufgabe: T;
}

const ART_FOLGE: KalenderArt[] = ['faellig', 'nachhaken', 'termin'];

/**
 * Einträge im Zeitraum (einschließlich): Fälligkeit, Nachhaken bei Delegiertem und Datum aus „Aus Termin“.
 * Verworfenes fehlt, Erledigtes bleibt (die Anzeige streicht es durch).
 */
export function kalenderEintraege<T extends Pick<Aufgabe, 'id' | 'status' | 'faellig' | 'nachhaken' | 'termin_datum'>>(
  aufgaben: T[],
  von: string,
  bis: string,
): KalenderEintrag<T>[] {
  const im = (d: string | null): d is string => !!d && d >= von && d <= bis;
  const aus: KalenderEintrag<T>[] = [];
  for (const a of aufgaben) {
    if (a.status === 'verworfen') continue;
    if (im(a.faellig)) aus.push({ datum: a.faellig, art: 'faellig', aufgabe: a });
    if (a.status === 'wartet' && im(a.nachhaken)) aus.push({ datum: a.nachhaken, art: 'nachhaken', aufgabe: a });
    if (im(a.termin_datum)) aus.push({ datum: a.termin_datum, art: 'termin', aufgabe: a });
  }
  return aus.sort((x, y) => x.datum.localeCompare(y.datum) || ART_FOLGE.indexOf(x.art) - ART_FOLGE.indexOf(y.art) || x.aufgabe.id - y.aufgabe.id);
}

const DATUM = /^\d{4}-\d{2}-\d{2}$/;

/** Prüft einen Kalender-Zeitraum; wirft mit deutscher Meldung. */
export function pruefeZeitraum(von: unknown, bis: unknown): { von: string; bis: string } {
  if (typeof von !== 'string' || !DATUM.test(von) || typeof bis !== 'string' || !DATUM.test(bis)) throw new Error('von und bis als YYYY-MM-DD angeben');
  if (isoTag(new Date(`${von}T12:00:00`)) !== von || isoTag(new Date(`${bis}T12:00:00`)) !== bis) throw new Error('Ungültiges Datum');
  if (bis < von) throw new Error('bis liegt vor von');
  if (tageZwischen(von, bis) + 1 > MAX_KALENDER_TAGE) throw new Error(`Zeitraum höchstens ${MAX_KALENDER_TAGE} Tage`);
  return { von, bis };
}
