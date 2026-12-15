// Verbindung des Mac-Clients zum Aufgaben-Server: Token, SSH-Tunnel und HTTP(S).
// Genutzt vom MCP-Server (stdio.ts) und vom Sicherungswerkzeug (sicherung.ts).
// Nur Node-Bordmittel, keine Importe außerhalb von mcp/, damit der Ordner für den
// Hintergrunddienst an einen anderen Ort kopiert werden kann.
//
// Umgebungsvariablen:
//   AUFGABEN_URL               Adresse des Servers, z. B. https://aufgaben.example.org
//                              (siehe AUFGABEN_KLASSISCHES_TLS), lokal z. B. http://127.0.0.1:4310
//   AUFGABEN_SSH, AUFGABEN_SSH_ZIEL
//                              veraltet, nicht mehr dokumentiert: eigener SSH-Tunnel statt HTTPS.
//                              Bleibt nur, damit bestehende Einrichtungen bis zur Umstellung laufen.
//   AUFGABEN_TOKEN             API-Token; sonst aus dem macOS-Schlüsselbund:
//   AUFGABEN_SCHLUESSELBUND    Dienstname im Schlüsselbund, Standard aufgaben-mcp
//   AUFGABEN_KLASSISCHES_TLS=1 HTTPS ohne ML-KEM zulassen (bewusste Ausnahme, wenn der Reverse Proxy noch kein PQ-TLS kann)
//
// Ohne Umgebungsvariablen gilt die Datei verbindung.json im Datenordner (siehe datenOrdner()), die die
// Einrichtung (Plugin-Skill „einrichten“) schreibt: { "ssh": "<ssh-host>" } oder
// { "url": "https://…", "klassischesTls": true }. Umgebungsvariablen haben Vorrang.

import { spawn, execFileSync, type ChildProcess } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';
import { createServer, connect } from 'node:net';
import { request as httpRequest } from 'node:http';
import { request as httpsRequest } from 'node:https';

export const log = (...t: unknown[]) => console.error('[aufgaben]', ...t);
export const PQ_KEX = 'mlkem768x25519-sha256,sntrup761x25519-sha512@openssh.com';
const LOKAL = new Set(['127.0.0.1', 'localhost', '[::1]', '::1']);

/** Datenordner des Clients: Verbindungsdatei, Windows-Tokens, Kopie für den Hintergrunddienst. */
export function datenOrdner(): string {
  if (process.platform === 'darwin') return join(homedir(), 'Library', 'Application Support', 'Aufgaben');
  if (process.platform === 'win32') return join(process.env.APPDATA || join(homedir(), 'AppData', 'Roaming'), 'Aufgaben');
  return join(process.env.XDG_CONFIG_HOME || join(homedir(), '.config'), 'aufgaben');
}

export interface VerbindungsKonfig {
  ssh?: string;
  url?: string;
  klassischesTls?: boolean;
}

export const konfigDatei = () => join(datenOrdner(), 'verbindung.json');

export function leseKonfig(): VerbindungsKonfig | null {
  try {
    const k = JSON.parse(readFileSync(konfigDatei(), 'utf8')) as VerbindungsKonfig;
    return k && typeof k === 'object' ? k : null;
  } catch {
    return null;
  }
}

// Verbindungsdatei als Vorgabe, wenn keine Umgebungsvariablen gesetzt sind
{
  const k = leseKonfig();
  if (k && !process.env.AUFGABEN_SSH && !process.env.AUFGABEN_URL) {
    if (typeof k.ssh === 'string' && /^[A-Za-z0-9._@-]+$/.test(k.ssh)) process.env.AUFGABEN_SSH = k.ssh;
    else if (typeof k.url === 'string' && /^https?:\/\//.test(k.url)) process.env.AUFGABEN_URL = k.url;
    if (k.klassischesTls === true && !process.env.AUFGABEN_KLASSISCHES_TLS) process.env.AUFGABEN_KLASSISCHES_TLS = '1';
  }
}

export function ladeToken(): string {
  const ausUmgebung = process.env.AUFGABEN_TOKEN?.trim();
  if (ausUmgebung) return ausUmgebung;
  const dienst = process.env.AUFGABEN_SCHLUESSELBUND || 'aufgaben-mcp';
  if (process.platform === 'win32') {
    // mit DPAPI verschlüsselt (nur dieses Windows-Konto), wie beim Leser: aufgaben-mcp → mcp-token.dat
    const datei = join(datenOrdner(), `${dienst.replace(/^aufgaben-/, '')}-token.dat`);
    try {
      const skript =
        `$s = Get-Content -LiteralPath $env:AUFGABEN_TOKENDATEI | ConvertTo-SecureString; ` +
        `[Runtime.InteropServices.Marshal]::PtrToStringBSTR([Runtime.InteropServices.Marshal]::SecureStringToBSTR($s))`;
      return execFileSync('powershell', ['-NoProfile', '-NonInteractive', '-Command', skript], {
        encoding: 'utf8',
        stdio: ['ignore', 'pipe', 'ignore'],
        env: { ...process.env, AUFGABEN_TOKENDATEI: datei },
      }).trim();
    } catch {
      throw new Error(`Kein Token: ${datei} fehlt (Einrichtung in Claude Code: /aufgaben:einrichten)`);
    }
  }
  if (process.platform !== 'darwin') throw new Error('AUFGABEN_TOKEN fehlt');
  try {
    return execFileSync('security', ['find-generic-password', '-s', dienst, '-w'], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).trim();
  } catch {
    throw new Error(`Kein Token: AUFGABEN_TOKEN setzen oder im Schlüsselbund ablegen (security add-generic-password -U -s ${dienst} -a "$USER" -w)`);
  }
}

function freierPort(): Promise<number> {
  return new Promise((ok, fehler) => {
    const s = createServer();
    s.once('error', fehler);
    s.listen(0, '127.0.0.1', () => {
      const adr = s.address();
      const port = typeof adr === 'object' && adr ? adr.port : 0;
      s.close(() => ok(port));
    });
  });
}

function erreichbar(port: number): Promise<boolean> {
  return new Promise((ok) => {
    const sock = connect(port, '127.0.0.1');
    sock.once('connect', () => (sock.destroy(), ok(true)));
    sock.once('error', () => ok(false));
  });
}

export interface HttpAntwort {
  status: number;
  text: string;
}

export class Verbindung {
  private tokenWert: string | undefined;
  private prozess: ChildProcess | null = null;
  private bereit: Promise<string> | null = null;

  get token(): string {
    this.tokenWert ??= ladeToken();
    return this.tokenWert;
  }

  /** Basis-URL; baut bei AUFGABEN_SSH den Tunnel auf (einmal, bei Abbruch neu). */
  basisUrl(): Promise<string> {
    const ssh = process.env.AUFGABEN_SSH?.trim();
    if (!ssh) return Promise.resolve((process.env.AUFGABEN_URL || 'http://127.0.0.1:4310').replace(/\/+$/, ''));
    this.bereit ??= this.tunnel(ssh).catch((err) => {
      this.bereit = null;
      throw err;
    });
    return this.bereit;
  }

  private async tunnel(host: string): Promise<string> {
    const ziel = process.env.AUFGABEN_SSH_ZIEL || '127.0.0.1:4310';
    const port = await freierPort();
    const p = spawn(
      'ssh',
      ['-N', '-T', '-o', 'BatchMode=yes', '-o', 'ExitOnForwardFailure=yes', '-o', 'ServerAliveInterval=30', '-o', `KexAlgorithms=${PQ_KEX}`, '-L', `127.0.0.1:${port}:${ziel}`, host],
      { stdio: ['ignore', 'ignore', 'pipe'] },
    );
    this.prozess = p;
    p.stderr?.on('data', (d: Buffer) => log('ssh:', d.toString().trim()));
    let beendet = false;
    p.once('exit', (code) => {
      beendet = true;
      if (this.prozess === p) {
        this.prozess = null;
        this.bereit = null; // nächste Anfrage baut den Tunnel neu auf
      }
      if (code) log(`SSH-Tunnel beendet (Code ${code})`);
    });
    for (let i = 0; i < 100; i++) {
      if (beendet) throw new Error(`SSH-Tunnel zu ${host} nicht aufgebaut (Schlüssel, Host-Alias und PQ-Schlüsselaustausch prüfen)`);
      if (await erreichbar(port)) {
        log(`SSH-Tunnel zu ${host} steht (127.0.0.1:${port} → ${ziel}, Schlüsselaustausch nur ${PQ_KEX})`);
        return `http://127.0.0.1:${port}`;
      }
      await new Promise((r) => setTimeout(r, 200));
    }
    p.kill();
    throw new Error(`SSH-Tunnel zu ${host}: Zeitüberschreitung`);
  }

  /** HTTP-Anfrage an den Server mit Bearer-Token. */
  async anfrage(methode: string, pfad: string, body?: string, header: Record<string, string> = {}): Promise<HttpAntwort> {
    const token = this.token; // zuerst: ohne Token gar nicht erst den Tunnel aufbauen
    const url = new URL((await this.basisUrl()) + pfad);
    const h: Record<string, string> = { Authorization: `Bearer ${token}`, ...header };
    if (body !== undefined) {
      h['Content-Type'] ??= 'application/json';
      h['Content-Length'] = String(Buffer.byteLength(body));
    }
    return new Promise((ok, fehler) => {
      let req;
      if (url.protocol === 'https:') {
        const klassisch = process.env.AUFGABEN_KLASSISCHES_TLS === '1';
        // Standard: TLS 1.3 nur mit hybridem Post-Quanten-Schlüsselaustausch, kein klassischer Rückfall
        const tls = klassisch ? { minVersion: 'TLSv1.2' as const } : { minVersion: 'TLSv1.3' as const, ecdhCurve: 'X25519MLKEM768' };
        req = httpsRequest(url, { method: methode, headers: h, ...tls });
      } else if (url.protocol === 'http:') {
        if (!LOKAL.has(url.hostname)) return fehler(new Error(`Unverschlüsseltes HTTP nur zu 127.0.0.1 (SSH-Tunnel), nicht zu ${url.hostname}`));
        req = httpRequest(url, { method: methode, headers: h });
      } else return fehler(new Error(`Nicht unterstütztes Protokoll ${url.protocol}`));
      req.setTimeout(120000, () => req.destroy(new Error('Zeitüberschreitung')));
      req.on('error', fehler);
      req.on('response', (res) => {
        const teile: Buffer[] = [];
        res.on('data', (c: Buffer) => teile.push(c));
        res.on('end', () => ok({ status: res.statusCode ?? 0, text: Buffer.concat(teile).toString('utf8') }));
        res.on('error', fehler);
      });
      req.end(body);
    });
  }

  /** Wie anfrage, liefert JSON und wirft bei HTTP-Fehlern mit der Meldung des Servers. */
  async json<T = any>(methode: string, pfad: string, body?: unknown): Promise<T> {
    const r = await this.anfrage(methode, pfad, body === undefined ? undefined : typeof body === 'string' ? body : JSON.stringify(body));
    let daten: any = null;
    try {
      daten = r.text ? JSON.parse(r.text) : null;
    } catch {
      /* kein JSON */
    }
    if (r.status >= 400) throw new Error(daten?.fehler ?? `Server antwortet mit HTTP ${r.status}`);
    return daten as T;
  }

  schliessen(): void {
    this.prozess?.kill();
    this.prozess = null;
    this.bereit = null;
  }
}
