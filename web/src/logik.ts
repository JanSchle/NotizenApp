// Auswahl und Sortierung liegen in shared/, damit der MCP-Server dieselbe Logik nutzt.
export * from '../../shared/logik.ts';

import type { Aufgabe } from '../../shared/types.ts';
import { abgeschlossen, blockiertDurch } from '../../shared/struktur.ts';

// ---------- Beziehungen zwischen Aufgaben (nur Oberfläche) ----------

export interface Index {
  nachId: Map<number, Aufgabe>;
  /** Direkte Unteraufgaben je Eltern-Id */
  kinder: Map<number, Aufgabe[]>;
  /** Aufgaben, die von der Id abhängen (Gegenrichtung von haengt_von) */
  gebrauchtVon: Map<number, Aufgabe[]>;
}

const cache = new WeakMap<Aufgabe[], Index>();

/** Nachschlage-Tabellen für eine Aufgabenliste; je Liste (Identität) nur einmal berechnet. */
export function index(alle: Aufgabe[]): Index {
  const da = cache.get(alle);
  if (da) return da;
  const nachId = new Map<number, Aufgabe>();
  const kinder = new Map<number, Aufgabe[]>();
  const gebrauchtVon = new Map<number, Aufgabe[]>();
  for (const a of alle) nachId.set(a.id, a);
  for (const a of alle) {
    if (a.parent_id != null) kinder.set(a.parent_id, [...(kinder.get(a.parent_id) ?? []), a]);
    for (const v of a.haengt_von ?? []) gebrauchtVon.set(v, [...(gebrauchtVon.get(v) ?? []), a]);
  }
  const i = { nachId, kinder, gebrauchtVon };
  cache.set(alle, i);
  return i;
}

/** Offene Voraussetzungen einer aktiven Aufgabe (leer, wenn nicht blockiert oder selbst abgeschlossen). */
export function blockierer(a: Aufgabe, idx: Index): Aufgabe[] {
  if (abgeschlossen(a.status) || !a.haengt_von?.length) return [];
  return blockiertDurch(a, idx.nachId).map((id) => idx.nachId.get(id)!);
}

/** Fortschritt der direkten Unteraufgaben, null ohne Unteraufgaben. Verworfene zählen nicht mit. */
export function fortschritt(id: number, idx: Index): { erledigt: number; gesamt: number } | null {
  const k = (idx.kinder.get(id) ?? []).filter((x) => x.status !== 'verworfen');
  if (!k.length) return null;
  return { erledigt: k.filter((x) => x.status === 'erledigt').length, gesamt: k.length };
}

/** Alle Unteraufgaben in allen Ebenen (Eltern vor Kindern). */
export function nachkommen(id: number, idx: Index): Aufgabe[] {
  const aus: Aufgabe[] = [];
  const gesehen = new Set<number>([id]);
  const stapel = [...(idx.kinder.get(id) ?? [])];
  while (stapel.length) {
    const x = stapel.shift()!;
    if (gesehen.has(x.id)) continue;
    gesehen.add(x.id);
    aus.push(x);
    stapel.push(...(idx.kinder.get(x.id) ?? []));
  }
  return aus;
}

/** Blockierte Aufgaben nach hinten, sonst bleibt die Reihenfolge erhalten. */
export function blockierteNachHinten(liste: Aufgabe[], alle: Aufgabe[]): Aufgabe[] {
  const idx = index(alle);
  const frei = liste.filter((a) => !blockierer(a, idx).length);
  return frei.length === liste.length ? liste : [...frei, ...liste.filter((a) => blockierer(a, idx).length)];
}

/** Personen einer Aufgabe; ältere Stände ohne `personen` fallen auf person_id zurück. */
export function personenVon(a: Pick<Aufgabe, 'personen' | 'person_id'>): number[] {
  return a.personen?.length ? a.personen : a.person_id != null ? [a.person_id] : [];
}

/** Betrifft die Aufgabe die Person (Haupt- oder weitere Person)? */
export function betrifftPerson(a: Pick<Aufgabe, 'personen' | 'person_id'>, personId: number): boolean {
  return personenVon(a).includes(personId);
}
