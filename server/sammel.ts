// Mehrfachauswahl mit Sammelaktionen: eine Aktion für bis zu 200 eigene Aufgaben in einer Transaktion.
// Jede Änderung läuft über dieselben Wege wie eine einzelne (repo.aendereAufgabe, repo.loescheAufgabe,
// insVorhaben), damit Wiederholung, Zuweisungen an Kollegen, Freigaben von Abhängigkeiten und das
// Protokoll über API-Token genauso greifen. Scheitert eine Aufgabe, wird nichts geändert.
// Vertrauliche Aufgaben: wie bei Einzeländerungen (API-Token ohne Recht „vertraulich“: 403).

import type { AlltagModul } from './alltag/basis.ts';
import type { McpHilfen, Werkzeug } from './mcp.ts';
import type { Doku } from './openapi.ts';
import type { AufgabeEingabe, Status } from '../shared/types.ts';
import { abgeschlossen } from '../shared/struktur.ts';
import { heute, plusWerktage } from '../shared/dates.ts';
import { nachhakDatum } from '../shared/nachhakfrist.ts';
import {
  MAX_SAMMEL,
  MAX_TOP3,
  SAMMEL_AKTIONEN,
  STAND_FELDER,
  verschobenesDatum,
  type SammelAktion,
  type SammelErgebnis,
  type SammelStand,
  type SammelWerte,
} from '../shared/sammel.ts';
import * as repo from './repo.ts';
import { Fehler, type Kontext } from './repo.ts';
import { funktionAn } from './funktionen.ts';
import { insVorhaben } from './alltag/vorhaben.ts';

const DATUM = /^\d{4}-\d{2}-\d{2}$/;

interface Zeile {
  id: number;
  status: Status;
  rolle: string;
  prio: number;
  faellig: string | null;
  fokus: string | null;
  wartet_auf_id: number | null;
  nachhaken: string | null;
  vertraulich: number;
  parent_id: number | null;
}

function pruefeIds(v: unknown): number[] {
  if (!Array.isArray(v) || v.some((x) => typeof x !== 'number' || !Number.isInteger(x) || x <= 0)) throw new Fehler(400, 'ids: Liste von Aufgaben-Ids erwartet');
  const liste = [...new Set(v as number[])];
  if (!liste.length) throw new Fehler(400, 'ids: mindestens eine Aufgabe auswählen');
  if (liste.length > MAX_SAMMEL) throw new Fehler(400, `Höchstens ${MAX_SAMMEL} Aufgaben auf einmal`);
  return liste;
}

function datumOderNull(feld: string, v: unknown): string | null {
  if (v === null || v === '') return null;
  if (typeof v !== 'string' || !DATUM.test(v)) throw new Fehler(400, `${feld}: YYYY-MM-DD oder null`);
  return v;
}

function ganzzahl(feld: string, v: unknown, min: number, max: number): number {
  if (typeof v !== 'number' || !Number.isInteger(v) || v < min || v > max) throw new Fehler(400, `${feld}: ganze Zahl von ${min} bis ${max}`);
  return v;
}

/** Eigene Aufgaben (nur Aufbau, nichts wird entschlüsselt); fremde oder unbekannte Ids: 404 mit Nennung. */
function leseZeilen(k: Kontext, ids: number[]): Map<number, Zeile> {
  const zeilen = new Map<number, Zeile>();
  const sql = k.db.prepare(
    'SELECT id, status, rolle, prio, faellig, fokus, wartet_auf_id, nachhaken, vertraulich, parent_id FROM tasks WHERE id = ? AND user_id = ?',
  );
  for (const id of ids) {
    const r = sql.get(id, k.userId) as Zeile | undefined;
    if (r) zeilen.set(id, { ...r, faellig: r.faellig ?? null, fokus: r.fokus ?? null, wartet_auf_id: r.wartet_auf_id ?? null, nachhaken: r.nachhaken ?? null, parent_id: r.parent_id ?? null });
  }
  const fehlen = ids.filter((id) => !zeilen.has(id));
  if (fehlen.length)
    throw new Fehler(404, `${fehlen.length === 1 ? 'Aufgabe' : 'Aufgaben'} nicht gefunden: ${fehlen.slice(0, 10).map((id) => `#${id}`).join(', ')}${fehlen.length > 10 ? ' …' : ''}. Nichts wurde geändert.`);
  return zeilen;
}

/** Fehler einer einzelnen Aufgabe mit Id und dem Hinweis, dass nichts geändert wurde. */
function mitId<T>(id: number, fn: () => T): T {
  try {
    return fn();
  } catch (err) {
    const status = err instanceof Fehler ? err.status : 500;
    throw new Fehler(status, `Aufgabe #${id}: ${(err as Error).message}. Nichts wurde geändert.`);
  }
}

/** Tiefe in der Eltern-Kette, damit Unteraufgaben vor ihren Eltern behandelt werden (Vorhaben). */
function tiefe(k: Kontext, id: number): number {
  let n = 0;
  let p = (k.db.prepare('SELECT parent_id FROM tasks WHERE id = ?').get(id) as { parent_id: number | null } | undefined)?.parent_id ?? null;
  while (p != null && n < 10) {
    n++;
    p = (k.db.prepare('SELECT parent_id FROM tasks WHERE id = ?').get(p) as { parent_id: number | null } | undefined)?.parent_id ?? null;
  }
  return n;
}

/** Vorheriger Stand der Felder, die sich ändern (für „Rückgängig“). */
function stand(z: Zeile, e: AufgabeEingabe): SammelStand {
  const s: SammelStand = { id: z.id };
  for (const f of STAND_FELDER) if (f in e) (s as unknown as Record<string, unknown>)[f] = z[f];
  return s;
}

function pruefeStand(v: unknown, ids: number[]): Map<number, AufgabeEingabe> {
  if (!Array.isArray(v)) throw new Fehler(400, 'werte.stand: Liste erwartet');
  const m = new Map<number, AufgabeEingabe>();
  for (const roh of v) {
    if (!roh || typeof roh !== 'object') throw new Fehler(400, 'werte.stand: Objekte erwartet');
    const s = roh as Record<string, unknown>;
    const id = s.id;
    if (typeof id !== 'number' || !ids.includes(id)) throw new Fehler(400, 'werte.stand: Id nicht unter ids');
    const e: Record<string, unknown> = {};
    for (const f of STAND_FELDER) if (f in s) e[f] = s[f];
    for (const f of Object.keys(s)) if (f !== 'id' && !(STAND_FELDER as readonly string[]).includes(f)) throw new Fehler(400, `werte.stand: Feld ${f} nicht erlaubt`);
    m.set(id, e as AufgabeEingabe);
  }
  return m;
}

/** Führt eine Sammelaktion aus. Alle Prüfungen vorab, die Änderungen in einer Transaktion. */
export function sammelAktion(k: Kontext, body: unknown): SammelErgebnis {
  if (!body || typeof body !== 'object' || Array.isArray(body)) throw new Fehler(400, 'Objekt erwartet');
  const b = body as Record<string, unknown>;
  const aktion = b.aktion as SammelAktion;
  if (!SAMMEL_AKTIONEN.includes(aktion)) throw new Fehler(400, `aktion: ${SAMMEL_AKTIONEN.join(', ')}`);
  const w = (b.werte ?? {}) as SammelWerte & Record<string, unknown>;
  if (typeof w !== 'object' || Array.isArray(w)) throw new Fehler(400, 'werte: Objekt erwartet');
  const ids = pruefeIds(b.ids);
  const zeilen = leseZeilen(k, ids);
  const tag = heute();

  // Vertrauliches mit einem Zugang ohne Recht „vertraulich“: wie bei der einzelnen Änderung, vorab für alle
  if (k.verdecken && ids.some((id) => zeilen.get(id)!.vertraulich === 1))
    throw new Fehler(403, 'Unter den ausgewählten Aufgaben ist eine vertrauliche; dieser API-Zugang hat kein Recht „vertraulich“. Nichts wurde geändert.');

  const geaendert: number[] = [];
  const uebersprungen: number[] = [];
  const vorher: SammelStand[] = [];
  let rueckgaengigMoeglich = true;
  const aktiv = (z: Zeile) => !abgeschlossen(z.status);

  // Je Aufgabe die Änderung bestimmen (undefined = überspringen)
  let aenderung: ((z: Zeile) => AufgabeEingabe | undefined) | null = null;
  switch (aktion) {
    case 'erledigen':
    case 'verwerfen': {
      const status = aktion === 'erledigen' ? 'erledigt' : 'verworfen';
      aenderung = (z) => (aktiv(z) ? { status } : undefined);
      break;
    }
    case 'verschieben': {
      if ('faellig' in w) {
        const f = datumOderNull('werte.faellig', w.faellig);
        aenderung = (z) => (z.faellig === f ? undefined : { faellig: f });
      } else {
        const tage = w.tage === undefined ? 0 : ganzzahl('werte.tage', w.tage, -3650, 3650);
        const monate = w.monate === undefined ? 0 : ganzzahl('werte.monate', w.monate, -120, 120);
        if (!tage && !monate) throw new Fehler(400, 'werte: faellig oder tage/monate angeben');
        aenderung = (z) => ({ faellig: verschobenesDatum(z.faellig, { tage, monate }, tag) });
      }
      break;
    }
    case 'delegieren': {
      if (typeof w.person_id !== 'number' || !Number.isInteger(w.person_id)) throw new Fehler(400, 'werte.person_id fehlt');
      const person = repo.holePerson(k, w.person_id);
      const nh = 'nachhaken' in w ? datumOderNull('werte.nachhaken', w.nachhaken) : undefined;
      if (w.zuweisen !== undefined && typeof w.zuweisen !== 'boolean') throw new Fehler(400, 'werte.zuweisen: true oder false');
      const zuweisen = w.zuweisen === true;
      if (zuweisen) rueckgaengigMoeglich = false;
      aenderung = (z) =>
        aktiv(z)
          ? {
              wartet_auf_id: person.id,
              nachhaken: nh !== undefined ? nh : (z.nachhaken ?? nachhakDatum(person, tag)),
              ...(zuweisen ? { zuweisen: true } : {}),
            }
          : undefined;
      break;
    }
    case 'rolle': {
      const r = typeof w.rolle === 'string' ? w.rolle.toUpperCase() : '';
      if (!repo.rollen(k).some((x) => x.code === r)) throw new Fehler(400, 'werte.rolle fehlt oder ist ungültig');
      aenderung = (z) => (z.rolle === r ? undefined : { rolle: r });
      break;
    }
    case 'prio': {
      const p = ganzzahl('werte.prio', w.prio, 0, 2) as 0 | 1 | 2;
      aenderung = (z) => (z.prio === p ? undefined : { prio: p });
      break;
    }
    case 'top3': {
      if (typeof w.an !== 'boolean') throw new Fehler(400, 'werte.an: true (setzen) oder false (entfernen)');
      const t = w.tag === undefined ? tag : datumOderNull('werte.tag', w.tag);
      if (!t) throw new Fehler(400, 'werte.tag: YYYY-MM-DD');
      if (w.an) {
        const dazu = ids.filter((id) => aktiv(zeilen.get(id)!) && zeilen.get(id)!.fokus !== t).length;
        const schon = (
          k.db.prepare("SELECT count(*) n FROM tasks WHERE user_id = ? AND fokus = ? AND status IN ('offen','wartet')").get(k.userId, t) as { n: number }
        ).n;
        if (schon + dazu > MAX_TOP3)
          throw new Fehler(400, `Höchstens ${MAX_TOP3} Top-Aufgaben am Tag, sonst ist es keine Priorität mehr (schon ${schon}, dazu ${dazu}). Nichts wurde geändert.`);
        aenderung = (z) => (aktiv(z) && z.fokus !== t ? { fokus: t } : undefined);
      } else aenderung = (z) => (z.fokus === t ? { fokus: null } : undefined);
      break;
    }
    case 'zuruecksetzen': {
      const m = pruefeStand(w.stand, ids);
      aenderung = (z) => m.get(z.id);
      rueckgaengigMoeglich = false;
      break;
    }
    case 'vorhaben': {
      if (!funktionAn(k, 'vorhaben')) throw new Fehler(403, 'Die Funktion „Vorhaben“ ist ausgeschaltet (Einstellungen → Funktionen).');
      const vertr = ids.filter((id) => zeilen.get(id)!.vertraulich === 1);
      if (vertr.length)
        throw new Fehler(
          400,
          `${vertr.length === 1 ? 'Eine ausgewählte Aufgabe ist' : `${vertr.length} ausgewählte Aufgaben sind`} vertraulich; vertrauliche Aufgaben lassen sich nicht in ein Vorhaben verschieben. Nichts wurde geändert.`,
        );
      if (typeof w.vorhaben_id !== 'number') throw new Fehler(400, 'werte.vorhaben_id fehlt');
      rueckgaengigMoeglich = false;
      break;
    }
    case 'loeschen':
      rueckgaengigMoeglich = false;
      break;
  }

  const vorherMaxId = (k.db.prepare('SELECT coalesce(max(id), 0) m FROM tasks').get() as { m: number }).m;

  repo.transaktion(k.db, () => {
    if (aktion === 'loeschen') {
      for (const id of ids) {
        // schon mitgelöscht? (kann nicht passieren, Unteraufgaben bleiben erhalten) – sicherheitshalber prüfen
        if (!k.db.prepare('SELECT 1 FROM tasks WHERE id = ? AND user_id = ?').get(id, k.userId)) continue;
        mitId(id, () => repo.loescheAufgabe(k, id));
        geaendert.push(id);
      }
      return;
    }
    if (aktion === 'vorhaben') {
      // Unteraufgaben zuerst, damit ihre Eltern danach ohne Unteraufgaben verschoben werden können
      const reihe = [...ids].sort((x, y) => tiefe(k, y) - tiefe(k, x));
      for (const id of reihe) {
        if (!aktiv(zeilen.get(id)!)) {
          uebersprungen.push(id);
          continue;
        }
        mitId(id, () => insVorhaben(k, id, { vorhaben_id: w.vorhaben_id, ...(w.meilenstein_id !== undefined ? { meilenstein_id: w.meilenstein_id } : {}) }));
        geaendert.push(id);
      }
      return;
    }
    for (const id of ids) {
      const z = zeilen.get(id)!;
      const e = aenderung!(z);
      if (!e) {
        uebersprungen.push(id);
        continue;
      }
      vorher.push(stand(z, e));
      mitId(id, () => repo.aendereAufgabe(k, id, e));
      geaendert.push(id);
    }
  });

  const neu =
    aktion === 'erledigen' && geaendert.length
      ? (
          k.db.prepare('SELECT id FROM tasks WHERE user_id = ? AND id > ? AND serie_id IS NOT NULL ORDER BY id').all(k.userId, vorherMaxId) as unknown as {
            id: number;
          }[]
        ).map((r) => r.id)
      : [];
  return {
    aktion,
    geaendert,
    uebersprungen,
    neu,
    rueckgaengig: rueckgaengigMoeglich && vorher.length ? { ids: vorher.map((s) => s.id), aktion: 'zuruecksetzen', werte: { stand: vorher } } : null,
  };
}

// ---------- REST ----------

const json = (schema: Record<string, unknown>, description = 'OK') => ({ description, content: { 'application/json': { schema } } });

const doku: Record<string, Doku> = {
  'POST /api/aufgaben/sammel': {
    tag: 'Aufgaben',
    summary: 'Sammelaktion: eine Aktion für mehrere eigene Aufgaben (Mehrfachauswahl), alles oder nichts',
    description: [
      `Body \`{ids, aktion, werte}\` mit höchstens ${MAX_SAMMEL} Ids. Läuft in einer Transaktion: Ist eine Id unbekannt oder scheitert eine Aufgabe, wird nichts geändert (Fehlermeldung nennt die Aufgabe).`,
      'Aktionen und werte: `erledigen`, `verwerfen` (Abgeschlossenes wird übersprungen; wiederkehrende Aufgaben legen ihre nächste an, siehe `neu`); ',
      '`verschieben` mit `faellig` (YYYY-MM-DD oder null) oder `tage`/`monate` relativ zur eigenen Fälligkeit (Überfälliges und Undatiertes ab heute); ',
      '`delegieren` mit `person_id`, optional `nachhaken` (sonst bleibt ein vorhandenes, sonst +3 Werktage) und `zuweisen` (in der App des verknüpften Kollegen); ',
      '`rolle` mit `rolle`; `prio` mit `prio` (0–2); `top3` mit `an` (true/false) und optional `tag` (höchstens 3 je Tag); ',
      '`vorhaben` mit `vorhaben_id`, optional `meilenstein_id` (nur bei eingeschalteter Funktion „Vorhaben“, nie für vertrauliche Aufgaben); `loeschen`; ',
      '`zuruecksetzen` mit `stand` (aus `rueckgaengig` einer vorigen Antwort). Vertrauliche Aufgaben mit API-Token ohne Recht „vertraulich“: 403.',
    ].join(''),
    body: {
      type: 'object',
      required: ['ids', 'aktion'],
      properties: {
        ids: { type: 'array', items: { type: 'integer' }, maxItems: MAX_SAMMEL },
        aktion: { type: 'string', enum: SAMMEL_AKTIONEN },
        werte: { type: 'object' },
      },
    },
    antwort: {
      200: json({
        type: 'object',
        properties: {
          aktion: { type: 'string' },
          geaendert: { type: 'array', items: { type: 'integer' } },
          uebersprungen: { type: 'array', items: { type: 'integer' } },
          neu: { type: 'array', items: { type: 'integer' }, description: 'neu angelegte Folgeaufgaben wiederkehrender Aufgaben' },
          rueckgaengig: { type: ['object', 'null'], description: 'Anfrage, die die Aktion zurücknimmt (nicht bei loeschen, vorhaben, zuweisen)' },
        },
      }),
    },
  },
};

// ---------- MCP ----------

const MCP_AKTIONEN: SammelAktion[] = SAMMEL_AKTIONEN.filter((a) => a !== 'loeschen' && a !== 'zuruecksetzen');

function werkzeuge(h: McpHilfen): Werkzeug[] {
  return [
    {
      name: 'aufgaben_sammel',
      title: 'Sammelaktion für mehrere Aufgaben',
      description: `Eine Aktion für mehrere Aufgaben auf einmal (höchstens ${MAX_SAMMEL} Ids), alles oder nichts: erledigen, verwerfen, verschieben (faellig oder plus_tage/plus_monate ab der eigenen Fälligkeit, Überfälliges ab heute), delegieren (person, optional nachhaken), rolle, prio (0–2), top3 (an true/false), vorhaben (vorhaben_id, optional meilenstein_id). Abgeschlossene Aufgaben werden bei erledigen, verwerfen, delegieren und top3 übersprungen. Vorher die Liste mit dem Benutzer abstimmen.`,
      recht: 'schreiben',
      schreibend: true,
      inputSchema: h.obj(
        {
          ids: { type: 'array', items: { type: 'integer' }, maxItems: MAX_SAMMEL, description: 'IDs der Aufgaben' },
          aktion: { type: 'string', enum: MCP_AKTIONEN },
          faellig: h.S.datumOderNull,
          plus_tage: { type: 'integer', description: 'verschieben: Tage ab der eigenen Fälligkeit' },
          plus_monate: { type: 'integer', description: 'verschieben: Monate ab der eigenen Fälligkeit' },
          person: h.S.person,
          nachhaken: h.S.datumOderNull,
          rolle: h.S.rolle,
          prio: { type: 'integer', enum: [0, 1, 2] },
          an: { type: 'boolean', description: 'top3: setzen (true) oder entfernen (false)' },
          vorhaben_id: { type: 'integer' },
          meilenstein_id: { type: 'integer' },
        },
        ['ids', 'aktion'],
      ),
      aufruf: (args, c) => {
        const tag = heute();
        const aktion = h.text(args, 'aktion', 30) as SammelAktion;
        if (!MCP_AKTIONEN.includes(aktion)) throw new Fehler(400, `aktion: ${MCP_AKTIONEN.join(', ')}`);
        const werte: SammelWerte = {};
        const faellig = h.datum(args, 'faellig', tag);
        if (faellig !== undefined) werte.faellig = faellig;
        const tage = h.zahl(args, 'plus_tage');
        if (tage !== undefined) werte.tage = tage;
        const monate = h.zahl(args, 'plus_monate');
        if (monate !== undefined) werte.monate = monate;
        if (args.person !== undefined && args.person !== null) {
          const p = h.personen(c.k).finde(args.person, 'person');
          if (p != null) werte.person_id = p;
        }
        const nh = h.datum(args, 'nachhaken', tag);
        if (nh !== undefined) werte.nachhaken = nh;
        const rolle = h.text(args, 'rolle', 1);
        if (rolle !== undefined) werte.rolle = rolle;
        const prio = h.zahl(args, 'prio');
        if (prio !== undefined) werte.prio = prio;
        const an = h.bool(args, 'an');
        if (an !== undefined) werte.an = an;
        const vid = h.zahl(args, 'vorhaben_id');
        if (vid !== undefined) werte.vorhaben_id = vid;
        const mid = h.zahl(args, 'meilenstein_id');
        if (mid !== undefined) werte.meilenstein_id = mid;
        const r = sammelAktion(c.k, { ids: args.ids, aktion, werte });
        return { aktion: r.aktion, geaendert: r.geaendert, uebersprungen: r.uebersprungen, ...(r.neu.length ? { neu_angelegt: r.neu } : {}) };
      },
    },
  ];
}

export const modul: AlltagModul = {
  name: 'sammel',
  doku,
  routen: (r) => {
    r.voll('POST', '/api/aufgaben/sammel', async (c) => ({ json: sammelAktion(c.k, await c.body()) }));
  },
  werkzeuge,
};
