// Personen-Detail → Zugang für Tools: Schlüssel, mit denen die Tools einer Person ihre Aufgaben
// bei mir abrufen und zurückschreiben (REST /api/extern, MCP, Doku nur per API). Funktion „personenzugang“.

import { useEffect, useState, type FormEvent } from 'react';
import type { Person } from '../../shared/types.ts';
import { istRunde } from '../../shared/types.ts';
import { EXTERN_PFAD, type PersonZugang } from '../../shared/personenzugang.ts';
import { api, melde } from './store.ts';
import { Abschnitt, Icon } from './ui.tsx';
import './personenzugang.css';

// MCP-Pfad wie in Zugaenge.tsx (MCP_PFAD in server/mcp.ts), dahinter der Endpunkt für Personen
const MCP_EXTERN = '/roboter/extern';

const ABLAUF: { tage: number | null; name: string }[] = [
  { tage: 30, name: '30 Tage' },
  { tage: 90, name: '90 Tage' },
  { tage: 365, name: '1 Jahr' },
  { tage: null, name: 'unbegrenzt' },
];

const datum = (iso: string | null) =>
  iso ? new Date(iso).toLocaleString('de-DE', { day: '2-digit', month: '2-digit', year: '2-digit', hour: '2-digit', minute: '2-digit' }) : '–';

interface Neu {
  schluessel: string;
  eintrag: PersonZugang;
}

export function PersonZugangAbschnitt({ p }: { p: Person }) {
  const [liste, setListe] = useState<PersonZugang[] | null>(null);
  const [fehler, setFehler] = useState('');
  const [neu, setNeu] = useState<Neu | null>(null);

  const laden = () =>
    api<PersonZugang[]>('GET', `/api/personen/${p.id}/zugaenge`)
      .then(setListe)
      .catch((err) => setFehler((err as Error).message));
  useEffect(() => {
    setNeu(null);
    void laden();
  }, [p.id]);

  if (istRunde(p)) return null;

  const widerrufen = async (z: PersonZugang) => {
    if (!confirm(`Schlüssel „${z.name}“ widerrufen? Die Tools von ${p.name} verlieren sofort den Zugriff.`)) return;
    try {
      await api('DELETE', `/api/personen/${p.id}/zugaenge/${z.id}`);
      melde(`Widerrufen: ${z.name}`);
      await laden();
    } catch (err) {
      melde((err as Error).message, 'fehler');
    }
  };

  const jetzt = new Date().toISOString();
  const status = (z: PersonZugang) => (z.revoked_at ? 'widerrufen' : z.expires_at && z.expires_at <= jetzt ? 'abgelaufen' : null);
  const aktiv = liste?.filter((z) => !status(z)).length ?? 0;

  return (
    <Abschnitt
      titel="Zugang für Tools"
      anzahl={aktiv}
      hinweis={
        <>
          Mit einem Schlüssel holen die Tools von {p.name.split(' ')[0]} (Skripte, eigener Claude per MCP) die Aufgaben ab, die du für sie führst, aus allen
          Rollen, und melden zurück. Vertrauliches und deine Notizen bleiben verborgen. Ein Passwortwechsel widerruft alle Schlüssel.
        </>
      }
    >
      {neu && <NeuerSchluessel p={p} neu={neu} onZu={() => setNeu(null)} />}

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
                    <span className="chip">lesen</span>
                    {z.schreiben && <span className="chip">schreiben</span>}
                    {z.notizen && <span className="chip chip-akzent">Notizen geteilt</span>}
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
      {fehler && <p className="fehlertext">{fehler}</p>}

      {p.aktiv ? (
        <details className="hilfe">
          <summary>Neuen Schlüssel anlegen</summary>
          <NeuerZugang
            p={p}
            onAngelegt={(n) => {
              setNeu(n);
              void laden();
            }}
          />
        </details>
      ) : (
        <p className="hinweis">Für inaktive Personen gibt es keine neuen Schlüssel.</p>
      )}
    </Abschnitt>
  );
}

function NeuerZugang({ p, onAngelegt }: { p: Person; onAngelegt: (n: Neu) => void }) {
  const [name, setName] = useState('');
  const [schreiben, setSchreiben] = useState(false);
  const [notizen, setNotizen] = useState(false);
  const [ablauf, setAblauf] = useState<number | null>(365);
  const [fehler, setFehler] = useState('');
  const [laeuft, setLaeuft] = useState(false);

  const absenden = async (e: FormEvent) => {
    e.preventDefault();
    setFehler('');
    setLaeuft(true);
    try {
      const r = await api<Neu>('POST', `/api/personen/${p.id}/zugaenge`, { name: name.trim(), schreiben, notizen, ablaufTage: ablauf });
      onAngelegt(r);
      setName('');
      setSchreiben(false);
      setNotizen(false);
    } catch (err) {
      setFehler((err as Error).message);
    } finally {
      setLaeuft(false);
    }
  };

  const vorname = p.name.split(' ')[0];
  return (
    <form className="formular" onSubmit={absenden}>
      <div className="feld">
        <label htmlFor={`pz-name-${p.id}`}>Name</label>
        <input id={`pz-name-${p.id}`} value={name} maxLength={60} placeholder={`z. B. Jira-Skript von ${vorname}`} onChange={(e) => setName(e.target.value)} />
      </div>
      <div className="feld">
        <label>Rechte</label>
        <label className="schalter">
          <input type="checkbox" checked disabled />
          <span>
            <b>Lesen</b> <span className="leise">Aufgaben, Themen, Unteraufgaben, eigene Kommentare, nächster Regeltermin</span>
          </span>
        </label>
        <label className="schalter">
          <input type="checkbox" checked={schreiben} onChange={() => setSchreiben(!schreiben)} />
          <span>
            <b>Schreiben</b> <span className="leise">erledigt melden, kommentieren, Rückfrage, Datum vorschlagen, Thema anlegen</span>
          </span>
        </label>
        <label className="schalter">
          <input type="checkbox" checked={notizen} onChange={() => setNotizen(!notizen)} />
          <span>
            <b>Notizen teilen</b> <span className="leise">deine Notizen an den Aufgaben mitliefern</span>
          </span>
        </label>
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

function Kopieren({ text, mehrzeilig }: { text: string; mehrzeilig?: boolean }) {
  const [kopiert, setKopiert] = useState(false);
  return (
    <div className="befehl-zeile">
      {mehrzeilig ? <pre className="befehl pz-block">{text}</pre> : <code className="befehl">{text}</code>}
      <button type="button" className="icon-knopf" aria-label="Kopieren" title="Kopieren" onClick={async () => setKopiert(await inZwischenablage(text))}>
        <Icon name={kopiert ? 'check' : 'kopie'} gross={16} />
      </button>
    </div>
  );
}

/** Kurzanleitung für die Person zum Weitergeben, auf Deutsch oder Englisch. */
export function kurzanleitung(sprache: 'de' | 'en', o: { ort: string; person: string; name: string; schluessel: string; schreiben: boolean; ablauf: string | null }): string {
  const rest = `${o.ort}${EXTERN_PFAD}`;
  const mcp = `${o.ort}${MCP_EXTERN}`;
  const doku = `${rest}/doku`;
  const bis = o.ablauf ? new Date(o.ablauf).toLocaleDateString(sprache === 'en' ? 'en-GB' : 'de-DE') : sprache === 'en' ? 'unlimited' : 'unbegrenzt';
  if (sprache === 'en')
    return [
      `Access to your tasks in the Aufgaben app`,
      `For: ${o.person} (key "${o.name}", rights: ${o.schreiben ? 'read, write' : 'read'}, valid until ${bis})`,
      ``,
      `Address:     ${o.ort}`,
      `REST API:    ${rest}`,
      `MCP server:  ${mcp} (Streamable HTTP)`,
      `Key:         ${o.schluessel}`,
      ``,
      `Guide (Markdown):        ${doku}?sprache=en`,
      `Interface (OpenAPI):     ${rest}/openapi.json`,
      `Both links only work through the API with the key in the header "Authorization: Bearer <key>", not in a browser and without a login.`,
      ``,
      `Fetch the guide:`,
      `curl -s -H "Authorization: Bearer ${o.schluessel}" "${doku}?sprache=en"`,
      ``,
      `Treat the key like a password and do not pass it on.`,
    ].join('\n');
  return [
    `Zugang zu deinen Aufgaben in der Aufgaben-App`,
    `Für: ${o.person} (Schlüssel „${o.name}“, Rechte: ${o.schreiben ? 'lesen, schreiben' : 'lesen'}, gültig bis ${bis})`,
    ``,
    `Adresse:     ${o.ort}`,
    `REST-API:    ${rest}`,
    `MCP-Server:  ${mcp} (Streamable HTTP)`,
    `Schlüssel:   ${o.schluessel}`,
    ``,
    `Anleitung (Markdown):      ${doku}   (Englisch: ?sprache=en)`,
    `Schnittstelle (OpenAPI):   ${rest}/openapi.json`,
    `Beide Links gehen nur über die API mit dem Schlüssel im Header „Authorization: Bearer <Schlüssel>“, nicht im Browser und ohne Anmeldung.`,
    ``,
    `Anleitung abrufen:`,
    `curl -s -H "Authorization: Bearer ${o.schluessel}" ${doku}`,
    ``,
    `Den Schlüssel wie ein Passwort behandeln und nicht weitergeben.`,
  ].join('\n');
}

/** Zeigt den Klartext-Schlüssel genau einmal, dazu Kurzanleitung und Befehle zum Kopieren. */
function NeuerSchluessel({ p, neu, onZu }: { p: Person; neu: Neu; onZu: () => void }) {
  const [kopiert, setKopiert] = useState(false);
  const [sprache, setSprache] = useState<'de' | 'en'>('de');
  const ort = location.origin;
  const k = neu.schluessel;
  const mcp = `${ort}${MCP_EXTERN}`;
  const anleitung = kurzanleitung(sprache, { ort, person: p.name, name: neu.eintrag.name, schluessel: k, schreiben: neu.eintrag.schreiben, ablauf: neu.eintrag.expires_at });
  const mcpJson = JSON.stringify({ mcpServers: { 'aufgaben-extern': { type: 'http', url: mcp, headers: { Authorization: `Bearer ${k}` } } } }, null, 2);
  return (
    <div className="neuer-token" role="alert">
      <p>
        <b>Schlüssel für „{neu.eintrag.name}“.</b> Er wird nur jetzt angezeigt und ist nirgends gespeichert. Gib ihn {p.name.split(' ')[0]} auf sicherem Weg.
      </p>
      <code className="geheimnis">{k}</code>
      <div className="knopf-gruppe">
        <button className="knopf primaer" onClick={async () => setKopiert(await inZwischenablage(k))}>
          <Icon name={kopiert ? 'check' : 'kopie'} gross={16} /> {kopiert ? 'Kopiert' : 'Schlüssel kopieren'}
        </button>
        <button className="knopf" onClick={onZu}>
          Fertig
        </button>
      </div>

      <div className="token-befehle">
        <div className="pz-kopf">
          <h4>Kurzanleitung für {p.name.split(' ')[0]}</h4>
          <div className="segmente" role="group" aria-label="Sprache der Kurzanleitung">
            <button type="button" className={`segment ${sprache === 'de' ? 'an' : ''}`} onClick={() => setSprache('de')}>
              Deutsch
            </button>
            <button type="button" className={`segment ${sprache === 'en' ? 'an' : ''}`} onClick={() => setSprache('en')}>
              English
            </button>
          </div>
        </div>
        <p className="leise">Zum Weitergeben, mit Adresse, Schlüssel und Links zur Doku. Die Doku gibt es nur über die API mit dem Schlüssel.</p>
        <Kopieren text={anleitung} mehrzeilig />

        <h4>Befehle zum Kopieren</h4>
        <div className="token-befehl-block">
          <b>Verbindung testen (curl)</b>
          <Kopieren text={`curl -s -H "Authorization: Bearer ${k}" "${ort}${EXTERN_PFAD}/aufgaben?status=offen"`} />
        </div>
        <div className="token-befehl-block">
          <b>Claude Code: MCP-Server eintragen</b>
          <p className="leise">Auf dem Rechner der Person. Danach Claude Code neu starten.</p>
          <Kopieren text={`claude mcp add --transport http --scope user aufgaben-extern ${mcp} --header "Authorization: Bearer ${k}"`} />
        </div>
        <div className="token-befehl-block">
          <b>Andere MCP-Clients (JSON-Konfiguration)</b>
          <Kopieren text={mcpJson} mehrzeilig />
        </div>
      </div>
    </div>
  );
}
