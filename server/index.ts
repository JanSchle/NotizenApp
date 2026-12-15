// Startpunkt: node server/index.ts
//
// Umgebungsvariablen:
//   PORT      (Standard 4310)
//   HOST      (Standard 127.0.0.1; im WLAN-Test 0.0.0.0, in Docker 0.0.0.0 hinter nginx)
//   DATA_DIR  (Standard ./data)
//   NODE_ENV=production   Produktion: Hauptschlüssel aus MASTER_KEY_FILE Pflicht, TOTP Pflicht
//   MASTER_KEY_FILE       Datei mit dem Hauptschlüssel (32 Byte Base64), getrennt von DATA_DIR
//   TRUST_PROXY=1         hinter nginx: X-Forwarded-Proto/X-Real-IP auswerten
//   OEFFENTLICHE_ADRESSE  (Link in Erinnerungs-Mails, z. B. https://aufgaben.example.org)
//   TOTP_PFLICHT=0|1      überschreibt die Vorgabe (Produktion: 1, sonst 0)

import { createServer } from 'node:http';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { oeffneDb, sichere } from './db.ts';
import { anzahlBenutzer, aufraeumen } from './auth.ts';
import { raeumeProtokoll } from './konten.ts';
import { raeumeScansAuf } from './scans.ts';
import { sendeErinnerungen } from './erinnerung.ts';
import { alltagJobs } from './alltag/index.ts';
import { ladeHauptschluessel } from './crypto.ts';
import { erstelleApp } from './app.ts';

const wurzel = resolve(fileURLToPath(new URL('..', import.meta.url)));
const PORT = Number(process.env.PORT ?? 4310);
const HOST = process.env.HOST ?? '127.0.0.1';
const DATA_DIR = resolve(process.env.DATA_DIR ?? join(wurzel, 'data'));

const PRODUKTION = process.env.NODE_ENV === 'production';

const db = oeffneDb(DATA_DIR);
const hauptschluessel = ladeHauptschluessel(DATA_DIR, PRODUKTION);
const handle = erstelleApp({
  db,
  webDir: join(wurzel, 'web', 'dist'),
  hauptschluessel,
  hinterProxy: process.env.TRUST_PROXY === '1',
  totpPflicht: process.env.TOTP_PFLICHT ? process.env.TOTP_PFLICHT === '1' : PRODUKTION,
});

function wartung(): void {
  try {
    aufraeumen(db);
    raeumeProtokoll(db);
    const fotos = raeumeScansAuf(db);
    if (fotos) console.log(`Fotos abgeschlossener Scans gelöscht: ${fotos}`);
    const ziel = sichere(db, DATA_DIR);
    console.log(`Sicherung: ${ziel}`);
  } catch (err) {
    console.error('Wartung fehlgeschlagen:', err);
  }
}
wartung();
setInterval(wartung, 24 * 60 * 60 * 1000).unref();

// Tägliche E-Mail-Erinnerungen (nur für Benutzer, die sie eingeschaltet haben), Prüfung alle 10 Minuten
const ADRESSE = process.env.OEFFENTLICHE_ADRESSE || undefined;
const erinnern = () =>
  sendeErinnerungen(db, hauptschluessel, { adresse: ADRESSE })
    .then((n) => n && console.log(`Erinnerungen gesendet: ${n}`))
    .catch((err) => console.error('Erinnerungen fehlgeschlagen:', err));
setTimeout(erinnern, 60_000).unref();
setInterval(erinnern, 10 * 60 * 1000).unref();

// Alltagsfunktionen (z. B. Push-Mitteilungen), ebenfalls alle 10 Minuten
const alltag = () => alltagJobs(db, hauptschluessel, { adresse: ADRESSE }).catch((err) => console.error('Alltag-Jobs fehlgeschlagen:', err));
setTimeout(alltag, 90_000).unref();
setInterval(alltag, 10 * 60 * 1000).unref();

const server = createServer((req, res) => {
  handle(req, res).catch((err) => {
    console.error(err);
    if (!res.headersSent) res.writeHead(500).end();
  });
});
server.requestTimeout = 60_000;

server.listen(PORT, HOST, () => {
  console.log(`Aufgaben läuft auf http://${HOST}:${PORT}  (Daten: ${DATA_DIR})`);
  if (anzahlBenutzer(db) === 0) console.log('Noch kein Benutzer angelegt: npm run benutzer -- anlegen <name>');
});

for (const sig of ['SIGINT', 'SIGTERM'] as const) {
  process.on(sig, () => {
    server.close();
    db.close();
    process.exit(0);
  });
}
