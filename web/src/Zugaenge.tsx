// Einstellungen → API-Zugänge: persönliche Tokens für Programme und den MCP-Server.

import { useEffect, useState, type FormEvent } from 'react';
import { legeApiZugangAn, listeApiZugaenge, melde, widerrufeApiZugang, type ApiRecht, type ApiZugang } from './store.ts';
import { Icon } from './ui.tsx';

const RECHTE: { recht: ApiRecht; name: string; hinweis: string }[] = [
  { recht: 'lesen', name: 'Lesen', hinweis: 'Aufgaben, Personen, Verlauf' },
  { recht: 'schreiben', name: 'Schreiben', hinweis: 'anlegen, ändern, erledigen, Verlauf eintragen' },
  { recht: 'vertraulich', name: 'Vertraulich', hinweis: 'vertrauliche Aufgaben im Klartext; ohne dieses Recht verdeckt' },
  { recht: 'sicherung', name: 'Sicherung', hinweis: 'verschlüsselte Sicherung herunterladen; einspielen nur zusammen mit Schreiben und Vertraulich' },
  { recht: 'scan', name: 'Notizbuch-Scan', hinweis: 'für den Leser auf deinem Rechner: neue Scans abholen, Vorschläge ablegen; ändert keine Aufgaben' },
];

const ABLAUF: { tage: number | null; name: string }[] = [
  { tage: 30, name: '30 Tage' },
  { tage: 90, name: '90 Tage' },
  { tage: 365, name: '1 Jahr' },
  { tage: null, name: 'unbegrenzt' },
];

const datum = (iso: string | null) =>
  iso ? new Date(iso).toLocaleString('de-DE', { day: '2-digit', month: '2-digit', year: '2-digit', hour: '2-digit', minute: '2-digit' }) : '–';

export function ApiZugaenge({ totp }: { totp: boolean }) {
  const [liste, setListe] = useState<ApiZugang[] | null>(null);
  const [fehler, setFehler] = useState('');
  const [neu, setNeu] = useState<{ token: string; name: string; rechte: ApiRecht[] } | null>(null);

  const laden = () =>
    listeApiZugaenge()
      .then(setListe)
      .catch((err) => setFehler((err as Error).message));
  useEffect(() => {
    void laden();
  }, []);

  const widerrufen = async (z: ApiZugang) => {
    if (!confirm(`API-Zugang „${z.name}“ widerrufen? Programme, die ihn nutzen, verlieren sofort den Zugriff.`)) return;
    try {
      await widerrufeApiZugang(z.id);
      melde(`Widerrufen: ${z.name}`);
      await laden();
    } catch (err) {
      melde((err as Error).message, 'fehler');
    }
  };

  const jetzt = new Date().toISOString();
  const status = (z: ApiZugang) => (z.revoked_at ? 'widerrufen' : z.expires_at && z.expires_at <= jetzt ? 'abgelaufen' : null);

  return (
    <>
      <p className="hinweis warnung">Achtung: Ein Passwortwechsel (auch über einen Reset-Link) widerruft alle API-Zugänge. Danach neue anlegen.</p>
      <p className="hinweis">
        Persönliche Tokens für Programme und den MCP-Server (Claude Code, Claude Desktop). Anmeldung mit <code>Authorization: Bearer …</code>. Einrichtung: <code>docs/api.md</code>, Schnittstelle:{' '}
        <a href="/api/openapi.json" target="_blank" rel="noopener">
          OpenAPI-Beschreibung
        </a>
        .
      </p>

      {neu && <NeuerToken token={neu.token} name={neu.name} rechte={neu.rechte} onZu={() => setNeu(null)} />}

      {liste && liste.length > 0 && (
        <ul className="zugaenge">
          {liste.map((z) => {
            const s = status(z);
            return (
              <li key={z.id} className={`zugang ${s ? 'zugang-aus' : ''}`}>
                <div className="zugang-text">
                  <span className="zugang-name">
                    {z.name} <code className="zugang-kennung">{z.kennung}…</code>
                  </span>
                  <span className="zeile-meta">
                    {z.rechte.map((r) => (
                      <span key={r} className={`chip ${r === 'vertraulich' ? 'chip-akzent' : ''}`}>
                        {r === 'vertraulich' && <Icon name="schloss" gross={12} />} {r}
                      </span>
                    ))}
                    {s && <span className="chip chip-hinweis">{s}</span>}
                  </span>
                  <span className="zugang-daten">
                    angelegt {datum(z.created_at)} · zuletzt benutzt {datum(z.last_used_at)}
                    {!z.revoked_at && ` · ${z.expires_at ? `gültig bis ${datum(z.expires_at)}` : 'ohne Ablauf'}`}
                  </span>
                </div>
                {!z.revoked_at && (
                  <button className="knopf klein gefahr-leise" onClick={() => widerrufen(z)}>
                    Widerrufen
                  </button>
                )}
              </li>
            );
          })}
        </ul>
      )}
      {liste && liste.length === 0 && <p className="leer">Noch keine API-Zugänge.</p>}
      {fehler && <p className="fehlertext">{fehler}</p>}

      {totp ? (
        <details className="hilfe">
          <summary>Neuen API-Zugang anlegen</summary>
          <NeuerZugang
            onAngelegt={(token, name, rechte) => {
              setNeu({ token, name, rechte });
              void laden();
            }}
          />
        </details>
      ) : (
        <p className="hinweis">Zum Anlegen von API-Zugängen ist die Zwei-Faktor-Anmeldung nötig.</p>
      )}
    </>
  );
}

function NeuerZugang({ onAngelegt }: { onAngelegt: (token: string, name: string, rechte: ApiRecht[]) => void }) {
  const [name, setName] = useState('');
  const [rechte, setRechte] = useState<ApiRecht[]>(['lesen']);
  const [ablauf, setAblauf] = useState<number | null>(90);
  const [fehler, setFehler] = useState('');
  const [laeuft, setLaeuft] = useState(false);

  const umschalten = (r: ApiRecht) => {
    if (r === 'lesen') return; // ist immer dabei
    setRechte(rechte.includes(r) ? rechte.filter((x) => x !== r) : [...rechte, r]);
  };

  const absenden = async (e: FormEvent) => {
    e.preventDefault();
    setFehler('');
    setLaeuft(true);
    try {
      const r = await legeApiZugangAn(name.trim(), rechte, ablauf);
      onAngelegt(r.token, r.eintrag.name, rechte);
      setName('');
      setRechte(['lesen']);
    } catch (err) {
      setFehler((err as Error).message);
    } finally {
      setLaeuft(false);
    }
  };

  return (
    <form className="formular" onSubmit={absenden}>
      <div className="feld">
        <label htmlFor="zname">Name</label>
        <input id="zname" value={name} maxLength={60} placeholder="z. B. Claude Code MacBook" onChange={(e) => setName(e.target.value)} />
      </div>
      <div className="feld">
        <label>Rechte</label>
        {RECHTE.map((r) => (
          <label key={r.recht} className="schalter">
            <input type="checkbox" checked={rechte.includes(r.recht)} disabled={r.recht === 'lesen'} onChange={() => umschalten(r.recht)} />
            <span>
              <b>{r.name}</b> <span className="leise">{r.hinweis}</span>
            </span>
          </label>
        ))}
      </div>
      <div className="feld">
        <label>Gültig</label>
        <div className="segmente">
          {ABLAUF.map((a) => (
            <button type="button" key={a.name} className={`segment ${ablauf === a.tage ? 'an' : ''}`} onClick={() => setAblauf(a.tage)}>
              {a.name}
            </button>
          ))}
        </div>
      </div>
      {fehler && <p className="fehlertext">{fehler}</p>}
      <button className="knopf primaer" type="submit" disabled={!name.trim() || laeuft}>
        <Icon name="plus" gross={16} /> Anlegen
      </button>
    </form>
  );
}

async function inZwischenablage(text: string): Promise<boolean> {
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    melde('Kopieren nicht möglich, bitte markieren und manuell kopieren', 'fehler');
    return false;
  }
}

/** Ein Befehl zum Kopieren, mit eigenem Knopf. */
function Befehl({ text }: { text: string }) {
  const [kopiert, setKopiert] = useState(false);
  return (
    <div className="befehl-zeile">
      <code className="befehl">{text}</code>
      <button
        type="button"
        className="icon-knopf"
        aria-label="Befehl kopieren"
        title="Befehl kopieren"
        onClick={async () => setKopiert(await inZwischenablage(text))}
      >
        <Icon name={kopiert ? 'check' : 'kopie'} gross={16} />
      </button>
    </div>
  );
}

/** Fertige Befehle für die üblichen Einsätze, passend zu den Rechten des neuen Zugangs. Nur HTTPS. */
function BefehleFuerToken({ token, rechte }: { token: string; rechte: ApiRecht[] }) {
  const ort = location.origin;
  const bloecke: { titel: string; hinweis?: string; befehle: string[] }[] = [
    {
      titel: 'Claude Code: MCP-Server eintragen (gilt für alle Sitzungen und Projekte)',
      hinweis: '„--scope user“ trägt ihn für dein ganzes Benutzerkonto ein. Danach Claude Code neu starten. Der Token steht dann in der Claude-Konfiguration (~/.claude.json).',
      befehle: [`claude mcp add --transport http --scope user aufgaben ${ort}/roboter --header "Authorization: Bearer ${token}"`],
    },
    {
      titel: 'Verbindung testen',
      befehle: [`curl -s -H "Authorization: Bearer ${token}" ${ort}/api/personen | head -c 300`],
    },
    {
      titel: 'Mac: Token im Schlüsselbund ablegen (für das Claude-Code-Plugin aus der Hilfe)',
      befehle: [`security add-generic-password -U -s aufgaben-mcp -a "$USER" -w '${token}'`],
    },
  ];
  if (rechte.includes('schreiben')) {
    bloecke.push({
      titel: 'Siri und Kurzbefehle: „Aufgabe notieren“',
      hinweis:
        'In der Kurzbefehle-App bei „Inhalte von URL abrufen“: Adresse, Methode POST, Header Authorization (Wert wie unten nach dem Doppelpunkt) und Accept: text/plain, Anfragetext JSON mit Feld text. Schritt für Schritt: Konto → Siri und Kurzbefehle. Der letzte Befehl legt zum Ausprobieren eine echte Aufgabe an.',
      befehle: [
        `${ort}/api/schnell`,
        `Authorization: Bearer ${token}`,
        `curl -s -X POST -H "Authorization: Bearer ${token}" -H "Content-Type: application/json" -H "Accept: text/plain" -d '{"text":"Test aus dem Terminal"}' ${ort}/api/schnell`,
      ],
    });
  }
  if (rechte.includes('scan')) {
    bloecke.push(
      {
        titel: 'Notizbuch-Leser auf dem Mac',
        hinweis: 'Voraussetzung: Claude Code ist installiert und angemeldet.',
        befehle: [
          `security add-generic-password -U -s aufgaben-scan -a "$USER" -w '${token}'`,
          `curl -fsSL ${ort}/leser/leser.sh -o ~/Downloads/leser.sh`,
          `AUFGABEN_ADRESSE=${ort} bash ~/Downloads/leser.sh einrichten`,
        ],
      },
      {
        titel: 'Notizbuch-Leser unter Windows (PowerShell)',
        hinweis: 'Das Skript fragt den Token ab und speichert ihn verschlüsselt für dein Windows-Konto.',
        befehle: [
          `Invoke-WebRequest ${ort}/leser/leser.ps1 -OutFile $HOME\\Downloads\\leser.ps1`,
          `powershell -ExecutionPolicy Bypass -File $HOME\\Downloads\\leser.ps1 -Einrichten -Adresse ${ort}`,
        ],
      },
    );
  }
  return (
    <div className="token-befehle">
      <h4>Befehle zum Kopieren</h4>
      <p className="leise">
        Alle Befehle enthalten den Token. Sie landen damit auch in der Verlaufsliste deines Terminals; wer das nicht möchte, löscht den Eintrag danach
        oder nutzt die geführte Einrichtung unter Hilfe → Claude Code einrichten.
      </p>
      {bloecke.map((b) => (
        <div key={b.titel} className="token-befehl-block">
          <b>{b.titel}</b>
          {b.hinweis && <p className="leise">{b.hinweis}</p>}
          {b.befehle.map((t) => (
            <Befehl key={t} text={t} />
          ))}
        </div>
      ))}
    </div>
  );
}

/** Zeigt den Klartext-Token genau einmal an, dazu fertige Befehle zum Kopieren. */
function NeuerToken({ token, name, rechte, onZu }: { token: string; name: string; rechte: ApiRecht[]; onZu: () => void }) {
  const [kopiert, setKopiert] = useState(false);
  return (
    <div className="neuer-token" role="alert">
      <p>
        <b>Token für „{name}“.</b> Er wird nur jetzt angezeigt und ist nirgends gespeichert.
      </p>
      <code className="geheimnis">{token}</code>
      <div className="knopf-gruppe">
        <button className="knopf primaer" onClick={async () => setKopiert(await inZwischenablage(token))}>
          <Icon name={kopiert ? 'check' : 'kopie'} gross={16} /> {kopiert ? 'Kopiert' : 'Token kopieren'}
        </button>
        <button className="knopf" onClick={onZu}>
          Fertig
        </button>
      </div>
      <BefehleFuerToken token={token} rechte={rechte} />
    </div>
  );
}
