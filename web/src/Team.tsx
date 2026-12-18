// Team-Übersicht (#/team): je Person, was delegiert ist, wie lange es liegt und was überfällig ist.
// Zahlen kommen vom Server (GET /api/team, rechnet über alle Aufgaben inkl. älterem Erledigten).
// Bis die Antwort da ist oder offline rechnet die Seite dieselbe Funktion über die geladenen Aufgaben;
// „erledigt“ und Durchlaufzeit sind dann nur so vollständig wie der Puffer (rund 21 Tage).
// Außerdem: kompakter Team-Stand im Gesprächsmodus (Runde: Tabelle der Mitglieder, Person: eine Zeile).

import { useEffect, useMemo, useState } from 'react';
import type { Person } from '../../shared/types.ts';
import { heute } from '../../shared/dates.ts';
import { teamUebersicht, type TeamAlter, type TeamPerson, type TeamUebersicht } from '../../shared/team.ts';
import { api, useZustand } from './store.ts';
import { sortiere } from './logik.ts';
import { Liste } from './Aufgaben.tsx';
import { AmpelPunkt } from './Vorhaben.tsx';
import { PersonNachhaken } from './Nachhaken.tsx';
import { useFunktion } from './funktionen.tsx';
import { Abschnitt, Icon, Leer } from './ui.tsx';
import { navigiere } from './navigation.ts';
import './team.css';

// ---------- Daten ----------

/** Team-Übersicht: sofort aus den geladenen Aufgaben, danach (und nach jeder Änderung) vom Server. */
function useTeam(): { team: TeamUebersicht; vollstaendig: boolean } {
  const { aufgaben, personen } = useZustand();
  const lokal = useMemo(() => teamUebersicht(aufgaben, personen, heute()), [aufgaben, personen]);
  const [server, setServer] = useState<TeamUebersicht | null>(null);
  useEffect(() => {
    let aktiv = true;
    // kurz warten, damit mehrere Änderungen hintereinander nur eine Abfrage auslösen
    const t = setTimeout(() => {
      api<TeamUebersicht>('GET', '/api/team').then(
        (d) => aktiv && setServer(d),
        () => aktiv && setServer(null),
      );
    }, 300);
    return () => {
      aktiv = false;
      clearTimeout(t);
    };
  }, [aufgaben, personen]);
  return server ? { team: server, vollstaendig: true } : { team: lokal, vollstaendig: false };
}

const zahl = (n: number) => n.toLocaleString('de-DE', { maximumFractionDigits: 1 });
const tageText = (n: number | null) => (n === null ? '–' : `${zahl(n)} ${n === 1 ? 'Tag' : 'Tage'}`);

const ALTER: { key: keyof TeamAlter; text: string }[] = [
  { key: 'bis7', text: 'bis 7 Tage' },
  { key: 'bis14', text: '8–14 Tage' },
  { key: 'bis30', text: '15–30 Tage' },
  { key: 'ueber30', text: 'über 30 Tage' },
];

// ---------- Bausteine ----------

/** Balken der offenen Delegationen nach Liegezeit. */
function AltersBalken({ alter, offen }: { alter: TeamAlter; offen: number }) {
  if (!offen) return null;
  const text = ALTER.filter((s) => alter[s.key]).map((s) => `${alter[s.key]} ${s.text}`).join(', ');
  return (
    <div className="team-balken" role="img" aria-label={`Liegezeit: ${text}`} title={`Liegezeit: ${text}`}>
      {ALTER.map((s) =>
        alter[s.key] ? <span key={s.key} className={`team-balken-${s.key}`} style={{ flexGrow: alter[s.key] }} /> : null,
      )}
    </div>
  );
}

function Kennzahl({ wert, text, warn, titel }: { wert: string | number; text: string; warn?: boolean; titel?: string }) {
  return (
    <span className={`team-zahl ${warn ? 'team-zahl-warn' : ''}`} title={titel}>
      <b>{wert}</b>
      <span>{text}</span>
    </span>
  );
}

function TeamKarte({ t, person }: { t: TeamPerson; person: Person | undefined }) {
  const { aufgaben } = useZustand();
  const nachhakenAn = useFunktion('nachhaken');
  const [offen, setOffen] = useState(false);
  const liste = useMemo(
    () => (offen ? sortiere(aufgaben.filter((a) => a.status === 'wartet' && a.wartet_auf_id === t.person_id)) : []),
    [offen, aufgaben, t.person_id],
  );
  return (
    <li className={`team-karte team-karte-${t.ampel}`}>
      <div className="team-kopf">
        <AmpelPunkt ampel={t.ampel} gross />
        <div className="team-name">
          <b>{t.name}</b>
          {t.bereich && <span className="leise"> · {t.bereich}</span>}
          {!t.mitarbeiter && <span className="chip chip-leise">{BEZIEHUNG_KURZ[t.beziehung] ?? t.beziehung}</span>}
        </div>
      </div>
      {t.gruende.length > 0 && <p className="team-gruende">{t.gruende.join(' · ')}</p>}
      <div className="team-zahlen">
        <Kennzahl wert={t.offen} text="offen delegiert" />
        <Kennzahl wert={t.ueberfaellig} text="überfällig" warn={t.ueberfaellig > 0} />
        <Kennzahl wert={t.nachhaken_faellig} text="Nachhaken fällig" warn={t.nachhaken_faellig > 0} />
        <Kennzahl wert={tageText(t.aelteste_tage)} text="älteste" titel={t.median_tage !== null ? `Median ${tageText(t.median_tage)}` : undefined} />
        <Kennzahl
          wert={tageText(t.durchlauf_median)}
          text="Durchlauf (Median)"
          titel={t.durchlauf_n ? `über ${t.durchlauf_n} erledigte Delegationen der letzten 90 Tage` : 'keine erledigten Delegationen in den letzten 90 Tagen'}
        />
        <Kennzahl wert={t.erledigt_30} text="erledigt in 30 Tagen" />
        {t.themen > 0 && <Kennzahl wert={t.themen} text={t.themen === 1 ? 'offenes Thema' : 'offene Themen'} />}
      </div>
      <AltersBalken alter={t.alter} offen={t.offen} />
      <div className="knopf-gruppe umbruch team-knoepfe">
        {t.offen > 0 && (
          <button className="knopf text" aria-expanded={offen} onClick={() => setOffen((x) => !x)}>
            <Icon name={offen ? 'hoch' : 'runter'} gross={14} /> {offen ? 'Aufgaben ausblenden' : `Aufgaben zeigen (${t.offen})`}
          </button>
        )}
        <button className="knopf" onClick={() => navigiere(`/personen/${t.person_id}`)} title="Personenseite mit Agenda">
          <Icon name="personen" gross={16} /> Agenda
        </button>
        {nachhakenAn && person && <PersonNachhaken p={person} />}
      </div>
      {offen && liste.length > 0 && <Liste aufgaben={liste} />}
    </li>
  );
}

const BEZIEHUNG_KURZ: Record<string, string> = { chef: 'Chef', kollege: 'Kollege', kunde: 'Kunde', privat: 'Privat', sonstige: 'Sonstige' };

const FILTER_KEY = 'team:filter';

// ---------- Seite ----------

export function TeamSeite() {
  const { personen } = useZustand();
  const { team, vollstaendig } = useTeam();
  const [filter, setFilter] = useState<'mitarbeiter' | 'alle'>(() => (localStorage.getItem(FILTER_KEY) === 'alle' ? 'alle' : 'mitarbeiter'));
  const waehle = (f: 'mitarbeiter' | 'alle') => {
    setFilter(f);
    try {
      localStorage.setItem(FILTER_KEY, f);
    } catch {
      /* privater Modus: nur für diese Sitzung */
    }
  };
  const liste = filter === 'alle' ? team.personen : team.personen.filter((p) => p.mitarbeiter);
  const summe = (f: (p: TeamPerson) => number) => liste.reduce((s, p) => s + f(p), 0);
  const offen = summe((p) => p.offen);
  const ueber = summe((p) => p.ueberfaellig);
  const nachhaken = summe((p) => p.nachhaken_faellig);
  const rot = liste.filter((p) => p.ampel === 'rot').length;

  return (
    <div className="ansicht team">
      <header className="ansicht-kopf">
        <div>
          <h1>Team</h1>
          <p className="leise">Was bei wem liegt, wie lange schon und was überfällig ist.</p>
        </div>
        <div className="segmente" role="group" aria-label="Personen">
          <button className={`segment ${filter === 'mitarbeiter' ? 'an' : ''}`} aria-pressed={filter === 'mitarbeiter'} onClick={() => waehle('mitarbeiter')}>
            Nur Mitarbeiter
          </button>
          <button className={`segment ${filter === 'alle' ? 'an' : ''}`} aria-pressed={filter === 'alle'} onClick={() => waehle('alle')}>
            Alle
          </button>
        </div>
      </header>

      <div className="kacheln team-kacheln">
        <div className="kachel">
          <b>{offen}</b>
          <span>offen delegiert</span>
        </div>
        <div className={`kachel ${ueber ? 'kachel-warn' : ''}`}>
          <b>{ueber}</b>
          <span>überfällig</span>
        </div>
        <div className={`kachel ${nachhaken ? 'kachel-warn' : ''}`}>
          <b>{nachhaken}</b>
          <span>Nachhaken fällig</span>
        </div>
        <div className="kachel">
          <b>{rot}</b>
          <span>{rot === 1 ? 'Person auf Rot' : 'Personen auf Rot'}</span>
        </div>
      </div>

      {!vollstaendig && <p className="hinweis">Offline oder lädt: „erledigt“ und Durchlaufzeit nur aus den geladenen Aufgaben.</p>}

      {liste.length === 0 ? (
        <Leer>
          {filter === 'mitarbeiter' && team.personen.length
            ? 'Keine Mitarbeiter angelegt. Unter „Alle“ stehen die übrigen Personen mit Delegationen.'
            : 'Noch nichts delegiert. Mit >Name in der Schnellerfassung delegierst du eine Aufgabe; Mitarbeiter legst du unter „Personen“ an.'}
        </Leer>
      ) : (
        <ul className="team-karten">
          {liste.map((t) => (
            <TeamKarte key={t.person_id} t={t} person={personen.find((p) => p.id === t.person_id)} />
          ))}
        </ul>
      )}
      <p className="leise team-legende">
        Ampel: rot ab 2 überfälligen Aufgaben oder wenn die älteste Delegation über 30 Tage liegt; gelb bei 1 überfälligen, fälligem Nachhaken oder
        über 14 Tagen. Durchlauf: Median von der Delegation bis erledigt in den letzten 90 Tagen.
      </p>
    </div>
  );
}

// ---------- Gesprächsmodus ----------

/** Kompakter Team-Stand für den Gesprächsmodus einer Runde (Weekly). Nichts, wenn keine Daten. */
export function GespraechTeam({ personId }: { personId: number }) {
  const { personen } = useZustand();
  const { team } = useTeam();
  const p = personen.find((x) => x.id === personId);
  if (!p) return null;
  const nachId = new Map(team.personen.map((x) => [x.person_id, x]));

  if (p.mitglieder?.length) {
    const zeilen = p.mitglieder.map((id) => nachId.get(id)).filter((x): x is TeamPerson => !!x);
    if (!zeilen.some((x) => x.offen || x.erledigt_30)) return null;
    return (
      <Abschnitt titel="Team" anzahl={zeilen.reduce((s, x) => s + x.offen, 0)}>
        <table className="team-tabelle">
          <thead>
            <tr>
              <th scope="col">Person</th>
              <th scope="col">Offen</th>
              <th scope="col">Überfällig</th>
              <th scope="col">Älteste</th>
            </tr>
          </thead>
          <tbody>
            {zeilen.map((x) => (
              <tr key={x.person_id} title={x.gruende.join(' · ') || undefined}>
                <th scope="row">
                  <button className="team-link" onClick={() => navigiere(`/personen/${x.person_id}`)}>
                    <AmpelPunkt ampel={x.ampel} /> {x.name}
                  </button>
                </th>
                <td>{x.offen}</td>
                <td className={x.ueberfaellig ? 'team-warn' : ''}>{x.ueberfaellig}</td>
                <td>{x.aelteste_tage === null ? '–' : `${x.aelteste_tage} T`}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </Abschnitt>
    );
  }

  const x = nachId.get(personId);
  if (!x || !x.offen) return null;
  const teile = [
    `${x.offen} delegiert offen`,
    ...(x.ueberfaellig ? [`${x.ueberfaellig} überfällig`] : []),
    ...(x.nachhaken_faellig ? [`${x.nachhaken_faellig} Nachhaken fällig`] : []),
    `älteste ${tageText(x.aelteste_tage)}`,
    ...(x.durchlauf_median !== null ? [`Durchlauf ${tageText(x.durchlauf_median)}`] : []),
  ];
  return (
    <p className="team-einzeiler">
      <AmpelPunkt ampel={x.ampel} /> {teile.join(' · ')}
    </p>
  );
}
