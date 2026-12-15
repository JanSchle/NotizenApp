// Beziehungen zwischen Aufgaben: Unteraufgaben (parent_id) und Abhängigkeiten (haengt_von).
// Gemeinsam für Server (Prüfung, MCP) und Oberfläche (Anzeige).

import type { Aufgabe, Status } from './types.ts';
import { MAX_TIEFE } from './types.ts';

type Knoten = Pick<Aufgabe, 'id' | 'status' | 'parent_id' | 'haengt_von'>;

/** Erledigt oder verworfen: blockiert nichts mehr. */
export function abgeschlossen(s: Status): boolean {
  return s === 'erledigt' || s === 'verworfen';
}

/** Ids der Aufgaben, die `a` noch blockieren (offen oder wartend). Unbekannte Ids zählen nicht. */
export function blockiertDurch(a: Pick<Aufgabe, 'haengt_von'>, nachId: Map<number, Pick<Aufgabe, 'status'>>): number[] {
  return a.haengt_von.filter((id) => {
    const b = nachId.get(id);
    return b !== undefined && !abgeschlossen(b.status);
  });
}

/** Direkte Unteraufgaben von `id`. */
export function unteraufgaben<T extends Pick<Aufgabe, 'parent_id'>>(id: number, alle: T[]): T[] {
  return alle.filter((x) => x.parent_id === id);
}

/** Aufgaben, die auf `id` warten (umgekehrte Richtung von haengt_von). */
export function wartenAuf<T extends Pick<Aufgabe, 'haengt_von'>>(id: number, alle: T[]): T[] {
  return alle.filter((x) => x.haengt_von.includes(id));
}

/** Kette der Eltern von `id` (nächster zuerst), bricht bei Zyklen ab. */
export function elternKette(id: number, nachId: Map<number, Pick<Aufgabe, 'parent_id'>>): number[] {
  const kette: number[] = [];
  let p = nachId.get(id)?.parent_id ?? null;
  while (p != null && !kette.includes(p) && p !== id) {
    kette.push(p);
    p = nachId.get(p)?.parent_id ?? null;
  }
  return kette;
}

/** Tiefe eines Teilbaums unter `id` (0 = keine Unteraufgaben). */
export function teilbaumTiefe(id: number, alle: Pick<Aufgabe, 'id' | 'parent_id'>[], gesehen = new Set<number>()): number {
  if (gesehen.has(id)) return 0;
  gesehen.add(id);
  let max = 0;
  for (const k of alle) if (k.parent_id === id) max = Math.max(max, 1 + teilbaumTiefe(k.id, alle, gesehen));
  return max;
}

/**
 * Prüft, ob `id` Unteraufgabe von `parentId` werden darf. Liefert eine Fehlermeldung oder null.
 * Verboten: sich selbst, Zyklen (Eltern wäre eigene Unteraufgabe), mehr als MAX_TIEFE Ebenen.
 */
export function pruefeParent(id: number | null, parentId: number, alle: Knoten[]): string | null {
  if (id != null && parentId === id) return 'Eine Aufgabe kann nicht Unteraufgabe von sich selbst sein';
  const nachId = new Map(alle.map((x) => [x.id, x]));
  if (!nachId.has(parentId)) return 'Übergeordnete Aufgabe nicht gefunden';
  const kette = [parentId, ...elternKette(parentId, nachId)];
  if (id != null && kette.includes(id)) return 'Zyklus: die übergeordnete Aufgabe ist selbst eine Unteraufgabe dieser Aufgabe';
  const unten = id != null ? teilbaumTiefe(id, alle) : 0;
  // Ebenen: Kette der Eltern (kette.length) + diese Aufgabe + ihr Teilbaum
  if (kette.length + unten >= MAX_TIEFE) return `Höchstens ${MAX_TIEFE} Ebenen von Unteraufgaben`;
  return null;
}

/**
 * Prüft, ob `id` von allen `vonIds` abhängen darf, ohne einen Zyklus zu erzeugen.
 * Liefert eine Fehlermeldung oder null. `alle` sind die Aufgaben mit ihren bisherigen Abhängigkeiten.
 */
export function pruefeAbhaengigkeiten(id: number | null, vonIds: number[], alle: Knoten[]): string | null {
  const nachId = new Map(alle.map((x) => [x.id, x]));
  for (const v of vonIds) {
    if (id != null && v === id) return 'Eine Aufgabe kann nicht von sich selbst abhängen';
    if (!nachId.has(v)) return `Aufgabe ${v} nicht gefunden`;
  }
  if (id == null) return null; // neue Aufgabe: niemand hängt bisher von ihr ab, kein Zyklus möglich
  // Zyklus: führt von einer der neuen Voraussetzungen ein Weg über haengt_von zurück zu id?
  const stapel = [...vonIds];
  const gesehen = new Set<number>();
  while (stapel.length) {
    const x = stapel.pop()!;
    if (x === id) return 'Zyklus: diese Aufgabe ist selbst Voraussetzung einer ihrer Voraussetzungen';
    if (gesehen.has(x)) continue;
    gesehen.add(x);
    for (const n of nachId.get(x)?.haengt_von ?? []) stapel.push(n);
  }
  return null;
}
