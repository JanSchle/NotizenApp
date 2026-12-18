// Eigenes Konto: Profil, Passwort, Zwei-Faktor, Wiederherstellungscodes, Geräte, Anmeldeverlauf, Rollen.
// Dazu die öffentliche Seite für Einladungs- und Reset-Links.

import { WennFunktion } from './funktionen.tsx';
import { SchnellerfassungEinrichten } from './Schnellerfassung.tsx';
import { useEffect, useState, type FormEvent } from 'react';
import type { Beziehung, RollenDef } from '../../shared/types.ts';
import { BEZIEHUNGEN, MAX_ROLLEN, ROLLEN_FARBEN } from '../../shared/types.ts';
import { api, melde, passwortAendern, rollenSpeichern, statusNeu, useZustand, zeigeCodes, zustand } from './store.ts';
import { navigiere } from './navigation.ts';
import { Abschnitt, Icon, QrCode, textFarbe } from './ui.tsx';
import './zuweisung.css';
import { MeineDaten } from './MeineDaten.tsx';

// ---------- gemeinsame Texte ----------

export const EREIGNIS_TEXT: Record<string, string> = {
  anmeldung: 'Anmeldung',
  anmeldung_fehlgeschlagen: 'Anmeldung fehlgeschlagen',
  code_falsch: 'Falscher Code',
  wiederherstellungscode_benutzt: 'Wiederherstellungscode benutzt',
  abmeldung: 'Abmeldung',
  passwort_geaendert: 'Passwort geändert',
  totp_eingerichtet: 'Zwei-Faktor eingerichtet',
  totp_gewechselt: 'Zwei-Faktor auf neues Gerät umgezogen',
  codes_neu: 'Neue Wiederherstellungscodes',
  link_eingeloest: 'Einmal-Link eingelöst',
  link_ungueltig: 'Ungültiger Link',
  sitzung_beendet: 'Gerät abgemeldet',
  admin_bestaetigt: 'Verwaltung bestätigt',
  admin_bestaetigung_fehlgeschlagen: 'Bestätigung Verwaltung fehlgeschlagen',
  benutzer_eingeladen: 'Eingeladen',
  einladung_erneuert: 'Einladung erneuert',
  reset_link: 'Reset-Link erstellt',
  gesperrt: 'Gesperrt',
  entsperrt: 'Entsperrt',
  totp_zurueckgesetzt: 'Zwei-Faktor zurückgesetzt',
  sitzungen_beendet: 'Sitzungen beendet',
  admin_recht: 'Admin-Recht geändert',
  anzeigename_geaendert: 'Kontodaten geändert',
  benutzer_geloescht: 'Konto gelöscht',
  einstellungen_geaendert: 'Einstellungen geändert',
  token_angelegt: 'API-Zugang angelegt',
  token_widerrufen: 'API-Zugang widerrufen',
  personenzugang_angelegt: 'Zugang für eine Person angelegt',
  personenzugang_widerrufen: 'Zugang für eine Person widerrufen',
  sicherung_eingespielt: 'Sicherung eingespielt (alle Daten ersetzt)',
  erinnerungen_geaendert: 'E-Mail-Erinnerungen geändert',
  zusammenarbeit_geaendert: 'Zusammenarbeit geändert (Zuweisungen von Kollegen)',
  datenauskunft: 'Datenauskunft heruntergeladen',
  konto_selbst_geloescht: 'Konto selbst gelöscht',
  loeschfristen_geaendert: 'Löschfristen geändert',
  loeschung_aufgeschoben: 'Löschung aufgeschoben',
};

export const zeit = (iso: string | null | undefined) =>
  iso ? new Date(iso).toLocaleString('de-DE', { dateStyle: 'short', timeStyle: 'short' }) : '–';

export interface ProtokollEintrag {
  id: number;
  created_at: string;
  ereignis: string;
  benutzer: string | null;
  akteur: string | null;
  ip: string;
  geraet: string;
  details: Record<string, unknown>;
}

export function ProtokollListe({ eintraege, mitBenutzer = false }: { eintraege: ProtokollEintrag[]; mitBenutzer?: boolean }) {
  if (!eintraege.length) return <p className="leer">Keine Einträge.</p>;
  return (
    <ul className="protokoll">
      {eintraege.map((e) => (
        <li key={e.id} className={/fehl|falsch|ungueltig|gesperrt|geloescht|zurueckgesetzt/.test(e.ereignis) ? 'protokoll-warn' : ''}>
          <span className="protokoll-zeit">{zeit(e.created_at)}</span>
          <span className="protokoll-text">
            <b>{EREIGNIS_TEXT[e.ereignis] ?? e.ereignis}</b>
            {mitBenutzer && e.benutzer && <> · {e.benutzer}</>}
            {mitBenutzer && !e.benutzer && typeof e.details.name === 'string' && <> · unbekannt „{e.details.name}“</>}
            {e.akteur && e.akteur !== e.benutzer && <> · durch {e.akteur}</>}
          </span>
          <span className="protokoll-herkunft leise">{[e.geraet, e.ip].filter(Boolean).join(' · ')}</span>
        </li>
      ))}
    </ul>
  );
}

// ---------- Wiederherstellungscodes ----------

export function CodesAnzeige({ codes, onFertig }: { codes: string[]; onFertig: () => void }) {
  const [gesichert, setGesichert] = useState(false);
  const text = `Wiederherstellungscodes Aufgaben-App (${zustand().benutzer?.name ?? ''}), erstellt ${zeit(new Date().toISOString())}\n\n${codes.join('\n')}\n\nJeder Code gilt einmal und ersetzt den Code aus der Authenticator-App.\n`;
  const kopieren = async () => {
    try {
      await navigator.clipboard.writeText(text);
      melde('Codes kopiert');
    } catch {
      melde('Kopieren nicht möglich, bitte abschreiben', 'fehler');
    }
  };
  const datei = URL.createObjectURL(new Blob([text], { type: 'text/plain' }));
  return (
    <div className="codes">
      <p className="hinweis">
        Mit diesen Codes kommst du in dein Konto, wenn das Handy mit der Authenticator-App fehlt. Jeder Code gilt einmal. Lege sie in deinem
        Passwortmanager ab. <b>Sie werden nur jetzt angezeigt.</b>
      </p>
      <ol className="codes-gitter">
        {codes.map((c) => (
          <li key={c}>
            <code>{c}</code>
          </li>
        ))}
      </ol>
      <div className="knopf-gruppe umbruch">
        <button className="knopf" onClick={kopieren}>
          <Icon name="kopie" gross={16} /> Kopieren
        </button>
        <a className="knopf" href={datei} download="wiederherstellungscodes.txt">
          <Icon name="herunter" gross={16} /> Als Datei
        </a>
      </div>
      <label className="schalter">
        <input type="checkbox" checked={gesichert} onChange={(e) => setGesichert(e.target.checked)} />
        <span>Ich habe die Codes sicher abgelegt.</span>
      </label>
      <button className="knopf primaer breit" disabled={!gesichert} onClick={onFertig}>
        Fertig
      </button>
    </div>
  );
}

// ---------- Konto-Seite ----------

interface Konto {
  benutzername: string;
  anzeigename: string;
  email: string;
  admin: boolean;
  totp: boolean;
  codesUebrig: number;
  letzte_anmeldung: string | null;
  erinnerungMail: boolean;
  /** Aufgaben von Kollegen empfangen (auffindbar im Verzeichnis) */
  empfangen: boolean;
  /** E-Mail bei neuen Zuweisungen */
  zuweisungMail: boolean;
  mailBereit: boolean;
  passwortMin: number;
}

interface SitzungInfo {
  id: number;
  aktuell: boolean;
  geraet: string;
  ip: string;
  created_at: string;
  zuletzt: string | null;
}

export function KontoSeite() {
  const [konto, setKonto] = useState<Konto | null>(null);
  const laden = () =>
    api<Konto>('GET', '/api/konto')
      .then(setKonto)
      .catch((err) => melde((err as Error).message, 'fehler'));
  useEffect(() => {
    void laden();
  }, []);
  if (!konto) return <div className="ansicht" aria-busy="true" />;

  return (
    <div className="ansicht konto-seite">
      <header className="ansicht-kopf">
        <h1>Konto und Sicherheit</h1>
        <p className="leise">
          {konto.benutzername}
          {konto.admin && ' · Admin'} · letzte Anmeldung {zeit(konto.letzte_anmeldung)}
        </p>
      </header>
      <Profil konto={konto} onGespeichert={laden} />
      <Erinnerungen konto={konto} onGespeichert={laden} />
      <Zusammenarbeit konto={konto} onGespeichert={laden} />
      <WennFunktion f="schnellerfassung">
        <SchnellerfassungEinrichten />
      </WennFunktion>
      <ZweiFaktor konto={konto} onGeaendert={laden} />
      <Geraete />
      <Abschnitt titel="Passwort ändern">
        <PasswortAendern min={konto.passwortMin} />
      </Abschnitt>
      <MeineDaten />
      <Abschnitt
        titel="Meine Rollen"
        hinweis={
          <>
            Buchstabe = erstes Wort in der Kurzschrift. Eine Beziehung legt fest, welche Rolle eine Person mitbringt, z. B. Chef → C. Mit den Pfeilen änderst du die Reihenfolge, in der die Rollen überall in der App erscheinen.{' '}
            <a href="#/karte">Kurzschrift-Karte (A6) mit deinen Rollen und Personen drucken</a>
          </>
        }
      >
        <RollenEditor
          start={zustand().rollen}
          mitErsatz
          onSpeichern={async (r, ersatz) => {
            await rollenSpeichern(r, ersatz);
            melde('Rollen gespeichert');
          }}
        />
      </Abschnitt>
      <LeserEinrichten />
      <Anmeldeverlauf />
    </div>
  );
}

function Profil({ konto, onGespeichert }: { konto: Konto; onGespeichert: () => void }) {
  const [anzeigename, setAnzeigename] = useState(konto.anzeigename);
  const [email, setEmail] = useState(konto.email);
  const speichern = async (e: FormEvent) => {
    e.preventDefault();
    try {
      await api('PATCH', '/api/konto', { anzeigename, email });
      melde('Gespeichert');
      onGespeichert();
      void statusNeu();
    } catch (err) {
      melde((err as Error).message, 'fehler');
    }
  };
  return (
    <Abschnitt titel="Profil" hinweis="Die E-Mail-Adresse nutzt die App für Sicherheitshinweise (z. B. Passwort geändert) und Links vom Admin.">
      <form className="formular" onSubmit={speichern}>
        <div className="feld-reihe">
          <div className="feld">
            <label htmlFor="k-name">Anzeigename</label>
            <input id="k-name" value={anzeigename} maxLength={80} onChange={(e) => setAnzeigename(e.target.value)} />
          </div>
          <div className="feld">
            <label htmlFor="k-mail">E-Mail</label>
            <input id="k-mail" type="email" autoComplete="email" value={email} onChange={(e) => setEmail(e.target.value)} />
          </div>
        </div>
        <button className="knopf" type="submit" disabled={anzeigename === konto.anzeigename && email === konto.email}>
          Speichern
        </button>
      </form>
    </Abschnitt>
  );
}

function Erinnerungen({ konto, onGespeichert }: { konto: Konto; onGespeichert: () => void }) {
  const umschalten = async (an: boolean) => {
    try {
      await api('PATCH', '/api/konto', { erinnerungMail: an });
      melde(an ? 'E-Mail-Erinnerungen eingeschaltet' : 'E-Mail-Erinnerungen ausgeschaltet');
      onGespeichert();
    } catch (err) {
      melde((err as Error).message, 'fehler');
    }
  };
  return (
    <Abschnitt
      titel="Erinnerungen per E-Mail"
      hinweis="Täglich ab 7 Uhr eine Mail mit Top 3, Überfälligem, heute Fälligem und heute Nachzuhakendem. Nur wenn es etwas gibt. Titel vertraulicher Aufgaben werden nie versendet."
    >
      <label className="schalter">
        <input type="checkbox" checked={konto.erinnerungMail} disabled={!konto.email && !konto.erinnerungMail} onChange={(e) => umschalten(e.target.checked)} />
        <span>
          Erinnerungen per E-Mail {konto.erinnerungMail ? 'an' : 'aus'}
          {!konto.email && ' (zuerst oben eine E-Mail-Adresse speichern)'}
          {konto.email && !konto.mailBereit && ' (der E-Mail-Versand ist vom Admin noch nicht eingerichtet)'}
        </span>
      </label>
    </Abschnitt>
  );
}

function Zusammenarbeit({ konto, onGespeichert }: { konto: Konto; onGespeichert: () => void }) {
  const setze = async (teil: { empfangen?: boolean; zuweisungMail?: boolean }, text: string) => {
    try {
      await api('PATCH', '/api/konto', teil);
      melde(text);
      onGespeichert();
    } catch (err) {
      melde((err as Error).message, 'fehler');
    }
  };
  const name = konto.anzeigename || konto.benutzername;
  return (
    <Abschnitt titel="Zusammenarbeit" hinweis="Kollegen, die die App nutzen, können dir Aufgaben zuweisen. Du nimmst sie unter Heute an oder lehnst sie ab.">
      <label className="schalter">
        <input
          type="checkbox"
          checked={konto.empfangen}
          onChange={(e) => setze({ empfangen: e.target.checked }, e.target.checked ? 'Du empfängst jetzt Aufgaben von Kollegen' : 'Keine neuen Zuweisungen mehr')}
        />
        <span>Aufgaben von Kollegen empfangen</span>
      </label>
      <ul className="hinweis zusammenarbeit-liste">
        <li>
          Nur eingeschaltet finden Kollegen dich über deinen Anzeigenamen <b>{name}</b> und können eine ihrer Personen mit dir verknüpfen. Sie sehen dabei nur
          diesen Namen.
        </li>
        <li>
          Bei einer zugewiesenen Aufgabe sehen sie, ob du sie angenommen, abgelehnt (mit deinem Grund), erledigt oder verworfen hast, die Einträge im Verlauf
          dieser Aufgabe und wie viele ihrer Unteraufgaben erledigt sind, aber nicht deren Titel. Deine übrigen Aufgaben, Personen und Notizen sehen sie nie.
        </li>
        <li>Ausschalten verhindert neue Zuweisungen. Bereits angenommene Aufgaben bleiben deine.</li>
      </ul>
      <label className="schalter">
        <input
          type="checkbox"
          checked={konto.zuweisungMail}
          disabled={!konto.email && !konto.zuweisungMail}
          onChange={(e) => setze({ zuweisungMail: e.target.checked }, e.target.checked ? 'Mail bei neuen Zuweisungen eingeschaltet' : 'Mail bei neuen Zuweisungen ausgeschaltet')}
        />
        <span>
          E-Mail bei neuen Zuweisungen
          {!konto.email && ' (zuerst oben eine E-Mail-Adresse speichern)'}
          {konto.email && !konto.mailBereit && ' (der E-Mail-Versand ist vom Admin noch nicht eingerichtet)'}
        </span>
      </label>
    </Abschnitt>
  );
}

function CodeFeld({ wert, setWert, id, label = 'Aktueller Code aus der Authenticator-App' }: { wert: string; setWert: (s: string) => void; id: string; label?: string }) {
  return (
    <div className="feld">
      <label htmlFor={id}>{label}</label>
      <input id={id} inputMode="numeric" autoComplete="one-time-code" maxLength={19} value={wert} onChange={(e) => setWert(e.target.value)} />
    </div>
  );
}

function ZweiFaktor({ konto, onGeaendert }: { konto: Konto; onGeaendert: () => void }) {
  const [modus, setModus] = useState<'' | 'codes' | 'wechsel'>('');
  const [code, setCode] = useState('');
  const [neu, setNeu] = useState<{ geheimnis: string; uri: string } | null>(null);
  const [neuCode, setNeuCode] = useState('');
  const fehler = (err: unknown) => melde((err as Error).message, 'fehler');

  const codesErzeugen = async (e: FormEvent) => {
    e.preventDefault();
    try {
      const r = await api<{ codes: string[] }>('POST', '/api/konto/codes', { code });
      zeigeCodes(r.codes);
      setModus('');
      setCode('');
      onGeaendert();
    } catch (err) {
      fehler(err);
    }
  };
  const wechselStart = async (e: FormEvent) => {
    e.preventDefault();
    try {
      setNeu(await api('POST', '/api/konto/totp-wechsel', { code }));
      setCode('');
    } catch (err) {
      fehler(err);
    }
  };
  const wechselBestaetigen = async (e: FormEvent) => {
    e.preventDefault();
    try {
      await api('POST', '/api/konto/totp-wechsel/bestaetigen', { code: neuCode });
      melde('Zwei-Faktor auf das neue Gerät umgezogen');
      setNeu(null);
      setNeuCode('');
      setModus('');
      onGeaendert();
    } catch (err) {
      fehler(err);
    }
  };

  if (!konto.totp)
    return (
      <Abschnitt titel="Zwei-Faktor-Anmeldung">
        <p className="hinweis">Nicht eingerichtet (nur im lokalen Testbetrieb möglich).</p>
      </Abschnitt>
    );
  return (
    <Abschnitt titel="Zwei-Faktor-Anmeldung">
      <p className="hinweis">
        Aktiv. Wiederherstellungscodes übrig: <b className={konto.codesUebrig <= 2 ? 'warnung' : ''}>{konto.codesUebrig}</b>
        {konto.codesUebrig <= 2 && ' – bitte neue erzeugen.'}
      </p>
      <div className="knopf-gruppe umbruch">
        <button className={`knopf ${modus === 'codes' ? 'an' : ''}`} onClick={() => setModus(modus === 'codes' ? '' : 'codes')}>
          Neue Wiederherstellungscodes
        </button>
        <button className={`knopf ${modus === 'wechsel' ? 'an' : ''}`} onClick={() => setModus(modus === 'wechsel' ? '' : 'wechsel')}>
          Auf neues Handy umziehen
        </button>
      </div>
      {modus === 'codes' && (
        <form className="formular einschub" onSubmit={codesErzeugen}>
          <p className="hinweis">Die alten Codes werden dabei ungültig.</p>
          <CodeFeld id="z-code" wert={code} setWert={setCode} />
          <button className="knopf primaer" type="submit" disabled={code.trim().length < 6}>
            Erzeugen
          </button>
        </form>
      )}
      {modus === 'wechsel' && !neu && (
        <form className="formular einschub" onSubmit={wechselStart}>
          <p className="hinweis">Zuerst mit dem bisherigen Gerät bestätigen (oder mit einem Wiederherstellungscode).</p>
          <CodeFeld id="w-code" wert={code} setWert={setCode} label="Code vom bisherigen Gerät oder Wiederherstellungscode" />
          <button className="knopf primaer" type="submit" disabled={code.trim().length < 6}>
            Weiter
          </button>
        </form>
      )}
      {modus === 'wechsel' && neu && (
        <form className="formular einschub" onSubmit={wechselBestaetigen}>
          <p className="hinweis">Mit der Authenticator-App des neuen Geräts den QR-Code scannen:</p>
          <QrCode text={neu.uri} titel="QR-Code für die Authenticator-App" />
          <a className="knopf breit" href={neu.uri}>
            Auf diesem Gerät öffnen
          </a>
          <span className="hinweis">Oder den Schlüssel von Hand eintragen:</span>
          <code className="geheimnis">{neu.geheimnis.match(/.{1,4}/g)?.join(' ')}</code>
          <CodeFeld id="n-code" wert={neuCode} setWert={setNeuCode} label="Code vom neuen Gerät" />
          <button className="knopf primaer" type="submit" disabled={neuCode.trim().length < 6}>
            Umzug abschließen
          </button>
        </form>
      )}
    </Abschnitt>
  );
}

function Geraete() {
  const [liste, setListe] = useState<SitzungInfo[]>([]);
  const laden = () => api<SitzungInfo[]>('GET', '/api/konto/sitzungen').then(setListe).catch(() => {});
  useEffect(() => {
    void laden();
  }, []);
  const beende = async (id: number) => {
    await api('DELETE', `/api/konto/sitzungen/${id}`).catch((err) => melde((err as Error).message, 'fehler'));
    void laden();
  };
  const alleAnderen = async () => {
    const r = await api<{ beendet: number }>('POST', '/api/konto/sitzungen/andere-beenden');
    melde(`${r.beendet} Gerät${r.beendet === 1 ? '' : 'e'} abgemeldet`);
    void laden();
  };
  return (
    <Abschnitt titel="Angemeldete Geräte" anzahl={liste.length}>
      <ul className="liste geraete">
        {liste.map((s) => (
          <li key={s.id} className="zeile">
            <div className="zeile-text">
              <span className="zeile-titel">
                {s.geraet || 'Unbekanntes Gerät'} {s.aktuell && <span className="chip">dieses Gerät</span>}
              </span>
              <span className="zeile-meta leise">
                {s.ip} · angemeldet {zeit(s.created_at)} · zuletzt {zeit(s.zuletzt ?? s.created_at)}
              </span>
            </div>
            {!s.aktuell && (
              <button className="knopf klein" onClick={() => beende(s.id)}>
                Abmelden
              </button>
            )}
          </li>
        ))}
      </ul>
      {liste.length > 1 && (
        <button className="knopf" onClick={alleAnderen}>
          Alle anderen Geräte abmelden
        </button>
      )}
    </Abschnitt>
  );
}

function LeserEinrichten() {
  const ort = location.origin;
  return (
    <Abschnitt titel="Notizbuch-Scan: Leser einrichten" hinweis="Fotos aus dem Notizbuch liest Claude Code auf deinem eigenen Mac oder PC, mit deinem eigenen Claude-Abo. Der Leser sieht nur deine Scans und legt nur Vorschläge ab; übernehmen tust du in der App.">
      <ol className="einrichtung-schritte leser-schritte">
        <li>
          Einstellungen → API-Zugänge: einen Zugang „Leser“ mit dem Recht <b>Notizbuch-Scan</b> anlegen und den Token kopieren.
        </li>
        <li>
          <b>Mac:</b>{' '}
          <a href="/leser/leser.sh" download="leser.sh">
            leser.sh herunterladen
          </a>
          . Token in den Schlüsselbund legen (fragt nach dem Token):
          <code className="befehl">security add-generic-password -U -s aufgaben-scan -a "$USER" -w</code>
          Dann den Leser einrichten (prüft jede Minute, Claude startet nur bei neuen Scans):
          <code className="befehl">AUFGABEN_ADRESSE={ort} bash ~/Downloads/leser.sh einrichten</code>
        </li>
        <li>
          <b>Windows:</b>{' '}
          <a href="/leser/leser.ps1" download="leser.ps1">
            leser.ps1 herunterladen
          </a>
          , dann in PowerShell:
          <code className="befehl">powershell -ExecutionPolicy Bypass -File $HOME\Downloads\leser.ps1 -Einrichten -Adresse {ort}</code>
          Das Skript fragt den Token ab, speichert ihn nur für dein Windows-Konto verschlüsselt und legt eine geplante Aufgabe an.
        </li>
        <li>Voraussetzung: Claude Code ist installiert und angemeldet (<code>claude</code> im Terminal).</li>
      </ol>
    </Abschnitt>
  );
}

function Anmeldeverlauf() {
  const [liste, setListe] = useState<ProtokollEintrag[]>([]);
  useEffect(() => {
    api<ProtokollEintrag[]>('GET', '/api/konto/protokoll').then(setListe).catch(() => {});
  }, []);
  return (
    <Abschnitt titel="Anmeldeverlauf" hinweis="Die letzten Sicherheitsereignisse deines Kontos.">
      <ProtokollListe eintraege={liste} />
    </Abschnitt>
  );
}

export function PasswortAendern({ min = 12 }: { min?: number }) {
  const [alt, setAlt] = useState('');
  const [neu, setNeu] = useState('');
  const [neu2, setNeu2] = useState('');
  const [fehler, setFehler] = useState('');
  const absenden = async (e: FormEvent) => {
    e.preventDefault();
    setFehler('');
    if (neu !== neu2) return setFehler('Die neuen Passwörter stimmen nicht überein.');
    try {
      await passwortAendern(alt, neu);
    } catch (err) {
      setFehler((err as Error).message);
    }
  };
  return (
    <form onSubmit={absenden} className="formular">
      <input type="text" autoComplete="username" value={zustand().benutzer?.name ?? ''} readOnly hidden />
      <div className="feld">
        <label htmlFor="pa">Bisheriges Passwort</label>
        <input id="pa" type="password" autoComplete="current-password" value={alt} onChange={(e) => setAlt(e.target.value)} />
      </div>
      <div className="feld-reihe">
        <div className="feld">
          <label htmlFor="pn">Neues Passwort (mind. {min} Zeichen)</label>
          <input id="pn" type="password" autoComplete="new-password" minLength={min} value={neu} onChange={(e) => setNeu(e.target.value)} />
        </div>
        <div className="feld">
          <label htmlFor="pn2">Wiederholen</label>
          <input id="pn2" type="password" autoComplete="new-password" value={neu2} onChange={(e) => setNeu2(e.target.value)} />
        </div>
      </div>
      <p className="hinweis warnung">Ein neues Passwort meldet alle Geräte ab und widerruft alle API-Zugänge (Tokens).</p>
      {fehler && <p className="fehlertext">{fehler}</p>}
      <button className="knopf" type="submit" disabled={!alt || neu.length < min}>
        Passwort ändern
      </button>
    </form>
  );
}

// ---------- Rollen-Editor (eigene Rollen und Vorlage des Admins) ----------

type EditRolle = RollenDef & { alt?: string; schluessel: number };

export function RollenEditor({
  start,
  mitErsatz = false,
  onSpeichern,
}: {
  start: RollenDef[];
  mitErsatz?: boolean;
  onSpeichern: (rollen: RollenDef[], ersatz: Record<string, string>) => Promise<void>;
}) {
  const neuListe = () => start.map((r, i) => ({ ...r, beziehung: [...r.beziehung], alt: r.code, schluessel: i }));
  const [liste, setListe] = useState<EditRolle[]>(neuListe);
  const [ersatz, setErsatz] = useState<Record<string, string>>({});
  const [laeuft, setLaeuft] = useState(false);
  useEffect(() => setListe(neuListe()), [start]); // eslint-disable-line react-hooks/exhaustive-deps

  const aendere = (i: number, teil: Partial<EditRolle>) => setListe(liste.map((r, j) => (j === i ? { ...r, ...teil } : r)));
  /** Reihenfolge = Reihenfolge in Erfassung, Rollen-Ansicht, Filtern und Wochenzielen */
  const verschiebe = (i: number, um: -1 | 1) => {
    const neu = [...liste];
    [neu[i], neu[i + um]] = [neu[i + um], neu[i]];
    setListe(neu);
  };
  const codes = liste.map((r) => r.code);
  const entfernt = mitErsatz ? start.map((r) => r.code).filter((c) => !liste.some((r) => r.alt === c)) : [];
  const doppelt = codes.some((c, i) => codes.indexOf(c) !== i);
  const ungueltig = liste.some((r) => !/^[A-Z]$/.test(r.code) || !r.name.trim());
  const geaendert = JSON.stringify(liste.map(({ alt: _a, schluessel: _s, ...r }) => r)) !== JSON.stringify(start);

  const speichern = async () => {
    const zuordnung: Record<string, string> = {};
    for (const r of liste) if (r.alt && r.alt !== r.code && !codes.includes(r.alt)) zuordnung[r.alt] = r.code;
    for (const c of entfernt) zuordnung[c] = ersatz[c] && codes.includes(ersatz[c]) ? ersatz[c] : codes[0];
    setLaeuft(true);
    try {
      await onSpeichern(
        liste.map(({ alt: _a, schluessel: _s, ...r }) => ({ ...r, kurz: r.kurz.trim() || r.name.trim().slice(0, 20), name: r.name.trim() })),
        zuordnung,
      );
      setErsatz({});
    } catch (err) {
      melde((err as Error).message, 'fehler');
    } finally {
      setLaeuft(false);
    }
  };

  return (
    <div className="rollen-editor">
      {liste.map((r, i) => (
        <div key={r.schluessel} className="rollen-zeile">
          <input
            className="rollen-code"
            aria-label="Buchstabe"
            value={r.code}
            maxLength={1}
            style={{ background: r.farbe, color: textFarbe(r.farbe) }}
            onChange={(e) => aendere(i, { code: e.target.value.toUpperCase().replace(/[^A-Z]/g, '') })}
          />
          <div className="rollen-felder">
            <div className="feld-reihe">
              <input aria-label="Kurzname" placeholder="Kurzname" value={r.kurz} maxLength={20} onChange={(e) => aendere(i, { kurz: e.target.value })} />
              <input aria-label="Name" placeholder="Name der Rolle" value={r.name} maxLength={60} onChange={(e) => aendere(i, { name: e.target.value })} />
            </div>
            <div className="rollen-optionen">
              <span className="farben" role="radiogroup" aria-label="Farbe">
                {ROLLEN_FARBEN.map((f) => (
                  <button
                    key={f}
                    type="button"
                    role="radio"
                    aria-checked={r.farbe === f}
                    aria-label={`Farbe ${f}`}
                    className={`farbe ${r.farbe === f ? 'an' : ''}`}
                    style={{ background: f }}
                    onClick={() => aendere(i, { farbe: f })}
                  />
                ))}
              </span>
              <span className="beziehungen">
                {(Object.keys(BEZIEHUNGEN) as Beziehung[]).map((b) => (
                  <button
                    key={b}
                    type="button"
                    className={`chip-wahl ${r.beziehung.includes(b) ? 'an' : ''}`}
                    onClick={() => aendere(i, { beziehung: r.beziehung.includes(b) ? r.beziehung.filter((x) => x !== b) : [...r.beziehung, b] })}
                  >
                    {BEZIEHUNGEN[b]}
                  </button>
                ))}
              </span>
            </div>
          </div>
          <div className="rollen-knoepfe">
            <button className="icon-knopf leise" aria-label="Nach oben" title="Nach oben" disabled={i === 0} onClick={() => verschiebe(i, -1)}>
              <Icon name="hoch" gross={18} />
            </button>
            <button className="icon-knopf leise" aria-label="Nach unten" title="Nach unten" disabled={i === liste.length - 1} onClick={() => verschiebe(i, 1)}>
              <Icon name="runter" gross={18} />
            </button>
            <button className="icon-knopf leise" aria-label="Rolle entfernen" title="Entfernen" disabled={liste.length <= 1} onClick={() => setListe(liste.filter((_, j) => j !== i))}>
              <Icon name="papierkorb" gross={18} />
            </button>
          </div>
        </div>
      ))}
      {entfernt.length > 0 && (
        <div className="einschub">
          {entfernt.map((c) => (
            <div key={c} className="feld">
              <label>Aufgaben der Rolle {c} verschieben nach</label>
              <select value={ersatz[c] ?? codes[0]} onChange={(e) => setErsatz({ ...ersatz, [c]: e.target.value })}>
                {codes.filter((x) => /^[A-Z]$/.test(x)).map((x) => (
                  <option key={x} value={x}>
                    {x} · {liste.find((r) => r.code === x)?.kurz}
                  </option>
                ))}
              </select>
            </div>
          ))}
        </div>
      )}
      {doppelt && <p className="fehlertext">Jeder Buchstabe darf nur einmal vorkommen.</p>}
      <div className="knopf-gruppe umbruch">
        <button
          className="knopf"
          disabled={liste.length >= MAX_ROLLEN}
          onClick={() => {
            const frei = 'ABCDEFGHIJKLMNOPQRSTUVWYZX'.split('').find((c) => !codes.includes(c)) ?? '';
            setListe([...liste, { code: frei, name: '', kurz: '', farbe: ROLLEN_FARBEN[liste.length % ROLLEN_FARBEN.length], beziehung: [], schluessel: Date.now() }]);
          }}
        >
          <Icon name="plus" gross={16} /> Rolle hinzufügen
        </button>
        <button className="knopf primaer" disabled={!geaendert || doppelt || ungueltig || laeuft} onClick={speichern}>
          Rollen speichern
        </button>
      </div>
    </div>
  );
}

// ---------- Einladung / Reset (ohne Anmeldung) ----------

export function EinmalLink({ token }: { token: string }) {
  const [info, setInfo] = useState<{ zweck: 'einladung' | 'reset'; benutzername: string; anzeigename: string; ablauf: string; passwortMin: number } | null>(null);
  const [fehler, setFehler] = useState('');
  const [pw, setPw] = useState('');
  const [pw2, setPw2] = useState('');
  const [fertig, setFertig] = useState(false);
  const [laeuft, setLaeuft] = useState(false);

  useEffect(() => {
    api<NonNullable<typeof info>>('POST', '/api/link/pruefen', { token })
      .then(setInfo)
      .catch((err) => setFehler((err as Error).message));
  }, [token]);

  const absenden = async (e: FormEvent) => {
    e.preventDefault();
    if (pw !== pw2) return setFehler('Die Passwörter stimmen nicht überein.');
    setLaeuft(true);
    setFehler('');
    try {
      const r = await api<{ benutzername: string }>('POST', '/api/link/einloesen', { token, passwort: pw });
      localStorage.setItem('aufgaben-benutzer', r.benutzername);
      setFertig(true);
      setPw('');
      setPw2('');
    } catch (err) {
      setFehler((err as Error).message);
    } finally {
      setLaeuft(false);
    }
  };

  const zurAnmeldung = () => {
    history.replaceState(null, '', '/#/heute'); // Token aus der Adresszeile entfernen
    navigiere('/heute');
    location.reload();
  };

  return (
    <div className="anmeldung">
      <form className="anmeldung-karte" onSubmit={absenden}>
        <div className="anmeldung-kopf">
          <span className="marke-punkt" />
          <h1>Aufgaben</h1>
          <p>{info?.zweck === 'reset' ? 'Neues Passwort festlegen' : 'Willkommen'}</p>
        </div>
        {fertig ? (
          <>
            <p className="hinweis">Passwort gesetzt. Melde dich jetzt an{info?.zweck === 'einladung' ? ' und richte danach die Zwei-Faktor-Anmeldung ein' : ''}.</p>
            <button type="button" className="knopf primaer breit" onClick={zurAnmeldung}>
              Zur Anmeldung
            </button>
          </>
        ) : info ? (
          <>
            <p className="hinweis">
              {info.anzeigename ? `Hallo ${info.anzeigename}, ` : ''}
              {info.zweck === 'einladung' ? 'lege das Passwort für dein Konto fest.' : 'lege ein neues Passwort fest.'} Benutzername: <b>{info.benutzername}</b>
            </p>
            <input type="text" autoComplete="username" value={info.benutzername} readOnly hidden />
            <div className="feld">
              <label htmlFor="e-pw">Passwort (mind. {info.passwortMin} Zeichen)</label>
              <input id="e-pw" type="password" autoComplete="new-password" minLength={info.passwortMin} value={pw} onChange={(e) => setPw(e.target.value)} autoFocus />
            </div>
            <div className="feld">
              <label htmlFor="e-pw2">Wiederholen</label>
              <input id="e-pw2" type="password" autoComplete="new-password" value={pw2} onChange={(e) => setPw2(e.target.value)} />
            </div>
            {fehler && <p className="fehlertext">{fehler}</p>}
            <button className="knopf primaer breit" type="submit" disabled={pw.length < info.passwortMin || !pw2 || laeuft}>
              Passwort festlegen
            </button>
            {info.zweck === 'reset' && <p className="hinweis warnung">Das neue Passwort meldet alle Geräte ab und widerruft alle deine API-Zugänge (Tokens).</p>}
            <p className="hinweis leise">Gültig bis {zeit(info.ablauf)}. Tipp: Lass dein Passwort vom Passwortmanager erzeugen.</p>
          </>
        ) : fehler ? (
          <>
            <p className="fehlertext">{fehler}</p>
            <button type="button" className="knopf breit" onClick={zurAnmeldung}>
              Zur Anmeldung
            </button>
          </>
        ) : (
          <p className="leise">Link wird geprüft …</p>
        )}
      </form>
    </div>
  );
}
