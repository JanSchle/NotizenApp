// Schnellerfassung mit Live-Vorschau der Kurzschrift.
//
// Beim Tippen von >Na, @Na, +Na oder #ta erscheinen Vorschläge (Personen bzw. vorhandene Schlagwörter,
// shared/vorschlaege.ts). Mehrere Zeilen (einfügen oder Umschalt+Enter) legen eine Aufgabe je Zeile an,
// mit Vorschau je Zeile; eingerückte Zeilen werden Unteraufgaben (shared/mehrzeilig.ts).
// „bis jf“, „bis Weekly“ zeigen das Datum des nächsten Regeltermins. Gibt es schon eine ähnliche Aufgabe,
// erscheint darunter ein Hinweis (Funktion „dubletten“, shared/dubletten.ts) mit Trotzdem anlegen, Öffnen
// oder Als Kommentar anhängen; Enter legt weiterhin an.

import { useMemo, useRef, useState, useEffect, useLayoutEffect, useId, type ClipboardEvent, type KeyboardEvent as ReactKeyboardEvent, type RefObject } from 'react';
import type { Rolle } from '../../shared/types.ts';
import { parseErfassung, personenDerErfassung, type Erfassung as ErfassungDaten, type PersonRef } from '../../shared/parse.ts';
import { ausIso, datumText, heute } from '../../shared/dates.ts';
import { ersetzeToken, vorschlaegeFuer, type Vorschlag } from '../../shared/vorschlaege.ts';
import { MAX_ZEILEN, ordneEbenen, zerlegeZeilen } from '../../shared/mehrzeilig.ts';
import { aehnlichText, findeAehnliche, type Aehnliche } from '../../shared/dubletten.ts';
import { erfasse, erfasseZeilen, loesche, melde, neuerEintrag, NetzFehler, schliesseMeldung, useZustand } from './store.ts';
import { oeffneAufgabe } from './Aufgaben.tsx';
import { Icon, rolleKurz, rollenCodes, rolleStil } from './ui.tsx';
import { wiederholungText } from '../../shared/wiederholung.ts';
import { useFunktion } from './funktionen.tsx';
import './wiederholung.css';
import './erfassung.css';

const LETZTE_ROLLE = 'aufgaben-letzte-rolle';

type Feld = HTMLInputElement | HTMLTextAreaElement;

export function Erfassung({ autoFokus = false, vorbelegung = '', onFertig, kompakt = false }: { autoFokus?: boolean; vorbelegung?: string; onFertig?: () => void; kompakt?: boolean }) {
  const { personen, rollen, aufgaben, termine, vertraulichZeigen } = useZustand();
  const dublettenAn = useFunktion('dubletten');
  const [text, setText] = useState(vorbelegung);
  // Hinweis auf Doppeltes erst, wenn kurz nicht mehr getippt wurde; „Trotzdem“ blendet ihn je Text aus
  const [ruhigerText, setRuhigerText] = useState(vorbelegung);
  const [trotzdem, setTrotzdem] = useState<Set<string>>(() => new Set());
  const [letzte, setLetzte] = useState<Rolle | null>(() => (localStorage.getItem(LETZTE_ROLLE) as Rolle) || null);
  const [gewaehlt, setGewaehlt] = useState<Rolle | null>(null); // für diesen Eintrag angeklickt
  const [beschaeftigt, setBeschaeftigt] = useState(false);
  const feld = useRef<Feld>(null);
  // Vorschläge: Cursorposition (null = Feld nicht fokussiert), mit Escape geschlossen, markierter Eintrag
  const [cursor, setCursor] = useState<number | null>(null);
  const [zu, setZu] = useState(false);
  const [aktiv, setAktiv] = useState(0);
  const [bewegt, setBewegt] = useState(false); // mit ↑/↓ in der Liste gewählt
  const blurTimer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  // nach dem Einfügen eines Vorschlags oder dem Wechsel Eingabefeld ↔ Textfeld: Cursor hierhin setzen
  const naechsterCursor = useRef<number | null>(null);
  const listeId = useId();

  const mehrzeilig = text.includes('\n');

  useEffect(() => {
    if (autoFokus) feld.current?.focus();
  }, [autoFokus]);

  // Taste "n" fokussiert die Erfassung (Mac)
  useEffect(() => {
    if (kompakt) return;
    const taste = (e: KeyboardEvent) => {
      const ziel = e.target as HTMLElement;
      if (e.key === 'n' && !e.metaKey && !e.ctrlKey && !['INPUT', 'TEXTAREA', 'SELECT'].includes(ziel.tagName) && !ziel.isContentEditable) {
        e.preventDefault();
        feld.current?.focus();
      }
    };
    window.addEventListener('keydown', taste);
    return () => window.removeEventListener('keydown', taste);
  }, [kompakt]);

  // Cursor setzen (auch nach dem Wechsel zwischen input und textarea, dann ist es ein neues Element)
  useLayoutEffect(() => {
    const f = feld.current;
    if (!f) return;
    if (naechsterCursor.current != null) {
      const c = Math.min(naechsterCursor.current, f.value.length);
      naechsterCursor.current = null;
      if (document.activeElement !== f) f.focus();
      f.setSelectionRange(c, c);
      setCursor(c);
    }
    // Textfeld wächst mit dem Inhalt (Obergrenze per CSS)
    if (f instanceof HTMLTextAreaElement) {
      f.style.height = 'auto';
      f.style.height = `${f.scrollHeight + 2}px`;
    }
  });

  useEffect(() => () => clearTimeout(blurTimer.current), []);

  const p = useMemo(() => parseErfassung(text, personen, heute(), rollen, { termine }), [text, personen, rollen, termine]);
  const textRolle = p.rolle && !p.rolleGeschaetzt ? p.rolle : null;
  const letzteGueltig = letzte && rollenCodes().includes(letzte) ? letzte : null;
  const effektiveRolle = textRolle ?? gewaehlt ?? (p.rolleGeschaetzt ? p.rolle : null) ?? letzteGueltig;

  // Mehrere Zeilen: je Zeile Kurzschrift, Ebene und Rolle (eigene > Eltern-Zeile > gewählt > geschätzt > zuletzt)
  const zeilen = useMemo(() => {
    if (!mehrzeilig) return [];
    const roh = zerlegeZeilen(text);
    const ordnung = ordneEbenen(roh.map((z) => z.ebene));
    const aus: { text: string; quelle: number; ebene: number; p: ErfassungDaten; rolle: Rolle | null }[] = [];
    roh.forEach((z, i) => {
      const pz = parseErfassung(z.text, personen, heute(), rollen, { termine });
      const eigene = pz.rolle && !pz.rolleGeschaetzt ? pz.rolle : null;
      const eltern = ordnung[i].eltern != null ? aus[ordnung[i].eltern!] : null;
      const rolle = eigene ?? eltern?.rolle ?? gewaehlt ?? (pz.rolleGeschaetzt ? pz.rolle : null) ?? letzteGueltig;
      aus.push({ text: z.text, quelle: z.quelle, ebene: ordnung[i].ebene, p: pz, rolle });
    });
    return aus;
  }, [mehrzeilig, text, personen, rollen, termine, gewaehlt, letzteGueltig]);
  const zuViele = zeilen.length > MAX_ZEILEN;

  // ---------- Hinweis auf Doppeltes ----------
  useEffect(() => {
    const t = setTimeout(() => setRuhigerText(text), 350);
    return () => clearTimeout(t);
  }, [text]);
  const ruhig = ruhigerText === text;
  const aehnlichZu = (pz: ErfassungDaten, schluessel: string): Aehnliche[] =>
    !dublettenAn || !ruhig || !pz.titel || trotzdem.has(schluessel)
      ? []
      : findeAehnliche({ titel: pz.titel, personen: [...personenDerErfassung(pz).map((r) => r.id), pz.wartetAuf?.id ?? null] }, aufgaben, { heute: heute() });
  const aehnlich = useMemo(
    () => (mehrzeilig ? [] : aehnlichZu(p, text.trim())),
    [mehrzeilig, p, text, ruhig, dublettenAn, aufgaben, trotzdem],
  );
  const aehnlichJeZeile = useMemo(
    () => zeilen.slice(0, MAX_ZEILEN).map((z) => aehnlichZu(z.p, z.text)),
    [zeilen, ruhig, dublettenAn, aufgaben, trotzdem],
  );
  const hinweisText = (x: Aehnliche) =>
    aehnlichText(x, { heute: heute(), zeigeVertraulich: vertraulichZeigen, personName: (id) => personen.find((y) => y.id === id)?.name });
  const ignoriere = (schluessel: string) => setTrotzdem((s) => new Set(s).add(schluessel));

  /** Neuen Text als Verlaufseintrag an die bestehende Aufgabe hängen statt eine neue anzulegen. */
  const anhaengen = async (x: Aehnliche, zeile: { text: string; quelle: number } | null) => {
    const eintrag = (zeile ? zeile.text : text).trim();
    if (!eintrag || beschaeftigt) return;
    setBeschaeftigt(true);
    try {
      await neuerEintrag(x.aufgabe.id, eintrag);
      melde(`Als Kommentar angehängt an ${x.aufgabe.vertraulich && !vertraulichZeigen ? 'die vertrauliche Aufgabe' : `„${x.aufgabe.titel}“`}`);
      if (zeile) entferneZeile(zeile.quelle);
      else {
        setText(vorbelegung);
        onFertig?.();
      }
    } catch (err) {
      melde((err as Error).message, 'fehler');
    } finally {
      setBeschaeftigt(false);
    }
  };
  const ohneTitel = zeilen.filter((z) => !z.p.titel).length;
  const ohneRolle = zeilen.filter((z) => !z.rolle).length;

  const vorschlag = useMemo(
    () => (cursor == null || zu || beschaeftigt ? null : vorschlaegeFuer(text, cursor, { personen, aufgaben })),
    [text, cursor, zu, beschaeftigt, personen, aufgaben],
  );
  const vorschlagSchluessel = vorschlag ? `${vorschlag.stelle.anfang}:${vorschlag.eintraege.map((e) => e.schluessel).join(',')}` : '';
  useEffect(() => {
    setAktiv(0);
    setBewegt(false);
  }, [vorschlagSchluessel]);
  const aktivIndex = vorschlag ? Math.min(aktiv, vorschlag.eintraege.length - 1) : 0;

  const aendern = (neu: string, c: number | null) => {
    setText(neu);
    setCursor(c);
    setZu(false);
  };

  const nehmen = (v: Vorschlag) => {
    if (!vorschlag) return;
    const r = ersetzeToken(text, vorschlag.stelle, v.einfuegen);
    naechsterCursor.current = r.cursor;
    aendern(r.text, r.cursor);
  };

  /** Text an der Cursorposition einfügen (Umschalt+Enter im Eingabefeld, mehrzeiliges Einfügen). */
  const einfuegen = (f: Feld, neu: string) => {
    const a = f.selectionStart ?? text.length;
    const b = f.selectionEnd ?? a;
    const ergebnis = text.slice(0, a) + neu + text.slice(b);
    naechsterCursor.current = a + neu.length;
    aendern(ergebnis, a + neu.length);
  };

  const entferneZeile = (quelle: number) => {
    const teile = text.split('\n');
    teile.splice(quelle, 1);
    const neu = teile.join('\n').replace(/^\n+/, '');
    // nur noch eine Zeile: zurück ins einzeilige Feld (ohne Einrückung und Aufzählungszeichen)
    const rest = zerlegeZeilen(neu);
    const ergebnis = rest.length <= 1 ? (rest[0]?.text ?? '') : neu;
    naechsterCursor.current = ergebnis.length;
    aendern(ergebnis, ergebnis.length);
  };

  const speichernEinzeln = async () => {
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

  const speichernMehrere = async () => {
    if (beschaeftigt || !zeilen.length) return;
    if (zuViele) {
      melde(`Höchstens ${MAX_ZEILEN} Zeilen auf einmal (jetzt ${zeilen.length}). Bitte aufteilen.`, 'fehler');
      return;
    }
    if (ohneTitel) {
      melde(`${ohneTitel === 1 ? 'Eine Zeile hat' : `${ohneTitel} Zeilen haben`} noch keinen Titel.`, 'fehler');
      return;
    }
    if (ohneRolle) {
      melde(`Bitte eine Rolle wählen (${rollenCodes().join(', ')}) oder als erstes Wort der Zeile schreiben.`, 'fehler');
      return;
    }
    setBeschaeftigt(true);
    try {
      const neu = await erfasseZeilen(zeilen.map((z) => ({ text: z.text, ebene: z.ebene, rolle: z.rolle })));
      if (gewaehlt) {
        localStorage.setItem(LETZTE_ROLLE, gewaehlt);
        setLetzte(gewaehlt);
      }
      setGewaehlt(null);
      naechsterCursor.current = vorbelegung.length;
      setText(vorbelegung);
      const n = neu.length;
      melde(`${n} Aufgabe${n === 1 ? '' : 'n'} angelegt`, 'info', {
        label: 'Rückgängig',
        ausfuehren: () => {
          schliesseMeldung();
          void (async () => {
            // Unteraufgaben zuerst, dann die Eltern
            for (const a of [...neu].reverse()) await loesche(a.id);
            melde(`${n} Aufgabe${n === 1 ? '' : 'n'} wieder gelöscht`);
          })();
        },
      });
      onFertig?.();
    } catch (err) {
      melde(err instanceof NetzFehler ? 'Offline: mehrere Zeilen gehen nur mit Verbindung. Der Text bleibt stehen.' : (err as Error).message, 'fehler');
    } finally {
      setBeschaeftigt(false);
    }
  };

  const speichern = () => (mehrzeilig ? speichernMehrere() : speichernEinzeln());

  const taste = (e: ReactKeyboardEvent<Feld>) => {
    if (e.nativeEvent.isComposing) return;
    if (vorschlag) {
      const n = vorschlag.eintraege.length;
      if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
        e.preventDefault();
        setAktiv((aktivIndex + (e.key === 'ArrowDown' ? 1 : n - 1)) % n);
        setBewegt(true);
        return;
      }
      // Enter nach einem bloßen „>“ oder „+“ speichert weiter, außer es wurde mit ↑/↓ gewählt
      const enterNimmt = e.key === 'Enter' && (vorschlag.stelle.suche !== '' || bewegt);
      if ((e.key === 'Tab' || enterNimmt) && !e.shiftKey && !e.altKey && !e.metaKey && !e.ctrlKey) {
        e.preventDefault();
        nehmen(vorschlag.eintraege[aktivIndex]);
        return;
      }
      if (e.key === 'Escape') {
        e.preventDefault();
        e.stopPropagation(); // nur die Liste schließen, nicht das Sheet
        setZu(true);
        return;
      }
    }
    if (e.key === 'Enter' && e.shiftKey) {
      // im Textfeld macht der Browser die neue Zeile selbst
      if (!mehrzeilig) {
        e.preventDefault();
        einfuegen(e.currentTarget, '\n');
      }
      return;
    }
    if (e.key === 'Enter') {
      e.preventDefault();
      void speichern();
    }
  };

  const einfuegenAusZwischenablage = (e: ClipboardEvent<Feld>) => {
    if (mehrzeilig) return; // das Textfeld behält Zeilenumbrüche selbst
    const t = e.clipboardData.getData('text/plain').replace(/\r\n?/g, '\n').replace(/\n+$/, '');
    if (!t.includes('\n')) return;
    e.preventDefault();
    einfuegen(e.currentTarget, t);
  };

  const feldProps = {
    value: text,
    onChange: (e: { target: Feld }) => aendern(e.target.value, e.target.selectionStart),
    onSelect: (e: { currentTarget: Feld }) => setCursor(e.currentTarget.selectionStart === e.currentTarget.selectionEnd ? e.currentTarget.selectionStart : null),
    onFocus: (e: { currentTarget: Feld }) => {
      clearTimeout(blurTimer.current);
      setCursor(e.currentTarget.selectionStart);
    },
    // verzögert, damit ein Tipp auf einen Vorschlag noch ankommt
    onBlur: () => {
      blurTimer.current = setTimeout(() => setCursor(null), 150);
    },
    onKeyDown: taste,
    onPaste: einfuegenAusZwischenablage,
    'aria-label': mehrzeilig ? 'Neue Aufgaben, eine je Zeile' : 'Neue Aufgabe',
    'aria-autocomplete': 'list' as const,
    'aria-controls': vorschlag ? listeId : undefined,
    'aria-expanded': !!vorschlag,
    'aria-activedescendant': vorschlag ? `${listeId}-${aktivIndex}` : undefined,
    role: 'combobox',
    enterKeyHint: 'done' as const,
    autoComplete: 'off',
    autoCorrect: 'on',
    spellCheck: true,
  };

  const n = zeilen.length;

  return (
    <div className={`erfassung ${kompakt ? 'erfassung-kompakt' : ''} ${mehrzeilig ? 'erfassung-mehrzeilig' : ''}`}>
      <div className="erfassung-zeile">
        <Icon name="plus" />
        {mehrzeilig ? (
          <textarea ref={feld as RefObject<HTMLTextAreaElement>} rows={2} {...feldProps} />
        ) : (
          <input ref={feld as RefObject<HTMLInputElement>} placeholder="Neue Aufgabe … z. B. S >Name Bericht prüfen bis fr !" {...feldProps} />
        )}
        <button
          className="knopf primaer"
          onClick={() => void speichern()}
          disabled={beschaeftigt || (mehrzeilig ? !n || zuViele : !p.titel)}
          aria-label={mehrzeilig ? `${n} Aufgabe${n === 1 ? '' : 'n'} anlegen` : undefined}
        >
          {mehrzeilig ? (
            <>
              {n} <span className="erfassung-breit">Aufgabe{n === 1 ? '' : 'n'} </span>anlegen
            </>
          ) : (
            'Speichern'
          )}
        </button>
      </div>

      {vorschlag && (
        <ul className="erfassung-vorschlaege" role="listbox" id={listeId} aria-label={vorschlag.stelle.art === 'tag' ? 'Schlagwörter' : 'Personen'}>
          {vorschlag.eintraege.map((v, i) => (
            <li
              key={v.schluessel}
              id={`${listeId}-${i}`}
              role="option"
              aria-selected={i === aktivIndex}
              className={i === aktivIndex ? 'an' : ''}
              // Fokus im Feld lassen (Maus und Touch), übernommen wird beim Klick
              onMouseDown={(e) => e.preventDefault()}
              onPointerDown={(e) => e.preventDefault()}
              onMouseEnter={() => setAktiv(i)}
              onClick={() => nehmen(v)}
            >
              <span className="vorschlag-titel">
                {v.titel}
                {v.runde && <span className="chip chip-leise">Runde</span>}
              </span>
              <span className="vorschlag-zusatz">
                {v.zusatz}
                {v.mehrdeutig && <em>{v.zusatz ? ' · ' : ''}nicht eindeutig, Kürzel vergeben</em>}
              </span>
              {vorschlag.stelle.art === 'person' && (
                <code className="vorschlag-form">
                  {vorschlag.stelle.praefix}
                  {v.einfuegen}
                </code>
              )}
            </li>
          ))}
        </ul>
      )}

      <div className="erfassung-rollen" role="radiogroup" aria-label="Rolle">
        {rollenCodes().map((r) => (
          <button
            key={r}
            role="radio"
            aria-checked={mehrzeilig ? gewaehlt === r || (!gewaehlt && letzteGueltig === r) : effektiveRolle === r}
            className={`rollen-wahl ${(mehrzeilig ? (gewaehlt ?? letzteGueltig) === r : effektiveRolle === r) ? 'an' : ''}`}
            onClick={() => setGewaehlt(r)}
            disabled={!mehrzeilig && !!textRolle}
            title={mehrzeilig ? `${rolleKurz(r)} für Zeilen ohne eigene Rolle` : rolleKurz(r)}
          >
            <b style={rolleStil(r)}>{r}</b>
            <span>{rolleKurz(r)}</span>
          </button>
        ))}
      </div>

      {mehrzeilig ? (
        <div className="erfassung-mehrere" aria-live="polite">
          <div className="erfassung-mehrere-kopf">
            {zuViele ? (
              <span className="chip chip-warn">
                Höchstens {MAX_ZEILEN} Zeilen auf einmal, jetzt {n}. Bitte aufteilen.
              </span>
            ) : (
              <span>
                {n} Aufgabe{n === 1 ? '' : 'n'}, eine je Zeile{zeilen.some((z) => z.ebene > 0) ? ', eingerückte als Unteraufgabe' : ''}
              </span>
            )}
          </div>
          <ul className="erfassung-mehrere-liste">
            {zeilen.slice(0, MAX_ZEILEN).map((z, zi) => (
              <li key={`${z.quelle}:${z.text}`} style={{ paddingLeft: `${z.ebene * 18 + 4}px` }} className={aehnlichJeZeile[zi]?.length ? 'erfassung-doppelt' : undefined}>
                {z.ebene > 0 && <span className="erfassung-unter" aria-label="Unteraufgabe">↳</span>}
                {z.rolle ? (
                  <b className="erfassung-rolle" style={rolleStil(z.rolle)} title={rolleKurz(z.rolle)}>
                    {z.rolle}
                  </b>
                ) : (
                  <span className="chip chip-warn">Rolle?</span>
                )}
                <span className="erfassung-mehrere-chips">
                  {z.p.titel ? <VorschauChips p={z.p} /> : <span className="chip chip-warn">ohne Titel: {z.text}</span>}
                </span>
                <button type="button" className="erfassung-entfernen" onClick={() => entferneZeile(z.quelle)} aria-label={`Zeile „${z.p.titel || z.text}“ entfernen`} title="Zeile entfernen">
                  ×
                </button>
                {aehnlichJeZeile[zi]?.length > 0 && (
                  <AehnlichHinweis
                    treffer={aehnlichJeZeile[zi]}
                    text={hinweisText}
                    gesperrt={beschaeftigt}
                    kompakt
                    onTrotzdem={() => ignoriere(z.text)}
                    onOeffnen={(x) => oeffneAufgabe(x.aufgabe.id)}
                    onAnhaengen={(x) => void anhaengen(x, z)}
                  />
                )}
              </li>
            ))}
          </ul>
        </div>
      ) : (
        text.trim() &&
        text.trim() !== vorbelegung.trim() && (
          <>
            <div className="vorschau" aria-live="polite">
              <VorschauChips p={p} />
            </div>
            {aehnlich.length > 0 && (
              <AehnlichHinweis
                treffer={aehnlich}
                text={hinweisText}
                gesperrt={beschaeftigt}
                onTrotzdem={() => void speichern()}
                onOeffnen={(x) => oeffneAufgabe(x.aufgabe.id)}
                onAnhaengen={(x) => void anhaengen(x, null)}
              />
            )}
          </>
        )
      )}
    </div>
  );
}

/**
 * „Ähnlich: <Titel> (offen, Max Muster, fällig Fr)“ mit Trotzdem anlegen, Zur bestehenden öffnen und
 * Als Kommentar anhängen. Zeigt die ähnlichste Aufgabe, weitere als Zahl.
 */
function AehnlichHinweis({
  treffer,
  text,
  gesperrt,
  kompakt = false,
  onTrotzdem,
  onOeffnen,
  onAnhaengen,
}: {
  treffer: Aehnliche[];
  text: (x: Aehnliche) => string;
  gesperrt: boolean;
  kompakt?: boolean;
  onTrotzdem: () => void;
  onOeffnen: (x: Aehnliche) => void;
  onAnhaengen: (x: Aehnliche) => void;
}) {
  const x = treffer[0];
  const weitere = treffer.length - 1;
  return (
    <div className={`erfassung-aehnlich ${kompakt ? 'kompakt' : ''}`} role="status">
      <span className="erfassung-aehnlich-text">
        <b>Ähnlich:</b> {text(x)}
        {weitere > 0 && <span className="leise"> · und {weitere} weitere</span>}
      </span>
      <span className="erfassung-aehnlich-knoepfe">
        <button type="button" className="knopf klein" disabled={gesperrt} onClick={onTrotzdem} title={kompakt ? 'Hinweis ausblenden, Zeile wird angelegt' : 'Neue Aufgabe anlegen (Enter)'}>
          Trotzdem anlegen
        </button>
        <button type="button" className="knopf klein" onClick={() => onOeffnen(x)}>
          Zur bestehenden öffnen
        </button>
        <button type="button" className="knopf klein" disabled={gesperrt} onClick={() => onAnhaengen(x)} title="Den neuen Text als Verlaufseintrag an die bestehende Aufgabe hängen, keine neue anlegen">
          Als Kommentar anhängen
        </button>
      </span>
    </div>
  );
}

const WT = ['So', 'Mo', 'Di', 'Mi', 'Do', 'Fr', 'Sa'];
/** „Mi 23.12.“ */
const wtDatum = (iso: string) => {
  const d = ausIso(iso);
  return `${WT[d.getDay()]} ${d.getDate()}.${d.getMonth() + 1}.`;
};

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
      {p.terminFrist &&
        (p.terminFrist.datum ? (
          <span className="chip" title="Nächster Regeltermin">
            <Icon name="kalender" gross={12} /> bis {p.terminFrist.name} → {wtDatum(p.terminFrist.datum)}
          </span>
        ) : (
          <span className="chip chip-warn">{p.terminFrist.hinweis}</span>
        ))}
      {p.faellig && !p.wartetAuf && !p.terminFrist && (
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
        <tr><td><code>&gt;Name</code></td><td>delegiert an, „wartet auf“; nachhaken am genannten Datum, sonst nach der üblichen Frist der Person (Standard 3 Werktage, bei der Person einstellbar). Weitere <code>&gt;Namen</code> zählen als betroffen</td></tr>
        <tr><td><code>+Name</code></td><td>Gesprächsthema für die Agenda (1:1, Jour fixe), mehrfach möglich: <code>+Max +Martina</code> steht bei beiden auf der Agenda</td></tr>
        <tr><td><code>@Name</code></td><td>betrifft Person, mehrfach möglich: <code>@Max @Martina</code>; die erste ist die Hauptperson</td></tr>
        <tr><td><code>!</code> / <code>!!</code></td><td>Priorität hoch / sehr hoch</td></tr>
        <tr><td><code>bis fr</code>, <code>15.1.</code>, <code>morgen</code>, <code>+3</code>, <code>+2w</code>, <code>kw3</code></td><td>Fälligkeit</td></tr>
        <tr>
          <td><code>bis jf</code>, <code>bis 1:1</code>, <code>bis termin</code></td>
          <td>
            bis zum nächsten Regeltermin mit der Person der Aufgabe (z. B. <code>&gt;Max Bericht bis jf</code>); <code>bis termin</code> nimmt auch eine Runde, in der die Person ist. Ausfälle und
            verschobene Wochen zählen mit; der Termin heute zählt nicht
          </td>
        </tr>
        <tr>
          <td><code>bis weekly</code>, <code>bis Teamrunde</code></td>
          <td>bis zum nächsten Termin der Runde bzw. des Termins mit diesem Namen oder Kürzel. Gibt es keinen passenden Termin, bleibt die Fälligkeit leer und die Vorschau sagt warum</td>
        </tr>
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
        <tr>
          <td><code>&gt;Ma</code> <code>@Mi</code> <code>+We</code> <code>#au</code></td>
          <td>
            Vorschläge beim Tippen: passende Personen (Name, Vorname, Nachname, Kürzel; Runden markiert) bzw. vorhandene Schlagwörter, die meistgenutzten zuerst. <kbd>↑</kbd>/<kbd>↓</kbd> wählen,{' '}
            <kbd>Tab</kbd> oder <kbd>Enter</kbd> übernehmen, <kbd>Esc</kbd> schließt; auf dem iPhone antippen. Eingesetzt wird eine eindeutige Form (Name, sonst Kürzel, sonst Vorname)
          </td>
        </tr>
        <tr>
          <td>mehrere Zeilen</td>
          <td>
            Einfügen oder <kbd>Umschalt</kbd>+<kbd>Enter</kbd>: eine Aufgabe je Zeile, höchstens {MAX_ZEILEN}. Vorschau je Zeile, mit × entfernen, dann „N Aufgaben anlegen“ (Rückgängig in der Meldung).
            Aufzählungszeichen (<code>-</code>, <code>•</code>, <code>1.</code>, <code>[ ]</code>) fallen weg; um zwei Leerzeichen eingerückte Zeilen oder <code>↳</code> werden Unteraufgaben der Zeile darüber (höchstens 3 Ebenen). Die gewählte Rolle gilt für Zeilen ohne eigene
          </td>
        </tr>
        <tr><td colSpan={2}><a href="#/karte">Kurzschrift-Karte (A6) zum Ausdrucken</a></td></tr>
      </tbody>
    </table>
  );
}
