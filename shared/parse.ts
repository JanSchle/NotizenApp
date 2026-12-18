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
//   bis jf         nächster Regeltermin mit der Person der Aufgabe (auch: bis 1:1, bis termin, „bis zum nächsten jf“),
//   bis weekly     nächster Termin der Runde bzw. des Termins mit diesem Namen (auch bis <Name/Kürzel der Runde>);
//                  nur mit "bis" und nur, wenn die Regeltermine übergeben werden (ParseKontext)
//   *              Top 3 für heute
//   %w %2w %m %q %j  wiederkehrend (Woche, 2 Wochen, Monat, Quartal, Jahr); %t täglich, %wt Werktage,
//   %14t alle 14 Tage, %fr jeden Freitag (ohne Datum: fällig am nächsten Freitag)

import type { Person, Rolle, RollenDef, Termin } from './types.ts';
import { STANDARD_ROLLEN } from './types.ts';
import { erkenneDatum, plusTage } from './dates.ts';
import { naechsterWochentag, parseWiederholung, type Wiederholung } from './wiederholung.ts';
import { naechsterTermin } from './termin.ts';
import { nachhakDatum } from './nachhakfrist.ts';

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
  /** „bis jf“, „bis Weekly“: Fälligkeit aus dem nächsten Regeltermin (nur gesetzt, wenn so geschrieben) */
  terminFrist?: TerminFrist;
}

/** Fälligkeit „bis zum nächsten Termin“: was geschrieben wurde und wozu es aufgelöst wurde. */
export interface TerminFrist {
  /** wie geschrieben, z. B. „jf“, „Weekly“ */
  wort: string;
  /** Name des Termins (eigener Titel, sonst Person bzw. Runde); null, wenn keiner gefunden */
  name: string | null;
  termin_id: number | null;
  /** Datum des nächsten Termins; null = nicht aufgelöst (dann steht ein Hinweis da und die Fälligkeit bleibt leer) */
  datum: string | null;
  hinweis?: string;
}

/** Regeltermine für „bis jf“ und „bis Weekly“ (Teil von Termin). */
export type TerminLite = Pick<Termin, 'id' | 'titel' | 'person_id' | 'regel' | 'aktiv'>;

/** Zusätzliche, optionale Daten für den Parser. Ohne `termine` werden „bis jf“ usw. nicht erkannt (Titeltext). */
export interface ParseKontext {
  termine?: TerminLite[];
}

type PersonLite = Pick<Person, 'id' | 'name' | 'kuerzel' | 'beziehung' | 'aktiv'> & Partial<Pick<Person, 'mitglieder' | 'nachhak_tage'>>;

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

export function parseErfassung(
  text: string,
  personen: PersonLite[],
  basis: string,
  rollen: RollenDef[] = STANDARD_ROLLEN,
  kontext: ParseKontext = {},
): Erfassung {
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
  // „bis jf“ usw.: erst am Ende auflösen, weil die Personen auch danach stehen können
  let terminWort: { wort: string; art: TerminArt } | null = null;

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
        terminWort = null;
        i++;
        continue;
      }
      // „bis jf“, „bis zum nächsten Weekly“, „bis Teamrunde“
      if (kontext.termine) {
        let j = i + 1;
        while (j < woerter.length - 1 && FUELLWOERTER.has(woerter[j].toLowerCase())) j++;
        // „bis zum Jour fixe“ (zwei Wörter, z. B. diktiert)
        const jourFixe = woerter[j].toLowerCase() === 'jour' && /^fixe?[,;.]?$/i.test(woerter[j + 1] ?? '');
        const art = jourFixe ? ({ typ: 'person' } as const) : terminArt(woerter[j], kontext.termine, personen);
        if (art) {
          terminWort = { wort: jourFixe ? 'Jour fixe' : woerter[j].replace(/[,;.]$/, ''), art };
          if (jourFixe) j++;
          e.faellig = null;
          i = j;
          continue;
        }
      }
    }
    const d = erkenneDatum(w, basis);
    if (d) {
      e.faellig = d;
      terminWort = null;
      continue;
    }
    rest.push(w);
  }

  e.titel = rest.join(' ');

  // „%fr“ ohne Datum: fällig am nächsten Freitag (heute eingeschlossen)
  if (e.wiederholung?.wochentag && !e.faellig) e.faellig = naechsterWochentag(basis, e.wiederholung.wochentag);

  // „bis jf“: nächster Regeltermin; ohne passenden Termin Hinweis und keine Fälligkeit (nicht still raten)
  if (terminWort && kontext.termine) {
    e.terminFrist = loeseTerminFrist(terminWort, e, kontext.termine, personen, basis);
    e.faellig = e.terminFrist.datum;
  }

  // Delegiert: Datum gilt als Nachhaken-Termin, ohne Datum die übliche Frist der Person (Standard 3 Werktage)
  if (e.wartetAuf) {
    const an = e.wartetAuf.id != null ? personen.find((x) => x.id === e.wartetAuf!.id) : null;
    e.nachhaken = e.faellig ?? nachhakDatum(an, basis);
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

// ---------- „bis jf“, „bis Weekly“: Fälligkeit zum nächsten Regeltermin ----------

/** Zwischen „bis“ und dem Termin-Wort erlaubt: „bis zum nächsten jf“. */
const FUELLWOERTER = new Set(['zum', 'zur', 'nächsten', 'naechsten', 'nächste', 'naechste']);
/** Termin mit der Person der Aufgabe (Hauptperson, sonst die delegierte). */
const PERSON_WOERTER = new Set(['jf', 'jourfixe', 'jour-fixe', '1:1', '1on1', '1-on-1', 'termin']);

type TerminArt = { typ: 'person' } | { typ: 'name'; pflicht: boolean };

const faltung = (s: string) => s.toLowerCase().normalize('NFD').replace(/\p{M}/gu, '').replace(/ß/g, 'ss').replace(/[,;.:]$/, '');

function terminArt(wort: string | undefined, termine: TerminLite[], personen: PersonLite[]): TerminArt | null {
  if (!wort) return null;
  const w = faltung(wort);
  if (PERSON_WOERTER.has(w) || PERSON_WOERTER.has(wort.toLowerCase())) return { typ: 'person' };
  if (w === 'weekly') return { typ: 'name', pflicht: true };
  return termineZuName(w, termine, personen, false).length ? { typ: 'name', pflicht: false } : null;
}

/**
 * Aktive Termine, deren Titel bzw. Runde so heißt. Getroffen wird der ganze Name, das Kürzel oder ein ganzes
 * Wort daraus („Weekly“ trifft „Weekly Führungskräfte“); `anfang` erlaubt zusätzlich den Namensanfang (ab 3 Zeichen).
 * Außer dem Titel zählen nur Namen von Runden, nicht einzelner Personen („bis Max“ bleibt Text); `allePersonen`
 * (bei „bis weekly“) lässt auch den Namen einer einzelnen Person zu.
 */
function termineZuName(q: string, termine: TerminLite[], personen: PersonLite[], anfang: boolean, allePersonen = false): TerminLite[] {
  const treffer: { t: TerminLite; rang: number }[] = [];
  for (const t of termine) {
    if (!t.aktiv) continue;
    const p = t.person_id != null ? personen.find((x) => x.id === t.person_id) : undefined;
    const runde = (p?.mitglieder?.length ?? 0) > 0;
    const namen = [t.titel, ...(p && (runde || allePersonen) ? [p.name, p.kuerzel] : [])].map((x) => faltung(x ?? '').trim()).filter(Boolean);
    let rang = 9;
    for (const n of namen) {
      if (n === q) rang = Math.min(rang, 0);
      else if (n.split(/[\s/–-]+/).includes(q)) rang = Math.min(rang, 1);
      else if (anfang && q.length >= 3 && n.startsWith(q)) rang = Math.min(rang, 2);
    }
    if (rang < 9) treffer.push({ t, rang });
  }
  const best = Math.min(...treffer.map((x) => x.rang));
  return treffer.filter((x) => x.rang === best).map((x) => x.t);
}

function loeseTerminFrist(
  tw: { wort: string; art: TerminArt },
  e: Erfassung,
  termine: TerminLite[],
  personen: PersonLite[],
  basis: string,
): TerminFrist {
  // „bis jf“ meint den nächsten Termin nach heute (heute selbst ist „heute“)
  const ab = plusTage(basis, 1);
  const personName = (id: number | null) => (id != null ? personen.find((p) => p.id === id)?.name : undefined);
  const name = (t: TerminLite) => t.titel || personName(t.person_id) || 'Termin';
  const ohne = (hinweis: string, n: string | null = null): TerminFrist => ({ wort: tw.wort, name: n, termin_id: null, datum: null, hinweis });
  const fruehester = (liste: TerminLite[]): TerminFrist => {
    let best: { t: TerminLite; datum: string } | null = null;
    for (const t of liste) {
      const n = naechsterTermin(t.regel, ab);
      if (n && (!best || n.datum < best.datum)) best = { t, datum: n.datum };
    }
    if (!best) return ohne(`${name(liste[0])} fällt in den nächsten Wochen aus; Fälligkeit bleibt leer`, name(liste[0]));
    return { wort: tw.wort, name: name(best.t), termin_id: best.t.id, datum: best.datum };
  };
  const aktive = termine.filter((t) => t.aktiv);

  if (tw.art.typ === 'name') {
    const liste = termineZuName(faltung(tw.wort), aktive, personen, true, tw.art.pflicht);
    if (!liste.length) return ohne(`Kein Regeltermin „${tw.wort}“ gefunden; Fälligkeit bleibt leer`);
    const namen = [...new Set(liste.map(name))];
    if (namen.length > 1) return ohne(`„bis ${tw.wort}“ ist nicht eindeutig (${namen.join(', ')}); Fälligkeit bleibt leer`);
    return fruehester(liste);
  }

  // Person der Aufgabe: Hauptperson, dann die delegierte, dann weitere
  const refs = personenDerErfassung(e);
  const kandidaten = [...new Set([refs[0]?.id, e.wartetAuf?.id, ...refs.slice(1).map((r) => r.id)].filter((x): x is number => x != null))];
  if (!kandidaten.length) {
    const neu = [...refs, ...(e.wartetAuf ? [e.wartetAuf] : [])].find((r) => r.id == null);
    return ohne(
      neu
        ? `„bis ${tw.wort}“: ${neu.roh} hat noch keinen Regeltermin; Fälligkeit bleibt leer`
        : `„bis ${tw.wort}“: keine Person angegeben (>Name, @Name oder +Name); Fälligkeit bleibt leer`,
    );
  }
  for (const id of kandidaten) {
    const eigene = aktive.filter((t) => t.person_id === id);
    if (eigene.length) return fruehester(eigene);
  }
  // „bis termin“: auch eine Runde, in der die Person Mitglied ist
  if (faltung(tw.wort) === 'termin') {
    for (const id of kandidaten) {
      const runden = new Set(personen.filter((p) => p.mitglieder?.includes(id)).map((p) => p.id));
      const liste = aktive.filter((t) => t.person_id != null && runden.has(t.person_id));
      if (liste.length) return fruehester(liste);
    }
  }
  return ohne(`Kein Regeltermin mit ${personName(kandidaten[0]) ?? 'dieser Person'}; Fälligkeit bleibt leer`);
}
