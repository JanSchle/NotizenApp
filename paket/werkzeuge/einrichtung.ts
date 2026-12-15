#!/usr/bin/env node
// Einrichtungshelfer des Claude-Code-Plugins „aufgaben“. Wird vom Skill /aufgaben:einrichten aufgerufen,
// kann aber auch von Hand laufen. Fragt nie nach Tokens und gibt nie einen Token aus.
//
//   node einrichtung.ts pruefen                    Stand der Einrichtung (ändert nichts)
//   node einrichtung.ts verbindung https [--klassisch]
//                                                  Verbindung direkt über HTTPS; ohne --klassisch nur mit ML-KEM
//   node einrichtung.ts token-befehl mcp|scan      Befehl, mit dem der Benutzer den Token selbst sicher ablegt
//   node einrichtung.ts installieren               Programmdateien an einen festen Ort kopieren (für Hintergrunddienste)
//   node einrichtung.ts leser-einrichten           Notizbuch-Leser, prüft jede Minute (macOS/Linux; Windows: Befehl)
//   node einrichtung.ts sicherung-einrichten       Sicherung nach dem Tagesabschluss (macOS)
//   node einrichtung.ts leser-jetzt                Notizbuch-Leser einmal sofort laufen lassen
//   node einrichtung.ts entfernen                  Dienste und Verbindungsdatei entfernen (Tokens bleiben)

import { spawnSync } from 'node:child_process';
import { copyFileSync, existsSync, mkdirSync, readFileSync, readdirSync, rmSync, writeFileSync, chmodSync } from 'node:fs';
import { connect } from 'node:tls';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { userInfo } from 'node:os';
import { datenOrdner, konfigDatei, leseKonfig, Verbindung, type VerbindungsKonfig } from '../mcp/verbindung.ts';

const WURZEL = join(dirname(fileURLToPath(import.meta.url)), '..');
const MAC = process.platform === 'darwin';
const WIN = process.platform === 'win32';
const zeile = (t = '') => console.log(t);

interface ServerInfo {
  url: string;
  name: string;
}
function serverInfo(): ServerInfo {
  try {
    const s = JSON.parse(readFileSync(join(WURZEL, 'server.json'), 'utf8')) as Partial<ServerInfo>;
    if (s.url && /^https:\/\//.test(s.url)) return { url: s.url.replace(/\/+$/, ''), name: s.name ?? 'Aufgaben-App' };
  } catch {
    /* fehlt */
  }
  throw new Error('server.json fehlt im Paket. Paket neu aus der App herunterladen (Hilfe → Claude Code).');
}

function laeuft(befehl: string, args: string[]): { ok: boolean; text: string } {
  const r = spawnSync(befehl, args, { encoding: 'utf8', timeout: 20000 });
  return { ok: r.status === 0, text: `${r.stdout ?? ''}${r.stderr ?? ''}`.trim() };
}

function tokenVorhanden(art: 'mcp' | 'scan'): boolean {
  if (MAC) return laeuft('security', ['find-generic-password', '-s', `aufgaben-${art}`]).ok;
  if (WIN) return existsSync(join(datenOrdner(), `${art}-token.dat`));
  return false; // Linux: nur über AUFGABEN_TOKEN
}

function pqTls(url: string): Promise<{ ok: boolean; gruppe?: string; fehler?: string }> {
  const u = new URL(url);
  return new Promise((ok) => {
    const s = connect({ host: u.hostname, port: Number(u.port) || 443, servername: u.hostname, minVersion: 'TLSv1.3', ecdhCurve: 'X25519MLKEM768' }, () => {
      const info = s.getEphemeralKeyInfo() as { name?: string };
      s.end();
      ok({ ok: true, gruppe: info?.name ?? 'X25519MLKEM768' });
    });
    s.setTimeout(15000, () => s.destroy(new Error('Zeitüberschreitung')));
    s.on('error', (e) => ok({ ok: false, fehler: e.message }));
  });
}

async function pruefen(): Promise<void> {
  const server = (() => {
    try {
      return serverInfo();
    } catch {
      return null;
    }
  })();
  const nodeHaupt = Number(process.versions.node.split('.')[0]);
  zeile(`System:        ${process.platform} ${process.arch}, Node ${process.versions.node} ${nodeHaupt >= 24 ? '(ok)' : '(zu alt, mindestens 24 nötig)'}`);
  const claude = laeuft(WIN ? 'where' : 'which', ['claude']);
  zeile(`Claude Code:   ${claude.ok ? 'gefunden' : 'nicht im PATH (für den Notizbuch-Leser nötig)'}`);
  zeile(`Server:        ${server ? `${server.name} · ${server.url}` : 'server.json fehlt'}`);
  const k = leseKonfig();
  zeile(`Verbindung:    ${k?.url ? `HTTPS ${k.url}${k.klassischesTls ? ' mit klassischem TLS (Ausnahme)' : ' nur mit ML-KEM'}` : 'noch nicht festgelegt'} [${konfigDatei()}]`);
  zeile(`Token MCP:     ${tokenVorhanden('mcp') ? 'abgelegt' : 'fehlt'}`);
  zeile(`Token Scan:    ${tokenVorhanden('scan') ? 'abgelegt' : 'fehlt (nur für den Notizbuch-Leser nötig)'}`);
  zeile(`Programmkopie: ${existsSync(join(datenOrdner(), 'mcp', 'stdio.ts')) ? join(datenOrdner(), 'mcp') : 'noch nicht installiert'}`);
  if (MAC) {
    const uid = userInfo().uid;
    for (const [name, label] of [
      ['Leser-Dienst', 'local.aufgaben.leser'],
      ['Sicherung', 'local.aufgaben.sicherung'],
    ]) {
      zeile(`${(name + ':').padEnd(15)}${laeuft('launchctl', ['print', `gui/${uid}/${label}`]).ok ? 'eingerichtet' : 'nicht eingerichtet'}`);
    }
  } else if (WIN) {
    zeile(`Leser-Dienst:  ${laeuft('schtasks', ['/Query', '/TN', 'Aufgaben-Leser']).ok ? 'eingerichtet' : 'nicht eingerichtet'}`);
  }
  if (k && tokenVorhanden('mcp')) {
    const v = new Verbindung();
    try {
      const z = await v.json<{ benutzer: string; token: { name: string; rechte: string[] } | null }>('GET', '/api/zugang');
      zeile(`Verbindungstest: ok, angemeldet als ${z.benutzer}, Zugang „${z.token?.name ?? '?'}“, Rechte: ${(z.token?.rechte ?? []).join(', ')}`);
    } catch (e) {
      zeile(`Verbindungstest: FEHLER ${(e as Error).message}`);
    } finally {
      v.schliessen();
    }
  }
}

async function verbindung(art: string | undefined, rest: string[]): Promise<void> {
  let k: VerbindungsKonfig;
  if (art === 'https') {
    const { url } = serverInfo();
    const klassisch = rest.includes('--klassisch');
    const t = await pqTls(url);
    if (t.ok) zeile(`HTTPS mit ${t.gruppe}: quantensicherer Schlüsselaustausch ok.`);
    else if (!klassisch) {
      zeile(`Der Server handelt kein ML-KEM aus (${t.fehler}).`);
      zeile('Nur klassisches TLS ist möglich (nicht geschützt gegen „jetzt mitschneiden, später entschlüsseln“).');
      zeile('Erst nach ausdrücklicher Zustimmung des Benutzers: verbindung https --klassisch');
      process.exitCode = 3;
      return;
    }
    k = { url, ...(t.ok ? {} : { klassischesTls: true }) };
  } else throw new Error('Aufruf: verbindung https [--klassisch]');
  mkdirSync(datenOrdner(), { recursive: true, mode: 0o700 });
  writeFileSync(konfigDatei(), JSON.stringify(k, null, 2) + '\n', { mode: 0o600 });
  zeile(`Gespeichert: ${konfigDatei()}`);
}

function tokenBefehl(art: string | undefined): void {
  if (art !== 'mcp' && art !== 'scan') throw new Error('Aufruf: token-befehl mcp|scan');
  if (MAC) {
    zeile(`security add-generic-password -U -s aufgaben-${art} -a "$USER" -w`);
  } else if (WIN) {
    const datei = join(datenOrdner(), `${art}-token.dat`);
    zeile(
      `powershell -NoProfile -Command "New-Item -ItemType Directory -Force '${datenOrdner()}' | Out-Null; Read-Host -AsSecureString 'Token' | ConvertFrom-SecureString | Set-Content -Encoding ASCII '${datenOrdner()}\\${art}-token.dat'"`,
    );
    zeile(`(legt ${datei} an, mit DPAPI verschlüsselt)`);
  } else {
    zeile('Linux: Token als Umgebungsvariable AUFGABEN_TOKEN bereitstellen, z. B. aus einem Passwortmanager. Nicht in Dateien im Klartext ablegen.');
  }
}

function installieren(): void {
  const ziel = datenOrdner();
  for (const teil of ['mcp', 'leser']) {
    const q = join(WURZEL, teil);
    const z = join(ziel, teil);
    mkdirSync(z, { recursive: true, mode: 0o700 });
    for (const f of readdirSync(q)) copyFileSync(join(q, f), join(z, f));
  }
  if (!WIN) chmodSync(join(ziel, 'leser', 'leser.sh'), 0o700);
  zeile(`Programmdateien kopiert nach ${ziel} (mcp/, leser/).`);
}

function leserEinrichten(): void {
  const k = leseKonfig();
  if (!k) throw new Error('Zuerst die Verbindung festlegen (verbindung https).');
  const { url } = serverInfo();
  installieren();
  if (WIN) {
    zeile('Unter Windows fragt der Leser den Scan-Token selbst ab. Der Benutzer führt im Terminal aus:');
    zeile(`powershell -ExecutionPolicy Bypass -File "${join(datenOrdner(), 'leser', 'leser.ps1')}" -Einrichten -Adresse ${url}`);
    return;
  }
  if (!tokenVorhanden('scan')) throw new Error('Scan-Token fehlt (token-befehl scan).');
  const env = { ...process.env, AUFGABEN_ADRESSE: url, AUFGABEN_REPO: datenOrdner() };
  const r = spawnSync('bash', [join(datenOrdner(), 'leser', 'leser.sh'), 'einrichten'], { env, encoding: 'utf8' });
  zeile(`${r.stdout ?? ''}${r.stderr ?? ''}`.trim());
  if (r.status !== 0) process.exitCode = 1;
}

function leserJetzt(): void {
  const k = leseKonfig();
  if (!k) throw new Error('Zuerst die Verbindung festlegen (verbindung https).');
  const { url } = serverInfo();
  if (WIN) {
    const r = spawnSync('powershell', ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', join(WURZEL, 'leser', 'leser.ps1'), '-Adresse', url], { stdio: 'inherit' });
    zeile(`Leser beendet (Log: ${join(datenOrdner(), 'leser.log')})`);
    if (r.status !== 0) process.exitCode = 1;
    return;
  }
  const env = { ...process.env, AUFGABEN_ADRESSE: url, AUFGABEN_REPO: WURZEL };
  const r = spawnSync('bash', [join(WURZEL, 'leser', 'leser.sh')], { env, stdio: 'inherit' });
  if (r.status !== 0) process.exitCode = 1;
}

function sicherungEinrichten(): void {
  if (!MAC) throw new Error('Der Sicherungsdienst gibt es nur für macOS. Sichern geht überall mit /aufgaben:tagesabschluss.');
  if (!leseKonfig()) throw new Error('Zuerst die Verbindung festlegen (verbindung https).');
  installieren();
  const r = spawnSync(process.execPath, [join(datenOrdner(), 'mcp', 'sicherung.ts'), 'dienst-einrichten'], { encoding: 'utf8' });
  zeile(`${r.stdout ?? ''}${r.stderr ?? ''}`.trim());
  if (r.status !== 0) process.exitCode = 1;
}

function entfernen(): void {
  if (MAC) {
    const leser = join(datenOrdner(), 'leser', 'leser.sh');
    if (existsSync(leser)) spawnSync('bash', [leser, 'entfernen'], { stdio: 'inherit' });
    const sich = join(datenOrdner(), 'mcp', 'sicherung.ts');
    if (existsSync(sich)) spawnSync(process.execPath, [sich, 'dienst-entfernen'], { stdio: 'inherit' });
  } else if (WIN) {
    const leser = join(datenOrdner(), 'leser', 'leser.ps1');
    if (existsSync(leser)) spawnSync('powershell', ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', leser, '-Entfernen'], { stdio: 'inherit' });
  }
  rmSync(konfigDatei(), { force: true });
  for (const teil of ['mcp', 'leser']) rmSync(join(datenOrdner(), teil), { recursive: true, force: true });
  zeile('Dienste, Programmkopie und Verbindungsdatei entfernt. Tokens bleiben; in der App widerrufen und ggf. aus dem Schlüsselbund löschen.');
  if (MAC) zeile('security delete-generic-password -s aufgaben-mcp ; security delete-generic-password -s aufgaben-scan');
}

async function main(): Promise<void> {
  const [befehl, ...rest] = process.argv.slice(2);
  switch (befehl) {
    case 'pruefen':
      return pruefen();
    case 'verbindung':
      return verbindung(rest[0], rest.slice(1));
    case 'token-befehl':
      return tokenBefehl(rest[0]);
    case 'installieren':
      return installieren();
    case 'leser-einrichten':
      return leserEinrichten();
    case 'sicherung-einrichten':
      return sicherungEinrichten();
    case 'leser-jetzt':
      return leserJetzt();
    case 'entfernen':
      return entfernen();
    default:
      zeile('Aufruf: einrichtung.ts pruefen | verbindung https [--klassisch] | token-befehl mcp|scan | installieren | leser-einrichten | leser-jetzt | sicherung-einrichten | entfernen');
      process.exitCode = 2;
  }
}

main().catch((e) => {
  console.error(`Fehler: ${(e as Error).message}`);
  process.exitCode = 1;
});
