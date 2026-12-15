// Verschlüsselung der Inhalte: AES-256-GCM (symmetrisch, damit quantensicher bei 256-Bit-Schlüsseln).
//
// Schlüsselhierarchie:
//   Hauptschlüssel (32 Byte, außerhalb von Datenbank und Backup, z. B. Docker-Secret)
//     └─ verschlüsselt je Benutzer einen Datenschlüssel (users.schluessel)
//          └─ verschlüsselt die Inhaltsfelder dieses Benutzers
//
// Format eines verschlüsselten Werts: "v1:" + base64(iv[12] | tag[16] | chiffrat)
// Zusätzliche authentifizierte Daten (AAD) binden jeden Wert an Tabelle, Spalte und Benutzer,
// damit sich Werte nicht unbemerkt zwischen Feldern oder Benutzern verschieben lassen.

import { createCipheriv, createDecipheriv, randomBytes } from 'node:crypto';
import { chmodSync, existsSync, readFileSync, writeFileSync } from 'node:fs';

const PRAEFIX = 'v1:';

export function istVerschluesselt(wert: unknown): boolean {
  return typeof wert === 'string' && wert.startsWith(PRAEFIX);
}

export function verschluessele(schluessel: Buffer, klartext: string, aad: string): string {
  const iv = randomBytes(12);
  const c = createCipheriv('aes-256-gcm', schluessel, iv);
  c.setAAD(Buffer.from(aad, 'utf8'));
  const ct = Buffer.concat([c.update(klartext, 'utf8'), c.final()]);
  return PRAEFIX + Buffer.concat([iv, c.getAuthTag(), ct]).toString('base64');
}

export function entschluessele(schluessel: Buffer, wert: string, aad: string): string {
  if (!istVerschluesselt(wert)) return wert; // Altbestand vor der Verschlüsselung
  const roh = Buffer.from(wert.slice(PRAEFIX.length), 'base64');
  const d = createDecipheriv('aes-256-gcm', schluessel, roh.subarray(0, 12));
  d.setAAD(Buffer.from(aad, 'utf8'));
  d.setAuthTag(roh.subarray(12, 28));
  return Buffer.concat([d.update(roh.subarray(28)), d.final()]).toString('utf8');
}

export function neuerSchluessel(): Buffer {
  return randomBytes(32);
}

export function verpackeSchluessel(haupt: Buffer, datenSchluessel: Buffer, userId: number): string {
  return verschluessele(haupt, datenSchluessel.toString('base64'), `schluessel:${userId}`);
}

export function entpackeSchluessel(haupt: Buffer, verpackt: string, userId: number): Buffer {
  const k = Buffer.from(entschluessele(haupt, verpackt, `schluessel:${userId}`), 'base64');
  if (k.length !== 32) throw new Error('Datenschlüssel beschädigt');
  return k;
}

/**
 * Lädt den Hauptschlüssel.
 * - MASTER_KEY_FILE: Datei mit 32 Byte als Base64 (Produktion, z. B. Docker-Secret)
 * - sonst lokal: <dataDir>/master.key wird bei Bedarf erzeugt (nur für Entwicklung/Test)
 */
export function ladeHauptschluessel(dataDir: string, produktion: boolean): Buffer {
  const datei = process.env.MASTER_KEY_FILE;
  if (datei) {
    const k = Buffer.from(readFileSync(datei, 'utf8').trim(), 'base64');
    if (k.length !== 32) throw new Error('MASTER_KEY_FILE muss 32 Byte (Base64) enthalten');
    return k;
  }
  if (produktion) throw new Error('In Produktion ist MASTER_KEY_FILE Pflicht (Schlüssel getrennt von den Daten).');
  const lokal = `${dataDir}/master.key`;
  if (!existsSync(lokal)) {
    writeFileSync(lokal, randomBytes(32).toString('base64') + '\n', { mode: 0o600 });
    chmodSync(lokal, 0o600);
  }
  return Buffer.from(readFileSync(lokal, 'utf8').trim(), 'base64');
}
