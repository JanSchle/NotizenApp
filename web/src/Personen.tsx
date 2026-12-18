// Personen und Agenden für 1:1-Gespräche und den Jour fixe.

import { WennFunktion } from './funktionen.tsx';
import { GespraechStarten, RundeAbschnitt } from './Gespraech.tsx';
import { PersonNachhaken } from './Nachhaken.tsx';
import { ChefMappeAbschnitt } from './ChefMappe.tsx';
import { PersonalakteAbschnitt } from './Personalakte.tsx';
import { ZielkartenAbschnitt } from './Zielkarten.tsx';
import { PersonZugangAbschnitt } from './PersonZugang.tsx';
import { useState } from 'react';
import type { Beziehung, Person } from '../../shared/types.ts';
import { BEZIEHUNGEN, istRunde, MAX_MITGLIEDER } from '../../shared/types.ts';
import { STANDARD_NACHHAK_TAGE } from '../../shared/nachhakfrist.ts';
import { aenderePerson, apiText, erstellePerson, melde, useZustand } from './store.ts';
import { betrifftPerson, istAktiv, sortiere, sortiereNachhaken } from './logik.ts';
import { Liste } from './Aufgaben.tsx';
import { AuswahlKnopf } from './Auswahl.tsx';
import { Erfassung } from './Erfassung.tsx';
import { Abschnitt, Icon, Leer, Sheet } from './ui.tsx';
import { navigiere } from './navigation.ts';
import { AppBenutzerVerknuepfung } from './Zuweisung.tsx';
import { loeschHinweis } from './MeineDaten.tsx';

const REIHENFOLGE: Beziehung[] = ['chef', 'mitarbeiter', 'kollege', 'kunde', 'privat', 'sonstige'];

export function PersonenListe() {
  const { personen, aufgaben } = useZustand();
  const [neu, setNeu] = useState(false);
  const [inaktiveZeigen, setInaktiveZeigen] = useState(false);
  const aktiv = aufgaben.filter(istAktiv);
  const sichtbar = personen.filter((p) => p.aktiv || inaktiveZeigen);

  return (
    <div className="ansicht">
      <header className="ansicht-kopf">
        <div>
          <h1>Personen</h1>
          <p className="leise">Agenden für 1:1 und Jour fixe, Delegiertes je Person</p>
        </div>
        <button className="knopf" onClick={() => setNeu(true)}>
          <Icon name="plus" gross={16} /> Person
        </button>
      </header>

      {personen.length === 0 && <Leer>Noch keine Personen. Lege deinen Chef und deine Abteilungsleiter an, oder schreib in der Schnellerfassung einfach <code>&gt;Name</code>.</Leer>}

      {[{ key: 'runden', titel: 'Runden', liste: sichtbar.filter(istRunde) }, ...REIHENFOLGE.map((b) => ({ key: b, titel: BEZIEHUNGEN[b], liste: sichtbar.filter((p) => !istRunde(p) && p.beziehung === b) }))].map(({ key, titel, liste }) => {
        if (!liste.length) return null;
        return (
          <Abschnitt key={key} titel={titel} anzahl={liste.length}>
            <ul className="karten">
              {liste.map((p) => {
                const themen = aktiv.filter((a) => a.art === 'thema' && betrifftPerson(a, p.id)).length;
                const delegiert = aktiv.filter((a) => a.wartet_auf_id === p.id).length;
                const n = p.mitglieder?.length ?? 0;
                return (
                  <li key={p.id}>
                    <button className={`karte ${p.aktiv ? '' : 'inaktiv'}`} onClick={() => navigiere(`/personen/${p.id}`)}>
                      <span className="karte-name">{p.name}</span>
                      <span className="leise">{istRunde(p) ? `Runde mit ${n} ${n === 1 ? 'Mitglied' : 'Mitgliedern'}` : p.bereich || BEZIEHUNGEN[p.beziehung]}</span>
                      <span className="karte-zahlen">
                        <span title="Gesprächsthemen">{themen} Themen</span>
                        <span title="Delegiert, wartet auf">{delegiert} delegiert</span>
                      </span>
                    </button>
                  </li>
                );
              })}
            </ul>
          </Abschnitt>
        );
      })}
      {personen.some((p) => !p.aktiv) && (
        <button className="knopf text" onClick={() => setInaktiveZeigen(!inaktiveZeigen)}>
          {inaktiveZeigen ? 'Inaktive ausblenden' : 'Inaktive zeigen'}
        </button>
      )}

      <Sheet offen={neu} onZu={() => setNeu(false)} titel="Neue Person">
        <PersonFormular
          onSpeichern={async (p) => {
            try {
              const n = await erstellePerson(p);
              setNeu(false);
              navigiere(`/personen/${n.id}`);
            } catch (err) {
              melde((err as Error).message, 'fehler');
            }
          }}
        />
      </Sheet>
    </div>
  );
}

function PersonFormular({ person, onSpeichern }: { person?: Person; onSpeichern: (p: Partial<Person>) => void }) {
  const { personen } = useZustand();
  const [name, setName] = useState(person?.name ?? '');
  const [kuerzel, setKuerzel] = useState(person?.kuerzel ?? '');
  const [bereich, setBereich] = useState(person?.bereich ?? '');
  const [beziehung, setBeziehung] = useState<Beziehung>(person?.beziehung ?? 'mitarbeiter');
  const [anrede, setAnrede] = useState<'du' | 'sie'>(person?.anrede ?? 'du');
  const [runde, setRunde] = useState(person ? istRunde(person) : false);
  const [mitglieder, setMitglieder] = useState<number[]>(person?.mitglieder ?? []);
  // übliche Nachhakfrist in Werktagen; leer = Standard der App
  const [frist, setFrist] = useState(person?.nachhak_tage != null ? String(person.nachhak_tage) : '');
  // Runden enthalten nur einzelne Personen; wer selbst Mitglied einer Runde ist, kann keine Runde werden
  const kandidaten = personen.filter((p) => !istRunde(p) && p.id !== person?.id && (p.aktiv || mitglieder.includes(p.id)));
  const inRunde = !!person && personen.some((r) => r.mitglieder?.includes(person.id));
  return (
    <form
      className="formular"
      onSubmit={(e) => {
        e.preventDefault();
        if (!name.trim()) return;
        if (runde && !mitglieder.length) {
          melde('Bitte mindestens ein Mitglied der Runde wählen.', 'fehler');
          return;
        }
        const tage = frist.trim() ? Number(frist) : null;
        if (tage !== null && (!Number.isInteger(tage) || tage < 1 || tage > 60)) {
          melde('Übliche Nachhakfrist: 1 bis 60 Werktage, leer für den Standard.', 'fehler');
          return;
        }
        onSpeichern({ name, kuerzel, bereich, beziehung, anrede, mitglieder: runde ? mitglieder : [], nachhak_tage: tage });
      }}
    >
      <div className="feld">
        <label htmlFor="p-name">Name</label>
        <input id="p-name" value={name} onChange={(e) => setName(e.target.value)} autoFocus required />
      </div>
      <div className="feld-reihe">
        <div className="feld">
          <label htmlFor="p-kuerzel">Kürzel (für &gt;Kürzel)</label>
          <input id="p-kuerzel" value={kuerzel} onChange={(e) => setKuerzel(e.target.value)} />
        </div>
        <div className="feld">
          <label htmlFor="p-bereich">Bereich</label>
          <input id="p-bereich" value={bereich} onChange={(e) => setBereich(e.target.value)} placeholder="z. B. Abteilung" />
        </div>
      </div>
      <div className="feld">
        <label htmlFor="p-bez">Beziehung</label>
        <select id="p-bez" value={beziehung} onChange={(e) => setBeziehung(e.target.value as Beziehung)}>
          {REIHENFOLGE.map((b) => (
            <option key={b} value={b}>
              {BEZIEHUNGEN[b]}
            </option>
          ))}
        </select>
      </div>
      <WennFunktion f="gespraech">
        <label className="schalter">
          <input type="checkbox" checked={runde} disabled={inRunde && !runde} onChange={(e) => setRunde(e.target.checked)} />
          <span>
            Runde (mehrere Personen), z. B. ein Weekly
            {inRunde && !runde && <span className="leise"> · nicht möglich, die Person ist Mitglied einer Runde</span>}
          </span>
        </label>
      </WennFunktion>
      {runde ? (
        <div className="feld">
          <label>
            Mitglieder ({mitglieder.length}/{MAX_MITGLIEDER})
          </label>
          {kandidaten.length ? (
            <ul className="mitglieder-auswahl">
              {kandidaten.map((p) => (
                <li key={p.id}>
                  <label className="schalter">
                    <input
                      type="checkbox"
                      checked={mitglieder.includes(p.id)}
                      disabled={!mitglieder.includes(p.id) && mitglieder.length >= MAX_MITGLIEDER}
                      onChange={(e) => setMitglieder(e.target.checked ? [...mitglieder, p.id] : mitglieder.filter((x) => x !== p.id))}
                    />
                    <span>
                      {p.name}
                      {p.bereich && <span className="leise"> · {p.bereich}</span>}
                    </span>
                  </label>
                </li>
              ))}
            </ul>
          ) : (
            <Leer>Lege zuerst die Personen an, die zur Runde gehören.</Leer>
          )}
        </div>
      ) : (
        <div className="feld">
          <label htmlFor="p-anrede">Anrede (z. B. im Nachhak-Text)</label>
          <select id="p-anrede" value={anrede} onChange={(e) => setAnrede(e.target.value as 'du' | 'sie')}>
            <option value="du">du</option>
            <option value="sie">Sie</option>
          </select>
        </div>
      )}
      <div className="feld">
        <label htmlFor="p-frist">Übliche Nachhakfrist (Werktage)</label>
        <input
          id="p-frist"
          type="number"
          inputMode="numeric"
          min={1}
          max={60}
          value={frist}
          onChange={(e) => setFrist(e.target.value)}
          placeholder={`Standard: ${STANDARD_NACHHAK_TAGE}`}
          aria-describedby="p-frist-hilfe"
        />
        <span id="p-frist-hilfe" className="leise">
          Beim Delegieren ohne Datum wird nach so vielen Werktagen nachgehakt (auch der Knopf „+{frist.trim() || STANDARD_NACHHAK_TAGE} WT“).
        </span>
      </div>
      <button className="knopf primaer" type="submit">
        Speichern
      </button>
    </form>
  );
}

export function PersonDetail({ id }: { id: number }) {
  const { personen, aufgaben } = useZustand();
  const [bearbeiten, setBearbeiten] = useState(false);
  const p = personen.find((x) => x.id === id);
  if (!p) return <div className="ansicht"><Leer>Person nicht gefunden.</Leer></div>;

  const aktiv = aufgaben.filter(istAktiv);
  // Themen und Aufgaben über alle Personen der Aufgabe (nicht nur die Hauptperson), Delegiertes über wartet_auf_id
  const themen = sortiere(aktiv.filter((a) => a.art === 'thema' && betrifftPerson(a, id)));
  const delegiert = sortiereNachhaken(aktiv.filter((a) => a.art === 'aufgabe' && a.wartet_auf_id === id));
  const bezug = sortiere(aktiv.filter((a) => a.art === 'aufgabe' && betrifftPerson(a, id) && a.wartet_auf_id !== id));
  const besprochen = aufgaben
    .filter((a) => a.art === 'thema' && betrifftPerson(a, id) && a.status === 'erledigt')
    .sort((a, b) => (b.erledigt_at ?? '').localeCompare(a.erledigt_at ?? ''))
    .slice(0, 8);
  const kurz = p.kuerzel || p.name.split(' ')[0];
  const runde = istRunde(p);
  const agendaName = runde ? 'Treffen' : p.beziehung === 'chef' ? 'Jour fixe' : p.beziehung === 'mitarbeiter' ? '1:1' : 'Gespräch';
  const anzahlMitglieder = p.mitglieder?.length ?? 0;

  const kopieren = async () => {
    try {
      const text = await apiText(`/api/agenda/${id}`);
      await navigator.clipboard.writeText(text);
      melde('Agenda kopiert, z. B. in Teams oder Outlook einfügen');
    } catch (err) {
      melde((err as Error).message || 'Kopieren nicht möglich', 'fehler');
    }
  };

  return (
    <div className="ansicht">
      <button className="knopf text zurueck" onClick={() => navigiere('/personen')}>
        <Icon name="zurueck" gross={16} /> Personen
      </button>
      <header className="ansicht-kopf">
        <div>
          <h1>{p.name}</h1>
          <p className="leise">
            {runde ? `Runde mit ${anzahlMitglieder} ${anzahlMitglieder === 1 ? 'Mitglied' : 'Mitgliedern'}` : BEZIEHUNGEN[p.beziehung]}
            {p.bereich ? ` · ${p.bereich}` : ''}
            {p.kuerzel ? ` · Kürzel ${p.kuerzel}` : ''}
          </p>
        </div>
        <div className="knopf-gruppe">
          <WennFunktion f="gespraech">
            <GespraechStarten p={p} />
          </WennFunktion>
          <WennFunktion f="nachhaken">
            <PersonNachhaken p={p} />
          </WennFunktion>
          <button className="knopf" onClick={kopieren} title="Agenda als Text kopieren">
            <Icon name="kopie" gross={16} /> Agenda kopieren
          </button>
          <AuswahlKnopf />
          <button className="icon-knopf" onClick={() => setBearbeiten(true)} aria-label="Person bearbeiten">
            <Icon name="zahnrad" />
          </button>
        </div>
      </header>

      <WennFunktion f="gespraech">
        <RundeAbschnitt p={p} />
      </WennFunktion>

      <Abschnitt titel={`Themen fürs nächste ${agendaName}`} anzahl={themen.length} akzent>
        <Erfassung key={id} kompakt vorbelegung={`+${kurz} `} />
        {themen.length ? <Liste aufgaben={themen} /> : <Leer>Noch keine Themen gesammelt.</Leer>}
      </Abschnitt>

      <WennFunktion f="chefmappe">
        <ChefMappeAbschnitt p={p} />
      </WennFunktion>

      <Abschnitt titel={`Delegiert an ${p.name.split(' ')[0]}`} anzahl={delegiert.length}>
        {delegiert.length ? <Liste aufgaben={delegiert} /> : <Leer>Nichts delegiert.</Leer>}
      </Abschnitt>

      {bezug.length > 0 && (
        <Abschnitt titel="Weitere Aufgaben zur Person" anzahl={bezug.length}>
          <Liste aufgaben={bezug} />
        </Abschnitt>
      )}

      {besprochen.length > 0 && (
        <Abschnitt titel="Zuletzt besprochen" anzahl={besprochen.length}>
          <Liste aufgaben={besprochen} />
        </Abschnitt>
      )}

      <WennFunktion f="personalakte">
        <PersonalakteAbschnitt p={p} />
      </WennFunktion>

      {p.beziehung === 'mitarbeiter' && !runde && (
        <WennFunktion f="zielkarten">
          <ZielkartenAbschnitt p={p} />
        </WennFunktion>
      )}

      <AppBenutzerVerknuepfung p={p} />

      <WennFunktion f="personenzugang">
        <PersonZugangAbschnitt p={p} />
      </WennFunktion>

      <Sheet offen={bearbeiten} onZu={() => setBearbeiten(false)} titel="Person bearbeiten">
        <PersonFormular
          person={p}
          onSpeichern={async (daten) => {
            await aenderePerson(p.id, daten);
            setBearbeiten(false);
          }}
        />
        <button
          className="knopf text"
          onClick={async () => {
            await aenderePerson(p.id, { aktiv: !p.aktiv });
            setBearbeiten(false);
            if (p.aktiv) void loeschHinweis(p.id, p.name); // nennt die Löschdaten (Datenschutz)
          }}
        >
          {p.aktiv ? 'Als inaktiv markieren (z. B. ausgeschieden)' : 'Wieder aktivieren'}
        </button>
      </Sheet>
    </div>
  );
}
