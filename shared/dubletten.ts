// Hinweis auf Doppeltes: Gibt es zu einem neuen Titel schon eine ähnliche Aufgabe?
//
// Reine Funktionen für Oberfläche (Schnellerfassung, Scan) und Server (MCP aufgabe_anlegen, Copilot-Import).
// Verglichen wird mit offenen und wartenden Aufgaben sowie mit Aufgaben, die in den letzten 14 Tagen erledigt
// wurden (als solche markiert). Titel werden normalisiert (Kleinschreibung, ohne Akzente und Satzzeichen, ohne
// Füllwörter und Kurzschrift-Zeichen) und als Wortmengen verglichen: Jaccard ab 0,6 oder ein Titel steckt mit
// mindestens 3 bedeutungstragenden Wörtern ganz im anderen. Gleiche Person hebt die Ähnlichkeit an.
// Vertrauliche Aufgaben werden mitverglichen; ihr Titel erscheint nur, wenn vertrauliche Inhalte sichtbar sind.

import type { Aufgabe, Status } from './types.ts';
import { datumText, erkenneDatum, tageZwischen } from './dates.ts';

/** Beliebiger Bezugstag, nur um Datumswörter (fr, morgen, kw3, 15.1.) aus Titeln zu erkennen. */
const BEZUG = '2026-01-01';

/** Ab dieser Ähnlichkeit (0–1) gibt es einen Hinweis. */
export const SCHWELLE = 0.6;
/** Erledigte Aufgaben so viele Tage zurück vergleichen. */
export const ERLEDIGT_TAGE = 14;
/** Zuschlag, wenn die neue und die bestehende Aufgabe eine Person teilen. */
export const PERSONEN_BONUS = 0.15;
/** Höchstens so viele Hinweise je Zeile. */
export const MAX_HINWEISE = 3;

/** Kleinschreibung ohne Akzente: „Prüfung“ → „prufung“, „ß“ → „ss“. */
const falte = (s: string) => s.toLowerCase().normalize('NFD').replace(/\p{M}/gu, '').replace(/ß/g, 'ss');

const STOPPWOERTER = new Set(
  (
    'der die das den dem des ein eine einen einem einer eines und oder aber sowie für fuer mit ohne von vom zu zum zur ' +
    'im in ins am an auf aus bei bis noch nicht nur ist sind war wird werden auch als nach über ueber unter um wegen ' +
    'bitte mal dazu hier da so wie was wer wo es er sie wir ich ihr mein meine dein deine sein seine unser unsere ' +
    'neu neue neuen neues klären klaeren erledigen machen todo'
  )
    .split(' ')
    .map(falte),
);

/** Leichte Stammform: häufige deutsche Endungen ab 6 Buchstaben abschneiden („Berichts“ → „bericht“). */
function stamm(w: string): string {
  if (w.length < 6) return w;
  for (const e of ['en', 'er', 'es', 'e', 's', 'n']) if (w.endsWith(e)) return w.slice(0, -e.length);
  return w;
}

/** Bedeutungstragende Wörter eines Titels (ohne Kurzschrift-Zeichen wie @Name, >Name, #tag, !, %w, *). */
export function titelWoerter(titel: string): string[] {
  const roh = titel
    .split(/\s+/)
    .filter((w) => w && !/^(?:@|>|→|->|\+|#|%|!|\*)/.test(w) && !erkenneDatum(w, BEZUG))
    .join(' ');
  const woerter = falte(roh)
    .split(/[^\p{L}\p{N}]+/u)
    .filter((w) => w.length >= 2 && !STOPPWOERTER.has(w))
    .map(stamm);
  return [...new Set(woerter)];
}

/** Ähnlichkeit zweier Wortmengen (0–1): Jaccard, ein ganz enthaltener Titel mit ≥ 3 Wörtern zählt mindestens 0,8. */
export function aehnlichkeit(a: string[], b: string[]): number {
  if (!a.length || !b.length) return 0;
  const A = new Set(a);
  const B = new Set(b);
  let gemeinsam = 0;
  for (const w of A) if (B.has(w)) gemeinsam++;
  const jaccard = gemeinsam / (A.size + B.size - gemeinsam);
  const kleiner = Math.min(A.size, B.size);
  return kleiner >= 3 && gemeinsam === kleiner ? Math.max(jaccard, 0.8) : jaccard;
}

export type DublettenAufgabe = Pick<Aufgabe, 'id' | 'titel' | 'status' | 'faellig' | 'erledigt_at' | 'vertraulich'> &
  Partial<Pick<Aufgabe, 'personen' | 'person_id' | 'wartet_auf_id' | 'nachhaken' | 'verdeckt'>>;

export interface Aehnliche {
  aufgabe: DublettenAufgabe;
  /** Ähnlichkeit 0–1 (mit Personen-Zuschlag) */
  wert: number;
  /** in den letzten 14 Tagen erledigt */
  erledigt: boolean;
  gleichePerson: boolean;
}

const istKandidat = (a: DublettenAufgabe, heute: string): boolean => {
  if (a.status === 'offen' || a.status === 'wartet') return true;
  if (a.status !== 'erledigt' || !a.erledigt_at) return false;
  return tageZwischen(a.erledigt_at.slice(0, 10), heute) <= ERLEDIGT_TAGE;
};

const personenVon = (a: { personen?: number[]; person_id?: number | null; wartet_auf_id?: number | null }): number[] => [
  ...(a.personen ?? (a.person_id != null ? [a.person_id] : [])),
  ...(a.wartet_auf_id != null ? [a.wartet_auf_id] : []),
];

/**
 * Ähnliche bestehende Aufgaben zu einem neuen Titel, die ähnlichsten zuerst (höchstens `max`).
 * `personen`: Personen der neuen Aufgabe (inkl. delegiert an) für den Zuschlag; `ohne`: Ids, die nicht zählen.
 * Verdeckte Aufgaben (Titel unbekannt) werden übersprungen.
 */
export function findeAehnliche(
  neu: { titel: string; personen?: (number | null)[] },
  aufgaben: DublettenAufgabe[],
  opt: { heute: string; max?: number; ohne?: number[]; schwelle?: number },
): Aehnliche[] {
  const woerter = titelWoerter(neu.titel);
  if (!woerter.length) return [];
  const eigene = new Set((neu.personen ?? []).filter((x): x is number => x != null));
  const ohne = new Set(opt.ohne ?? []);
  const aus: Aehnliche[] = [];
  for (const a of aufgaben) {
    if (ohne.has(a.id) || a.verdeckt || !istKandidat(a, opt.heute)) continue;
    let wert = aehnlichkeit(woerter, titelWoerter(a.titel));
    if (wert <= 0) continue;
    const gleichePerson = eigene.size > 0 && personenVon(a).some((p) => eigene.has(p));
    if (gleichePerson) wert = Math.min(1, wert + PERSONEN_BONUS);
    if (wert >= (opt.schwelle ?? SCHWELLE)) aus.push({ aufgabe: a, wert, erledigt: a.status === 'erledigt', gleichePerson });
  }
  return aus.sort((x, y) => y.wert - x.wert || y.aufgabe.id - x.aufgabe.id).slice(0, opt.max ?? MAX_HINWEISE);
}

const STATUS_TEXT: Record<Status, string> = { offen: 'offen', wartet: 'wartet', erledigt: 'erledigt', verworfen: 'verworfen' };

/** Titel für den Hinweis: bei vertraulichen nur, wenn vertrauliche Inhalte sichtbar sind. */
export function aehnlichTitel(a: Pick<DublettenAufgabe, 'titel' | 'vertraulich'>, zeigeVertraulich: boolean): string {
  return a.vertraulich && !zeigeVertraulich ? 'eine vertrauliche Aufgabe' : a.titel;
}

/**
 * Kurzbeschreibung für den Hinweis, z. B. „Bericht prüfen (offen, Max Muster, fällig Fr 18. Dez)“ oder
 * „eine vertrauliche Aufgabe (erledigt vor 3 Tagen)“.
 */
export function aehnlichText(
  x: Aehnliche,
  opt: { heute: string; zeigeVertraulich: boolean; personName?: (id: number) => string | undefined },
): string {
  const a = x.aufgabe;
  const verdeckt = a.vertraulich && !opt.zeigeVertraulich;
  const teile: string[] = [];
  if (x.erledigt && a.erledigt_at) {
    const tage = tageZwischen(a.erledigt_at.slice(0, 10), opt.heute);
    teile.push(tage <= 0 ? 'heute erledigt' : tage === 1 ? 'gestern erledigt' : `erledigt vor ${tage} Tagen`);
  } else teile.push(STATUS_TEXT[a.status]);
  if (!verdeckt) {
    const pid = a.wartet_auf_id ?? a.personen?.[0] ?? a.person_id ?? null;
    const name = pid != null ? opt.personName?.(pid) : undefined;
    if (name) teile.push(a.wartet_auf_id != null ? `bei ${name}` : name);
    if (!x.erledigt && a.faellig) teile.push(`fällig ${datumText(a.faellig, opt.heute)}`);
  }
  return `${aehnlichTitel(a, opt.zeigeVertraulich)} (${teile.join(', ')})`;
}

/** Kompakte Form für MCP und REST: id, Titel (oder verdeckt), Status, Ähnlichkeit in Prozent. */
export function aehnlichKompakt(x: Aehnliche, zeigeVertraulich: boolean): Record<string, unknown> {
  const a = x.aufgabe;
  const verdeckt = a.vertraulich && !zeigeVertraulich;
  return {
    id: a.id,
    titel: aehnlichTitel(a, zeigeVertraulich),
    status: a.status,
    ...(x.erledigt && a.erledigt_at ? { erledigt_am: a.erledigt_at.slice(0, 10) } : {}),
    ...(!verdeckt && a.faellig && !x.erledigt ? { faellig: a.faellig } : {}),
    ...(verdeckt ? { verdeckt: true } : {}),
    aehnlichkeit: Math.round(x.wert * 100),
    ...(x.gleichePerson ? { gleiche_person: true } : {}),
  };
}
