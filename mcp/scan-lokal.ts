// Lokales MCP-Werkzeug: Bilddateien (Notizbuchseiten) von diesem Rechner in den Notizbuch-Scan hochladen.
// Läuft im stdio-Client, weil nur er Dateien auf dem Rechner lesen kann. Braucht das Recht „schreiben“.
// Nur Node-Bordmittel; HEIC/HEIF und große Fotos wandelt macOS mit `sips` in JPEG um (höchstens 1600 px).

import { execFileSync } from 'node:child_process';
import { existsSync, mkdtempSync, readFileSync, rmSync, statSync } from 'node:fs';
import { homedir, tmpdir } from 'node:os';
import { basename, extname, join, resolve } from 'node:path';
import type { Verbindung } from './verbindung.ts';

const MAX_DIREKT = 6 * 1024 * 1024; // darüber verkleinern (der Server nimmt höchstens 8 MB)
const DIREKT = new Set(['.jpg', '.jpeg', '.png', '.webp']);
const UMWANDELN = new Set(['.heic', '.heif', '.tif', '.tiff', '.gif', '.bmp']);

export const SCAN_WERKZEUGE = [
  {
    name: 'scan_datei_hochladen',
    title: 'Notizbuch-Foto hochladen',
    description:
      '[schreibt] Lädt Fotos von Notizbuchseiten von diesem Rechner in den Notizbuch-Scan der App (JPEG, PNG, WebP; HEIC und große Fotos werden auf dem Mac umgewandelt). Danach liest sie der Leser (/aufgaben:scan), geprüft und übernommen wird in der App.',
    inputSchema: {
      type: 'object',
      properties: {
        pfade: { type: 'array', items: { type: 'string' }, minItems: 1, maxItems: 20, description: 'Pfade zu den Bilddateien, absolut oder mit ~' },
      },
      required: ['pfade'],
      additionalProperties: false,
    },
    annotations: { title: 'Notizbuch-Foto hochladen', readOnlyHint: false, destructiveHint: false, idempotentHint: true, openWorldHint: false },
  },
];

function pfad(p: string): string {
  return resolve(p.startsWith('~/') ? join(homedir(), p.slice(2)) : p);
}

/** Liefert die Bilddaten als data-URL; wandelt bei Bedarf mit sips (macOS) um. */
function bildDaten(datei: string): string {
  if (!existsSync(datei) || !statSync(datei).isFile()) throw new Error('Datei nicht gefunden');
  const endung = extname(datei).toLowerCase();
  const groesse = statSync(datei).size;
  if (DIREKT.has(endung) && groesse <= MAX_DIREKT) {
    const mime = endung === '.png' ? 'image/png' : endung === '.webp' ? 'image/webp' : 'image/jpeg';
    return `data:${mime};base64,${readFileSync(datei).toString('base64')}`;
  }
  if (!DIREKT.has(endung) && !UMWANDELN.has(endung)) throw new Error(`Format ${endung || 'ohne Endung'} wird nicht unterstützt (JPEG, PNG, WebP, HEIC)`);
  if (process.platform !== 'darwin') throw new Error('Umwandeln geht nur auf dem Mac. Bitte als JPEG unter 6 MB speichern.');
  const ordner = mkdtempSync(join(tmpdir(), 'aufgaben-scan-'));
  try {
    const ziel = join(ordner, 'seite.jpg');
    execFileSync('sips', ['-s', 'format', 'jpeg', '-s', 'formatOptions', '85', '-Z', '1600', datei, '--out', ziel], { stdio: 'ignore', timeout: 60000 });
    return `data:image/jpeg;base64,${readFileSync(ziel).toString('base64')}`;
  } finally {
    rmSync(ordner, { recursive: true, force: true });
  }
}

export async function scanWerkzeug(v: Verbindung, name: string, args: Record<string, unknown>): Promise<object> {
  try {
    if (name !== 'scan_datei_hochladen') throw new Error(`Unbekanntes Werkzeug ${name}`);
    const pfade = Array.isArray(args.pfade) ? args.pfade.filter((p): p is string => typeof p === 'string' && p.trim() !== '') : [];
    if (!pfade.length) throw new Error('pfade fehlt');
    if (pfade.length > 20) throw new Error('Höchstens 20 Dateien auf einmal');
    const ergebnis: { datei: string; scan_id?: number; status?: string; fehler?: string }[] = [];
    for (const p of pfade) {
      const datei = pfad(p);
      try {
        const s = await v.json<{ id: number; status: string }>('POST', '/api/scans', { bild: bildDaten(datei) });
        ergebnis.push({ datei: basename(datei), scan_id: s.id, status: s.status });
      } catch (err) {
        ergebnis.push({ datei: basename(datei), fehler: (err as Error).message });
      }
    }
    const ok = ergebnis.filter((e) => e.scan_id).length;
    const text = JSON.stringify(
      {
        hochgeladen: ok,
        dateien: ergebnis,
        weiter: ok ? 'Lesen: Leser-Dienst oder /aufgaben:scan. Prüfen und übernehmen in der App (Kamera-Symbol oder Tagesabschluss).' : undefined,
      },
      null,
      2,
    );
    return { content: [{ type: 'text', text }], ...(ok ? {} : { isError: true }) };
  } catch (err) {
    return { content: [{ type: 'text', text: (err as Error).message }], isError: true };
  }
}
