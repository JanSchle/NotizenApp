// Legt Personen für einen Benutzer aus einer JSON-Datei an (bestehende Namen werden übersprungen).
// Die Datei gehört nicht ins Repository, z. B. data/personen.json:
//   [{ "name": "Vorname", "bereich": "Abteilung", "beziehung": "mitarbeiter" }, ...]
// Aufruf: npm run personen -- <benutzer> <datei.json>
// Datei über stdin: npm run personen -- <benutzer> -

import { readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { oeffneDb } from '../server/db.ts';
import { ladeHauptschluessel } from '../server/crypto.ts';
import { findeBenutzer, kontext } from '../server/auth.ts';
import { erstellePerson, listePersonen } from '../server/repo.ts';

const wurzel = resolve(fileURLToPath(new URL('..', import.meta.url)));
const [name, datei] = process.argv.slice(2);
if (!name || !datei) {
  console.error('Aufruf: npm run personen -- <benutzer> <datei.json | ->');
  process.exit(1);
}
const dataDir = resolve(process.env.DATA_DIR ?? join(wurzel, 'data'));
const db = oeffneDb(dataDir);
const haupt = ladeHauptschluessel(dataDir, process.env.NODE_ENV === 'production');
const b = findeBenutzer(db, name);
if (!b) {
  console.error(`Benutzer „${name}“ gibt es nicht`);
  process.exit(1);
}
const k = kontext(db, haupt, b.id);
const vorhanden = new Set(listePersonen(k).map((p) => p.name.toLowerCase()));
const liste = JSON.parse(readFileSync(datei === '-' ? 0 : datei, 'utf8'));
for (const p of liste) {
  if (vorhanden.has(String(p.name).toLowerCase())) {
    console.log(`übersprungen: ${p.name}`);
    continue;
  }
  const neu = erstellePerson(k, p);
  console.log(`angelegt: ${neu.name} (${neu.beziehung})`);
}
db.close();
