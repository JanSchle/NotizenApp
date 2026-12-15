// Dashboards mit Assistent (#/dashboards, #/dashboards/<id>): mehrere benannte Dashboards, eines mit
// Stern als Startseite, Bausteine im Raster (4 Spalten am Mac, 2 am Tablet, 1 am iPhone), Ordnen per
// Ziehen (auf Touch nach langem Drücken) oder mit Pfeilen, Drill-down auf die zugehörigen Aufgaben.

import './dashboards.css';
import { useEffect, useLayoutEffect, useRef, useState, type PointerEvent as ReactPointerEvent } from 'react';
import type { Aufgabe } from '../../shared/types.ts';
import { ausVorlage, MAX_DASHBOARDS, neueId, sortiereListe, VORLAGEN, type Baustein, type Dashboard, type DashboardVorlage } from '../../shared/dashboard.ts';
import { alleAufgaben, ladeDashboardVorlagen, melde, schliesseMeldung, speichereDashboards, useZustand, zustand } from './store.ts';
import { navigiere } from './navigation.ts';
import { Liste } from './Aufgaben.tsx';
import { frage, Icon, Sheet } from './ui.tsx';
import { BausteinInhalt, type Drill } from './dashboard-baustein.tsx';
import { Assistent, type AssistentStart } from './dashboard-assistent.tsx';

/** Id des Start-Dashboards oder null (dann startet die App mit „Heute“). Synchron aus dem Store. */
export function startDashboard(): string | null {
  return zustand().dashboards.find((d) => d.start)?.id ?? null;
}

const mitDashboard = (liste: Dashboard[], id: string, f: (d: Dashboard) => Dashboard) => liste.map((d) => (d.id === id ? f(d) : d));

/** Name, der noch nicht vergeben ist („Wochenstart 2“). */
function freierName(name: string, liste: Dashboard[]): string {
  const belegt = new Set(liste.map((d) => d.name.toLowerCase()));
  if (!belegt.has(name.toLowerCase())) return name;
  for (let i = 2; ; i++) if (!belegt.has(`${name} ${i}`.toLowerCase())) return `${name} ${i}`;
}

async function uebernimmVorlage(v: DashboardVorlage): Promise<void> {
  const liste = zustand().dashboards;
  if (liste.length >= MAX_DASHBOARDS) {
    melde(`Höchstens ${MAX_DASHBOARDS} Dashboards`, 'fehler');
    return;
  }
  const d = ausVorlage(v, liste.map((x) => x.id), freierName(v.name, liste));
  if (await speichereDashboards([...liste, d])) {
    melde(`„${d.name}“ angelegt`);
    navigiere(`/dashboards/${d.id}`);
  }
}

// ---------- Seite ----------

export function DashboardSeite({ id }: { id?: string }) {
  const z = useZustand();
  const [bearbeiten, setBearbeiten] = useState(false);
  const [assistent, setAssistent] = useState<AssistentStart | null>(null);
  const [drill, setDrill] = useState<{ titel: string; ids: number[] } | null>(null);
  const [nameSheet, setNameSheet] = useState<'neu' | 'umbenennen' | null>(null);
  const [vorlagenOffen, setVorlagenOffen] = useState(false);
  const onDrill: Drill = (titel, ids) => setDrill({ titel, ids });

  const liste = z.dashboards;
  const d = liste.find((x) => x.id === id) ?? liste.find((x) => x.start) ?? liste[0];

  useEffect(() => setBearbeiten(false), [d?.id]);

  const neuAnlegen = async (name: string) => {
    if (liste.length >= MAX_DASHBOARDS) return melde(`Höchstens ${MAX_DASHBOARDS} Dashboards`, 'fehler');
    const neu: Dashboard = { id: neueId('d', liste.map((x) => x.id)), name: freierName(name, liste), start: false, bausteine: [] };
    if (await speichereDashboards([...liste, neu])) {
      navigiere(`/dashboards/${neu.id}`);
      setAssistent({ dashboardId: neu.id });
    }
  };

  const gemeinsam = (
    <>
      {nameSheet && (
        <NameSheet
          titel={nameSheet === 'neu' ? 'Neues Dashboard' : 'Dashboard umbenennen'}
          start={nameSheet === 'umbenennen' && d ? d.name : ''}
          knopf={nameSheet === 'neu' ? 'Anlegen' : 'Umbenennen'}
          onZu={() => setNameSheet(null)}
          onOk={async (name) => {
            setNameSheet(null);
            if (nameSheet === 'neu') await neuAnlegen(name);
            else if (d) await speichereDashboards(mitDashboard(liste, d.id, (x) => ({ ...x, name })));
          }}
        />
      )}
      <VorlagenSheet offen={vorlagenOffen} onZu={() => setVorlagenOffen(false)} />
      {assistent && <Assistent start={assistent} onZu={() => setAssistent(null)} onDrill={onDrill} />}
      <DrillDown drill={drill} onZu={() => setDrill(null)} />
    </>
  );

  if (!d)
    return (
      <div className="ansicht dashboards">
        <header className="ansicht-kopf">
          <div>
            <h1>Dashboards</h1>
            <p className="leise">Kennzahlen, Diagramme, Listen, Mini-Kanban und Mini-Kalender aus deinen Aufgaben, so zusammengestellt, wie du sie brauchst.</p>
          </div>
        </header>
        <LeererZustand onNeu={() => setNameSheet('neu')} />
        {gemeinsam}
      </div>
    );

  const sterneUmschalten = () => {
    const an = !d.start;
    void speichereDashboards(liste.map((x) => ({ ...x, start: x.id === d.id ? an : false })));
    melde(an ? `„${d.name}“ ist jetzt die Startseite` : 'Startseite ist wieder „Heute“');
  };

  // Reihenfolge der Dashboards (= Reihenfolge der Reiter) ändern
  const pos = liste.findIndex((x) => x.id === d.id);
  const verschiebe = (richtung: -1 | 1) => {
    const ziel = pos + richtung;
    if (pos < 0 || ziel < 0 || ziel >= liste.length) return;
    const neu = [...liste];
    [neu[pos], neu[ziel]] = [neu[ziel], neu[pos]];
    void speichereDashboards(neu);
  };

  const loeschen = async () => {
    const n = d.bausteine.length;
    const w = await frage('Dashboard löschen', <p>„{d.name}“{n ? ` mit ${n} Baustein${n === 1 ? '' : 'en'}` : ''} löschen? Die Aufgaben selbst bleiben unverändert.</p>, [
      { wert: 'ja', label: 'Löschen', primaer: true },
    ]);
    if (w !== 'ja') return;
    if (await speichereDashboards(liste.filter((x) => x.id !== d.id))) {
      melde(`„${d.name}“ gelöscht`);
      navigiere('/dashboards');
    }
  };

  return (
    <div className="ansicht dashboards">
      <header className="ansicht-kopf db-kopf">
        <h1>{d.name}</h1>
        <button className="knopf primaer" onClick={() => setAssistent({ dashboardId: d.id })}>
          <Icon name="plus" gross={16} /> Baustein
        </button>
      </header>

      <div className="reiter db-reiter" role="tablist" aria-label="Dashboards">
        {liste.map((x) => (
          <button key={x.id} role="tab" aria-selected={x.id === d.id} className={`reiter-knopf db-reiter-knopf ${x.id === d.id ? 'an' : ''}`} onClick={() => navigiere(`/dashboards/${x.id}`)}>
            {x.start && <Icon name="stern" gross={14} titel="Startseite" />}
            {x.name}
          </button>
        ))}
        <button className="reiter-knopf db-reiter-knopf db-reiter-neu" onClick={() => setNameSheet('neu')} aria-label="Neues Dashboard" disabled={liste.length >= MAX_DASHBOARDS}>
          <Icon name="plus" gross={14} /> Neu
        </button>
      </div>

      <div className="db-werkzeug">
        <button className={`knopf klein ${d.start ? 'an' : ''}`} onClick={sterneUmschalten} aria-pressed={d.start} title="Beim Öffnen der App zeigen">
          <Icon name="stern" gross={14} /> {d.start ? 'Startseite' : 'Als Startseite'}
        </button>
        <button className={`knopf klein ${bearbeiten ? 'an' : ''}`} onClick={() => setBearbeiten(!bearbeiten)} aria-pressed={bearbeiten} disabled={!d.bausteine.length}>
          <Icon name={bearbeiten ? 'check' : 'kanban'} gross={14} /> {bearbeiten ? 'Fertig' : 'Anordnen'}
        </button>
        <button className="knopf klein" onClick={() => setNameSheet('umbenennen')}>
          <Icon name="stift" gross={14} /> Umbenennen
        </button>
        {liste.length > 1 && (
          <span className="db-reihenfolge" role="group" aria-label="Reihenfolge der Dashboards">
            <button className="knopf klein" onClick={() => verschiebe(-1)} disabled={pos <= 0} title="Reiter nach links verschieben" aria-label="Dashboard nach vorn">
              <Icon name="zurueck" gross={14} /> Nach vorn
            </button>
            <button className="knopf klein" onClick={() => verschiebe(1)} disabled={pos >= liste.length - 1} title="Reiter nach rechts verschieben" aria-label="Dashboard nach hinten">
              Nach hinten <Icon name="pfeil" gross={14} />
            </button>
          </span>
        )}
        <button className="knopf klein" onClick={() => setVorlagenOffen(true)} disabled={liste.length >= MAX_DASHBOARDS}>
          <Icon name="kopie" gross={14} /> Aus Vorlage
        </button>
        <button className="knopf klein gefahr-leise" onClick={loeschen}>
          <Icon name="papierkorb" gross={14} /> Löschen
        </button>
      </div>

      {bearbeiten && <p className="hinweis db-anordnen-hinweis">Bausteine am Kopf ziehen (auf dem iPhone kurz halten) oder mit den Pfeilen verschieben.</p>}

      {d.bausteine.length ? (
        <div className="db-raster-huelle">
          <Raster d={d} bearbeiten={bearbeiten} setBearbeiten={setBearbeiten} onDrill={onDrill} onBearbeite={(b) => setAssistent({ dashboardId: d.id, baustein: b })} />
        </div>
      ) : (
        <div className="db-leer">
          <p>Dieses Dashboard hat noch keine Bausteine.</p>
          <button className="knopf primaer" onClick={() => setAssistent({ dashboardId: d.id })}>
            <Icon name="plus" gross={16} /> Ersten Baustein hinzufügen
          </button>
        </div>
      )}
      {gemeinsam}
    </div>
  );
}

// ---------- Raster mit Ziehen ----------

interface Ziehen {
  id: string;
  pointerId: number;
  touch: boolean;
  startX: number;
  startY: number;
  griffX: number;
  griffY: number;
  x: number;
  y: number;
  el: HTMLElement;
  aktiv: boolean;
  tx: number;
  ty: number;
  timer?: ReturnType<typeof setTimeout>;
  letztesZiel?: string;
}

function Raster({
  d,
  bearbeiten,
  setBearbeiten,
  onDrill,
  onBearbeite,
}: {
  d: Dashboard;
  bearbeiten: boolean;
  setBearbeiten: (b: boolean) => void;
  onDrill: Drill;
  onBearbeite: (b: Baustein) => void;
}) {
  const [reihe, setReiheState] = useState<string[] | null>(null);
  const reiheRef = useRef<string[] | null>(null);
  const setReihe = (r: string[] | null) => {
    reiheRef.current = r;
    setReiheState(r);
  };
  const [ziehId, setZiehId] = useState<string | null>(null);
  const zieh = useRef<Ziehen | null>(null);
  const nachId = new Map(d.bausteine.map((b) => [b.id, b]));
  const ids = (reihe ?? d.bausteine.map((b) => b.id)).filter((x) => nachId.has(x));

  const speichereReihe = (neu: string[]) => {
    const liste = zustand().dashboards;
    const aktuell = liste.find((x) => x.id === d.id);
    if (!aktuell) return;
    const m = new Map(aktuell.bausteine.map((b) => [b.id, b]));
    const bausteine = [...neu.filter((x) => m.has(x)).map((x) => m.get(x)!), ...aktuell.bausteine.filter((b) => !neu.includes(b.id))];
    if (bausteine.every((b, i) => b.id === aktuell.bausteine[i].id)) return;
    void speichereDashboards(mitDashboard(liste, d.id, (x) => ({ ...x, bausteine })));
  };

  const verschiebe = (id: string, um: -1 | 1) => {
    const neu = [...ids];
    const i = neu.indexOf(id);
    const j = i + um;
    if (i < 0 || j < 0 || j >= neu.length) return;
    [neu[i], neu[j]] = [neu[j], neu[i]];
    speichereReihe(neu);
  };

  const entferne = (b: Baustein) => {
    const vorher = zustand().dashboards;
    void speichereDashboards(mitDashboard(vorher, d.id, (x) => ({ ...x, bausteine: x.bausteine.filter((y) => y.id !== b.id) })));
    melde(`„${b.titel}“ entfernt`, 'info', {
      label: 'Rückgängig',
      ausfuehren: () => {
        schliesseMeldung();
        const jetzt = zustand().dashboards;
        const alt = vorher.find((x) => x.id === d.id);
        if (!alt || !jetzt.some((x) => x.id === d.id)) return;
        void speichereDashboards(mitDashboard(jetzt, d.id, () => ({ ...jetzt.find((x) => x.id === d.id)!, bausteine: alt.bausteine })));
      },
    });
  };

  // Lage des gezogenen Bausteins nach dem Umsortieren neu berechnen
  const setzeLage = (s: Ziehen) => {
    const r = s.el.getBoundingClientRect();
    const links = r.left - s.tx;
    const oben = r.top - s.ty;
    s.tx = s.x - s.griffX - links;
    s.ty = s.y - s.griffY - oben;
    s.el.style.transform = `translate(${s.tx}px, ${s.ty}px)`;
  };
  useLayoutEffect(() => {
    if (zieh.current?.aktiv) setzeLage(zieh.current);
  }, [reihe]);

  const starte = (s: Ziehen) => {
    s.aktiv = true;
    setZiehId(s.id);
    setReihe(ids);
    navigator.vibrate?.(10);
  };

  // Während des Ziehens hören wir am Fenster: React verschiebt die Knoten im DOM, dabei ginge
  // ein Pointer-Capture am Kopf verloren.
  const lauscher = useRef<{ move: (e: PointerEvent) => void; up: (e: PointerEvent) => void; cancel: (e: PointerEvent) => void } | null>(null);
  const aktuell = useRef({ bewege: (_e: PointerEvent) => {}, ende: (_abbruch: boolean) => {} });
  const abhoeren = () => {
    const l = lauscher.current;
    if (!l) return;
    window.removeEventListener('pointermove', l.move);
    window.removeEventListener('pointerup', l.up);
    window.removeEventListener('pointercancel', l.cancel);
    lauscher.current = null;
  };
  useEffect(
    () => () => {
      abhoeren();
      clearTimeout(zieh.current?.timer);
    },
    [],
  );

  const ende = (abbruch: boolean) => {
    abhoeren();
    const s = zieh.current;
    zieh.current = null;
    if (!s) return;
    clearTimeout(s.timer);
    if (!s.aktiv) return;
    s.el.style.transform = '';
    const r = reiheRef.current;
    setZiehId(null);
    setReihe(null);
    if (r && !abbruch) speichereReihe(r);
  };

  const unten = (e: ReactPointerEvent<HTMLElement>, id: string) => {
    if (e.button !== 0 || (e.target as Element).closest('button, a, input, select, textarea')) return;
    const el = (e.currentTarget as HTMLElement).closest('[data-baustein]') as HTMLElement | null;
    if (!el) return;
    const r = el.getBoundingClientRect();
    const touch = e.pointerType !== 'mouse';
    if (!bearbeiten && !touch) return;
    const s: Ziehen = { id, pointerId: e.pointerId, touch, startX: e.clientX, startY: e.clientY, griffX: e.clientX - r.left, griffY: e.clientY - r.top, x: e.clientX, y: e.clientY, el, aktiv: false, tx: 0, ty: 0 };
    abhoeren();
    zieh.current = s;
    const l = {
      move: (ev: PointerEvent) => aktuell.current.bewege(ev),
      up: (ev: PointerEvent) => ev.pointerId === s.pointerId && aktuell.current.ende(false),
      cancel: (ev: PointerEvent) => ev.pointerId === s.pointerId && aktuell.current.ende(true),
    };
    window.addEventListener('pointermove', l.move);
    window.addEventListener('pointerup', l.up);
    window.addEventListener('pointercancel', l.cancel);
    lauscher.current = l;
    if (!bearbeiten) {
      // langes Drücken schaltet ins Anordnen (wie auf dem iPhone-Homescreen)
      s.timer = setTimeout(() => {
        if (zieh.current !== s) return;
        ende(true);
        setBearbeiten(true);
        navigator.vibrate?.(10);
      }, 550);
      return;
    }
    if (touch) s.timer = setTimeout(() => zieh.current === s && starte(s), 300);
  };

  const bewege = (e: PointerEvent) => {
    const s = zieh.current;
    if (!s || s.pointerId !== e.pointerId) return;
    s.x = e.clientX;
    s.y = e.clientY;
    if (!s.aktiv) {
      if (Math.hypot(e.clientX - s.startX, e.clientY - s.startY) < 6) return;
      // Touch: erst nach langem Drücken; vorher bewegt = Abbruch. Maus: sofort.
      if (s.touch || !bearbeiten) return ende(true);
      starte(s);
    }
    e.preventDefault();
    setzeLage(s);
    const ziel = (document.elementFromPoint(e.clientX, e.clientY)?.closest('[data-baustein]') as HTMLElement | null)?.dataset.baustein;
    if (ziel && ziel !== s.id && ziel !== s.letztesZiel) {
      const r = reiheRef.current ?? ids;
      const neu = r.filter((x) => x !== s.id);
      const j = neu.indexOf(ziel);
      neu.splice(r.indexOf(s.id) > r.indexOf(ziel) ? j : j + 1, 0, s.id);
      setReihe(neu);
    }
    s.letztesZiel = ziel;
    // am Rand mitscrollen
    if (e.clientY < 70) window.scrollBy(0, -12);
    else if (e.clientY > window.innerHeight - 90) window.scrollBy(0, 12);
  };
  aktuell.current = { bewege, ende };

  return (
    <div className={`db-raster ${bearbeiten ? 'bearbeiten' : ''} ${ziehId ? 'zieht' : ''}`}>
      {ids.map((bid, i) => {
        const b = nachId.get(bid)!;
        return (
          <section key={b.id} data-baustein={b.id} className={`db-karte g-${b.groesse} art-${b.art} ${ziehId === b.id ? 'gezogen' : ''}`} aria-label={b.titel}>
            <header
              className="db-karte-kopf"
              onPointerDown={(e) => unten(e, b.id)}
              onContextMenu={(e) => bearbeiten && e.preventDefault()}
            >
              {bearbeiten && (
                <span className="db-griff" aria-hidden="true">
                  ⠿
                </span>
              )}
              <h3 className="db-karte-titel" title={b.titel}>
                {b.titel}
              </h3>
              <div className="db-karte-knoepfe">
                {bearbeiten && (
                  <>
                    <button className="icon-knopf leise" onClick={() => verschiebe(b.id, -1)} disabled={i === 0} aria-label={`„${b.titel}“ nach vorne`}>
                      <Icon name="hoch" gross={16} />
                    </button>
                    <button className="icon-knopf leise" onClick={() => verschiebe(b.id, 1)} disabled={i === ids.length - 1} aria-label={`„${b.titel}“ nach hinten`}>
                      <Icon name="runter" gross={16} />
                    </button>
                  </>
                )}
                <button className="icon-knopf leise" onClick={() => onBearbeite(b)} aria-label={`„${b.titel}“ bearbeiten`} title="Bearbeiten">
                  <Icon name="stift" gross={16} />
                </button>
                {bearbeiten && (
                  <button className="icon-knopf leise" onClick={() => entferne(b)} aria-label={`„${b.titel}“ entfernen`} title="Entfernen">
                    <Icon name="x" gross={16} />
                  </button>
                )}
              </div>
            </header>
            <div className="db-karte-inhalt">
              <BausteinInhalt b={b} onDrill={onDrill} />
            </div>
          </section>
        );
      })}
    </div>
  );
}

// ---------- Drill-down ----------

function DrillDown({ drill, onZu }: { drill: { titel: string; ids: number[] } | null; onZu: () => void }) {
  const { aufgaben } = useZustand();
  const [aeltere, setAeltere] = useState<Aufgabe[]>([]);
  const fehlen = drill ? drill.ids.filter((id) => !aufgaben.some((a) => a.id === id)) : [];
  // älteres Erledigtes (nicht in /api/daten) bei Bedarf nachladen
  useEffect(() => {
    if (!fehlen.length) return;
    let aus = false;
    alleAufgaben().then(
      (l) => !aus && setAeltere(l),
      () => {},
    );
    return () => {
      aus = true;
    };
  }, [drill]);
  const nachId = new Map([...aeltere, ...aufgaben].map((a) => [a.id, a]));
  const liste = drill ? sortiereListe(drill.ids.map((id) => nachId.get(id)).filter((a): a is Aufgabe => !!a), 'faellig') : [];
  return (
    <Sheet offen={!!drill} onZu={onZu} titel={drill?.titel ?? ''} breit>
      {drill && (
        <>
          <p className="hinweis">
            {drill.ids.length} Aufgabe{drill.ids.length === 1 ? '' : 'n'}. Antippen öffnet die Aufgabe.
          </p>
          {liste.length ? <Liste aufgaben={liste} /> : <p className="leer">{drill.ids.length ? 'Wird geladen …' : 'Keine Aufgaben.'}</p>}
        </>
      )}
    </Sheet>
  );
}

// ---------- Vorlagen, Name, leerer Zustand ----------

function useVorlagen(aktiv: boolean): DashboardVorlage[] {
  const [v, setV] = useState<DashboardVorlage[]>(VORLAGEN);
  useEffect(() => {
    if (aktiv) ladeDashboardVorlagen().then(setV, () => {}); // offline: die mitgelieferten
  }, [aktiv]);
  return v;
}

function VorlagenKarten({ vorlagen }: { vorlagen: DashboardVorlage[] }) {
  return (
    <ul className="db-vorlagen">
      {vorlagen.map((v) => (
        <li key={v.id} className="db-vorlage">
          <div>
            <b>{v.name}</b>
            {v.herkunft === 'admin' && <span className="chip chip-leise">vom Admin</span>}
            <p className="leise">{v.beschreibung}</p>
            <p className="db-vorlage-bausteine">{v.bausteine.map((b) => b.titel).join(' · ')}</p>
          </div>
          <button className="knopf" onClick={() => void uebernimmVorlage(v)}>
            Übernehmen
          </button>
        </li>
      ))}
    </ul>
  );
}

function VorlagenSheet({ offen, onZu }: { offen: boolean; onZu: () => void }) {
  const vorlagen = useVorlagen(offen);
  return (
    <Sheet offen={offen} onZu={onZu} titel="Aus Vorlage" breit>
      <p className="hinweis">Eine Vorlage legt ein neues Dashboard an. Sie enthält nur den Aufbau, deine Zahlen kommen aus deinen eigenen Aufgaben.</p>
      <div onClick={(e) => (e.target as Element).closest('.db-vorlage button') && onZu()}>
        <VorlagenKarten vorlagen={vorlagen} />
      </div>
    </Sheet>
  );
}

function LeererZustand({ onNeu }: { onNeu: () => void }) {
  const vorlagen = useVorlagen(true);
  return (
    <div className="db-leer-start">
      <div className="db-leer">
        <p>Du hast noch kein Dashboard.</p>
        <button className="knopf primaer" onClick={onNeu}>
          <Icon name="plus" gross={16} /> Erstes Dashboard anlegen
        </button>
      </div>
      <h3 className="db-zwischentitel">Oder mit einer Vorlage beginnen</h3>
      <VorlagenKarten vorlagen={vorlagen} />
    </div>
  );
}

function NameSheet({ titel, start, knopf, onOk, onZu }: { titel: string; start: string; knopf: string; onOk: (name: string) => void; onZu: () => void }) {
  const [name, setName] = useState(start);
  const ok = () => name.trim() && onOk(name.trim().slice(0, 60));
  return (
    <Sheet offen onZu={onZu} titel={titel}>
      <form
        onSubmit={(e) => {
          e.preventDefault();
          ok();
        }}
      >
        <div className="feld">
          <label htmlFor="db-name">Name</label>
          <input id="db-name" value={name} maxLength={60} autoFocus enterKeyHint="done" placeholder="z. B. Montag" onChange={(e) => setName(e.target.value)} />
        </div>
        <div className="knopf-gruppe">
          <button className="knopf primaer" type="submit" disabled={!name.trim()}>
            {knopf}
          </button>
          <button className="knopf text" type="button" onClick={onZu}>
            Abbrechen
          </button>
        </div>
      </form>
    </Sheet>
  );
}
