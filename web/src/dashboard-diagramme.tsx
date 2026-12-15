// Diagramme der Dashboards als eigenes SVG, ohne Bibliothek: Kennzahl, Balken, Verlauf, Ring.
// Farben kommen aus den Rollenfarben bzw. aus CSS-Variablen (dashboards.css), damit hell und dunkel passen.

import { useEffect, useRef, useState } from 'react';
import type { Gruppe, GruppierNach } from '../../shared/filter.ts';
import type { Messgroesse, WochenWert } from '../../shared/dashboard.ts';
import { rollenDef } from '../../shared/types.ts';
import { zustand } from './store.ts';

/** Reihenfolge der Diagrammfarben (CSS-Variablen, im dunklen Modus aufgehellt). */
const PALETTE = ['var(--dg-1)', 'var(--dg-2)', 'var(--dg-3)', 'var(--dg-4)', 'var(--dg-5)', 'var(--dg-6)', 'var(--dg-7)', 'var(--dg-8)'];
const STATUS_FARBE: Record<string, string> = { offen: 'var(--dg-1)', wartet: 'var(--dg-2)', erledigt: 'var(--dg-6)', verworfen: 'var(--dg-4)' };
const PRIO_FARBE: Record<string, string> = { '0': 'var(--dg-2)', '1': 'var(--dg-1)', '2': 'var(--dg-3)' };

/** Farbe einer Gruppe: Rollen in ihrer Farbe, Status und Priorität fest, sonst der Reihe nach. */
export function gruppenFarbe(nach: GruppierNach | 'vergleich' | undefined, g: Pick<Gruppe, 'schluessel'>, i: number): string {
  if (g.schluessel === 'ohne') return 'var(--dg-ohne)';
  if (nach === 'rolle') return rollenDef(zustand().rollen, g.schluessel).farbe;
  if (nach === 'status') return STATUS_FARBE[g.schluessel] ?? PALETTE[i % PALETTE.length];
  if (nach === 'prio') return PRIO_FARBE[g.schluessel] ?? PALETTE[i % PALETTE.length];
  if (nach === 'vergleich') return g.schluessel === 'ja' ? 'var(--dg-1)' : 'var(--dg-ohne)';
  return PALETTE[i % PALETTE.length];
}

/** Breite eines Elements, aktualisiert bei Größenänderung. */
function useBreite<T extends HTMLElement>(): [React.RefObject<T | null>, number] {
  const ref = useRef<T>(null);
  const [b, setB] = useState(0);
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    setB(el.clientWidth);
    const ro = new ResizeObserver(() => setB(el.clientWidth));
    ro.observe(el);
    return () => ro.disconnect();
  }, []);
  return [ref, b];
}

// ---------- Kennzahl ----------

export function Kennzahl({ wert, warn, schwelle, onTipp }: { wert: number; warn: boolean; schwelle?: number | null; onTipp?: () => void }) {
  return (
    <button className={`db-kennzahl ${warn ? 'warn' : ''}`} onClick={onTipp} disabled={!onTipp} aria-label={`${wert} Aufgaben${warn ? ', über der Schwelle' : ''}. Antippen zeigt die Aufgaben.`}>
      <b>{wert}</b>
      {schwelle != null && <span>{warn ? `ab ${schwelle} rot` : `rot ab ${schwelle}`}</span>}
    </button>
  );
}

// ---------- Balken ----------

/** Waagrechte Balken: Beschriftung links, Balken als SVG, Zahl rechts. Jede Zeile ist antippbar. */
export function Balken({ gruppen, nach, onTipp, max = 8 }: { gruppen: Gruppe[]; nach?: GruppierNach; onTipp?: (g: Gruppe) => void; max?: number }) {
  const [alle, setAlle] = useState(false);
  if (!gruppen.length) return <p className="leer">Keine passenden Aufgaben.</p>;
  const hoechst = Math.max(...gruppen.map((g) => g.ids.length), 1);
  const gezeigt = alle ? gruppen : gruppen.slice(0, max);
  return (
    <div className="db-balken">
      {gezeigt.map((g, i) => (
        <button key={g.schluessel} className="db-balken-zeile" onClick={() => onTipp?.(g)} aria-label={`${g.label}: ${g.ids.length}`}>
          <span className="db-balken-label" title={g.label}>
            {g.label}
          </span>
          <svg className="db-balken-spur" viewBox="0 0 100 10" preserveAspectRatio="none" aria-hidden="true">
            <rect x="0" y="0" width="100" height="10" rx="2" className="db-spur" />
            <rect x="0" y="0" width={Math.max(1.5, (g.ids.length / hoechst) * 100)} height="10" rx="2" fill={gruppenFarbe(nach, g, i)} />
          </svg>
          <span className="db-balken-zahl">{g.ids.length}</span>
        </button>
      ))}
      {gruppen.length > max && (
        <button className="knopf text klein" onClick={() => setAlle(!alle)}>
          {alle ? 'Weniger' : `+${gruppen.length - max} weitere`}
        </button>
      )}
    </div>
  );
}

// ---------- Verlauf ----------

/** Linie oder Fläche je Woche, mit Kalenderwochen darunter. */
export function Verlauf({ wochen, messgroesse, darstellung = 'flaeche' }: { wochen: WochenWert[]; messgroesse: Messgroesse; darstellung?: 'linie' | 'flaeche' }) {
  const [ref, breite] = useBreite<HTMLDivElement>();
  const h = 120;
  const oben = 14;
  const unten = 18;
  const links = 4;
  const rechts = 4;
  const werte = wochen.map((w) => w[messgroesse]);
  const hoechst = Math.max(...werte, 1);
  const n = werte.length;
  const b = Math.max(breite, 120);
  const x = (i: number) => links + (n <= 1 ? 0 : (i / (n - 1)) * (b - links - rechts));
  const y = (v: number) => oben + (1 - v / hoechst) * (h - oben - unten);
  const linie = werte.map((v, i) => `${i ? 'L' : 'M'}${x(i).toFixed(1)},${y(v).toFixed(1)}`).join(' ');
  const flaeche = `${linie} L${x(n - 1).toFixed(1)},${h - unten} L${x(0).toFixed(1)},${h - unten} Z`;
  // höchstens etwa alle 40 px eine Beschriftung
  const jede = Math.max(1, Math.ceil(n / Math.max(1, Math.floor(b / 40))));
  const summe = werte.reduce((s, v) => s + v, 0);
  const text = `${messgroesse === 'erledigt' ? 'Erledigt' : 'Neu'} pro Woche, ${n} Wochen, zusammen ${summe}: ${wochen.map((w, i) => `KW ${w.kw} ${werte[i]}`).join(', ')}`;
  return (
    <div ref={ref} className="db-verlauf">
      {breite > 0 && (
        <svg width={b} height={h} viewBox={`0 0 ${b} ${h}`} role="img" aria-label={text}>
          <line x1={links} x2={b - rechts} y1={h - unten} y2={h - unten} className="db-achse" />
          <line x1={links} x2={b - rechts} y1={oben} y2={oben} className="db-hilfslinie" />
          <text x={b - rechts} y={oben - 4} textAnchor="end" className="db-achsentext">
            {hoechst}
          </text>
          {darstellung === 'flaeche' && <path d={flaeche} className="db-flaeche" />}
          <path d={linie} className="db-linie" fill="none" />
          {werte.map((v, i) => (
            <circle key={i} cx={x(i)} cy={y(v)} r={i === n - 1 ? 3.5 : 2.2} className="db-punkt">
              <title>{`KW ${wochen[i].kw}: ${v}`}</title>
            </circle>
          ))}
          {wochen.map((w, i) =>
            (n - 1 - i) % jede === 0 ? (
              <text key={w.start} x={x(i)} y={h - 4} textAnchor={i === 0 ? 'start' : i === n - 1 ? 'end' : 'middle'} className="db-achsentext">
                {w.kw}
              </text>
            ) : null,
          )}
        </svg>
      )}
      <p className="db-unterzeile">
        KW · zusammen {summe}, diese Woche {werte[n - 1] ?? 0}
      </p>
    </div>
  );
}

// ---------- Ring (Anteil) ----------

/** Ring mit antippbaren Segmenten und Legende. */
export function Ring({ gruppen, nach, onTipp }: { gruppen: Gruppe[]; nach: GruppierNach | 'vergleich'; onTipp?: (g: Gruppe) => void }) {
  const gesamt = gruppen.reduce((s, g) => s + g.ids.length, 0);
  const r = 42;
  const u = 2 * Math.PI * r;
  let lauf = 0;
  const segmente = gruppen
    .map((g, i) => ({ g, farbe: gruppenFarbe(nach, g, i) }))
    .filter((s) => s.g.ids.length > 0)
    .map((s) => {
      const laenge = (s.g.ids.length / Math.max(gesamt, 1)) * u;
      const seg = { ...s, laenge, start: lauf };
      lauf += laenge;
      return seg;
    });
  const erster = gruppen.find((g) => g.ids.length) ?? gruppen[0];
  const prozent = gesamt && erster ? Math.round((erster.ids.length / gesamt) * 100) : 0;
  return (
    <div className="db-ring">
      <svg viewBox="0 0 120 120" className="db-ring-svg" role="img" aria-label={gruppen.map((g) => `${g.label} ${g.ids.length}`).join(', ')}>
        <circle cx="60" cy="60" r={r} className="db-spur-ring" fill="none" strokeWidth="16" />
        {segmente.map((s) => (
          <circle
            key={s.g.schluessel}
            cx="60"
            cy="60"
            r={r}
            fill="none"
            stroke={s.farbe}
            strokeWidth="16"
            strokeDasharray={`${Math.max(0, s.laenge - (segmente.length > 1 ? 1.5 : 0))} ${u}`}
            strokeDashoffset={-s.start}
            transform="rotate(-90 60 60)"
            className="db-segment"
            onClick={() => onTipp?.(s.g)}
          >
            <title>{`${s.g.label}: ${s.g.ids.length}`}</title>
          </circle>
        ))}
        <text x="60" y="58" textAnchor="middle" className="db-ring-zahl">
          {gesamt ? `${prozent} %` : '–'}
        </text>
        <text x="60" y="74" textAnchor="middle" className="db-ring-text">
          {erster && gesamt ? erster.label : 'keine'}
        </text>
      </svg>
      <ul className="db-legende">
        {gruppen.map((g, i) => (
          <li key={g.schluessel}>
            <button onClick={() => onTipp?.(g)} disabled={!g.ids.length}>
              <svg width="10" height="10" aria-hidden="true">
                <rect width="10" height="10" rx="2" fill={gruppenFarbe(nach, g, i)} />
              </svg>
              <span className="db-legende-label">{g.label}</span>
              <b>{g.ids.length}</b>
            </button>
          </li>
        ))}
      </ul>
    </div>
  );
}
