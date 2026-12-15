// TOTP nach RFC 6238 (HMAC-SHA-1, 6 Stellen, 30 s), kompatibel mit Authenticator-Apps und Apple Passwörter.
// HMAC ist symmetrisch und damit nicht durch Quantenrechner gebrochen.

import { createHmac, randomBytes, timingSafeEqual } from 'node:crypto';

const ALPHABET = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';

export function base32(buf: Buffer): string {
  let bits = 0;
  let wert = 0;
  let out = '';
  for (const b of buf) {
    wert = (wert << 8) | b;
    bits += 8;
    while (bits >= 5) {
      out += ALPHABET[(wert >>> (bits - 5)) & 31];
      bits -= 5;
    }
  }
  if (bits > 0) out += ALPHABET[(wert << (5 - bits)) & 31];
  return out;
}

export function ausBase32(s: string): Buffer {
  const sauber = s.toUpperCase().replace(/[^A-Z2-7]/g, '');
  let bits = 0;
  let wert = 0;
  const out: number[] = [];
  for (const z of sauber) {
    wert = (wert << 5) | ALPHABET.indexOf(z);
    bits += 5;
    if (bits >= 8) {
      out.push((wert >>> (bits - 8)) & 255);
      bits -= 8;
    }
  }
  return Buffer.from(out);
}

export function neuesGeheimnis(): string {
  return base32(randomBytes(20)); // 160 Bit, wie von RFC 4226 empfohlen
}

export function code(geheimnis: string, zeitpunktMs = Date.now(), schritt = 0): string {
  const zaehler = Math.floor(zeitpunktMs / 1000 / 30) + schritt;
  const buf = Buffer.alloc(8);
  buf.writeBigUInt64BE(BigInt(zaehler));
  const h = createHmac('sha1', ausBase32(geheimnis)).update(buf).digest();
  const o = h[h.length - 1] & 15;
  const zahl = ((h[o] & 127) << 24) | (h[o + 1] << 16) | (h[o + 2] << 8) | h[o + 3];
  return String(zahl % 1_000_000).padStart(6, '0');
}

/** Prüft einen Code mit ±1 Zeitschritt Toleranz. Liefert den Zeitschritt (gegen Wiederverwendung) oder null. */
export function pruefeCode(geheimnis: string, eingabe: string, zeitpunktMs = Date.now()): number | null {
  const e = eingabe.replace(/\s/g, '');
  if (!/^\d{6}$/.test(e)) return null;
  const basis = Math.floor(zeitpunktMs / 1000 / 30);
  for (const s of [0, -1, 1]) {
    const soll = Buffer.from(code(geheimnis, zeitpunktMs, s));
    if (timingSafeEqual(soll, Buffer.from(e))) return basis + s;
  }
  return null;
}

export function otpauthUri(geheimnis: string, benutzer: string, aussteller = 'Aufgaben'): string {
  const label = encodeURIComponent(`${aussteller}:${benutzer}`);
  return `otpauth://totp/${label}?secret=${geheimnis}&issuer=${encodeURIComponent(aussteller)}&algorithm=SHA1&digits=6&period=30`;
}
