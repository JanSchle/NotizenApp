// Verwaltung → Datenschutz: Löschfristen einstellen, Vorschau (nur Anzahlen). Siehe KONZEPT.md Abschnitt 21.4.

import { useEffect, useState } from 'react';
import { melde } from './store.ts';
import { Abschnitt } from './ui.tsx';
import { fristText } from './MeineDaten.tsx';
import './datenschutz.css';

type AdminApi = <T>(methode: string, pfad: string, body?: unknown) => Promise<T>;
type LoeschArt = 'aufgabe' | 'gespraech' | 'entscheidung' | 'zielkarte' | 'personalakte';
type Fristen = Record<LoeschArt, number | null>;

interface Antwort {
  fristen: Fristen;
  standard: Fristen;
  grenzen: { min: number; max: number };
  namen: Record<LoeschArt, string>;
  basis: Record<LoeschArt, string>;
  protokoll_tage: number;
  vorwarnung_tage: number;
  vorschau: { eintraege: number; konten: number; je_art: Record<LoeschArt, number> };
}

const ARTEN: LoeschArt[] = ['aufgabe', 'gespraech', 'entscheidung', 'zielkarte', 'personalakte'];

export function AdminDatenschutz({ admin }: { admin: AdminApi }) {
  const [d, setD] = useState<Antwort | null>(null);
  const [entwurf, setEntwurf] = useState<Fristen | null>(null);
  const [speichert, setSpeichert] = useState(false);
  const uebernehmen = (a: Antwort) => {
    setD(a);
    setEntwurf(a.fristen);
  };
  useEffect(() => {
    admin<Antwort>('GET', '/api/admin/datenschutz')
      .then(uebernehmen)
      .catch((err) => melde((err as Error).message, 'fehler'));
  }, []);
  if (!d || !entwurf) return <div aria-busy="true" />;

  const { min, max } = d.grenzen;
  const gueltig = ARTEN.every((a) => entwurf[a] === null || (Number.isInteger(entwurf[a]) && entwurf[a]! >= min && entwurf[a]! <= max));
  const geaendert = ARTEN.some((a) => entwurf[a] !== d.fristen[a]);
  const setze = (a: LoeschArt, v: number | null) => setEntwurf({ ...entwurf, [a]: v });

  const speichern = async () => {
    setSpeichert(true);
    try {
      const teil = Object.fromEntries(ARTEN.filter((a) => entwurf[a] !== d.fristen[a]).map((a) => [a, entwurf[a]]));
      uebernehmen(await admin<Antwort>('PUT', '/api/admin/datenschutz', { fristen: teil }));
      melde('Löschfristen gespeichert');
    } catch (err) {
      melde((err as Error).message, 'fehler');
    } finally {
      setSpeichert(false);
    }
  };

  const v = d.vorschau;
  return (
    <>
      <Abschnitt
        titel="Löschfristen"
        hinweis={
          <>
            Gilt für alle Konten. Ein täglicher Lauf löscht, was die Frist überschritten hat; {d.vorwarnung_tage} Tage vorher sieht jede Person auf „Heute“ unter
            „Wird gelöscht“, was betroffen ist (mit Mail, wenn ihre Erinnerung eingeschaltet ist), und kann Einzelnes mit Grund um ein Jahr aufschieben.
          </>
        }
      >
        <table className="ds-tabelle">
          <thead>
            <tr>
              <th>Daten</th>
              <th>Frist</th>
              <th>Vorschlag</th>
            </tr>
          </thead>
          <tbody>
            {ARTEN.map((a) => {
              const nie = entwurf[a] === null;
              return (
                <tr key={a}>
                  <td>
                    <b>{d.namen[a]}</b>
                    <br />
                    <span className="leise klein-text">{d.basis[a]}</span>
                  </td>
                  <td>
                    <div className="ds-frist-eingabe">
                      <label className="schalter">
                        <input type="checkbox" checked={nie} onChange={(e) => setze(a, e.target.checked ? null : (d.standard[a] ?? 24))} />
                        <span>nie löschen</span>
                      </label>
                      {!nie && (
                        <>
                          <input
                            type="number"
                            aria-label={`${d.namen[a]}: Monate`}
                            min={min}
                            max={max}
                            step={1}
                            value={entwurf[a] ?? ''}
                            onChange={(e) => setze(a, e.target.value === '' ? NaN : Number(e.target.value))}
                          />
                          <span className="leise">Monate{entwurf[a] && entwurf[a]! % 12 === 0 ? ` (${fristText(entwurf[a])})` : ''}</span>
                        </>
                      )}
                    </div>
                  </td>
                  <td className="leise">{fristText(d.standard[a])}</td>
                </tr>
              );
            })}
            <tr>
              <td>
                <b>Sicherheitsprotokoll</b>
                <br />
                <span className="leise klein-text">einstellbar unter Einstellungen → Aufbewahrung Protokoll</span>
              </td>
              <td>{d.protokoll_tage} Tage</td>
              <td className="leise">180 Tage</td>
            </tr>
          </tbody>
        </table>
        {!gueltig && <p className="fehlertext">Fristen: ganze Monate zwischen {min} und {max} oder „nie löschen“.</p>}
        <div className="knopf-gruppe umbruch" style={{ marginTop: 12 }}>
          <button className="knopf primaer" disabled={!geaendert || !gueltig || speichert} onClick={() => void speichern()}>
            Speichern
          </button>
          {geaendert && (
            <button className="knopf text" onClick={() => setEntwurf(d.fristen)}>
              Verwerfen
            </button>
          )}
        </div>
        <p className="hinweis warnung" style={{ marginTop: 12 }}>
          Die Vorschläge sind keine Rechtsberatung. Stimme die Fristen mit dem Datenschutzbeauftragten und dem Betriebsrat ab. Kürzere Fristen wirken beim nächsten
          täglichen Lauf; Betroffene sehen fällige Einträge dann ohne 30 Tage Vorlauf.
        </p>
      </Abschnitt>

      <Abschnitt titel={`In den nächsten ${d.vorwarnung_tage} Tagen fällig`} hinweis="Nur Anzahlen über alle Konten, keine Inhalte. Stand der gespeicherten Fristen.">
        <div className="ds-zahlen">
          <div className="ds-zahl">
            <b>{v.eintraege}</b>
            {v.eintraege === 1 ? 'Eintrag' : 'Einträge'}
          </div>
          <div className="ds-zahl">
            <b>{v.konten}</b>
            {v.konten === 1 ? 'Konto' : 'Konten'}
          </div>
        </div>
        {v.eintraege > 0 && (
          <p className="leise">
            {ARTEN.filter((a) => v.je_art[a])
              .map((a) => `${d.namen[a]}: ${v.je_art[a]}`)
              .join(' · ')}
          </p>
        )}
      </Abschnitt>

      <Abschnitt titel="Konten und Sicherungen">
        <p className="hinweis">
          Jede Person kann unter Konto → Meine Daten eine Datenauskunft (Zip, entschlüsselt) herunterladen und ihr Konto selbst löschen (Passwort, Code aus der
          Authenticator-App, Benutzername). Die Admins bekommen dann eine Mail ohne Inhalte. Der letzte aktive Admin kann sich nicht selbst löschen. Die täglichen
          Server-Sicherungen bleiben 14 Tage; Gelöschtes ist danach auch dort weg.
        </p>
      </Abschnitt>
    </>
  );
}
