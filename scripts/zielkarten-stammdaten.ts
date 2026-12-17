// Stammdaten des Moduls „Zielkarten“ (Bereiche, Punktekatalog, Zielbibliothek) auf der Kommandozeile.
// Die Stammdaten gelten global für alle Benutzer und enthalten keine Personendaten (Klartext).
//
//   node scripts/zielkarten-stammdaten.ts export            (gespeicherte Stammdaten oder Startwerte als JSON)
//   node scripts/zielkarten-stammdaten.ts import - < datei.json   (prüfen und speichern; unbekannte Felder werden ignoriert)
//
// Im Docker-Container: docker exec -i <container> node scripts/zielkarten-stammdaten.ts import - < stammdaten.json

import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { oeffneDb } from '../server/db.ts';
import { leseStammdaten, speichereStammdaten } from '../server/alltag/zielkarten-daten.ts';

const wurzel = resolve(fileURLToPath(new URL('..', import.meta.url)));
const dataDir = resolve(process.env.DATA_DIR ?? join(wurzel, 'data'));

async function stdin(): Promise<string> {
  const teile: Buffer[] = [];
  for await (const t of process.stdin) teile.push(t as Buffer);
  return Buffer.concat(teile).toString('utf8');
}

const [befehl, quelle] = process.argv.slice(2);
const db = oeffneDb(dataDir);
try {
  switch (befehl) {
    case 'export':
      process.stdout.write(JSON.stringify(leseStammdaten(db), null, 2) + '\n');
      break;
    case 'import': {
      if (quelle !== '-') throw new Error('Aufruf: import -   (JSON von der Standardeingabe)');
      let roh: unknown;
      try {
        roh = JSON.parse(await stdin());
      } catch {
        throw new Error('Kein gültiges JSON auf der Standardeingabe');
      }
      const s = speichereStammdaten(db, roh);
      console.error(
        `Gespeichert: ${s.bereiche.length} Bereiche, ${s.punktekatalog.length} Arten im Punktekatalog, ${s.zielbibliothek.length} Ziele in der Bibliothek.`,
      );
      break;
    }
    default:
      console.error('Aufruf: node scripts/zielkarten-stammdaten.ts export | import -');
      process.exitCode = 1;
  }
} catch (err) {
  console.error((err as Error).message);
  process.exitCode = 1;
} finally {
  db.close();
}
