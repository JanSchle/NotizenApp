// Wochenplanung und Liegengebliebenes: MCP-Werkzeuge (nur lesen). Die Oberfläche speichert über
// /api/einstellungen (Schlüssel alltag:*), die Erinnerungs-Mail liest dieselben Einstellungen
// (server/erinnerung.ts). Gemeinsame Logik in shared/liegengeblieben.ts.

import type { AlltagModul } from './basis.ts';
import type { McpHilfen, Werkzeug } from '../mcp.ts';
import type { Aufgabe } from '../../shared/types.ts';
import { rollenDef } from '../../shared/types.ts';
import { heute } from '../../shared/dates.ts';
import { istAktiv, sortiere, sortiereNachhaken } from '../../shared/logik.ts';
import {
  LIEGEN_TAGE_KEY,
  PLANUNG_KEY,
  PLANUNG_TAG_KEY,
  ersterTag,
  istPlanungstag,
  liegenTage,
  liegengeblieben,
  planungTag,
  planungen,
  planungsWoche,
  planungsZeitraum,
  tageOhneBewegung,
  ZIEL_FOKUS_KEY,
  zielFokus,
} from '../../shared/liegengeblieben.ts';
import * as repo from '../repo.ts';
import { Fehler, type Kontext } from '../repo.ts';
import { funktionAn } from '../funktionen.ts';

/** Stand der Wochenplanung eines Benutzers an einem Tag. */
export function planungsStand(k: Kontext, tag: string) {
  const pt = planungTag(repo.einstellung(k, PLANUNG_TAG_KEY));
  const woche = planungsWoche(tag, pt);
  const am = planungen(repo.einstellung(k, PLANUNG_KEY))[woche] ?? null;
  return { planungstag: pt, woche, erledigt_am: am, ist_planungstag: istPlanungstag(tag, pt) };
}

function werkzeuge(h: McpHilfen): Werkzeug[] {
  const tageArg = (args: Record<string, unknown>, k: Kontext): number => {
    const t = h.zahl(args, 'tage');
    if (t === undefined) return liegenTage(repo.einstellung(k, LIEGEN_TAGE_KEY));
    if (!Number.isInteger(t) || t < 1 || t > 365) throw new Fehler(400, 'tage: ganze Zahl 1–365');
    return t;
  };

  return [
    {
      name: 'liegengeblieben',
      title: 'Liegengebliebenes',
      description:
        'Offene Aufgaben (ohne Gesprächsthemen und Delegiertes), an denen sich seit mindestens „tage“ Tagen nichts getan hat; die ältesten zuerst. Ausgenommen: Fälligkeit in der Zukunft, Top 3 von heute und Aufgaben mit ruhe_bis in der Zukunft. Nachfrage aussetzen: aufgabe_aendern mit ruhe_bis (z. B. +30).',
      recht: 'lesen',
      schreibend: false,
      inputSchema: h.obj({
        tage: { type: 'integer', minimum: 1, maximum: 365, description: 'Schwelle in Tagen; Standard die Einstellung des Benutzers (7, 14, 21 oder 30, sonst 14)' },
        datum: { ...h.S.datum, description: 'Stichtag, Standard heute' },
      }),
      aufruf: (args, c) => {
        const tag = h.datum(args, 'datum', heute()) ?? heute();
        const tage = tageArg(args, c.k);
        const p = h.personen(c.k);
        const liste = liegengeblieben(repo.listeAufgaben(c.k, { status: 'offen' }), tag, tage);
        return {
          datum: tag,
          tage,
          anzahl: liste.length,
          aufgaben: liste.map((a) => ({ ...h.kompakt(a, p, tag, 200), ohne_bewegung_seit_tagen: tageOhneBewegung(a, tag) })),
        };
      },
    },
    {
      name: 'wochenplanung',
      title: 'Wochenplanung',
      description:
        'Alles für die Wochenplanung (15 Minuten): Überfälliges, Wartet auf (nach Person, mit fälligem Nachhaken), Liegengebliebenes, Wochenziele je Rolle, in der geplanten Woche Fälliges, Personen mit offenen Gesprächsthemen, Top 3 des ersten Tages und ob die Planung der Woche schon gemacht ist. Planungstag Montag (laufende Woche) oder Freitag (nächste Woche) laut Einstellung.',
      recht: 'lesen',
      schreibend: false,
      inputSchema: h.obj({ datum: { ...h.S.datum, description: 'Stichtag, Standard heute' } }),
      aufruf: (args, c) => {
        const tag = h.datum(args, 'datum', heute()) ?? heute();
        const stand = planungsStand(c.k, tag);
        const { von, bis } = planungsZeitraum(tag, stand.planungstag);
        const erster = ersterTag(tag, stand.planungstag);
        const p = h.personen(c.k);
        const k = (a: Aufgabe) => h.kompakt(a, p, tag, 200);
        const aktiv = repo.listeAufgaben(c.k, { status: 'aktiv' });

        const ueberfaellig = sortiere(aktiv.filter((a) => a.status === 'offen' && a.faellig && a.faellig < tag));
        const wartend = sortiereNachhaken(aktiv.filter((a) => a.status === 'wartet'));
        const gruppen = new Map<number, Aufgabe[]>();
        for (const a of wartend) gruppen.set(a.wartet_auf_id ?? 0, [...(gruppen.get(a.wartet_auf_id ?? 0) ?? []), a]);
        const faellig = (a: Aufgabe) => !!a.nachhaken && a.nachhaken <= tag;
        const liegenT = liegenTage(repo.einstellung(c.k, LIEGEN_TAGE_KEY));
        const liegen = liegengeblieben(aktiv, tag, liegenT);
        const inWoche = sortiere(aktiv.filter((a) => a.faellig && a.faellig >= von && a.faellig <= bis));
        const themen = aktiv.filter((a) => istAktiv(a) && a.art === 'thema');
        const rl = repo.rollen(c.k);
        const ziele: Record<string, string> = {};
        const fokus = zielFokus(repo.einstellung(c.k, ZIEL_FOKUS_KEY), stand.woche);
        for (const r of rl) {
          const v = repo.einstellung(c.k, `wochenziel:${stand.woche}:${r.code}`);
          if (v) ziele[`${r.code} ${rollenDef(rl, r.code).kurz}`] = v;
        }

        return {
          datum: tag,
          planung: {
            woche: stand.woche,
            von,
            bis,
            planungstag: stand.planungstag === 'fr' ? 'Freitag (plant die nächste Woche)' : 'Montag (plant die laufende Woche)',
            heute_planungstag: stand.ist_planungstag,
            erledigt: !!stand.erledigt_am,
            ...(stand.erledigt_am ? { erledigt_am: stand.erledigt_am } : {}),
            funktion_an: funktionAn(c.k, 'wochenplanung'),
          },
          ueberfaellig: ueberfaellig.map(k),
          wartet_auf: {
            anzahl: wartend.length,
            nachhaken_faellig: wartend.filter(faellig).length,
            personen: [...gruppen.entries()].map(([pid, liste]) => ({
              person: p.name(pid) ?? 'Unbekannt',
              nachhaken_faellig: liste.filter(faellig).length,
              aufgaben: liste.map(k),
            })),
          },
          liegengeblieben: { tage: liegenT, anzahl: liegen.length, aufgaben: liegen.slice(0, 20).map((a) => ({ ...k(a), ohne_bewegung_seit_tagen: tageOhneBewegung(a, tag) })) },
          wochenziele: ziele,
          wochenziele_schwerpunkt: Object.keys(ziele).filter((x) => fokus.includes(x.charAt(0))),
          woche_faellig: inWoche.map(k),
          gespraeche: p.liste
            .filter((x) => themen.some((a) => a.personen.includes(x.id)))
            .map((x) => ({ person: x.name, themen: themen.filter((a) => a.personen.includes(x.id)).length, ...(x.mitglieder?.length ? { runde: true } : {}) })),
          top3_erster_tag: { datum: erster, aufgaben: sortiere(aktiv.filter((a) => a.fokus === erster)).map(k) },
        };
      },
    },
  ];
}

export const modul: AlltagModul = {
  name: 'wochenplanung',
  werkzeuge,
};
