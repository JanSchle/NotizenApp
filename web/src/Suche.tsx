// Suche über alle Aufgaben, auch erledigte und verworfene; darunter Treffer aus Entscheidungen,
// Vorhaben, Gesprächen und Personalakte (SucheAlles.tsx, vom Server).

import { useEffect, useMemo, useState } from 'react';
import type { Aufgabe, Rolle } from '../../shared/types.ts';
import { normal } from '../../shared/suche.ts';
import { alleAufgaben, melde, useZustand } from './store.ts';
import { Liste } from './Aufgaben.tsx';
import { AuswahlKnopf } from './Auswahl.tsx';
import { personenVon, sortiereNach } from './logik.ts';
import { SortierWahl, useSortierung } from './Sortierung.tsx';
import { Abschnitt, Icon, Leer, rolleKurz, rollenCodes, rolleStil } from './ui.tsx';
import { useAusgeschaltet } from './funktionen.tsx';
import { SUCH_BEREICHE, SucheAllesErgebnisse, useSucheAlles, type ServerBereich, type SuchBereich } from './SucheAlles.tsx';

type StatusFilter = 'aktiv' | 'erledigt' | 'alle';

export function Suche() {
  const { aufgaben: geladen, personen, vertraulichZeigen } = useZustand();
  const [alle, setAlle] = useState<Aufgabe[] | null>(null);
  const [text, setText] = useState('');
  const [sort, setSort] = useSortierung('suche');
  const [status, setStatus] = useState<StatusFilter>('alle');
  const [rolle, setRolle] = useState<Rolle | null>(null);
  const [nurVertraulich, setNurVertraulich] = useState(false);
  // Bereiche (Filter-Chips): leer = alle; ausgeschaltete Funktionen fehlen
  const [bereiche, setBereiche] = useState<SuchBereich[]>([]);
  const aus = useAusgeschaltet();
  const verfuegbar = SUCH_BEREICHE.filter((b) => !b.funktion || !aus.includes(b.funktion));
  const gewaehlt = verfuegbar.filter((b) => !bereiche.length || bereiche.includes(b.key)).map((b) => b.key);
  const mitAufgaben = gewaehlt.includes('aufgaben');
  const alles = useSucheAlles(
    text,
    gewaehlt.filter((b): b is ServerBereich => b !== 'aufgaben'),
    vertraulichZeigen,
  );
  const umschalten = (b: SuchBereich) => setBereiche(bereiche.includes(b) ? bereiche.filter((x) => x !== b) : [...bereiche, b]);

  // Vollständige Liste vom Server; neuere Stände aus dem Zustand haben Vorrang
  useEffect(() => {
    alleAufgaben()
      .then(setAlle)
      .catch((err) => {
        melde(`Nur die zuletzt geladenen Aufgaben durchsuchbar (${(err as Error).message})`, 'fehler');
        setAlle([]);
      });
  }, []);
  // Nach einer Sammelaktion (Mehrfachauswahl) neu laden: Verworfenes und Gelöschtes stehen nicht im Zustand
  useEffect(() => {
    const neu = () => void alleAufgaben().then(setAlle).catch(() => {});
    window.addEventListener('aufgaben-sammel', neu);
    return () => window.removeEventListener('aufgaben-sammel', neu);
  }, []);
  const quelle = useMemo(() => {
    const m = new Map<number, Aufgabe>();
    for (const a of alle ?? []) m.set(a.id, a);
    for (const a of geladen) m.set(a.id, a);
    return [...m.values()];
  }, [alle, geladen]);

  const name = (id: number | null) => personen.find((p) => p.id === id)?.name ?? '';
  const q = normal(text.trim());
  const treffer = quelle
    .filter((a) => {
      if (!mitAufgaben) return false;
      if (status === 'aktiv' && !(a.status === 'offen' || a.status === 'wartet')) return false;
      if (status === 'erledigt' && !(a.status === 'erledigt' || a.status === 'verworfen')) return false;
      if (rolle && a.rolle !== rolle) return false;
      if (nurVertraulich && !a.vertraulich) return false;
      if (!q) return true;
      // Vertrauliche Inhalte nur durchsuchen, wenn sie sichtbar geschaltet sind
      const inhalt = a.vertraulich && !vertraulichZeigen ? '' : `${a.titel} ${a.notiz} ${a.termin} ${a.tags.join(' ')}`;
      // Personen: alle an der Aufgabe (personen), dazu die delegierte Person
      const heu = normal(`${inhalt} ${personenVon(a).map(name).join(' ')} ${name(a.wartet_auf_id)}`);
      return q.split(/\s+/).every((wort) => heu.includes(wort));
    });
  // Offenes nach der gewählten Sortierung (Standard Datum: nächstes zuerst);
  // Erledigtes bei „Datum“ nach Erledigung, zuletzt erledigt zuerst
  const aktiv = sortiereNach(
    treffer.filter((a) => a.status === 'offen' || a.status === 'wartet'),
    sort,
    (id) => name(id),
  );
  const abgeschlossen = treffer.filter((a) => a.status === 'erledigt' || a.status === 'verworfen');
  const abgeschlossenSortiert =
    sort === 'datum'
      ? [...abgeschlossen].sort((a, b) => (b.erledigt_at ?? '').localeCompare(a.erledigt_at ?? '') || b.id - a.id)
      : sortiereNach(abgeschlossen, sort, (id) => name(id));
  const verborgen = q && mitAufgaben && !vertraulichZeigen && quelle.some((a) => a.vertraulich);

  return (
    <div className="ansicht">
      <header className="ansicht-kopf">
        <div>
          <h1>Suche</h1>
          <p className="leise">Aufgaben (auch erledigte), Entscheidungen, Vorhaben, Gespräche und Personalakte</p>
        </div>
        <div className="knopf-gruppe">
          <SortierWahl wert={sort} onWahl={setSort} />
          {treffer.length > 0 && <AuswahlKnopf />}
        </div>
      </header>

      <div className="suchfeld">
        <Icon name="lupe" />
        <input value={text} onChange={(e) => setText(e.target.value)} placeholder="Titel, Notiz, Person, Tag …" aria-label="Suchbegriff" autoFocus type="search" />
      </div>

      <div className="filter">
        <div className="segmente">
          {(['alle', 'aktiv', 'erledigt'] as const).map((s) => (
            <button key={s} className={`segment ${status === s ? 'an' : ''}`} onClick={() => setStatus(s)}>
              {s === 'alle' ? 'Alle' : s === 'aktiv' ? 'Offen' : 'Erledigt/verworfen'}
            </button>
          ))}
        </div>
        <div className="segmente">
          {rollenCodes().map((r) => (
            <button key={r} className={`segment ${rolle === r ? 'an' : ''}`} onClick={() => setRolle(rolle === r ? null : r)} title={rolleKurz(r)}>
              <b style={rolleStil(r)}>{r}</b>
            </button>
          ))}
          <button className={`segment ${nurVertraulich ? 'an' : ''}`} onClick={() => setNurVertraulich(!nurVertraulich)}>
            <Icon name="schloss" gross={14} /> Vertraulich
          </button>
        </div>
        {verfuegbar.length > 1 && (
          <div className="segmente such-bereiche-filter" role="group" aria-label="Bereiche">
            {verfuegbar.map((b) => (
              <button key={b.key} className={`segment ${bereiche.includes(b.key) ? 'an' : ''}`} onClick={() => umschalten(b.key)} aria-pressed={bereiche.includes(b.key)}>
                {b.name}
              </button>
            ))}
          </div>
        )}
      </div>

      {verborgen && <p className="hinweis">Vertrauliche Aufgaben werden nur nach Person durchsucht. Mit dem Auge oben rechts auch nach Titel und Notiz.</p>}
      {alle === null && <Leer>lädt …</Leer>}

      {alle !== null && treffer.length === 0 && !alles.etwas && !alles.laedt && (
        <Leer>{!mitAufgaben && text.trim().length < 2 ? 'Suchbegriff eingeben (ab 2 Zeichen).' : 'Keine Treffer.'}</Leer>
      )}
      {aktiv.length > 0 && (
        <Abschnitt titel="Offen" anzahl={aktiv.length}>
          <Liste aufgaben={aktiv} />
        </Abschnitt>
      )}
      {abgeschlossen.length > 0 && (
        <Abschnitt titel="Erledigt und verworfen" anzahl={abgeschlossen.length} hinweis="Antippen und „Wieder öffnen“, falls etwas versehentlich abgehakt wurde.">
          <Liste aufgaben={abgeschlossenSortiert} />
        </Abschnitt>
      )}
      <SucheAllesErgebnisse text={text} ergebnis={alles.ergebnis} laedt={alles.laedt} fehler={alles.fehler} />
    </div>
  );
}
