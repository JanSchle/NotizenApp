// Assistent für Dashboard-Bausteine in drei Schritten: Was (Filter), Wie (Darstellung), Wo (Dashboard,
// Titel, Größe). Die Vorschau rechnet live aus den echten Daten.

import { useMemo, useState, type ReactNode } from 'react';
import type { Art, Status } from '../../shared/types.ts';
import { PRIO_LABEL, STATUS_LABEL, type AufgabenFilter, type FaelligBereich, type GruppierNach } from '../../shared/filter.ts';
import {
  BAUSTEIN_ARTEN,
  GROESSEN,
  GRUPPIER_LABEL,
  MAX_BAUSTEINE,
  MAX_DASHBOARDS,
  MAX_LISTE,
  neueId,
  passtAuf,
  SORTIERUNG_LABEL,
  SPALTEN_LABEL,
  standardOptionen,
  VERGLEICHE,
  type Baustein,
  type BausteinArt,
  type BausteinOptionen,
  type Dashboard,
  type Groesse,
  type ListenSortierung,
  type SpaltenNach,
  type Vergleich,
} from '../../shared/dashboard.ts';
import { heute } from '../../shared/dates.ts';
import { melde, speichereDashboards, useZustand } from './store.ts';
import { navigiere } from './navigation.ts';
import { Icon, Sheet } from './ui.tsx';
import { BausteinInhalt, useErgebnis, type Drill } from './dashboard-baustein.tsx';

export const FAELLIG_LABEL: Record<FaelligBereich, string> = {
  ueberfaellig: 'überfällig',
  heute: 'bis heute (mit Überfälligem)',
  woche: 'bis Sonntag',
  naechste7: 'in den nächsten 7 Tagen',
  naechste30: 'in den nächsten 30 Tagen',
  mit: 'mit Fälligkeit',
  ohne: 'ohne Fälligkeit',
};

const ART_ICON: Record<BausteinArt, string> = {
  kennzahl: 'stern',
  balken: 'rollen',
  verlauf: 'woche',
  anteil: 'uhr',
  liste: 'notiz',
  kanban: 'kanban',
  kalender: 'kalender',
};

const SCHRITTE = ['Was', 'Wie', 'Wo'] as const;

/** Titel-Vorschlag aus Art, Filter und Optionen. */
export function titelVorschlag(art: BausteinArt, f: AufgabenFilter, o: BausteinOptionen): string {
  const erledigt = f.status?.length === 1 && f.status[0] === 'erledigt';
  const was = f.nurDelegiert
    ? 'Delegiert'
    : f.nurBlockiert
      ? 'Blockiert'
      : f.arten?.length === 1 && f.arten[0] === 'thema'
        ? 'Gesprächsthemen'
        : erledigt
          ? `Erledigt${f.erledigtTage ? ` (${f.erledigtTage} Tage)` : ''}`
          : f.faellig
            ? `Fällig ${FAELLIG_LABEL[f.faellig]}`
            : 'Offen';
  switch (art) {
    case 'kennzahl':
      return was;
    case 'balken':
      return `${was} nach ${GRUPPIER_LABEL[o.nach ?? 'rolle']}`;
    case 'verlauf':
      return `${o.messgroesse === 'neu' ? 'Neu' : 'Erledigt'} pro Woche`;
    case 'anteil':
      return o.vergleich ? `${was}: ${VERGLEICHE[o.vergleich].label}` : `${was} nach ${GRUPPIER_LABEL[o.nach ?? 'rolle']}`;
    case 'liste':
      return was;
    case 'kanban':
      return `Kanban nach ${SPALTEN_LABEL[o.spaltenNach ?? 'fluss']}`;
    case 'kalender':
      return `Nächste ${o.tage ?? 7} Tage`;
  }
}

function Wahl<T extends string | number>({ werte, label, an, onWahl, mehrfach }: { werte: readonly T[]; label: (w: T) => string; an: (w: T) => boolean; onWahl: (w: T) => void; mehrfach?: boolean }) {
  return (
    <div className="db-wahl" role={mehrfach ? 'group' : 'radiogroup'}>
      {werte.map((w) => (
        <button key={String(w)} type="button" className={`chip-wahl db-chip ${an(w) ? 'an' : ''}`} aria-pressed={an(w)} onClick={() => onWahl(w)}>
          {label(w)}
        </button>
      ))}
    </div>
  );
}

function Feld({ titel, hinweis, children }: { titel: string; hinweis?: ReactNode; children: ReactNode }) {
  return (
    <div className="db-feld">
      <div className="db-feld-titel">{titel}</div>
      {children}
      {hinweis && <p className="hinweis">{hinweis}</p>}
    </div>
  );
}

/** Schaltet einen Wert in einer optionalen Liste um; leere Liste wird entfernt. */
function umschalten<T>(liste: T[] | undefined, w: T): T[] | undefined {
  const neu = liste?.includes(w) ? liste.filter((x) => x !== w) : [...(liste ?? []), w];
  return neu.length ? neu : undefined;
}

// ---------- Schritt 1: Was ----------

function FilterEditor({ f, setF }: { f: AufgabenFilter; setF: (f: AufgabenFilter) => void }) {
  const { rollen, personen, aufgaben } = useZustand();
  const [tagText, setTagText] = useState('');
  const setze = (teil: Partial<AufgabenFilter>) => {
    const neu = { ...f, ...teil } as Record<string, unknown>;
    for (const k of Object.keys(neu)) if (neu[k] === undefined || neu[k] === null || neu[k] === false) delete neu[k];
    setF(neu as AufgabenFilter);
  };
  const tagsVorhanden = useMemo(() => {
    const zahl = new Map<string, number>();
    for (const a of aufgaben) if (!a.vertraulich) for (const t of a.tags) zahl.set(t, (zahl.get(t) ?? 0) + 1);
    return [...zahl.entries()].sort((x, y) => y[1] - x[1]).map(([t]) => t).slice(0, 12);
  }, [aufgaben]);
  const mitErledigt = f.status?.some((s) => s === 'erledigt' || s === 'verworfen');
  const aktive = personen.filter((p) => p.aktiv || f.personen?.includes(p.id));
  const tagDazu = () => {
    const t = tagText.trim().replace(/^#/, '');
    if (t && t.length <= 40) setze({ tags: [...new Set([...(f.tags ?? []), t])] });
    setTagText('');
  };
  return (
    <>
      <Feld titel="Rollen" hinweis={f.rollen?.length ? undefined : 'Keine gewählt = alle Rollen'}>
        <Wahl mehrfach werte={rollen.map((r) => r.code)} label={(c) => `${c} ${rollen.find((r) => r.code === c)?.kurz ?? ''}`} an={(c) => !!f.rollen?.includes(c)} onWahl={(c) => setze({ rollen: umschalten(f.rollen, c) })} />
      </Feld>
      <Feld titel="Personen" hinweis="Trifft, wenn die Person an der Aufgabe beteiligt ist oder die Aufgabe an sie delegiert ist.">
        <div className="db-wahl">
          {(f.personen ?? []).map((id) => (
            <button key={id} type="button" className="chip-wahl db-chip an" onClick={() => setze({ personen: umschalten(f.personen, id) })} aria-label={`${personen.find((p) => p.id === id)?.name ?? id} entfernen`}>
              {personen.find((p) => p.id === id)?.name ?? `#${id}`} ×
            </button>
          ))}
          <select
            className="db-select"
            value=""
            aria-label="Person hinzufügen"
            onChange={(e) => e.target.value && setze({ personen: [...new Set([...(f.personen ?? []), Number(e.target.value)])] })}
          >
            <option value="">+ Person</option>
            {aktive
              .filter((p) => !f.personen?.includes(p.id))
              .map((p) => (
                <option key={p.id} value={p.id}>
                  {p.name}
                </option>
              ))}
          </select>
        </div>
      </Feld>
      <Feld titel="Status" hinweis={f.status?.length ? undefined : 'Keiner gewählt = offen und wartet'}>
        <Wahl mehrfach werte={['offen', 'wartet', 'erledigt', 'verworfen'] as Status[]} label={(s) => STATUS_LABEL[s]} an={(s) => !!f.status?.includes(s)} onWahl={(s) => setze({ status: umschalten(f.status, s) })} />
      </Feld>
      <div className="db-zwei">
        <Feld titel="Art">
          <Wahl mehrfach werte={['aufgabe', 'thema'] as Art[]} label={(a) => (a === 'thema' ? 'Gesprächsthema' : 'Aufgabe')} an={(a) => !!f.arten?.includes(a)} onWahl={(a) => setze({ arten: umschalten(f.arten, a) })} />
        </Feld>
        <Feld titel="Priorität">
          <Wahl mehrfach werte={[0, 1, 2] as const} label={(p) => PRIO_LABEL[p]} an={(p) => !!f.prio?.includes(p)} onWahl={(p) => setze({ prio: umschalten(f.prio, p) })} />
        </Feld>
      </div>
      <Feld titel="Tags">
        <div className="db-wahl">
          {(f.tags ?? []).map((t) => (
            <button key={t} type="button" className="chip-wahl db-chip an" onClick={() => setze({ tags: umschalten(f.tags, t) })} aria-label={`#${t} entfernen`}>
              #{t} ×
            </button>
          ))}
          {tagsVorhanden
            .filter((t) => !f.tags?.includes(t))
            .slice(0, 8)
            .map((t) => (
              <button key={t} type="button" className="chip-wahl db-chip" onClick={() => setze({ tags: [...(f.tags ?? []), t] })}>
                #{t}
              </button>
            ))}
          <input
            className="db-tag-eingabe"
            value={tagText}
            placeholder="weiterer Tag"
            aria-label="Tag hinzufügen"
            enterKeyHint="done"
            onChange={(e) => setTagText(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter') {
                e.preventDefault();
                tagDazu();
              }
            }}
            onBlur={tagDazu}
          />
        </div>
      </Feld>
      <div className="db-zwei">
        <Feld titel="Fällig">
          <select className="db-select" value={f.faellig ?? ''} onChange={(e) => setze({ faellig: (e.target.value || undefined) as FaelligBereich | undefined })} aria-label="Fälligkeit">
            <option value="">egal</option>
            {(Object.keys(FAELLIG_LABEL) as FaelligBereich[]).map((k) => (
              <option key={k} value={k}>
                {FAELLIG_LABEL[k]}
              </option>
            ))}
          </select>
        </Feld>
        <Feld titel="Erledigt in den letzten" hinweis={mitErledigt ? 'Tage, leer = egal' : 'nur mit Status Erledigt oder Verworfen'}>
          <input
            type="number"
            inputMode="numeric"
            min={1}
            max={3660}
            disabled={!mitErledigt}
            value={f.erledigtTage ?? ''}
            aria-label="Erledigt in den letzten N Tagen"
            onChange={(e) => {
              const n = Number(e.target.value);
              setze({ erledigtTage: Number.isInteger(n) && n >= 1 && n <= 3660 ? n : undefined });
            }}
          />
        </Feld>
      </div>
      <Feld titel="Außerdem">
        <div className="db-wahl">
          <button type="button" className={`chip-wahl db-chip ${f.nurBlockiert ? 'an' : ''}`} aria-pressed={!!f.nurBlockiert} onClick={() => setze({ nurBlockiert: !f.nurBlockiert })}>
            <Icon name="schloss" gross={12} /> nur blockierte
          </button>
          <button type="button" className={`chip-wahl db-chip ${f.nurDelegiert ? 'an' : ''}`} aria-pressed={!!f.nurDelegiert} onClick={() => setze({ nurDelegiert: !f.nurDelegiert })}>
            <Icon name="pfeil" gross={12} /> nur delegierte
          </button>
          <select className="db-select" value={f.unteraufgaben ?? 'alle'} aria-label="Unteraufgaben" onChange={(e) => setze({ unteraufgaben: e.target.value === 'alle' ? undefined : (e.target.value as 'ohne' | 'nur') })}>
            <option value="alle">mit Unteraufgaben</option>
            <option value="ohne">ohne Unteraufgaben</option>
            <option value="nur">nur Unteraufgaben</option>
          </select>
        </div>
      </Feld>
    </>
  );
}

// ---------- Schritt 2: Wie ----------

function OptionenEditor({ art, o, setO }: { art: BausteinArt; o: BausteinOptionen; setO: (o: BausteinOptionen) => void }) {
  const gruppen = Object.keys(GRUPPIER_LABEL) as GruppierNach[];
  switch (art) {
    case 'kennzahl':
      return (
        <Feld titel="Rot ab" hinweis="Leer lassen, wenn die Zahl nie rot werden soll.">
          <input
            type="number"
            inputMode="numeric"
            min={0}
            value={o.schwelle ?? ''}
            aria-label="Schwelle"
            onChange={(e) => setO(e.target.value === '' ? {} : { schwelle: Math.max(0, Math.floor(Number(e.target.value)) || 0) })}
          />
        </Feld>
      );
    case 'balken':
      return (
        <Feld titel="Gruppiert nach">
          <Wahl werte={gruppen} label={(g) => GRUPPIER_LABEL[g]} an={(g) => (o.nach ?? 'rolle') === g} onWahl={(g) => setO({ nach: g })} />
        </Feld>
      );
    case 'verlauf':
      return (
        <>
          <Feld titel="Pro Woche zählen">
            <Wahl werte={['erledigt', 'neu'] as const} label={(m) => (m === 'erledigt' ? 'Erledigt' : 'Neu angelegt')} an={(m) => (o.messgroesse ?? 'erledigt') === m} onWahl={(m) => setO({ ...o, messgroesse: m })} />
          </Feld>
          <Feld titel="Zeitraum">
            <Wahl werte={[8, 12, 26] as const} label={(w) => `${w} Wochen`} an={(w) => (o.wochen ?? 8) === w} onWahl={(w) => setO({ ...o, wochen: w })} />
          </Feld>
          <Feld titel="Darstellung">
            <Wahl werte={['flaeche', 'linie'] as const} label={(d) => (d === 'linie' ? 'Linie' : 'Fläche')} an={(d) => (o.darstellung ?? 'flaeche') === d} onWahl={(d) => setO({ ...o, darstellung: d })} />
          </Feld>
        </>
      );
    case 'anteil':
      return (
        <Feld titel="Anteil von" hinweis="Fester Vergleich oder Aufteilung nach einem Merkmal.">
          <Wahl
            werte={[...(Object.keys(VERGLEICHE) as Vergleich[]).map((v) => `v:${v}`), ...gruppen.map((g) => `n:${g}`)]}
            label={(w) => (w.startsWith('v:') ? VERGLEICHE[w.slice(2) as Vergleich].label : `nach ${GRUPPIER_LABEL[w.slice(2) as GruppierNach]}`)}
            an={(w) => (o.vergleich ? `v:${o.vergleich}` : o.nach ? `n:${o.nach}` : 'v:delegiert') === w}
            onWahl={(w) => setO(w.startsWith('v:') ? { vergleich: w.slice(2) as Vergleich } : { nach: w.slice(2) as GruppierNach })}
          />
        </Feld>
      );
    case 'liste':
      return (
        <>
          <Feld titel="Sortiert nach">
            <Wahl werte={Object.keys(SORTIERUNG_LABEL) as ListenSortierung[]} label={(s) => SORTIERUNG_LABEL[s]} an={(s) => (o.sortierung ?? 'faellig') === s} onWahl={(s) => setO({ ...o, sortierung: s })} />
          </Feld>
          <Feld titel={`Höchstens (1–${MAX_LISTE})`}>
            <input
              type="number"
              inputMode="numeric"
              min={1}
              max={MAX_LISTE}
              value={o.max ?? 10}
              aria-label="Höchstens so viele Einträge"
              onChange={(e) => setO({ ...o, max: Math.min(MAX_LISTE, Math.max(1, Math.floor(Number(e.target.value)) || 1)) })}
            />
          </Feld>
        </>
      );
    case 'kanban':
      return (
        <Feld titel="Spalten nach">
          <Wahl werte={Object.keys(SPALTEN_LABEL) as SpaltenNach[]} label={(s) => SPALTEN_LABEL[s]} an={(s) => (o.spaltenNach ?? 'fluss') === s} onWahl={(s) => setO({ spaltenNach: s })} />
        </Feld>
      );
    case 'kalender':
      return (
        <Feld titel="Zeitraum">
          <Wahl werte={[7, 14] as const} label={(t) => `${t} Tage`} an={(t) => (o.tage ?? 7) === t} onWahl={(t) => setO({ tage: t })} />
        </Feld>
      );
  }
}

// ---------- Assistent ----------

export interface AssistentStart {
  /** Dashboard, in das der Baustein soll (bzw. in dem er liegt) */
  dashboardId: string | null;
  /** Vorhandener Baustein zum Bearbeiten */
  baustein?: Baustein;
}

/** Vorschau mit „passt auf N Aufgaben“. */
function Vorschau({ b, onDrill }: { b: Pick<Baustein, 'art' | 'filter' | 'optionen' | 'titel'>; onDrill: Drill }) {
  const { ergebnis, aufgaben } = useErgebnis(b);
  const z = useZustand();
  const n = useMemo(() => passtAuf(b, aufgaben, { rollen: z.rollen, personen: z.personen, alle: aufgaben }, heute()), [ergebnis]);
  const ohneZahl = b.art === 'verlauf' || b.art === 'kanban' || b.art === 'kalender';
  return (
    <div className="db-vorschau" aria-live="polite">
      <div className="db-vorschau-kopf">
        <span>Vorschau</span>
        {!ohneZahl && (
          <span className="chip">
            passt auf {n} Aufgabe{n === 1 ? '' : 'n'}
          </span>
        )}
      </div>
      <div className="db-karte db-karte-vorschau">
        <div className="db-karte-kopf">
          <h3 className="db-karte-titel">{b.titel || 'Ohne Titel'}</h3>
        </div>
        <div className="db-karte-inhalt">
          <BausteinInhalt b={b} onDrill={onDrill} />
        </div>
      </div>
    </div>
  );
}

export function Assistent({ start, onZu, onDrill }: { start: AssistentStart; onZu: () => void; onDrill: Drill }) {
  const z = useZustand();
  const alt = start.baustein;
  const [schritt, setSchritt] = useState(alt ? 1 : 0);
  const [art, setArt] = useState<BausteinArt>(alt?.art ?? 'kennzahl');
  const [filter, setFilter] = useState<AufgabenFilter>(alt?.filter ?? {});
  const [optionen, setOptionen] = useState<BausteinOptionen>(alt?.optionen ?? standardOptionen('kennzahl'));
  const [titel, setTitel] = useState(alt?.titel ?? '');
  const [titelGeaendert, setTitelGeaendert] = useState(!!alt);
  const [groesse, setGroesse] = useState<Groesse>(alt?.groesse ?? 'viertel');
  const [ziel, setZiel] = useState<string>(start.dashboardId ?? z.dashboards[0]?.id ?? 'neu');
  const [neuName, setNeuName] = useState('');
  const [laeuft, setLaeuft] = useState(false);

  const effTitel = titelGeaendert ? titel : titelVorschlag(art, filter, optionen);
  const entwurf = { art, filter, optionen, titel: effTitel };

  const waehleArt = (a: BausteinArt) => {
    setArt(a);
    setOptionen(standardOptionen(a));
    // neue Bausteine: Größe passend zur Art vorschlagen
    if (!alt) setGroesse(a === 'kennzahl' ? 'viertel' : a === 'kanban' ? 'voll' : 'halb');
  };

  const speichern = async () => {
    const t = effTitel.trim();
    if (!t) {
      melde('Bitte einen Titel eingeben', 'fehler');
      setSchritt(2);
      return;
    }
    let liste: Dashboard[] = z.dashboards;
    let zielId = ziel;
    if (ziel === 'neu') {
      const name = neuName.trim();
      if (!name) {
        melde('Bitte einen Namen für das neue Dashboard eingeben', 'fehler');
        return;
      }
      if (liste.length >= MAX_DASHBOARDS) {
        melde(`Höchstens ${MAX_DASHBOARDS} Dashboards`, 'fehler');
        return;
      }
      zielId = neueId('d', liste.map((d) => d.id));
      liste = [...liste, { id: zielId, name: name.slice(0, 60), start: false, bausteine: [] }];
    }
    const zielD = liste.find((d) => d.id === zielId);
    if (!zielD) return;
    const bleibt = alt && start.dashboardId === zielId;
    if (!bleibt && zielD.bausteine.length >= MAX_BAUSTEINE) {
      melde(`Höchstens ${MAX_BAUSTEINE} Bausteine je Dashboard`, 'fehler');
      return;
    }
    const b: Baustein = {
      id: alt?.id ?? neueId('b', zielD.bausteine.map((x) => x.id)),
      art,
      titel: t.slice(0, 80),
      filter,
      groesse,
      optionen,
    };
    if (!bleibt && zielD.bausteine.some((x) => x.id === b.id)) b.id = neueId('b', zielD.bausteine.map((x) => x.id));
    liste = liste.map((d) => {
      if (bleibt && d.id === zielId) return { ...d, bausteine: d.bausteine.map((x) => (x.id === b.id ? b : x)) };
      let bs = d.bausteine;
      if (alt && d.id === start.dashboardId) bs = bs.filter((x) => x.id !== alt.id); // verschoben
      if (d.id === zielId) bs = [...bs, b];
      return bs === d.bausteine ? d : { ...d, bausteine: bs };
    });
    setLaeuft(true);
    const ok = await speichereDashboards(liste);
    setLaeuft(false);
    if (ok) {
      melde(alt ? 'Baustein gespeichert' : `„${b.titel}“ hinzugefügt`);
      onZu();
      if (zielId !== start.dashboardId) navigiere(`/dashboards/${zielId}`);
    }
  };

  return (
    <Sheet offen onZu={onZu} titel={alt ? 'Baustein bearbeiten' : 'Neuer Baustein'} breit>
      <div className="db-assistent">
        <ol className="db-schritte">
          {SCHRITTE.map((s, i) => (
            <li key={s}>
              <button className={`db-schritt ${schritt === i ? 'an' : ''} ${schritt > i ? 'fertig' : ''}`} onClick={() => setSchritt(i)} aria-current={schritt === i ? 'step' : undefined}>
                <span className="db-schritt-nr">{i + 1}</span> {s}
              </button>
            </li>
          ))}
        </ol>

        <div className="db-assistent-raster">
          <div className="db-assistent-form">
            {schritt === 0 && (
              <>
                <p className="hinweis">Welche Aufgaben zählen? Alles ist optional, ohne Auswahl gelten alle offenen und wartenden Aufgaben.</p>
                <FilterEditor f={filter} setF={setFilter} />
              </>
            )}
            {schritt === 1 && (
              <>
                <Feld titel="Darstellung">
                  <div className="db-arten">
                    {BAUSTEIN_ARTEN.map((a) => (
                      <button key={a.id} type="button" className={`db-art ${art === a.id ? 'an' : ''}`} aria-pressed={art === a.id} onClick={() => waehleArt(a.id)}>
                        <Icon name={ART_ICON[a.id]} gross={20} />
                        <b>{a.label}</b>
                        <span>{a.beschreibung}</span>
                      </button>
                    ))}
                  </div>
                </Feld>
                <OptionenEditor art={art} o={optionen} setO={setOptionen} />
              </>
            )}
            {schritt === 2 && (
              <>
                <Feld titel="Dashboard">
                  <select className="db-select breit" value={ziel} onChange={(e) => setZiel(e.target.value)} aria-label="Dashboard">
                    {z.dashboards.map((d) => (
                      <option key={d.id} value={d.id}>
                        {d.name} ({d.bausteine.length})
                      </option>
                    ))}
                    <option value="neu">Neues Dashboard …</option>
                  </select>
                  {ziel === 'neu' && <input value={neuName} maxLength={60} placeholder="Name des neuen Dashboards" aria-label="Name des neuen Dashboards" onChange={(e) => setNeuName(e.target.value)} />}
                </Feld>
                <Feld titel="Titel">
                  <input
                    value={effTitel}
                    maxLength={80}
                    aria-label="Titel des Bausteins"
                    onChange={(e) => {
                      setTitel(e.target.value);
                      setTitelGeaendert(true);
                    }}
                  />
                </Feld>
                <Feld titel="Größe" hinweis="Am iPhone nimmt jeder Baustein die ganze Breite ein, am Tablet höchstens die halbe oder ganze.">
                  <Wahl werte={GROESSEN.map((g) => g.id)} label={(g) => GROESSEN.find((x) => x.id === g)!.label} an={(g) => groesse === g} onWahl={setGroesse} />
                </Feld>
              </>
            )}
          </div>
          <Vorschau b={entwurf} onDrill={onDrill} />
        </div>

        <div className="db-assistent-fuss">
          {schritt > 0 ? (
            <button className="knopf" onClick={() => setSchritt(schritt - 1)}>
              <Icon name="zurueck" gross={16} /> Zurück
            </button>
          ) : (
            <button className="knopf text" onClick={onZu}>
              Abbrechen
            </button>
          )}
          {schritt < 2 ? (
            <button className="knopf primaer" onClick={() => setSchritt(schritt + 1)}>
              Weiter: {SCHRITTE[schritt + 1]} <Icon name="pfeil" gross={16} />
            </button>
          ) : (
            <button className="knopf primaer" onClick={speichern} disabled={laeuft}>
              {alt ? 'Speichern' : 'Hinzufügen'}
            </button>
          )}
        </div>
      </div>
    </Sheet>
  );
}
