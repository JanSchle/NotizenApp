// Hauptansichten: Heute, Wartet auf, Rollen.

import { HeuteTermine } from './Termin.tsx';
import { HeuteEntscheidungen } from './Entscheidungen.tsx';
import { HeuteVorhaben } from './Vorhaben.tsx';
import { HeuteLoeschung } from './MeineDaten.tsx';
import { WennFunktion } from './funktionen.tsx';
import { SammelNachhakenKnopf } from './Nachhaken.tsx';
import { WochenplanungHinweis } from './Wochenplanung.tsx';
import { LiegengebliebenKarte } from './Liegengeblieben.tsx';
import { SichtenHinweis } from './Sichten.tsx';
import { useState } from 'react';
import type { Aufgabe, Rolle } from '../../shared/types.ts';
import { heute, kalenderwoche } from '../../shared/dates.ts';
import { nachhakDatum, nachhakKnopfText, nachhakTage } from '../../shared/nachhakfrist.ts';
import { aendere, neuerEintrag, useZustand } from './store.ts';
import { blockierteNachHinten, heuteAnsicht, istAktiv, sortiere, sortiereNach, sortiereNachhaken } from './logik.ts';
import { istGemeldet } from './Abnahme.tsx';
import { SortierWahl, useSortierung } from './Sortierung.tsx';
import type { Person } from '../../shared/types.ts';

/** Name zur Person-Id für die Sortierung „Person“. */
const personName = (personen: Person[]) => (id: number) => personen.find((p) => p.id === id)?.name ?? '';
import { Liste } from './Aufgaben.tsx';
import { AuswahlKnopf } from './Auswahl.tsx';
import { Abschnitt, Icon, Leer, RollenBadge, rolleName, rollenCodes } from './ui.tsx';
import { navigiere } from './navigation.ts';
import { NeuZugewiesen } from './Zuweisung.tsx';

const WT = new Intl.DateTimeFormat('de-DE', { weekday: 'long', day: 'numeric', month: 'long' });

export function Heute({ onTagesabschluss }: { onTagesabschluss: () => void }) {
  const { aufgaben, personen } = useZustand();
  const t = heute();
  const [sortWeitere, setSortWeitere] = useSortierung('heute-weitere');
  // Blockierte Aufgaben (Voraussetzung noch offen) jeweils ans Ende ihres Abschnitts
  const roh = heuteAnsicht(aufgaben, t);
  const h = {
    ...roh,
    fokus: blockierteNachHinten(roh.fokus, aufgaben),
    ueberfaellig: blockierteNachHinten(roh.ueberfaellig, aufgaben),
    heuteFaellig: blockierteNachHinten(roh.heuteFaellig, aufgaben),
    weitere: blockierteNachHinten(sortiereNach(roh.weitere, sortWeitere, personName(personen)), aufgaben),
  };
  const [alleZeigen, setAlleZeigen] = useState(false);
  const abends = new Date().getHours() >= 16;
  const zurAbnahme = sortiere(aufgaben.filter(istGemeldet));

  return (
    <div className="ansicht">
      <header className="ansicht-kopf">
        <div>
          <h1>{WT.format(new Date())}</h1>
          <p className="leise">KW {kalenderwoche(t)} · {aufgaben.filter(istAktiv).length} aktiv, davon {aufgaben.filter((a) => a.status === 'wartet').length} delegiert</p>
        </div>
        <div className="knopf-gruppe">
          <AuswahlKnopf />
          <button className={`knopf ${abends ? 'akzent' : ''}`} onClick={onTagesabschluss}>
            <Icon name="mond2" gross={16} /> Tagesabschluss
          </button>
        </div>
      </header>

      <NeuZugewiesen />

      {/* Abnahme: von Mitarbeitern als erledigt gemeldet; bleiben zusätzlich in ihren Abschnitten stehen */}
      <WennFunktion f="abnahme">
        {zurAbnahme.length > 0 && (
          <Abschnitt
            titel="Zur Abnahme"
            anzahl={zurAbnahme.length}
            akzent
            hinweis="Von Mitarbeitern als erledigt gemeldet. Der Haken nimmt ab; antippen, um das Ergebnis zu prüfen oder die Aufgabe zurückzugeben."
          >
            <Liste aufgaben={zurAbnahme} />
          </Abschnitt>
        )}
      </WennFunktion>

      <WennFunktion f="termine">
        <HeuteTermine />
      </WennFunktion>

      <WennFunktion f="entscheidungen">
        <HeuteEntscheidungen />
      </WennFunktion>

      <WennFunktion f="vorhaben">
        <HeuteVorhaben />
      </WennFunktion>

      <HeuteLoeschung />

      <WennFunktion f="wochenplanung">
        <WochenplanungHinweis />
      </WennFunktion>

      <WennFunktion f="sichten">
        <SichtenHinweis />
      </WennFunktion>

      <Abschnitt titel="Top 3 heute" anzahl={h.fokus.length} akzent hinweis={h.fokus.length === 0 ? 'Markiere bis zu drei Aufgaben mit dem Stern, idealerweise schon abends im Tagesabschluss.' : undefined}>
        <Liste aufgaben={h.fokus} />
      </Abschnitt>

      {h.ueberfaellig.length > 0 && (
        <Abschnitt titel="Überfällig" anzahl={h.ueberfaellig.length}>
          <Liste aufgaben={h.ueberfaellig} />
        </Abschnitt>
      )}

      <Abschnitt titel="Heute fällig" anzahl={h.heuteFaellig.length}>
        {h.heuteFaellig.length ? <Liste aufgaben={h.heuteFaellig} /> : <Leer>Nichts mit Fälligkeit heute.</Leer>}
      </Abschnitt>

      {h.nachhaken.length > 0 && (
        <Abschnitt titel="Heute nachhaken" anzahl={h.nachhaken.length}>
          <WennFunktion f="nachhaken">
            <SammelNachhakenKnopf aufgaben={h.nachhaken} />
          </WennFunktion>
          <Liste aufgaben={h.nachhaken} aktionen={(a) => <NachhakenKnoepfe a={a} />} />
        </Abschnitt>
      )}

      <Abschnitt titel="Weitere offene Aufgaben bei mir" anzahl={h.weitere.length}>
        {h.weitere.length === 0 ? (
          <Leer>Keine weiteren.</Leer>
        ) : (
          <>
            {h.weitere.length > 1 && (
              <div className="liste-werkzeuge">
                <SortierWahl wert={sortWeitere} onWahl={setSortWeitere} nur={['datum', 'prio', 'person', 'titel', 'neu']} />
              </div>
            )}
            <Liste aufgaben={alleZeigen ? h.weitere : h.weitere.slice(0, 5)} />
            {h.weitere.length > 5 && (
              <button className="knopf text" onClick={() => setAlleZeigen(!alleZeigen)}>
                {alleZeigen ? 'Weniger zeigen' : `Alle ${h.weitere.length} zeigen`}
              </button>
            )}
          </>
        )}
      </Abschnitt>

      <WennFunktion f="liegengeblieben">
        <LiegengebliebenKarte />
      </WennFunktion>
    </div>
  );
}

export function NachhakenKnoepfe({ a }: { a: Aufgabe }) {
  // übliche Nachhakfrist der Person, auf die gewartet wird (Standard 3 Werktage)
  const person = useZustand().personen.find((p) => p.id === a.wartet_auf_id);
  const tage = nachhakTage(person);
  return (
    <div className="zeile-aktionen">
      <button
        className="knopf klein"
        title={`Nachgehakt: nächster Termin in ${tage} Werktag${tage === 1 ? '' : 'en'}`}
        onClick={async () => {
          await aendere(a.id, { nachhaken: nachhakDatum(person, heute()) });
          neuerEintrag(a.id, 'Nachgehakt').catch(() => {});
        }}
      >
        {nachhakKnopfText(person)}
      </button>
    </div>
  );
}

export function WartetAuf() {
  const { aufgaben, personen } = useZustand();
  const wartend = aufgaben.filter((a) => a.status === 'wartet');
  const t = heute();
  // Datum: Personen nach ihrem nächsten Nachhak-Termin; Person: alphabetisch. Innerhalb immer nach Nachhak-Datum.
  const [sort, setSort] = useSortierung('wartet', 'datum');
  const gruppen = new Map<number, Aufgabe[]>();
  for (const a of sortiereNachhaken(wartend)) {
    const k = a.wartet_auf_id ?? 0;
    gruppen.set(k, [...(gruppen.get(k) ?? []), a]);
  }
  const nameVon = (pid: number) => personen.find((x) => x.id === pid)?.name ?? '';
  const reihe = [...gruppen.entries()];
  if (sort === 'person') reihe.sort((x, y) => (x[0] ? 0 : 1) - (y[0] ? 0 : 1) || nameVon(x[0]).localeCompare(nameVon(y[0]), 'de'));
  const faellig = wartend.filter((a) => a.nachhaken && a.nachhaken <= t).length;

  return (
    <div className="ansicht">
      <header className="ansicht-kopf">
        <div>
          <h1>Wartet auf</h1>
          <p className="leise">
            {wartend.length} delegiert{faellig ? `, ${faellig} zum Nachhaken fällig` : ''}
          </p>
        </div>
        <div className="knopf-gruppe">
          {gruppen.size > 1 && <SortierWahl wert={sort} onWahl={setSort} nur={['datum', 'person']} />}
          {wartend.length > 0 && <AuswahlKnopf />}
        </div>
      </header>
      {wartend.length === 0 && <Leer>Nichts delegiert. Mit <code>&gt;Name</code> in der Schnellerfassung delegierst du eine Aufgabe.</Leer>}
      {reihe.map(([pid, liste]) => {
        const p = personen.find((x) => x.id === pid);
        return (
          <Abschnitt key={pid} titel={p ? `${p.name}${p.bereich ? ` · ${p.bereich}` : ''}` : 'Unbekannt'} anzahl={liste.length}>
            <Liste aufgaben={liste} aktionen={(a) => <NachhakenKnoepfe a={a} />} />
            {p && (
              <button className="knopf text" onClick={() => navigiere(`/personen/${p.id}`)}>
                Agenda mit {p.name.split(' ')[0]} <Icon name="pfeil" gross={14} />
              </button>
            )}
          </Abschnitt>
        );
      })}
    </div>
  );
}

/** Rollen-Ansicht; rolle = 'alle' zeigt alle Rollen zusammen (mit Rollen-Abzeichen je Aufgabe). */
export function Rollen({ rolle }: { rolle: Rolle | 'alle' }) {
  const { aufgaben, personen } = useZustand();
  const [sort, setSort] = useSortierung('rollen');
  const alle = rolle === 'alle';
  const passt = (a: { rolle: Rolle }) => alle || a.rolle === rolle;
  const aktiv = aufgaben.filter(istAktiv);
  const eigene = sortiereNach(aktiv.filter((a) => passt(a) && a.status === 'offen'), sort, personName(personen));
  const delegiert = sortiereNach(aktiv.filter((a) => passt(a) && a.status === 'wartet'), sort, personName(personen));
  const erledigt = aufgaben
    .filter((a) => passt(a) && a.status === 'erledigt')
    .sort((a, b) => (b.erledigt_at ?? '').localeCompare(a.erledigt_at ?? ''))
    .slice(0, 10);

  return (
    <div className="ansicht">
      <div className="reiter" role="tablist">
        <button role="tab" aria-selected={alle} className={`reiter-knopf ${alle ? 'an' : ''}`} onClick={() => navigiere('/rollen/alle')}>
          <span>Alle</span>
          <span className="zaehler">{aktiv.length}</span>
        </button>
        {rollenCodes().map((r) => (
          <button key={r} role="tab" aria-selected={r === rolle} className={`reiter-knopf ${r === rolle ? 'an' : ''}`} onClick={() => navigiere(`/rollen/${r}`)}>
            <RollenBadge rolle={r} lang />
            <span className="zaehler">{aktiv.filter((a) => a.rolle === r).length}</span>
          </button>
        ))}
      </div>
      <header className="ansicht-kopf">
        <h1>{alle ? 'Alle Rollen' : rolleName(rolle)}</h1>
        <div className="knopf-gruppe">
          <SortierWahl wert={sort} onWahl={setSort} />
          <AuswahlKnopf />
        </div>
      </header>
      <Abschnitt titel="Bei mir" anzahl={eigene.length}>
        {eigene.length ? <Liste aufgaben={eigene} zeigeRolle={alle} /> : <Leer>Nichts offen.</Leer>}
      </Abschnitt>
      <Abschnitt titel="Delegiert" anzahl={delegiert.length}>
        {delegiert.length ? <Liste aufgaben={delegiert} zeigeRolle={alle} /> : <Leer>Nichts delegiert.</Leer>}
      </Abschnitt>
      {erledigt.length > 0 && (
        <Abschnitt titel="Zuletzt erledigt" anzahl={erledigt.length}>
          <Liste aufgaben={erledigt} zeigeRolle={alle} />
        </Abschnitt>
      )}
    </div>
  );
}
