// Suche über alles: Treffer aus Entscheidungen, Vorhaben, Gesprächsprotokollen und Personalakte
// (GET /api/suche), unter den Aufgaben auf der Suchseite. Die Aufgaben selbst sucht Suche.tsx.

import { useEffect, useState } from 'react';
import type { FunktionKey } from '../../shared/funktionen.ts';
import { markiere, suchWoerter } from '../../shared/suche.ts';
import { api } from './store.ts';
import { navigiere } from './navigation.ts';
import { Abschnitt, Icon } from './ui.tsx';
import './suche.css';

export type ServerBereich = 'entscheidungen' | 'vorhaben' | 'gespraeche' | 'personalakte';
export type SuchBereich = 'aufgaben' | ServerBereich;

/** Reihenfolge und Namen der Bereiche (Filter-Chips und Abschnitte) */
export const SUCH_BEREICHE: { key: SuchBereich; name: string; funktion?: FunktionKey }[] = [
  { key: 'aufgaben', name: 'Aufgaben' },
  { key: 'entscheidungen', name: 'Entscheidungen', funktion: 'entscheidungen' },
  { key: 'vorhaben', name: 'Vorhaben', funktion: 'vorhaben' },
  { key: 'gespraeche', name: 'Gespräche', funktion: 'gespraech' },
  { key: 'personalakte', name: 'Personalakte', funktion: 'personalakte' },
];

interface Treffer {
  art: 'entscheidung' | 'vorhaben' | 'meilenstein' | 'vorhaben_aufgabe' | 'vorhaben_verlauf' | 'gespraech' | 'akte';
  id: number;
  vorhaben_id?: number;
  person_id?: number | null;
  titel: string;
  kontext: string;
  ausschnitt: string;
  datum: string;
  link: string;
}
interface BereichErgebnis {
  anzahl: number;
  verdeckt: number;
  treffer: Treffer[];
}
interface SuchErgebnis {
  q: string;
  bereiche: Partial<Record<ServerBereich, BereichErgebnis>>;
  aus: ServerBereich[];
}

const ART_NAME: Record<Treffer['art'], string> = {
  entscheidung: 'Entscheidung',
  vorhaben: 'Vorhaben',
  meilenstein: 'Meilenstein',
  vorhaben_aufgabe: 'Aufgabe im Vorhaben',
  vorhaben_verlauf: 'Verlauf',
  gespraech: 'Gespräch',
  akte: 'Personalakte',
};

/** 2026-12-17 → 17.12.2026, ein reines Jahr bleibt */
const deDatum = (iso: string) => (/^\d{4}-\d{2}-\d{2}/.test(iso) ? `${iso.slice(8, 10)}.${iso.slice(5, 7)}.${iso.slice(0, 4)}` : iso);

/**
 * Fragt den Server ab 2 Zeichen, 300 ms nach der letzten Eingabe. `bereiche` leer: keine Abfrage.
 * `vertraulich`: Auge oben rechts (sonst liefert der Server Vertrauliches nur als Anzahl).
 */
export function useSucheAlles(text: string, bereiche: ServerBereich[], vertraulich: boolean) {
  const [ergebnis, setErgebnis] = useState<SuchErgebnis | null>(null);
  const [laedt, setLaedt] = useState(false);
  const [fehler, setFehler] = useState('');
  const q = text.trim();
  const schluessel = bereiche.join(',');
  useEffect(() => {
    if (q.length < 2 || !schluessel) {
      setErgebnis(null);
      setLaedt(false);
      setFehler('');
      return;
    }
    let aktiv = true;
    setLaedt(true);
    const t = setTimeout(() => {
      api<SuchErgebnis>('GET', `/api/suche?q=${encodeURIComponent(q.slice(0, 200))}&bereiche=${schluessel}&vertrauliche=${vertraulich ? 1 : 0}`)
        .then((r) => {
          if (!aktiv) return;
          setErgebnis(r);
          setFehler('');
        })
        .catch((err) => aktiv && setFehler((err as Error).message))
        .finally(() => aktiv && setLaedt(false));
    }, 300);
    return () => {
      aktiv = false;
      clearTimeout(t);
    };
  }, [q, schluessel, vertraulich]);
  const anzahl = ergebnis ? Object.values(ergebnis.bereiche).reduce((s, b) => s + (b?.anzahl ?? 0), 0) : 0;
  /** irgendetwas gefunden (auch nur ausgeblendet Vertrauliches) */
  const etwas = !!ergebnis && Object.values(ergebnis.bereiche).some((b) => !!b && (b.anzahl > 0 || b.verdeckt > 0));
  return { ergebnis, laedt, fehler, anzahl, etwas };
}

/** Text mit hervorgehobenen Suchwörtern */
function Markiert({ text, woerter }: { text: string; woerter: string[] }) {
  return (
    <>
      {markiere(text, woerter).map((t, i) => (t.treffer ? <mark key={i}>{t.text}</mark> : <span key={i}>{t.text}</span>))}
    </>
  );
}

function TrefferZeile({ t, woerter }: { t: Treffer; woerter: string[] }) {
  return (
    <li className="zeile such-zeile">
      <button className="zeile-text" onClick={() => navigiere(t.link)}>
        <span className="zeile-titel">
          <Markiert text={t.titel} woerter={woerter} />
        </span>
        {t.ausschnitt && (
          <span className="such-ausschnitt">
            <Markiert text={t.ausschnitt} woerter={woerter} />
          </span>
        )}
        <span className="zeile-meta">
          <span className="chip">{ART_NAME[t.art]}</span>
          {t.kontext && <span className="chip chip-leise">{t.kontext}</span>}
          {t.datum && <span className="chip chip-leise">{deDatum(t.datum)}</span>}
        </span>
      </button>
    </li>
  );
}

/** Abschnitte je Bereich mit Anzahl, Treffern und Hinweis auf ausgeblendetes Vertrauliches */
export function SucheAllesErgebnisse({ text, ergebnis, laedt, fehler }: { text: string; ergebnis: SuchErgebnis | null; laedt: boolean; fehler: string }) {
  const woerter = suchWoerter(text);
  if (fehler) return <p className="hinweis">Suche in Entscheidungen, Vorhaben, Gesprächen und Personalakte nicht möglich: {fehler}</p>;
  if (!ergebnis) return laedt ? <p className="leise such-laedt">Suche in den übrigen Bereichen …</p> : null;
  return (
    <div className={`such-bereiche ${laedt ? 'such-veraltet' : ''}`} aria-busy={laedt}>
      {SUCH_BEREICHE.map(({ key, name }) => {
        const b = key === 'aufgaben' ? undefined : ergebnis.bereiche[key];
        if (!b || (!b.anzahl && !b.verdeckt)) return null;
        return (
          <Abschnitt
            key={key}
            titel={name}
            anzahl={b.anzahl}
            hinweis={b.anzahl > b.treffer.length ? `Die neuesten ${b.treffer.length}; mit weiteren Wörtern eingrenzen.` : undefined}
          >
            {b.treffer.length > 0 && (
              <ul className="liste">
                {b.treffer.map((t) => (
                  <TrefferZeile key={`${t.art}-${t.id}`} t={t} woerter={woerter} />
                ))}
              </ul>
            )}
            {b.verdeckt > 0 && (
              <p className="hinweis such-verdeckt">
                <Icon name="schloss" gross={14} /> {b.verdeckt} weitere nur mit sichtbarem Vertraulichem (Auge oben rechts)
              </p>
            )}
          </Abschnitt>
        );
      })}
    </div>
  );
}
