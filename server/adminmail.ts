// Mails an alle aktiven Admins mit hinterlegter Adresse (Sicherheitsalarme, Wochenbericht,
// selbst gelöschte Konten). Ohne eingerichteten Versand passiert nichts.

import type { DB } from './db.ts';
import { leseEmail } from './auth.ts';
import { mailBereit, sende, type Nachricht } from './mail.ts';

/** Sendet an jeden aktiven Admin einzeln; gibt die Zahl der Empfänger zurück. Fehler je Empfänger werden protokolliert. */
export async function mailAnAdmins(db: DB, haupt: Buffer, n: Omit<Nachricht, 'an'>): Promise<number> {
  if (!mailBereit(db)) return 0;
  const admins = db.prepare("SELECT id FROM users WHERE admin = 1 AND aktiv = 1 AND password_hash != ''").all() as { id: number }[];
  let gesendet = 0;
  for (const { id } of admins) {
    const an = leseEmail(db, haupt, id);
    if (!an) continue;
    try {
      await sende(db, haupt, { ...n, an });
      gesendet++;
    } catch (err) {
      console.error('Admin-Mail fehlgeschlagen:', (err as Error).message);
    }
  }
  return gesendet;
}
