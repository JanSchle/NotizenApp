// Inhalt eines Dashboard-Bausteins: rechnet mit shared/dashboard.ts aus den geladenen Daten
// (Verläufe und älteres Erledigtes vom Server) und zeigt Zahl, Diagramm, Liste, Mini-Kanban oder Mini-Kalender.

import { useEffect, useMemo, useState } from 'react';
import type { Aufgabe } from '../../shared/types.ts';
import { heute } from '../../shared/dates.ts';
import { bausteinFilter, werteAus, type Baustein, type Ergebnis, type WochenWert } from '../../shared/dashboard.ts';
import { alleAufgaben, ladeStatistik, useZustand, zustand } from './store.ts';
import { Liste } from './Aufgaben.tsx';
import { KanbanBoard } from './Kanban.tsx';
import { KalenderKompakt } from './Kalender.tsx';
import { Balken, Kennzahl, Ring, Verlauf } from './dashboard-diagramme.tsx';

export type BausteinEntwurf = Pick<Baustein, 'art' | 'filter' | 'optionen'> & { titel?: string };
export type Drill = (titel: string, ids: number[]) => void;

/** /api/daten liefert Erledigtes nur 21 Tage. Braucht der Baustein älteres Erledigtes? */
export function brauchtAlle(b: BausteinEntwurf): boolean {
  if (b.art === 'verlauf' || b.art === 'kanban' || b.art === 'kalender') return false;
  const status = bausteinFilter(b).status ?? [];
  if (!status.some((s) => s === 'erledigt' || s === 'verworfen')) return false;
  return !(b.filter.erledigtTage && b.filter.erledigtTage <= 20);
}

// Alle Aufgaben (auch älteres Erledigtes) einmal laden und mit dem lokalen Stand zusammenführen.
let alleCache: { stand: string | null; liste: Promise<Aufgabe[]> } | null = null;

function useAlleAufgaben(aktiv: boolean): Aufgabe[] | null {
  const { stand, aufgaben, offline } = useZustand();
  const [server, setServer] = useState<Aufgabe[] | null>(null);
  useEffect(() => {
    if (!aktiv || offline) return;
    if (!alleCache || alleCache.stand !== stand) alleCache = { stand, liste: alleAufgaben() };
    let aus = false;
    alleCache.liste.then(
      (l) => !aus && setServer(l),
      () => {
        alleCache = null;
      },
    );
    return () => {
      aus = true;
    };
  }, [aktiv, stand, offline]);
  return useMemo(() => {
    if (!aktiv || !server) return null;
    // lokale Änderungen (optimistisch) haben Vorrang
    const m = new Map(server.map((a) => [a.id, a]));
    for (const a of aufgaben) m.set(a.id, a);
    return [...m.values()];
  }, [aktiv, server, aufgaben]);
}

/** Wochenzahlen vom Server (alle Aufgaben); ohne Verbindung aus den geladenen Daten. */
function useStatistik(b: BausteinEntwurf): { wochen: WochenWert[] | null; lokal: boolean } {
  const z = useZustand();
  const wochen = b.optionen.wochen ?? 8;
  const schluessel = JSON.stringify([wochen, b.filter]);
  const [daten, setDaten] = useState<{ schluessel: string; wochen: WochenWert[] } | null>(null);
  const [fehler, setFehler] = useState(false);
  useEffect(() => {
    let aus = false;
    setFehler(false);
    ladeStatistik(wochen, b.filter).then(
      (w) => !aus && setDaten({ schluessel, wochen: w }),
      () => !aus && setFehler(true),
    );
    return () => {
      aus = true;
    };
  }, [schluessel, z.stand]);
  const lokal = useMemo(() => {
    const e = werteAus(b, z.aufgaben, { rollen: z.rollen, personen: z.personen }, heute());
    return e.typ === 'verlauf' ? e.wochen : [];
  }, [schluessel, z.aufgaben]);
  if (daten && daten.schluessel === schluessel) return { wochen: daten.wochen, lokal: false };
  if (fehler) return { wochen: lokal, lokal: true };
  return { wochen: null, lokal: false };
}

function VerlaufBaustein({ b }: { b: BausteinEntwurf }) {
  const { wochen, lokal } = useStatistik(b);
  if (!wochen) return <div className="db-laden" aria-busy="true" />;
  return (
    <>
      <Verlauf wochen={wochen} messgroesse={b.optionen.messgroesse ?? 'erledigt'} darstellung={b.optionen.darstellung} />
      {lokal && <p className="db-unterzeile">Offline: nur aus den geladenen Daten (Erledigtes der letzten 21 Tage).</p>}
    </>
  );
}

/** Rechnet einen Baustein aus den geladenen Daten aus (für Vorschau und „passt auf N“). */
export function useErgebnis(b: BausteinEntwurf): { ergebnis: Ergebnis; aufgaben: Aufgabe[] } {
  const z = useZustand();
  const alle = useAlleAufgaben(brauchtAlle(b));
  const basis = alle ?? z.aufgaben;
  const t = heute();
  const ergebnis = useMemo(
    () => werteAus(b, basis, { rollen: z.rollen, personen: z.personen, alle: basis }, t),
    [JSON.stringify([b.art, b.filter, b.optionen]), basis, z.rollen, z.personen, t],
  );
  return { ergebnis, aufgaben: basis };
}

export function BausteinInhalt({ b, onDrill }: { b: BausteinEntwurf; onDrill: Drill }) {
  if (b.art === 'verlauf') return <VerlaufBaustein b={b} />;
  if (b.art === 'kanban') return <KanbanBoard filter={b.filter} spaltenNach={b.optionen.spaltenNach ?? 'fluss'} kompakt />;
  if (b.art === 'kalender') return <KalenderKompakt filter={b.filter} tage={b.optionen.tage ?? 7} />;
  return <Berechnet b={b} onDrill={onDrill} />;
}

function Berechnet({ b, onDrill }: { b: BausteinEntwurf; onDrill: Drill }) {
  const { ergebnis: e, aufgaben } = useErgebnis(b);
  const titel = b.titel || 'Aufgaben';
  switch (e.typ) {
    case 'zahl':
      return <Kennzahl wert={e.wert} warn={e.ueberSchwelle} schwelle={b.optionen.schwelle} onTipp={() => onDrill(titel, e.ids)} />;
    case 'gruppen':
      if (b.art === 'anteil')
        return <Ring gruppen={e.gruppen} nach={b.optionen.vergleich ? 'vergleich' : (b.optionen.nach ?? 'rolle')} onTipp={(g) => onDrill(`${titel}: ${g.label}`, g.ids)} />;
      return <Balken gruppen={e.gruppen} nach={b.optionen.nach} onTipp={(g) => onDrill(`${titel}: ${g.label}`, g.ids)} />;
    case 'liste': {
      const nachId = new Map(aufgaben.map((a) => [a.id, a]));
      const liste = e.ids.map((id) => nachId.get(id)).filter((a): a is Aufgabe => !!a);
      if (!liste.length) return <p className="leer">Keine passenden Aufgaben.</p>;
      return (
        <>
          <Liste aufgaben={liste} />
          {e.gesamt > liste.length && (
            <button className="knopf text klein db-mehr" onClick={() => onDrill(titel, alleIds(b, aufgaben))}>
              Alle {e.gesamt} zeigen
            </button>
          )}
        </>
      );
    }
    default:
      return null;
  }
}

/** Alle Ids einer Liste ohne Begrenzung (für „Alle N zeigen“). */
function alleIds(b: BausteinEntwurf, aufgaben: Aufgabe[]): number[] {
  const z = zustand();
  const e = werteAus({ ...b, optionen: { ...b.optionen, max: Number.MAX_SAFE_INTEGER } }, aufgaben, { rollen: z.rollen, personen: z.personen, alle: aufgaben }, heute());
  return e.typ === 'liste' ? e.ids : [];
}
