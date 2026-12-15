// Kanban: Spalten berechnen und das Datum für „Diese Woche“.
// Zuordnung und Gruppierung kommen aus shared/filter.ts, damit Kanban und Dashboards gleich zählen.

import type { Aufgabe, Person, RollenDef } from '../../shared/types.ts';
import { FLUSS_SPALTEN, PRIO_LABEL, filtere, flussSpalte, gruppiere, wochenEnde, type AufgabenFilter, type FlussSpalte } from '../../shared/filter.ts';
import { plusTage } from '../../shared/dates.ts';
import { blockierteNachHinten, sortiere, sortiereNachhaken } from './logik.ts';

export type SpaltenNach = 'fluss' | 'rolle' | 'person' | 'prio';

export const SPALTEN_NACH: { id: SpaltenNach; label: string }[] = [
  { id: 'fluss', label: 'Status-Fluss' },
  { id: 'rolle', label: 'Rolle' },
  { id: 'person', label: 'Person' },
  { id: 'prio', label: 'Priorität' },
];

export interface Spalte {
  /** fluss: FlussSpalte; rolle: Code; person: Id oder „ohne“; prio: 0, 1, 2 */
  schluessel: string;
  label: string;
  aufgaben: Aufgabe[];
  /** Nur bei Spalten nach Rolle: Code für das Abzeichen */
  rolle?: string;
  leer: string;
}

const FLUSS_LEER: Record<FlussSpalte, string> = {
  eingang: 'Nichts ohne Termin.',
  woche: 'Für den Rest der Woche nichts fällig.',
  heute: 'Nichts für heute.',
  wartet: 'Nichts delegiert.',
  erledigt: 'Zuletzt nichts erledigt.',
};

/** Aktive Aufgaben nach Priorität und Fälligkeit, blockierte ans Ende. */
const ordne = (liste: Aufgabe[], alle: Aufgabe[]) => blockierteNachHinten(sortiere(liste), alle);

export function berechneSpalten(
  alle: Aufgabe[],
  filter: AufgabenFilter,
  nach: SpaltenNach,
  heute: string,
  kontext: { rollen: RollenDef[]; personen: Pick<Person, 'id' | 'name'>[]; vertraulichZeigen: boolean },
): Spalte[] {
  // Verdeckte Inhalte nicht durchsuchen, sonst verriete ein Treffer den Titel (wie in der Suche)
  const basis = filter.suche?.trim() && !kontext.vertraulichZeigen ? alle.filter((a) => !a.vertraulich) : alle;
  if (nach === 'fluss') {
    // Erledigtes gehört dazu; wie weit zurück, regelt flussSpalte (ERLEDIGT_TAGE)
    const status = filter.status?.length ? filter.status : (['offen', 'wartet', 'erledigt'] as const);
    const treffer = filtere(basis, { ...filter, status: [...status] }, heute, alle);
    const je = new Map<FlussSpalte, Aufgabe[]>(FLUSS_SPALTEN.map((s) => [s.id, []]));
    for (const a of treffer) {
      const s = flussVon(a, heute);
      if (s) je.get(s)!.push(a);
    }
    return FLUSS_SPALTEN.map((s) => {
      const liste = je.get(s.id)!;
      const sortiert =
        s.id === 'wartet'
          ? sortiereNachhaken(liste)
          : s.id === 'erledigt'
            ? [...liste].sort((x, y) => (y.erledigt_at ?? '9999').localeCompare(x.erledigt_at ?? '9999'))
            : ordne(liste, alle);
      return { schluessel: s.id, label: s.label, aufgaben: sortiert, leer: FLUSS_LEER[s.id] };
    });
  }

  const treffer = filtere(basis, filter, heute, alle);
  const nachId = new Map(treffer.map((a) => [a.id, a]));
  const zu = (ids: number[]) => ordne(ids.map((id) => nachId.get(id)!), alle);

  if (nach === 'prio') {
    const gruppen = gruppiere(treffer, 'prio', kontext);
    const stufen = ([0, 1, 2] as const).filter((p) => !filter.prio?.length || filter.prio.includes(p));
    return stufen.map((p) => ({
      schluessel: String(p),
      label: PRIO_LABEL[p],
      aufgaben: zu(gruppen.find((g) => g.schluessel === String(p))?.ids ?? []),
      leer: 'Keine Aufgaben.',
    }));
  }

  if (nach === 'rolle') {
    const gruppen = gruppiere(treffer, 'rolle', kontext);
    const eigene = kontext.rollen.filter((r) => !filter.rollen?.length || filter.rollen.includes(r.code));
    const spalten: Spalte[] = eigene.map((r) => ({
      schluessel: r.code,
      label: r.kurz,
      rolle: r.code,
      aufgaben: zu(gruppen.find((g) => g.schluessel === r.code)?.ids ?? []),
      leer: 'Keine Aufgaben.',
    }));
    // Aufgaben mit einer Rolle, die es im Konto nicht mehr gibt
    for (const g of gruppen) {
      if (!eigene.some((r) => r.code === g.schluessel)) spalten.push({ schluessel: g.schluessel, label: g.label, rolle: g.schluessel, aufgaben: zu(g.ids), leer: 'Keine Aufgaben.' });
    }
    return spalten;
  }

  // Person: nur Hauptpersonen mit Aufgaben, dazu immer „Ohne Person“ als Ziel
  const gruppen = gruppiere(treffer, 'person', kontext);
  const spalten: Spalte[] = gruppen.map((g) => ({ schluessel: g.schluessel, label: g.label, aufgaben: zu(g.ids), leer: 'Keine Aufgaben.' }));
  if (!spalten.some((s) => s.schluessel === 'ohne')) spalten.push({ schluessel: 'ohne', label: 'Ohne Person', aufgaben: [], leer: 'Alle Aufgaben haben eine Person.' });
  return spalten;
}

/**
 * Fälligkeit für „Diese Woche“: Freitag dieser Woche; ist Freitag schon da oder vorbei, Sonntag.
 * Am Sonntag gibt es keinen Tag mehr nach heute in dieser Woche: null.
 * (Freitag selbst wäre „Heute“, die Aufgabe bliebe dann nicht in „Diese Woche“.)
 */
export function wochenZiel(heute: string): string | null {
  const so = wochenEnde(heute);
  const fr = plusTage(so, -2);
  if (fr > heute) return fr;
  if (so > heute) return so;
  return null;
}

/**
 * Status-Fluss-Spalte einer Aufgabe wie im Board. Gerade erst erledigt (die Antwort des Servers
 * mit erledigt_at steht noch aus): zählt als heute erledigt, damit die Karte nicht kurz verschwindet.
 */
export function flussVon(a: Aufgabe, heute: string): FlussSpalte | null {
  return flussSpalte(a.status === 'erledigt' && !a.erledigt_at ? { ...a, erledigt_at: `${heute}T12:00:00` } : a, heute);
}
