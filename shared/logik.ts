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

/** Sortierung: Priorität, dann Fälligkeit (ohne Datum zuletzt), dann Alter. */
export function sortiere(liste: Aufgabe[]): Aufgabe[] {
  return [...liste].sort((a, b) => {
    if (a.prio !== b.prio) return b.prio - a.prio;
    const fa = a.faellig ?? '9999';
    const fb = b.faellig ?? '9999';
    if (fa !== fb) return fa < fb ? -1 : 1;
    return a.id - b.id;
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
