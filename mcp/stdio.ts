#!/usr/bin/env node
// MCP-Server für Claude Code und Claude Desktop auf dem Mac (Transport stdio).
//
// Reicht jede JSON-RPC-Nachricht unverändert an den MCP-Endpunkt des Aufgaben-Servers weiter
// (Anmeldung mit API-Token). Die Werkzeuge laufen auf dem Server; nur die Sicherungswerkzeuge
// (sicherung_erstellen, sicherungen_auflisten, sicherung_pruefen, sicherung_einspielen) laufen
// hier, weil sie Dateien im Benutzerverzeichnis des Macs schreiben und lesen. Sie erscheinen nur,
// wenn das Token das Recht „sicherung“ hat. Keine npm-Abhängigkeit.
//
// Verbindung und Token: siehe verbindung.ts (AUFGABEN_URL, Token im Schlüsselbund).
// Ablage der Sicherungen: siehe sicherung-lokal.ts (~/Aufgaben-Sicherungen).
//   AUFGABEN_MCP_PFAD          Pfad des MCP-Endpunkts, Standard /roboter (wie MCP_PFAD in server/mcp.ts)

import { createInterface } from 'node:readline';
import { log, Verbindung } from './verbindung.ts';
import { LOKALE_WERKZEUGE, lokalesWerkzeug } from './sicherung-lokal.ts';
import { SCAN_WERKZEUGE, scanWerkzeug } from './scan-lokal.ts';

const MCP_PFAD = process.env.AUFGABEN_MCP_PFAD || '/roboter';
const v = new Verbindung();
const schreibe = (o: unknown): void => void process.stdout.write(JSON.stringify(o) + '\n');

// Rechte des Tokens (einmal abgefragt), damit die lokalen Werkzeuge nur mit Recht „sicherung“ erscheinen
let rechte: Promise<string[]> | null = null;
const tokenRechte = () =>
  (rechte ??= v
    .json<{ token: { rechte: string[] } | null }>('GET', '/api/zugang')
    .then((z) => z.token?.rechte ?? [])
    .catch(() => {
      rechte = null;
      return [];
    }));

const LOKAL = new Set(LOKALE_WERKZEUGE.map((w) => w.name));
const LOKAL_SCAN = new Set(SCAN_WERKZEUGE.map((w) => w.name));

async function weiterleiten(zeile: string): Promise<void> {
  let nachricht: any;
  try {
    nachricht = JSON.parse(zeile);
  } catch {
    schreibe({ jsonrpc: '2.0', id: null, error: { code: -32700, message: 'Ungültiges JSON' } });
    return;
  }
  const einzeln = !Array.isArray(nachricht) && nachricht && typeof nachricht === 'object';
  const id = einzeln && 'id' in nachricht && 'method' in nachricht ? nachricht.id : undefined;
  try {
    // Lokale Werkzeuge hier ausführen
    if (einzeln && nachricht.method === 'tools/call' && LOKAL_SCAN.has(nachricht.params?.name)) {
      if (!(await tokenRechte()).includes('schreiben'))
        return schreibe({ jsonrpc: '2.0', id, result: { content: [{ type: 'text', text: 'Diesem API-Zugang fehlt das Recht „schreiben“.' }], isError: true } });
      return schreibe({ jsonrpc: '2.0', id, result: await scanWerkzeug(v, nachricht.params.name, nachricht.params.arguments ?? {}) });
    }
    if (einzeln && nachricht.method === 'tools/call' && LOKAL.has(nachricht.params?.name)) {
      if (!(await tokenRechte()).includes('sicherung'))
        return schreibe({ jsonrpc: '2.0', id, result: { content: [{ type: 'text', text: 'Diesem API-Zugang fehlt das Recht „sicherung“.' }], isError: true } });
      return schreibe({ jsonrpc: '2.0', id, result: await lokalesWerkzeug(v, nachricht.params.name, nachricht.params.arguments ?? {}) });
    }

    const r = await v.anfrage('POST', MCP_PFAD, zeile, { Accept: 'application/json, text/event-stream' });
    if (r.status === 202 || !r.text) return;
    let antwort: any;
    try {
      antwort = JSON.parse(r.text);
    } catch {
      throw new Error(`Server antwortet mit HTTP ${r.status}`);
    }
    // Fehler auf HTTP-Ebene (401, 429 …) kommen ohne passende ID zurück
    if (r.status >= 400 && id !== undefined && antwort?.error) antwort = { jsonrpc: '2.0', id, error: antwort.error };
    if (r.status >= 400 && id === undefined) return log(`HTTP ${r.status}:`, antwort?.error?.message ?? r.text);
    // Werkzeugliste um die lokalen Werkzeuge ergänzen (Sicherung, Foto-Upload von diesem Rechner)
    if (einzeln && nachricht.method === 'tools/list' && Array.isArray(antwort?.result?.tools)) {
      const r = await tokenRechte();
      if (r.includes('sicherung')) antwort.result.tools.push(...LOKALE_WERKZEUGE);
      if (r.includes('schreiben')) antwort.result.tools.push(...SCAN_WERKZEUGE);
    }
    schreibe(antwort);
  } catch (err) {
    log((err as Error).message);
    if (id !== undefined) schreibe({ jsonrpc: '2.0', id, error: { code: -32000, message: `Aufgaben-Server nicht erreichbar: ${(err as Error).message}` } });
  }
}

function beenden(): never {
  v.schliessen();
  process.exit(0);
}

function main(): void {
  try {
    void v.token; // früh melden, wenn kein Token da ist
  } catch (err) {
    log((err as Error).message);
    process.exit(1);
  }
  if (process.env.AUFGABEN_KLASSISCHES_TLS === '1')
    log('Achtung: klassisches TLS erlaubt (Ausnahme). Die Verbindung ist nicht gegen „jetzt mitschneiden, später entschlüsseln“ geschützt.');
  if (process.env.AUFGABEN_SSH) v.basisUrl().catch((err) => log(err.message)); // Tunnel schon vorab aufbauen

  const offen = new Set<Promise<void>>();
  const rl = createInterface({ input: process.stdin });
  rl.on('line', (zeile) => {
    if (!zeile.trim()) return;
    const p = weiterleiten(zeile).finally(() => offen.delete(p));
    offen.add(p);
  });
  rl.on('close', async () => {
    await Promise.allSettled([...offen]);
    beenden();
  });
}

process.on('SIGINT', beenden);
process.on('SIGTERM', beenden);
main();
