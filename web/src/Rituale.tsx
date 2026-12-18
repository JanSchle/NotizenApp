// Geführte Abläufe: Tagesabschluss (abends) und Wochenrückblick (freitags).

import { useEffect, useState } from 'react';
import type { Rolle } from '../../shared/types.ts';
import { ausIso, datumText, heute, isoTag, plusTage, wochenStart } from '../../shared/dates.ts';
import './wochenplanung.css';
import { leseEinstellung, melde, schreibeEinstellung, sicherungStatus, useZustand } from './store.ts';
import { MAX_ZIEL_FOKUS, ZIEL_FOKUS_KEY, mitZielFokus, zielFokus } from '../../shared/liegengeblieben.ts';
import { WennFunktion } from './funktionen.tsx';
import { betrifftPerson, blockierteNachHinten, istAktiv, naechsterWerktag, seitTagen, sortiere, sortiereNachhaken, wochenSchluessel } from './logik.ts';
import { FokusStern, Liste } from './Aufgaben.tsx';
import { NachhakenKnoepfe } from './Ansichten.tsx';
import { Erfassung } from './Erfassung.tsx';
import { ScanPruefen, ScanSchnell } from './Scan.tsx';
import { Abschnitt, Icon, Leer, rolleKurz, rollenCodes, rolleStil } from './ui.tsx';

// ---------- Tagesabschluss ----------

export function Tagesabschluss({ onFertig }: { onFertig: () => void }) {
  const { aufgaben } = useZustand();
  const [schritt, setSchritt] = useState(0);
  const [pruefen, setPruefen] = useState<number | null>(null);
  const t = heute();
  const morgen = naechsterWerktag(t);
  const neueHeute = sortiere(aufgaben.filter((a) => istAktiv(a) && a.created_at && isoTag(new Date(a.created_at)) === t));
  const nachhaken = sortiereNachhaken(aufgaben.filter((a) => a.status === 'wartet' && a.nachhaken && a.nachhaken <= t));
  const kandidaten = blockierteNachHinten(sortiere(aufgaben.filter((a) => a.status === 'offen')), aufgaben);
  const topMorgen = aufgaben.filter((a) => a.fokus === morgen && istAktiv(a)).length;

  const schritte = [
    {
      titel: 'Notizbuch übertragen',
      inhalt:
        pruefen !== null ? (
          <ScanPruefen id={pruefen} onFertig={() => setPruefen(null)} />
        ) : (
          <>
            <p className="hinweis">Fotografiere die Seiten des Tages. Claude liest sie auf deinem Rechner (Leser-Dienst oder in Claude Code /aufgaben:scan); sobald „zum Prüfen“ erscheint, hier prüfen und übernehmen.</p>
            <ScanSchnell onPruefen={setPruefen} />
            <p className="hinweis">Oder einzelne Aufgaben per Kurzschrift eintragen:</p>
            <Erfassung />
          </>
        ),
    },
    {
      titel: 'Heute Erfasstes prüfen',
      inhalt: (
        <>
          <p className="hinweis">Hat jede Aufgabe die richtige Rolle, ggf. Person und Fälligkeit? Antippen zum Ändern.</p>
          {neueHeute.length ? <Liste aufgaben={neueHeute} /> : <Leer>Heute nichts Neues erfasst.</Leer>}
        </>
      ),
    },
    {
      titel: 'Nachhaken',
      inhalt: (
        <>
          <p className="hinweis">Kurz per Teams oder Mail nachfragen, dann „+3 WT“ (bzw. die übliche Frist der Person), oder die Aufgabe abhaken, wenn erledigt.</p>
          {nachhaken.length ? <Liste aufgaben={nachhaken} aktionen={(a) => <NachhakenKnoepfe a={a} />} /> : <Leer>Heute muss bei niemandem nachgehakt werden.</Leer>}
        </>
      ),
    },
    {
      titel: `Top 3 für ${datumText(morgen, t)}`,
      inhalt: (
        <>
          <p className="hinweis">Was muss {datumText(morgen, t)} auf jeden Fall passieren? Höchstens drei. ({topMorgen}/3 gewählt)</p>
          {kandidaten.length ? <Liste aufgaben={kandidaten} aktionen={(a) => <FokusStern a={a} tag={morgen} />} /> : <Leer>Keine offenen Aufgaben.</Leer>}
        </>
      ),
    },
  ];

  const fertig = async () => {
    await schreibeEinstellung(`tagesabschluss:${t}`, new Date().toISOString()).catch(() => {});
    onFertig();
  };

  return (
    <div className="ritual">
      <ol className="schritte">
        {schritte.map((s, i) => (
          <li key={s.titel} className={i === schritt ? 'an' : i < schritt ? 'fertig' : ''}>
            <button onClick={() => setSchritt(i)}>
              <span className="nr">{i < schritt ? <Icon name="check" gross={14} /> : i + 1}</span>
              <span className="schritt-titel">{s.titel}</span>
            </button>
          </li>
        ))}
      </ol>
      <div className="schritt-inhalt">{schritte[schritt].inhalt}</div>
      {schritt === schritte.length - 1 && <SicherungsHinweis />}
      <div className="detail-fuss">
        {schritt > 0 && (
          <button className="knopf" onClick={() => setSchritt(schritt - 1)}>
            Zurück
          </button>
        )}
        {schritt < schritte.length - 1 ? (
          <button className="knopf primaer" onClick={() => setSchritt(schritt + 1)}>
            Weiter
          </button>
        ) : (
          <button className="knopf primaer" onClick={fertig}>
            <Icon name="check" gross={16} /> Feierabend
          </button>
        )}
      </div>
    </div>
  );
}

/** Der Mac holt nach dem Tagesabschluss die verschlüsselte Sicherung ab (mcp/sicherung.ts auto). */
function SicherungsHinweis() {
  const [s, setS] = useState<{ zeit: string | null; durch: string | null } | null>(null);
  useEffect(() => {
    sicherungStatus()
      .then(setS)
      .catch(() => {});
  }, []);
  if (!s) return null;
  const zuletzt = s.zeit
    ? `Letzte Sicherung ${new Date(s.zeit).toLocaleString('de-DE', { dateStyle: 'short', timeStyle: 'short' })}${s.durch ? ` (${s.durch})` : ''}.`
    : 'Noch keine Sicherung abgeholt.';
  return (
    <p className="hinweis">
      Nach „Feierabend“ holt der Mac die verschlüsselte Sicherung ab. {zuletzt}
    </p>
  );
}

// ---------- Woche ----------

const RUECKBLICK = [
  'Erledigtes ansehen und abhaken',
  'Überfälliges: erledigen, neu terminieren, delegieren oder verwerfen',
  'Delegiertes älter als 14 Tage: eskalieren oder ins nächste 1:1',
  'Agenden prüfen: Jour fixe mit dem Chef, 1:1 mit den Abteilungsleitern',
  'Je Rolle die eine wichtigste Sache für die nächste Woche festlegen',
];

export function Woche() {
  const { aufgaben, personen } = useZustand();
  const [versatz, setVersatz] = useState(0);
  const t = heute();
  const start = plusTage(wochenStart(t), versatz * 7);
  const ende = plusTage(start, 6);
  const schluessel = wochenSchluessel(start);
  const naechste = wochenSchluessel(plusTage(start, 7));

  const inWoche = (iso: string | null) => !!iso && isoTag(new Date(iso)) >= start && isoTag(new Date(iso)) <= ende;
  const erledigt = aufgaben.filter((a) => a.status === 'erledigt' && inWoche(a.erledigt_at));
  const neu = aufgaben.filter((a) => inWoche(a.created_at));
  const ueberfaellig = sortiere(aufgaben.filter((a) => a.status === 'offen' && a.faellig && a.faellig < t));
  const alt = sortiereNachhaken(aufgaben.filter((a) => a.status === 'wartet' && (seitTagen(a.delegiert_at) ?? 0) > 14));
  const themen = aufgaben.filter((a) => istAktiv(a) && a.art === 'thema');

  const [haken, setHaken] = useState<boolean[]>([]);
  useEffect(() => {
    setHaken([]);
    leseEinstellung(`wochenrueckblick:${schluessel}`)
      .then((v) => setHaken(v ? JSON.parse(v) : []))
      .catch(() => {});
  }, [schluessel]);
  const umschalten = (i: number) => {
    const neuH = [...haken];
    neuH[i] = !neuH[i];
    setHaken(neuH);
    schreibeEinstellung(`wochenrueckblick:${schluessel}`, JSON.stringify(neuH)).catch(() => {});
  };

  const fmt = (iso: string) => ausIso(iso).toLocaleDateString('de-DE', { day: 'numeric', month: 'short' });

  return (
    <div className="ansicht">
      <header className="ansicht-kopf">
        <div>
          <h1>Woche {schluessel.slice(-2)}</h1>
          <p className="leise">
            {fmt(start)} – {fmt(ende)}
          </p>
        </div>
        <div className="knopf-gruppe">
          <button className="icon-knopf" onClick={() => setVersatz(versatz - 1)} aria-label="Vorige Woche">
            <Icon name="zurueck" />
          </button>
          {versatz !== 0 && (
            <button className="knopf klein" onClick={() => setVersatz(0)}>
              Aktuell
            </button>
          )}
          <button className="icon-knopf" onClick={() => setVersatz(versatz + 1)} aria-label="Nächste Woche">
            <Icon name="pfeil" />
          </button>
        </div>
      </header>

      <div className="kacheln">
        <div className="kachel"><b>{erledigt.length}</b><span>erledigt</span></div>
        <div className="kachel"><b>{neu.length}</b><span>neu</span></div>
        <div className={`kachel ${ueberfaellig.length ? 'kachel-warn' : ''}`}><b>{ueberfaellig.length}</b><span>überfällig</span></div>
        <div className="kachel"><b>{alt.length}</b><span>delegiert &gt; 14 Tage</span></div>
      </div>

      <WennFunktion f="wochenplanung">
        <section className="abschnitt abschnitt-akzent wp-hinweis">
          <p>
            <b>Wochenplanung (15 Min.)</b>
            <br />
            <span className="leise">Überfälliges entscheiden, Delegiertes durchsehen, Ziele und Top 3 für den Wochenstart.</span>
          </p>
          <a className="knopf primaer" href="#/wochenplanung">
            Wochenplanung öffnen
          </a>
        </section>
      </WennFunktion>

      <Abschnitt titel="Wochenrückblick" hinweis="Vorschlag: freitags 30 Minuten, fest im Kalender geblockt.">
        <ul className="checkliste">
          {RUECKBLICK.map((s, i) => (
            <li key={s}>
              <label className="schalter">
                <input type="checkbox" checked={!!haken[i]} onChange={() => umschalten(i)} />
                <span>{s}</span>
              </label>
            </li>
          ))}
        </ul>
      </Abschnitt>

      <Abschnitt titel={`Wichtigstes je Rolle · KW ${schluessel.slice(-2)}`}>
        <Wochenziele woche={schluessel} />
      </Abschnitt>
      <Abschnitt titel={`Für nächste Woche · KW ${naechste.slice(-2)}`}>
        <Wochenziele woche={naechste} />
      </Abschnitt>

      {ueberfaellig.length > 0 && (
        <Abschnitt titel="Überfällig" anzahl={ueberfaellig.length}>
          <Liste aufgaben={ueberfaellig} />
        </Abschnitt>
      )}
      {alt.length > 0 && (
        <Abschnitt titel="Delegiert, älter als 14 Tage" anzahl={alt.length}>
          <Liste aufgaben={alt} />
        </Abschnitt>
      )}
      {themen.length > 0 && (
        <Abschnitt titel="Offene Gesprächsthemen" anzahl={themen.length}>
          <ul className="themen-uebersicht">
            {personen
              .filter((p) => themen.some((a) => betrifftPerson(a, p.id)))
              .map((p) => (
                <li key={p.id}>
                  <a href={`#/personen/${p.id}`}>{p.name}</a> <span className="zaehler">{themen.filter((a) => betrifftPerson(a, p.id)).length}</span>
                </li>
              ))}
          </ul>
        </Abschnitt>
      )}
      <Abschnitt titel="Erledigt in dieser Woche" anzahl={erledigt.length}>
        {erledigt.length ? <Liste aufgaben={erledigt} /> : <Leer>Noch nichts erledigt.</Leer>}
      </Abschnitt>
    </div>
  );
}

/**
 * Wichtigstes je Rolle (Einstellung wochenziel:<Woche>:<Rolle>). Höchstens drei davon sind Schwerpunkt
 * der Woche (alltag:wochenziele_top); mit `schwerpunktWaehlen` (Wochenplanung) per Stern wählbar,
 * sonst nur hervorgehoben.
 */
export function Wochenziele({ woche, schwerpunktWaehlen = false }: { woche: string; schwerpunktWaehlen?: boolean }) {
  const [werte, setWerte] = useState<Partial<Record<Rolle, string>>>({});
  const [fokusRoh, setFokusRoh] = useState<string | null>(null);
  useEffect(() => {
    setWerte({});
    Promise.all(rollenCodes().map((r) => leseEinstellung(`wochenziel:${woche}:${r}`).then((v) => [r, v ?? ''] as const)))
      .then((paare) => setWerte(Object.fromEntries(paare)))
      .catch(() => {});
    leseEinstellung(ZIEL_FOKUS_KEY)
      .then(setFokusRoh)
      .catch(() => {});
  }, [woche]);
  const fokus = zielFokus(fokusRoh, woche);
  const umschalten = (r: Rolle) => {
    const an = fokus.includes(r);
    if (!an && fokus.length >= MAX_ZIEL_FOKUS) {
      melde(`Höchstens ${MAX_ZIEL_FOKUS} Schwerpunkte, sonst ist es keiner mehr.`, 'fehler');
      return;
    }
    if (!an && !(werte[r] ?? '').trim()) {
      melde('Erst das Ziel eintragen, dann als Schwerpunkt markieren.', 'fehler');
      return;
    }
    const neu = mitZielFokus(fokusRoh, woche, an ? fokus.filter((x) => x !== r) : [...fokus, r]);
    const vorher = fokusRoh;
    setFokusRoh(neu);
    schreibeEinstellung(ZIEL_FOKUS_KEY, neu).catch((err) => {
      setFokusRoh(vorher);
      melde((err as Error).message, 'fehler');
    });
  };
  return (
    <div className="wochenziele">
      {rollenCodes().map((r) => (
        <div key={r} className={`wochenziel-zeile ${schwerpunktWaehlen ? 'mit-stern' : ''}`}>
          <label className={`wochenziel ${fokus.includes(r) ? 'wp-schwerpunkt' : ''}`}>
            <span className="wochenziel-rolle">
              <b style={rolleStil(r)}>{r}</b> {rolleKurz(r)}
              {fokus.includes(r) && !schwerpunktWaehlen && <span className="leise"> · Schwerpunkt</span>}
            </span>
            <input
              value={werte[r] ?? ''}
              placeholder="Die eine Sache …"
              onChange={(e) => setWerte({ ...werte, [r]: e.target.value })}
              onBlur={(e) => schreibeEinstellung(`wochenziel:${woche}:${r}`, e.target.value.trim() || null).catch(() => {})}
            />
          </label>
          {schwerpunktWaehlen && (
            <button
              className={`wp-ziel-stern ${fokus.includes(r) ? 'an' : ''}`}
              onClick={() => umschalten(r)}
              aria-pressed={fokus.includes(r)}
              aria-label={fokus.includes(r) ? 'Kein Schwerpunkt mehr' : 'Als Schwerpunkt der Woche markieren'}
              title="Schwerpunkt der Woche (höchstens drei)"
            >
              <Icon name="stern" gross={16} />
            </button>
          )}
        </div>
      ))}
    </div>
  );
}
