// Suche über alles: Entscheidungen, Vorhaben (mit Meilensteinen, gemeinsamen Aufgaben und Verlauf),
// Gesprächsprotokolle und Personalakte. Aufgaben durchsucht die App selbst (web/src/Suche.tsx).
//
// - Entschlüsselt wird nur über die Funktionen der jeweiligen Module (listeEntscheidungen, holeVorhaben,
//   holeGespraech, liste der Personalakte); die Regeln für Zugriff und Mitgliedschaft gelten dort.
// - Vergleich ohne Groß-/Kleinschreibung und Akzente, alle Wörter müssen vorkommen (shared/suche.ts).
// - Vertrauliches (Personalakte, Entscheidungen aus vertraulichen Aufgaben, bei API-Tokens auch
//   Gesprächsprotokolle) erscheint nur, wenn der Zugang es sehen darf: Sitzung mit offenem Auge
//   (Parameter vertrauliche, Standard 1) oder API-Token mit Recht „vertraulich“. Sonst zählt „verdeckt“:
//   in der Sitzung die ausgeblendeten Treffer, bei Tokens ohne Recht die nicht durchsuchten Einträge
//   (ein Token ohne Recht soll nicht per Suche abfragen können, was im Vertraulichen steht).
// - Ausgeschaltete Funktionen (Einstellungen → Funktionen) werden nicht durchsucht.

import type { AlltagModul } from './basis.ts';
import type { Doku } from '../openapi.ts';
import type { FunktionKey } from '../../shared/funktionen.ts';
import { ausschnitt, kuerze, passtAlle, suchWoerter } from '../../shared/suche.ts';
import { funktionAn } from '../funktionen.ts';
import * as repo from '../repo.ts';
import { Fehler, type Kontext } from '../repo.ts';
import { listeEntscheidungen } from './entscheidungen.ts';
import { holeVorhaben, listeVorhaben } from './vorhaben.ts';
import { holeGespraech, listeGespraeche } from './gespraeche.ts';
import { ART_NAMEN, liste as akteListe, STATUS_NAMEN } from './personalakte.ts';

export const BEREICHE = ['entscheidungen', 'vorhaben', 'gespraeche', 'personalakte'] as const;
export type Bereich = (typeof BEREICHE)[number];

/** Funktionsschalter je Bereich */
const FUNKTION: Record<Bereich, FunktionKey> = {
  entscheidungen: 'entscheidungen',
  vorhaben: 'vorhaben',
  gespraeche: 'gespraech',
  personalakte: 'personalakte',
};

export type TrefferArt = 'entscheidung' | 'vorhaben' | 'meilenstein' | 'vorhaben_aufgabe' | 'vorhaben_verlauf' | 'gespraech' | 'akte';

export interface Treffer {
  art: TrefferArt;
  id: number;
  /** bei Meilensteinen, Aufgaben und Verlauf eines Vorhabens */
  vorhaben_id?: number;
  /** bei Protokollen und der Personalakte */
  person_id?: number | null;
  titel: string;
  /** Zusammenhang, z. B. Name des Vorhabens oder der Person */
  kontext: string;
  /** etwa 160 Zeichen um den ersten Treffer */
  ausschnitt: string;
  /** YYYY-MM-DD (bei Zielen der Personalakte auch nur YYYY) */
  datum: string;
  /** Pfad in der App (Hash-Route), z. B. /entscheidungen/12 */
  link: string;
}

export interface BereichErgebnis {
  /** sichtbare Treffer insgesamt (treffer enthält höchstens MAX_TREFFER) */
  anzahl: number;
  /** ausgeblendete Treffer (Sitzung, Auge zu) bzw. nicht durchsuchte vertrauliche Einträge (Token ohne Recht) */
  verdeckt: number;
  treffer: Treffer[];
}

export interface SuchErgebnis {
  q: string;
  bereiche: Partial<Record<Bereich, BereichErgebnis>>;
  /** angefragte Bereiche, deren Funktion ausgeschaltet ist */
  aus: Bereich[];
}

export const MAX_TREFFER = 50;
const MAX_Q = 200;
const TITEL_MAX = 120;

/** Ein Kandidat: Titel (wird mit durchsucht), weitere Felder für Suche und Ausschnitt. */
interface Kandidat extends Omit<Treffer, 'ausschnitt'> {
  /** Felder für den Ausschnitt, in dieser Reihenfolge */
  felder: string[];
  /** nur durchsucht, nicht im Ausschnitt (z. B. Namen) */
  extra?: string[];
  /** vertraulicher Inhalt: nur, wenn Vertrauliches sichtbar ist */
  vertraulich?: boolean;
  /** Kontext ist das übergeordnete Vorhaben: mindestens ein Wort muss im eigenen Inhalt stehen */
  unterpunkt?: boolean;
}

interface Lauf {
  k: Kontext;
  woerter: string[];
  /** Vertrauliches durchsuchen und zeigen */
  sichtbar: boolean;
}

/** Kandidaten prüfen, sortieren (neueste zuerst) und kappen. `ungesucht` = vertrauliche Einträge, die gar nicht durchsucht wurden. */
function auswerten(l: Lauf, kandidaten: Kandidat[], ungesucht = 0): BereichErgebnis {
  let verdeckt = ungesucht;
  const gefunden: Treffer[] = [];
  for (const x of kandidaten) {
    const eigen = [x.titel, ...x.felder, ...(x.extra ?? [])].join('\n');
    if (!passtAlle(`${eigen}\n${x.kontext}`, l.woerter)) continue;
    // „Kranich“ soll das Vorhaben Kranich finden, nicht jeden seiner Meilensteine
    if (x.unterpunkt && !l.woerter.some((w) => passtAlle(eigen, [w]))) continue;
    if (x.vertraulich && !l.sichtbar) {
      verdeckt++;
      continue;
    }
    // Ausschnitt aus dem ersten Feld mit einem Treffer, sonst Anfang des ersten nichtleeren Feldes
    const felder = x.felder.filter((f) => f.trim());
    const mitTreffer = felder.find((f) => l.woerter.some((w) => passtAlle(f, [w])));
    const { felder: _f, extra: _e, vertraulich: _v, unterpunkt: _u, ...rest } = x;
    gefunden.push({ ...rest, ausschnitt: ausschnitt(mitTreffer ?? felder[0] ?? '', l.woerter) });
  }
  gefunden.sort((a, b) => b.datum.localeCompare(a.datum) || b.id - a.id);
  return { anzahl: gefunden.length, verdeckt, treffer: gefunden.slice(0, MAX_TREFFER) };
}

const personNamen = (k: Kontext) => new Map(repo.listePersonen(k).map((p) => [p.id, p.name]));

// ---------- Bereiche ----------

function sucheEntscheidungen(l: Lauf): BereichErgebnis {
  const namen = personNamen(l.k);
  const vertr = new Set(
    (l.k.db.prepare('SELECT id FROM tasks WHERE user_id = ? AND vertraulich = 1').all(l.k.userId) as { id: number }[]).map((r) => r.id),
  );
  let ungesucht = 0;
  const kandidaten: Kandidat[] = [];
  for (const e of listeEntscheidungen(l.k)) {
    // Token ohne Recht: Inhalt kommt verdeckt aus dem Modul und wird nicht durchsucht
    if (e.verdeckt) {
      ungesucht++;
      continue;
    }
    const person = e.person_id != null ? (namen.get(e.person_id) ?? '') : '';
    kandidaten.push({
      art: 'entscheidung',
      id: e.id,
      titel: kuerze(e.text, TITEL_MAX),
      kontext: person,
      datum: e.datum,
      link: `/entscheidungen/${e.id}`,
      felder: [e.text.length > TITEL_MAX ? e.text : '', e.begruendung, e.beteiligte.join(', ')],
      extra: [e.text, e.entschieden_von],
      vertraulich: e.aufgabe_id != null && vertr.has(e.aufgabe_id),
    });
  }
  return auswerten(l, kandidaten, ungesucht);
}

function sucheVorhaben(l: Lauf): BereichErgebnis {
  const kandidaten: Kandidat[] = [];
  // nur Vorhaben, in denen der Benutzer Mitglied ist (listeVorhaben und holeVorhaben prüfen das)
  for (const kurz of listeVorhaben(l.k, { status: 'alle' })) {
    const v = holeVorhaben(l.k, kurz.id);
    const link = `/vorhaben/${v.id}`;
    const geaendert = (l.k.db.prepare('SELECT updated_at FROM vorhaben WHERE id = ?').get(v.id) as { updated_at: string } | undefined)?.updated_at ?? '';
    kandidaten.push({
      art: 'vorhaben',
      id: v.id,
      titel: v.name,
      kontext: `verantwortlich: ${v.verantwortlich_name}`,
      datum: geaendert.slice(0, 10),
      link,
      felder: [v.ziel, v.ampel_kommentar],
    });
    for (const m of v.meilensteine)
      kandidaten.push({ art: 'meilenstein', id: m.id, vorhaben_id: v.id, titel: m.titel, kontext: v.name, datum: m.datum, link, felder: [m.notiz], unterpunkt: true });
    for (const a of v.aufgaben)
      kandidaten.push({
        art: 'vorhaben_aufgabe',
        id: a.id,
        vorhaben_id: v.id,
        titel: a.titel,
        kontext: v.name,
        datum: (a.erledigt_at ?? a.faellig ?? a.created_at).slice(0, 10),
        link,
        felder: [a.notiz],
        extra: [a.zustaendig_name],
        unterpunkt: true,
      });
    for (const x of v.verlauf) {
      if (x.art === 'system') continue; // technische Einträge (Mitglied hinzugefügt …)
      kandidaten.push({
        art: 'vorhaben_verlauf',
        id: x.id,
        vorhaben_id: v.id,
        titel: kuerze(x.text, TITEL_MAX),
        kontext: v.name,
        datum: x.datum,
        link,
        felder: [x.text.length > TITEL_MAX ? x.text : '', x.begruendung ?? ''],
        extra: [x.text, x.autor, x.entschieden_von ?? ''],
        unterpunkt: true,
      });
    }
  }
  return auswerten(l, kandidaten);
}

function sucheGespraeche(l: Lauf): BereichErgebnis {
  // Protokolle können Personalthemen enthalten: Tokens ohne Recht „vertraulich“ sehen keine Inhalte
  if (l.k.verdecken) return auswerten(l, [], listeGespraeche(l.k, undefined, 1).anzahl);
  const namen = personNamen(l.k);
  const ids = (l.k.db.prepare('SELECT id FROM gespraeche WHERE user_id = ? ORDER BY beginn DESC, id DESC').all(l.k.userId) as { id: number }[]).map((r) => r.id);
  const kandidaten: Kandidat[] = [];
  for (const id of ids) {
    const g = holeGespraech(l.k, id);
    const p = g.protokoll;
    if (!p) continue;
    const person = g.person_id != null ? (namen.get(g.person_id) ?? '') : '';
    const punkte = [...p.besprochen, ...p.vertagt, ...p.stand, ...p.neu, ...(p.entscheidungen ?? [])].map((x) =>
      [x.titel, x.notiz, x.wer ? `(${x.wer})` : ''].filter(Boolean).join(': '),
    );
    kandidaten.push({
      art: 'gespraech',
      id: g.id,
      person_id: g.person_id,
      titel: p.titel || (person ? `Gespräch mit ${person}` : 'Gespräch'),
      kontext: person,
      datum: g.beginn.slice(0, 10),
      link: g.person_id != null ? `/personen/${g.person_id}` : '/personen',
      felder: [...punkte, p.notizen, p.teilnehmer.join(', ')],
    });
  }
  return auswerten(l, kandidaten);
}

function sucheAkte(l: Lauf): BereichErgebnis {
  // Personalakte ist immer vertraulich; ohne Recht wird sie nicht entschlüsselt (pruefeZugriff im Modul)
  if (l.k.verdecken) {
    const n = (l.k.db.prepare('SELECT count(*) n FROM personalakte WHERE user_id = ?').get(l.k.userId) as { n: number }).n;
    return auswerten(l, [], n);
  }
  const namen = personNamen(l.k);
  const personen = (l.k.db.prepare('SELECT DISTINCT person_id FROM personalakte WHERE user_id = ?').all(l.k.userId) as { person_id: number }[]).map(
    (r) => r.person_id,
  );
  const kandidaten: Kandidat[] = [];
  for (const pid of personen) {
    let eintraege;
    try {
      eintraege = akteListe(l.k, pid);
    } catch (err) {
      if (err instanceof Fehler && err.status === 404) continue; // Person gibt es nicht mehr
      throw err;
    }
    const person = namen.get(pid) ?? '';
    for (const e of eintraege)
      kandidaten.push({
        art: 'akte',
        id: e.id,
        person_id: pid,
        titel: e.titel,
        kontext: [person, ART_NAMEN[e.art], e.status ? STATUS_NAMEN[e.status] : ''].filter(Boolean).join(' · '),
        datum: e.datum,
        link: `/personen/${pid}`,
        felder: [e.text],
        vertraulich: true,
      });
  }
  return auswerten(l, kandidaten);
}

const SUCHE: Record<Bereich, (l: Lauf) => BereichErgebnis> = {
  entscheidungen: sucheEntscheidungen,
  vorhaben: sucheVorhaben,
  gespraeche: sucheGespraeche,
  personalakte: sucheAkte,
};

// ---------- Einstieg ----------

/** Bereiche aus „a,b,c“ oder einer Liste; leer = alle. */
export function bereicheAus(roh: unknown): Bereich[] {
  if (roh === undefined || roh === null || roh === '') return [...BEREICHE];
  const liste = Array.isArray(roh) ? roh : typeof roh === 'string' ? roh.split(',') : null;
  if (!liste) throw new Fehler(400, `bereiche: ${BEREICHE.join(', ')}`);
  const aus = new Set<Bereich>();
  for (const x of liste) {
    const b = typeof x === 'string' ? x.trim() : '';
    if (!b) continue;
    if (!BEREICHE.includes(b as Bereich)) throw new Fehler(400, `bereiche: ${BEREICHE.join(', ')}`);
    aus.add(b as Bereich);
  }
  return aus.size ? BEREICHE.filter((b) => aus.has(b)) : [...BEREICHE];
}

/**
 * Sucht in den gewählten Bereichen. `vertraulicheZeigen`: Sitzung mit offenem Auge; für API-Tokens ohne
 * Recht „vertraulich“ (k.verdecken) ist Vertrauliches immer ausgeblendet.
 */
export function sucheAlles(k: Kontext, q: unknown, bereiche: Bereich[] = [...BEREICHE], vertraulicheZeigen = true): SuchErgebnis {
  if (typeof q !== 'string' || q.trim().length < 2) throw new Fehler(400, 'q: mindestens 2 Zeichen');
  if (q.length > MAX_Q) throw new Fehler(400, `q: höchstens ${MAX_Q} Zeichen`);
  const woerter = suchWoerter(q).slice(0, 20);
  const l: Lauf = { k, woerter, sichtbar: !k.verdecken && vertraulicheZeigen };
  const ergebnis: SuchErgebnis = { q: q.trim(), bereiche: {}, aus: [] };
  for (const b of bereiche) {
    if (!funktionAn(k, FUNKTION[b])) {
      ergebnis.aus.push(b);
      continue;
    }
    ergebnis.bereiche[b] = SUCHE[b](l);
  }
  return ergebnis;
}

/** Kompakte Form für MCP (ohne Links, leere Felder weggelassen). */
function kompakt(e: SuchErgebnis) {
  const bereiche: Record<string, unknown> = {};
  for (const [b, r] of Object.entries(e.bereiche)) {
    bereiche[b] = {
      anzahl: r.anzahl,
      ...(r.verdeckt ? { verdeckt: r.verdeckt } : {}),
      treffer: r.treffer.map((t) => ({
        art: t.art,
        id: t.id,
        ...(t.vorhaben_id !== undefined ? { vorhaben_id: t.vorhaben_id } : {}),
        ...(t.person_id != null ? { person_id: t.person_id } : {}),
        titel: t.titel,
        ...(t.kontext ? { kontext: t.kontext } : {}),
        ...(t.ausschnitt ? { ausschnitt: t.ausschnitt } : {}),
        datum: t.datum,
      })),
    };
  }
  return { suche: e.q, bereiche, ...(e.aus.length ? { ausgeschaltet: e.aus } : {}) };
}

// ---------- Modul ----------

const TREFFER_SCHEMA = {
  type: 'object',
  properties: {
    art: { type: 'string', enum: ['entscheidung', 'vorhaben', 'meilenstein', 'vorhaben_aufgabe', 'vorhaben_verlauf', 'gespraech', 'akte'] },
    id: { type: 'integer' },
    vorhaben_id: { type: 'integer', description: 'bei Meilensteinen, Aufgaben und Verlauf eines Vorhabens' },
    person_id: { type: ['integer', 'null'], description: 'bei Protokollen und der Personalakte' },
    titel: { type: 'string' },
    kontext: { type: 'string', description: 'z. B. Vorhaben oder Person' },
    ausschnitt: { type: 'string', description: 'etwa 160 Zeichen um den ersten Treffer' },
    datum: { type: 'string', description: 'YYYY-MM-DD (Ziele der Personalakte auch YYYY)' },
    link: { type: 'string', description: 'Pfad in der App, z. B. /entscheidungen/12' },
  },
};
const BEREICH_SCHEMA = {
  type: 'object',
  properties: {
    anzahl: { type: 'integer', description: 'sichtbare Treffer insgesamt' },
    verdeckt: { type: 'integer' },
    treffer: { type: 'array', maxItems: MAX_TREFFER, items: TREFFER_SCHEMA },
  },
};

const doku: Record<string, Doku> = {
  'GET /api/suche': {
    tag: 'Alltag',
    summary: 'Suche über Entscheidungen, Vorhaben, Gesprächsprotokolle und Personalakte (Aufgaben: GET /api/aufgaben)',
    description:
      'Ohne Groß-/Kleinschreibung und Akzente, alle Wörter müssen vorkommen. Je Bereich höchstens 50 Treffer, neueste zuerst. Vorhaben nur, in denen der Benutzer Mitglied ist. ' +
      'Vertrauliches (Personalakte, Entscheidungen aus vertraulichen Aufgaben; bei API-Tokens auch Gesprächsprotokolle) nur mit Recht „vertraulich“ bzw. in der Sitzung mit vertrauliche=1. ' +
      'Sonst zählt verdeckt die ausgeblendeten Treffer, bei API-Tokens ohne Recht die nicht durchsuchten Einträge. Bereiche ausgeschalteter Funktionen stehen in aus.',
    parameters: [
      { name: 'q', in: 'query', required: true, schema: { type: 'string', minLength: 2, maxLength: MAX_Q }, description: 'Suchbegriff(e)' },
      {
        name: 'bereiche',
        in: 'query',
        schema: { type: 'string' },
        description: `kommagetrennt: ${BEREICHE.join(', ')} (Standard alle)`,
      },
      {
        name: 'vertrauliche',
        in: 'query',
        schema: { type: 'string', enum: ['0', '1'], default: '1' },
        description: 'Sitzung: Vertrauliches durchsuchen (Auge oben rechts); API-Tokens ohne Recht „vertraulich“ nie',
      },
    ],
    antwort: {
      200: {
        description: 'OK',
        content: {
          'application/json': {
            schema: {
              type: 'object',
              properties: {
                q: { type: 'string' },
                bereiche: { type: 'object', properties: Object.fromEntries(BEREICHE.map((b) => [b, BEREICH_SCHEMA])) },
                aus: { type: 'array', items: { type: 'string', enum: [...BEREICHE] } },
              },
            },
          },
        },
      },
    },
  },
};

export const modul: AlltagModul = {
  name: 'suche',
  doku,
  routen: (r) => {
    r.voll('GET', '/api/suche', (c) => ({
      json: sucheAlles(c.k, c.query.get('q'), bereicheAus(c.query.get('bereiche')), c.query.get('vertrauliche') !== '0'),
    }));
  },
  werkzeuge: (h) => [
    {
      name: 'alles_suchen',
      title: 'Alles durchsuchen',
      description:
        'Sucht in Entscheidungen, Vorhaben (mit Meilensteinen, gemeinsamen Aufgaben und Verlauf), Gesprächsprotokollen und der Personalakte; Aufgaben selbst sucht aufgaben_suchen. Ohne Groß-/Kleinschreibung und Akzente, alle Wörter müssen vorkommen; je Bereich höchstens 50 Treffer, neueste zuerst. Vertrauliches nur mit Recht „vertraulich“, sonst nur als Zahl „verdeckt“.',
      recht: 'lesen',
      schreibend: false,
      inputSchema: h.obj(
        {
          suche: { type: 'string', minLength: 2, maxLength: MAX_Q, description: 'Suchbegriff(e)' },
          bereiche: { type: 'array', items: { type: 'string', enum: [...BEREICHE] }, description: 'Standard alle' },
        },
        ['suche'],
      ),
      aufruf: (args, c) => kompakt(sucheAlles(c.k, h.text(args, 'suche', MAX_Q), bereicheAus(args.bereiche))),
    },
  ],
};
