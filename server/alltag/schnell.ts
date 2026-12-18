// Schnellerfassung für Siri, Kurzbefehle und das Teilen-Menü: POST /api/schnell.
//
// Der Text wird wie in der App als Kurzschrift gelesen (shared/parse.ts). Mehrzeiliger Text (z. B. eine
// geteilte Mail): die erste Zeile ist die Kurzschrift bzw. der Titel, der Rest wird die Notiz.
// Rolle: Kurzschrift (erstes Wort) > Feld rolle > aus der Person geschätzt > Einstellung alltag:schnell_rolle > erste Rolle.
// Antwort: JSON {ok, id, titel, antwort} oder bei Accept: text/plain nur der Satz, den Siri vorliest.

import type { IncomingMessage } from 'node:http';
import type { AufgabeEingabe, Person } from '../../shared/types.ts';
import { heute } from '../../shared/dates.ts';
import { findePerson, parseErfassung, personenDerErfassung, type PersonRef } from '../../shared/parse.ts';
import { nachhakDatum } from '../../shared/nachhakfrist.ts';
import { listeTermine } from './termine.ts';
import { einstellung, erstelleAufgabe, erstellePerson, Fehler, listePersonen, rollen, type Kontext } from '../repo.ts';
import { funktionAn } from '../funktionen.ts';
import type { AlltagModul } from './basis.ts';
import type { Antwort } from '../app.ts';
import type { Doku } from '../openapi.ts';

export const SCHNELL_ROLLE = 'alltag:schnell_rolle';
const MAX_TEXT = 20000;
const MAX_BODY = 64 * 1024;
const TITEL_MAX = 120;

export interface SchnellErgebnis {
  ok: true;
  id: number;
  titel: string;
  rolle: string;
  antwort: string;
  neue_personen?: string[];
}

/** Liest den Body als JSON ({text, rolle}), Formular (text=…) oder reinen Text. */
function leseEingabe(req: IncomingMessage): Promise<{ text: unknown; rolle?: unknown }> {
  return new Promise((ok, fehler) => {
    const teile: Buffer[] = [];
    let groesse = 0;
    req.on('data', (c: Buffer) => {
      groesse += c.length;
      if (groesse > MAX_BODY) {
        fehler(new Fehler(413, 'Text zu lang'));
        req.destroy();
      } else teile.push(c);
    });
    req.on('end', () => {
      const roh = Buffer.concat(teile).toString('utf8');
      const typ = String(req.headers['content-type'] ?? '').toLowerCase();
      if (typ.startsWith('application/json')) {
        try {
          const j = roh ? JSON.parse(roh) : {};
          if (!j || typeof j !== 'object' || Array.isArray(j)) return fehler(new Fehler(400, 'JSON-Objekt mit Feld text erwartet'));
          return ok(j);
        } catch {
          return fehler(new Fehler(400, 'Ungültiges JSON'));
        }
      }
      if (typ.startsWith('application/x-www-form-urlencoded')) {
        const f = new URLSearchParams(roh);
        return ok({ text: f.get('text') ?? '', rolle: f.get('rolle') ?? undefined });
      }
      if (typ.startsWith('text/plain') || !typ) return ok({ text: roh });
      fehler(new Fehler(415, 'Text als JSON {"text": "…"} oder text/plain senden'));
    });
    req.on('error', fehler);
  });
}

/** Kürzt an einer Wortgrenze. */
function kuerze(s: string, max: number): string {
  if (s.length <= max) return s;
  const schnitt = s.slice(0, max - 1);
  const leer = schnitt.lastIndexOf(' ');
  return `${(leer > max * 0.6 ? schnitt.slice(0, leer) : schnitt).trimEnd()} …`;
}

const deDatum = (iso: string) => `${Number(iso.slice(8, 10))}.${Number(iso.slice(5, 7))}.`;

/** Personen-Auflösung wie bei der Erfassung: bekannte finden, unbekannte Namen anlegen (auch für mehrzeilig.ts). */
export function personenLoeser(k: Kontext) {
  const liste: Person[] = listePersonen(k);
  const neu: string[] = [];
  const lege = (roh: string): number => {
    const name = roh.charAt(0).toUpperCase() + roh.slice(1);
    const da = findePerson(name, liste) ?? liste.find((p) => p.name.toLowerCase() === name.toLowerCase());
    if (da) return da.id;
    const p = erstellePerson(k, { name });
    liste.push(p);
    neu.push(p.name);
    return p.id;
  };
  return {
    liste,
    neu,
    ref: (r: PersonRef | null): number | null => (r ? (r.id ?? lege(r.roh.replace(/[.,:;!?]+$/, ''))) : null),
    name: (id: number | null) => (id == null ? null : (liste.find((p) => p.id === id)?.name ?? null)),
  };
}

/** Legt eine Aufgabe aus Text (Kurzschrift, ggf. mehrzeilig) an. */
export function schnellErfassen(k: Kontext, eingabe: { text: unknown; rolle?: unknown }, tag = heute()): SchnellErgebnis {
  if (!funktionAn(k, 'schnellerfassung'))
    throw new Fehler(403, 'Siri und Kurzbefehle sind ausgeschaltet. Einschalten in der App unter Einstellungen → Funktionen.');
  if (typeof eingabe.text !== 'string' || !eingabe.text.trim()) throw new Fehler(400, 'Kein Text. Bitte etwas diktieren oder teilen.');
  if (eingabe.text.length > MAX_TEXT) throw new Fehler(400, 'Text zu lang');
  const rollenDefs = rollen(k);
  let rolleFeld: string | undefined;
  if (eingabe.rolle !== undefined && eingabe.rolle !== null && eingabe.rolle !== '') {
    const r = String(eingabe.rolle).trim().toUpperCase();
    if (!rollenDefs.some((x) => x.code === r)) throw new Fehler(400, `Unbekannte Rolle „${String(eingabe.rolle)}“. Möglich: ${rollenDefs.map((x) => x.code).join(', ')}`);
    rolleFeld = r;
  }

  // erste nicht leere Zeile = Kurzschrift, der Rest = Notiz
  const zeilen = eingabe.text.replace(/\r\n?/g, '\n').split('\n');
  const erste = zeilen.findIndex((z) => z.trim());
  const kopf = zeilen[erste].trim();
  const rest = zeilen
    .slice(erste + 1)
    .join('\n')
    .trim();

  const p = personenLoeser(k);
  const x = parseErfassung(kopf, p.liste, tag, rollenDefs, { termine: listeTermine(k) });
  // Diktat endet oft mit einem Punkt: der gehört nicht in den Titel
  const vollerTitel = (x.titel || kopf).trim().replace(/(?<!\.)\.$/, '');
  const titel = kuerze(vollerTitel, TITEL_MAX);
  const notiz = [titel !== vollerTitel ? vollerTitel : '', rest].filter(Boolean).join('\n\n');

  const standard = einstellung(k, SCHNELL_ROLLE);
  const rolle =
    (x.rolle && !x.rolleGeschaetzt ? x.rolle : null) ??
    rolleFeld ??
    x.rolle ??
    (standard && rollenDefs.some((r) => r.code === standard) ? standard : null) ??
    rollenDefs[0].code;

  const personen = [...new Set(personenDerErfassung(x).map((r) => p.ref(r)!))];
  const wartetAuf = p.ref(x.wartetAuf);
  const e: AufgabeEingabe = {
    titel,
    rolle,
    notiz,
    art: x.themen.length ? 'thema' : 'aufgabe',
    prio: x.prio,
    faellig: x.faellig,
    nachhaken: wartetAuf ? (x.nachhaken ?? nachhakDatum(p.liste.find((y) => y.id === wartetAuf), tag)) : x.nachhaken,
    wartet_auf_id: wartetAuf,
    personen,
    tags: x.tags,
    fokus: x.fokus ? tag : null,
    wiederholung: x.wiederholung,
  };
  const a = erstelleAufgabe(k, e);

  // Satz für Siri: Titel, dazu Delegation, Thema und Fälligkeit
  const zusatz = [
    wartetAuf ? `delegiert an ${p.name(wartetAuf)}` : '',
    x.themen.length && personen[0] ? `Thema für ${p.name(personen[0])}` : '',
    !wartetAuf && x.faellig ? `fällig ${x.faellig === tag ? 'heute' : `am ${deDatum(x.faellig)}`}` : '',
    wartetAuf && a.nachhaken ? `nachhaken am ${deDatum(a.nachhaken)}` : '',
    // „bis jf“ ohne passenden Regeltermin: nicht still raten, sondern sagen
    x.terminFrist?.hinweis ? `ohne Fälligkeit, weil: ${x.terminFrist.hinweis.replace(/; Fälligkeit bleibt leer$/, '')}` : '',
  ].filter(Boolean);
  const antwort = `Notiert: ${titel}${zusatz.length ? `, ${zusatz.join(', ')}` : ''}.`;
  return { ok: true, id: a.id, titel: a.titel, rolle: a.rolle, antwort, ...(p.neu.length ? { neue_personen: p.neu } : {}) };
}

const willText = (req: IncomingMessage) => {
  const accept = String(req.headers.accept ?? '').toLowerCase();
  return accept.includes('text/plain') && !accept.includes('application/json');
};

const doku: Record<string, Doku> = {
  'POST /api/schnell': {
    tag: 'Aufgaben',
    summary: 'Schnellerfassung für Siri und Kurzbefehle: Text als Kurzschrift anlegen',
    description:
      'Sitzung oder API-Token mit Recht „schreiben“. Body JSON {"text": "…", "rolle": "S"} oder text/plain. Der Text wird wie in der App als Kurzschrift gelesen (>Name, +Name, @Name, !, #tag, Datum); unbekannte Namen werden als Person angelegt. ' +
      'Mehrzeilig: erste Zeile = Titel (gekürzt), der Rest = Notiz. Ohne Rolle gilt die Einstellung alltag:schnell_rolle, sonst die erste Rolle. ' +
      'Mit Accept: text/plain kommt nur der Antwortsatz („Notiert: …“), den Siri vorlesen kann, auch bei Fehlern. Ist die Funktion ausgeschaltet: 403.',
    body: {
      type: 'object',
      required: ['text'],
      properties: { text: { type: 'string', maxLength: MAX_TEXT }, rolle: { type: 'string', pattern: '^[A-Za-z]$' } },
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
                id: { type: 'integer' },
                titel: { type: 'string' },
                rolle: { type: 'string' },
                antwort: { type: 'string', description: 'z. B. „Notiert: Angebot prüfen, fällig am 18.12.“' },
                neue_personen: { type: 'array', items: { type: 'string' } },
              },
            },
          },
          'text/plain': { schema: { type: 'string' } },
        },
      },
    },
  },
};

export const modul: AlltagModul = {
  name: 'schnell',
  doku,
  routen: (r) => {
    r.voll(
      'POST',
      '/api/schnell',
      async (c): Promise<Antwort> => {
        const text = willText(c.req);
        try {
          if (!funktionAn(c.k, 'schnellerfassung')) schnellErfassen(c.k, { text: '' }); // wirft 403 mit Erklärung, ohne den Body zu lesen
          const e = schnellErfassen(c.k, await leseEingabe(c.req));
          return text ? { status: 201, text: e.antwort } : { status: 201, json: e };
        } catch (err) {
          // Siri liest auch Fehler vor: dann als Satz statt JSON
          if (text && err instanceof Fehler) return { status: err.status, text: `Nicht notiert: ${err.message}` };
          throw err;
        }
      },
      'schreiben',
    );
  },
};
