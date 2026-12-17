// Kalender-Ansicht (#/kalender): Monat, Woche und Agenda mit Fälligkeiten, Nachhaken und Terminen.
// Einträge lassen sich auf einen anderen Tag ziehen (Touch: lange drücken), freie Fläche eines Tages
// antippen öffnet die Schnellerfassung mit diesem Tag als Fälligkeit.

import './kalender.css';
import { createContext, useCallback, useContext, useMemo, useState, useSyncExternalStore, type CSSProperties, type PointerEvent as ReactPointerEvent } from 'react';
import type { Person, RollenDef } from '../../shared/types.ts';
import { rollenDef } from '../../shared/types.ts';
import { filtere, type AufgabenFilter } from '../../shared/filter.ts';
import { datumText, heute, kalenderwoche, plusTage, wochenStart } from '../../shared/dates.ts';
import { aendere, melde, useZustand, zustand } from './store.ts';
import { erledigen, oeffneAufgabe } from './Aufgaben.tsx';
import { Erfassung } from './Erfassung.tsx';
import { Icon, Leer, RollenBadge, Sheet, rolleStil, textFarbe } from './ui.tsx';
import { navigiere } from './navigation.ts';
import { terminName } from './Termin.tsx';
import { EntscheidungenKalender, KalEntscheidungChips, KalEntscheidungListe, KalEntscheidungPunkt, useKalEntscheidungen, useKalEntscheidungenVon } from './Entscheidungen.tsx';
import { useVorhabenAnzahl, VorhabenChips, VorhabenKalender, VorhabenListe, VorhabenPunkt } from './Vorhaben.tsx';
import {
  ARTEN,
  STANDARD_FILTER,
  WOCHENTAGE,
  aktiveFilter,
  eintraege,
  istWochenende,
  leseAnsicht,
  leseFilter,
  merkeAnsicht,
  merkeFilter,
  monatTitel,
  monatVon,
  monatsErster,
  monatsWochen,
  nachTag,
  plusMonate,
  regelAm,
  tagDesMonats,
  tagKurz,
  tagLang,
  tagUeberschrift,
  tageVon,
  verschiebung,
  vorbelegungFuer,
  zeitraumText,
  type EintragArt,
  type KalEintrag,
  type KalenderAnsicht,
  type KalenderFilter,
  type RegelEintrag,
} from './kalender-daten.ts';
import { useZiehen } from './kalender-ziehen.ts';

const ALLE_ARTEN: EintragArt[] = ['faellig', 'nachhaken', 'termin'];
const ART_NAME: Record<EintragArt, string> = { faellig: 'Fällig', nachhaken: 'Nachhaken', termin: 'Termin' };
const MAX_IM_TAG = 3; // mehr Einträge zeigt die Monatsansicht als „+N weitere“
const AGENDA_TAGE = 30;

// ---------- Hilfen ----------

const SCHMAL = '(max-width: 860px)';
function useSchmal(): boolean {
  return useSyncExternalStore(
    (h) => {
      const mq = matchMedia(SCHMAL);
      mq.addEventListener('change', h);
      return () => mq.removeEventListener('change', h);
    },
    () => matchMedia(SCHMAL).matches,
  );
}

type Griff = (e: KalEintrag) => { onPointerDown: (ev: ReactPointerEvent) => void; onContextMenu: (ev: { preventDefault: () => void }) => void };

const ziehbar = (e: KalEintrag) => !e.erledigt;

const verdecktIst = (e: KalEintrag, zeigen: boolean) => e.a.vertraulich && !zeigen;
const personName = (personen: Person[], id: number | null) => personen.find((p) => p.id === id)?.name ?? '?';

/** Kurztext eines Eintrags für Monat und Woche. Vertrauliches bleibt verdeckt, solange das Auge zu ist. */
function eintragText(e: KalEintrag, personen: Person[], zeigen: boolean): string {
  const verdeckt = verdecktIst(e, zeigen);
  const titel = verdeckt ? 'Vertraulich' : e.a.titel;
  if (e.art === 'nachhaken') return `↻ ${personName(personen, e.a.wartet_auf_id)} · ${titel}`;
  if (e.art === 'termin') return !verdeckt && e.a.termin ? `${e.a.termin} · ${titel}` : titel;
  return titel;
}

function eintragLabel(e: KalEintrag, text: string): string {
  return `${ART_NAME[e.art]}: ${text}${e.ueberfaellig ? ', überfällig' : ''}${e.erledigt ? ', erledigt' : ''}`;
}

/** Fälligkeit in der Rollenfarbe, Nachhaken mit Rahmen in der Rollenfarbe, Termin grau (über CSS). */
function farbStil(e: KalEintrag, rollen: RollenDef[]): CSSProperties | undefined {
  const f = rollenDef(rollen, e.a.rolle).farbe;
  if (e.art === 'faellig') return { background: f, borderColor: f, color: textFarbe(f) };
  if (e.art === 'nachhaken') return { borderColor: f };
  return undefined;
}

function punktStil(e: KalEintrag, rollen: RollenDef[]): CSSProperties | undefined {
  const f = rollenDef(rollen, e.a.rolle).farbe;
  if (e.art === 'faellig') return { background: f };
  if (e.art === 'nachhaken') return { borderColor: f };
  return undefined;
}

/** Verschiebt genau das Datum dieses Eintrags; Fehler setzt `aendere` selbst zurück und meldet sie. */
async function verschiebe(e: KalEintrag, tag: string): Promise<void> {
  if (tag === e.datum) return;
  const neu = await aendere(e.a.id, verschiebung(e, tag));
  if (!neu) return;
  const name = e.a.vertraulich && !zustand().vertraulichZeigen ? 'Vertrauliche Aufgabe' : `„${e.a.titel}“`;
  const was = e.art === 'faellig' ? 'fällig' : e.art === 'nachhaken' ? 'nachhaken' : 'Termin';
  melde(`${name}: ${was} ${tagKurz(tag)}`, 'info', {
    label: 'Rückgängig',
    ausfuehren: () => void aendere(e.a.id, verschiebung(e, e.datum)),
  });
}

// ---------- Einträge ----------

function EintragChip({ e, griff, gezogen, lang = false }: { e: KalEintrag; griff?: Griff; gezogen: boolean; lang?: boolean }) {
  const { personen, rollen, vertraulichZeigen } = useZustand();
  const text = eintragText(e, personen, vertraulichZeigen);
  return (
    <button
      type="button"
      className={`kal-chip kal-${e.art} ${lang ? 'kal-chip-lang' : ''} ${e.erledigt ? 'kal-erledigt' : ''} ${e.ueberfaellig ? 'kal-ueberfaellig' : ''} ${gezogen ? 'kal-gezogen' : ''}`}
      style={farbStil(e, rollen)}
      title={text}
      aria-label={eintragLabel(e, text)}
      onClick={(ev) => {
        ev.stopPropagation();
        oeffneAufgabe(e.a.id);
      }}
      {...(griff?.(e) ?? {})}
    >
      {verdecktIst(e, vertraulichZeigen) && <Icon name="schloss" gross={11} />}
      <span>{text}</span>
    </button>
  );
}

function ArtChip({ e }: { e: KalEintrag }) {
  const { personen, rollen, vertraulichZeigen } = useZustand();
  if (e.art === 'faellig')
    return (
      <span className="chip kal-art-chip" style={farbStil(e, rollen)}>
        fällig
      </span>
    );
  if (e.art === 'nachhaken')
    return (
      <span className="chip chip-wartet kal-art-chip" style={farbStil(e, rollen)}>
        ↻ {personName(personen, e.a.wartet_auf_id)}
      </span>
    );
  return <span className="chip kal-art-chip kal-art-termin">Termin{e.a.termin && !verdecktIst(e, vertraulichZeigen) ? `: ${e.a.termin}` : ''}</span>;
}

function EintragZeile({
  e,
  griff,
  gezogen = false,
  mitHaken = true,
  mitDatum = false,
  vorOeffnen,
}: {
  e: KalEintrag;
  griff?: Griff;
  gezogen?: boolean;
  mitHaken?: boolean;
  mitDatum?: boolean;
  vorOeffnen?: () => void;
}) {
  const { personen, vertraulichZeigen } = useZustand();
  const t = heute();
  const verdeckt = verdecktIst(e, vertraulichZeigen);
  const umschalten = async () => {
    if (e.erledigt) await aendere(e.a.id, { status: 'offen' });
    else await erledigen(e.a);
  };
  return (
    <li className={`zeile kal-zeile ${e.erledigt ? 'zeile-erledigt' : ''} ${e.a.art === 'thema' ? 'zeile-thema' : ''} ${gezogen ? 'kal-gezogen' : ''}`}>
      {mitHaken && (
        <button className={`haken ${e.erledigt ? 'an' : ''}`} onClick={umschalten} aria-label={e.erledigt ? 'Wieder öffnen' : 'Erledigt'}>
          <Icon name="check" gross={16} />
        </button>
      )}
      <button
        className="zeile-text kal-griff"
        onClick={() => {
          vorOeffnen?.();
          oeffneAufgabe(e.a.id);
        }}
        {...(griff?.(e) ?? {})}
      >
        <span className="zeile-titel">
          {verdeckt ? (
            <>
              <Icon name="schloss" gross={14} /> Vertraulich{e.a.person_id ? ` · ${personName(personen, e.a.person_id)}` : ''}
            </>
          ) : (
            e.a.titel
          )}
        </span>
        <span className="zeile-meta">
          <RollenBadge rolle={e.a.rolle} />
          <ArtChip e={e} />
          {e.a.prio > 0 && <span className="chip chip-prio">{e.a.prio === 2 ? '!!' : '!'}</span>}
          {mitDatum && (
            <span className={`chip ${e.ueberfaellig ? 'kal-chip-rot' : ''}`}>
              <Icon name="kalender" gross={12} /> {datumText(e.datum, t)}
            </span>
          )}
        </span>
      </button>
    </li>
  );
}

function EintragListe({ liste, griff, zug, mitHaken, mitDatum, vorOeffnen }: { liste: KalEintrag[]; griff?: Griff; zug?: string | null; mitHaken?: boolean; mitDatum?: boolean; vorOeffnen?: () => void }) {
  return (
    // Klicks zwischen den Zeilen sollen nicht als „freie Fläche“ des Tages zählen
    <ul className="liste kal-liste" onClick={(ev) => ev.stopPropagation()}>
      {liste.map((e) => (
        <EintragZeile key={e.key} e={e} griff={griff} gezogen={zug === e.key} mitHaken={mitHaken} mitDatum={mitDatum} vorOeffnen={vorOeffnen} />
      ))}
    </ul>
  );
}

// ---------- Regeltermine ----------

/** Regeltermine eines Tages; KalenderSeite stellt sie mit dem Personenfilter bereit. */
const RegelKontext = createContext<(tag: string) => RegelEintrag[]>(() => []);
const useRegel = (tag: string) => useContext(RegelKontext)(tag);

/** Person oder Runde des Termins öffnet den Gesprächsmodus, sonst die Terminliste. */
function oeffneRegel(r: RegelEintrag): void {
  navigiere(r.termin.person_id ? `/gespraech/${r.termin.person_id}` : '/termine');
}

function RegelChip({ r, lang = false }: { r: RegelEintrag; lang?: boolean }) {
  const { personen } = useZustand();
  const text = `${r.uhrzeit} ${terminName(r.termin, personen)}`;
  return (
    <button
      type="button"
      className={`kal-chip kal-regel ${lang ? 'kal-chip-lang' : ''}`}
      title={`${text}${r.abweichend ? ' (diese Woche verschoben)' : ''} · Regeltermin`}
      aria-label={`Regeltermin ${text}${r.abweichend ? ', diese Woche verschoben' : ''}`}
      onClick={(ev) => {
        ev.stopPropagation();
        oeffneRegel(r);
      }}
    >
      <Icon name="uhr" gross={11} />
      <span>{text}</span>
    </button>
  );
}

function RegelListe({ liste }: { liste: RegelEintrag[] }) {
  const { personen } = useZustand();
  if (!liste.length) return null;
  return (
    <ul className="liste kal-liste kal-regel-liste" onClick={(ev) => ev.stopPropagation()}>
      {liste.map((r) => (
        <li key={r.key} className="zeile kal-zeile kal-regel-zeile">
          <button className="zeile-text" onClick={() => oeffneRegel(r)}>
            <span className="zeile-titel">
              <Icon name="uhr" gross={14} /> {r.uhrzeit} {terminName(r.termin, personen)}
            </span>
            <span className="zeile-meta">
              <span className="chip kal-art-chip kal-art-regel">Regeltermin</span>
              {r.abweichend && <span className="chip">diese Woche verschoben</span>}
            </span>
          </button>
        </li>
      ))}
    </ul>
  );
}

// ---------- Ansichten ----------

interface AnsichtProps {
  datum: string;
  t: string;
  proTag: Map<string, KalEintrag[]>;
  griff: Griff;
  gezogen: string | null; // key des gezogenen Eintrags
  ziel: string | null; // Tag unter dem Finger bzw. der Maus
  onNeu: (tag: string) => void;
  onTag: (tag: string) => void;
}

function Monat({ datum, t, proTag, griff, gezogen, ziel, onNeu, onTag }: AnsichtProps) {
  const monat = monatVon(datum);
  const regelVon = useContext(RegelKontext);
  return (
    <div className="kal-monat">
      <div className="kal-kopfzeile" aria-hidden="true">
        <span className="kal-kw-kopf">KW</span>
        {WOCHENTAGE.map((w, i) => (
          <span key={w} className={i >= 5 ? 'kal-we-kopf' : ''}>
            {w}
          </span>
        ))}
      </div>
      {monatsWochen(datum).map((woche) => (
        <div className="kal-zeile-woche" key={woche[0]}>
          <span className="kal-kw" title={`Kalenderwoche ${kalenderwoche(woche[0])}`}>
            {kalenderwoche(woche[0])}
          </span>
          {woche.map((tag) => {
            const liste = proTag.get(tag) ?? [];
            const zuViele = liste.length > MAX_IM_TAG;
            const regel = regelVon(tag);
            return (
              <div
                key={tag}
                data-kal-tag={tag}
                className={`kal-tag ${monatVon(tag) !== monat ? 'kal-fremd' : ''} ${istWochenende(tag) ? 'kal-we' : ''} ${tag === t ? 'kal-heute' : ''} ${ziel === tag ? 'kal-ziel' : ''} ${tag < t ? 'kal-vergangen' : ''}`}
                onClick={() => onNeu(tag)}
              >
                <button
                  className="kal-tag-nummer"
                  aria-label={`${tagLang(tag, t)}: neue Aufgabe`}
                  onClick={(ev) => {
                    ev.stopPropagation();
                    onNeu(tag);
                  }}
                >
                  {tagDesMonats(tag)}
                </button>
                {regel.map((r) => (
                  <RegelChip key={r.key} r={r} />
                ))}
                <KalEntscheidungChips tag={tag} />
                <VorhabenChips tag={tag} />
                {(zuViele ? liste.slice(0, MAX_IM_TAG) : liste).map((e) => (
                  <EintragChip key={e.key} e={e} griff={griff} gezogen={gezogen === e.key} />
                ))}
                {zuViele && (
                  <button
                    className="kal-mehr"
                    onClick={(ev) => {
                      ev.stopPropagation();
                      onTag(tag);
                    }}
                  >
                    +{liste.length - MAX_IM_TAG} weitere
                  </button>
                )}
              </div>
            );
          })}
        </div>
      ))}
    </div>
  );
}

/** iPhone: kompakter Monat mit Punkten in der Rollenfarbe, darunter die Liste des gewählten Tags. */
function MonatKompakt({ datum, t, proTag, griff, gezogen, ziel, onNeu, waehle }: AnsichtProps & { waehle: (tag: string) => void }) {
  const monat = monatVon(datum);
  const { rollen } = useZustand();
  const regelVon = useContext(RegelKontext);
  const liste = proTag.get(datum) ?? [];
  return (
    <>
      <div className="kal-monat kal-monat-kompakt">
        <div className="kal-kopfzeile" aria-hidden="true">
          <span className="kal-kw-kopf">KW</span>
          {WOCHENTAGE.map((w, i) => (
            <span key={w} className={i >= 5 ? 'kal-we-kopf' : ''}>
              {w}
            </span>
          ))}
        </div>
        {monatsWochen(datum).map((woche) => (
          <div className="kal-zeile-woche" key={woche[0]}>
            <span className="kal-kw">{kalenderwoche(woche[0])}</span>
            {woche.map((tag) => {
              const l = proTag.get(tag) ?? [];
              const n = l.length + regelVon(tag).length;
              return (
                <button
                  key={tag}
                  data-kal-tag={tag}
                  aria-pressed={tag === datum}
                  aria-label={`${tagLang(tag, t)}${n ? `, ${n} ${n === 1 ? 'Eintrag' : 'Einträge'}` : ''}`}
                  className={`kal-tag kal-tag-kompakt ${monatVon(tag) !== monat ? 'kal-fremd' : ''} ${istWochenende(tag) ? 'kal-we' : ''} ${tag === t ? 'kal-heute' : ''} ${tag === datum ? 'kal-gewaehlt' : ''} ${ziel === tag ? 'kal-ziel' : ''}`}
                  onClick={() => waehle(tag)}
                >
                  <span className="kal-tag-nummer">{tagDesMonats(tag)}</span>
                  <span className="kal-punkte" aria-hidden="true">
                    {regelVon(tag).length > 0 && <i className="kal-punkt kal-regel" />}
                    <KalEntscheidungPunkt tag={tag} />
                    <VorhabenPunkt tag={tag} />
                    {l.slice(0, MAX_IM_TAG).map((e) => (
                      <i key={e.key} className={`kal-punkt kal-${e.art} ${e.erledigt ? 'kal-erledigt' : ''} ${e.ueberfaellig ? 'kal-ueberfaellig' : ''}`} style={punktStil(e, rollen)} />
                    ))}
                    {l.length > MAX_IM_TAG && <b>+</b>}
                  </span>
                </button>
              );
            })}
          </div>
        ))}
      </div>
      <TagAbschnitt tag={datum} t={t} liste={liste} griff={griff} gezogen={gezogen} ziel={ziel} onNeu={onNeu} immer />
    </>
  );
}

/** Ein Tag als Abschnitt mit Liste (Woche auf dem iPhone, Agenda, gewählter Tag im kompakten Monat). */
function TagAbschnitt({
  tag,
  t,
  liste,
  griff,
  gezogen,
  ziel,
  onNeu,
  immer = false,
}: {
  tag: string;
  t: string;
  liste: KalEintrag[];
  griff: Griff;
  gezogen: string | null;
  ziel: string | null;
  onNeu: (tag: string) => void;
  /** auch ohne Einträge mit Hinweis zeigen */
  immer?: boolean;
}) {
  const regel = useRegel(tag);
  const entsch = useKalEntscheidungen(tag);
  const nVorhaben = useVorhabenAnzahl()(tag);
  const n = liste.length + regel.length + entsch.length + nVorhaben;
  if (!n && !immer) return null;
  return (
    <section
      data-kal-tag={tag}
      className={`kal-tagabschnitt ${tag === t ? 'kal-heute' : ''} ${istWochenende(tag) ? 'kal-we' : ''} ${ziel === tag ? 'kal-ziel' : ''}`}
      onClick={() => onNeu(tag)}
    >
      <h3 className="kal-tagabschnitt-kopf">
        <span>{tagUeberschrift(tag, t)}</span>
        {n > 0 && <span className="zaehler">{n}</span>}
        <button
          className="icon-knopf leise kal-neu"
          aria-label={`Neue Aufgabe am ${tagKurz(tag, t)}`}
          title="Neue Aufgabe an diesem Tag"
          onClick={(ev) => {
            ev.stopPropagation();
            onNeu(tag);
          }}
        >
          <Icon name="plus" gross={18} />
        </button>
      </h3>
      <RegelListe liste={regel} />
      <KalEntscheidungListe tag={tag} />
      <VorhabenListe tag={tag} />
      {liste.length ? <EintragListe liste={liste} griff={griff} zug={gezogen} /> : !regel.length && !entsch.length && !nVorhaben && <p className="kal-frei">Frei. Antippen legt eine Aufgabe für diesen Tag an.</p>}
    </section>
  );
}

function Woche({ datum, t, proTag, griff, gezogen, ziel, onNeu }: AnsichtProps) {
  const mo = wochenStart(datum);
  const regelVon = useContext(RegelKontext);
  return (
    <div className="kal-woche">
      {tageVon(mo, plusTage(mo, 6)).map((tag) => {
        const liste = proTag.get(tag) ?? [];
        return (
          <div
            key={tag}
            data-kal-tag={tag}
            className={`kal-wtag ${istWochenende(tag) ? 'kal-we' : ''} ${tag === t ? 'kal-heute' : ''} ${ziel === tag ? 'kal-ziel' : ''} ${tag < t ? 'kal-vergangen' : ''}`}
            onClick={() => onNeu(tag)}
          >
            <button
              className="kal-wtag-kopf"
              aria-label={`${tagLang(tag, t)}: neue Aufgabe`}
              onClick={(ev) => {
                ev.stopPropagation();
                onNeu(tag);
              }}
            >
              <span>{tagKurz(tag, t).split(' ')[0]}</span>
              <b className="kal-tag-nummer">{tagDesMonats(tag)}</b>
            </button>
            {regelVon(tag).map((r) => (
              <RegelChip key={r.key} r={r} lang />
            ))}
            <KalEntscheidungChips tag={tag} lang />
            <VorhabenChips tag={tag} lang />
            {liste.map((e) => (
              <EintragChip key={e.key} e={e} griff={griff} gezogen={gezogen === e.key} lang />
            ))}
          </div>
        );
      })}
    </div>
  );
}

function WocheListe(p: AnsichtProps) {
  const mo = wochenStart(p.datum);
  return (
    <div className="kal-tagliste">
      {tageVon(mo, plusTage(mo, 6)).map((tag) => (
        <TagAbschnitt key={tag} tag={tag} t={p.t} liste={p.proTag.get(tag) ?? []} griff={p.griff} gezogen={p.gezogen} ziel={p.ziel} onNeu={p.onNeu} immer />
      ))}
    </div>
  );
}

function Agenda({ datum, t, proTag, alle, griff, gezogen, ziel, onNeu }: AnsichtProps & { alle: KalEintrag[] }) {
  const bis = plusTage(datum, AGENDA_TAGE - 1);
  const regelVon = useContext(RegelKontext);
  const entschVon = useKalEntscheidungenVon();
  const vorhabenVon = useVorhabenAnzahl();
  const belegt = (d: string) => proTag.has(d) || regelVon(d).length > 0 || entschVon(d).length > 0 || vorhabenVon(d) > 0;
  const ueber = datum <= t ? alle.filter((e) => e.ueberfaellig && e.datum < datum) : [];
  const tage = tageVon(datum, bis).filter((d) => belegt(d) || d === t);
  const leer = !ueber.length && !tage.some(belegt);
  return (
    <div className="kal-tagliste">
      {ueber.length > 0 && (
        <section className="kal-tagabschnitt kal-ueber">
          <h3 className="kal-tagabschnitt-kopf">
            <span>Überfällig</span>
            <span className="zaehler">{ueber.length}</span>
          </h3>
          <EintragListe liste={ueber} griff={griff} zug={gezogen} mitDatum />
        </section>
      )}
      {leer && <Leer>Keine Einträge in diesem Zeitraum.</Leer>}
      {tage.map((tag) => (
        <TagAbschnitt key={tag} tag={tag} t={t} liste={proTag.get(tag) ?? []} griff={griff} gezogen={gezogen} ziel={ziel} onNeu={onNeu} immer={tag === t} />
      ))}
    </div>
  );
}

// ---------- Filter ----------

function FilterLeiste({ f, setze }: { f: KalenderFilter; setze: (f: KalenderFilter) => void }) {
  const { personen, rollen } = useZustand();
  const auswahl = personen.filter((p) => p.aktiv || p.id === f.person).sort((x, y) => x.name.localeCompare(y.name, 'de'));
  const umschalten = <T,>(liste: T[], x: T) => (liste.includes(x) ? liste.filter((y) => y !== x) : [...liste, x]);
  return (
    <div className="kal-filter">
      <div className="kal-filter-gruppe" role="group" aria-label="Rollen">
        {rollen.map((r) => {
          const an = f.rollen.includes(r.code);
          return (
            <button key={r.code} className={`rollen-wahl ${an ? 'an' : ''}`} aria-pressed={an} title={r.name} onClick={() => setze({ ...f, rollen: umschalten(f.rollen, r.code) })}>
              <b style={rolleStil(r.code)}>{r.code}</b>
              <span>{r.kurz}</span>
            </button>
          );
        })}
      </div>
      <div className="kal-filter-gruppe">
        <select className="kal-person" aria-label="Person" value={f.person ?? ''} onChange={(ev) => setze({ ...f, person: ev.target.value ? Number(ev.target.value) : null })}>
          <option value="">Alle Personen</option>
          {auswahl.map((p) => (
            <option key={p.id} value={p.id}>
              {p.name}
            </option>
          ))}
        </select>
        <div className="segmente" role="group" aria-label="Art des Eintrags">
          {ARTEN.map(({ art, label }) => {
            const an = f.arten.includes(art);
            return (
              <button
                key={art}
                className={`segment ${an ? 'an' : ''}`}
                aria-pressed={an}
                onClick={() => {
                  const neu = umschalten(f.arten, art);
                  if (neu.length) setze({ ...f, arten: ALLE_ARTEN.filter((x) => neu.includes(x)) });
                }}
              >
                {art === 'nachhaken' ? '↻ ' : ''}
                {label}
              </button>
            );
          })}
        </div>
        <label className="kal-check">
          <input type="checkbox" checked={f.erledigt} onChange={(ev) => setze({ ...f, erledigt: ev.target.checked })} /> Erledigtes zeigen
        </label>
        {aktiveFilter(f) > 0 && (
          <button className="knopf text" onClick={() => setze(STANDARD_FILTER)}>
            Zurücksetzen
          </button>
        )}
      </div>
    </div>
  );
}

// ---------- Tag als Sheet: alle Einträge bzw. Schnellerfassung ----------

function TagSheet({ tag, neu, liste, onZu, onNeu }: { tag: string; neu: boolean; liste: KalEintrag[]; onZu: () => void; onNeu: () => void }) {
  const t = heute();
  const regel = useRegel(tag);
  const entsch = useKalEntscheidungen(tag);
  return (
    <Sheet offen onZu={onZu} titel={neu ? `Neue Aufgabe · ${tagKurz(tag, t)}` : tagLang(tag, t)}>
      {neu ? (
        <>
          <Erfassung key={tag} vorbelegung={vorbelegungFuer(tag, t)} autoFokus kompakt onFertig={onZu} />
          <p className="hinweis kal-sheet-hinweis">Fällig am {tagLang(tag, t)}. Das Datum lässt sich im Text noch ändern.</p>
        </>
      ) : (
        <>
          <RegelListe liste={regel} />
          <KalEntscheidungListe tag={tag} />
          <VorhabenListe tag={tag} />
          {liste.length ? <EintragListe liste={liste} vorOeffnen={onZu} /> : !regel.length && !entsch.length && <Leer>Keine Einträge an diesem Tag.</Leer>}
          <button className="knopf kal-sheet-neu" onClick={onNeu}>
            <Icon name="plus" gross={16} /> Neue Aufgabe an diesem Tag
          </button>
        </>
      )}
    </Sheet>
  );
}

// ---------- Seite ----------

export function KalenderSeite() {
  const { aufgaben, personen, termine, vertraulichZeigen } = useZustand();
  const schmal = useSchmal();
  const t = heute();
  const [ansicht, setAnsichtRoh] = useState<KalenderAnsicht>(leseAnsicht);
  const [datum, setDatum] = useState(t); // Bezugstag; im kompakten Monat der gewählte Tag
  const [filter, setFilterRoh] = useState<KalenderFilter>(leseFilter);
  const [filterOffen, setFilterOffen] = useState(() => !matchMedia(SCHMAL).matches);
  const [tagSheet, setTagSheet] = useState<{ tag: string; neu: boolean } | null>(null);

  const setAnsicht = (v: KalenderAnsicht) => {
    merkeAnsicht(v);
    setAnsichtRoh(v);
    if (v === 'agenda') setDatum(t);
  };
  const setFilter = (f: KalenderFilter) => {
    merkeFilter(f);
    setFilterRoh(f);
  };

  const alle = useMemo(() => {
    const af: AufgabenFilter = {
      rollen: filter.rollen,
      personen: filter.person != null ? [filter.person] : [],
      status: filter.erledigt ? ['offen', 'wartet', 'erledigt'] : ['offen', 'wartet'],
    };
    return eintraege(filtere(aufgaben, af, t, aufgaben), filter.arten, filter.erledigt, t);
  }, [aufgaben, filter, t]);
  const proTag = useMemo(() => nachTag(alle), [alle]);
  // Regeltermine zählen zur Art „Termin“; nach Person gefiltert wie die Aufgaben
  const regelVon = useMemo(() => {
    if (!filter.arten.includes('termin')) return () => [];
    const cache = new Map<string, RegelEintrag[]>();
    return (tag: string) => {
      let l = cache.get(tag);
      if (!l) cache.set(tag, (l = regelAm(termine, personen, tag, filter.person)));
      return l;
    };
  }, [termine, personen, filter.arten, filter.person]);

  const { zug, abbild, griff } = useZiehen<KalEintrag>(verschiebe, ziehbar);

  const schritt = (n: number) => {
    if (ansicht === 'monat') {
      const neu = monatsErster(plusMonate(monatsErster(datum), n));
      setDatum(monatVon(neu) === monatVon(t) ? t : neu);
    } else setDatum(plusTage(datum, (ansicht === 'woche' ? 7 : AGENDA_TAGE) * n));
  };

  const onNeu = useCallback((tag: string) => setTagSheet({ tag, neu: true }), []);
  const onTag = useCallback((tag: string) => setTagSheet({ tag, neu: false }), []);
  const sheetZu = useCallback(() => setTagSheet(null), []);

  let titel: string;
  let unter: string;
  if (ansicht === 'monat') {
    const w = monatsWochen(datum);
    titel = monatTitel(datum);
    unter = `KW ${kalenderwoche(w[0][0])}–${kalenderwoche(w[w.length - 1][0])}`;
  } else if (ansicht === 'woche') {
    const mo = wochenStart(datum);
    titel = `KW ${kalenderwoche(mo)}`;
    unter = zeitraumText(mo, plusTage(mo, 6));
  } else {
    titel = 'Agenda';
    unter = `${zeitraumText(datum, plusTage(datum, AGENDA_TAGE - 1))} · nächste ${AGENDA_TAGE} Tage`;
  }
  const schrittName =
    ansicht === 'monat' ? ['Voriger Monat', 'Nächster Monat'] : ansicht === 'woche' ? ['Vorige Woche', 'Nächste Woche'] : [`Vorige ${AGENDA_TAGE} Tage`, `Nächste ${AGENDA_TAGE} Tage`];
  const istHeute =
    ansicht === 'monat' ? schmal ? datum === t : monatVon(datum) === monatVon(t) : ansicht === 'woche' ? wochenStart(datum) === wochenStart(t) : datum === t;
  const nFilter = aktiveFilter(filter);

  const p: AnsichtProps = { datum, t, proTag, griff, gezogen: zug?.ding.key ?? null, ziel: zug?.ziel ?? null, onNeu, onTag };

  return (
    <RegelKontext.Provider value={regelVon}>
    <EntscheidungenKalender>
    <VorhabenKalender datum={datum}>
    <div className="ansicht kalender-seite">
      <header className="ansicht-kopf kal-kopf">
        <div>
          <h1>{titel}</h1>
          <p className="leise">{unter}</p>
        </div>
        <div className="segmente kal-ansichten" role="group" aria-label="Ansicht">
          {(
            [
              ['monat', 'Monat'],
              ['woche', 'Woche'],
              ['agenda', 'Agenda'],
            ] as const
          ).map(([wert, name]) => (
            <button key={wert} className={`segment ${ansicht === wert ? 'an' : ''}`} aria-pressed={ansicht === wert} onClick={() => setAnsicht(wert)}>
              {name}
            </button>
          ))}
        </div>
      </header>

      <div className="kal-leiste">
        <div className="knopf-gruppe">
          <button className="icon-knopf" onClick={() => schritt(-1)} aria-label={schrittName[0]} title={schrittName[0]}>
            <Icon name="zurueck" />
          </button>
          <button className="knopf klein" onClick={() => setDatum(t)} disabled={istHeute}>
            Heute
          </button>
          <button className="icon-knopf" onClick={() => schritt(1)} aria-label={schrittName[1]} title={schrittName[1]}>
            <Icon name="pfeil" />
          </button>
        </div>
        <button className={`knopf klein ${nFilter ? 'kal-filter-aktiv' : ''}`} aria-expanded={filterOffen} onClick={() => setFilterOffen(!filterOffen)}>
          Filter{nFilter ? ` · ${nFilter}` : ''}
        </button>
      </div>

      {filterOffen && <FilterLeiste f={filter} setze={setFilter} />}

      {ansicht === 'monat' && (schmal ? <MonatKompakt {...p} waehle={setDatum} /> : <Monat {...p} />)}
      {ansicht === 'woche' && (schmal ? <WocheListe {...p} /> : <Woche {...p} />)}
      {ansicht === 'agenda' && <Agenda {...p} alle={alle} />}

      <p className="hinweis kal-hinweis">
        {schmal
          ? 'Lange drücken und ziehen verschiebt einen Eintrag auf einen anderen Tag.'
          : 'Einträge auf einen anderen Tag ziehen verschiebt genau dieses Datum. Freie Fläche eines Tages anklicken legt dort eine Aufgabe an.'}
      </p>

      {zug && (
        <div ref={abbild} className={`kal-abbild kal-${zug.ding.art}`} aria-hidden="true">
          {eintragText(zug.ding, personen, vertraulichZeigen)}
          {zug.ziel && zug.ziel !== zug.ding.datum && <small>→ {tagKurz(zug.ziel, t)}</small>}
        </div>
      )}

      {tagSheet && <TagSheet tag={tagSheet.tag} neu={tagSheet.neu} liste={proTag.get(tagSheet.tag) ?? []} onZu={sheetZu} onNeu={() => setTagSheet({ tag: tagSheet.tag, neu: true })} />}
    </div>
    </VorhabenKalender>
    </EntscheidungenKalender>
    </RegelKontext.Provider>
  );
}

// ---------- Kompakt (Dashboard-Baustein) ----------

/** Kompakte Liste der nächsten `tage` Tage, auch als Dashboard-Baustein nutzbar. Überfälliges steht oben. */
export function KalenderKompakt({ filter, tage }: { filter: AufgabenFilter; tage: 7 | 14 }) {
  const { aufgaben } = useZustand();
  const t = heute();
  const bis = plusTage(t, tage - 1);
  const alle = useMemo(
    () => eintraege(filtere(aufgaben, filter, t, aufgaben), ALLE_ARTEN, !!filter.status?.includes('erledigt'), t),
    [aufgaben, filter, t],
  );
  const ueber = alle.filter((e) => e.ueberfaellig);
  const proTag = nachTag(alle.filter((e) => e.datum >= t && e.datum <= bis));
  const tageMit = tageVon(t, bis).filter((d) => proTag.has(d));
  if (!ueber.length && !tageMit.length) return <Leer>Nichts in den nächsten {tage} Tagen.</Leer>;
  return (
    <div className="kal-kompakt">
      {ueber.length > 0 && (
        <div className="kal-kompakt-tag kal-ueber">
          <h4>
            Überfällig <span className="zaehler">{ueber.length}</span>
          </h4>
          <EintragListe liste={ueber} mitHaken={false} mitDatum />
        </div>
      )}
      {tageMit.map((d) => (
        <div key={d} className={`kal-kompakt-tag ${d === t ? 'kal-heute' : ''}`}>
          <h4>{tagUeberschrift(d, t)}</h4>
          <EintragListe liste={proTag.get(d)!} mitHaken={false} />
        </div>
      ))}
    </div>
  );
}
