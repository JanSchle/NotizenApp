// Zusagen je Teilnehmer: nach einem Gespräch ein kopierfertiger Text für jede Person (bzw. jedes
// Mitglied einer Runde) mit genau ihren Punkten: im Gespräch an sie delegierte Aufgaben mit Termin,
// vertagte Themen für das nächste Gespräch, Entscheidungen und auf Wunsch ihre übrigen offenen
// delegierten Aufgaben (Überfälliges markiert). Anrede du/Sie wie beim Sammel-Nachhaken.
// Reine Funktionen, gemeinsam für Oberfläche und MCP.

import type { Aufgabe, Person } from './types.ts';
import { istRunde } from './types.ts';
import { isoTag } from './dates.ts';
import { tagMonat, wochentagTag, type Protokoll, type ProtokollPunkt } from './nachhaken.ts';

export const VERTRAULICHER_PUNKT = 'Vertraulicher Punkt';

export type ZusagenPerson = Pick<Person, 'id' | 'name' | 'kuerzel' | 'anrede' | 'mitglieder'>;
export type ZusagenAufgabe = Pick<Aufgabe, 'id' | 'titel' | 'status' | 'art' | 'faellig' | 'wartet_auf_id' | 'personen' | 'vertraulich' | 'created_at'> & {
  verdeckt?: boolean;
};

export interface ZusagenEingabe {
  protokoll: Protokoll;
  /** Person bzw. Runde des Gesprächs */
  person: ZusagenPerson;
  /** alle Personen (für die Mitglieder einer Runde und Namen im Protokoll) */
  personen: ZusagenPerson[];
  /** aktuelle Aufgaben (mindestens die aktiven und die im Gespräch angelegten) */
  aufgaben: ZusagenAufgabe[];
  /** Beginn des Gesprächs (ISO) */
  beginn: string;
  /** Anzeigename des Benutzers für den Gruß */
  absender: string;
  heute: string;
  /** übrige offene delegierte Aufgaben mitnehmen (Standard: ja) */
  offeneMitnehmen?: boolean;
  /** vertrauliche Titel zeigen (Standard: nein, dann „Vertraulicher Punkt“) */
  vertraulichZeigen?: boolean;
}

export interface ZusagePunkt {
  titel: string;
  faellig?: string | null;
  ueberfaellig?: boolean;
  wer?: string;
  notiz?: string;
}

export interface Zusage {
  person: { id: number; name: string };
  /** im Gespräch an die Person delegiert */
  neu: ZusagePunkt[];
  /** vertagte bzw. neu vorgemerkte Themen für das nächste Gespräch */
  themen: ZusagePunkt[];
  entscheidungen: ZusagePunkt[];
  /** übrige offene delegierte Aufgaben */
  offen: ZusagePunkt[];
  text: string;
}

const klein = (s: string) => s.trim().toLocaleLowerCase('de');

/** Passt ein Name aus dem Protokoll („wer“) zur Person? Voller Name, Kürzel oder Vorname. */
export function nameTrifft(wer: string | undefined, p: Pick<Person, 'name' | 'kuerzel'>): boolean {
  if (!wer?.trim()) return false;
  const w = klein(wer);
  return w === klein(p.name) || (!!p.kuerzel && w === klein(p.kuerzel)) || w === klein(p.name.split(/\s+/)[0] ?? '');
}

/** „Thema für Martina Muster“ (so legt der Gesprächsmodus neue Themen ins Protokoll) → „Martina Muster“. */
const themaFuer = (wer: string | undefined): string | undefined => /^Thema für (.+)$/i.exec(wer?.trim() ?? '')?.[1];

/** Teilnehmer, für die es Texte gibt: bei einer Runde die Mitglieder, sonst die Person. */
export function zusagenTeilnehmer(person: ZusagenPerson, personen: ZusagenPerson[]): ZusagenPerson[] {
  if (!istRunde(person)) return [person];
  return (person.mitglieder ?? []).map((id) => personen.find((x) => x.id === id)).filter((x): x is ZusagenPerson => !!x);
}

export function zusagenJeTeilnehmer(e: ZusagenEingabe): Zusage[] {
  const { protokoll: p, person, aufgaben, heute } = e;
  const zeigen = e.vertraulichZeigen ?? false;
  const runde = istRunde(person);
  const nachId = new Map(aufgaben.map((a) => [a.id, a]));
  const titelVon = (a: ZusagenAufgabe | undefined, roh: string) => (a && (a.verdeckt || (a.vertraulich && !zeigen)) ? VERTRAULICHER_PUNKT : roh.trim());
  const seit = Date.parse(e.beginn);

  /** Im Gespräch angelegte, an die Person delegierte Aufgabe zu einem neuen Punkt (Id oder gleicher Titel). */
  const aufgabeZu = (pt: ProtokollPunkt, t: ZusagenPerson): ZusagenAufgabe | undefined => {
    if (pt.id !== undefined) return nachId.get(pt.id);
    const kandidaten = aufgaben.filter(
      (a) => a.wartet_auf_id === t.id && klein(a.titel) === klein(pt.titel) && (Number.isNaN(seit) || Date.parse(a.created_at) >= seit - 60_000),
    );
    return kandidaten.sort((a, b) => b.created_at.localeCompare(a.created_at))[0];
  };

  const ergebnis: Zusage[] = [];
  for (const t of zusagenTeilnehmer(person, e.personen)) {
    const neueIds = new Set<number>();
    const neu: ZusagePunkt[] = [];
    const themen: ZusagePunkt[] = [];
    for (const pt of p.neu) {
      const fuer = themaFuer(pt.wer);
      if (fuer !== undefined) {
        // neues Thema fürs nächste Mal: bei der Person selbst oder (in einer Runde) bei der ganzen Runde
        if (nameTrifft(fuer, t) || nameTrifft(fuer, person)) {
          const a = pt.id !== undefined ? nachId.get(pt.id) : undefined;
          themen.push({ titel: titelVon(a, pt.titel) });
        }
        continue;
      }
      const a = aufgabeZu(pt, t);
      const fuerT = a ? a.wartet_auf_id === t.id : nameTrifft(pt.wer, t);
      if (!fuerT) continue;
      if (a) neueIds.add(a.id);
      neu.push({ titel: titelVon(a, pt.titel), faellig: a?.faellig ?? null });
    }
    for (const pt of p.vertagt) {
      // Runde: Punkte ohne „wer“ sind Themen der Runde und betreffen alle Mitglieder
      if (runde && pt.wer && !nameTrifft(pt.wer, t)) continue;
      themen.push({ titel: titelVon(pt.id !== undefined ? nachId.get(pt.id) : undefined, pt.titel) });
    }
    const entscheidungen: ZusagePunkt[] = (p.entscheidungen ?? []).map((x) => ({ titel: x.titel.trim(), ...(x.wer ? { wer: x.wer } : {}), ...(x.notiz ? { notiz: x.notiz } : {}) }));
    const offen: ZusagePunkt[] =
      e.offeneMitnehmen === false
        ? []
        : aufgaben
            .filter((a) => a.status === 'wartet' && a.wartet_auf_id === t.id && !neueIds.has(a.id))
            .sort((a, b) => (a.faellig ?? '9999').localeCompare(b.faellig ?? '9999') || a.id - b.id)
            .map((a) => ({ titel: titelVon(a, a.titel), faellig: a.faellig, ueberfaellig: !!a.faellig && a.faellig < heute }));
    if (!neu.length && !themen.length && !entscheidungen.length && !offen.length) continue;
    const z = { person: { id: t.id, name: t.name }, neu, themen, entscheidungen, offen };
    ergebnis.push({ ...z, text: zusagenText(z, t, { titel: p.titel, beginn: e.beginn, runde, absender: e.absender }) });
  }
  return ergebnis;
}

const bis = (x: ZusagePunkt) => (x.faellig ? ` (bis ${wochentagTag(x.faellig)}${x.ueberfaellig ? ', überfällig' : ''})` : '');

/** Kopierfertiger Text für eine Person. */
export function zusagenText(
  z: Pick<Zusage, 'neu' | 'themen' | 'entscheidungen' | 'offen'>,
  person: Pick<Person, 'name' | 'anrede'>,
  g: { titel: string; beginn: string; runde: boolean; absender: string },
): string {
  const sie = person.anrede === 'sie';
  const name = person.name.trim();
  const datum = tagMonat(isoTag(new Date(g.beginn)));
  const zeilen = [`Hallo ${sie ? name : name.split(/\s+/)[0]},`, ''];
  zeilen.push(g.runde ? `kurz zusammengefasst aus dem ${g.titel.trim()} am ${datum}:` : `kurz zusammengefasst aus unserem Gespräch am ${datum}:`);
  const block = (titel: string, punkte: string[]) => {
    if (punkte.length) zeilen.push('', titel, ...punkte.map((x) => `• ${x}`));
  };
  block(sie ? 'Ihre Aufgaben aus dem Gespräch:' : 'Deine Aufgaben aus dem Gespräch:', z.neu.map((x) => `${x.titel}${bis(x)}`));
  block(g.runde ? 'Für das nächste Mal vorgemerkt:' : 'Für unser nächstes Gespräch vorgemerkt:', z.themen.map((x) => x.titel));
  block(
    'Entscheidungen:',
    z.entscheidungen.map((x) => `${x.titel}${x.wer ? ` (entschieden von ${x.wer})` : ''}${x.notiz ? `, Begründung: ${x.notiz}` : ''}`),
  );
  block(sie ? 'Außerdem noch offen bei Ihnen:' : 'Außerdem noch offen bei dir:', z.offen.map((x) => `${x.titel}${bis(x)}`));
  zeilen.push('', sie ? 'Wenn etwas nicht passt, geben Sie mir bitte kurz Bescheid.' : 'Wenn etwas nicht passt, gib mir bitte kurz Bescheid.', '', 'Danke und Gruß', g.absender.trim());
  return zeilen.join('\n').trimEnd();
}

/** Alle Texte hintereinander, je Person mit Überschrift (für „Alle kopieren“). */
export function alleZusagenText(zusagen: Pick<Zusage, 'person' | 'text'>[]): string {
  return zusagen.map((z) => `--- ${z.person.name} ---\n${z.text}`).join('\n\n');
}
