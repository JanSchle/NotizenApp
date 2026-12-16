// Regeltermin einer Person oder Runde (z. B. Weekly mittwochs 13:00, Jour fixe donnerstags 9:30),
// je Woche anpassbar: an einem anderen Tag bzw. zu einer anderen Uhrzeit, oder fällt aus.
// Gespeichert als JSON in termine.regel (keine Inhalte, nur Wochentag, Uhrzeit und Abweichungen).

import { ausIso, isoTag, plusTage, wochenStart } from './dates.ts';

export interface Abweichung {
  /** anderer Tag in derselben Woche (YYYY-MM-DD); fehlt: Regeltag */
  datum?: string;
  /** andere Uhrzeit (HH:MM); fehlt: Regeluhrzeit */
  uhrzeit?: string;
  /** Termin fällt diese Woche aus */
  ausfall?: boolean;
}

export interface Regeltermin {
  /** 1 = Montag … 7 = Sonntag */
  wochentag: number;
  /** HH:MM */
  uhrzeit: string;
  /** jede Woche (1) oder alle 2 Wochen (2), ab der Woche von `ab` */
  alle?: number;
  /** Bezugswoche für „alle 2 Wochen“ (Montag, YYYY-MM-DD) */
  ab?: string;
  /** Abweichungen je Woche, Schlüssel = Montag der Woche (YYYY-MM-DD) */
  abweichungen?: Record<string, Abweichung>;
}

/** Ein konkretes Vorkommen eines Regeltermins. */
export interface Vorkommen {
  datum: string;
  uhrzeit: string;
  /** diese Woche verschoben */
  abweichend: boolean;
}

export const WOCHENTAGE = ['', 'Montag', 'Dienstag', 'Mittwoch', 'Donnerstag', 'Freitag', 'Samstag', 'Sonntag'];
export const WOCHENTAGE_KURZ = ['', 'Mo', 'Di', 'Mi', 'Do', 'Fr', 'Sa', 'So'];
const DATUM = /^\d{4}-\d{2}-\d{2}$/;
const ZEIT = /^([01]\d|2[0-3]):[0-5]\d$/;
/** Höchstens so viele gespeicherte Abweichungen; ältere als 8 Wochen fallen beim Speichern weg. */
export const MAX_ABWEICHUNGEN = 60;

/** „13“, „13:0“, „9.30“, „09:30“ → „13:00“, „09:30“; sonst null. */
export function normiereUhrzeit(s: string): string | null {
  const m = /^(\d{1,2})(?:[:.](\d{1,2}))?$/.exec(s.trim());
  if (!m) return null;
  const z = `${m[1].padStart(2, '0')}:${(m[2] ?? '0').padStart(2, '0')}`;
  return ZEIT.test(z) ? z : null;
}

/** Prüft eine Regel aus API, MCP oder Oberfläche; wirft einen verständlichen Text. Alte Abweichungen fallen weg. */
export function pruefeRegeltermin(x: unknown, heute: string = isoTag(new Date())): Regeltermin {
  if (!x || typeof x !== 'object' || Array.isArray(x)) throw new Error('termin: Objekt mit wochentag und uhrzeit erwartet');
  const r = x as Record<string, unknown>;
  if (typeof r.wochentag !== 'number' || !Number.isInteger(r.wochentag) || r.wochentag < 1 || r.wochentag > 7)
    throw new Error('termin.wochentag: 1 (Montag) bis 7 (Sonntag)');
  const uhrzeit = typeof r.uhrzeit === 'string' ? normiereUhrzeit(r.uhrzeit) : null;
  if (!uhrzeit) throw new Error('termin.uhrzeit: HH:MM, z. B. 13:00');
  const t: Regeltermin = { wochentag: r.wochentag, uhrzeit };
  if (r.alle !== undefined && r.alle !== null && r.alle !== 1) {
    if (r.alle !== 2) throw new Error('termin.alle: 1 (jede Woche) oder 2 (alle 2 Wochen)');
    t.alle = 2;
    t.ab = typeof r.ab === 'string' && DATUM.test(r.ab) ? wochenStart(r.ab) : wochenStart(heute);
  }
  if (r.abweichungen !== undefined && r.abweichungen !== null) {
    if (typeof r.abweichungen !== 'object' || Array.isArray(r.abweichungen)) throw new Error('termin.abweichungen: Objekt je Woche');
    const grenze = plusTage(wochenStart(heute), -56);
    const liste: [string, Abweichung][] = [];
    for (const [woche, roh] of Object.entries(r.abweichungen as Record<string, unknown>)) {
      if (!DATUM.test(woche) || wochenStart(woche) !== woche) throw new Error(`termin.abweichungen: Schlüssel ist der Montag der Woche (YYYY-MM-DD), nicht „${woche}“`);
      if (woche < grenze) continue;
      liste.push([woche, pruefeAbweichung(woche, roh)]);
    }
    if (liste.length > MAX_ABWEICHUNGEN) throw new Error(`termin.abweichungen: höchstens ${MAX_ABWEICHUNGEN}`);
    if (liste.length) t.abweichungen = Object.fromEntries(liste.sort(([a], [b]) => a.localeCompare(b)));
  }
  return t;
}

export function pruefeAbweichung(woche: string, roh: unknown): Abweichung {
  if (!roh || typeof roh !== 'object' || Array.isArray(roh)) throw new Error('Abweichung: Objekt mit datum, uhrzeit oder ausfall');
  const a = roh as Record<string, unknown>;
  if (a.ausfall === true) return { ausfall: true };
  const x: Abweichung = {};
  if (a.datum !== undefined && a.datum !== null) {
    if (typeof a.datum !== 'string' || !DATUM.test(a.datum)) throw new Error('Abweichung.datum: YYYY-MM-DD');
    if (wochenStart(a.datum) !== woche) throw new Error('Abweichung.datum muss in derselben Woche liegen');
    x.datum = a.datum;
  }
  if (a.uhrzeit !== undefined && a.uhrzeit !== null) {
    const z = typeof a.uhrzeit === 'string' ? normiereUhrzeit(a.uhrzeit) : null;
    if (!z) throw new Error('Abweichung.uhrzeit: HH:MM');
    x.uhrzeit = z;
  }
  if (!x.datum && !x.uhrzeit) throw new Error('Abweichung: datum, uhrzeit oder ausfall angeben');
  return x;
}

/** Findet der Regeltermin in dieser Woche statt (Rhythmus)? */
function inWoche(t: Regeltermin, montag: string): boolean {
  if ((t.alle ?? 1) === 1 || !t.ab) return true;
  const wochen = Math.round((ausIso(montag).getTime() - ausIso(t.ab).getTime()) / (7 * 86400000));
  return ((wochen % 2) + 2) % 2 === 0;
}

/** Termin in der Woche, in der `tag` liegt (mit Abweichung); null, wenn er ausfällt oder nicht dran ist. */
export function terminInWoche(t: Regeltermin, tag: string): Vorkommen | null {
  const montag = wochenStart(tag);
  const a = t.abweichungen?.[montag];
  if (a?.ausfall) return null;
  if (!a && !inWoche(t, montag)) return null;
  return {
    datum: a?.datum ?? plusTage(montag, t.wochentag - 1),
    uhrzeit: a?.uhrzeit ?? t.uhrzeit,
    abweichend: !!a,
  };
}

/** Nächster Termin ab `tag` (heute eingeschlossen), höchstens 26 Wochen voraus. */
export function naechsterTermin(t: Regeltermin, tag: string): Vorkommen | null {
  for (let w = 0; w < 26; w++) {
    const x = terminInWoche(t, plusTage(tag, 7 * w));
    if (x && x.datum >= tag) return x;
  }
  return null;
}

/** Alle Termine im Zeitraum [von, bis] (für Kalender und Wochenplanung). */
export function termineIm(t: Regeltermin, von: string, bis: string): Vorkommen[] {
  const out: Vorkommen[] = [];
  for (let m = wochenStart(von); m <= bis; m = plusTage(m, 7)) {
    const x = terminInWoche(t, m);
    if (x && x.datum >= von && x.datum <= bis) out.push(x);
  }
  return out;
}

/** „mittwochs 13:00“, „alle 2 Wochen donnerstags 9:30“ */
export function regelText(t: Regeltermin): string {
  const tag = WOCHENTAGE[t.wochentag].toLowerCase() + 's';
  return `${t.alle === 2 ? 'alle 2 Wochen ' : ''}${tag} ${t.uhrzeit}`;
}

/** Setzt bzw. entfernt (null) die Abweichung einer Woche; liefert die neue Regel. */
export function mitAbweichung(t: Regeltermin, woche: string, a: Abweichung | null): Regeltermin {
  const montag = wochenStart(woche);
  const abw = { ...(t.abweichungen ?? {}) };
  if (a) abw[montag] = a;
  else delete abw[montag];
  const neu: Regeltermin = { ...t };
  if (Object.keys(abw).length) neu.abweichungen = abw;
  else delete neu.abweichungen;
  return neu;
}

const TAG_KURZ: Record<string, number> = { mo: 1, di: 2, mi: 3, do: 4, fr: 5, sa: 6, so: 7 };

/**
 * Kurzform wie „mi 13:00“, „Mittwoch 13 Uhr“, „do 9:30 alle 2 Wochen“, „14-täglich fr 10“ → Regel;
 * null, wenn Tag oder Uhrzeit fehlt.
 */
export function parseRegelKurz(s: string, heute?: string): Regeltermin | null {
  const t = s.toLowerCase();
  const tag = /\b(mo|di|mi|do|fr|sa|so)[a-zäöü]*\b/.exec(t);
  if (!tag) return null;
  const rest = t.replace(tag[0], ' ').replace(/alle\s*2\s*wochen|14[-\s]?täg\w*|zweiwöch\w*/g, ' ');
  const zeit = /\b(\d{1,2})(?:[:.](\d{2}))?\s*(?:uhr)?\b/.exec(rest);
  if (!zeit) return null;
  const alle = /alle\s*2|14[-\s]?täg|zweiwöch/.test(t) ? 2 : 1;
  try {
    return pruefeRegeltermin({ wochentag: TAG_KURZ[tag[1]], uhrzeit: `${zeit[1]}:${zeit[2] ?? '00'}`, alle }, heute);
  } catch {
    return null;
  }
}
