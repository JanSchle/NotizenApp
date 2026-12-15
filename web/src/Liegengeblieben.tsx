// Liegengebliebenes: offene Aufgaben ohne Bewegung seit 14 Tagen (einstellbar). Karte unten auf „Heute“
// und Schritt 3 der Wochenplanung. Die Auswahl steht in shared/liegengeblieben.ts.

import './wochenplanung.css';
import { useEffect, useState } from 'react';
import type { Aufgabe } from '../../shared/types.ts';
import { heute, plusTage } from '../../shared/dates.ts';
import { naechsterWochentag } from '../../shared/wiederholung.ts';
import { wochenSchluessel } from './logik.ts';
import { LIEGEN_GESEHEN_KEY, LIEGEN_STUFEN, LIEGEN_TAGE_KEY, RUHE_TAGE, liegenTage, liegengeblieben, tageOhneBewegung } from '../../shared/liegengeblieben.ts';
import { aendere, leseEinstellung, melde, schliesseAb, schreibeEinstellung, useZustand } from './store.ts';
import { Zeile, erledigen, oeffneAufgabe } from './Aufgaben.tsx';
import { Abschnitt, Leer } from './ui.tsx';

// ---------- Schwelle (alltag:liegen_tage), einmal je Sitzung geladen ----------

let schwelle: number | null = null;
const schwelleHoerer = new Set<(n: number) => void>();

function setzeSchwelle(n: number): void {
  schwelle = n;
  for (const h of schwelleHoerer) h(n);
}

/** Schwelle in Tagen; null, solange sie lädt. */
export function useLiegenTage(): [number | null, (n: number) => void] {
  const [n, setN] = useState<number | null>(schwelle);
  useEffect(() => {
    schwelleHoerer.add(setN);
    if (schwelle === null)
      leseEinstellung(LIEGEN_TAGE_KEY)
        .then((v) => setzeSchwelle(liegenTage(v)))
        .catch(() => setzeSchwelle(liegenTage(null)));
    return () => void schwelleHoerer.delete(setN);
  }, []);
  const aendern = (neu: number) => {
    const vorher = schwelle;
    setzeSchwelle(neu);
    schreibeEinstellung(LIEGEN_TAGE_KEY, String(neu)).catch((err) => {
      if (vorher !== null) setzeSchwelle(vorher);
      melde((err as Error).message, 'fehler');
    });
  };
  return [n, aendern];
}

/** Auswahl 7 / 14 / 21 / 30 Tage */
export function LiegenTageWahl({ tage, onWahl }: { tage: number; onWahl: (n: number) => void }) {
  return (
    <div className="segmente liegen-tage" role="radiogroup" aria-label="Ohne Bewegung seit">
      {LIEGEN_STUFEN.map((n) => (
        <button key={n} role="radio" aria-checked={tage === n} className={`segment ${tage === n ? 'an' : ''}`} onClick={() => onWahl(n)}>
          {n} Tage
        </button>
      ))}
    </div>
  );
}

// ---------- Entscheiden je Aufgabe ----------

/** Freitag dieser Woche (am Wochenende der nächsten). */
const freitag = (t: string) => naechsterWochentag(t, 5);

function LiegenAktionen({ a }: { a: Aufgabe }) {
  const t = heute();
  const [laeuft, setLaeuft] = useState(false);
  const los = async (fn: () => Promise<unknown>) => {
    setLaeuft(true);
    try {
      await fn();
    } finally {
      setLaeuft(false);
    }
  };
  return (
    <div className="wp-aktionen" role="group" aria-label="Was ist damit?">
      <button className="knopf klein" disabled={laeuft} onClick={() => los(() => erledigen(a))}>
        Erledigt
      </button>
      <button
        className="knopf klein"
        disabled={laeuft}
        title="Fällig am Freitag dieser Woche"
        onClick={() => los(async () => (await aendere(a.id, { faellig: freitag(t) })) && melde('Fällig am Freitag'))}
      >
        Diese Woche
      </button>
      <button className="knopf klein" disabled={laeuft} title="Öffnet die Aufgabe, dort die Person wählen" onClick={() => oeffneAufgabe(a.id)}>
        Delegieren …
      </button>
      <button className="knopf klein" disabled={laeuft} onClick={() => los(() => schliesseAb(a, 'verworfen'))}>
        Verwerfen
      </button>
      <button
        className="knopf klein text"
        disabled={laeuft}
        title={`${RUHE_TAGE} Tage nicht mehr danach fragen`}
        onClick={() => los(async () => (await aendere(a.id, { ruhe_bis: plusTage(t, RUHE_TAGE) })) && melde(`Ich frage in ${RUHE_TAGE} Tagen wieder.`))}
      >
        Später fragen
      </button>
    </div>
  );
}

/** Liegengebliebene Aufgaben mit den Entscheidungs-Knöpfen (Karte auf „Heute“ und Wochenplanung). */
export function LiegengebliebenListe({ aufgaben, max }: { aufgaben: Aufgabe[]; max?: number }) {
  const [alle, setAlle] = useState(false);
  const t = heute();
  const zeigen = max && !alle ? aufgaben.slice(0, max) : aufgaben;
  return (
    <>
      <ul className="liste wp-liste">
        {zeigen.map((a) => (
          <Zeile
            key={a.id}
            a={a}
            aktionen={
              <>
                <span className="wp-seit leise">seit {tageOhneBewegung(a, t)} Tagen unverändert</span>
                <LiegenAktionen a={a} />
              </>
            }
          />
        ))}
      </ul>
      {max && aufgaben.length > max && (
        <button className="knopf text" onClick={() => setAlle(!alle)}>
          {alle ? 'Weniger zeigen' : `Alle ${aufgaben.length} zeigen`}
        </button>
      )}
    </>
  );
}

// ---------- Karte auf „Heute“ ----------

/** Karte auf „Heute“ mit liegengebliebenen Aufgaben; für die laufende Woche wegklickbar. */
export function LiegengebliebenKarte() {
  const { aufgaben } = useZustand();
  const [tage, setTage] = useLiegenTage();
  const [gesehen, setGesehen] = useState<string | null | undefined>(undefined);
  const t = heute();
  const woche = wochenSchluessel(t);
  useEffect(() => {
    leseEinstellung(LIEGEN_GESEHEN_KEY)
      .then(setGesehen)
      .catch(() => setGesehen(null));
  }, []);
  if (tage === null || gesehen === undefined || gesehen === woche) return null;
  const liste = liegengeblieben(aufgaben, t, tage);
  if (!liste.length) return null;

  const wegklicken = () => {
    setGesehen(woche);
    schreibeEinstellung(LIEGEN_GESEHEN_KEY, woche).catch(() => {});
  };

  return (
    <Abschnitt
      titel="Liegengeblieben"
      anzahl={liste.length}
      akzent
      hinweis={`Seit ${tage} Tagen oder länger hat sich daran nichts getan. Kurz entscheiden: erledigen, einplanen, abgeben, verwerfen oder später noch mal fragen.`}
    >
      <LiegengebliebenListe aufgaben={liste} max={5} />
      <div className="wp-fuss">
        <LiegenTageWahl tage={tage} onWahl={setTage} />
        <button className="knopf text" onClick={wegklicken}>
          Diese Woche nicht mehr zeigen
        </button>
      </div>
    </Abschnitt>
  );
}

/** Leerer Zustand für die Wochenplanung. */
export function LiegengebliebenLeer({ tage }: { tage: number }) {
  return <Leer>Nichts liegt länger als {tage} Tage. Gut so.</Leer>;
}
