#!/usr/bin/env node
// Sicherung der Aufgaben auf dem Mac (Kommandozeile und Hintergrunddienst).
//
//   node mcp/sicherung.ts erstellen              Sicherung jetzt holen und in ~/Aufgaben-Sicherungen ablegen
//   node mcp/sicherung.ts liste                  lokale Sicherungen anzeigen
//   node mcp/sicherung.ts pruefen <datei>        Sicherung mit dem Server prüfen (ändert nichts)
//   node mcp/sicherung.ts einspielen <datei> --ja   ersetzt ALLE Daten auf dem Server (vorher automatische Sicherung)
//   node mcp/sicherung.ts auto                   nach dem Tagesabschluss sichern (für den Hintergrunddienst)
//   node mcp/sicherung.ts dienst-einrichten      Hintergrunddienst (launchd, alle 30 min) einrichten
//   node mcp/sicherung.ts dienst-entfernen       Hintergrunddienst entfernen
//   node mcp/sicherung.ts dienst-status          Zustand des Dienstes und letzte Log-Zeilen
//
// Verbindung und Token wie beim MCP-Server (verbindung.ts): AUFGABEN_URL bzw. AUFGABEN_SSH, Token im Schlüsselbund.

import { execFileSync } from 'node:child_process';
import { copyFileSync, existsSync, mkdirSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { homedir, userInfo } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { Verbindung } from './verbindung.ts';
import { auflisten, auto, einspielen, erstellen, loeseDatei, ordner, pruefen } from './sicherung-lokal.ts';

const LABEL = 'local.aufgaben.sicherung';
const PLIST = join(homedir(), 'Library', 'LaunchAgents', `${LABEL}.plist`);
// Außerhalb von ~/Documents: dort dürfen Hintergrunddienste ohne Freigabe (TCC) nicht lesen
const DIENST_ORDNER = join(homedir(), 'Library', 'Application Support', 'Aufgaben', 'mcp');
const LOG = join(homedir(), 'Library', 'Logs', 'aufgaben-sicherung.log');
const WEITERGEBEN = [
  'AUFGABEN_SSH',
  'AUFGABEN_SSH_ZIEL',
  'AUFGABEN_URL',
  'AUFGABEN_SCHLUESSELBUND',
  'AUFGABEN_KLASSISCHES_TLS',
  'AUFGABEN_SICHERUNG_DIR',
  'AUFGABEN_SICHERUNG_BEHALTEN',
];

const ausgabe = (o: unknown) => console.log(typeof o === 'string' ? o : JSON.stringify(o, null, 2));
const zeit = () => new Date().toLocaleString('de-DE');
const xml = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');

function launchctl(...args: string[]): string {
  return execFileSync('launchctl', args, { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] });
}

function dienstEinrichten(): void {
  if (process.platform !== 'darwin') throw new Error('Der Hintergrunddienst ist nur für macOS (launchd).');
  if (process.env.AUFGABEN_TOKEN) throw new Error('AUFGABEN_TOKEN nicht für den Dienst verwenden: Token in den Schlüsselbund legen, er gehört nicht in eine plist.');
  if (!process.env.AUFGABEN_SSH && !process.env.AUFGABEN_URL) throw new Error('AUFGABEN_URL (Adresse der App) oder AUFGABEN_SSH (SSH-Host des Servers) setzen.');
  // Client-Dateien kopieren (nur mcp/, keine Abhängigkeiten)
  const quelle = dirname(fileURLToPath(import.meta.url));
  mkdirSync(DIENST_ORDNER, { recursive: true, mode: 0o700 });
  for (const f of readdirSync(quelle).filter((n) => n.endsWith('.ts'))) copyFileSync(join(quelle, f), join(DIENST_ORDNER, f));
  mkdirSync(dirname(LOG), { recursive: true });
  mkdirSync(dirname(PLIST), { recursive: true });

  const env: Record<string, string> = { PATH: '/usr/bin:/bin:/usr/sbin:/sbin', HOME: homedir() };
  for (const k of WEITERGEBEN) if (process.env[k]) env[k] = process.env[k]!;
  const plist = `<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0">
<dict>
  <key>Label</key><string>${LABEL}</string>
  <key>ProgramArguments</key>
  <array>
    <string>${xml(process.execPath)}</string>
    <string>${xml(join(DIENST_ORDNER, 'sicherung.ts'))}</string>
    <string>auto</string>
  </array>
  <key>EnvironmentVariables</key>
  <dict>
${Object.entries(env)
  .map(([k, v]) => `    <key>${xml(k)}</key><string>${xml(v)}</string>`)
  .join('\n')}
  </dict>
  <key>StartInterval</key><integer>1800</integer>
  <key>RunAtLoad</key><true/>
  <key>ProcessType</key><string>Background</string>
  <key>StandardOutPath</key><string>${xml(LOG)}</string>
  <key>StandardErrorPath</key><string>${xml(LOG)}</string>
</dict>
</plist>
`;
  writeFileSync(PLIST, plist, { mode: 0o600 });
  const domain = `gui/${userInfo().uid}`;
  try {
    launchctl('bootout', `${domain}/${LABEL}`);
  } catch {
    /* war nicht geladen */
  }
  launchctl('bootstrap', domain, PLIST);
  ausgabe(`Hintergrunddienst eingerichtet: prüft alle 30 Minuten, ob der Tagesabschluss gemacht ist, und holt dann die Sicherung ab.
  plist:     ${PLIST}
  Programm:  ${join(DIENST_ORDNER, 'sicherung.ts')} (Kopie; nach Updates des Repos erneut einrichten)
  Ablage:    ${ordner()}
  Log:       ${LOG}`);
}

function dienstEntfernen(): void {
  try {
    launchctl('bootout', `gui/${userInfo().uid}/${LABEL}`);
  } catch {
    /* war nicht geladen */
  }
  rmSync(PLIST, { force: true });
  rmSync(DIENST_ORDNER, { recursive: true, force: true });
  ausgabe('Hintergrunddienst entfernt. Die Sicherungen bleiben in ' + ordner());
}

function dienstStatus(): void {
  let geladen = false;
  try {
    launchctl('print', `gui/${userInfo().uid}/${LABEL}`);
    geladen = true;
  } catch {
    /* nicht geladen */
  }
  const log = existsSync(LOG) ? readFileSync(LOG, 'utf8').trim().split('\n').slice(-10).join('\n') : '(noch kein Log)';
  const letzte = auflisten()[0];
  ausgabe(
    `Dienst ${geladen ? 'geladen' : 'NICHT geladen'} (${LABEL})\nLetzte Sicherung: ${letzte ? `${letzte.name} (${letzte.erstellt})` : 'keine'}\nLog ${LOG}:\n${log}`,
  );
}

async function main(): Promise<number> {
  const [befehl, arg, ...rest] = process.argv.slice(2);
  if (befehl === 'dienst-einrichten') return dienstEinrichten(), 0;
  if (befehl === 'dienst-entfernen') return dienstEntfernen(), 0;
  if (befehl === 'dienst-status') return dienstStatus(), 0;
  if (befehl === 'liste') {
    const l = auflisten();
    ausgabe(l.length ? l.map((s) => `${s.name}  ${s.erstellt}  ${s.anzahl ? `${s.anzahl.aufgaben} Aufgaben` : ''}`).join('\n') : `Keine Sicherungen in ${ordner()}`);
    return 0;
  }

  const v = new Verbindung();
  try {
    switch (befehl) {
      case 'erstellen': {
        const s = await erstellen(v);
        ausgabe(`Gesichert: ${s.datei} (${s.anzahl?.aufgaben ?? '?'} Aufgaben, ${s.groesse} Bytes)`);
        return 0;
      }
      case 'pruefen':
        ausgabe(await pruefen(v, loeseDatei(arg ?? '', false)));
        return 0;
      case 'einspielen': {
        if (!rest.includes('--ja')) {
          ausgabe('Einspielen ersetzt ALLE Aufgaben, Personen, den Verlauf und die Einstellungen auf dem Server.');
          ausgabe(await pruefen(v, loeseDatei(arg ?? '', false)));
          ausgabe('Zum Ausführen mit --ja wiederholen. Der aktuelle Stand wird vorher automatisch gesichert.');
          return 2;
        }
        ausgabe(await einspielen(v, loeseDatei(arg ?? '', false)));
        return 0;
      }
      case 'auto': {
        const s = await auto(v);
        if (s) console.log(`${zeit()} Sicherung nach Tagesabschluss: ${s.datei}`);
        return 0;
      }
      default:
        ausgabe(readFileSync(fileURLToPath(import.meta.url), 'utf8').split('\n').slice(1, 12).map((z) => z.replace(/^\/\/ ?/, '')).join('\n'));
        return befehl ? 1 : 0;
    }
  } catch (err) {
    console.error(`${zeit()} Fehler: ${(err as Error).message}`);
    return 1;
  } finally {
    v.schliessen();
  }
}

main().then((code) => process.exit(code));
