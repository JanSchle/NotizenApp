// Kurzschrift-Karte DIN A6 (Vorder- und Rückseite), erzeugt aus den Rollen und Personen des Benutzers.
// Maße in pt: 105 × 148 mm = 297.64 × 419.53 pt. Gedruckt wird ohne App-Rahmen, eine Karte pro Blatt.

import { useEffect } from 'react';
import type { Beziehung, Person, RollenDef } from '../../shared/types.ts';
import { useZustand } from './store.ts';
import { textFarbe } from './ui.tsx';
import { useFunktion } from './funktionen.tsx';

/** Kürzeste sichere Schreibweise für die Kurzschrift: Kürzel, sonst Vorname. */
function kurzform(p: Person): string {
  return p.kuerzel.trim() || p.name.trim().split(/\s+/)[0];
}

const MAX_NAMEN = 18; // drei Spalten à 6 Zeilen, passt auf die Vorderseite

function rolleFuer(rollen: RollenDef[], b: Beziehung): RollenDef | undefined {
  return rollen.find((r) => r.beziehung.includes(b));
}

function useDruckformat(): void {
  // @page per CSSOM, damit nur diese Ansicht auf A6 druckt (die strenge CSP erlaubt das, Inline-Styles nicht)
  useEffect(() => {
    if (!('adoptedStyleSheets' in document)) return;
    const blatt = new CSSStyleSheet();
    blatt.replaceSync('@page { size: 105mm 148mm; margin: 0; }');
    document.adoptedStyleSheets = [...document.adoptedStyleSheets, blatt];
    document.documentElement.classList.add('karte-modus');
    return () => {
      document.adoptedStyleSheets = document.adoptedStyleSheets.filter((s) => s !== blatt);
      document.documentElement.classList.remove('karte-modus');
    };
  }, []);
}

export function Karte() {
  useDruckformat();
  const z = useZustand();
  const wiederholungAn = useFunktion('wiederholung');
  const rollen = z.rollen;
  const personen = z.personen.filter((p) => p.aktiv);
  const reihenfolge = new Map(rollen.map((r, i) => [r.code, i]));
  const rolleVon = (p: Person) => rolleFuer(rollen, p.beziehung);
  const sortiert = [...personen].sort(
    (a, b) =>
      (reihenfolge.get(rolleVon(a)?.code ?? '') ?? 99) - (reihenfolge.get(rolleVon(b)?.code ?? '') ?? 99) ||
      a.name.localeCompare(b.name, 'de'),
  );

  const mitarbeiter = personen.find((p) => p.beziehung === 'mitarbeiter');
  const chef = personen.find((p) => p.beziehung === 'chef');
  const rolleChef = rolleFuer(rollen, 'chef');
  const rolleTeam = rolleFuer(rollen, 'mitarbeiter');
  const rolleBeispiel = rollen.find((r) => r.beziehung.length === 0) ?? rollen[0];
  const team = mitarbeiter ? kurzform(mitarbeiter) : 'Max';
  const fuehrung = chef ? kurzform(chef) : 'Chef';
  const zweiSpalten = rollen.length > 1;

  return (
    <div className="karte-buehne">
      <div className="karte-werkzeug">
        <a className="knopf" href="#/konto">
          Zurück
        </a>
        <span className="hinweis">
          Aus deinen Rollen und Personen erzeugt. Drucken: Papier A6, oder A4 mit „Seiten pro Blatt: 4“, Ränder aus.
        </span>
        <button className="knopf knopf-primaer" onClick={() => window.print()}>
          Drucken
        </button>
      </div>

      {/* ============ VORDERSEITE ============ */}
      <section className="karte-seite">
        <div className="karte-kopf">
          <h1>Kurzschrift</h1>
          <p>Eine Zeile = eine Aufgabe · gilt im Notizbuch und in der App</p>
        </div>
        <div className="karte-inhalt">
          <div className="karte-beispiel">
            {rolleBeispiel?.code ?? ''} Firewall-Review Kunde X !! bis fr #audit
            <br />
            &gt;{team} Playbook prüfen +3 <span>delegiert, nachhaken in 3 Tagen</span>
            <br />+{fuehrung} Budget 2027 <span>Thema für {chef ? 'den Jour fixe' : 'das nächste Gespräch'}</span>
          </div>

          <div>
            <h2>Rolle · erstes Zeichen der Zeile</h2>
            <div className={zweiSpalten ? 'karte-rollen' : ''}>
              {rollen.map((r) => (
                <div className="karte-rolle" key={r.code}>
                  <b style={{ background: r.farbe, color: textFarbe(r.farbe) }}>{r.code}</b> {r.kurz || r.name}
                </div>
              ))}
              <div className="karte-hinweis">fehlt sie: Rolle aus der Person</div>
            </div>
          </div>

          <div>
            <h2>Personen</h2>
            <table>
              <tbody>
                <tr>
                  <td className="z">&gt;Name  →Name</td>
                  <td>delegiert, nachhaken am Datum, sonst nach der Frist der Person (Standard 3 Werktage)</td>
                </tr>
                <tr>
                  <td className="z">+Name</td>
                  <td>Thema fürs 1:1 bzw. den Jour fixe · mehrfach</td>
                </tr>
                <tr>
                  <td className="z">@Name</td>
                  <td>betrifft die Person · mehrfach: @Max @Martina</td>
                </tr>
              </tbody>
            </table>
          </div>

          <div>
            <h2>Wichtigkeit</h2>
            <table>
              <tbody>
                <tr>
                  <td className="z">!   !!</td>
                  <td>hoch · sehr hoch</td>
                </tr>
                <tr>
                  <td className="z">
                    <span className="karte-stern">*</span>
                  </td>
                  <td>Top 3 für heute</td>
                </tr>
                <tr>
                  <td className="z">#wort</td>
                  <td>Schlagwort, z. B. #audit #budget</td>
                </tr>
              </tbody>
            </table>
          </div>

          <div>
            <h2>Termin · optional mit „bis“</h2>
            <table>
              <tbody>
                <tr>
                  <td className="z">heute  mo … so</td>
                  <td>auch morgen, übermorgen · nächster Wochentag</td>
                </tr>
                <tr>
                  <td className="z">15.1.   +3   +2w</td>
                  <td>Datum · in 3 Tagen · in 2 Wochen</td>
                </tr>
                <tr>
                  <td className="z">kw3</td>
                  <td>Freitag der Kalenderwoche 3</td>
                </tr>
                <tr>
                  <td className="z">bis jf   bis weekly</td>
                  <td>nächster Regeltermin mit der Person bzw. der Runde (nur mit „bis“)</td>
                </tr>
                {wiederholungAn && (
                  <tr>
                    <td className="z">%w  %m  %fr</td>
                    <td>wiederkehrend: wöchentlich · monatlich · jeden Freitag (auch %2w %q %j %wt)</td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
          <div>
            <h2>Namen · Kürzel reicht</h2>
            {sortiert.length ? (
              <div className="karte-namen">
                {sortiert.slice(0, MAX_NAMEN).map((p) => {
                  const r = rolleVon(p);
                  return (
                    <div key={p.id}>
                      <b className="z" style={r ? { color: r.farbe } : undefined}>
                        {kurzform(p)}
                      </b>{' '}
                      {p.name}
                    </div>
                  );
                })}
                {sortiert.length > MAX_NAMEN && <div className="karte-hinweis">+{sortiert.length - MAX_NAMEN} weitere in der App</div>}
              </div>
            ) : (
              <div className="karte-hinweis">Noch keine Personen angelegt.</div>
            )}
          </div>
        </div>
        <div className="karte-fuss">Notizen-App · {location.host}</div>
      </section>

      {/* ============ RÜCKSEITE ============ */}
      <section className="karte-seite">
        <div className="karte-kopf">
          <h1>Notizbuch-Seite</h1>
          <p>So erkennt der Scan deine Seite am zuverlässigsten</p>
        </div>
        <div className="karte-inhalt">
          <div className="karte-notiz">
            <div className="titel">12.12. · {chef ? `Jour fixe ${chef.name.split(/\s+/)[0]}` : 'Jour fixe'}</div>
            <div>
              <span className="marke">☐</span>Budget 2027 Entwurf bis fr !
            </div>
            <div className="unter">↳ Zahlen aus Q3 übernehmen</div>
            <div>
              <span className="marke">→</span>
              {team} Lagebild kw51
            </div>
            <div>
              <span className="marke">☒</span>
              <span className="durch">Freigabe Angebot</span>
            </div>
            <div>
              <span className="marke">Re</span>Awareness: Termin steht
            </div>
            <div>
              <span className="marke">?</span>Rufbereitschaft Feiertage
            </div>
            <div>
              <span className="marke" />
              Kunde Y wechselt den Ansprechpartner
            </div>
          </div>

          <div>
            <h2>Kopfzeile</h2>
            <table>
              <tbody>
                <tr>
                  <td className="z">Datum · Termin</td>
                  <td>
                    z. B. „12.12. · 1:1 {team}“. Ohne Rollenzeichen gilt die Rolle des Termins
                    {(rolleChef || rolleTeam) && (
                      <>
                        {' ('}
                        {[rolleChef && `Jour fixe → ${rolleChef.code}`, rolleTeam && `1:1 → ${rolleTeam.code}`].filter(Boolean).join(', ')}
                        {')'}
                      </>
                    )}
                    , „morgen“ zählt ab diesem Datum. Querstrich: neuer Termin.
                  </td>
                </tr>
              </tbody>
            </table>
          </div>

          <div>
            <h2>Am Zeilenanfang</h2>
            <table>
              <tbody>
                <tr>
                  <td className="z">
                    <span className="gross">☐</span>  –
                  </td>
                  <td>Aufgabe</td>
                </tr>
                <tr>
                  <td className="z">
                    <span className="gross">☒</span>  ✓  <s>Text</s>
                  </td>
                  <td>erledigt, auch nachträglich angekreuzt oder durchgestrichen</td>
                </tr>
                <tr>
                  <td className="z">→Name</td>
                  <td>delegiert, wie &gt;Name</td>
                </tr>
                <tr>
                  <td className="z">– Name</td>
                  <td>am Zeilenende: betrifft die Person</td>
                </tr>
                <tr>
                  <td className="z">Re Stichwort:</td>
                  <td>Nachtrag zu einer bestehenden Aufgabe, kommt in deren Verlauf</td>
                </tr>
                <tr>
                  <td className="z">?</td>
                  <td>offene Frage, wird Aufgabe „klären“</td>
                </tr>
                <tr>
                  <td className="z">↳</td>
                  <td>Unterpunkt, wird Unteraufgabe der Zeile darüber</td>
                </tr>
                <tr>
                  <td className="z">ohne Zeichen</td>
                  <td>Notiz, wird keine Aufgabe</td>
                </tr>
              </tbody>
            </table>
          </div>

        </div>
        <div className="karte-fuss">Seite flach und hell, ganz im Bild, ein Foto pro Seite. Kritzeleien am Rand ignoriert der Scan.</div>
      </section>
    </div>
  );
}
