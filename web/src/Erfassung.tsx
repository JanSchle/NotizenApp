// Schnellerfassung mit Live-Vorschau der Kurzschrift.

import { useMemo, useRef, useState, useEffect } from 'react';
import type { Rolle } from '../../shared/types.ts';
import { parseErfassung, personenDerErfassung, type Erfassung as ErfassungDaten, type PersonRef } from '../../shared/parse.ts';
import { datumText, heute } from '../../shared/dates.ts';
import { erfasse, melde, useZustand } from './store.ts';
import { Icon, rolleKurz, rollenCodes, rolleStil } from './ui.tsx';
import { wiederholungText } from '../../shared/wiederholung.ts';
import { useFunktion } from './funktionen.tsx';
import './wiederholung.css';

const LETZTE_ROLLE = 'aufgaben-letzte-rolle';

export function Erfassung({ autoFokus = false, vorbelegung = '', onFertig, kompakt = false }: { autoFokus?: boolean; vorbelegung?: string; onFertig?: () => void; kompakt?: boolean }) {
  const { personen, rollen } = useZustand();
  const [text, setText] = useState(vorbelegung);
  const [letzte, setLetzte] = useState<Rolle | null>(() => (localStorage.getItem(LETZTE_ROLLE) as Rolle) || null);
  const [gewaehlt, setGewaehlt] = useState<Rolle | null>(null); // für diesen Eintrag angeklickt
  const [beschaeftigt, setBeschaeftigt] = useState(false);
  const feld = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (autoFokus) feld.current?.focus();
  }, [autoFokus]);

  // Taste "n" fokussiert die Erfassung (Mac)
  useEffect(() => {
    if (kompakt) return;
    const taste = (e: KeyboardEvent) => {
      const ziel = e.target as HTMLElement;
      if (e.key === 'n' && !e.metaKey && !e.ctrlKey && !['INPUT', 'TEXTAREA', 'SELECT'].includes(ziel.tagName)) {
        e.preventDefault();
        feld.current?.focus();
      }
    };
    window.addEventListener('keydown', taste);
    return () => window.removeEventListener('keydown', taste);
  }, [kompakt]);

  const p = useMemo(() => parseErfassung(text, personen, heute(), rollen), [text, personen, rollen]);
  const textRolle = p.rolle && !p.rolleGeschaetzt ? p.rolle : null;
  const effektiveRolle = textRolle ?? gewaehlt ?? (p.rolleGeschaetzt ? p.rolle : null) ?? (letzte && rollenCodes().includes(letzte) ? letzte : null);

  const speichern = async () => {
    if (!text.trim() || beschaeftigt) return;
    if (!p.titel) {
      melde('Bitte noch beschreiben, worum es geht.', 'fehler');
      return;
    }
    if (!effektiveRolle) {
      melde(`Bitte eine Rolle wählen (${rollenCodes().join(', ')}) oder als erstes Wort schreiben.`, 'fehler');
      return;
    }
    setBeschaeftigt(true);
    try {
      const r = await erfasse(text, effektiveRolle);
      if (textRolle || gewaehlt) {
        localStorage.setItem(LETZTE_ROLLE, effektiveRolle);
        setLetzte(effektiveRolle);
      }
      setGewaehlt(null);
      setText(vorbelegung);
      melde(r === 'vorgemerkt' ? 'Offline vorgemerkt, wird übertragen, sobald der Server erreichbar ist.' : 'Gespeichert');
      onFertig?.();
    } catch (err) {
      melde((err as Error).message, 'fehler');
    } finally {
      setBeschaeftigt(false);
      feld.current?.focus();
    }
  };

  return (
    <div className={`erfassung ${kompakt ? 'erfassung-kompakt' : ''}`}>
      <div className="erfassung-zeile">
        <Icon name="plus" />
        <input
          ref={feld}
          value={text}
          onChange={(e) => setText(e.target.value)}
          onKeyDown={(e) => e.key === 'Enter' && speichern()}
          placeholder="Neue Aufgabe … z. B. S >Name Bericht prüfen bis fr !"
          aria-label="Neue Aufgabe"
          enterKeyHint="done"
          autoComplete="off"
          autoCorrect="on"
          spellCheck
        />
        <button className="knopf primaer" onClick={speichern} disabled={!p.titel || beschaeftigt}>
          Speichern
        </button>
      </div>

      <div className="erfassung-rollen" role="radiogroup" aria-label="Rolle">
        {rollenCodes().map((r) => (
          <button
            key={r}
            role="radio"
            aria-checked={effektiveRolle === r}
            className={`rollen-wahl ${effektiveRolle === r ? 'an' : ''}`}
            onClick={() => setGewaehlt(r)}
            disabled={!!textRolle}
            title={rolleKurz(r)}
          >
            <b style={rolleStil(r)}>{r}</b>
            <span>{rolleKurz(r)}</span>
          </button>
        ))}
      </div>

      {text.trim() && text.trim() !== vorbelegung.trim() && (
        <div className="vorschau" aria-live="polite">
          <VorschauChips p={p} />
        </div>
      )}
    </div>
  );
}

const gleicheRef = (a: PersonRef, b: PersonRef) => (a.id != null ? a.id === b.id : b.id == null && a.roh.toLowerCase() === b.roh.toLowerCase());

/**
 * Erkannte Teile einer Kurzschrift-Zeile als Chips: alle Personen in der Reihenfolge, in der sie an der
 * Aufgabe stehen (die erste ist die Hauptperson), Delegation, Datum, Priorität, Tags, neue Namen als Warnung.
 */
export function VorschauChips({ p, mitTitel = true }: { p: ErfassungDaten; mitTitel?: boolean }) {
  const { personen } = useZustand();
  const name = (r: PersonRef) => (r.id != null ? (personen.find((x) => x.id === r.id)?.name ?? r.roh) : r.roh);
  const alle = personenDerErfassung(p);
  const unbekannt: PersonRef[] = [];
  for (const r of [...alle, ...(p.wartetAuf ? [p.wartetAuf] : [])]) if (r.id == null && !unbekannt.some((u) => gleicheRef(u, r))) unbekannt.push(r);
  return (
    <>
      {mitTitel && p.titel && <span className="vorschau-titel">{p.titel}</span>}
      {alle.map((r, i) =>
        p.themen.some((t) => gleicheRef(t, r)) ? (
          <span key={`t${i}`} className={`chip ${r.id == null ? 'chip-neu' : ''}`}>
            Thema für {name(r)}
          </span>
        ) : (
          <span key={`p${i}`} className={`chip ${r.id == null ? 'chip-neu' : ''}`}>
            <Icon name="person" gross={12} /> {name(r)}
          </span>
        ),
      )}
      {p.wartetAuf && (
        <span className="chip chip-wartet">
          <Icon name="pfeil" gross={12} /> {name(p.wartetAuf)} · nachhaken {datumText(p.nachhaken)}
        </span>
      )}
      {p.faellig && !p.wartetAuf && (
        <span className="chip">
          <Icon name="kalender" gross={12} /> {datumText(p.faellig)}
        </span>
      )}
      {p.wiederholung && (
        <span className="chip chip-wiederholung" title="Beim Erledigen legt die App die nächste an">
          ↻ {wiederholungText(p.wiederholung)}
        </span>
      )}
      {p.prio > 0 && <span className="chip chip-prio">{p.prio === 2 ? 'sehr hoch' : 'hoch'}</span>}
      {p.fokus && <span className="chip chip-akzent">Top 3 heute</span>}
      {p.tags.map((t) => (
        <span key={t} className="chip chip-leise">#{t}</span>
      ))}
      {unbekannt.length > 0 && <span className="chip chip-hinweis">Neue Person: {unbekannt.map((r) => r.roh).join(', ')}</span>}
    </>
  );
}

export function KurzschriftHilfe() {
  const wiederholungAn = useFunktion('wiederholung');
  return (
    <table className="hilfe-tabelle">
      <tbody>
        <tr><td><code>{rollenCodes().join(' ')}</code></td><td>als erstes Wort: Rolle ({rollenCodes().map(rolleKurz).join(', ')})</td></tr>
        <tr><td><code>&gt;Name</code></td><td>delegiert an, „wartet auf“; nachhaken in 3 Werktagen oder am genannten Datum. Weitere <code>&gt;Namen</code> zählen als betroffen</td></tr>
        <tr><td><code>+Name</code></td><td>Gesprächsthema für die Agenda (1:1, Jour fixe), mehrfach möglich: <code>+Max +Martina</code> steht bei beiden auf der Agenda</td></tr>
        <tr><td><code>@Name</code></td><td>betrifft Person, mehrfach möglich: <code>@Max @Martina</code>; die erste ist die Hauptperson</td></tr>
        <tr><td><code>!</code> / <code>!!</code></td><td>Priorität hoch / sehr hoch</td></tr>
        <tr><td><code>bis fr</code>, <code>15.1.</code>, <code>morgen</code>, <code>+3</code>, <code>+2w</code>, <code>kw3</code></td><td>Fälligkeit</td></tr>
        <tr><td><code>#tag</code></td><td>Schlagwort</td></tr>
        <tr><td><code>*</code></td><td>Top 3 für heute</td></tr>
        {wiederholungAn && (
          <tr>
            <td><code>%w</code> <code>%2w</code> <code>%m</code> <code>%q</code> <code>%j</code></td>
            <td>wiederkehrend: wöchentlich, alle 2 Wochen, monatlich, jedes Quartal, jährlich; beim Erledigen entsteht die nächste</td>
          </tr>
        )}
        {wiederholungAn && (
          <tr>
            <td><code>%t</code> <code>%wt</code> <code>%14t</code> <code>%mo</code> … <code>%fr</code></td>
            <td>täglich, an Werktagen, alle 14 Tage, jeden Montag … Freitag (ohne Datum fällig am nächsten Freitag)</td>
          </tr>
        )}
        <tr><td colSpan={2}><a href="#/karte">Kurzschrift-Karte (A6) zum Ausdrucken</a></td></tr>
      </tbody>
    </table>
  );
}
