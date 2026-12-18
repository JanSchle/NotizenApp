// Kleine UI-Bausteine: Linien-Icons, Rollen-Abzeichen, Sheet, Abschnitt.

import { useEffect, useState, type ReactNode } from 'react';
import type { CSSProperties } from 'react';
import type { Rolle } from '../../shared/types.ts';
import { rollenDef } from '../../shared/types.ts';
import { zustand } from './store.ts';
import { qrMatrix, qrSvgPfad } from '../../shared/qr.ts';

const PFADE: Record<string, string> = {
  check: 'M5 12.5l4.5 4.5L19 7.5',
  plus: 'M12 5v14M5 12h14',
  stern: 'M12 3.5l2.6 5.4 5.9.8-4.3 4.1 1 5.8L12 16.9l-5.2 2.7 1-5.8-4.3-4.1 5.9-.8z',
  uhr: 'M12 7v5l3 2M21 12a9 9 0 11-18 0 9 9 0 0118 0z',
  person: 'M12 12a4 4 0 100-8 4 4 0 000 8zM4 20c1.5-3.5 4.5-5 8-5s6.5 1.5 8 5',
  pfeil: 'M5 12h13M13 6l6 6-6 6',
  zurueck: 'M19 12H6M11 6l-6 6 6 6',
  zahnrad:
    'M12 15a3 3 0 100-6 3 3 0 000 6zM19.4 15a1.7 1.7 0 00.3 1.8l.1.1a2 2 0 11-2.8 2.8l-.1-.1a1.7 1.7 0 00-1.8-.3 1.7 1.7 0 00-1 1.5V21a2 2 0 11-4 0v-.1a1.7 1.7 0 00-1.1-1.5 1.7 1.7 0 00-1.8.3l-.1.1a2 2 0 11-2.8-2.8l.1-.1a1.7 1.7 0 00.3-1.8 1.7 1.7 0 00-1.5-1H3a2 2 0 110-4h.1a1.7 1.7 0 001.5-1.1 1.7 1.7 0 00-.3-1.8l-.1-.1a2 2 0 112.8-2.8l.1.1a1.7 1.7 0 001.8.3H9a1.7 1.7 0 001-1.5V3a2 2 0 114 0v.1a1.7 1.7 0 001 1.5 1.7 1.7 0 001.8-.3l.1-.1a2 2 0 112.8 2.8l-.1.1a1.7 1.7 0 00-.3 1.8V9a1.7 1.7 0 001.5 1H21a2 2 0 110 4h-.1a1.7 1.7 0 00-1.5 1z',
  schloss: 'M6 11h12v9H6zM8.5 11V8a3.5 3.5 0 017 0v3',
  auge: 'M2.5 12S6 5.5 12 5.5 21.5 12 21.5 12 18 18.5 12 18.5 2.5 12 2.5 12zM12 15a3 3 0 100-6 3 3 0 000 6z',
  augeZu: 'M3 3l18 18M10.6 6.1A9.6 9.6 0 0112 6c6 0 9.5 6 9.5 6a16 16 0 01-3 3.6M6.6 6.6A16 16 0 002.5 12s3.5 6.5 9.5 6.5a9 9 0 004.4-1.1M9.9 9.9a3 3 0 004.2 4.2',
  kalender: 'M4 6h16v14H4zM4 10h16M8 3v4M16 3v4',
  kanban: 'M4 4h4v16H4zM10 4h4v10h-4zM16 4h4v13h-4z',
  dashboard: 'M4 4h7v9H4zM13 4h7v5h-7zM13 11h7v9h-7zM4 15h7v5H4z',
  mehr: 'M5 12h.01M12 12h.01M19 12h.01',
  kopie: 'M9 9h11v11H9zM5 15H4V4h11v1',
  papierkorb: 'M4 7h16M10 11v6M14 11v6M6 7l1 13h10l1-13M9 7V4h6v3',
  sonne: 'M12 16a4 4 0 100-8 4 4 0 000 8zM12 2v2M12 20v2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M2 12h2M20 12h2M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4',
  mond: 'M20 14.5A8.5 8.5 0 019.5 4 8.5 8.5 0 1020 14.5z',
  heute: 'M12 3v2M12 19v2M5 12H3M21 12h-2M12 16a4 4 0 100-8 4 4 0 000 8z',
  warten: 'M7 3h10M7 21h10M8 3c0 5 8 5 8 9s-8 4-8 9M16 3c0 5-8 5-8 9s8 4 8 9',
  rollen: 'M4 5h7v6H4zM13 5h7v6h-7zM4 13h7v6H4zM13 13h7v6h-7z',
  personen: 'M9 11a3.5 3.5 0 100-7 3.5 3.5 0 000 7zM2.5 20c1-3.3 3.6-5 6.5-5s5.5 1.7 6.5 5M16 4.5a3.5 3.5 0 010 6.5M18 15c1.8.6 3 2.3 3.5 5',
  woche: 'M4 6h16v14H4zM4 10h16M8 14h2M12 14h2M16 14h0M8 17h2M12 17h2',
  mond2: 'M21 12.8A9 9 0 1111.2 3a7 7 0 009.8 9.8z',
  herunter: 'M12 4v12M6 11l6 6 6-6M5 20h14',
  x: 'M6 6l12 12M18 6L6 18',
  notiz: 'M6 3h9l4 4v14H6zM14 3v5h5M9 13h7M9 17h7',
  lupe: 'M11 18a7 7 0 100-14 7 7 0 000 14zM20 20l-4-4',
  stift: 'M4 20h4L19 9l-4-4L4 16v4zM14 6l4 4',
  prompt: 'M4 5h16v11H9l-5 4zM8 9h8M8 12h5',
  hilfe: 'M12 21a9 9 0 100-18 9 9 0 000 18zM9.5 9.5a2.5 2.5 0 114 2c-.9.6-1.5 1.1-1.5 2.2M12 17h.01',
  kamera: 'M3 8h4l2-3h6l2 3h4v11H3zM12 16.5a3.5 3.5 0 100-7 3.5 3.5 0 000 7z',
  hoch: 'M12 19V6M6 11l6-6 6 6',
  runter: 'M12 5v13M6 13l6 6 6-6',
  wolkeAus: 'M3 3l18 18M8 8a5 5 0 00-1 9.9h10.5M19.5 16.5A3.5 3.5 0 0017 10a6 6 0 00-6.4-4.9',
  unter: 'M6 4v8a4 4 0 004 4h9M15 12l4 4-4 4',
  kette: 'M10 14a4 4 0 005.7 0l3-3a4 4 0 00-5.7-5.7l-1 1M14 10a4 4 0 00-5.7 0l-3 3a4 4 0 005.7 5.7l1-1',
  sichten: 'M3 5h18l-7 8v6l-4-2v-4z',
  team: 'M8 11a3 3 0 100-6 3 3 0 000 6zM16 11a3 3 0 100-6 3 3 0 000 6zM2 20c.8-3 3.2-4.5 6-4.5s5.2 1.5 6 4.5M14.5 15.6c.5-.1 1-.1 1.5-.1 2.8 0 5.2 1.5 6 4.5',
  vorhaben: 'M4 20V5h10l1 2h5v9h-9l-1-2H6M4 5v15',
  entscheidung: 'M12 3v18M5 7h14M5 7l-3 6a3 3 0 006 0zM19 7l-3 6a3 3 0 006 0zM8 21h8',
  ziel: 'M21 12a9 9 0 11-18 0 9 9 0 0118 0zM17 12a5 5 0 11-10 0 5 5 0 0110 0zM13 12a1 1 0 11-2 0 1 1 0 012 0z',
};

export function Icon({ name, gross = 20, titel }: { name: keyof typeof PFADE | string; gross?: number; titel?: string }) {
  return (
    <svg
      className="icon"
      width={gross}
      height={gross}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={1.8}
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden={titel ? undefined : true}
      role={titel ? 'img' : undefined}
    >
      {titel && <title>{titel}</title>}
      <path d={PFADE[name] ?? ''} />
    </svg>
  );
}

// ---------- Rollen (je Benutzer eingestellt) ----------

export const rollenCodes = (): Rolle[] => zustand().rollen.map((r) => r.code);
export const rolleKurz = (code: Rolle) => rollenDef(zustand().rollen, code).kurz;
export const rolleName = (code: Rolle) => rollenDef(zustand().rollen, code).name;

/** Schrift schwarz oder weiß, je nachdem, was auf der Rollenfarbe besser lesbar ist. */
export function textFarbe(hex: string): string {
  const n = parseInt(hex.slice(1), 16);
  const [r, g, b] = [(n >> 16) & 255, (n >> 8) & 255, n & 255].map((v) => {
    const c = v / 255;
    return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  });
  const l = 0.2126 * r + 0.7152 * g + 0.0722 * b;
  return (1.05) / (l + 0.05) > (l + 0.05) / 0.05 ? '#ffffff' : '#0b0e10';
}

export function rolleStil(code: Rolle): CSSProperties {
  const f = rollenDef(zustand().rollen, code).farbe;
  return { background: f, color: textFarbe(f) };
}

export function RollenBadge({ rolle, lang = false }: { rolle: Rolle; lang?: boolean }) {
  return (
    <span className="rolle" title={rolleName(rolle)}>
      <b style={rolleStil(rolle)}>{rolle}</b>
      {lang && <span>{rolleKurz(rolle)}</span>}
    </span>
  );
}

export function Sheet({ offen, onZu, titel, children, breit = false }: { offen: boolean; onZu: () => void; titel: string; children: ReactNode; breit?: boolean }) {
  useEffect(() => {
    if (!offen) return;
    const taste = (e: KeyboardEvent) => e.key === 'Escape' && onZu();
    window.addEventListener('keydown', taste);
    document.body.classList.add('gesperrt');
    return () => {
      window.removeEventListener('keydown', taste);
      document.body.classList.remove('gesperrt');
    };
  }, [offen, onZu]);
  if (!offen) return null;
  return (
    <div className="sheet-hintergrund" onMouseDown={(e) => e.target === e.currentTarget && onZu()}>
      <div className={`sheet ${breit ? 'sheet-breit' : ''}`} role="dialog" aria-modal="true" aria-label={titel}>
        <div className="sheet-kopf">
          <h2>{titel}</h2>
          <button className="icon-knopf" onClick={onZu} aria-label="Schließen">
            <Icon name="x" />
          </button>
        </div>
        <div className="sheet-inhalt">{children}</div>
      </div>
    </div>
  );
}

// ---------- Rückfrage mit mehreren Antworten ----------

export interface FrageOption<T extends string> {
  wert: T;
  label: string;
  primaer?: boolean;
}
interface OffeneFrage {
  titel: string;
  text: ReactNode;
  optionen: FrageOption<string>[];
  antwort: (wert: string | null) => void;
}
let setzeFrage: (f: OffeneFrage | null) => void = () => {};

/** Zeigt eine Rückfrage über allem anderen (auch über einem offenen Sheet). null = abgebrochen. */
export function frage<T extends string>(titel: string, text: ReactNode, optionen: FrageOption<T>[]): Promise<T | null> {
  return new Promise((ok) => setzeFrage({ titel, text, optionen, antwort: (w) => ok(w as T | null) }));
}

export function FrageHost() {
  const [f, setF] = useState<OffeneFrage | null>(null);
  setzeFrage = setF;
  useEffect(() => {
    if (!f) return;
    // in der Capture-Phase, damit Escape nur die Rückfrage schließt und nicht das Sheet darunter
    const taste = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return;
      e.stopPropagation();
      f.antwort(null);
      setF(null);
    };
    window.addEventListener('keydown', taste, true);
    return () => window.removeEventListener('keydown', taste, true);
  }, [f]);
  if (!f) return null;
  const antworte = (w: string | null) => {
    f.antwort(w);
    setF(null);
  };
  return (
    <div className="sheet-hintergrund frage-hintergrund" onMouseDown={(e) => e.target === e.currentTarget && antworte(null)}>
      <div className="sheet frage" role="alertdialog" aria-modal="true" aria-label={f.titel}>
        <div className="sheet-kopf">
          <h2>{f.titel}</h2>
        </div>
        <div className="sheet-inhalt">
          <div className="frage-text">{f.text}</div>
          <div className="frage-knoepfe">
            {f.optionen.map((o, i) => (
              <button key={o.wert} className={`knopf ${o.primaer ? 'primaer' : ''}`} onClick={() => antworte(o.wert)} autoFocus={i === 0}>
                {o.label}
              </button>
            ))}
            <button className="knopf text" onClick={() => antworte(null)}>
              Abbrechen
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}

// ---------- Auswahl über eine Suche (Personen, Aufgaben) ----------

export interface Treffer {
  key: string | number;
  inhalt: ReactNode;
  wahl: () => void;
}

/**
 * Suchfeld mit Trefferliste darunter, für Touch gebaut (große Zeilen, kein Aufklappen über Fokus).
 * Enter wählt den ersten Treffer. `finde` liefert die Treffer zum Suchtext (auch leer = Vorschläge).
 */
export function SuchAuswahl({ platzhalter, finde, onZu, leerText = 'Keine Treffer.', label }: { platzhalter: string; finde: (text: string) => Treffer[]; onZu: () => void; leerText?: string; label: string }) {
  const [text, setText] = useState('');
  const treffer = finde(text.trim()).slice(0, 8);
  return (
    <div className="such-auswahl">
      <div className="mit-knopf">
        <input
          type="search"
          value={text}
          autoFocus
          placeholder={platzhalter}
          aria-label={label}
          enterKeyHint="done"
          autoComplete="off"
          onChange={(e) => setText(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter' && treffer[0]) {
              e.preventDefault();
              treffer[0].wahl();
              setText('');
            }
            if (e.key === 'Escape') {
              e.stopPropagation();
              onZu();
            }
          }}
        />
        <button className="knopf klein" onClick={onZu}>
          Fertig
        </button>
      </div>
      <ul className="such-treffer" aria-label="Treffer">
        {treffer.length === 0 && <li className="leise such-leer">{leerText}</li>}
        {treffer.map((t) => (
          <li key={t.key}>
            <button
              className="such-treffer-knopf"
              onClick={() => {
                t.wahl();
                setText('');
              }}
            >
              {t.inhalt}
            </button>
          </li>
        ))}
      </ul>
    </div>
  );
}

/** Vergleichsform für Suchen: klein, ohne Akzente. */
export function normal(s: string): string {
  return s.toLowerCase().normalize('NFKD').replace(/[̀-ͯ]/g, '');
}

export function Abschnitt({ titel, anzahl, children, hinweis, akzent }: { titel: string; anzahl?: number; children: ReactNode; hinweis?: ReactNode; akzent?: boolean }) {
  return (
    <section className={`abschnitt ${akzent ? 'abschnitt-akzent' : ''}`}>
      <h3>
        {titel}
        {anzahl !== undefined && <span className="zaehler">{anzahl}</span>}
      </h3>
      {hinweis && <p className="hinweis">{hinweis}</p>}
      {children}
    </section>
  );
}

export function Leer({ children }: { children: ReactNode }) {
  return <p className="leer">{children}</p>;
}

/** QR-Code als SVG (für die Einrichtung der Authenticator-App). */
export function QrCode({ text, titel = 'QR-Code' }: { text: string; titel?: string }) {
  const { pfad, groesse } = qrSvgPfad(qrMatrix(text));
  return (
    <svg className="qr" viewBox={`0 0 ${groesse} ${groesse}`} role="img" aria-label={titel} shapeRendering="crispEdges">
      <rect width={groesse} height={groesse} fill="#fff" />
      <path d={pfad} fill="#000" />
    </svg>
  );
}
