// Dokumentation in der App (#/hilfe, #/hilfe/<id>). Nur nach Anmeldung: Route liegt hinter dem Login,
// der Server liefert die Texte nur an Sitzungen. Markdown wird zu React-Elementen, nie zu rohem HTML.

import { useEffect, useState, type ReactNode } from 'react';
import { api, melde } from './store.ts';

interface DokuInfo {
  id: string;
  titel: string;
  admin: boolean;
}
interface Doku {
  id: string;
  titel: string;
  text: string;
  verweise: Record<string, string>;
}

export function Hilfe({ id }: { id?: string }) {
  const [liste, setListe] = useState<DokuInfo[] | null>(null);
  const [doku, setDoku] = useState<Doku | null>(null);
  const [fehler, setFehler] = useState('');

  useEffect(() => {
    api<DokuInfo[]>('GET', '/api/doku').then(setListe, (e: Error) => setFehler(e.message));
  }, []);
  useEffect(() => {
    setDoku(null);
    setFehler('');
    if (!id || id === 'claude') return;
    api<Doku>('GET', `/api/doku/${encodeURIComponent(id)}`).then(
      (d) => {
        setDoku(d);
        window.scrollTo(0, 0);
      },
      (e: Error) => setFehler(e.message),
    );
  }, [id]);

  return (
    <div className="ansicht hilfe">
      <header className="ansicht-kopf">
        <div>
          <h1>Hilfe</h1>
          <p className="leise">Dokumentation zur App, nur nach Anmeldung sichtbar</p>
        </div>
      </header>
      <nav className="hilfe-reiter" aria-label="Dokumente">
        <a href="#/hilfe/claude" className={`hilfe-reiter-punkt ${id === 'claude' ? 'an' : ''}`}>
          Claude Code einrichten
        </a>
        <a href="#/prompts" className="hilfe-reiter-punkt">
          Prompts für Copilot
        </a>
        <a href="#/karte" className="hilfe-reiter-punkt">
          Kurzschrift-Karte
        </a>
        {(liste ?? []).map((d) => (
          <a key={d.id} href={`#/hilfe/${d.id}`} className={`hilfe-reiter-punkt ${d.id === id ? 'an' : ''}`}>
            {d.titel}
            {d.admin && <span className="hilfe-admin">Admin</span>}
          </a>
        ))}
      </nav>
      {fehler && <p className="fehler">{fehler}</p>}
      {id === 'claude' && <ClaudeEinrichten />}
      {!id && !fehler && <p className="hinweis">Wähle ein Dokument. Die Kurzschrift-Karte wird aus deinen Rollen und Personen erzeugt.</p>}
      {id && id !== 'claude' && !doku && !fehler && <p className="leer">Wird geladen …</p>}
      {doku && <article className="markdown">{markdown(doku.text, doku.verweise)}</article>}
    </div>
  );
}

async function paketLaden(): Promise<void> {
  try {
    const res = await fetch('/api/einrichtung/paket', { credentials: 'same-origin', headers: { 'X-Aufgaben': '1' } });
    if (!res.ok) throw new Error(`Download fehlgeschlagen (${res.status})`);
    const url = URL.createObjectURL(await res.blob());
    const a = document.createElement('a');
    a.href = url;
    a.download = 'aufgaben-claude-code.zip';
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 10000);
  } catch (e) {
    melde((e as Error).message, 'fehler');
  }
}

function ClaudeEinrichten() {
  return (
    <article className="markdown">
      <h2>Claude Code einrichten</h2>
      <p>
        Ein Paket für Claude Code mit allem, was du brauchst: MCP-Server für deine Aufgaben, Notizbuch-Leser, Sicherung und eine geführte Einrichtung. Es wird
        für <strong>alle Sitzungen und Projekte</strong> installiert (Bereich „user“).
      </p>
      <p>
        <button className="knopf primaer" onClick={() => void paketLaden()}>
          Paket herunterladen (Zip)
        </button>
      </p>
      <h3>So geht es</h3>
      <ol>
        <li>
          Zip entpacken, z. B. nach <code>~/Aufgaben-Claude</code> (Windows: <code>%USERPROFILE%\Aufgaben-Claude</code>). Den Ordner danach liegen lassen.
        </li>
        <li>
          Im Terminal:
          <pre>
            <code>{'claude plugin marketplace add ~/Aufgaben-Claude --scope user\nclaude plugin install aufgaben@aufgaben-app --scope user'}</code>
          </pre>
          In einer laufenden Sitzung geht es auch mit <code>/plugin marketplace add ~/Aufgaben-Claude</code> und <code>/plugin install aufgaben@aufgaben-app</code>, Bereich „User“.
        </li>
        <li>
          Claude Code neu starten und <code>/aufgaben:einrichten</code> eingeben. Claude führt dich durch Verbindung, API-Zugang, Token, Notizbuch-Leser und
          Sicherung.
        </li>
      </ol>
      <h3>Gut zu wissen</h3>
      <ul>
        <li>Voraussetzung: Node.js ab Version 24. Alles läuft über diese Web-Adresse (HTTPS) mit deinem API-Zugang, auch Sicherung und Foto-Import.</li>
        <li>Tokens gibst du nie in den Chat ein; sie landen im macOS-Schlüsselbund bzw. unter Windows mit DPAPI verschlüsselt.</li>
        <li>Die Einrichtung bevorzugt quantensichere Verbindungen und fragt dich, bevor sie auf klassisches TLS ausweicht.</li>
        <li>
          Danach: <code>/aufgaben:scan</code> lädt Fotos vom Rechner hoch (auch HEIC vom iPhone) und liest sie sofort, <code>/aufgaben:tagesabschluss</code> sichert, <code>/aufgaben:sicherung</code> stellt wieder her.
        </li>
      </ul>
    </article>
  );
}

// ---------- Markdown (Teilmenge: Überschriften, Absätze, Listen, Tabellen, Code, Zitate, Linien) ----------

type Verweise = Record<string, string>;

function linkZiel(href: string, verweise: Verweise): string | null {
  if (/^https?:\/\//i.test(href)) return href;
  if (href.startsWith('#/')) return href;
  const datei = href.split('#')[0];
  const ohnePunkt = datei.replace(/^\.\//, '').replace(/^\.\.\//, '');
  const id = verweise[ohnePunkt] ?? verweise[ohnePunkt.split('/').pop() ?? ''];
  if (id) return `#/hilfe/${id}`;
  return null; // Datei im Repo, die es in der App nicht gibt: nur Text
}

function inline(text: string, verweise: Verweise, schluessel = 'i'): ReactNode[] {
  const teile: ReactNode[] = [];
  const muster = /(`[^`]+`)|(\*\*[^*]+\*\*)|(\[[^\]]+\]\([^)\s]+\))|(\*[^*\s][^*]*\*)/g;
  let letzte = 0;
  let m: RegExpExecArray | null;
  let n = 0;
  while ((m = muster.exec(text))) {
    if (m.index > letzte) teile.push(text.slice(letzte, m.index));
    const t = m[0];
    const k = `${schluessel}-${n++}`;
    if (m[1]) teile.push(<code key={k}>{t.slice(1, -1)}</code>);
    else if (m[2]) teile.push(<strong key={k}>{inline(t.slice(2, -2), verweise, k)}</strong>);
    else if (m[3]) {
      const lm = /^\[([^\]]+)\]\(([^)\s]+)\)$/.exec(t)!;
      const ziel = linkZiel(lm[2], verweise);
      const inhalt = inline(lm[1], verweise, k);
      if (!ziel) teile.push(<span key={k}>{inhalt}</span>);
      else if (ziel.startsWith('#')) teile.push(<a key={k} href={ziel}>{inhalt}</a>);
      else
        teile.push(
          <a key={k} href={ziel} target="_blank" rel="noopener noreferrer">
            {inhalt}
          </a>,
        );
    } else if (m[4]) teile.push(<em key={k}>{inline(t.slice(1, -1), verweise, k)}</em>);
    letzte = m.index + t.length;
  }
  if (letzte < text.length) teile.push(text.slice(letzte));
  return teile;
}

function zellen(zeile: string): string[] {
  return zeile
    .trim()
    .replace(/^\|/, '')
    .replace(/\|$/, '')
    .split('|')
    .map((z) => z.trim());
}

interface ListenPunkt {
  text: string;
  kinder: string[];
}

function liste(zeilen: string[], verweise: Verweise, k: string): ReactNode {
  const geordnet = /^\s*\d+\.\s/.test(zeilen[0]);
  const basis = zeilen[0].match(/^\s*/)![0].length;
  const punkte: ListenPunkt[] = [];
  for (const z of zeilen) {
    const einzug = z.match(/^\s*/)![0].length;
    const m = /^\s*(?:[-*+]|\d+\.)\s+(.*)$/.exec(z);
    if (einzug <= basis + 1 && m) punkte.push({ text: m[1], kinder: [] });
    else if (punkte.length) {
      if (m) punkte[punkte.length - 1].kinder.push(z);
      else punkte[punkte.length - 1].text += ' ' + z.trim();
    }
  }
  const Tag = geordnet ? 'ol' : 'ul';
  return (
    <Tag key={k}>
      {punkte.map((p, i) => (
        <li key={i}>
          {inline(p.text, verweise, `${k}-${i}`)}
          {p.kinder.length > 0 && liste(p.kinder, verweise, `${k}-${i}-l`)}
        </li>
      ))}
    </Tag>
  );
}

export function markdown(text: string, verweise: Verweise = {}): ReactNode[] {
  const zeilen = text.replace(/\r\n/g, '\n').split('\n');
  const aus: ReactNode[] = [];
  let i = 0;
  let n = 0;
  const istListe = (z: string) => /^\s*(?:[-*+]|\d+\.)\s+/.test(z);
  const istBlockStart = (z: string) => /^(#{1,6}\s|```|>|\|)/.test(z) || istListe(z) || /^(-{3,}|\*{3,})\s*$/.test(z);

  while (i < zeilen.length) {
    const z = zeilen[i];
    const k = `b${n++}`;
    if (!z.trim()) {
      i++;
      continue;
    }
    if (z.startsWith('```')) {
      const code: string[] = [];
      i++;
      while (i < zeilen.length && !zeilen[i].startsWith('```')) code.push(zeilen[i++]);
      i++;
      aus.push(
        <pre key={k}>
          <code>{code.join('\n')}</code>
        </pre>,
      );
      continue;
    }
    const h = /^(#{1,6})\s+(.*)$/.exec(z);
    if (h) {
      const stufe = Math.min(6, h[1].length + 1); // # wird h2, die Seite hat schon eine h2
      const Tag = `h${stufe}` as 'h2';
      aus.push(<Tag key={k}>{inline(h[2], verweise, k)}</Tag>);
      i++;
      continue;
    }
    if (/^(-{3,}|\*{3,})\s*$/.test(z)) {
      aus.push(<hr key={k} />);
      i++;
      continue;
    }
    if (z.startsWith('|') && i + 1 < zeilen.length && /^\|?\s*:?-{2,}/.test(zeilen[i + 1])) {
      const kopf = zellen(z);
      i += 2;
      const reihen: string[][] = [];
      while (i < zeilen.length && zeilen[i].trim().startsWith('|')) reihen.push(zellen(zeilen[i++]));
      aus.push(
        <div className="markdown-tabelle" key={k}>
          <table>
            <thead>
              <tr>
                {kopf.map((c, j) => (
                  <th key={j}>{inline(c, verweise, `${k}-h${j}`)}</th>
                ))}
              </tr>
            </thead>
            <tbody>
              {reihen.map((r, ri) => (
                <tr key={ri}>
                  {r.map((c, j) => (
                    <td key={j}>{inline(c, verweise, `${k}-${ri}-${j}`)}</td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>,
      );
      continue;
    }
    if (z.startsWith('>')) {
      const zitat: string[] = [];
      while (i < zeilen.length && zeilen[i].startsWith('>')) zitat.push(zeilen[i++].replace(/^>\s?/, ''));
      aus.push(<blockquote key={k}>{markdown(zitat.join('\n'), verweise)}</blockquote>);
      continue;
    }
    if (istListe(z)) {
      const block: string[] = [];
      while (i < zeilen.length && (istListe(zeilen[i]) || (zeilen[i].trim() && /^\s+/.test(zeilen[i])))) block.push(zeilen[i++]);
      aus.push(liste(block, verweise, k));
      continue;
    }
    const absatz: string[] = [];
    while (i < zeilen.length && zeilen[i].trim() && !istBlockStart(zeilen[i])) absatz.push(zeilen[i++].trim());
    if (!absatz.length) {
      absatz.push(z.trim());
      i++;
    }
    aus.push(<p key={k}>{inline(absatz.join(' '), verweise, k)}</p>);
  }
  return aus;
}
