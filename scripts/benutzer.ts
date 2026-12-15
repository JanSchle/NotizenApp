// Benutzerverwaltung auf der Kommandozeile.
//
//   npm run benutzer -- liste
//   npm run benutzer -- anlegen <name> [--admin] [--fuenf-rollen]  (Passwort hier eingeben; --fuenf-rollen = K P C S X statt Vorlage)
//   npm run benutzer -- einladen <name> [--admin]     (Einladungslink ausgeben)
//   npm run benutzer -- reset-link <name>             (Link zum Passwort-Setzen)
//   npm run benutzer -- passwort <name>
//   npm run benutzer -- totp-zuruecksetzen <name>
//   npm run benutzer -- deaktivieren <name> | aktivieren <name>
//
// Im Docker-Container: docker exec -it notizen node scripts/benutzer.ts <befehl> ...

import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { oeffneDb } from '../server/db.ts';
import { ladeHauptschluessel } from '../server/crypto.ts';
import { findeBenutzer, legeBenutzerAn, listeBenutzer, setzeAktiv, setzePasswort, setzeTotpZurueck } from '../server/auth.ts';
import { erzeugeLink, globaleEinstellungen, protokolliere } from '../server/konten.ts';
import { neuesPasswort } from './eingabe.ts';

const wurzel = resolve(fileURLToPath(new URL('..', import.meta.url)));
const dataDir = resolve(process.env.DATA_DIR ?? join(wurzel, 'data'));
const db = oeffneDb(dataDir);
const haupt = ladeHauptschluessel(dataDir, process.env.NODE_ENV === 'production');

const [befehl, name, ...rest] = process.argv.slice(2);

function benutzer(n: string | undefined) {
  if (!n) {
    console.error('Benutzername fehlt');
    process.exit(1);
  }
  const b = findeBenutzer(db, n);
  if (!b) {
    console.error(`Benutzer „${n}“ gibt es nicht`);
    process.exit(1);
  }
  return b;
}

try {
  switch (befehl) {
    case 'liste':
      for (const b of listeBenutzer(db))
        console.log(
          `${b.benutzername.padEnd(20)} ${b.admin ? 'admin ' : '      '}${b.eingeladen ? 'eingeladen' : b.aktiv ? 'aktiv     ' : 'gesperrt  '} TOTP ${b.totp_aktiv ? 'ja' : 'nein'}`,
        );
      break;
    case 'anlegen': {
      if (!name) throw new Error('Aufruf: anlegen <name> [--admin]');
      const b = legeBenutzerAn(db, haupt, name, await neuesPasswort(), rest.includes('--admin'), {
        rollen: rest.includes('--fuenf-rollen') ? undefined : globaleEinstellungen(db).rollen_vorlage,
        standards: true,
      });
      protokolliere(db, 'benutzer_eingeladen', { userId: b.id, details: { weg: 'kommandozeile' } });
      console.log(`Benutzer „${b.benutzername}“ angelegt. Beim ersten Anmelden wird die Zwei-Faktor-Anmeldung eingerichtet.`);
      break;
    }
    case 'einladen': {
      if (!name) throw new Error('Aufruf: einladen <name> [--admin]');
      const b = legeBenutzerAn(db, haupt, name, null, rest.includes('--admin'), { rollen: globaleEinstellungen(db).rollen_vorlage, standards: true });
      const l = erzeugeLink(db, b.id, 'einladung', null);
      protokolliere(db, 'benutzer_eingeladen', { userId: b.id, details: { weg: 'kommandozeile' } });
      console.log(`Einladung für „${b.benutzername}“, gültig bis ${l.ablauf}:\n  https://<adresse>/#/einladung/${l.token}`);
      break;
    }
    case 'reset-link': {
      const b = benutzer(name);
      const l = erzeugeLink(db, b.id, b.eingeladen ? 'einladung' : 'reset', null);
      protokolliere(db, 'reset_link', { userId: b.id, details: { weg: 'kommandozeile' } });
      console.log(`Link für „${b.benutzername}“, gültig bis ${l.ablauf}:\n  https://<adresse>/#/${b.eingeladen ? 'einladung' : 'reset'}/${l.token}`);
      break;
    }
    case 'passwort':
      setzePasswort(db, benutzer(name).id, await neuesPasswort());
      console.log('Passwort geändert, alle Sitzungen beendet.');
      break;
    case 'totp-zuruecksetzen':
      setzeTotpZurueck(db, benutzer(name).id);
      console.log('Zwei-Faktor-Anmeldung zurückgesetzt. Beim nächsten Anmelden neu einrichten.');
      break;
    case 'deaktivieren':
    case 'aktivieren':
      setzeAktiv(db, benutzer(name).id, befehl === 'aktivieren');
      console.log(`Benutzer ${befehl === 'aktivieren' ? 'aktiviert' : 'deaktiviert'}.`);
      break;
    default:
      console.log(
        'Befehle: liste | anlegen <name> [--admin] | einladen <name> [--admin] | reset-link <name> | passwort <name> | totp-zuruecksetzen <name> | deaktivieren <name> | aktivieren <name>',
      );
  }
} catch (err) {
  console.error((err as Error).message);
  process.exitCode = 1;
} finally {
  db.close();
}
