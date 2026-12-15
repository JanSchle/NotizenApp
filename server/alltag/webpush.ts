// Web Push ohne Inhalt (RFC 8030) mit VAPID-Anmeldung (RFC 8292), nur mit node:crypto und node:https.
//
// Kryptografie, bewusst als Ausnahme:
// - Es wird KEIN Inhalt verschickt, also auch keine ECDH-Verschlüsselung nach RFC 8291. Die Mitteilung
//   sagt dem Gerät nur „es gibt etwas“; der Service Worker holt die Zahlen über die eigene Verbindung
//   der App (GET /api/push/inhalt).
// - VAPID verlangt eine ES256-Signatur (ECDSA P-256). Die ist nicht quantensicher; eine Alternative
//   bieten die Push-Dienste von Apple, Google und Mozilla nicht an.
// - TLS zum Push-Dienst: angeboten wird zuerst X25519MLKEM768 (hybrid, Post-Quanten), klassische Gruppen
//   nur als Rückfall, weil die Push-Dienste sonst nicht erreichbar wären. Die ausgehandelte Gruppe wird
//   protokolliert.
//
// Schlüssel: ein P-256-Paar für den ganzen Server, beim ersten Bedarf erzeugt. Der private Schlüssel liegt
// wie das SMTP-Passwort in den globalen Einstellungen (settings, user_id = 0), mit dem Hauptschlüssel
// verschlüsselt (AES-256-GCM, AAD „vapid:privat“). Der öffentliche Schlüssel ist öffentlich.

import { createHash, createPrivateKey, createPublicKey, generateKeyPairSync, sign, type KeyObject } from 'node:crypto';
import { request } from 'node:https';
import type { DB } from '../db.ts';
import { entschluessele, verschluessele } from '../crypto.ts';

const KEY_OEFFENTLICH = 'vapid_oeffentlich';
const KEY_PRIVAT = 'vapid_privat';
const AAD_PRIVAT = 'vapid:privat';

/** TLS-Gruppen in dieser Reihenfolge: hybrid Post-Quanten zuerst, klassisch nur als Rückfall. */
export const TLS_GRUPPEN = 'X25519MLKEM768:X25519:P-256';

const b64url = (b: Buffer) => b.toString('base64url');

export interface VapidSchluessel {
  /** öffentlicher Schlüssel als unkomprimierter Punkt (65 Byte), base64url: applicationServerKey */
  oeffentlich: string;
  privat: KeyObject;
}

const cache = new WeakMap<DB, VapidSchluessel>();

/** Unkomprimierter Punkt 0x04 | x | y aus einem öffentlichen P-256-Schlüssel. */
export function rohPunkt(pub: KeyObject): Buffer {
  const jwk = pub.export({ format: 'jwk' }) as { x: string; y: string };
  return Buffer.concat([Buffer.from([4]), Buffer.from(jwk.x, 'base64url'), Buffer.from(jwk.y, 'base64url')]);
}

/** Öffentlicher Schlüssel aus dem unkomprimierten Punkt (für Tests und Prüfungen). */
export function oeffentlichAusPunkt(punkt: string): KeyObject {
  const roh = Buffer.from(punkt, 'base64url');
  if (roh.length !== 65 || roh[0] !== 4) throw new Error('Ungültiger öffentlicher Schlüssel');
  return createPublicKey({ key: { kty: 'EC', crv: 'P-256', x: b64url(roh.subarray(1, 33)), y: b64url(roh.subarray(33)) }, format: 'jwk' });
}

/** Liest das VAPID-Schlüsselpaar oder erzeugt es beim ersten Bedarf. */
export function vapidSchluessel(db: DB, haupt: Buffer): VapidSchluessel {
  const vorhanden = cache.get(db);
  if (vorhanden) return vorhanden;
  const lies = () => {
    const rows = db.prepare('SELECT key, value FROM settings WHERE user_id = 0 AND key IN (?, ?)').all(KEY_OEFFENTLICH, KEY_PRIVAT) as unknown as {
      key: string;
      value: string;
    }[];
    const m = new Map(rows.map((r) => [r.key, r.value]));
    return { pub: m.get(KEY_OEFFENTLICH), priv: m.get(KEY_PRIVAT) };
  };
  let { pub, priv } = lies();
  if (!pub || !priv) {
    const paar = generateKeyPairSync('ec', { namedCurve: 'prime256v1' });
    const der = paar.privateKey.export({ format: 'der', type: 'pkcs8' }) as Buffer;
    const ins = db.prepare('INSERT OR IGNORE INTO settings(user_id, key, value) VALUES (0, ?, ?)');
    const eigene = !db.isTransaction;
    if (eigene) db.exec('BEGIN IMMEDIATE');
    try {
      // erneut lesen: ein anderer Prozess kann inzwischen geschrieben haben
      const nochmal = lies();
      if (!nochmal.pub || !nochmal.priv) {
        db.prepare('DELETE FROM settings WHERE user_id = 0 AND key IN (?, ?)').run(KEY_OEFFENTLICH, KEY_PRIVAT);
        ins.run(KEY_OEFFENTLICH, b64url(rohPunkt(paar.publicKey)));
        ins.run(KEY_PRIVAT, verschluessele(haupt, der.toString('base64'), AAD_PRIVAT));
      }
      if (eigene) db.exec('COMMIT');
    } catch (err) {
      if (eigene) db.exec('ROLLBACK');
      throw err;
    }
    ({ pub, priv } = lies());
  }
  const privat = createPrivateKey({ key: Buffer.from(entschluessele(haupt, priv!, AAD_PRIVAT), 'base64'), format: 'der', type: 'pkcs8' });
  // Paar muss zusammenpassen (sonst lehnen die Push-Dienste jede Signatur ab)
  if (b64url(rohPunkt(createPublicKey(privat))) !== pub) throw new Error('VAPID-Schlüssel passen nicht zusammen');
  const s = { oeffentlich: pub!, privat };
  cache.set(db, s);
  return s;
}

/**
 * VAPID-JWT (ES256): Header {typ, alg}, Nutzlast {aud, exp, sub}. Signatur roh (r | s, je 32 Byte),
 * wie JWS es verlangt, daher dsaEncoding 'ieee-p1363'.
 */
export function vapidJwt(aud: string, sub: string, privat: KeyObject, jetzt = new Date(), gueltigSek = 12 * 3600): string {
  const kopf = b64url(Buffer.from(JSON.stringify({ typ: 'JWT', alg: 'ES256' })));
  const nutz = b64url(Buffer.from(JSON.stringify({ aud, exp: Math.floor(jetzt.getTime() / 1000) + gueltigSek, sub })));
  const daten = `${kopf}.${nutz}`;
  const sig = sign('sha256', Buffer.from(daten), { key: privat, dsaEncoding: 'ieee-p1363' });
  return `${daten}.${b64url(sig)}`;
}

// ---------- Endpunkte ----------

/** Bekannte Push-Dienste: Apple (Safari, iOS ab 16.4), Google (Chrome, Edge auf Android), Microsoft (Edge), Mozilla (Firefox). */
const DIENSTE: ((host: string) => boolean)[] = [
  (h) => h.endsWith('.push.apple.com'),
  (h) => h === 'fcm.googleapis.com',
  (h) => h.endsWith('.notify.windows.com'),
  (h) => h === 'updates.push.services.mozilla.com',
];

/** Prüft einen Push-Endpunkt: nur https, Standard-Port, ohne Anmeldedaten, nur bekannte Dienste. Liefert die URL oder null. */
export function pruefeEndpunkt(roh: unknown): URL | null {
  if (typeof roh !== 'string' || roh.length > 2000) return null;
  let u: URL;
  try {
    u = new URL(roh);
  } catch {
    return null;
  }
  if (u.protocol !== 'https:' || u.port !== '' || u.username || u.password) return null;
  const host = u.hostname.toLowerCase();
  return DIENSTE.some((d) => d(host)) ? u : null;
}

export const endpunktHash = (endpunkt: string) => createHash('sha256').update(endpunkt).digest('hex');

// ---------- Senden ----------

export interface PushErgebnis {
  status: number;
  /** ausgehandelte TLS-Gruppe, z. B. X25519MLKEM768 oder X25519 */
  gruppe?: string;
}

/** Sendefunktion (für Tests austauschbar). */
export type PushSender = (endpunkt: string, header: Record<string, string>) => Promise<PushErgebnis>;

/** Header einer Push-Nachricht ohne Inhalt. */
export function pushHeader(endpunkt: string, s: VapidSchluessel, sub: string, opt: { ttl?: number; dringlichkeit?: 'very-low' | 'low' | 'normal' | 'high'; jetzt?: Date } = {}) {
  const aud = new URL(endpunkt).origin;
  return {
    TTL: String(opt.ttl ?? 4 * 3600),
    Urgency: opt.dringlichkeit ?? 'normal',
    Authorization: `vapid t=${vapidJwt(aud, sub, s.privat, opt.jetzt)}, k=${s.oeffentlich}`,
    'Content-Length': '0',
  };
}

/** Echter Versand per HTTPS (POST mit leerem Body). Protokolliert die TLS-Gruppe, nie den Endpunkt selbst. */
export const httpsSender: PushSender = (endpunkt, header) =>
  new Promise((ok, fehler) => {
    const u = new URL(endpunkt);
    const req = request(
      u,
      {
        method: 'POST',
        headers: header,
        agent: false,
        ecdhCurve: TLS_GRUPPEN,
        minVersion: 'TLSv1.2',
        timeout: 15000,
      },
      (res) => {
        const info = (res.socket as import('node:tls').TLSSocket).getEphemeralKeyInfo?.();
        const gruppe = info && 'name' in info ? String(info.name) : undefined;
        res.resume();
        res.on('end', () => {
          console.log(`Push an ${u.hostname}: HTTP ${res.statusCode}, TLS-Gruppe ${gruppe ?? 'unbekannt'}${gruppe === 'X25519MLKEM768' ? ' (Post-Quanten)' : ' (klassisch, Ausnahme)'}`);
          ok({ status: res.statusCode ?? 0, gruppe });
        });
      },
    );
    req.on('timeout', () => req.destroy(new Error('Zeitüberschreitung')));
    req.on('error', fehler);
    req.end();
  });
