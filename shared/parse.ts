// Kurzschrift für die Schnellerfassung.
//
//   S Firewall-Review Kunde X !! bis fr #audit
//   P +Max Weiterbildung 2027 besprechen
//   K >Max Angebot Pentest nachfassen morgen
//
//   K P C S X      erstes Wort = Rolle (auch "S:"), Buchstaben je Benutzer einstellbar
//   @Name          Bezug zu Person (um wen es geht), mehrfach möglich: @Max @Martina
//   >Name / →Name  delegiert an Person, Status "wartet auf" (weitere >Namen gelten als betroffen)
//   +Name          Gesprächsthema für die Agenda mit Person (1:1, Jour fixe), mehrfach möglich
//   ! / !!         Priorität hoch / sehr hoch
//   #tag           Tag
//   Datum          heute, morgen, fr, 15.1., +3, +2w, kw3 (optional mit "bis")
//   *              Top 3 für heute
//   %w %2w %m %q %j  wiederkehrend (Woche, 2 Wochen, Monat, Quartal, Jahr); %t täglich, %wt Werktage,
//   %14t alle 14 Tage, %fr jeden Freitag (ohne Datum: fällig am nächsten Freitag)

import type { Person, Rolle, RollenDef } from './types.ts';
import { STANDARD_ROLLEN } from './types.ts';
import { erkenneDatum, plusWerktage } from './dates.ts';
import { naechsterWochentag, parseWiederholung, type Wiederholung } from './wiederholung.ts';

export interface PersonRef {
  roh: string; // wie geschrieben
  id: number | null; // null = unbekannte Person
}

export interface Erfassung {
  titel: string;
  rolle: Rolle | null;
  rolleGeschaetzt: boolean;
  prio: 0 | 1 | 2;
  faellig: string | null;
  nachhaken: string | null;
  bezug: PersonRef | null; // erste @Person
  wartetAuf: PersonRef | null; // erste >Person
  thema: PersonRef | null; // erste +Person
  /** Alle @Personen in Reihenfolge (enthält bezug). */
  betrifft: PersonRef[];
  /** Alle +Personen in Reihenfolge (enthält thema). */
  themen: PersonRef[];
  /** Weitere >Personen nach der ersten: gelten als betroffen. */
  weitereDelegiert: PersonRef[];
  tags: string[];
  fokus: boolean;
  /** %w, %m, %fr …: wiederkehrende Aufgabe */
  wiederholung: Wiederholung | null;
}

type PersonLite = Pick<Person, 'id' | 'name' | 'kuerzel' | 'beziehung' | 'aktiv'>;

export function findePerson(roh: string, personen: PersonLite[]): PersonLite | null {
  const s = roh.toLowerCase().replace(/[.,:;]$/, '');
  if (!s) return null;
  const aktive = personen.filter((p) => p.aktiv);
  const exakt = aktive.find(
    (p) => p.kuerzel.toLowerCase() === s || p.name.toLowerCase() === s || vorname(p.name) === s,
  );
  if (exakt) return exakt;
  const praefix = aktive.filter((p) => vorname(p.name).startsWith(s) || p.name.toLowerCase().startsWith(s));
  return praefix.length === 1 ? praefix[0] : null;
}

function vorname(name: string): string {
  return name.trim().split(/\s+/)[0].toLowerCase();
}

export function parseErfassung(text: string, personen: PersonLite[], basis: string, rollen: RollenDef[] = STANDARD_ROLLEN): Erfassung {
  const woerter = text.trim().split(/\s+/).filter(Boolean);
  const e: Erfassung = {
    titel: '',
    rolle: null,
    rolleGeschaetzt: false,
    prio: 0,
    faellig: null,
    nachhaken: null,
    bezug: null,
    wartetAuf: null,
    thema: null,
    betrifft: [],
    themen: [],
    weitereDelegiert: [],
    tags: [],
    fokus: false,
    wiederholung: null,
  };
  const rest: string[] = [];

  const ref = (roh: string): PersonRef => ({ roh, id: findePerson(roh, personen)?.id ?? null });

  for (let i = 0; i < woerter.length; i++) {
    const w = woerter[i];

    if (i === 0) {
      const r = /^([A-Z]):?$/.exec(w);
      if (r && rollen.some((x) => x.code === r[1])) {
        e.rolle = r[1];
        continue;
      }
    }

    if (/^!{1,3}$/.test(w)) {
      e.prio = w.length >= 2 ? 2 : 1;
      continue;
    }
    if (w === '*') {
      e.fokus = true;
      continue;
    }

    let m = /^@(.+)$/.exec(w);
    if (m) {
      const r = ref(m[1]);
      e.betrifft.push(r);
      e.bezug ??= r;
      continue;
    }
    m = /^(?:>|→|->)(.+)$/.exec(w);
    if (m) {
      const r = ref(m[1]);
      if (e.wartetAuf) e.weitereDelegiert.push(r);
      else e.wartetAuf = r;
      continue;
    }
    m = /^\+([A-Za-zÄÖÜäöüß][\wÄÖÜäöüß.-]*)$/.exec(w);
    if (m) {
      const r = ref(m[1]);
      e.themen.push(r);
      e.thema ??= r;
      continue;
    }
    const wh = parseWiederholung(w);
    if (wh) {
      e.wiederholung = wh;
      continue;
    }
    m = /^#([\wÄÖÜäöüß-]+)$/.exec(w);
    if (m) {
      e.tags.push(m[1].toLowerCase());
      continue;
    }

    // "bis <datum>" oder einzelnes Datumswort
    if (w.toLowerCase() === 'bis' && i + 1 < woerter.length) {
      const d = erkenneDatum(woerter[i + 1], basis);
      if (d) {
        e.faellig = d;
        i++;
        continue;
      }
    }
    const d = erkenneDatum(w, basis);
    if (d) {
      e.faellig = d;
      continue;
    }
    rest.push(w);
  }

  e.titel = rest.join(' ');

  // „%fr“ ohne Datum: fällig am nächsten Freitag (heute eingeschlossen)
  if (e.wiederholung?.wochentag && !e.faellig) e.faellig = naechsterWochentag(basis, e.wiederholung.wochentag);

  // Delegiert: Datum gilt als Nachhaken-Termin, ohne Datum +3 Werktage
  if (e.wartetAuf) {
    e.nachhaken = e.faellig ?? plusWerktage(basis, 3);
  }

  // Rolle schätzen, wenn nicht angegeben
  if (!e.rolle) {
    const person = e.thema ?? e.bezug;
    const p = person?.id != null ? personen.find((x) => x.id === person.id) : undefined;
    const geschaetzt = p ? (rollen.find((r) => r.beziehung.includes(p.beziehung))?.code ?? null) : null;
    if (geschaetzt) {
      e.rolle = geschaetzt;
      e.rolleGeschaetzt = true;
    }
  }
  return e;
}

/**
 * Alle Personen-Referenzen einer Erfassung in der Reihenfolge, in der sie an der Aufgabe stehen:
 * Themen-Personen zuerst (Agenda), dann @Personen, dann weitere >Personen. Doppelte (gleiche Id
 * oder gleicher unbekannter Name) werden entfernt. Die delegierte Person (wartetAuf) gehört nicht dazu.
 */
export function personenDerErfassung(e: Pick<Erfassung, 'themen' | 'betrifft' | 'weitereDelegiert'>): PersonRef[] {
  const aus: PersonRef[] = [];
  for (const r of [...e.themen, ...e.betrifft, ...e.weitereDelegiert]) {
    const doppelt = aus.some((x) => (r.id != null ? x.id === r.id : x.id == null && x.roh.toLowerCase() === r.roh.toLowerCase()));
    if (!doppelt) aus.push(r);
  }
  return aus;
}
