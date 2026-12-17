// Verwaltung → Sicherheit: Hinweise, Übersicht je Konto (Tabelle, auf schmalen Bildschirmen Karten) und
// die Schalter für die Admin-Mails. Keine Inhalte der Benutzer, keine Geheimnisse. Siehe KONZEPT.md 21.5.

import { useEffect, useState } from 'react';
import { melde } from './store.ts';
import { zeit } from './Konto.tsx';
import { Abschnitt, Leer } from './ui.tsx';
import './sicherheit.css';

type AdminApi = <T>(methode: string, pfad: string, body?: unknown) => Promise<T>;

interface TokenInfo {
  id: number;
  name: string;
  rechte: string[];
  created_at: string;
  last_used_at: string | null;
  expires_at: string | null;
}

interface KontoSicherheit {
  id: number;
  benutzername: string;
  anzeigename: string;
  admin: boolean;
  aktiv: boolean;
  eingeladen: boolean;
  email: boolean;
  zwei_faktor: boolean;
  rest_codes: number | null;
  letzte_anmeldung: string | null;
  fehlversuche_24h: number;
  fehlversuche_7t: number;
  gesperrt_7t: number;
  sitzungen: number;
  tokens: TokenInfo[];
  einladung: { zweck: string; ablauf: string } | null;
}

interface Hinweis {
  art: string;
  user_id: number;
  token_id?: number;
  text: string;
}

interface Alarme {
  sperre: boolean;
  admin: boolean;
  wochenbericht: boolean;
}

interface Uebersicht {
  stand: string;
  konten: KontoSicherheit[];
  hinweise: Hinweis[];
  alarme: Alarme;
  mail_bereit: boolean;
}

const datum = (iso: string | null) => (iso ? new Date(iso).toLocaleDateString('de-DE', { dateStyle: 'medium' }) : '–');

function KontoName({ k }: { k: KontoSicherheit }) {
  return (
    <>
      <b>{k.anzeigename || k.benutzername}</b>
      {k.anzeigename && <span className="leise"> · {k.benutzername}</span>}{' '}
      {k.admin && <span className="chip chip-prio">Admin</span>} {!k.aktiv && <span className="chip chip-warn">gesperrt</span>}
      {k.aktiv && k.eingeladen && <span className="chip chip-hinweis">eingeladen</span>}
    </>
  );
}

function ZweiFaktor({ k }: { k: KontoSicherheit }) {
  if (k.eingeladen) return <span className="leise">–</span>;
  if (!k.zwei_faktor) return <span className="chip chip-warn">aus</span>;
  const wenig = (k.rest_codes ?? 0) <= 2;
  return (
    <span className={`chip ${wenig ? 'chip-warn' : 'chip-leise'}`}>
      an · {k.rest_codes ?? 0} Code{k.rest_codes === 1 ? '' : 's'}
    </span>
  );
}

function Fehlversuche({ k }: { k: KontoSicherheit }) {
  const warn = k.fehlversuche_24h > 0 || k.gesperrt_7t > 0;
  return (
    <span className={warn ? 'sich-warn' : undefined}>
      {k.fehlversuche_24h} / {k.fehlversuche_7t}
      {k.gesperrt_7t > 0 && ` · ${k.gesperrt_7t}× gesperrt`}
    </span>
  );
}

function Tokens({ k }: { k: KontoSicherheit }) {
  if (!k.tokens.length) return <span className="leise">keine</span>;
  return (
    <ul className="sich-tokens">
      {k.tokens.map((t) => (
        <li key={t.id}>
          <b>{t.name}</b> <span className="leise">({t.rechte.join(', ')})</span>
          <br />
          <span className="leise">
            angelegt {datum(t.created_at)} · zuletzt {t.last_used_at ? datum(t.last_used_at) : 'nie'} · {t.expires_at ? `läuft ab ${datum(t.expires_at)}` : 'unbefristet'}
          </span>
        </li>
      ))}
    </ul>
  );
}

const einladungText = (k: KontoSicherheit) =>
  k.einladung ? `${k.einladung.zweck === 'einladung' ? 'Einladung' : 'Passwort-Link'} bis ${zeit(k.einladung.ablauf)}` : '–';

export function AdminSicherheit({ admin }: { admin: AdminApi }) {
  const [u, setU] = useState<Uebersicht | null>(null);
  const [fehler, setFehler] = useState('');

  const laden = () =>
    admin<Uebersicht>('GET', '/api/admin/sicherheit')
      .then((x) => {
        setU(x);
        setFehler('');
      })
      .catch((err) => setFehler((err as Error).message));
  useEffect(() => {
    void laden();
  }, []);

  if (fehler) return <p className="fehlertext">{fehler}</p>;
  if (!u) return <div aria-busy="true" />;

  const schalte = async (teil: Partial<Alarme>) => {
    try {
      const a = await admin<Alarme>('PUT', '/api/admin/sicherheit/alarme', teil);
      setU({ ...u, alarme: a });
      melde('Gespeichert');
    } catch (err) {
      melde((err as Error).message, 'fehler');
    }
  };

  const schalter = (feld: keyof Alarme, titel: string, text: string) => (
    <label className="schalter">
      <input type="checkbox" checked={u.alarme[feld]} onChange={(e) => void schalte({ [feld]: e.target.checked })} />
      <span>
        <strong>{titel}</strong>
        <span className="hinweis">{text}</span>
      </span>
    </label>
  );

  return (
    <div className="sicherheit">
      <Abschnitt titel="Hinweise" anzahl={u.hinweise.length} akzent={u.hinweise.length > 0}>
        {u.hinweise.length ? (
          <ul className="sich-hinweise">
            {u.hinweise.map((h, i) => (
              <li key={`${h.art}-${h.user_id}-${h.token_id ?? i}`}>{h.text}</li>
            ))}
          </ul>
        ) : (
          <Leer>Keine Hinweise. Alle Konten sehen gut aus.</Leer>
        )}
      </Abschnitt>

      <Abschnitt titel="Konten" anzahl={u.konten.length} hinweis={`Stand ${zeit(u.stand)}. Fehlversuche: letzte 24 Stunden / 7 Tage.`}>
        <div className="sich-tabelle-rahmen">
          <table className="sich-tabelle">
            <thead>
              <tr>
                <th scope="col">Konto</th>
                <th scope="col">Zwei-Faktor</th>
                <th scope="col">Letzte Anmeldung</th>
                <th scope="col">Fehlversuche</th>
                <th scope="col">Sitzungen</th>
                <th scope="col">API-Zugänge</th>
                <th scope="col">Einladung</th>
              </tr>
            </thead>
            <tbody>
              {u.konten.map((k) => (
                <tr key={k.id} className={k.aktiv ? undefined : 'inaktiv'}>
                  <td>
                    <KontoName k={k} />
                  </td>
                  <td>
                    <ZweiFaktor k={k} />
                  </td>
                  <td>{zeit(k.letzte_anmeldung)}</td>
                  <td>
                    <Fehlversuche k={k} />
                  </td>
                  <td>{k.sitzungen}</td>
                  <td>
                    <Tokens k={k} />
                  </td>
                  <td>{einladungText(k)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>

        <ul className="sich-karten">
          {u.konten.map((k) => (
            <li key={k.id} className={`sich-karte ${k.aktiv ? '' : 'inaktiv'}`}>
              <div className="sich-karte-kopf">
                <KontoName k={k} />
              </div>
              <dl>
                <dt>Zwei-Faktor</dt>
                <dd>
                  <ZweiFaktor k={k} />
                </dd>
                <dt>Letzte Anmeldung</dt>
                <dd>{zeit(k.letzte_anmeldung)}</dd>
                <dt>Fehlversuche (24 h / 7 Tage)</dt>
                <dd>
                  <Fehlversuche k={k} />
                </dd>
                <dt>Sitzungen</dt>
                <dd>{k.sitzungen}</dd>
                <dt>API-Zugänge</dt>
                <dd>
                  <Tokens k={k} />
                </dd>
                {k.einladung && (
                  <>
                    <dt>Einladung</dt>
                    <dd>{einladungText(k)}</dd>
                  </>
                )}
              </dl>
            </li>
          ))}
        </ul>
      </Abschnitt>

      <Abschnitt
        titel="Mails an die Admins"
        hinweis={
          u.mail_bereit
            ? 'Gehen an alle Admins mit hinterlegter E-Mail-Adresse. Die App prüft alle 10 Minuten.'
            : 'Der Mail-Versand ist noch nicht eingerichtet (Reiter E-Mail). Bis dahin werden keine Mails verschickt.'
        }
      >
        {schalter('sperre', 'Sperren und Fehlversuche', 'Konto oder IP-Adresse wegen Fehlversuchen gesperrt oder mehr als 10 Fehlversuche in einer Stunde; je Konto bzw. IP höchstens eine Mail pro Stunde.')}
        {schalter('admin', 'Änderungen an Konten', 'Admin-Recht vergeben oder entzogen, Sicherung eingespielt, Konto durch einen Admin gelöscht. Selbst gelöschte Konten meldet die App immer.')}
        {schalter('wochenbericht', 'Wochenbericht', 'Montags ab 7 Uhr: Anmeldungen, Fehlversuche und die Hinweise von oben.')}
      </Abschnitt>
    </div>
  );
}
