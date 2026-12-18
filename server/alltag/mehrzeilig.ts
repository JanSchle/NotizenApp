// Mehrere Aufgaben auf einmal aus der Schnellerfassung: POST /api/aufgaben/zeilen.
//
// Jede Zeile wird wie in der App als Kurzschrift gelesen (shared/parse.ts), unbekannte Namen werden wie bei
// /api/schnell als Person angelegt. Zeilen mit Ebene > 0 werden Unteraufgaben der Zeile darüber
// (shared/mehrzeilig.ts). Alles in einer Transaktion: entweder entstehen alle Aufgaben oder keine.

import type { Aufgabe, AufgabeEingabe } from '../../shared/types.ts';
import { MAX_PERSONEN_JE_AUFGABE } from '../../shared/types.ts';
import { heute } from '../../shared/dates.ts';
import { parseErfassung, personenDerErfassung } from '../../shared/parse.ts';
import { nachhakDatum } from '../../shared/nachhakfrist.ts';
import { listeTermine } from './termine.ts';
import { MAX_ZEILEN, ohneAufzaehlung, ordneEbenen, zerlegeZeilen } from '../../shared/mehrzeilig.ts';
import { erstelleAufgabe, Fehler, rollen, transaktion, type Kontext } from '../repo.ts';
import { personenLoeser } from './schnell.ts';
import type { AlltagModul } from './basis.ts';
import type { Doku } from '../openapi.ts';

const MAX_ZEILE = 1000;

export interface ZeilenEingabe {
  /** Zeilen mit Kurzschrift; alternativ `text` (wird wie in der App zerlegt) */
  zeilen?: unknown;
  text?: unknown;
  /** Rolle für Zeilen ohne eigene Rolle */
  rolle?: unknown;
  /** Bezugstag für relative Daten (morgen, fr, +3), Standard heute */
  basis?: unknown;
  /** für Wiederholungen ohne Doppel: je Zeile wird „client_id-Nummer“ verwendet */
  client_id?: unknown;
}

export interface ZeilenErgebnis {
  ok: true;
  anzahl: number;
  aufgaben: Aufgabe[];
  neue_personen?: string[];
  /** z. B. „Zeile 2: Kein Regeltermin mit Max Muster; Fälligkeit bleibt leer“ (bis jf ohne passenden Termin) */
  hinweise?: string[];
}

/** Legt je Zeile eine Aufgabe an (Kurzschrift), Unteraufgaben über die Ebene. */
export function zeilenErfassen(k: Kontext, eingabe: ZeilenEingabe): ZeilenErgebnis {
  const rollenDefs = rollen(k);
  const pruefeRolle = (r: unknown, wo: string): string | null => {
    if (r === undefined || r === null || r === '') return null;
    const c = String(r).trim().toUpperCase();
    if (!rollenDefs.some((x) => x.code === c)) throw new Fehler(400, `${wo}Unbekannte Rolle „${String(r)}“. Möglich: ${rollenDefs.map((x) => x.code).join(', ')}`);
    return c;
  };

  let roh: { text: string; ebene: number; rolle: string | null }[];
  if (eingabe.zeilen !== undefined) {
    if (!Array.isArray(eingabe.zeilen)) throw new Fehler(400, 'zeilen muss eine Liste sein');
    roh = eingabe.zeilen.map((z, i) => {
      const o = typeof z === 'string' ? { text: z } : z && typeof z === 'object' ? (z as Record<string, unknown>) : null;
      if (!o || typeof o.text !== 'string') throw new Fehler(400, `Zeile ${i + 1}: Text fehlt`);
      const ebene = o.ebene === undefined ? 0 : Number(o.ebene);
      if (!Number.isInteger(ebene) || ebene < 0) throw new Fehler(400, `Zeile ${i + 1}: ungültige Ebene`);
      return { text: ohneAufzaehlung(o.text), ebene, rolle: pruefeRolle(o.rolle, `Zeile ${i + 1}: `) };
    });
  } else if (typeof eingabe.text === 'string') {
    roh = zerlegeZeilen(eingabe.text).map((z) => ({ text: z.text, ebene: z.ebene, rolle: null }));
  } else throw new Fehler(400, 'zeilen oder text fehlt');
  roh = roh.filter((z) => z.text.trim());
  if (!roh.length) throw new Fehler(400, 'Keine Zeile mit Text');
  if (roh.length > MAX_ZEILEN) throw new Fehler(400, `Höchstens ${MAX_ZEILEN} Zeilen auf einmal (geschickt: ${roh.length}). Bitte aufteilen.`);
  for (const [i, z] of roh.entries()) if (z.text.length > MAX_ZEILE) throw new Fehler(400, `Zeile ${i + 1} ist zu lang`);

  const standardRolle = pruefeRolle(eingabe.rolle, '');
  let tag = heute();
  if (eingabe.basis !== undefined && eingabe.basis !== null) {
    if (typeof eingabe.basis !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(eingabe.basis)) throw new Fehler(400, 'basis: Datum als YYYY-MM-DD');
    tag = eingabe.basis;
  }
  let clientId: string | null = null;
  if (eingabe.client_id !== undefined && eingabe.client_id !== null) {
    if (typeof eingabe.client_id !== 'string' || !/^[\w-]{8,56}$/.test(eingabe.client_id)) throw new Fehler(400, 'Ungültige client_id');
    clientId = eingabe.client_id;
  }
  const ordnung = ordneEbenen(roh.map((z) => z.ebene));

  return transaktion(k.db, () => {
    const p = personenLoeser(k);
    const termine = listeTermine(k);
    const angelegt: Aufgabe[] = [];
    const hinweise: string[] = [];
    for (const [i, z] of roh.entries()) {
      const x = parseErfassung(z.text, p.liste, tag, rollenDefs, { termine });
      if (x.terminFrist?.hinweis) hinweise.push(`Zeile ${i + 1}: ${x.terminFrist.hinweis}`);
      const titel = x.titel.trim(); // wie in der App: nur Kurzschrift ohne Titel wird abgelehnt
      if (!titel) throw new Fehler(400, `Zeile ${i + 1}: Bitte noch beschreiben, worum es geht`);
      const eltern = ordnung[i].eltern != null ? angelegt[ordnung[i].eltern!] : null;
      const rolle =
        (x.rolle && !x.rolleGeschaetzt ? x.rolle : null) ?? z.rolle ?? eltern?.rolle ?? standardRolle ?? (x.rolle || null);
      if (!rolle) throw new Fehler(400, `Zeile ${i + 1}: Bitte eine Rolle wählen (${rollenDefs.map((r) => r.code).join(', ')})`);
      const personen = [...new Set(personenDerErfassung(x).map((r) => p.ref(r)!))].slice(0, MAX_PERSONEN_JE_AUFGABE);
      const wartetAuf = p.ref(x.wartetAuf);
      const e: AufgabeEingabe & { client_id?: string } = {
        titel,
        rolle,
        art: x.themen.length ? 'thema' : 'aufgabe',
        prio: x.prio,
        faellig: x.faellig,
        nachhaken: wartetAuf ? (x.nachhaken ?? nachhakDatum(p.liste.find((y) => y.id === wartetAuf), tag)) : x.nachhaken,
        wartet_auf_id: wartetAuf,
        personen,
        tags: x.tags,
        fokus: x.fokus ? tag : null,
        wiederholung: x.wiederholung,
        ...(eltern ? { parent_id: eltern.id } : {}),
        ...(clientId ? { client_id: `${clientId}-${i}` } : {}),
      };
      angelegt.push(erstelleAufgabe(k, e));
    }
    return {
      ok: true,
      anzahl: angelegt.length,
      aufgaben: angelegt,
      ...(p.neu.length ? { neue_personen: p.neu } : {}),
      ...(hinweise.length ? { hinweise } : {}),
    };
  });
}

const doku: Record<string, Doku> = {
  'POST /api/aufgaben/zeilen': {
    tag: 'Aufgaben',
    summary: 'Mehrere Aufgaben auf einmal aus Kurzschrift-Zeilen anlegen',
    description:
      `Eine Aufgabe je Zeile, höchstens ${MAX_ZEILEN}. Jede Zeile wird als Kurzschrift gelesen (Rolle als erstes Wort, >Name, +Name, @Name, !, #tag, Datum); unbekannte Namen werden als Person angelegt. ` +
      'Body {"zeilen": [{"text": "…", "ebene": 0, "rolle": "S"}], "rolle": "S"} oder {"text": "mehrzeiliger Text"} (dann wie in der App zerlegt: Aufzählungszeichen weg, Einrückung bzw. ↳ = Unteraufgabe). ' +
      'ebene > 0 macht die Zeile zur Unteraufgabe der Zeile darüber (höchstens 3 Ebenen). Rolle: Kurzschrift > Feld rolle der Zeile > Eltern-Zeile > Feld rolle > aus der Person geschätzt; ohne Rolle 400, ebenso eine Zeile nur aus Kurzschrift ohne Titel. ' +
      'Alles oder nichts: bei einem Fehler entsteht keine Aufgabe. Mit client_id werden Wiederholungen erkannt.',
    body: {
      type: 'object',
      properties: {
        zeilen: {
          type: 'array',
          maxItems: MAX_ZEILEN,
          items: {
            oneOf: [
              { type: 'string' },
              {
                type: 'object',
                required: ['text'],
                properties: { text: { type: 'string', maxLength: MAX_ZEILE }, ebene: { type: 'integer', minimum: 0, maximum: 2 }, rolle: { type: 'string', pattern: '^[A-Za-z]$' } },
              },
            ],
          },
        },
        text: { type: 'string' },
        rolle: { type: 'string', pattern: '^[A-Za-z]$' },
        basis: { type: 'string', format: 'date' },
        client_id: { type: 'string', pattern: '^[\\w-]{8,56}$' },
      },
    },
    antwort: {
      201: {
        description: 'Angelegt',
        content: {
          'application/json': {
            schema: {
              type: 'object',
              properties: {
                ok: { const: true },
                anzahl: { type: 'integer' },
                aufgaben: { type: 'array', items: { $ref: '#/components/schemas/Aufgabe' } },
                neue_personen: { type: 'array', items: { type: 'string' } },
                hinweise: { type: 'array', items: { type: 'string' }, description: '„bis jf“ u. ä. ohne passenden Regeltermin: Fälligkeit blieb leer' },
              },
            },
          },
        },
      },
    },
  },
};

export const modul: AlltagModul = {
  name: 'mehrzeilig',
  doku,
  routen: (r) => {
    r.voll('POST', '/api/aufgaben/zeilen', async (c) => ({ status: 201, json: zeilenErfassen(c.k, await c.body()) }), 'schreiben');
  },
};
