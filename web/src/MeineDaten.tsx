// Datenschutz zur Selbstbedienung: Datenauskunft, Konto löschen (Konto-Seite) und Hinweis auf
// bald zu löschende Daten (Heute). Siehe KONZEPT.md Abschnitt 21.4 und docs/funktionen/datenschutz.md.

import { useEffect, useState, type FormEvent } from 'react';
import { api, melde, useZustand } from './store.ts';
import { Abschnitt } from './ui.tsx';
import './datenschutz.css';

type LoeschArt = 'aufgabe' | 'gespraech' | 'entscheidung' | 'zielkarte' | 'personalakte';
type Fristen = Record<LoeschArt, number | null>;

interface VorschauEintrag {
  id: number;
  titel: string | null;
  datum: string;
  aufgeschoben_bis: string | null;
  person_id: number | null;
}
interface VorschauGruppe {
  art: LoeschArt;
  name: string;
  anzahl: number;
  erstes: string;
  letztes: string;
  eintraege: VorschauEintrag[];
}
interface Vorschau {
  heute: string;
  grenze: string;
  fristen: Fristen;
  gruppen: VorschauGruppe[];
  zurueckgestellt: number;
}

const deDatum = (iso: string | null | undefined) => (iso ? `${iso.slice(8, 10)}.${iso.slice(5, 7)}.${iso.slice(0, 4)}` : '–');

/** Frist lesbar: „2 Jahre“, „18 Monate“, „nie“. */
export function fristText(monate: number | null): string {
  if (monate === null) return 'nie';
  if (monate % 12 === 0) return `${monate / 12} ${monate === 12 ? 'Jahr' : 'Jahre'}`;
  return `${monate} Monate`;
}

const FRIST_ZEILEN: [LoeschArt, string][] = [
  ['aufgabe', 'Erledigte und verworfene Aufgaben (ab Erledigung)'],
  ['gespraech', 'Gesprächsprotokolle (ab dem Gespräch)'],
  ['entscheidung', 'Entscheidungen (ab dem Datum)'],
  ['zielkarte', 'Zielkarten (ab Ende des Zielzeitraums)'],
  ['personalakte', 'Personalakte (ab Inaktiv-Setzen der Person)'],
];

/** Lädt eine Datei per POST (mit CSRF-Header) und bietet sie zum Speichern an. */
async function ladeHerunter(pfad: string, body: unknown, ersatzName: string): Promise<void> {
  const res = await fetch(pfad, {
    method: 'POST',
    credentials: 'same-origin',
    headers: { 'X-Aufgaben': '1', 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  });
  if (!res.ok) {
    let fehler = `Fehler ${res.status}`;
    try {
      fehler = (await res.json()).fehler ?? fehler;
    } catch {
      /* kein JSON */
    }
    throw new Error(fehler);
  }
  const name = /filename="([^"]+)"/.exec(res.headers.get('content-disposition') ?? '')?.[1] ?? ersatzName;
  const url = URL.createObjectURL(await res.blob());
  const a = document.createElement('a');
  a.href = url;
  a.download = name;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 10000);
}

// ---------- Konto-Seite ----------

/** Abschnitt „Meine Daten“ auf der Konto-Seite. */
export function MeineDaten() {
  const z = useZustand();
  const [fristen, setFristen] = useState<Fristen | null>(null);
  useEffect(() => {
    api<Vorschau>('GET', '/api/datenschutz/vorschau')
      .then((v) => setFristen(v.fristen))
      .catch(() => setFristen(null));
  }, []);
  return (
    <Abschnitt
      titel="Meine Daten"
      hinweis={
        <>
          Auskunft über alles, was die App zu deinem Konto speichert, Löschfristen und Konto löschen. <a href="#/hilfe/f-datenschutz">Hilfe: Datenschutz</a>
        </>
      }
    >
      <Datenauskunft />
      {fristen && (
        <div className="ds-fristen">
          <h4>Löschfristen</h4>
          <ul>
            {FRIST_ZEILEN.map(([art, text]) => (
              <li key={art}>
                <span>{text}</span>
                <b>{fristText(fristen[art])}</b>
              </li>
            ))}
          </ul>
          <p className="hinweis">
            Die Fristen legt der Admin fest. 30 Tage vorher steht auf „Heute“ unter „Wird gelöscht“, was betroffen ist; Einzelnes lässt sich dort mit Grund um ein
            Jahr aufschieben.
          </p>
        </div>
      )}
      <KontoLoeschen benutzername={z.benutzer?.name ?? ''} totp={!!z.benutzer?.totp} />
    </Abschnitt>
  );
}

function Datenauskunft() {
  const [offen, setOffen] = useState(false);
  const [passwort, setPasswort] = useState('');
  const [laeuft, setLaeuft] = useState(false);
  const [fehler, setFehler] = useState('');
  const absenden = async (e: FormEvent) => {
    e.preventDefault();
    setFehler('');
    setLaeuft(true);
    try {
      await ladeHerunter('/api/datenschutz/auskunft', { passwort }, 'datenauskunft.zip');
      melde('Datenauskunft heruntergeladen');
      setPasswort('');
      setOffen(false);
    } catch (err) {
      setFehler((err as Error).message);
    } finally {
      setLaeuft(false);
    }
  };
  if (!offen)
    return (
      <div className="ds-block">
        <p>Alle deine Daten entschlüsselt als Zip: maschinenlesbar (daten.json) und zum Lesen (daten.md).</p>
        <button className="knopf" onClick={() => setOffen(true)}>
          Datenauskunft herunterladen
        </button>
      </div>
    );
  return (
    <form className="formular ds-block" onSubmit={absenden}>
      <p className="hinweis">
        Die Datei enthält alle Inhalte im Klartext, auch vertrauliche Aufgaben, Gesprächsprotokolle und Personalakten. Lege sie nur an einem sicheren Ort ab. Der
        Abruf steht im Anmeldeverlauf.
      </p>
      <div className="feld">
        <label htmlFor="ds-pw">Passwort zur Bestätigung</label>
        <input id="ds-pw" type="password" autoComplete="current-password" value={passwort} onChange={(e) => setPasswort(e.target.value)} />
      </div>
      {fehler && <p className="fehlertext">{fehler}</p>}
      <div className="knopf-gruppe umbruch">
        <button className="knopf primaer" type="submit" disabled={!passwort || laeuft}>
          {laeuft ? 'Wird erstellt …' : 'Herunterladen'}
        </button>
        <button className="knopf text" type="button" onClick={() => setOffen(false)}>
          Abbrechen
        </button>
      </div>
    </form>
  );
}

function KontoLoeschen({ benutzername, totp }: { benutzername: string; totp: boolean }) {
  const [offen, setOffen] = useState(false);
  const [passwort, setPasswort] = useState('');
  const [code, setCode] = useState('');
  const [name, setName] = useState('');
  const [laeuft, setLaeuft] = useState(false);
  const [fehler, setFehler] = useState('');
  const bereit = !!passwort && (!totp || /^\d{6}$/.test(code.replace(/\s/g, ''))) && name.trim() === benutzername && !!benutzername;
  const absenden = async (e: FormEvent) => {
    e.preventDefault();
    if (!bereit) return;
    setFehler('');
    setLaeuft(true);
    try {
      await api('POST', '/api/datenschutz/konto-loeschen', { passwort, code: code.replace(/\s/g, ''), benutzername: name.trim() });
      try {
        // zwischengespeicherte Aufgaben und unversendete Eingaben dieses Kontos (Schlüssel wie in store.ts)
        localStorage.removeItem('aufgaben-cache-v1');
        localStorage.removeItem('aufgaben-queue-v1');
      } catch {
        /* egal */
      }
      location.hash = '#/';
      location.reload();
    } catch (err) {
      setFehler((err as Error).message);
      setLaeuft(false);
    }
  };
  if (!offen)
    return (
      <div className="ds-block">
        <button className="knopf gefahr-leise" onClick={() => setOffen(true)}>
          Konto löschen …
        </button>
      </div>
    );
  return (
    <form className="formular ds-block ds-loeschen" onSubmit={absenden}>
      <h4>Konto löschen</h4>
      <ul className="ds-liste">
        <li>Gelöscht werden sofort alle deine Aufgaben mit Verlauf, Personen, Gesprächsprotokolle, Personalakten, Zielkarten, Entscheidungen, Regeltermine, Dashboards, Einstellungen, API-Zugänge und Anmeldungen.</li>
        <li>Gemeinsame Vorhaben gehen an ein anderes Mitglied über; ohne weitere Mitglieder werden sie gelöscht. Laufende Zuweisungen mit Kollegen werden beendet.</li>
        <li>Die täglichen Server-Sicherungen behalten die Daten noch bis zu 14 Tage, danach sind sie auch dort weg.</li>
        <li>Die Admins bekommen eine Mail, dass das Konto gelöscht wurde (ohne Inhalte). Einträge im Sicherheitsprotokoll bleiben bis zum Ablauf ihrer Frist.</li>
        <li>Das lässt sich nicht rückgängig machen. Lade vorher bei Bedarf die Datenauskunft herunter.</li>
      </ul>
      <input type="text" autoComplete="username" value={benutzername} readOnly hidden />
      <div className="feld">
        <label htmlFor="dl-pw">Passwort</label>
        <input id="dl-pw" type="password" autoComplete="current-password" value={passwort} onChange={(e) => setPasswort(e.target.value)} />
      </div>
      {totp && (
        <div className="feld">
          <label htmlFor="dl-code">Aktueller Code aus der Authenticator-App</label>
          <input id="dl-code" inputMode="numeric" autoComplete="one-time-code" maxLength={7} value={code} onChange={(e) => setCode(e.target.value)} />
        </div>
      )}
      <div className="feld">
        <label htmlFor="dl-name">
          Zur Bestätigung deinen Benutzernamen eingeben: <b>{benutzername}</b>
        </label>
        <input id="dl-name" autoCapitalize="off" autoCorrect="off" spellCheck={false} value={name} onChange={(e) => setName(e.target.value)} />
      </div>
      {fehler && <p className="fehlertext">{fehler}</p>}
      <div className="knopf-gruppe umbruch">
        <button className="knopf ds-gefahr" type="submit" disabled={!bereit || laeuft}>
          {laeuft ? 'Wird gelöscht …' : 'Konto endgültig löschen'}
        </button>
        <button className="knopf text" type="button" onClick={() => setOffen(false)}>
          Abbrechen
        </button>
      </div>
    </form>
  );
}

// ---------- Heute ----------

/** Abschnitt auf „Heute“: was in den nächsten 30 Tagen nach Löschfrist gelöscht wird. Nichts, wenn nichts. */
export function HeuteLoeschung() {
  const z = useZustand();
  const [v, setV] = useState<Vorschau | null>(null);
  const laden = () =>
    api<Vorschau>('GET', '/api/datenschutz/vorschau')
      .then(setV)
      .catch(() => setV(null));
  useEffect(() => {
    void laden();
  }, [z.angemeldet]);
  if (!v || !v.gruppen.length) return null;
  const gesamt = v.gruppen.reduce((n, g) => n + g.anzahl, 0);
  return (
    <Abschnitt
      titel="Wird gelöscht"
      anzahl={gesamt}
      hinweis={
        <>
          Nach den Löschfristen werden diese Daten bis {deDatum(v.grenze)} gelöscht. Einzelnes kannst du mit Grund um ein Jahr aufschieben.{' '}
          <a href="#/hilfe/f-datenschutz">Mehr</a>
        </>
      }
    >
      <div className="ds-gruppen">
        {v.gruppen.map((g) => (
          <details key={g.art} className="ds-gruppe">
            <summary>
              <span className="ds-gruppe-name">{g.name}</span>
              <span className="zaehler">{g.anzahl}</span>
              <span className="leise ds-gruppe-datum">{g.erstes === g.letztes ? `am ${deDatum(g.erstes)}` : `ab ${deDatum(g.erstes)}`}</span>
            </summary>
            <ul className="ds-eintraege">
              {g.eintraege.map((e) => (
                <LoeschEintrag key={e.id} art={g.art} e={e} onGeaendert={laden} />
              ))}
            </ul>
          </details>
        ))}
      </div>
    </Abschnitt>
  );
}

function verweis(art: LoeschArt, e: VorschauEintrag): string | null {
  if (art === 'aufgabe') return `#/aufgabe/${e.id}`;
  if ((art === 'personalakte' || art === 'zielkarte' || art === 'gespraech') && e.person_id) return `#/personen/${e.person_id}`;
  return null;
}

function LoeschEintrag({ art, e, onGeaendert }: { art: LoeschArt; e: VorschauEintrag; onGeaendert: () => void }) {
  const [offen, setOffen] = useState(false);
  const [grund, setGrund] = useState('');
  const [laeuft, setLaeuft] = useState(false);
  const titel = e.titel ?? (art === 'aufgabe' ? 'Vertrauliche Aufgabe' : 'Ohne Titel');
  const link = verweis(art, e);
  const aufschieben = async (ev: FormEvent) => {
    ev.preventDefault();
    setLaeuft(true);
    try {
      const r = await api<{ bis: string }>('POST', '/api/datenschutz/aufschieben', { art, id: e.id, grund: grund.trim() });
      melde(`Aufgeschoben bis ${deDatum(r.bis)}`);
      setOffen(false);
      setGrund('');
      onGeaendert();
    } catch (err) {
      melde((err as Error).message, 'fehler');
    } finally {
      setLaeuft(false);
    }
  };
  return (
    <li className="ds-eintrag">
      <div className="ds-eintrag-zeile">
        <span className={`ds-eintrag-titel ${e.titel ? '' : 'leise'}`}>{link ? <a href={link}>{titel}</a> : titel}</span>
        <span className="leise ds-eintrag-datum">{deDatum(e.datum)}</span>
        {!offen && (
          <button className="knopf klein" onClick={() => setOffen(true)}>
            Aufschieben
          </button>
        )}
      </div>
      {e.aufgeschoben_bis && <span className="leise klein-text">schon aufgeschoben bis {deDatum(e.aufgeschoben_bis)}</span>}
      {offen && (
        <form className="ds-aufschub" onSubmit={aufschieben}>
          <input
            aria-label="Grund für den Aufschub"
            placeholder="Grund, z. B. Gewährleistung läuft noch"
            maxLength={500}
            value={grund}
            autoFocus
            onChange={(ev) => setGrund(ev.target.value)}
          />
          <div className="knopf-gruppe">
            <button className="knopf klein primaer" type="submit" disabled={grund.trim().length < 3 || laeuft}>
              Um ein Jahr aufschieben
            </button>
            <button className="knopf text" type="button" onClick={() => setOffen(false)}>
              Abbrechen
            </button>
          </div>
        </form>
      )}
    </li>
  );
}

// ---------- Personen ----------

interface PersonLoeschdaten {
  aktiv: boolean;
  personalakte: string | null;
  personalakte_eintraege: number;
  zielkarten: { id: number; zeitraum_bis: string; datum: string }[];
  fristen: { personalakte: number | null; zielkarte: number | null };
}

/** Nach dem Inaktiv-Setzen einer Person: nennt die Löschdaten von Personalakte und Zielkarten. */
export async function loeschHinweis(personId: number, name: string): Promise<void> {
  try {
    const d = await api<PersonLoeschdaten>('GET', `/api/personen/${personId}/loeschdaten`);
    if (d.aktiv) return; // Ändern fehlgeschlagen: die Fehlermeldung stehen lassen
    const teile: string[] = [];
    if (d.personalakte) teile.push(`Personalakte am ${deDatum(d.personalakte)}`);
    if (d.zielkarten.length) {
      const letzte = d.zielkarten.map((z) => z.datum).sort();
      const [erste, letzte2] = [letzte[0], letzte[letzte.length - 1]];
      teile.push(erste === letzte2 ? `Zielkarten am ${deDatum(erste)}` : `Zielkarten zwischen ${deDatum(erste)} und ${deDatum(letzte2)}`);
    }
    if (!teile.length) return melde(`${name} ist jetzt inaktiv.`);
    melde(`${name} ist jetzt inaktiv. Gelöscht werden: ${teile.join(', ')}.`, 'info', { label: 'Hilfe', ausfuehren: () => (location.hash = '#/hilfe/f-datenschutz') });
  } catch {
    /* Hinweis ist nur Zusatz */
  }
}
