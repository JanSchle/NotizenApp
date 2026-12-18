// Entscheidungslog: Entscheidungen mit Begründung, Beteiligten, Prüfdatum, Status und Folgeaufgaben
// (KONZEPT.md Abschnitt 21.1).
// - Tabelle entscheidungen: im Klartext nur Datum, Status, Prüfdatum und Bezüge (Person, Gespräch,
//   Aufgabe); Text, Begründung, entschieden von und Beteiligte als JSON in „inhalt“, verschlüsselt mit
//   dem Datenschlüssel des Benutzers (AAD „entscheidungen.inhalt:<userId>“).
// - Folgeaufgaben sind normale Aufgaben (Kurzschrift wie in der Schnellerfassung), verknüpft über
//   entscheidung_aufgaben; im Verlauf der Aufgabe steht der Verweis auf die Entscheidung.
// - Ersetzen legt eine neue Entscheidung an, die alte bekommt Status „ersetzt“ und den Verweis.
// - Gesprächsmodus: Entscheidungen im Protokoll werden beim Speichern zu Einträgen (entscheidungenAusProtokoll,
//   aufgerufen von gespraeche.ts).
// Stammt eine Entscheidung aus einer vertraulichen Aufgabe, sehen API-Tokens ohne Recht „vertraulich“
// nur Datum und Status und können sie nicht ändern.

import type { AlltagModul } from './basis.ts';
import type { McpHilfen } from '../mcp.ts';
import type { Person, Rolle } from '../../shared/types.ts';
import { heute, isoTag } from '../../shared/dates.ts';
import { parseErfassung, personenDerErfassung, type PersonRef } from '../../shared/parse.ts';
import type { ProtokollPunkt } from '../../shared/nachhaken.ts';
import { listeTermine } from './termine.ts';
import {
  istZuPruefen,
  MAX_BEGRUENDUNG,
  MAX_BETEILIGTE,
  MAX_ENTSCHEIDUNG_TEXT,
  MAX_FOLGEAUFGABEN,
  passtZurSuche,
  quelleText,
  deDatum,
  type Entscheidung,
  type EntscheidungAufgabe,
  type EntscheidungDetail,
  type EntscheidungStatus,
} from '../../shared/entscheidungen.ts';
import { entschluessele, verschluessele } from '../crypto.ts';
import * as repo from '../repo.ts';
import { Fehler, type Kontext } from '../repo.ts';

const FELD = 'entscheidungen.inhalt';
const enc = (k: Kontext, wert: string) => verschluessele(k.schluessel, wert, `${FELD}:${k.userId}`);
const dec = (k: Kontext, wert: string) => entschluessele(k.schluessel, wert, `${FELD}:${k.userId}`);
const DATUM = /^\d{4}-\d{2}-\d{2}$/;
const STATUS: EntscheidungStatus[] = ['gueltig', 'aufgehoben', 'ersetzt'];
const KEIN_ZUGRIFF = 'Entscheidung aus einer vertraulichen Aufgabe: Dieser API-Zugang hat kein Recht „vertraulich“';
const MAX_ENTSCHEIDUNGEN = 5000;

interface Inhalt {
  text: string;
  begruendung: string;
  entschieden_von: string;
  beteiligte: string[];
}

interface Zeile {
  id: number;
  datum: string;
  status: EntscheidungStatus;
  ersetzt_durch: number | null;
  pruefen_am: string | null;
  person_id: number | null;
  gespraech_id: number | null;
  aufgabe_id: number | null;
  inhalt: string;
  created_at: string;
  updated_at: string;
}

const SPALTEN = 'id, datum, status, ersetzt_durch, pruefen_am, person_id, gespraech_id, aufgabe_id, inhalt, created_at, updated_at';

function leseInhalt(k: Kontext, roh: string): Inhalt {
  try {
    const o = JSON.parse(dec(k, roh)) as Partial<Inhalt>;
    return {
      text: typeof o.text === 'string' ? o.text : '',
      begruendung: typeof o.begruendung === 'string' ? o.begruendung : '',
      entschieden_von: typeof o.entschieden_von === 'string' ? o.entschieden_von : '',
      beteiligte: Array.isArray(o.beteiligte) ? o.beteiligte.filter((x): x is string => typeof x === 'string') : [],
    };
  } catch {
    return { text: '(nicht lesbar)', begruendung: '', entschieden_von: '', beteiligte: [] };
  }
}

/** Ids vertraulicher Aufgaben (nur gebraucht, wenn der Zugang sie verdeckt). */
function vertraulicheIds(k: Kontext): Set<number> {
  if (!k.verdecken) return new Set();
  return new Set((k.db.prepare('SELECT id FROM tasks WHERE user_id = ? AND vertraulich = 1').all(k.userId) as { id: number }[]).map((r) => r.id));
}

/** Folgeaufgaben je Entscheidung (nur eigene Entscheidungen). */
function folgeIds(k: Kontext): Map<number, number[]> {
  const m = new Map<number, number[]>();
  const zeilen = k.db
    .prepare(
      'SELECT x.entscheidung_id AS e, x.task_id AS t FROM entscheidung_aufgaben x JOIN entscheidungen d ON d.id = x.entscheidung_id WHERE d.user_id = ? ORDER BY x.rowid',
    )
    .all(k.userId) as { e: number; t: number }[];
  for (const z of zeilen) m.set(z.e, [...(m.get(z.e) ?? []), z.t]);
  return m;
}

function zuEntscheidung(k: Kontext, r: Zeile, folgen: Map<number, number[]>, ersetzt: Map<number, number[]>, vertr: Set<number>): Entscheidung {
  const verdeckt = r.aufgabe_id != null && vertr.has(r.aufgabe_id);
  const inhalt = verdeckt ? { text: 'Vertraulich', begruendung: '', entschieden_von: '', beteiligte: [] } : leseInhalt(k, r.inhalt);
  return {
    id: r.id,
    datum: r.datum,
    status: r.status,
    ersetzt_durch: r.ersetzt_durch ?? null,
    ersetzt: ersetzt.get(r.id) ?? [],
    pruefen_am: r.pruefen_am ?? null,
    person_id: r.person_id ?? null,
    gespraech_id: r.gespraech_id ?? null,
    aufgabe_id: r.aufgabe_id ?? null,
    ...inhalt,
    aufgaben: folgen.get(r.id) ?? [],
    created_at: r.created_at,
    updated_at: r.updated_at,
    ...(verdeckt ? { verdeckt: true } : {}),
  };
}

export interface EntscheidungFilter {
  status?: EntscheidungStatus | 'alle';
  /** Person bzw. Runde (person_id) */
  person?: number;
  von?: string;
  bis?: string;
  /** nur gültige mit erreichtem Prüfdatum */
  zuPruefen?: boolean;
  /** Volltext über die entschlüsselten Inhalte */
  suche?: string;
  /** Quelle oder Folgeaufgabe */
  aufgabe?: number;
  /** Stichtag für „zu prüfen“ (Standard heute) */
  tag?: string;
}

/** Alle Entscheidungen des Benutzers nach Datum (neueste zuerst), gefiltert. */
export function listeEntscheidungen(k: Kontext, f: EntscheidungFilter = {}): Entscheidung[] {
  const zeilen = k.db.prepare(`SELECT ${SPALTEN} FROM entscheidungen WHERE user_id = ? ORDER BY datum DESC, id DESC`).all(k.userId) as unknown as Zeile[];
  if (!zeilen.length) return [];
  const folgen = folgeIds(k);
  const ersetzt = new Map<number, number[]>();
  for (const z of zeilen) if (z.ersetzt_durch != null) ersetzt.set(z.ersetzt_durch, [...(ersetzt.get(z.ersetzt_durch) ?? []), z.id]);
  const vertr = vertraulicheIds(k);
  const tag = f.tag ?? heute();
  const personen = f.suche ? new Map(repo.listePersonen(k).map((p) => [p.id, p.name])) : null;
  return zeilen
    .filter(
      (z) =>
        (!f.status || f.status === 'alle' || z.status === f.status) &&
        (f.person === undefined || z.person_id === f.person) &&
        (!f.von || z.datum >= f.von) &&
        (!f.bis || z.datum <= f.bis) &&
        (!f.zuPruefen || istZuPruefen(z, tag)),
    )
    .map((z) => zuEntscheidung(k, z, folgen, ersetzt, vertr))
    .filter(
      (e) =>
        (f.aufgabe === undefined || e.aufgabe_id === f.aufgabe || e.aufgaben.includes(f.aufgabe)) &&
        (!f.suche || (!e.verdeckt && passtZurSuche(e, f.suche, personen?.get(e.person_id ?? -1) ?? ''))),
    );
}

function zeile(k: Kontext, id: number): Zeile {
  const r = k.db.prepare(`SELECT ${SPALTEN} FROM entscheidungen WHERE id = ? AND user_id = ?`).get(id, k.userId) as Zeile | undefined;
  if (!r) throw new Fehler(404, 'Entscheidung nicht gefunden');
  return r;
}

export function holeEntscheidung(k: Kontext, id: number): EntscheidungDetail {
  const r = zeile(k, id);
  const ersetzt = (k.db.prepare('SELECT id FROM entscheidungen WHERE user_id = ? AND ersetzt_durch = ? ORDER BY id').all(k.userId, id) as { id: number }[]).map(
    (x) => x.id,
  );
  const e = zuEntscheidung(k, r, folgeIds(k), new Map([[id, ersetzt]]), vertraulicheIds(k));
  return { ...e, folgeaufgaben: folgeaufgabenVon(k, e.aufgaben) };
}

/** Titel und Status der Folgeaufgaben über die Liste des Zugangs (vertrauliche dort verdeckt). */
function folgeaufgabenVon(k: Kontext, ids: number[]): EntscheidungAufgabe[] {
  if (!ids.length) return [];
  const nachId = new Map(repo.listeAufgaben(k, { status: 'alle' }).map((a) => [a.id, a]));
  return ids
    .map((id) => nachId.get(id))
    .filter((a) => !!a)
    .map((a) => ({ id: a!.id, titel: a!.titel, status: a!.status, vertraulich: a!.vertraulich, ...(a!.verdeckt ? { verdeckt: true } : {}) }));
}

/** Wirft 403, wenn der Zugang die Quelle (vertrauliche Aufgabe) nicht sehen darf. */
function pruefeZugriff(k: Kontext, r: Pick<Zeile, 'aufgabe_id'>): void {
  if (k.verdecken && r.aufgabe_id != null && vertraulicheIds(k).has(r.aufgabe_id)) throw new Fehler(403, KEIN_ZUGRIFF);
}

// ---------- Eingaben ----------

export interface EntscheidungEingabe {
  text?: unknown;
  begruendung?: unknown;
  entschieden_von?: unknown;
  beteiligte?: unknown;
  datum?: unknown;
  pruefen_am?: unknown;
  status?: unknown;
  ersetzt_durch?: unknown;
  person_id?: unknown;
  gespraech_id?: unknown;
  aufgabe_id?: unknown;
}

const textFeld = (v: unknown, feld: string, max: number): string => {
  if (v === null) return '';
  if (typeof v !== 'string') throw new Fehler(400, `${feld}: Text erwartet`);
  if (v.length > max) throw new Fehler(400, `${feld}: höchstens ${max} Zeichen`);
  return v.trim();
};

const datumFeld = (v: unknown, feld: string): string => {
  if (typeof v !== 'string' || !DATUM.test(v) || Number.isNaN(Date.parse(v))) throw new Fehler(400, `${feld}: YYYY-MM-DD erwartet`);
  return v;
};

const idFeld = (v: unknown, feld: string): number => {
  if (typeof v !== 'number' || !Number.isInteger(v) || v < 1) throw new Fehler(400, `${feld}: Id erwartet`);
  return v;
};

/** Prüft Eingaben; liefert Spalten (inhalt verschlüsselt, mit dem alten Inhalt zusammengeführt). */
function spalten(k: Kontext, e: EntscheidungEingabe, alt: Zeile | null): Record<string, string | number | null> {
  if (!e || typeof e !== 'object' || Array.isArray(e)) throw new Fehler(400, 'Objekt erwartet');
  const s: Record<string, string | number | null> = {};
  const altInhalt = alt ? leseInhalt(k, alt.inhalt) : null;
  const inhalt: Inhalt = altInhalt ? { ...altInhalt } : { text: '', begruendung: '', entschieden_von: '', beteiligte: [] };
  let inhaltNeu = !alt;
  if (e.text !== undefined) {
    inhalt.text = textFeld(e.text, 'text', MAX_ENTSCHEIDUNG_TEXT);
    inhaltNeu = true;
  }
  if (!inhalt.text) throw new Fehler(400, 'text fehlt: Was wurde entschieden?');
  if (e.begruendung !== undefined) {
    inhalt.begruendung = textFeld(e.begruendung, 'begruendung', MAX_BEGRUENDUNG);
    inhaltNeu = true;
  }
  if (e.entschieden_von !== undefined) {
    inhalt.entschieden_von = textFeld(e.entschieden_von, 'entschieden_von', 100);
    inhaltNeu = true;
  }
  if (e.beteiligte !== undefined) {
    const v = e.beteiligte === null ? [] : e.beteiligte;
    if (!Array.isArray(v) || v.length > MAX_BETEILIGTE || v.some((x) => typeof x !== 'string' || x.length > 100))
      throw new Fehler(400, `beteiligte: Liste von Namen (höchstens ${MAX_BETEILIGTE})`);
    inhalt.beteiligte = [...new Set((v as string[]).map((x) => x.trim()).filter(Boolean))];
    inhaltNeu = true;
  }
  if (inhaltNeu) s.inhalt = enc(k, JSON.stringify(inhalt));

  if (e.datum !== undefined) s.datum = datumFeld(e.datum, 'datum');
  else if (!alt) s.datum = heute();
  if (e.pruefen_am !== undefined) s.pruefen_am = e.pruefen_am === null || e.pruefen_am === '' ? null : datumFeld(e.pruefen_am, 'pruefen_am');

  if (e.person_id !== undefined) {
    if (e.person_id !== null) repo.holePerson(k, idFeld(e.person_id, 'person_id')); // nur eigene Personen (404)
    s.person_id = e.person_id as number | null;
  }
  if (e.gespraech_id !== undefined) {
    if (e.gespraech_id !== null) {
      const g = k.db.prepare('SELECT id FROM gespraeche WHERE id = ? AND user_id = ?').get(idFeld(e.gespraech_id, 'gespraech_id'), k.userId);
      if (!g) throw new Fehler(404, 'Gespräch nicht gefunden');
    }
    s.gespraech_id = e.gespraech_id as number | null;
  }
  if (e.aufgabe_id !== undefined) {
    if (e.aufgabe_id !== null) repo.holeAufgabe(k, idFeld(e.aufgabe_id, 'aufgabe_id'));
    s.aufgabe_id = e.aufgabe_id as number | null;
    if (e.aufgabe_id !== null) pruefeZugriff(k, { aufgabe_id: e.aufgabe_id as number });
  }

  // Status und Verweis auf die neuere Entscheidung stimmig halten
  if (e.status !== undefined && !STATUS.includes(e.status as EntscheidungStatus)) throw new Fehler(400, 'status: gueltig, aufgehoben oder ersetzt');
  if (e.ersetzt_durch !== undefined) {
    if (e.ersetzt_durch === null) s.ersetzt_durch = null;
    else {
      const ziel = idFeld(e.ersetzt_durch, 'ersetzt_durch');
      if (alt && ziel === alt.id) throw new Fehler(400, 'ersetzt_durch: nicht sich selbst');
      zeile(k, ziel); // nur eigene (404)
      // keine Kreise: von der neueren Entscheidung aus darf der Weg nicht hierher zurückführen
      if (alt) {
        let x: number | null = ziel;
        for (let i = 0; x != null && i < 1000; i++) {
          if (x === alt.id) throw new Fehler(400, 'ersetzt_durch: ergäbe einen Kreis');
          x = (k.db.prepare('SELECT ersetzt_durch FROM entscheidungen WHERE id = ?').get(x) as { ersetzt_durch: number | null } | undefined)?.ersetzt_durch ?? null;
        }
      }
      s.ersetzt_durch = ziel;
    }
  }
  const status = (e.status as EntscheidungStatus | undefined) ?? (s.ersetzt_durch ? 'ersetzt' : (alt?.status ?? 'gueltig'));
  const verweis = s.ersetzt_durch !== undefined ? s.ersetzt_durch : (alt?.ersetzt_durch ?? null);
  if (status === 'ersetzt' && verweis == null) throw new Fehler(400, 'Status „ersetzt“ braucht ersetzt_durch (die neuere Entscheidung)');
  // gültig oder aufgehoben: kein Verweis auf eine neuere Entscheidung
  if (status !== 'ersetzt' && verweis != null) s.ersetzt_durch = null;
  if (!alt || status !== alt.status) s.status = status;
  return s;
}

export function erstelleEntscheidung(k: Kontext, e: EntscheidungEingabe): EntscheidungDetail {
  const anzahl = (k.db.prepare('SELECT COUNT(*) AS n FROM entscheidungen WHERE user_id = ?').get(k.userId) as { n: number }).n;
  if (anzahl >= MAX_ENTSCHEIDUNGEN) throw new Fehler(400, `Höchstens ${MAX_ENTSCHEIDUNGEN} Entscheidungen`);
  const s = { ...spalten(k, e, null), user_id: k.userId };
  const namen = Object.keys(s);
  const r = k.db
    .prepare(`INSERT INTO entscheidungen(${namen.join(', ')}) VALUES (${namen.map(() => '?').join(', ')}) RETURNING id`)
    .get(...Object.values(s)) as { id: number };
  return holeEntscheidung(k, r.id);
}

export function aendereEntscheidung(k: Kontext, id: number, e: EntscheidungEingabe): EntscheidungDetail {
  const alt = zeile(k, id);
  pruefeZugriff(k, alt);
  const s = spalten(k, e, alt);
  if (!Object.keys(s).length) return holeEntscheidung(k, id);
  s.updated_at = new Date().toISOString();
  k.db.prepare(`UPDATE entscheidungen SET ${Object.keys(s).map((x) => `${x} = ?`).join(', ')} WHERE id = ? AND user_id = ?`).run(...Object.values(s), id, k.userId);
  return holeEntscheidung(k, id);
}

export function loescheEntscheidung(k: Kontext, id: number): void {
  pruefeZugriff(k, zeile(k, id));
  repo.transaktion(k.db, () => {
    // was diese ersetzt hat, wird wieder gültig
    k.db.prepare("UPDATE entscheidungen SET status = 'gueltig', ersetzt_durch = NULL, updated_at = ? WHERE user_id = ? AND ersetzt_durch = ?").run(new Date().toISOString(), k.userId, id);
    k.db.prepare('DELETE FROM entscheidungen WHERE id = ? AND user_id = ?').run(id, k.userId);
  });
}

/**
 * Ersetzen: legt die neue Entscheidung an (Person, Quelle und Beteiligte ohne eigene Angabe von der alten)
 * und setzt die alte auf „ersetzt“ mit Verweis. Eine Transaktion.
 */
export function ersetzeEntscheidung(k: Kontext, id: number, neu: EntscheidungEingabe): { alt: EntscheidungDetail; neu: EntscheidungDetail } {
  const alt = zeile(k, id);
  pruefeZugriff(k, alt);
  if (alt.status === 'ersetzt') throw new Fehler(400, 'Diese Entscheidung ist schon ersetzt');
  const a = leseInhalt(k, alt.inhalt);
  const eingabe: EntscheidungEingabe = {
    person_id: alt.person_id,
    beteiligte: a.beteiligte,
    entschieden_von: a.entschieden_von,
    ...neu,
    status: 'gueltig',
    ersetzt_durch: null,
  };
  return repo.transaktion(k.db, () => {
    const n = erstelleEntscheidung(k, eingabe);
    aendereEntscheidung(k, id, { status: 'ersetzt', ersetzt_durch: n.id, pruefen_am: null });
    return { alt: holeEntscheidung(k, id), neu: holeEntscheidung(k, n.id) };
  });
}

/** Entscheidungen „zu prüfen“: gültige, deren Prüfdatum erreicht ist (älteste zuerst). */
export function zuPruefen(k: Kontext, tag = heute()): Entscheidung[] {
  return listeEntscheidungen(k, { zuPruefen: true, tag }).sort((a, b) => (a.pruefen_am ?? '').localeCompare(b.pruefen_am ?? '') || a.id - b.id);
}

// ---------- Folgeaufgaben ----------

const grossAnfang = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);

/** Legt aus Kurzschrift eine Aufgabe an (unbekannte Personen werden angelegt), wie die Schnellerfassung. */
function aufgabeAusKurzschrift(k: Kontext, kurz: string, rolle: Rolle | null): number {
  const personen = repo.listePersonen(k);
  const rollen = repo.rollen(k);
  const tag = heute();
  const x = parseErfassung(kurz, personen, tag, rollen, { termine: listeTermine(k) });
  const loese = (ref: PersonRef | null): number | null => {
    if (!ref) return null;
    if (ref.id != null) return ref.id;
    const name = grossAnfang(ref.roh);
    const da = repo.listePersonen(k).find((p) => p.name.toLowerCase() === name.toLowerCase());
    return da ? da.id : repo.erstellePerson(k, { name }).id;
  };
  const ids = [...new Set(personenDerErfassung(x).map((r) => loese(r)).filter((v): v is number => v != null))];
  const r = (x.rolle && !x.rolleGeschaetzt ? x.rolle : null) ?? rolle ?? x.rolle;
  if (!r) throw new Fehler(400, `Rolle fehlt: rolle (${rollen.map((y) => y.code).join(', ')}) angeben oder als erstes Wort der Kurzschrift`);
  const a = repo.erstelleAufgabe(k, {
    titel: x.titel || kurz.trim(),
    rolle: r,
    art: x.themen.length ? 'thema' : 'aufgabe',
    prio: x.prio,
    faellig: x.faellig,
    nachhaken: x.nachhaken,
    personen: ids,
    wartet_auf_id: loese(x.wartetAuf),
    tags: x.tags,
    fokus: x.fokus ? tag : null,
    wiederholung: x.wiederholung,
  });
  return a.id;
}

function verlaufVerweis(k: Kontext, e: Pick<Entscheidung, 'id' | 'datum' | 'text'>, taskId: number): void {
  const kurz = e.text.length > 120 ? `${e.text.slice(0, 117)}…` : e.text;
  repo.erstelleEintrag(k, taskId, `Folgeaufgabe der Entscheidung vom ${deDatum(e.datum)} (#${e.id}): ${kurz}`);
}

/**
 * Folgeaufgabe anlegen ({kurzschrift, rolle?}) oder eine vorhandene Aufgabe verknüpfen ({task_id}).
 * Die Aufgabe bekommt einen Verlaufseintrag mit dem Verweis auf die Entscheidung.
 */
export function folgeaufgabe(k: Kontext, id: number, b: { kurzschrift?: unknown; rolle?: unknown; task_id?: unknown }): EntscheidungDetail {
  const r = zeile(k, id);
  pruefeZugriff(k, r);
  if (!b || typeof b !== 'object') throw new Fehler(400, 'Objekt erwartet');
  const anzahl = (k.db.prepare('SELECT COUNT(*) AS n FROM entscheidung_aufgaben WHERE entscheidung_id = ?').get(id) as { n: number }).n;
  if (anzahl >= MAX_FOLGEAUFGABEN) throw new Fehler(400, `Höchstens ${MAX_FOLGEAUFGABEN} Folgeaufgaben je Entscheidung`);
  const e = { id, datum: r.datum, text: leseInhalt(k, r.inhalt).text };
  return repo.transaktion(k.db, () => {
    let taskId: number;
    if (b.task_id !== undefined) {
      taskId = idFeld(b.task_id, 'task_id');
      repo.holeAufgabe(k, taskId); // nur eigene (404)
    } else {
      const kurz = typeof b.kurzschrift === 'string' ? b.kurzschrift.trim() : '';
      if (!kurz) throw new Fehler(400, 'kurzschrift oder task_id angeben');
      if (kurz.length > 1000) throw new Fehler(400, 'kurzschrift ist zu lang');
      if (b.rolle !== undefined && b.rolle !== null && (typeof b.rolle !== 'string' || !repo.rollen(k).some((x) => x.code === b.rolle)))
        throw new Fehler(400, `rolle: eine von ${repo.rollen(k).map((x) => x.code).join(', ')}`);
      taskId = aufgabeAusKurzschrift(k, kurz, (b.rolle as Rolle | undefined) ?? null);
    }
    const neu = k.db.prepare('INSERT OR IGNORE INTO entscheidung_aufgaben(entscheidung_id, task_id) VALUES (?, ?)').run(id, taskId);
    if (Number(neu.changes) > 0) {
      try {
        verlaufVerweis(k, e, taskId);
      } catch (err) {
        // vertrauliche Aufgabe über einen Zugang ohne Recht: Verknüpfung ja, Verlauf nicht
        if (!(err instanceof Fehler && err.status === 403)) throw err;
      }
    }
    k.db.prepare('UPDATE entscheidungen SET updated_at = ? WHERE id = ?').run(new Date().toISOString(), id);
    return holeEntscheidung(k, id);
  });
}

export function folgeaufgabeLoesen(k: Kontext, id: number, taskId: number): EntscheidungDetail {
  pruefeZugriff(k, zeile(k, id));
  k.db.prepare('DELETE FROM entscheidung_aufgaben WHERE entscheidung_id = ? AND task_id = ?').run(id, taskId);
  return holeEntscheidung(k, id);
}

// ---------- Gesprächsmodus ----------

/**
 * Legt die Entscheidungen eines Gesprächsprotokolls an (Punkte ohne id): Text = titel, Begründung = notiz,
 * entschieden von = wer, Beteiligte = Teilnehmer, Datum = Beginn des Gesprächs. Liefert die Punkte mit id.
 * Läuft in der Transaktion des Aufrufers (gespraeche.ts).
 */
export function entscheidungenAusProtokoll(
  k: Kontext,
  g: { id: number; person_id: number | null; beginn: string },
  punkte: ProtokollPunkt[],
  teilnehmer: string[],
): ProtokollPunkt[] {
  const datum = isoTag(new Date(g.beginn));
  return punkte.map((p) => {
    if (p.id !== undefined) return p;
    const e = erstelleEntscheidung(k, {
      text: p.titel,
      begruendung: p.notiz ?? '',
      entschieden_von: p.wer ?? '',
      beteiligte: teilnehmer.slice(0, MAX_BETEILIGTE),
      datum,
      person_id: g.person_id,
      gespraech_id: g.id,
    });
    return { ...p, id: e.id };
  });
}

// ---------- REST ----------

const zahl = (v: string | null | undefined, feld: string) => {
  const n = Number(v);
  if (!Number.isInteger(n) || n < 1) throw new Fehler(400, `Ungültige ${feld}`);
  return n;
};

function filterAusQuery(q: URLSearchParams): EntscheidungFilter {
  const f: EntscheidungFilter = {};
  const status = q.get('status');
  if (status) {
    if (status !== 'alle' && !STATUS.includes(status as EntscheidungStatus)) throw new Fehler(400, 'status: gueltig, aufgehoben, ersetzt oder alle');
    f.status = status as EntscheidungFilter['status'];
  }
  const person = q.get('person');
  if (person) f.person = zahl(person, 'Person');
  for (const feld of ['von', 'bis'] as const) {
    const v = q.get(feld);
    if (v) f[feld] = datumFeld(v, feld);
  }
  const zp = q.get('zu_pruefen');
  if (zp === '1' || zp === 'true') f.zuPruefen = true;
  const suche = q.get('suche');
  if (suche) f.suche = suche.slice(0, 200);
  const aufgabe = q.get('aufgabe');
  if (aufgabe) f.aufgabe = zahl(aufgabe, 'Aufgabe');
  return f;
}

const json = (schema: Record<string, unknown>, description = 'OK') => ({ description, content: { 'application/json': { schema } } });
const ENTSCHEIDUNG = {
  type: 'object',
  properties: {
    id: { type: 'integer' },
    datum: { type: 'string', format: 'date' },
    status: { type: 'string', enum: STATUS },
    ersetzt_durch: { type: ['integer', 'null'] },
    ersetzt: { type: 'array', items: { type: 'integer' }, description: 'Entscheidungen, die diese ersetzt hat' },
    pruefen_am: { type: ['string', 'null'], format: 'date' },
    person_id: { type: ['integer', 'null'] },
    gespraech_id: { type: ['integer', 'null'] },
    aufgabe_id: { type: ['integer', 'null'] },
    text: { type: 'string' },
    begruendung: { type: 'string' },
    entschieden_von: { type: 'string' },
    beteiligte: { type: 'array', items: { type: 'string' } },
    aufgaben: { type: 'array', items: { type: 'integer' }, description: 'Ids der Folgeaufgaben' },
    verdeckt: { type: 'boolean', description: 'nur bei API-Token ohne Recht „vertraulich“, wenn die Quelle eine vertrauliche Aufgabe ist' },
  },
};
const DETAIL = {
  ...ENTSCHEIDUNG,
  properties: {
    ...ENTSCHEIDUNG.properties,
    folgeaufgaben: { type: 'array', items: { type: 'object', properties: { id: { type: 'integer' }, titel: { type: 'string' }, status: { type: 'string' } } } },
  },
};
const EINGABE = {
  type: 'object',
  properties: {
    text: { type: 'string', maxLength: MAX_ENTSCHEIDUNG_TEXT, description: 'Was wurde entschieden (Pflicht beim Anlegen)' },
    begruendung: { type: 'string', maxLength: MAX_BEGRUENDUNG },
    entschieden_von: { type: 'string', maxLength: 100, description: 'z. B. Chef, Runde oder ich' },
    beteiligte: { type: 'array', items: { type: 'string' }, maxItems: MAX_BETEILIGTE },
    datum: { type: 'string', format: 'date', description: 'Standard heute' },
    pruefen_am: { type: ['string', 'null'], format: 'date', description: 'Wiedervorlage; null entfernt' },
    status: { type: 'string', enum: STATUS },
    ersetzt_durch: { type: ['integer', 'null'], description: 'neuere Entscheidung (setzt Status „ersetzt“)' },
    person_id: { type: ['integer', 'null'], description: 'Person oder Runde' },
    gespraech_id: { type: ['integer', 'null'], description: 'Quelle: Gesprächsprotokoll' },
    aufgabe_id: { type: ['integer', 'null'], description: 'Quelle: Thema bzw. Aufgabe (z. B. Chef-Mappe)' },
  },
};

// ---------- MCP ----------

function kompakt(e: Entscheidung, personName: (id: number | null) => string | null, aufgabeKurz: (id: number) => unknown, tag: string) {
  return {
    id: e.id,
    datum: e.datum,
    text: e.text,
    status: e.status,
    ...(e.ersetzt_durch ? { ersetzt_durch: e.ersetzt_durch } : {}),
    ...(e.ersetzt.length ? { ersetzt: e.ersetzt } : {}),
    ...(e.pruefen_am ? { pruefen_am: e.pruefen_am } : {}),
    ...(istZuPruefen(e, tag) ? { zu_pruefen: true } : {}),
    ...(e.entschieden_von ? { entschieden_von: e.entschieden_von } : {}),
    ...(e.beteiligte.length ? { beteiligte: e.beteiligte } : {}),
    ...(e.begruendung ? { begruendung: e.begruendung } : {}),
    ...(e.person_id != null ? { person: personName(e.person_id) } : {}),
    quelle: quelleText(e),
    ...(e.gespraech_id != null ? { gespraech_id: e.gespraech_id } : {}),
    ...(e.aufgabe_id != null ? { aufgabe_id: e.aufgabe_id } : {}),
    ...(e.aufgaben.length ? { folgeaufgaben: e.aufgaben.map(aufgabeKurz) } : {}),
    ...(e.verdeckt ? { verdeckt: true } : {}),
  };
}

function mcpKontext(k: Kontext, h: McpHilfen) {
  const p = h.personen(k);
  const nachId = new Map(repo.listeAufgaben(k, { status: 'alle' }).map((a) => [a.id, a]));
  const aufgabeKurz = (id: number) => {
    const a = nachId.get(id);
    return a ? { id, titel: a.titel, status: a.status, ...(a.verdeckt ? { verdeckt: true } : {}) } : { id };
  };
  return { p, k: (e: Entscheidung) => kompakt(e, (id) => p.name(id), aufgabeKurz, heute()) };
}

/** Felder der MCP-Werkzeuge → Eingabe (Personen per Name, Datum auch als Kurzform). */
function eingabeAusArgs(args: Record<string, unknown>, h: McpHilfen, personen: { muss: (w: unknown, f: string) => Person }): EntscheidungEingabe {
  const tag = heute();
  const e: EntscheidungEingabe = {};
  for (const [feld, max] of [
    ['text', MAX_ENTSCHEIDUNG_TEXT],
    ['begruendung', MAX_BEGRUENDUNG],
    ['entschieden_von', 100],
  ] as const) {
    const v = h.text(args, feld, max);
    if (v !== undefined) e[feld] = v;
    else if (args[feld] === null) e[feld] = '';
  }
  if (args.beteiligte !== undefined) e.beteiligte = args.beteiligte;
  const d = h.datum(args, 'datum', tag);
  if (d) e.datum = d;
  const p = h.datum(args, 'pruefen_am', tag);
  if (p !== undefined) e.pruefen_am = p;
  if (args.person !== undefined) e.person_id = args.person === null || args.person === '' ? null : personen.muss(args.person, 'person').id;
  const a = h.zahl(args, 'aufgabe');
  if (a !== undefined) e.aufgabe_id = a;
  return e;
}

const FELDER = (h: McpHilfen) => ({
  text: { type: 'string', description: 'Was wurde entschieden' },
  begruendung: { type: ['string', 'null'] },
  entschieden_von: { type: ['string', 'null'], description: 'z. B. „Max Muster (Chef)“, „Weekly“ oder „ich“' },
  beteiligte: { type: ['array', 'null'], items: { type: 'string' }, maxItems: MAX_BETEILIGTE },
  datum: h.S.datum,
  pruefen_am: { ...h.S.datumOderNull, description: 'Wiedervorlage (YYYY-MM-DD oder Kurzform); null entfernt' },
  person: { type: ['string', 'integer', 'null'], description: 'Person oder Runde (Name, Kürzel oder ID); null löst' },
  aufgabe: { type: 'integer', description: 'Quelle: ID des Themas bzw. der Aufgabe' },
});

const FOLGE = {
  type: 'array',
  items: { type: 'string' },
  maxItems: MAX_FOLGEAUFGABEN,
  description: 'Folgeaufgaben als Kurzschrift wie bei aufgabe_anlegen, z. B. "S >Martina Richtlinie anpassen bis kw3"; ohne Rolle im Text gilt rolle',
};

function folgeAnlegen(k: Kontext, id: number, args: Record<string, unknown>): void {
  const liste = args.folgeaufgaben;
  if (liste === undefined || liste === null) return;
  if (!Array.isArray(liste) || liste.some((x) => typeof x !== 'string')) throw new Fehler(400, 'folgeaufgaben: Liste von Kurzschrift-Texten');
  for (const kurz of liste as string[]) folgeaufgabe(k, id, { kurzschrift: kurz, rolle: args.rolle });
}

export const modul: AlltagModul = {
  name: 'entscheidungen',

  routen: (r) => {
    r.voll('GET', '/api/entscheidungen', (c) => ({ json: listeEntscheidungen(c.k, filterAusQuery(c.query)) }));
    r.voll('GET', '/api/entscheidungen/:id', (c) => ({ json: holeEntscheidung(c.k, zahl(c.params.id, 'ID')) }));
    r.voll('POST', '/api/entscheidungen', async (c) => {
      const b = await c.body();
      if (!b || typeof b !== 'object' || Array.isArray(b)) throw new Fehler(400, 'Objekt erwartet');
      const { folgeaufgaben, rolle, ...felder } = b as EntscheidungEingabe & { folgeaufgaben?: unknown; rolle?: unknown };
      const neu = repo.transaktion(c.k.db, () => {
        const e = erstelleEntscheidung(c.k, felder);
        folgeAnlegen(c.k, e.id, { folgeaufgaben, rolle });
        return holeEntscheidung(c.k, e.id);
      });
      return { status: 201, json: neu };
    });
    r.voll('PATCH', '/api/entscheidungen/:id', async (c) => ({ json: aendereEntscheidung(c.k, zahl(c.params.id, 'ID'), await c.body()) }));
    r.voll('DELETE', '/api/entscheidungen/:id', (c) => {
      loescheEntscheidung(c.k, zahl(c.params.id, 'ID'));
      return { json: { ok: true } };
    });
    r.voll('POST', '/api/entscheidungen/:id/ersetzen', async (c) => ({ status: 201, json: ersetzeEntscheidung(c.k, zahl(c.params.id, 'ID'), await c.body()) }));
    r.voll('POST', '/api/entscheidungen/:id/aufgaben', async (c) => ({ status: 201, json: folgeaufgabe(c.k, zahl(c.params.id, 'ID'), await c.body()) }));
    r.voll('DELETE', '/api/entscheidungen/:id/aufgaben/:task', (c) => ({
      json: folgeaufgabeLoesen(c.k, zahl(c.params.id, 'ID'), zahl(c.params.task, 'Aufgabe')),
    }));
  },

  doku: {
    'GET /api/entscheidungen': {
      tag: 'Alltag',
      summary: 'Entscheidungslog (neueste zuerst), mit Filtern und Volltextsuche',
      description:
        'Inhalte (Text, Begründung, entschieden von, Beteiligte) sind verschlüsselt gespeichert und kommen entschlüsselt zurück. `zu_pruefen=1` liefert gültige Entscheidungen, deren Prüfdatum erreicht ist.',
      parameters: [
        { name: 'status', in: 'query', schema: { type: 'string', enum: [...STATUS, 'alle'], default: 'alle' } },
        { name: 'person', in: 'query', schema: { type: 'integer' }, description: 'Person oder Runde' },
        { name: 'von', in: 'query', schema: { type: 'string', format: 'date' } },
        { name: 'bis', in: 'query', schema: { type: 'string', format: 'date' } },
        { name: 'zu_pruefen', in: 'query', schema: { type: 'string', enum: ['1', 'true'] } },
        { name: 'suche', in: 'query', schema: { type: 'string', maxLength: 200 }, description: 'alle Wörter müssen vorkommen' },
        { name: 'aufgabe', in: 'query', schema: { type: 'integer' }, description: 'Quelle oder Folgeaufgabe' },
      ],
      antwort: { 200: json({ type: 'array', items: ENTSCHEIDUNG }) },
    },
    'GET /api/entscheidungen/{id}': {
      tag: 'Alltag',
      summary: 'Eine Entscheidung mit Folgeaufgaben',
      antwort: { 200: json(DETAIL) },
    },
    'POST /api/entscheidungen': {
      tag: 'Alltag',
      summary: 'Entscheidung anlegen, optional mit Folgeaufgaben (Kurzschrift)',
      description:
        '`text` ist Pflicht, `datum` ohne Angabe heute. `folgeaufgaben` (Liste von Kurzschrift-Texten wie in der Schnellerfassung) legt Aufgaben an und verknüpft sie; ohne Rolle im Text gilt `rolle`.',
      body: {
        ...EINGABE,
        required: ['text'],
        properties: { ...EINGABE.properties, folgeaufgaben: { type: 'array', items: { type: 'string' }, maxItems: MAX_FOLGEAUFGABEN }, rolle: { type: 'string' } },
      },
      antwort: { 201: json(DETAIL, 'Angelegt') },
    },
    'PATCH /api/entscheidungen/{id}': {
      tag: 'Alltag',
      summary: 'Entscheidung ändern, bestätigen (neues oder kein `pruefen_am`), aufheben (`status: aufgehoben`)',
      description: '`ersetzt_durch` setzt den Status „ersetzt“; `status: gueltig` oder `aufgehoben` löst den Verweis.',
      body: EINGABE,
      antwort: { 200: json(DETAIL) },
    },
    'DELETE /api/entscheidungen/{id}': {
      tag: 'Alltag',
      summary: 'Entscheidung löschen (Folgeaufgaben bleiben; was sie ersetzt hatte, wird wieder gültig)',
      antwort: { 200: json({ type: 'object', properties: { ok: { const: true } } }) },
    },
    'POST /api/entscheidungen/{id}/ersetzen': {
      tag: 'Alltag',
      summary: 'Durch eine neue Entscheidung ersetzen',
      description: 'Legt die neue Entscheidung an (Person, Beteiligte und entschieden von ohne Angabe von der alten) und setzt die alte auf „ersetzt“ mit Verweis.',
      body: { ...EINGABE, required: ['text'] },
      antwort: { 201: json({ type: 'object', properties: { alt: DETAIL, neu: DETAIL } }, 'Ersetzt') },
    },
    'POST /api/entscheidungen/{id}/aufgaben': {
      tag: 'Alltag',
      summary: 'Folgeaufgabe anlegen (Kurzschrift) oder vorhandene Aufgabe verknüpfen',
      body: {
        type: 'object',
        properties: {
          kurzschrift: { type: 'string', maxLength: 1000, description: 'z. B. "S >Martina Richtlinie anpassen bis kw3"' },
          rolle: { type: 'string', description: 'Rolle, falls nicht als erstes Wort der Kurzschrift' },
          task_id: { type: 'integer', description: 'statt kurzschrift: vorhandene Aufgabe verknüpfen' },
        },
      },
      antwort: { 201: json(DETAIL) },
    },
    'DELETE /api/entscheidungen/{id}/aufgaben/{task}': {
      tag: 'Alltag',
      summary: 'Verknüpfung mit einer Folgeaufgabe lösen (die Aufgabe bleibt)',
      antwort: { 200: json(DETAIL) },
    },
  },

  werkzeuge: (h) => [
    {
      name: 'entscheidungen',
      title: 'Entscheidungen',
      description:
        'Entscheidungslog: wer wann was entschieden hat, mit Begründung, Beteiligten, Status (gueltig, aufgehoben, ersetzt), Prüfdatum und Folgeaufgaben. Filter: suche (Volltext), status, person (Person oder Runde), von/bis (Datum der Entscheidung), zu_pruefen (gültig und Prüfdatum erreicht). Mit id eine einzelne Entscheidung.',
      recht: 'lesen',
      schreibend: false,
      inputSchema: h.obj({
        id: { type: 'integer', description: 'eine Entscheidung' },
        suche: { type: 'string' },
        status: { type: 'string', enum: [...STATUS, 'alle'], description: 'Standard alle' },
        person: h.S.person,
        von: h.S.datum,
        bis: h.S.datum,
        zu_pruefen: { type: 'boolean' },
        limit: { type: 'integer', minimum: 1, maximum: 200, description: 'Standard 50' },
      }),
      aufruf: (args, c) => {
        const x = mcpKontext(c.k, h);
        const id = h.zahl(args, 'id');
        if (id !== undefined) return x.k(holeEntscheidung(c.k, id));
        const tag = heute();
        const status = h.text(args, 'status', 20);
        if (status !== undefined && status !== 'alle' && !STATUS.includes(status as EntscheidungStatus)) throw new Fehler(400, 'status: gueltig, aufgehoben, ersetzt oder alle');
        const f: EntscheidungFilter = {
          status: status as EntscheidungFilter['status'],
          suche: h.text(args, 'suche', 200),
          zuPruefen: h.bool(args, 'zu_pruefen'),
          von: h.datum(args, 'von', tag) ?? undefined,
          bis: h.datum(args, 'bis', tag) ?? undefined,
        };
        if (args.person !== undefined && args.person !== null) f.person = x.p.muss(args.person, 'person').id;
        const liste = listeEntscheidungen(c.k, f);
        const limit = Math.min(200, Math.max(1, h.zahl(args, 'limit') ?? 50));
        return { anzahl: liste.length, entscheidungen: liste.slice(0, limit).map(x.k) };
      },
    },
    {
      name: 'entscheidung_anlegen',
      title: 'Entscheidung festhalten',
      description:
        'Hält eine Entscheidung fest: text (Pflicht), datum (Standard heute), entschieden_von, beteiligte, begruendung, person (Person oder Runde), pruefen_am (Wiedervorlage), aufgabe (Quelle, z. B. ein Thema der Chef-Mappe), folgeaufgaben als Kurzschrift. Inhalte werden verschlüsselt gespeichert.',
      recht: 'schreiben',
      schreibend: true,
      inputSchema: h.obj({ ...FELDER(h), folgeaufgaben: FOLGE, rolle: h.S.rolle }, ['text']),
      aufruf: (args, c) => {
        const x = mcpKontext(c.k, h);
        const e = eingabeAusArgs(args, h, x.p);
        const neu = repo.transaktion(c.k.db, () => {
          const n = erstelleEntscheidung(c.k, e);
          folgeAnlegen(c.k, n.id, args);
          return holeEntscheidung(c.k, n.id);
        });
        return { angelegt: mcpKontext(c.k, h).k(neu) };
      },
    },
    {
      name: 'entscheidung_aendern',
      title: 'Entscheidung ändern',
      description:
        'Ändert eine Entscheidung (per id): Felder wie bei entscheidung_anlegen, status (gueltig, aufgehoben), ersetzt_durch (Id einer neueren Entscheidung, setzt „ersetzt“), pruefen_am (bestätigen: neues Datum oder null). ersetzen: {text, begruendung?, …} legt eine neue Entscheidung an und setzt diese auf „ersetzt“. folgeaufgaben (Kurzschrift) legt weitere Folgeaufgaben an.',
      recht: 'schreiben',
      schreibend: true,
      inputSchema: h.obj(
        {
          id: { type: 'integer', description: 'Id der Entscheidung' },
          ...FELDER(h),
          status: { type: 'string', enum: STATUS },
          ersetzt_durch: { type: ['integer', 'null'] },
          ersetzen: { type: 'object', description: 'neue Entscheidung, die diese ersetzt: {text, begruendung?, entschieden_von?, beteiligte?, datum?, pruefen_am?}' },
          folgeaufgaben: FOLGE,
          rolle: h.S.rolle,
        },
        ['id'],
      ),
      aufruf: (args, c) => {
        const id = h.zahl(args, 'id')!;
        const x = mcpKontext(c.k, h);
        const e = eingabeAusArgs(args, h, x.p);
        if (args.status !== undefined) e.status = args.status;
        if (args.ersetzt_durch !== undefined) e.ersetzt_durch = args.ersetzt_durch;
        const ersetzen = args.ersetzen;
        if (ersetzen !== undefined && ersetzen !== null && (typeof ersetzen !== 'object' || Array.isArray(ersetzen))) throw new Fehler(400, 'ersetzen: Objekt erwartet');
        if (!Object.keys(e).length && !ersetzen && args.folgeaufgaben === undefined) throw new Fehler(400, 'Nichts zu ändern');
        const ergebnis = repo.transaktion(c.k.db, () => {
          if (Object.keys(e).length) aendereEntscheidung(c.k, id, e);
          let neu: EntscheidungDetail | null = null;
          if (ersetzen) neu = ersetzeEntscheidung(c.k, id, eingabeAusArgs(ersetzen as Record<string, unknown>, h, x.p)).neu;
          folgeAnlegen(c.k, neu?.id ?? id, args);
          return { alt: holeEntscheidung(c.k, id), neu: neu ? holeEntscheidung(c.k, neu.id) : null };
        });
        const y = mcpKontext(c.k, h);
        return { geaendert: y.k(ergebnis.alt), ...(ergebnis.neu ? { neu: y.k(ergebnis.neu) } : {}) };
      },
    },
  ],
};
