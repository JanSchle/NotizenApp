// Rahmen: Kopfzeile, Navigation, Anmeldung, Einstellungen.

import { useEffect, useState, type FormEvent } from 'react';
import { abmelden, anmelden, laden, totpAktivieren, totpVorbereiten, useZustand, warteschlangeEintraege, zeigeVertrauliches, abarbeiten, zeigeCodes } from './store.ts';
import { CodesAnzeige, EinmalLink, KontoSeite } from './Konto.tsx';
import { Verwaltung } from './Admin.tsx';
import { ScanPruefen, ScanSeite } from './Scan.tsx';
import { Karte } from './Karte.tsx';
import { Hilfe } from './Hilfe.tsx';
import { Prompts } from './Prompts.tsx';
import { Suche } from './Suche.tsx';
import { KanbanSeite } from './Kanban.tsx';
import { KalenderSeite } from './Kalender.tsx';
import { DashboardSeite, startDashboard } from './Dashboards.tsx';
import { usePfad, navigiere } from './navigation.ts';
import { FunktionenSchalter, ladeFunktionen, useAusgeschaltet, WennFunktion } from './funktionen.tsx';
import { FUNKTIONEN } from '../../shared/funktionen.ts';
import { Wochenplanung } from './Wochenplanung.tsx';
import { GespraechSeite } from './Gespraech.tsx';
import { PushGeraet } from './Push.tsx';
import { TermineSeite } from './Termin.tsx';
import { ZielkarteSeite, ZielkartenSeite } from './Zielkarten.tsx';
import { ZielkarteDruck } from './ZielkarteDruck.tsx';
import { Heute, Rollen, WartetAuf } from './Ansichten.tsx';
import { PersonDetail, PersonenListe } from './Personen.tsx';
import { Tagesabschluss, Woche } from './Rituale.tsx';
import { AufgabenDetailHost, oeffneAufgabe } from './Aufgaben.tsx';
import { AuswahlLeiste } from './Auswahl.tsx';
import { ZielnachweisHost } from './Zielnachweis.tsx';
import { Erfassung, KurzschriftHilfe } from './Erfassung.tsx';
import { FrageHost, Icon, QrCode, rollenCodes, Sheet } from './ui.tsx';
import { ApiZugaenge } from './Zugaenge.tsx';
import { EntscheidungenSeite } from './Entscheidungen.tsx';
import { VorhabenSeite } from './Vorhaben.tsx';
import { TeamSeite } from './Team.tsx';
import { SichtenSeite } from './Sichten.tsx';

// ---------- Darstellung ----------

type Thema = 'hell' | 'dunkel' | 'auto';
const THEMA_KEY = 'aufgaben-thema';

function wendeThemaAn(t: Thema): void {
  const dunkel = t === 'dunkel' || (t === 'auto' && matchMedia('(prefers-color-scheme: dark)').matches);
  document.documentElement.dataset.theme = dunkel ? 'dunkel' : 'hell';
  document.querySelector('meta[name="theme-color"]')?.setAttribute('content', dunkel ? '#111417' : '#003460');
}

function useThema(): [Thema, (t: Thema) => void] {
  const [t, setT] = useState<Thema>(() => (localStorage.getItem(THEMA_KEY) as Thema) || 'auto');
  useEffect(() => {
    wendeThemaAn(t);
    localStorage.setItem(THEMA_KEY, t);
    if (t !== 'auto') return;
    const mq = matchMedia('(prefers-color-scheme: dark)');
    const h = () => wendeThemaAn('auto');
    mq.addEventListener('change', h);
    return () => mq.removeEventListener('change', h);
  }, [t]);
  return [t, setT];
}

// ---------- App ----------

// Reihenfolge = Vorrang für die untere Leiste auf dem iPhone: die ersten vier sichtbaren stehen dort, der Rest unter „Mehr“.
// Kanban, Kalender und Dashboards kann jeder Benutzer in den Einstellungen ausblenden.
const NAV = [
  { pfad: '/heute', name: 'Heute', icon: 'heute' },
  { pfad: '/kanban', name: 'Kanban', icon: 'kanban' },
  { pfad: '/kalender', name: 'Kalender', icon: 'kalender' },
  { pfad: '/dashboards', name: 'Dashboards', icon: 'dashboard' },
  { pfad: '/termine', name: 'Termine', icon: 'uhr' },
  { pfad: '/vorhaben', name: 'Vorhaben', icon: 'vorhaben' },
  { pfad: '/entscheidungen', name: 'Entscheidungen', icon: 'entscheidung' },
  { pfad: '/zielkarten', name: 'Zielkarten', icon: 'ziel' },
  { pfad: '/wartet', name: 'Wartet auf', icon: 'warten' },
  { pfad: '/team', name: 'Team', icon: 'team' },
  { pfad: '/sichten', name: 'Sichten', icon: 'sichten' },
  { pfad: '/rollen', name: 'Rollen', icon: 'rollen' },
  { pfad: '/personen', name: 'Personen', icon: 'personen' },
  { pfad: '/woche', name: 'Woche', icon: 'woche' },
];

export function App() {
  const z = useZustand();
  const pfad = usePfad();
  const [thema, setThema] = useThema();
  const [erfassungOffen, setErfassungOffen] = useState(false);
  const [abschlussOffen, setAbschlussOffen] = useState(false);
  const [einstellungenOffen, setEinstellungenOffen] = useState(false);
  const [mehrOffen, setMehrOffen] = useState(false);
  const aus = useAusgeschaltet();
  useEffect(() => {
    if (z.angemeldet) void ladeFunktionen();
  }, [z.angemeldet]);
  // Menüpunkte ausgeschalteter Funktionen (Kanban, Kalender, Dashboards) verschwinden
  const ausPfade = FUNKTIONEN.filter((f) => f.pfad && aus.includes(f.key)).map((f) => f.pfad);
  const sichtbar = NAV.filter((n) => !ausPfade.includes(n.pfad)).map((n, i) => ({ ...n, mobil: i < 4 }));

  // Direktlink aus der Erinnerungs-Mail: #/aufgabe/<id> öffnet das Detail, sobald die Daten da sind
  const direkt = /^\/aufgabe\/(\d+)$/.exec(pfad);
  useEffect(() => {
    if (!direkt || !z.angemeldet || !z.stand) return;
    oeffneAufgabe(Number(direkt[1]));
    navigiere('/heute');
  }, [direkt?.[1], z.angemeldet, z.stand]);

  // Einladungs- und Reset-Links funktionieren ohne Anmeldung
  const link = /^\/(einladung|reset)\/([A-Za-z0-9_-]+)$/.exec(pfad);
  if (link) return <EinmalLink token={link[2]} />;

  if (z.angemeldet === null) return <div className="start-laden" aria-busy="true" />;
  if (!z.angemeldet && z.totpEinrichten) return <TotpEinrichtung />;
  if (!z.angemeldet) return <Anmeldung eingerichtet={z.eingerichtet} offline={z.offline} />;

  const teile = pfad.split('/').filter(Boolean);
  if (teile[0] === 'karte') return <Karte />; // druckfertig, ohne App-Rahmen
  if (teile[0] === 'zielkarten' && teile[2] === 'druck' && /^\d+$/.test(teile[1] ?? '')) return <ZielkarteDruck id={Number(teile[1])} />; // ohne App-Rahmen
  let inhalt;
  switch (teile[0]) {
    case 'kanban':
      inhalt = <KanbanSeite />;
      break;
    case 'kalender':
      inhalt = <KalenderSeite />;
      break;
    case 'dashboards':
      inhalt = <DashboardSeite id={teile[1]} />;
      break;
    case 'wartet':
      inhalt = <WartetAuf />;
      break;
    case 'team':
      inhalt = <TeamSeite />;
      break;
    case 'sichten':
      inhalt = <SichtenSeite />;
      break;
    case 'rollen':
      inhalt = <Rollen rolle={teile[1] === 'alle' || rollenCodes().includes(teile[1]) ? teile[1] : 'alle'} />;
      break;
    case 'personen':
      inhalt = teile[1] ? <PersonDetail id={Number(teile[1])} /> : <PersonenListe />;
      break;
    case 'woche':
      inhalt = <Woche />;
      break;
    case 'suche':
      inhalt = <Suche />;
      break;
    case 'konto':
      inhalt = <KontoSeite />;
      break;
    case 'prompts':
      inhalt = <Prompts />;
      break;
    case 'hilfe':
      inhalt = <Hilfe id={teile[1]} />;
      break;
    case 'scan':
      inhalt = teile[1] ? <ScanPruefen id={Number(teile[1])} /> : <ScanSeite />;
      break;
    case 'admin':
      inhalt = z.benutzer?.admin ? <Verwaltung /> : <Heute onTagesabschluss={() => setAbschlussOffen(true)} />;
      break;
    case 'termine':
      inhalt = <TermineSeite />;
      break;
    case 'vorhaben':
      inhalt = <VorhabenSeite id={/^\d+$/.test(teile[1] ?? '') ? Number(teile[1]) : undefined} />;
      break;
    case 'entscheidungen':
      inhalt = <EntscheidungenSeite id={/^\d+$/.test(teile[1] ?? '') ? Number(teile[1]) : undefined} />;
      break;
    case 'zielkarten':
      inhalt = /^\d+$/.test(teile[1] ?? '') ? <ZielkarteSeite id={Number(teile[1])} /> : <ZielkartenSeite />;
      break;
    case 'wochenplanung':
      inhalt = <Wochenplanung />;
      break;
    case 'gespraech':
      inhalt = <GespraechSeite id={Number(teile[1])} />;
      break;
    case 'heute':
      inhalt = <Heute onTagesabschluss={() => setAbschlussOffen(true)} />;
      break;
    default: {
      // Startseite: das Dashboard mit Stern, sonst „Heute“
      const start = aus.includes('dashboards') ? null : startDashboard();
      inhalt = start ? <DashboardSeite id={start} /> : <Heute onTagesabschluss={() => setAbschlussOffen(true)} />;
    }
  }

  const wartend = z.aufgaben.filter((a) => a.status === 'wartet').length;

  return (
    <div className="rahmen">
      <header className="kopf">
        <a className="marke" href="#/heute">
          <img className="marke-logo" src="/icon.svg" alt="" width="24" height="24" />
          <span>Aufgaben</span>
        </a>
        <div className="kopf-rechts">
          {z.offline && (
            <span className="status-offline" title={z.stand ? `Stand ${new Date(z.stand).toLocaleString('de-DE')}` : ''}>
              <Icon name="wolkeAus" gross={16} /> offline{z.warteschlange ? ` · ${z.warteschlange} vorgemerkt` : ''}
            </span>
          )}
          {!z.offline && z.warteschlange > 0 && (
            <button className="status-offline" onClick={() => abarbeiten()}>
              {z.warteschlange} vorgemerkt · übertragen
            </button>
          )}
          <WennFunktion f="scan">
            <a className="icon-knopf kopf-knopf mit-zahl" href="#/scan" aria-label="Notizbuch-Scan" title="Notizbuch-Scan">
              <Icon name="kamera" />
              {z.scans.pruefen > 0 && <span className="kopf-zahl">{z.scans.pruefen}</span>}
            </a>
          </WennFunktion>
          <a className="icon-knopf kopf-knopf" href="#/suche" aria-label="Suche" title="Suche über alles (Aufgaben, Entscheidungen, Vorhaben, Gespräche, Personalakte)">
            <Icon name="lupe" />
          </a>
          <WennFunktion f="prompts">
            <a className="icon-knopf kopf-knopf kopf-nur-breit" href="#/prompts" aria-label="Prompts für Copilot" title="Prompts für Copilot">
              <Icon name="prompt" />
            </a>
          </WennFunktion>
          <a className="icon-knopf kopf-knopf kopf-nur-breit" href="#/hilfe" aria-label="Hilfe" title="Hilfe und Dokumentation">
            <Icon name="hilfe" />
          </a>
          <button
            className="icon-knopf kopf-knopf"
            onClick={() => zeigeVertrauliches(!z.vertraulichZeigen)}
            aria-label={z.vertraulichZeigen ? 'Vertrauliches verbergen' : 'Vertrauliches zeigen'}
            title={z.vertraulichZeigen ? 'Vertrauliches verbergen' : 'Vertrauliches zeigen'}
          >
            <Icon name={z.vertraulichZeigen ? 'auge' : 'augeZu'} />
          </button>
          <button className="icon-knopf kopf-knopf" onClick={() => setEinstellungenOffen(true)} aria-label="Einstellungen">
            <Icon name="zahnrad" />
          </button>
        </div>
      </header>

      <nav className="navigation" aria-label="Hauptnavigation">
        {sichtbar.map((n) => (
          <a
            key={n.pfad}
            href={`#${n.pfad}`}
            className={`nav-punkt ${n.mobil ? '' : 'nav-nur-breit'} ${pfad.startsWith(n.pfad) || (n.pfad === '/heute' && pfad === '/') ? 'an' : ''}`}
          >
            <Icon name={n.icon} gross={22} />
            <span>{n.name}</span>
            {n.pfad === '/wartet' && wartend > 0 && <span className="nav-zahl">{wartend}</span>}
          </a>
        ))}
        <button
          className={`nav-punkt nav-nur-schmal ${sichtbar.some((n) => !n.mobil && pfad.startsWith(n.pfad)) ? 'an' : ''}`}
          onClick={() => setMehrOffen(true)}
        >
          <Icon name="mehr" gross={22} />
          <span>Mehr</span>
          {wartend > 0 && <span className="nav-zahl">{wartend}</span>}
        </button>
      </nav>

      <Sheet offen={mehrOffen} onZu={() => setMehrOffen(false)} titel="Mehr">
        <div className="mehr-liste">
          {sichtbar.filter((n) => !n.mobil).map((n) => (
            <a key={n.pfad} href={`#${n.pfad}`} className="mehr-punkt" onClick={() => setMehrOffen(false)}>
              <Icon name={n.icon} gross={22} />
              <span>{n.name}</span>
              {n.pfad === '/wartet' && wartend > 0 && <span className="chip">{wartend}</span>}
            </a>
          ))}
          <WennFunktion f="prompts">
            <a href="#/prompts" className="mehr-punkt" onClick={() => setMehrOffen(false)}>
              <Icon name="prompt" gross={22} />
              <span>Prompts für Copilot</span>
            </a>
          </WennFunktion>
          <a href="#/hilfe" className="mehr-punkt" onClick={() => setMehrOffen(false)}>
            <Icon name="hilfe" gross={22} />
            <span>Hilfe</span>
          </a>
        </div>
      </Sheet>

      <main className="inhalt">
        {z.benutzer?.codesUebrig != null && z.benutzer.codesUebrig <= 2 && (
          <a className="hinweis-leiste" href="#/konto">
            Nur noch {z.benutzer.codesUebrig} Wiederherstellungscode{z.benutzer.codesUebrig === 1 ? '' : 's'} übrig. Neue erzeugen →
          </a>
        )}
        <div className="erfassung-desktop">
          <Erfassung />
        </div>
        {inhalt}
      </main>

      <button className="fab" onClick={() => setErfassungOffen(true)} aria-label="Neue Aufgabe">
        <Icon name="plus" gross={28} />
      </button>

      <Sheet offen={erfassungOffen} onZu={() => setErfassungOffen(false)} titel="Neue Aufgabe">
        <Erfassung autoFokus kompakt />
        <details className="hilfe">
          <summary>Kurzschrift</summary>
          <KurzschriftHilfe />
        </details>
      </Sheet>

      <Sheet offen={abschlussOffen} onZu={() => setAbschlussOffen(false)} titel="Tagesabschluss" breit>
        <Tagesabschluss onFertig={() => setAbschlussOffen(false)} />
      </Sheet>

      <Sheet offen={einstellungenOffen} onZu={() => setEinstellungenOffen(false)} titel="Einstellungen">
        <Einstellungen thema={thema} setThema={setThema} onZu={() => setEinstellungenOffen(false)} />
      </Sheet>

      <Sheet offen={!!z.neueCodes} onZu={() => confirm('Codes wirklich schließen? Sie werden danach nicht mehr angezeigt.') && zeigeCodes(null)} titel="Wiederherstellungscodes">
        {z.neueCodes && <CodesAnzeige codes={z.neueCodes} onFertig={() => zeigeCodes(null)} />}
      </Sheet>

      <AufgabenDetailHost />
      <ZielnachweisHost />
      <AuswahlLeiste />
      <FrageHost />
      {z.meldung && (
        <div className={`meldung meldung-${z.meldung.art}`} role="status">
          <span>{z.meldung.text}</span>
          {z.meldung.aktion && (
            <button className="meldung-aktion" onClick={z.meldung.aktion.ausfuehren}>
              {z.meldung.aktion.label}
            </button>
          )}
        </div>
      )}
    </div>
  );
}

function Einstellungen({ thema, setThema, onZu }: { thema: Thema; setThema: (t: Thema) => void; onZu: () => void }) {
  const z = useZustand();
  const queue = warteschlangeEintraege();
  return (
    <div className="einstellungen">
      <section>
        <h3>Darstellung</h3>
        <div className="segmente">
          {([
            ['hell', 'Hell', 'sonne'],
            ['dunkel', 'Dunkel', 'mond'],
            ['auto', 'Automatisch', 'heute'],
          ] as const).map(([wert, name, icon]) => (
            <button key={wert} className={`segment ${thema === wert ? 'an' : ''}`} onClick={() => setThema(wert)}>
              <Icon name={icon} gross={16} /> {name}
            </button>
          ))}
        </div>
      </section>

      <section>
        <h3>Funktionen</h3>
        <p className="hinweis">Was du ausschaltest, verschwindet aus der App, auf allen deinen Geräten. Mails und Mitteilungen dazu kommen dann auch nicht mehr. Deine Daten bleiben erhalten.</p>
        <FunktionenSchalter onHilfe={onZu} />
      </section>

      <WennFunktion f="push">
        <section>
          <h3>Mitteilungen auf diesem Gerät</h3>
          <PushGeraet />
        </section>
      </WennFunktion>

      <section>
        <h3>Kurzschrift</h3>
        <KurzschriftHilfe />
      </section>

      <section>
        <h3>Export</h3>
        <p className="hinweis">Für Excel, Teams/OneNote oder als vollständige Sicherung.</p>
        <div className="knopf-gruppe umbruch">
          <a className="knopf" href="/api/export/csv" download>
            <Icon name="herunter" gross={16} /> Excel (CSV, offen)
          </a>
          <a className="knopf" href="/api/export/csv?alle=1" download>
            <Icon name="herunter" gross={16} /> Excel (CSV, alle)
          </a>
          <a className="knopf" href="/api/export/markdown" download>
            <Icon name="herunter" gross={16} /> Markdown
          </a>
          <a className="knopf" href="/api/export/json" download>
            <Icon name="herunter" gross={16} /> JSON (Sicherung)
          </a>
        </div>
      </section>

      <section>
        <h3>Verbindung</h3>
        <p className="hinweis">
          {z.offline ? 'Der Server ist gerade nicht erreichbar.' : 'Verbunden.'}
          {z.stand && ` Datenstand ${new Date(z.stand).toLocaleString('de-DE', { dateStyle: 'short', timeStyle: 'short' })}.`}
        </p>
        {queue.length > 0 && (
          <>
            <p className="hinweis">Offline vorgemerkt:</p>
            <ul className="queue">
              {queue.map((q) => (
                <li key={q.client_id}>{q.text}</li>
              ))}
            </ul>
          </>
        )}
        <button className="knopf" onClick={() => laden().catch(() => {})}>
          Neu laden
        </button>
      </section>

      <section>
        <h3>Konto</h3>
        <p className="hinweis">
          Angemeldet als <b>{z.benutzer?.anzeigename || z.benutzer?.name || '–'}</b>
          {z.benutzer && (z.benutzer.totp ? ' · Zwei-Faktor-Anmeldung aktiv' : ' · ohne Zwei-Faktor-Anmeldung')}
        </p>
        <div className="knopf-gruppe umbruch">
          <a className="knopf" href="#/konto" onClick={onZu}>
            <Icon name="schloss" gross={16} /> Konto, Sicherheit und Rollen
          </a>
          {z.benutzer?.admin && (
            <a className="knopf" href="#/admin" onClick={onZu}>
              <Icon name="personen" gross={16} /> Verwaltung
            </a>
          )}
        </div>
      </section>

      <section>
        <h3>API-Zugänge</h3>
        {z.offline ? <p className="hinweis">Nur mit Verbindung zum Server.</p> : <ApiZugaenge totp={!!z.benutzer?.totp} />}
      </section>

      <section>
        <button className="knopf gefahr-leise" onClick={() => abmelden()}>
          Abmelden
        </button>
      </section>
    </div>
  );
}

function AnmeldeRahmen({ children, onSubmit }: { children: React.ReactNode; onSubmit: (e: FormEvent) => void }) {
  return (
    <div className="anmeldung">
      <form className="anmeldung-karte" onSubmit={onSubmit}>
        <div className="anmeldung-kopf">
          <img className="anmeldung-logo" src="/logo.svg" alt="" width="64" height="64" />
          <h1>Aufgaben</h1>
          <p>Notizen, Delegation, Termine</p>
        </div>
        {children}
      </form>
    </div>
  );
}

function Anmeldung({ eingerichtet, offline }: { eingerichtet: boolean; offline: boolean }) {
  const [benutzername, setBenutzername] = useState(() => localStorage.getItem('aufgaben-benutzer') ?? '');
  const [passwort, setPasswort] = useState('');
  const [code, setCode] = useState('');
  const [codeNoetig, setCodeNoetig] = useState(false);
  const [mitWiederherstellung, setMitWiederherstellung] = useState(false);
  const [fehler, setFehler] = useState('');
  const [laeuft, setLaeuft] = useState(false);

  const absenden = async (e: FormEvent) => {
    e.preventDefault();
    setLaeuft(true);
    setFehler('');
    try {
      const r = await anmelden(benutzername.trim(), passwort, codeNoetig ? code : undefined);
      if (r === 'code') {
        setCodeNoetig(true);
        return;
      }
      localStorage.setItem('aufgaben-benutzer', benutzername.trim());
      setPasswort('');
      setCode('');
      navigiere('/heute');
    } catch (err) {
      setFehler((err as Error).message);
      setCode('');
    } finally {
      setLaeuft(false);
    }
  };

  return (
    <AnmeldeRahmen onSubmit={absenden}>
      {offline ? (
        <p className="hinweis">Der Server ist nicht erreichbar. Bitte Verbindung prüfen.</p>
      ) : !eingerichtet ? (
        <p className="hinweis">
          Noch kein Benutzer angelegt. Auf dem Server ausführen: <code>npm run benutzer -- anlegen &lt;name&gt;</code>
        </p>
      ) : (
        <>
          <div className="feld">
            <label htmlFor="bn">Benutzername</label>
            <input id="bn" autoComplete="username" autoCapitalize="none" autoCorrect="off" spellCheck={false} value={benutzername} onChange={(e) => setBenutzername(e.target.value)} autoFocus={!benutzername} disabled={codeNoetig} />
          </div>
          <div className="feld">
            <label htmlFor="pw">Passwort</label>
            <input id="pw" type="password" autoComplete="current-password" value={passwort} onChange={(e) => setPasswort(e.target.value)} autoFocus={!!benutzername && !codeNoetig} disabled={codeNoetig} />
          </div>
          {codeNoetig && (
            <div className="feld">
              <label htmlFor="code">{mitWiederherstellung ? 'Wiederherstellungscode' : 'Code aus der Authenticator-App'}</label>
              {mitWiederherstellung ? (
                <input id="code" key="wh" autoCapitalize="none" autoCorrect="off" spellCheck={false} autoComplete="off" maxLength={19} placeholder="xxxx-xxxx-xxxx-xxxx" value={code} onChange={(e) => setCode(e.target.value)} autoFocus />
              ) : (
                <input id="code" key="totp" inputMode="numeric" autoComplete="one-time-code" pattern="[0-9 ]*" maxLength={7} value={code} onChange={(e) => setCode(e.target.value)} autoFocus />
              )}
              <button type="button" className="knopf text links" onClick={() => { setMitWiederherstellung(!mitWiederherstellung); setCode(''); }}>
                {mitWiederherstellung ? 'Doch mit der Authenticator-App' : 'Handy nicht zur Hand? Wiederherstellungscode verwenden'}
              </button>
            </div>
          )}
          {fehler && <p className="fehlertext">{fehler}</p>}
          <button className="knopf primaer breit" type="submit" disabled={!benutzername || !passwort || laeuft || (codeNoetig && code.replace(/\s/g, '').length < 6)}>
            {codeNoetig ? 'Bestätigen' : 'Anmelden'}
          </button>
          {codeNoetig && (
            <button type="button" className="knopf text" onClick={() => { setCodeNoetig(false); setCode(''); setFehler(''); }}>
              Zurück
            </button>
          )}
        </>
      )}
    </AnmeldeRahmen>
  );
}

/** Ersteinrichtung der Zwei-Faktor-Anmeldung (TOTP). */
export function TotpEinrichtung() {
  const [daten, setDaten] = useState<{ geheimnis: string; uri: string } | null>(null);
  const [code, setCode] = useState('');
  const [fehler, setFehler] = useState('');
  const [laeuft, setLaeuft] = useState(false);

  useEffect(() => {
    totpVorbereiten()
      .then(setDaten)
      .catch((err) => setFehler((err as Error).message));
  }, []);

  const absenden = async (e: FormEvent) => {
    e.preventDefault();
    setLaeuft(true);
    setFehler('');
    try {
      await totpAktivieren(code);
      navigiere('/heute');
    } catch (err) {
      setFehler((err as Error).message);
    } finally {
      setLaeuft(false);
    }
  };

  const gruppiert = daten?.geheimnis.match(/.{1,4}/g)?.join(' ') ?? '';
  return (
    <AnmeldeRahmen onSubmit={absenden}>
      <h2 className="einrichtung-titel">Zwei-Faktor-Anmeldung einrichten</h2>
      <ol className="einrichtung-schritte">
        <li>
          {daten ? (
            <>
              <span className="hinweis">Den QR-Code mit der Authenticator-App scannen (z. B. Apple Passwörter, Microsoft Authenticator, Google Authenticator):</span>
              <QrCode text={daten.uri} titel="QR-Code für die Authenticator-App" />
              <a className="knopf breit" href={daten.uri}>
                Auf diesem Gerät öffnen
              </a>
              <span className="hinweis">Bist du auf dem Handy, öffnet der Knopf die Authenticator-App direkt. Oder den Schlüssel von Hand eintragen:</span>
              <code className="geheimnis" aria-label="Schlüssel">{gruppiert}</code>
            </>
          ) : (
            <span className="leise">wird vorbereitet …</span>
          )}
        </li>
        <li>
          <div className="feld">
            <label htmlFor="tcode">Angezeigten 6-stelligen Code eingeben</label>
            <input id="tcode" inputMode="numeric" autoComplete="one-time-code" pattern="[0-9 ]*" maxLength={7} value={code} onChange={(e) => setCode(e.target.value)} />
          </div>
        </li>
      </ol>
      {fehler && <p className="fehlertext">{fehler}</p>}
      <button className="knopf primaer breit" type="submit" disabled={!daten || code.replace(/\s/g, '').length < 6 || laeuft}>
        Aktivieren
      </button>
      <button type="button" className="knopf text" onClick={() => abmelden()}>
        Abmelden
      </button>
    </AnmeldeRahmen>
  );
}
