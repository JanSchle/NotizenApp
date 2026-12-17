// Verwaltung für Admins: Benutzer, Einladungen, E-Mail (SMTP), globale Einstellungen, Sicherheitsprotokoll.
// Inhalte anderer Benutzer sind hier bewusst nicht erreichbar.

import { useEffect, useState, type FormEvent } from 'react';
import type { RollenDef } from '../../shared/types.ts';
import type { DashboardVorlage } from '../../shared/dashboard.ts';
import { api, ApiFehler, melde, useZustand } from './store.ts';
import { ProtokollListe, RollenEditor, zeit, type ProtokollEintrag } from './Konto.tsx';
import { Abschnitt, Icon } from './ui.tsx';
import { useFunktion } from './funktionen.tsx';
import type { BibliotheksZiel, PunkteArt, Stammdaten } from '../../shared/zielkarten.ts';
import { ladeStammdaten, speichereStammdaten } from './zielkarten-api.ts';
import './zielkarten.css';
import { AdminSicherheit } from './AdminSicherheit.tsx';
import { AdminDatenschutz } from './AdminDatenschutz.tsx';

interface KontoZeile {
  id: number;
  benutzername: string;
  anzeigename: string;
  email: string;
  admin: boolean;
  aktiv: boolean;
  eingeladen: boolean;
  totp_aktiv: boolean;
  letzte_anmeldung: string | null;
  created_at: string;
  sitzungen: number;
  codesUebrig: number | null;
  offenerLink: { zweck: string; ablauf: string } | null;
  tokens: number;
}

interface Globale {
  einladung_stunden: number;
  sitzung_tage: number;
  passwort_min: number;
  protokoll_tage: number;
  rollen_vorlage: RollenDef[];
}

interface MailKonfig {
  aktiv: boolean;
  host: string;
  port: number;
  sicherheit: 'tls' | 'starttls';
  schluesselaustausch: 'pq' | 'klassisch';
  benutzer: string;
  absender: string;
  absender_name: string;
  passwort_gesetzt: boolean;
  bereit: boolean;
}

interface LinkErgebnis {
  link: string;
  ablauf: string;
  zweck?: string;
  gesendet?: boolean;
  mailFehler?: string | null;
  fuer: string;
}

type Reiter = 'benutzer' | 'einladen' | 'mail' | 'einstellungen' | 'sicherheit' | 'datenschutz' | 'protokoll';

const brauchtBestaetigung = (err: unknown) => err instanceof ApiFehler && err.status === 403 && /bestätigen/.test(err.message);

export function Verwaltung() {
  const [bestaetigt, setBestaetigt] = useState<boolean | null>(null);
  const [reiter, setReiter] = useState<Reiter>('benutzer');
  const [konten, setKonten] = useState<KontoZeile[]>([]);
  const [mail, setMail] = useState<MailKonfig | null>(null);

  /** Admin-Anfrage; bei abgelaufener Bestätigung erneut nach dem Code fragen. */
  const admin = async <T,>(methode: string, pfad: string, body?: unknown): Promise<T> => {
    try {
      return await api<T>(methode, pfad, body);
    } catch (err) {
      if (brauchtBestaetigung(err)) setBestaetigt(false);
      throw err;
    }
  };
  const ladeKonten = () =>
    admin<KontoZeile[]>('GET', '/api/admin/benutzer')
      .then((k) => {
        setKonten(k);
        setBestaetigt(true);
      })
      .catch((err) => !brauchtBestaetigung(err) && melde((err as Error).message, 'fehler'));
  const ladeMail = () => admin<MailKonfig>('GET', '/api/admin/mail').then(setMail).catch(() => {});

  useEffect(() => {
    void ladeKonten();
  }, []);
  useEffect(() => {
    if (bestaetigt) void ladeMail();
  }, [bestaetigt]);

  if (bestaetigt === null) return <div className="ansicht" aria-busy="true" />;
  if (!bestaetigt) return <Bestaetigung onOk={() => void ladeKonten()} />;

  return (
    <div className="ansicht verwaltung">
      <header className="ansicht-kopf">
        <h1>Verwaltung</h1>
        <p className="leise">Konten, E-Mail und Sicherheit. Inhalte anderer Benutzer sind hier nicht sichtbar.</p>
      </header>
      <div className="reiter" role="tablist">
        {(
          [
            ['benutzer', `Benutzer (${konten.length})`],
            ['einladen', 'Einladen'],
            ['mail', 'E-Mail'],
            ['einstellungen', 'Einstellungen'],
            ['sicherheit', 'Sicherheit'],
            ['datenschutz', 'Datenschutz'],
            ['protokoll', 'Protokoll'],
          ] as const
        ).map(([r, name]) => (
          <button key={r} role="tab" aria-selected={reiter === r} className={`reiter-knopf ${reiter === r ? 'an' : ''}`} onClick={() => {
              setReiter(r);
              if (r === 'benutzer') void ladeKonten();
            }}>
            {name}
          </button>
        ))}
      </div>
      {reiter === 'benutzer' && <BenutzerListe konten={konten} mailBereit={!!mail?.bereit} admin={admin} onGeaendert={() => void ladeKonten()} />}
      {reiter === 'einladen' && (
        <Einladen
          mailBereit={!!mail?.bereit}
          admin={admin}
          onFertig={() => {
            void ladeKonten();
          }}
        />
      )}
      {reiter === 'mail' && mail && <MailEinstellungen mail={mail} admin={admin} onGespeichert={setMail} />}
      {reiter === 'einstellungen' && <GlobaleEinstellungen admin={admin} />}
      {reiter === 'sicherheit' && <AdminSicherheit admin={admin} />}
      {reiter === 'datenschutz' && <AdminDatenschutz admin={admin} />}
      {reiter === 'protokoll' && <Protokoll konten={konten} admin={admin} />}
    </div>
  );
}

type AdminApi = <T>(methode: string, pfad: string, body?: unknown) => Promise<T>;

function Bestaetigung({ onOk }: { onOk: () => void }) {
  const z = useZustand();
  const [code, setCode] = useState('');
  const [fehler, setFehler] = useState('');
  const absenden = async (e: FormEvent) => {
    e.preventDefault();
    setFehler('');
    try {
      await api('POST', '/api/admin/bestaetigen', z.benutzer?.totp ? { code } : { passwort: code });
      setCode('');
      onOk();
    } catch (err) {
      setFehler((err as Error).message);
      setCode('');
    }
  };
  return (
    <div className="ansicht">
      <header className="ansicht-kopf">
        <h1>Verwaltung</h1>
      </header>
      <form className="formular karte-form" onSubmit={absenden}>
        <p className="hinweis">Zur Sicherheit bitte bestätigen. Die Bestätigung gilt 15 Minuten.</p>
        <div className="feld">
          <label htmlFor="adm-code">{z.benutzer?.totp ? 'Code aus der Authenticator-App' : 'Passwort'}</label>
          {z.benutzer?.totp ? (
            <input id="adm-code" inputMode="numeric" autoComplete="one-time-code" maxLength={7} value={code} onChange={(e) => setCode(e.target.value)} autoFocus />
          ) : (
            <input id="adm-code" type="password" autoComplete="current-password" value={code} onChange={(e) => setCode(e.target.value)} autoFocus />
          )}
        </div>
        {fehler && <p className="fehlertext">{fehler}</p>}
        <button className="knopf primaer" type="submit" disabled={!code}>
          Bestätigen
        </button>
      </form>
    </div>
  );
}

function LinkAnzeige({ l, onZu }: { l: LinkErgebnis; onZu: () => void }) {
  const kopieren = async () => {
    try {
      await navigator.clipboard.writeText(l.link);
      melde('Link kopiert');
    } catch {
      melde('Kopieren nicht möglich', 'fehler');
    }
  };
  return (
    <div className="link-ergebnis abschnitt-akzent">
      <p className="hinweis">
        Einmal-Link für <b>{l.fuer}</b>, gültig bis {zeit(l.ablauf)}.{' '}
        {l.gesendet ? 'Per E-Mail versendet.' : l.mailFehler ? `E-Mail fehlgeschlagen: ${l.mailFehler}` : 'Bitte selbst weitergeben (Teams, E-Mail).'}
      </p>
      {l.zweck === 'reset' && (
        <p className="hinweis warnung">Setzt die Person damit ein neues Passwort, werden alle Geräte abgemeldet und alle ihre API-Zugänge widerrufen.</p>
      )}
      <code className="link-text">{l.link}</code>
      <div className="knopf-gruppe umbruch">
        <button className="knopf" onClick={kopieren}>
          <Icon name="kopie" gross={16} /> Kopieren
        </button>
        <button className="knopf text" onClick={onZu}>
          Schließen
        </button>
      </div>
      <p className="hinweis leise">Der Link wird nur jetzt angezeigt. Ein neuer Link macht den alten ungültig.</p>
    </div>
  );
}

function StatusChips({ k }: { k: KontoZeile }) {
  return (
    <span className="chips">
      {k.admin && <span className="chip chip-prio">Admin</span>}
      {!k.aktiv ? <span className="chip chip-warn">gesperrt</span> : k.eingeladen ? <span className="chip chip-hinweis">eingeladen</span> : <span className="chip">aktiv</span>}
      {!k.eingeladen && (k.totp_aktiv ? <span className="chip chip-leise">2FA · {k.codesUebrig ?? 0} Codes</span> : <span className="chip chip-warn">ohne 2FA</span>)}
      {k.offenerLink && <span className="chip chip-hinweis">Link offen bis {zeit(k.offenerLink.ablauf)}</span>}
      {k.tokens > 0 && <span className="chip chip-leise">{k.tokens} API-Zugang{k.tokens === 1 ? '' : 'e'}</span>}
    </span>
  );
}

function BenutzerListe({ konten, mailBereit, admin, onGeaendert }: { konten: KontoZeile[]; mailBereit: boolean; admin: AdminApi; onGeaendert: () => void }) {
  const z = useZustand();
  const [link, setLink] = useState<LinkErgebnis | null>(null);
  const [offen, setOffen] = useState<number | null>(null);

  const aktion = async (fn: () => Promise<unknown>, ok?: string) => {
    try {
      await fn();
      if (ok) melde(ok);
      onGeaendert();
    } catch (err) {
      melde((err as Error).message, 'fehler');
    }
  };
  const neuerLink = (k: KontoZeile, senden: boolean) =>
    aktion(async () => {
      const r = await admin<Omit<LinkErgebnis, 'fuer'>>('POST', `/api/admin/benutzer/${k.id}/link`, { senden });
      setLink({ ...r, fuer: k.benutzername });
    });

  return (
    <>
      {link && <LinkAnzeige l={link} onZu={() => setLink(null)} />}
      <ul className="liste konten">
        {konten.map((k) => {
          const ich = k.benutzername === z.benutzer?.name;
          return (
            <li key={k.id} className={`zeile konto-zeile ${k.aktiv ? '' : 'inaktiv'}`}>
              <button className="konto-kopf" onClick={() => setOffen(offen === k.id ? null : k.id)} aria-expanded={offen === k.id}>
                <span className="zeile-text">
                  <span className="zeile-titel">
                    {k.anzeigename || k.benutzername} {k.anzeigename && <span className="leise">· {k.benutzername}</span>} {ich && <span className="leise">(du)</span>}
                  </span>
                  <span className="zeile-meta">
                    <StatusChips k={k} />
                    <span className="leise">
                      {k.email || 'keine E-Mail'} · letzte Anmeldung {zeit(k.letzte_anmeldung)} · {k.sitzungen} Gerät{k.sitzungen === 1 ? '' : 'e'}
                    </span>
                  </span>
                </span>
              </button>
              {offen === k.id && (
                <div className="konto-aktionen">
                  <KontoDaten k={k} admin={admin} onGespeichert={onGeaendert} />
                  <div className="knopf-gruppe umbruch">
                    {k.aktiv && (
                      <>
                        <button
                          className="knopf"
                          title={k.eingeladen ? undefined : 'Ein neues Passwort widerruft alle API-Zugänge der Person'}
                          onClick={() => (k.eingeladen || k.tokens === 0 || confirm(`${k.benutzername} hat ${k.tokens} aktive API-Zugänge. Setzt die Person ein neues Passwort, werden alle widerrufen. Link trotzdem erzeugen?`)) && neuerLink(k, false)}
                        >
                          {k.eingeladen ? 'Neuer Einladungslink' : 'Passwort-Reset-Link'}
                        </button>
                        {mailBereit && k.email && (
                          <button className="knopf" onClick={() => neuerLink(k, true)}>
                            … per E-Mail senden
                          </button>
                        )}
                      </>
                    )}
                    {!ich && k.totp_aktiv && (
                      <button
                        className="knopf"
                        onClick={() =>
                          confirm(`Zwei-Faktor-Anmeldung von ${k.benutzername} zurücksetzen? Alle Geräte werden abgemeldet, die Person richtet beim nächsten Anmelden neu ein. Nur tun, wenn die Identität geklärt ist.`) &&
                          aktion(() => admin('POST', `/api/admin/benutzer/${k.id}/totp-zuruecksetzen`), 'Zwei-Faktor zurückgesetzt')
                        }
                      >
                        2FA zurücksetzen
                      </button>
                    )}
                    {k.sitzungen > 0 && (
                      <button className="knopf" onClick={() => aktion(() => admin('POST', `/api/admin/benutzer/${k.id}/sitzungen-beenden`), 'Abgemeldet')}>
                        {ich ? 'Andere Geräte abmelden' : 'Überall abmelden'}
                      </button>
                    )}
                    {!ich && (
                      <button className="knopf" onClick={() => aktion(() => admin('POST', `/api/admin/benutzer/${k.id}/admin`, { admin: !k.admin }), 'Gespeichert')}>
                        {k.admin ? 'Admin-Recht entziehen' : 'Zum Admin machen'}
                      </button>
                    )}
                    {!ich &&
                      (k.aktiv ? (
                        <button className="knopf gefahr-leise" onClick={() => confirm(`${k.benutzername} sperren? Alle Sitzungen enden sofort.`) && aktion(() => admin('POST', `/api/admin/benutzer/${k.id}/sperren`), 'Gesperrt')}>
                          Sperren
                        </button>
                      ) : (
                        <>
                          <button className="knopf" onClick={() => aktion(() => admin('POST', `/api/admin/benutzer/${k.id}/entsperren`), 'Entsperrt')}>
                            Entsperren
                          </button>
                          <button
                            className="knopf gefahr-leise"
                            onClick={() => {
                              const name = prompt(`Konto ${k.benutzername} mit allen Aufgaben, Personen und Einstellungen endgültig löschen? Zur Bestätigung den Benutzernamen eingeben:`);
                              if (name !== null) void aktion(() => admin('DELETE', `/api/admin/benutzer/${k.id}`, { bestaetigung: name }), 'Konto gelöscht');
                            }}
                          >
                            Endgültig löschen
                          </button>
                        </>
                      ))}
                  </div>
                </div>
              )}
            </li>
          );
        })}
      </ul>
    </>
  );
}

function KontoDaten({ k, admin, onGespeichert }: { k: KontoZeile; admin: AdminApi; onGespeichert: () => void }) {
  const [anzeigename, setAnzeigename] = useState(k.anzeigename);
  const [email, setEmail] = useState(k.email);
  const speichern = async (e: FormEvent) => {
    e.preventDefault();
    try {
      await admin('PATCH', `/api/admin/benutzer/${k.id}`, { anzeigename, email });
      melde('Gespeichert');
      onGespeichert();
    } catch (err) {
      melde((err as Error).message, 'fehler');
    }
  };
  return (
    <form className="formular" onSubmit={speichern}>
      <div className="feld-reihe">
        <div className="feld">
          <label htmlFor={`an-${k.id}`}>Anzeigename</label>
          <input id={`an-${k.id}`} value={anzeigename} onChange={(e) => setAnzeigename(e.target.value)} />
        </div>
        <div className="feld">
          <label htmlFor={`em-${k.id}`}>E-Mail</label>
          <input id={`em-${k.id}`} type="email" value={email} onChange={(e) => setEmail(e.target.value)} />
        </div>
      </div>
      <button className="knopf klein" type="submit" disabled={anzeigename === k.anzeigename && email === k.email}>
        Speichern
      </button>
    </form>
  );
}

function Einladen({ mailBereit, admin, onFertig }: { mailBereit: boolean; admin: AdminApi; onFertig: () => void }) {
  const [benutzername, setBenutzername] = useState('');
  const [anzeigename, setAnzeigename] = useState('');
  const [email, setEmail] = useState('');
  const [istAdmin, setIstAdmin] = useState(false);
  const [senden, setSenden] = useState(mailBereit);
  const [link, setLink] = useState<LinkErgebnis | null>(null);

  const absenden = async (e: FormEvent) => {
    e.preventDefault();
    try {
      const r = await admin<Omit<LinkErgebnis, 'fuer'>>('POST', '/api/admin/benutzer', { benutzername, anzeigename, email: email || undefined, admin: istAdmin, senden: senden && !!email });
      setLink({ ...r, fuer: benutzername });
      setBenutzername('');
      setAnzeigename('');
      setEmail('');
      setIstAdmin(false);
      onFertig();
    } catch (err) {
      melde((err as Error).message, 'fehler');
    }
  };

  return (
    <>
      {link && <LinkAnzeige l={link} onZu={() => setLink(null)} />}
      <Abschnitt titel="Neues Konto" hinweis="Die Person setzt ihr Passwort selbst über den Einmal-Link und richtet danach die Zwei-Faktor-Anmeldung ein. Rollen kommen aus der Vorlage (Einstellungen).">
        <form className="formular" onSubmit={absenden}>
          <div className="feld-reihe">
            <div className="feld">
              <label htmlFor="ei-bn">Benutzername</label>
              <input id="ei-bn" autoCapitalize="none" autoCorrect="off" spellCheck={false} value={benutzername} onChange={(e) => setBenutzername(e.target.value)} required pattern="[A-Za-z0-9][A-Za-z0-9._-]{1,31}" />
            </div>
            <div className="feld">
              <label htmlFor="ei-an">Anzeigename</label>
              <input id="ei-an" value={anzeigename} onChange={(e) => setAnzeigename(e.target.value)} />
            </div>
          </div>
          <div className="feld">
            <label htmlFor="ei-em">E-Mail</label>
            <input id="ei-em" type="email" value={email} onChange={(e) => setEmail(e.target.value)} />
          </div>
          <label className="schalter">
            <input type="checkbox" checked={senden && !!email} disabled={!mailBereit || !email} onChange={(e) => setSenden(e.target.checked)} />
            <span>Einladung per E-Mail senden{!mailBereit && ' (E-Mail-Versand nicht eingerichtet)'}</span>
          </label>
          <label className="schalter">
            <input type="checkbox" checked={istAdmin} onChange={(e) => setIstAdmin(e.target.checked)} />
            <span>Admin</span>
          </label>
          <p className="hinweis">
            Neue Konten starten mit eingeschalteter Erinnerung per E-Mail, „Aufgaben von Kollegen empfangen“ und E-Mail bei neuen Zuweisungen. Die
            Person kann das jederzeit im Konto ändern.
          </p>
          <button className="knopf primaer" type="submit" disabled={!benutzername}>
            Einladen
          </button>
        </form>
      </Abschnitt>
    </>
  );
}

function MailEinstellungen({ mail, admin, onGespeichert }: { mail: MailKonfig; admin: AdminApi; onGespeichert: (m: MailKonfig) => void }) {
  const [k, setK] = useState(mail);
  const [passwort, setPasswort] = useState('');
  const [testAn, setTestAn] = useState('');
  const [laeuft, setLaeuft] = useState(false);
  const setze = (teil: Partial<MailKonfig>) => setK({ ...k, ...teil });

  const speichern = async (e: FormEvent) => {
    e.preventDefault();
    try {
      const { passwort_gesetzt: _p, bereit: _b, ...rest } = k;
      const neu = await admin<MailKonfig>('PUT', '/api/admin/mail', { ...rest, ...(passwort ? { passwort } : {}) });
      setPasswort('');
      setK(neu);
      onGespeichert(neu);
      melde('E-Mail-Einstellungen gespeichert');
    } catch (err) {
      melde((err as Error).message, 'fehler');
    }
  };
  const testen = async () => {
    setLaeuft(true);
    try {
      const r = await admin<{ an: string }>('POST', '/api/admin/mail/test', { an: testAn || undefined });
      melde(`Test-Mail an ${r.an} gesendet`);
    } catch (err) {
      melde((err as Error).message, 'fehler');
    } finally {
      setLaeuft(false);
    }
  };

  return (
    <>
      <Abschnitt titel="SMTP-Server" hinweis="Für Einladungen, Reset-Links und Sicherheitshinweise an die Benutzer. Das Passwort wird verschlüsselt gespeichert und nie angezeigt.">
        <form className="formular" onSubmit={speichern}>
          <label className="schalter">
            <input type="checkbox" checked={k.aktiv} onChange={(e) => setze({ aktiv: e.target.checked })} />
            <span>E-Mail-Versand aktiv</span>
          </label>
          <div className="feld-reihe">
            <div className="feld">
              <label htmlFor="m-host">Server</label>
              <input id="m-host" value={k.host} onChange={(e) => setze({ host: e.target.value })} />
            </div>
            <div className="feld feld-schmal">
              <label htmlFor="m-port">Port</label>
              <input id="m-port" inputMode="numeric" value={k.port} onChange={(e) => setze({ port: Number(e.target.value.replace(/\D/g, '')) || 0 })} />
            </div>
          </div>
          <div className="feld-reihe">
            <div className="feld">
              <label htmlFor="m-sich">Verschlüsselung</label>
              <select id="m-sich" value={k.sicherheit} onChange={(e) => setze({ sicherheit: e.target.value as MailKonfig['sicherheit'], port: e.target.value === 'tls' ? 465 : 587 })}>
                <option value="tls">TLS (Port 465)</option>
                <option value="starttls">STARTTLS (Port 587)</option>
              </select>
            </div>
            <div className="feld">
              <label htmlFor="m-kex">Schlüsselaustausch</label>
              <select id="m-kex" value={k.schluesselaustausch} onChange={(e) => setze({ schluesselaustausch: e.target.value as MailKonfig['schluesselaustausch'] })}>
                <option value="pq">nur quantensicher (ML-KEM)</option>
                <option value="klassisch">klassisch erlauben (Ausnahme)</option>
              </select>
            </div>
          </div>
          {k.schluesselaustausch === 'pq' ? (
            <p className="hinweis">Stand 13.12.2026 beherrscht smtp.ionos.de kein ML-KEM. Mit „nur quantensicher“ schlägt der Versand dort fehl.</p>
          ) : (
            <p className="hinweis">Ausnahme von der Vorgabe „nur quantensicher“, für IONOS freigegeben am 13.12.2026: ML-KEM wird zuerst angeboten, X25519 ist als Rückfall erlaubt.</p>
          )}
          <div className="feld-reihe">
            <div className="feld">
              <label htmlFor="m-user">Benutzer</label>
              <input id="m-user" autoComplete="off" value={k.benutzer} onChange={(e) => setze({ benutzer: e.target.value })} />
            </div>
            <div className="feld">
              <label htmlFor="m-pw">Passwort</label>
              <input id="m-pw" type="password" autoComplete="new-password" placeholder={k.passwort_gesetzt ? 'gespeichert, leer lassen = unverändert' : ''} value={passwort} onChange={(e) => setPasswort(e.target.value)} />
            </div>
          </div>
          <div className="feld-reihe">
            <div className="feld">
              <label htmlFor="m-abs">Absender-Adresse</label>
              <input id="m-abs" type="email" value={k.absender} onChange={(e) => setze({ absender: e.target.value })} />
            </div>
            <div className="feld">
              <label htmlFor="m-absn">Absender-Name</label>
              <input id="m-absn" value={k.absender_name} onChange={(e) => setze({ absender_name: e.target.value })} />
            </div>
          </div>
          <button className="knopf primaer" type="submit">
            Speichern
          </button>
        </form>
      </Abschnitt>
      <Abschnitt titel="Test" hinweis={k.bereit ? 'Leer lassen = an deine eigene Adresse aus dem Konto.' : 'Erst aktivieren und vollständig speichern.'}>
        <div className="mit-knopf">
          <input type="email" placeholder="Empfänger (optional)" value={testAn} onChange={(e) => setTestAn(e.target.value)} />
          <button className="knopf" disabled={!k.bereit || laeuft} onClick={testen}>
            Test-Mail senden
          </button>
        </div>
      </Abschnitt>
    </>
  );
}

function GlobaleEinstellungen({ admin }: { admin: AdminApi }) {
  const [g, setG] = useState<Globale | null>(null);
  useEffect(() => {
    admin<Globale>('GET', '/api/admin/einstellungen').then(setG).catch(() => {});
  }, []);
  if (!g) return null;
  const speichern = async (teil: Partial<Globale>) => {
    try {
      setG(await admin<Globale>('PUT', '/api/admin/einstellungen', teil));
      melde('Gespeichert');
    } catch (err) {
      melde((err as Error).message, 'fehler');
    }
  };
  const zahl = (feld: keyof Omit<Globale, 'rollen_vorlage'>, label: string, min: number, max: number, einheit: string) => (
    <div className="feld">
      <label htmlFor={`g-${feld}`}>
        {label} ({min}–{max} {einheit})
      </label>
      <input
        id={`g-${feld}`}
        type="number"
        min={min}
        max={max}
        defaultValue={g[feld]}
        onBlur={(e) => Number(e.target.value) !== g[feld] && speichern({ [feld]: Number(e.target.value) })}
      />
    </div>
  );
  return (
    <>
      <Abschnitt titel="Sicherheit">
        <div className="feld-reihe umbruch">
          {zahl('einladung_stunden', 'Gültigkeit Einmal-Links', 1, 336, 'Std.')}
          {zahl('sitzung_tage', 'Sitzungsdauer', 1, 365, 'Tage')}
        </div>
        <div className="feld-reihe umbruch">
          {zahl('passwort_min', 'Mindestlänge Passwort', 10, 64, 'Zeichen')}
          {zahl('protokoll_tage', 'Aufbewahrung Protokoll', 30, 730, 'Tage')}
        </div>
        <p className="hinweis">Eine kürzere Sitzungsdauer gilt für neue Anmeldungen. Zwei-Faktor-Anmeldung ist im Betrieb immer Pflicht.</p>
      </Abschnitt>
      <Abschnitt titel="Rollen-Vorlage für neue Konten" hinweis="Jede Person kann ihre Rollen danach selbst anpassen.">
        <RollenEditor start={g.rollen_vorlage} onSpeichern={async (r) => speichern({ rollen_vorlage: r })} />
      </Abschnitt>
      <DashboardVorlagen admin={admin} />
      <ZielkartenStammdaten />
    </>
  );
}

/** Bibliotheksziel im Formular: Zielwert als Zahl und Einheit statt „20 Punkte“. */
type BibEdit = Omit<BibliotheksZiel, 'zielwert_beispiel'> & { wert: string; einheit: string; schluessel: number; offen?: boolean };
let bibZaehler = 0;
const LEERES_BIB_ZIEL: BibliotheksZiel = { bereich: '', ziel: '', zieltyp: 'menge', messgroesse_nachweis: '', zielwert_beispiel: '', stufe_120: '', stufe_100: '', stufe_50: '' };
function zuBibEdit(b: BibliotheksZiel): BibEdit {
  const { zielwert_beispiel, ...rest } = b;
  // wie zielwertAus auf dem Server; ohne Zahl bleibt der Text in der Einheit stehen, damit nichts verloren geht
  const m = /^\s*(\d+(?:[.,]\d+)?)\s*(.*)$/.exec(zielwert_beispiel ?? '');
  return { ...rest, wert: m ? m[1] : '', einheit: m ? m[2].trim() : (zielwert_beispiel ?? '').trim(), schluessel: ++bibZaehler };
}
function ausBibEdit(b: BibEdit): BibliotheksZiel {
  const wert = b.zieltyp === 'menge' ? b.wert.trim() : '';
  const einheit = b.zieltyp === 'menge' ? b.einheit.trim() : '';
  return {
    bereich: b.bereich.trim(),
    ziel: b.ziel.trim(),
    zieltyp: b.zieltyp,
    messgroesse_nachweis: b.messgroesse_nachweis.trim(),
    zielwert_beispiel: wert ? `${wert} ${einheit}`.trim() : einheit,
    stufe_120: b.stufe_120.trim(),
    stufe_100: b.stufe_100.trim(),
    stufe_50: b.stufe_50.trim(),
  };
}

/** Zielkarten: Bereiche, Punktekatalog und Zielbibliothek, global für alle Benutzer (enthalten keine Personendaten). */
function ZielkartenStammdaten() {
  const an = useFunktion('zielkarten');
  const [s, setS] = useState<Stammdaten | null>(null);
  const [bereiche, setBereiche] = useState('');
  // Punkte als Text, damit „1,5“ beim Tippen stehen bleibt
  const [katalog, setKatalog] = useState<(Omit<PunkteArt, 'punkte'> & { punkte: string })[]>([]);
  const [bib, setBib] = useState<BibEdit[]>([]);
  const [bibliothek, setBibliothek] = useState('');
  const [fehler, setFehler] = useState('');
  const [laeuft, setLaeuft] = useState(false);
  const uebernehmen = (x: Stammdaten) => {
    setS(x);
    setBereiche(x.bereiche.join('\n'));
    setKatalog(x.punktekatalog.map((p) => ({ ...p, punkte: String(p.punkte).replace('.', ',') })));
    setBib(x.zielbibliothek.map(zuBibEdit));
    setBibliothek(JSON.stringify(x.zielbibliothek, null, 2));
  };
  useEffect(() => {
    if (an) ladeStammdaten().then(uebernehmen).catch((err) => setFehler((err as Error).message));
  }, [an]);

  const titel = 'Zielkarten-Stammdaten';
  if (!an)
    return (
      <Abschnitt titel={titel}>
        <p className="hinweis">Die Funktion Zielkarten ist in deinem Konto ausgeschaltet. Zum Pflegen unter Einstellungen → Funktionen einschalten.</p>
      </Abschnitt>
    );
  if (!s)
    return (
      <Abschnitt titel={titel}>
        <p className="hinweis">{fehler || 'Lädt …'}</p>
      </Abschnitt>
    );

  /** Zielbibliothek aus dem Formular prüfen. */
  const pruefeBibliothek = (): BibliotheksZiel[] | string => {
    const liste: BibliotheksZiel[] = [];
    for (const [i, b] of bib.entries()) {
      if (!b.ziel.trim()) return `Ziel ${i + 1} in der Bibliothek: Bitte das Ziel beschreiben.`;
      const wert = b.wert.trim();
      // wie zielwertAus auf dem Server: Zahl mit höchstens einem Dezimaltrenner, ohne Tausenderpunkte
      if (b.zieltyp === 'menge' && wert && (!/^\d+(?:[.,]\d+)?$/.test(wert) || Number(wert.replace(',', '.')) <= 0))
        return `Ziel ${i + 1} („${b.ziel.trim()}“): Der Zielwert muss eine Zahl größer 0 sein.`;
      liste.push(ausBibEdit(b));
    }
    return liste;
  };

  /** JSON aus dem Import-Feld prüfen: Liste von Zielen mit Bereich, Ziel und Zieltyp menge/stufe. */
  const pruefeJson = (): BibliotheksZiel[] | string => {
    let daten: unknown;
    try {
      daten = JSON.parse(bibliothek || '[]');
    } catch (err) {
      return `Zielbibliothek ist kein gültiges JSON: ${(err as Error).message}`;
    }
    if (!Array.isArray(daten)) return 'Die Zielbibliothek muss eine Liste sein: [ { … }, { … } ].';
    const text = ['bereich', 'ziel', 'messgroesse_nachweis', 'zielwert_beispiel', 'stufe_120', 'stufe_100', 'stufe_50'] as const;
    const liste: BibliotheksZiel[] = [];
    for (const [i, x] of daten.entries()) {
      if (!x || typeof x !== 'object') return `Eintrag ${i + 1} ist kein Objekt.`;
      const o = x as Record<string, unknown>;
      if (typeof o.ziel !== 'string' || !o.ziel.trim()) return `Eintrag ${i + 1}: „ziel“ fehlt.`;
      if (o.zieltyp !== 'menge' && o.zieltyp !== 'stufe') return `Eintrag ${i + 1}: „zieltyp“ muss "menge" oder "stufe" sein.`;
      for (const f of text) if (o[f] !== undefined && typeof o[f] !== 'string') return `Eintrag ${i + 1}: „${f}“ muss Text sein.`;
      liste.push({
        bereich: String(o.bereich ?? ''),
        ziel: o.ziel.trim(),
        zieltyp: o.zieltyp,
        messgroesse_nachweis: String(o.messgroesse_nachweis ?? ''),
        zielwert_beispiel: String(o.zielwert_beispiel ?? ''),
        stufe_120: String(o.stufe_120 ?? ''),
        stufe_100: String(o.stufe_100 ?? ''),
        stufe_50: String(o.stufe_50 ?? ''),
      });
    }
    return liste;
  };
  /** JSON-Import ins Formular übernehmen (gespeichert wird erst mit „Speichern“). */
  const jsonUebernehmen = () => {
    const liste = pruefeJson();
    if (typeof liste === 'string') {
      setFehler(liste);
      return;
    }
    setFehler('');
    setBib(liste.map(zuBibEdit));
    melde(`${liste.length} Ziele ins Formular übernommen, noch nicht gespeichert`);
  };
  const setzeBib = (i: number, teil: Partial<BibEdit>) => setBib(bib.map((b, j) => (j === i ? { ...b, ...teil } : b)));
  const verschiebeBib = (i: number, r: -1 | 1) => {
    const j = i + r;
    if (j < 0 || j >= bib.length) return;
    const neu = [...bib];
    [neu[i], neu[j]] = [neu[j], neu[i]];
    setBib(neu);
  };
  const bereichsListe = [...new Set(bereiche.split('\n').map((b) => b.trim()).filter(Boolean))];

  const pruefen = (): Stammdaten | null => {
    const bibListe = pruefeBibliothek();
    if (typeof bibListe === 'string') {
      setFehler(bibListe);
      return null;
    }
    const arten: PunkteArt[] = katalog
      .map((p) => ({ ...p, art: p.art.trim(), was_zaehlt: p.was_zaehlt.trim(), punkte: p.punkte.trim() ? Number(p.punkte.trim().replace(',', '.')) : Number.NaN }))
      .filter((p) => p.art);
    if (arten.some((p) => !Number.isFinite(p.punkte) || p.punkte < 0)) {
      setFehler('Punkte im Katalog müssen Zahlen ab 0 sein.');
      return null;
    }
    if (new Set(arten.map((p) => p.art.toLowerCase())).size !== arten.length) {
      setFehler('Jede Art darf im Punktekatalog nur einmal vorkommen.');
      return null;
    }
    setFehler('');
    return { bereiche: bereichsListe, punktekatalog: arten, zielbibliothek: bibListe };
  };

  const speichern = async () => {
    const neu = pruefen();
    if (!neu) return;
    setLaeuft(true);
    try {
      uebernehmen(await speichereStammdaten(neu));
      melde('Zielkarten-Stammdaten gespeichert');
    } catch (err) {
      setFehler((err as Error).message);
    } finally {
      setLaeuft(false);
    }
  };
  const setzeArt = (i: number, teil: Partial<(typeof katalog)[number]>) => setKatalog(katalog.map((p, j) => (j === i ? { ...p, ...teil } : p)));

  return (
    <Abschnitt titel={titel} hinweis="Gelten für alle Benutzer. Ein geänderter Punktwert gilt nur für neue Nachweise, erfasste behalten ihren Wert.">
      <div className="feld">
        <label htmlFor="zk-st-bereiche">Bereiche (eine Zeile je Bereich)</label>
        <textarea id="zk-st-bereiche" rows={6} value={bereiche} onChange={(e) => setBereiche(e.target.value)} />
      </div>
      <div className="feld">
        <label>Punktekatalog</label>
        <div className="zk-katalog-rahmen">
          <table className="zk-katalog">
            <thead>
              <tr>
                <th scope="col">Art</th>
                <th scope="col">Punkte</th>
                <th scope="col">Was zählt</th>
                <th scope="col">Aktiv</th>
                <th scope="col" aria-label="Entfernen" />
              </tr>
            </thead>
            <tbody>
              {katalog.map((p, i) => (
                <tr key={i}>
                  <td>
                    <input aria-label={`Art ${i + 1}`} value={p.art} maxLength={120} onChange={(e) => setzeArt(i, { art: e.target.value })} />
                  </td>
                  <td className="zk-katalog-punkte">
                    <input aria-label={`Punkte ${i + 1}`} inputMode="decimal" value={p.punkte} onChange={(e) => setzeArt(i, { punkte: e.target.value })} />
                  </td>
                  <td>
                    <input aria-label={`Was zählt ${i + 1}`} value={p.was_zaehlt} maxLength={500} onChange={(e) => setzeArt(i, { was_zaehlt: e.target.value })} />
                  </td>
                  <td className="zk-mitte">
                    <input type="checkbox" aria-label={`Art ${i + 1} aktiv`} checked={p.aktiv !== false} onChange={(e) => setzeArt(i, { aktiv: e.target.checked })} />
                  </td>
                  <td>
                    <button className="icon-knopf leise" onClick={() => setKatalog(katalog.filter((_, j) => j !== i))} aria-label={`Art ${p.art || i + 1} entfernen`} title="Entfernen">
                      <Icon name="papierkorb" gross={14} />
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <button className="knopf klein zk-katalog-neu" onClick={() => setKatalog([...katalog, { art: '', punkte: '1', was_zaehlt: '' }])}>
          <Icon name="plus" gross={14} /> Art
        </button>
      </div>
      <div className="feld">
        <label>Zielbibliothek ({bib.length} Ziele)</label>
        <span className="leise">Zielwerte sind Vorschläge für neue Ziele aus der Bibliothek. Bestehende Zielkarten ändern sich dadurch nicht.</span>
        <ul className="zk-bib-liste">
          {bib.map((b, i) => (
            <li key={b.schluessel}>
              <details className="zk-bib-eintrag" open={b.offen} onToggle={(e) => setzeBib(i, { offen: (e.target as HTMLDetailsElement).open })}>
                <summary>
                  <span className="zk-bib-ziel">{b.ziel || 'Neues Ziel'}</span>
                  <span className="leise">
                    {b.bereich || 'ohne Bereich'} · {b.zieltyp === 'menge' ? `Zielwert ${`${b.wert} ${b.einheit}`.trim() || '–'}` : 'Stufenziel'}
                  </span>
                </summary>
                <div className="feld-reihe umbruch">
                  <div className="feld">
                    <label htmlFor={`zk-bib-bereich-${i}`}>Bereich</label>
                    <select id={`zk-bib-bereich-${i}`} value={b.bereich} onChange={(e) => setzeBib(i, { bereich: e.target.value })}>
                      <option value="">ohne Bereich</option>
                      {[...new Set([...bereichsListe, ...(b.bereich ? [b.bereich] : [])])].map((x) => (
                        <option key={x} value={x}>
                          {x}
                        </option>
                      ))}
                    </select>
                  </div>
                  <div className="feld zk-feld-schmal">
                    <label htmlFor={`zk-bib-typ-${i}`}>Zieltyp</label>
                    <select id={`zk-bib-typ-${i}`} value={b.zieltyp} onChange={(e) => setzeBib(i, { zieltyp: e.target.value as BibEdit['zieltyp'] })}>
                      <option value="menge">Menge</option>
                      <option value="stufe">Stufe</option>
                    </select>
                  </div>
                </div>
                <div className="feld">
                  <label htmlFor={`zk-bib-ziel-${i}`}>Ziel</label>
                  <input id={`zk-bib-ziel-${i}`} value={b.ziel} maxLength={300} onChange={(e) => setzeBib(i, { ziel: e.target.value })} />
                </div>
                <div className="feld">
                  <label htmlFor={`zk-bib-mess-${i}`}>Messgröße / Nachweis</label>
                  <input id={`zk-bib-mess-${i}`} value={b.messgroesse_nachweis} maxLength={500} onChange={(e) => setzeBib(i, { messgroesse_nachweis: e.target.value })} />
                </div>
                {b.zieltyp === 'menge' ? (
                  <div className="feld-reihe">
                    <div className="feld zk-feld-schmal">
                      <label htmlFor={`zk-bib-wert-${i}`}>Zielwert</label>
                      <input id={`zk-bib-wert-${i}`} inputMode="decimal" value={b.wert} onChange={(e) => setzeBib(i, { wert: e.target.value })} />
                    </div>
                    <div className="feld zk-feld-schmal">
                      <label htmlFor={`zk-bib-einheit-${i}`}>Einheit</label>
                      <input id={`zk-bib-einheit-${i}`} value={b.einheit} maxLength={100} placeholder="z. B. Punkte" onChange={(e) => setzeBib(i, { einheit: e.target.value })} />
                    </div>
                  </div>
                ) : (
                  <div className="zk-gw-stufen">
                    {(
                      [
                        ['stufe_120', 'Stufe 120 %'],
                        ['stufe_100', 'Stufe 100 %'],
                        ['stufe_50', 'Stufe 50 %'],
                      ] as const
                    ).map(([f, label]) => (
                      <div className="feld" key={f}>
                        <label htmlFor={`zk-bib-${f}-${i}`}>{label}</label>
                        <input id={`zk-bib-${f}-${i}`} value={b[f]} maxLength={500} onChange={(e) => setzeBib(i, { [f]: e.target.value })} />
                      </div>
                    ))}
                  </div>
                )}
                <div className="zk-bib-werkzeuge">
                  <button className="icon-knopf leise" onClick={() => verschiebeBib(i, -1)} disabled={i === 0} aria-label="Nach oben" title="Nach oben">
                    <Icon name="hoch" gross={14} />
                  </button>
                  <button className="icon-knopf leise" onClick={() => verschiebeBib(i, 1)} disabled={i === bib.length - 1} aria-label="Nach unten" title="Nach unten">
                    <Icon name="runter" gross={14} />
                  </button>
                  <button className="icon-knopf leise" onClick={() => setBib(bib.filter((_, j) => j !== i))} aria-label={`Ziel ${b.ziel || i + 1} entfernen`} title="Entfernen">
                    <Icon name="papierkorb" gross={14} />
                  </button>
                </div>
              </details>
            </li>
          ))}
        </ul>
        <button className="knopf klein zk-katalog-neu" onClick={() => setBib([...bib, { ...zuBibEdit(LEERES_BIB_ZIEL), offen: true }])}>
          <Icon name="plus" gross={14} /> Ziel
        </button>
        <details
          className="zk-bib-json"
          onToggle={(e) => {
            // beim Öffnen den aktuellen Stand des Formulars zeigen
            if ((e.target as HTMLDetailsElement).open) setBibliothek(JSON.stringify(bib.map(ausBibEdit), null, 2));
          }}
        >
          <summary className="leise">Als JSON bearbeiten (Import und Export)</summary>
          <textarea id="zk-st-bib" aria-label="Zielbibliothek als JSON" className="zk-json" rows={12} spellCheck={false} value={bibliothek} onChange={(e) => setBibliothek(e.target.value)} />
          <span className="leise">
            Liste von Zielen mit bereich, ziel, zieltyp ("menge" oder "stufe"), messgroesse_nachweis, zielwert_beispiel, stufe_120, stufe_100, stufe_50.
          </span>
          <div>
            <button className="knopf klein" onClick={jsonUebernehmen}>
              JSON ins Formular übernehmen
            </button>
          </div>
        </details>
      </div>
      {fehler && <p className="fehlertext">{fehler}</p>}
      <div className="knopf-gruppe umbruch">
        <button className="knopf primaer" onClick={() => void speichern()} disabled={laeuft}>
          Speichern
        </button>
        <button className="knopf" onClick={() => pruefen() && melde('Stammdaten sind gültig')}>
          Prüfen
        </button>
        <button className="knopf text" onClick={() => uebernehmen(s)}>
          Verwerfen
        </button>
      </div>
    </Abschnitt>
  );
}

/** Welche Dashboard-Vorlagen neue Konten bekommen; eigene Dashboards als Vorlage freigeben (nur Aufbau). */
function DashboardVorlagen({ admin }: { admin: AdminApi }) {
  const { dashboards } = useZustand();
  const [d, setD] = useState<{ vorlagen: DashboardVorlage[]; neu: string[] } | null>(null);
  useEffect(() => {
    admin<{ vorlagen: DashboardVorlage[]; neu: string[] }>('GET', '/api/admin/dashboard-vorlagen').then(setD).catch(() => {});
  }, []);
  if (!d) return null;
  const ausfuehren = async (methode: string, pfad: string, body: unknown, meldung: string) => {
    try {
      setD(await admin<{ vorlagen: DashboardVorlage[]; neu: string[] }>(methode, pfad, body));
      melde(meldung);
    } catch (err) {
      melde((err as Error).message, 'fehler');
    }
  };
  const umschalten = (id: string) =>
    ausfuehren('PUT', '/api/admin/dashboard-vorlagen', { neu: d.neu.includes(id) ? d.neu.filter((x) => x !== id) : [...d.neu, id] }, 'Gespeichert');
  const freigegeben = (id: string) => d.vorlagen.some((v) => v.id === `admin-${id}`.slice(0, 40));
  return (
    <Abschnitt
      titel="Dashboard-Vorlagen für neue Konten"
      hinweis="Neue Konten bekommen die angehakten Vorlagen als eigene Dashboards. Alle Vorlagen stehen jedem Konto unter „Dashboards → Aus Vorlage“ zur Verfügung. Vorlagen enthalten nur den Aufbau, keine Aufgaben."
    >
      <ul className="liste">
        {d.vorlagen.map((v) => (
          <li key={v.id} className="zeile">
            <label className="schalter" style={{ flex: 1, padding: '8px 12px' }}>
              <input type="checkbox" checked={d.neu.includes(v.id)} onChange={() => void umschalten(v.id)} />
              <span>
                <b>{v.name}</b> {v.herkunft === 'admin' && <span className="chip chip-leise">eigene</span>}
                <br />
                <span className="leise">{v.bausteine.map((b) => b.titel).join(' · ') || 'leer'}</span>
              </span>
            </label>
            {v.herkunft === 'admin' && (
              <button
                className="knopf text gefahr-leise"
                style={{ marginRight: 12 }}
                onClick={() => void ausfuehren('DELETE', `/api/admin/dashboard-vorlagen/${encodeURIComponent(v.id)}`, undefined, `„${v.name}“ ist keine Vorlage mehr`)}
              >
                Entfernen
              </button>
            )}
          </li>
        ))}
      </ul>
      <h4 className="leise" style={{ margin: '14px 0 6px' }}>
        Eigene Dashboards freigeben
      </h4>
      <p className="hinweis">Personen in den Filtern werden dabei entfernt, weil sie nur in deinem Konto gelten. Erneutes Freigeben aktualisiert die Vorlage.</p>
      {dashboards.length ? (
        <div className="knopf-gruppe umbruch">
          {dashboards.map((x) => (
            <button key={x.id} className="knopf klein" onClick={() => void ausfuehren('POST', '/api/admin/dashboard-vorlagen', { dashboard: x.id }, `„${x.name}“ als Vorlage freigegeben`)}>
              {freigegeben(x.id) ? '↻' : '+'} {x.name}
            </button>
          ))}
        </div>
      ) : (
        <p className="leer">Du hast noch keine eigenen Dashboards.</p>
      )}
    </Abschnitt>
  );
}

function Protokoll({ konten, admin }: { konten: KontoZeile[]; admin: AdminApi }) {
  const [benutzer, setBenutzer] = useState<number | ''>('');
  const [liste, setListe] = useState<ProtokollEintrag[]>([]);
  const [ende, setEnde] = useState(false);
  const laden = async (weiter = false) => {
    const q = new URLSearchParams();
    if (benutzer) q.set('benutzer', String(benutzer));
    if (weiter && liste.length) q.set('vor', String(liste[liste.length - 1].id));
    try {
      const neu = await admin<ProtokollEintrag[]>('GET', `/api/admin/protokoll?${q}`);
      setListe(weiter ? [...liste, ...neu] : neu);
      setEnde(neu.length < 200);
    } catch (err) {
      melde((err as Error).message, 'fehler');
    }
  };
  useEffect(() => {
    void laden();
  }, [benutzer]);
  return (
    <Abschnitt titel="Sicherheitsprotokoll">
      <div className="feld">
        <select value={benutzer} onChange={(e) => setBenutzer(e.target.value ? Number(e.target.value) : '')} aria-label="Benutzer filtern">
          <option value="">Alle Benutzer</option>
          {konten.map((k) => (
            <option key={k.id} value={k.id}>
              {k.benutzername}
            </option>
          ))}
        </select>
      </div>
      <ProtokollListe eintraege={liste} mitBenutzer />
      {!ende && liste.length > 0 && (
        <button className="knopf" onClick={() => laden(true)}>
          Ältere laden
        </button>
      )}
    </Abschnitt>
  );
}
