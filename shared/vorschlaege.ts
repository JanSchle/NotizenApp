// Vorschläge beim Tippen in der Schnellerfassung: Personen nach >, →, ->, @, + und Schlagwörter nach #.
//
// Gemeinsam für Oberfläche und Tests. Was eingefügt wird, ist immer eine Form, die der Parser
// (shared/parse.ts, findePerson) sicher wieder auf genau diese Person auflöst: der ganze Name, wenn er
// keine Leerzeichen hat, sonst das Kürzel, sonst der Vorname. Inaktive Personen kennt der Parser nicht,
// sie werden deshalb nicht vorgeschlagen.

import type { Person } from './types.ts';
import { istRunde } from './types.ts';
import { findePerson } from './parse.ts';

export const MAX_VORSCHLAEGE = 8;

type PersonLite = Pick<Person, 'id' | 'name' | 'kuerzel' | 'beziehung' | 'aktiv' | 'bereich' | 'mitglieder'>;

/** Stelle eines Kurzschrift-Wortes am Cursor, z. B. „>Ma“ oder „#au“. */
export interface TokenStelle {
  art: 'person' | 'tag';
  /** wie geschrieben: @, >, →, ->, + oder # */
  praefix: string;
  /** Text nach dem Präfix bis zum Cursor */
  suche: string;
  /** Anfang des Wortes (Index des Präfixes) */
  anfang: number;
  /** Ende des ganzen Wortes (erstes Leerzeichen danach oder Textende) */
  ende: number;
}

export interface Vorschlag {
  schluessel: string;
  /** Text nach dem Präfix, der eingefügt wird (ohne Präfix und Leerzeichen) */
  einfuegen: string;
  titel: string;
  /** Kürzel, Bereich bzw. Anzahl */
  zusatz: string;
  runde?: boolean;
  /** Parser würde die Einfügung nicht eindeutig auflösen (z. B. gleicher Vorname, kein Kürzel) */
  mehrdeutig?: boolean;
}

/** Kleinschreibung ohne Akzente: „Zoë“ → „zoe“, „Müller“ → „muller“, „ß“ → „ss“. */
export function falte(s: string): string {
  return s.toLowerCase().normalize('NFD').replace(/\p{M}/gu, '').replace(/ß/g, 'ss');
}

const PERSON_PRAEFIXE = ['->', '>', '→', '@', '+'];
const THEMA_WORT = /^[A-Za-zÄÖÜäöüß][\wÄÖÜäöüß.-]*$/; // wie in parse.ts für +Name
const TAG_WORT = /^[\wÄÖÜäöüß-]*$/;

/** Findet das Kurzschrift-Wort, in dem der Cursor steht (Cursor nach mindestens dem Präfix). */
export function tokenAmCursor(text: string, cursor: number): TokenStelle | null {
  if (cursor < 1 || cursor > text.length) return null;
  let anfang = cursor;
  while (anfang > 0 && !/\s/.test(text[anfang - 1])) anfang--;
  let ende = cursor;
  while (ende < text.length && !/\s/.test(text[ende])) ende++;
  const bisCursor = text.slice(anfang, cursor);
  if (bisCursor.startsWith('#')) {
    const suche = bisCursor.slice(1);
    return TAG_WORT.test(suche) ? { art: 'tag', praefix: '#', suche, anfang, ende } : null;
  }
  const praefix = PERSON_PRAEFIXE.find((x) => bisCursor.startsWith(x));
  if (!praefix) return null;
  const suche = bisCursor.slice(praefix.length);
  if (/\s/.test(suche) || /^[>@+#→-]/.test(suche)) return null;
  // „+3“, „+2w“ sind Datumsangaben, „+“ allein darf noch werden
  if (praefix === '+' && suche && !/^[A-Za-zÄÖÜäöüß]/.test(suche)) return null;
  return { art: 'person', praefix, suche, anfang, ende };
}

const vornameVon = (name: string) => name.trim().split(/\s+/)[0] ?? '';

/**
 * Form, die der Parser sicher auf `person` auflöst: ganzer Name ohne Leerzeichen, sonst Kürzel, sonst Vorname.
 * Bei „+“ muss sie außerdem dem Muster für Gesprächsthemen genügen (Buchstabe am Anfang, keine Akzente außer Umlauten).
 */
export function einfuegeForm(person: PersonLite, personen: PersonLite[], praefix = '@'): { text: string; eindeutig: boolean } {
  const name = person.name.trim();
  const kandidaten = [/\s/.test(name) ? '' : name, person.kuerzel.trim(), vornameVon(name)].filter((x) => x && !/\s/.test(x));
  const passt = (c: string) => (praefix !== '+' || THEMA_WORT.test(c)) && !/[.,:;]$/.test(c) && findePerson(c, personen)?.id === person.id;
  const gut = kandidaten.find(passt);
  if (gut) return { text: gut, eindeutig: true };
  return { text: kandidaten[0] ?? name.replace(/\s+/g, ''), eindeutig: false };
}

/**
 * Passende aktive Personen und Runden zu `suche`: genau getroffen (Kürzel, Name, Vorname) zuerst, dann Vorname
 * bzw. Name beginnt so, dann Kürzel, dann Nachname oder Namensteil. Bei gleichem Rang häufiger genutzte zuerst.
 */
export function personenVorschlaege(
  suche: string,
  personen: PersonLite[],
  opt: { praefix?: string; haeufigkeit?: Map<number, number>; max?: number } = {},
): Vorschlag[] {
  const q = falte(suche.replace(/[.,:;]$/, ''));
  const rang = (p: PersonLite): number | null => {
    if (!q) return 4;
    const name = falte(p.name.trim());
    const kuerzel = falte(p.kuerzel.trim());
    const teile = name.split(/[\s-]+/).filter(Boolean);
    if (kuerzel === q || name === q || teile[0] === q) return 0;
    if (teile[0]?.startsWith(q) || name.startsWith(q)) return 1;
    if (kuerzel && kuerzel.startsWith(q)) return 2;
    if (teile.slice(1).some((t) => t.startsWith(q))) return 3;
    return null;
  };
  const h = opt.haeufigkeit;
  return personen
    .filter((p) => p.aktiv)
    .map((p) => ({ p, r: rang(p) }))
    .filter((x): x is { p: PersonLite; r: number } => x.r !== null)
    .sort((a, b) => a.r - b.r || (h?.get(b.p.id) ?? 0) - (h?.get(a.p.id) ?? 0) || a.p.name.localeCompare(b.p.name, 'de'))
    .slice(0, opt.max ?? MAX_VORSCHLAEGE)
    .map(({ p }) => {
      const f = einfuegeForm(p, personen, opt.praefix);
      const runde = istRunde(p);
      return {
        schluessel: `p${p.id}`,
        einfuegen: f.text,
        titel: p.name,
        zusatz: [p.kuerzel.trim(), p.bereich.trim(), runde ? `Runde, ${p.mitglieder!.length} Personen` : ''].filter(Boolean).join(' · '),
        ...(runde ? { runde: true } : {}),
        ...(f.eindeutig ? {} : { mehrdeutig: true }),
      };
    });
}

/** Häufigkeit je Person über die Aufgaben (Hauptperson, weitere Personen, wartet auf). */
export function personenHaeufigkeit(aufgaben: { personen?: number[]; person_id?: number | null; wartet_auf_id?: number | null }[]): Map<number, number> {
  const m = new Map<number, number>();
  for (const a of aufgaben) {
    const ids = new Set([...(a.personen ?? (a.person_id != null ? [a.person_id] : [])), ...(a.wartet_auf_id != null ? [a.wartet_auf_id] : [])]);
    for (const id of ids) m.set(id, (m.get(id) ?? 0) + 1);
  }
  return m;
}

/** Vorhandene Schlagwörter, die mit `suche` beginnen, die meistgenutzten zuerst. */
export function tagVorschlaege(suche: string, aufgaben: { tags?: string[] }[], max = MAX_VORSCHLAEGE): Vorschlag[] {
  const zahl = new Map<string, number>();
  for (const a of aufgaben) for (const t of new Set((a.tags ?? []).map((x) => x.toLowerCase()))) zahl.set(t, (zahl.get(t) ?? 0) + 1);
  const q = falte(suche);
  return [...zahl]
    .filter(([t]) => falte(t).startsWith(q))
    .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0], 'de'))
    .slice(0, max)
    .map(([t, n]) => ({ schluessel: `t${t}`, einfuegen: t, titel: `#${t}`, zusatz: `${n}×` }));
}

/**
 * Vorschläge für die Stelle am Cursor oder null (dann keine Liste). Keine Liste, wenn das Wort schon genau
 * dem einzigen Vorschlag entspricht: dann soll Enter speichern statt nur zu vervollständigen.
 */
export function vorschlaegeFuer(
  text: string,
  cursor: number,
  daten: { personen: PersonLite[]; aufgaben: { tags?: string[]; personen?: number[]; person_id?: number | null; wartet_auf_id?: number | null }[] },
): { stelle: TokenStelle; eintraege: Vorschlag[] } | null {
  const stelle = tokenAmCursor(text, cursor);
  if (!stelle) return null;
  const eintraege =
    stelle.art === 'tag'
      ? tagVorschlaege(stelle.suche, daten.aufgaben)
      : personenVorschlaege(stelle.suche, daten.personen, { praefix: stelle.praefix, haeufigkeit: personenHaeufigkeit(daten.aufgaben) });
  if (!eintraege.length) return null;
  const ganzesWort = text.slice(stelle.anfang + stelle.praefix.length, stelle.ende);
  if (eintraege.length === 1 && falte(eintraege[0].einfuegen) === falte(ganzesWort)) return null;
  return { stelle, eintraege };
}

/** Ersetzt das Wort an `stelle` durch Präfix + Einfügung und ein Leerzeichen; liefert den neuen Cursor dahinter. */
export function ersetzeToken(text: string, stelle: TokenStelle, einfuegen: string): { text: string; cursor: number } {
  const davor = text.slice(0, stelle.anfang) + stelle.praefix + einfuegen;
  const danach = text.slice(stelle.ende);
  // vorhandenes Leerzeichen wiederverwenden; vor einem Zeilenumbruch trotzdem eines einfügen
  const neu = /^[ \t]/.test(danach) ? davor + danach : `${davor} ${danach}`;
  return { text: neu, cursor: davor.length + 1 };
}
