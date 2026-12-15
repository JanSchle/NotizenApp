// Einrichtungspaket für Claude Code (Plugin „aufgaben“ als Zip), nur für angemeldete Sitzungen.
// Gebaut bei Bedarf aus paket/ (Skills, Manifest, Helfer), mcp/ (Client) und dem Leser (web/…/leser).
// Eigener kleiner Zip-Schreiber (Deflate aus zlib), keine Abhängigkeiten.

import { deflateRawSync, crc32 } from 'node:zlib';
import { existsSync, lstatSync, readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

const wurzel = fileURLToPath(new URL('..', import.meta.url));
const ORDNER = 'Aufgaben-Claude';

interface Eintrag {
  name: string;
  daten: Buffer;
}

function sammle(quelle: string, ziel: string, aus: Eintrag[], ohne: Set<string> = new Set()): void {
  for (const n of readdirSync(quelle).sort()) {
    if (ohne.has(n) || n === '.DS_Store') continue;
    const p = join(quelle, n);
    const st = lstatSync(p);
    if (st.isSymbolicLink()) continue; // mcp/ und leser/ kommen aus ihren echten Ordnern
    if (st.isDirectory()) sammle(p, `${ziel}/${n}`, aus);
    else if (st.isFile()) aus.push({ name: `${ziel}/${n}`, daten: readFileSync(p) });
  }
}

function leserOrdner(webDir: string): string {
  for (const d of [join(webDir, 'leser'), join(wurzel, 'web', 'public', 'leser')]) if (existsSync(join(d, 'leser.sh'))) return d;
  throw new Error('Leser-Skripte nicht gefunden');
}

/** Dateien des Pakets (ohne server.json), stabil sortiert. */
export function paketDateien(webDir: string): Eintrag[] {
  const aus: Eintrag[] = [];
  sammle(join(wurzel, 'paket'), ORDNER, aus);
  const mcp = join(wurzel, 'mcp');
  for (const n of readdirSync(mcp).filter((x) => x.endsWith('.ts')).sort()) aus.push({ name: `${ORDNER}/mcp/${n}`, daten: readFileSync(join(mcp, n)) });
  const leser = leserOrdner(webDir);
  for (const n of ['leser.sh', 'leser.ps1']) aus.push({ name: `${ORDNER}/leser/${n}`, daten: readFileSync(join(leser, n)) });
  return aus;
}

function dosZeit(d: Date): { zeit: number; datum: number } {
  return {
    zeit: (d.getHours() << 11) | (d.getMinutes() << 5) | Math.floor(d.getSeconds() / 2),
    datum: ((d.getFullYear() - 1980) << 9) | ((d.getMonth() + 1) << 5) | d.getDate(),
  };
}

/** Minimaler Zip-Schreiber (Deflate, UTF-8-Namen, Unix-Rechte für Skripte). */
export function zip(eintraege: Eintrag[], jetzt = new Date()): Buffer {
  const { zeit, datum } = dosZeit(jetzt);
  const lokal: Buffer[] = [];
  const zentral: Buffer[] = [];
  let versatz = 0;
  for (const e of eintraege) {
    const name = Buffer.from(e.name, 'utf8');
    const gepackt = deflateRawSync(e.daten, { level: 9 });
    const pruef = crc32(e.daten) >>> 0;
    const kopf = Buffer.alloc(30);
    kopf.writeUInt32LE(0x04034b50, 0);
    kopf.writeUInt16LE(20, 4);
    kopf.writeUInt16LE(0x0800, 6); // UTF-8
    kopf.writeUInt16LE(8, 8); // Deflate
    kopf.writeUInt16LE(zeit, 10);
    kopf.writeUInt16LE(datum, 12);
    kopf.writeUInt32LE(pruef, 14);
    kopf.writeUInt32LE(gepackt.length, 18);
    kopf.writeUInt32LE(e.daten.length, 22);
    kopf.writeUInt16LE(name.length, 26);
    kopf.writeUInt16LE(0, 28);
    lokal.push(kopf, name, gepackt);

    const ausfuehrbar = /\.(sh)$/.test(e.name);
    const z = Buffer.alloc(46);
    z.writeUInt32LE(0x02014b50, 0);
    z.writeUInt16LE((3 << 8) | 20, 4); // erstellt unter Unix → Rechte gelten
    z.writeUInt16LE(20, 6);
    z.writeUInt16LE(0x0800, 8);
    z.writeUInt16LE(8, 10);
    z.writeUInt16LE(zeit, 12);
    z.writeUInt16LE(datum, 14);
    z.writeUInt32LE(pruef, 16);
    z.writeUInt32LE(gepackt.length, 20);
    z.writeUInt32LE(e.daten.length, 24);
    z.writeUInt16LE(name.length, 28);
    z.writeUInt16LE(0, 30);
    z.writeUInt16LE(0, 32);
    z.writeUInt16LE(0, 34);
    z.writeUInt16LE(0, 36);
    z.writeUInt32LE(((ausfuehrbar ? 0o100755 : 0o100644) << 16) >>> 0, 38);
    z.writeUInt32LE(versatz, 42);
    zentral.push(z, name);
    versatz += kopf.length + name.length + gepackt.length;
  }
  const zentralGroesse = zentral.reduce((n, b) => n + b.length, 0);
  const ende = Buffer.alloc(22);
  ende.writeUInt32LE(0x06054b50, 0);
  ende.writeUInt16LE(eintraege.length, 8);
  ende.writeUInt16LE(eintraege.length, 10);
  ende.writeUInt32LE(zentralGroesse, 12);
  ende.writeUInt32LE(versatz, 16);
  return Buffer.concat([...lokal, ...zentral, ende]);
}

/** Zip für eine Server-Adresse; server.json sagt dem Plugin, wohin es sich verbindet. */
export function einrichtungsPaket(webDir: string, adresse: string): Buffer {
  const dateien = paketDateien(webDir);
  dateien.push({ name: `${ORDNER}/server.json`, daten: Buffer.from(JSON.stringify({ name: 'Aufgaben-App', url: adresse }, null, 2) + '\n') });
  return zip(dateien);
}

export const PAKET_DATEINAME = 'aufgaben-claude-code.zip';
