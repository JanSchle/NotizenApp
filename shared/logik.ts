// Auswahl und Sortierung für die Ansichten (Oberfläche und MCP-Server).

import type { Aufgabe } from './types.ts';
import { ausIso, heute, isoTag, plusTage, tageZwischen } from './dates.ts';

export const istAktiv = (a: Aufgabe) => a.status === 'offen' || a.status === 'wartet';

/** Nächster Werktag (für "Top 3 für morgen" im Tagesabschluss). */
export function naechsterWerktag(basis = heute()): string {
  let d = plusTage(basis, 1);
  while ([0, 6].includes(ausIso(d).getDay())) d = plusTage(d, 1);
  return d;
}

/**
 * Datum, nach dem eine Aufgabe einsortiert wird: bei „wartet“ das Nachhak-Datum (sonst die Fälligkeit),
 * sonst die Fälligkeit. Null, wenn keins gesetzt ist.
 */
export function datumVon(a: Pick<Aufgabe, 'status' | 'faellig' | 'nachhaken'>): string | null {
  return (a.status === 'wartet' ? (a.nachhaken ?? a.faellig) : a.faellig) ?? null;
}

/**
 * Standard-Sortierung aller Aufgabenlisten: nach Datum vom nächsten zum am weitesten entfernten
 * (Überfälliges zuerst, ohne Datum zuletzt), bei gleichem Datum höhere Priorität zuerst, dann Alter.
 */
export function sortiere(liste: Aufgabe[]): Aufgabe[] {
  return [...liste].sort((a, b) => (datumVon(a) ?? '9999').localeCompare(datumVon(b) ?? '9999') || b.prio - a.prio || a.id - b.id);
}

/** Wählbare Sortierungen für Aufgabenlisten (Standard: Datum). */
export type Sortierung = 'datum' | 'prio' | 'titel' | 'person' | 'geaendert' | 'neu';

export const SORTIERUNGEN: { wert: Sortierung; label: string }[] = [
  { wert: 'datum', label: 'Datum' },
  { wert: 'prio', label: 'Priorität' },
  { wert: 'person', label: 'Person' },
  { wert: 'titel', label: 'Titel A–Z' },
  { wert: 'geaendert', label: 'Zuletzt geändert' },
  { wert: 'neu', label: 'Neu angelegt' },
];

/**
 * Aufgaben nach der gewählten Sortierung; bei Gleichstand immer nach Datum (wie `sortiere`).
 * `personName` liefert den Namen zur Person-Id (Hauptperson bzw. bei „wartet“ die Person, auf die gewartet wird).
 */
export function sortiereNach(liste: Aufgabe[], s: Sortierung, personName: (id: number) => string = () => ''): Aufgabe[] {
  const datum = (a: Aufgabe, b: Aufgabe) => (datumVon(a) ?? '9999').localeCompare(datumVon(b) ?? '9999') || b.prio - a.prio || a.id - b.id;
  const person = (a: Aufgabe) => {
    const id = a.status === 'wartet' ? (a.wartet_auf_id ?? a.person_id) : a.person_id;
    return id != null ? personName(id) : '';
  };
  const ohneLeer = (x: string, y: string) => (x === '' ? 1 : 0) - (y === '' ? 1 : 0) || x.localeCompare(y, 'de');
  return [...liste].sort((a, b) => {
    switch (s) {
      case 'prio':
        return b.prio - a.prio || datum(a, b);
      case 'titel':
        return a.titel.localeCompare(b.titel, 'de') || datum(a, b);
      case 'person':
        return ohneLeer(person(a), person(b)) || datum(a, b);
      case 'geaendert':
        return (b.updated_at ?? '').localeCompare(a.updated_at ?? '') || datum(a, b);
      case 'neu':
        return (b.created_at ?? '').localeCompare(a.created_at ?? '') || b.id - a.id;
      default:
        return datum(a, b);
    }
  });
}

export function sortiereNachhaken(liste: Aufgabe[]): Aufgabe[] {
  return [...liste].sort((a, b) => (a.nachhaken ?? '9999').localeCompare(b.nachhaken ?? '9999') || a.id - b.id);
}

export function heuteAnsicht(aufgaben: Aufgabe[], tag = heute()) {
  const aktiv = aufgaben.filter(istAktiv);
  const offen = aktiv.filter((a) => a.status === 'offen');
  const fokus = sortiere(aktiv.filter((a) => a.fokus === tag));
  const fokusIds = new Set(fokus.map((a) => a.id));
  const ueberfaellig = sortiere(offen.filter((a) => a.faellig && a.faellig < tag && !fokusIds.has(a.id)));
  const heuteFaellig = sortiere(offen.filter((a) => a.faellig === tag && !fokusIds.has(a.id)));
  const nachhaken = sortiereNachhaken(aktiv.filter((a) => a.status === 'wartet' && a.nachhaken && a.nachhaken <= tag));
  const gezeigt = new Set([...fokusIds, ...ueberfaellig.map((a) => a.id), ...heuteFaellig.map((a) => a.id)]);
  const weitere = sortiere(offen.filter((a) => !gezeigt.has(a.id)));
  return { fokus, ueberfaellig, heuteFaellig, nachhaken, weitere };
}

export function seitTagen(isoZeit: string | null, tag = heute()): number | null {
  if (!isoZeit) return null;
  return tageZwischen(isoTag(new Date(isoZeit)), tag);
}

/** ISO-Woche als Schlüssel, z. B. 2026-W50 (Jahr der ISO-Woche). */
export function wochenSchluessel(iso: string): string {
  const d = ausIso(iso);
  d.setDate(d.getDate() + 3 - ((d.getDay() + 6) % 7));
  const jahr = d.getFullYear();
  const w1 = new Date(jahr, 0, 4);
  const kw = 1 + Math.round(((d.getTime() - w1.getTime()) / 86400000 - 3 + ((w1.getDay() + 6) % 7)) / 7);
  return `${jahr}-W${String(kw).padStart(2, '0')}`;
}
