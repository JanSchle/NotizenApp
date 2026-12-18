// Druckansicht einer Zielkarte (#/zielkarten/<id>/druck), ohne App-Rahmen, A4 quer.
// Inhaltlich wie die Druckansicht der Referenz: Kopf, Summen, Tabelle der Ziele, Nachweise, Verlauf.
// Ohne eingeschalteten Augen-Schalter erscheint nur der Hinweis. Kein Logo, kein Firmenname.

import { useEffect, useState } from 'react';
import { AMPEL_TEXT, ANLASS_TEXT, HERKUNFT_TEXT, istVon, MAX_ZIELE, prozent, STATUS_TEXT } from '../../shared/zielkarten.ts';
import { useZustand } from './store.ts';
import { useFunktion } from './funktionen.tsx';
import { navigiere } from './navigation.ts';
import { AmpelZaehlung, deDatum, FELD_TEXT, GewichtsPruefung, pz, stufeText, wertText, zahlText, ZielkartenAus, ZielkartenVerdeckt, zieltypText } from './Zielkarten.tsx';
import { ladeKarte, type ZielkarteDetail } from './zielkarten-api.ts';
import './zielkarten.css';

function useDruckformat(): void {
  // @page per CSSOM (die strenge CSP erlaubt das, Inline-Styles nicht)
  useEffect(() => {
    const blatt = 'adoptedStyleSheets' in document ? new CSSStyleSheet() : null;
    if (blatt) {
      blatt.replaceSync('@page { size: A4 landscape; margin: 10mm; }');
      document.adoptedStyleSheets = [...document.adoptedStyleSheets, blatt];
    }
    document.documentElement.classList.add('zk-druck-modus');
    return () => {
      if (blatt) document.adoptedStyleSheets = document.adoptedStyleSheets.filter((s) => s !== blatt);
      document.documentElement.classList.remove('zk-druck-modus');
    };
  }, []);
}

export function ZielkarteDruck({ id }: { id: number }) {
  useDruckformat();
  const an = useFunktion('zielkarten');
  const { vertraulichZeigen } = useZustand();
  const [d, setD] = useState<ZielkarteDetail | null>(null);
  const [fehler, setFehler] = useState('');
  useEffect(() => {
    if (!an || !vertraulichZeigen) {
      setD(null);
      return;
    }
    ladeKarte(id)
      .then(setD)
      .catch((err) => setFehler((err as Error).message));
  }, [id, an, vertraulichZeigen]);

  if (!an) return <ZielkartenAus />;
  return (
    <div className="zk-druck">
      <div className="zk-druck-werkzeug">
        <button className="knopf" onClick={() => navigiere(`/zielkarten/${id}`)}>
          Zurück
        </button>
        <span className="hinweis">Querformat A4. Im Druckdialog „Als PDF sichern“ wählen, Kopf- und Fußzeilen des Browsers ausschalten.</span>
        <button className="knopf primaer" onClick={() => window.print()} disabled={!d}>
          Drucken / als PDF sichern
        </button>
      </div>
      {!vertraulichZeigen ? <ZielkartenVerdeckt /> : d ? <DruckInhalt d={d} /> : <p className="hinweis">{fehler || 'Lädt …'}</p>}
    </div>
  );
}

function DruckInhalt({ d }: { d: ZielkarteDetail }) {
  const k = d.karte;
  const ziele = [...d.ziele].sort((a, b) => a.nr - b.nr);
  const ergebnis = (id: number) => d.ergebnis.ziele.find((r) => r.ziel_id === id);
  const nrVon = (zielId: number | null) => (zielId === null ? '' : String(ziele.find((z) => z.id === zielId)?.nr ?? ''));
  const jahr = k.zeitraum_von.slice(0, 4);
  const leer = Array.from({ length: Math.max(0, MAX_ZIELE - ziele.length) }, (_, i) => ziele.length + i + 1);
  // wie in der App: neueste zuerst
  const nachweise = [...d.nachweise].sort((a, b) => b.datum.localeCompare(a.datum) || b.id - a.id);
  const verlauf = [...d.verlauf].sort((a, b) => b.datum.localeCompare(a.datum) || b.id - a.id);

  return (
    <>
      <section className="zk-druck-seite">
        <h1>Zielkarte {jahr}</h1>
        <p className="zk-druck-unter">Zielvereinbarung · vertraulich · Stand per {deDatum(d.stand)}</p>
        <div className="zk-druck-kopf">
          <table className="zk-druck-angaben">
            <tbody>
              <tr>
                <th>Name</th>
                <td>{d.person.name}</td>
              </tr>
              <tr>
                <th>Funktion</th>
                <td>{k.funktion}</td>
              </tr>
              <tr>
                <th>Abteilung</th>
                <td>{k.abteilung}</td>
              </tr>
              <tr>
                <th>Führungskraft</th>
                <td>{k.fuehrungskraft}</td>
              </tr>
              <tr>
                <th>Zeitraum von</th>
                <td>{deDatum(k.zeitraum_von)}</td>
              </tr>
              <tr>
                <th>Zeitraum bis</th>
                <td>{deDatum(k.zeitraum_bis)}</td>
              </tr>
              <tr>
                <th>Stand per</th>
                <td>{deDatum(d.stand)}</td>
              </tr>
              <tr>
                <th>Vereinbart am</th>
                <td>{deDatum(k.vereinbart_am)}</td>
              </tr>
              <tr>
                <th>Status</th>
                <td>
                  {STATUS_TEXT[k.status]}
                  {k.abgeschlossen_am ? ` am ${deDatum(k.abgeschlossen_am)}` : ''}
                </td>
              </tr>
            </tbody>
          </table>
          <table className="zk-druck-angaben">
            <tbody>
              <tr>
                <th>Summe Gewichte</th>
                <td>{pz(d.ergebnis.summe_gewichte)}</td>
              </tr>
              <tr>
                <th>Prüfung</th>
                <td>
                  <GewichtsPruefung summe={d.ergebnis.summe_gewichte} />
                </td>
              </tr>
              <tr>
                <th>Zielerreichung der bisher bewerteten Ziele</th>
                <td>{pz(d.ergebnis.zielerreichung_bewertet)}</td>
              </tr>
              <tr>
                <th>Gesamtzielerreichung (offene Ziele zählen 0 %)</th>
                <td>{pz(d.ergebnis.gesamtzielerreichung)}</td>
              </tr>
              {k.status === 'abgeschlossen' && k.ergebnis_gesamt !== null && (
                <tr>
                  <th>Festgeschrieben beim Abschluss</th>
                  <td>{pz(k.ergebnis_gesamt)}</td>
                </tr>
              )}
              <tr>
                <th>Ampel grün / gelb / rot</th>
                <td>
                  <AmpelZaehlung z={d.ergebnis.ampel_zaehlung} /> ({d.ergebnis.ampel_zaehlung.gruen} / {d.ergebnis.ampel_zaehlung.gelb} / {d.ergebnis.ampel_zaehlung.rot})
                </td>
              </tr>
              <tr>
                <th>Unbestätigte Nachweise</th>
                <td>{d.ergebnis.unbestaetigt}</td>
              </tr>
            </tbody>
          </table>
        </div>

        <h2>Ziele</h2>
        <table className="zk-druck-tabelle zk-druck-ziele">
          {/* feste Spaltenbreiten wie in der Excel-Vorlage (Summe 100 %), damit Texte nicht Buchstabe für Buchstabe umbrechen */}
          <colgroup>
            {[2.5, 5.5, 9.5, 8, 4, 4, 6, 4, 5.5, 5.5, 5.5, 4.5, 3.5, 3.5, 3.5, 5, 4.5, 3.5, 4, 3.5, 4.5].map((w, i) => (
              <col key={i} style={{ width: `${w}%` }} />
            ))}
          </colgroup>
          <thead>
            <tr>
              <th>Nr.</th>
              <th>Bereich</th>
              <th>Ziel</th>
              <th>Messgröße und Nachweis</th>
              <th>Zieltyp</th>
              <th>Zielwert</th>
              <th>Stichtag</th>
              <th>Gewicht</th>
              <th>120 % – übertroffen, wenn …</th>
              <th>100 % – erfüllt, wenn …</th>
              <th>50 % – teilweise, wenn …</th>
              <th>Abnahme durch</th>
              <th className="zk-druck-stand">Ist aus Nachweisen</th>
              <th className="zk-druck-stand">Ist manuell</th>
              <th className="zk-druck-stand">Ist</th>
              <th className="zk-druck-stand">Bewertete Stufe</th>
              <th className="zk-druck-stand">Einschätzung</th>
              <th className="zk-druck-stand">Ziel­erreichung</th>
              <th className="zk-druck-stand">Gewichtet</th>
              <th className="zk-druck-stand">Ampel</th>
              <th className="zk-druck-stand">Kommentar</th>
            </tr>
          </thead>
          <tbody>
            {ziele.map((z) => {
              const e = ergebnis(z.id);
              const menge = z.zieltyp === 'menge';
              const a = e?.ampel ?? null;
              return (
                <tr key={z.id}>
                  <td>{z.nr}</td>
                  <td>{z.bereich}</td>
                  <td>{z.ziel}</td>
                  <td>{z.messgroesse_nachweis}</td>
                  <td>{zieltypText(z.zieltyp)}</td>
                  <td className="zk-rechts">{menge && z.zielwert !== null ? `${zahlText(z.zielwert)} ${z.einheit}`.trim() : ''}</td>
                  <td>{z.stichtag ? deDatum(z.stichtag) : ''}</td>
                  <td className="zk-rechts">{pz(z.gewicht)}</td>
                  <td>{z.stufe_120}</td>
                  <td>{z.stufe_100}</td>
                  <td>{z.stufe_50}</td>
                  <td>{z.abnahme_durch}</td>
                  <td className="zk-rechts">{menge ? zahlText(istVon({ ...z, ist_manuell: null }, d.nachweise)) : ''}</td>
                  <td className="zk-rechts">{z.ist_manuell !== null ? zahlText(z.ist_manuell) : ''}</td>
                  <td className="zk-rechts">{menge ? zahlText(e?.ist) : ''}</td>
                  <td>{z.bewertete_stufe ? stufeText(z.bewertete_stufe) : ''}</td>
                  <td>{z.einschaetzung ? AMPEL_TEXT[z.einschaetzung] : ''}</td>
                  <td className="zk-rechts">{e?.zielerreichung != null ? pz(e.zielerreichung) : ''}</td>
                  <td className="zk-rechts">{e?.gewichtet != null ? prozent(e.gewichtet, 1) : ''}</td>
                  <td className={a ? `zk-druck-ampel-${a}` : ''}>{a ? AMPEL_TEXT[a] : ''}</td>
                  <td>{z.kommentar}</td>
                </tr>
              );
            })}
            {leer.map((n) => (
              <tr key={`leer-${n}`} className="zk-druck-leer">
                <td>{n}</td>
                {Array.from({ length: 20 }, (_, i) => (
                  <td key={i} />
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </section>

      <section className="zk-druck-seite zk-druck-neue-seite">
        <h2>Nachweise</h2>
        <p className="zk-druck-unter">In die Zielkarte fließen nur bestätigte Nachweise. KI-Vorschläge gelten bis zur Bestätigung als ungeprüft.</p>
        {nachweise.length ? (
          <table className="zk-druck-tabelle">
            <thead>
              <tr>
                <th>Datum</th>
                <th>Ziel-Nr.</th>
                <th>Art</th>
                <th>Titel / Beschreibung</th>
                <th>Link / Fundstelle</th>
                <th>Wert</th>
                <th>Erfasst von</th>
                <th>Herkunft</th>
                <th>Bestätigt</th>
                <th>Bestätigt von / am</th>
              </tr>
            </thead>
            <tbody>
              {nachweise.map((n) => (
                <tr key={n.id} className={n.herkunft === 'ki_vorschlag' ? 'zk-druck-ki' : ''}>
                  <td>{deDatum(n.datum)}</td>
                  <td>{nrVon(n.ziel_id)}</td>
                  <td>{n.art}</td>
                  <td>{n.titel}</td>
                  <td className="zk-druck-umbruch">{n.fundstelle}</td>
                  <td className="zk-rechts">{zahlText(n.wert)}</td>
                  <td>{n.erfasst_von}</td>
                  <td>{HERKUNFT_TEXT[n.herkunft]}</td>
                  <td>{n.bestaetigt === true ? 'ja' : n.bestaetigt === false ? `nein${n.ablehnungsgrund ? `: ${n.ablehnungsgrund}` : ''}` : 'offen'}</td>
                  <td>
                    {n.bestaetigt_von ?? ''}
                    {n.bestaetigt_am ? ` ${deDatum(n.bestaetigt_am.slice(0, 10))}` : ''}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        ) : (
          <p>Keine Nachweise.</p>
        )}

        <h2>Verlauf</h2>
        <p className="zk-druck-unter">Gespräche, Zwischenstände und Zielanpassungen.</p>
        {verlauf.length ? (
          <table className="zk-druck-tabelle">
            <thead>
              <tr>
                <th>Datum</th>
                <th>Anlass</th>
                <th>Ziel-Nr. (leer = alle)</th>
                <th>Stand / Einschätzung</th>
                <th>Vereinbarte Maßnahme</th>
                <th>Wer</th>
                <th>Bis</th>
                <th>Herkunft</th>
              </tr>
            </thead>
            <tbody>
              {verlauf.map((v) => (
                <tr key={v.id} className={v.herkunft === 'ki_vorschlag' ? 'zk-druck-ki' : ''}>
                  <td>{deDatum(v.datum)}</td>
                  <td>{ANLASS_TEXT[v.anlass]}</td>
                  <td>{nrVon(v.ziel_id)}</td>
                  <td>
                    {v.stand}
                    {v.aenderung?.map((a, i) => (
                      <div key={i}>
                        {FELD_TEXT[a.feld] ?? a.feld}: {wertText(a.feld, a.alt)} → {wertText(a.feld, a.neu)}
                        {a.grund ? `. Grund: ${a.grund}` : ''}
                      </div>
                    ))}
                  </td>
                  <td>{v.massnahme}</td>
                  <td>{v.wer}</td>
                  <td>{v.bis ? deDatum(v.bis) : ''}</td>
                  <td>{HERKUNFT_TEXT[v.herkunft]}</td>
                </tr>
              ))}
            </tbody>
          </table>
        ) : (
          <p>Keine Einträge.</p>
        )}
      </section>
    </>
  );
}
