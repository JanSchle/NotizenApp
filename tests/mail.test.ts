// E-Mail: SMTP-Ablauf gegen einen Test-Server, Nachrichtenaufbau, TLS-Vorgaben, Konfiguration.

import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import net from 'node:net';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { randomBytes } from 'node:crypto';
import { oeffneDb } from '../server/db.ts';
import { baueNachricht, mailBereit, mailKonfig, sende, setzeMailKonfig, tlsOptionen } from '../server/mail.ts';

const dir = mkdtempSync(join(tmpdir(), 'aufgaben-mail-'));
const db = oeffneDb(dir);
const haupt = randomBytes(32);
after(() => {
  db.close();
  rmSync(dir, { recursive: true, force: true });
});

/** Minimaler SMTP-Server: protokolliert Befehle und die DATA-Nachricht. */
function testServer(auth = 'PLAIN LOGIN') {
  const befehle: string[] = [];
  let nachricht = '';
  const server = net.createServer((s) => {
    let puffer = '';
    let inData = false;
    s.write('220 test ESMTP\r\n');
    s.on('data', (d) => {
      puffer += d.toString();
      let i;
      while ((i = puffer.indexOf('\r\n')) >= 0) {
        const zeile = puffer.slice(0, i);
        puffer = puffer.slice(i + 2);
        if (inData) {
          if (zeile === '.') {
            inData = false;
            s.write('250 OK queued\r\n');
          } else nachricht += zeile + '\r\n';
          continue;
        }
        befehle.push(zeile);
        if (zeile.startsWith('EHLO')) s.write(`250-test\r\n250 AUTH ${auth}\r\n`);
        else if (zeile.startsWith('AUTH PLAIN')) s.write('235 ok\r\n');
        else if (zeile.startsWith('MAIL FROM') || zeile.startsWith('RCPT TO')) s.write('250 ok\r\n');
        else if (zeile === 'DATA') {
          inData = true;
          s.write('354 go\r\n');
        } else if (zeile === 'QUIT') s.end('221 bye\r\n');
        else s.write('500 ?\r\n');
      }
    });
  });
  return { server, befehle, nachricht: () => nachricht };
}

test('Standard: IONOS mit erlaubter klassischer Ausnahme (ML-KEM zuerst angeboten), nicht aktiv', () => {
  const k = mailKonfig(db);
  assert.equal(k.host, 'smtp.ionos.de');
  assert.equal(k.port, 465);
  assert.equal(k.schluesselaustausch, 'klassisch');
  assert.equal(mailBereit(db), false);
  assert.match(String(tlsOptionen(k).ecdhCurve), /^X25519MLKEM768:/);
  assert.deepEqual(tlsOptionen({ ...k, schluesselaustausch: 'pq' }), { servername: 'smtp.ionos.de', ecdhCurve: 'X25519MLKEM768', minVersion: 'TLSv1.3' });
});

test('Konfiguration: Passwort verschlüsselt, nie zurückgegeben, Eingaben geprüft', () => {
  const k = setzeMailKonfig(db, haupt, {
    aktiv: true,
    benutzer: 'app@example.org',
    passwort: 'smtp-geheim',
    absender: 'app@example.org',
    absender_name: 'Aufgaben',
  });
  assert.equal(k.passwort_gesetzt, true);
  assert.ok(!JSON.stringify(k).includes('smtp-geheim'));
  const roh = (db.prepare("SELECT value FROM settings WHERE user_id = 0 AND key = 'smtp_passwort'").get() as { value: string }).value;
  assert.match(roh, /^v1:/);
  assert.equal(mailBereit(db), true);
  assert.throws(() => setzeMailKonfig(db, haupt, { host: 'evil\r\nRCPT' }));
  assert.throws(() => setzeMailKonfig(db, haupt, { absender: 'kein-at' }));
  assert.throws(() => setzeMailKonfig(db, haupt, { port: 70000 }));
  assert.throws(() => setzeMailKonfig(db, haupt, { unbekannt: 1 }));
});

test('Nachricht: UTF-8-Betreff, Base64-Körper, keine Kopfzeilen-Injektion', () => {
  const n = baueNachricht({ absender: 'app@example.org', absender_name: 'Aufgaben-App' }, { an: 'mia@example.org', betreff: 'Prüfung\r\nBcc: x@y.z', text: 'Grüße' });
  assert.match(n, /^Subject: =\?UTF-8\?B\?/m);
  assert.ok(!/^Bcc:/m.test(n));
  assert.ok(n.includes(Buffer.from('Grüße').toString('base64')));
  assert.throws(() => baueNachricht({ absender: 'a@b.de', absender_name: '' }, { an: 'x@y.de>\r\nRCPT TO:<z@q.de', betreff: '', text: '' }));
});

test('SMTP-Ablauf: AUTH PLAIN, Umschlag, DATA; Passwort taucht in Fehlern nicht auf', async () => {
  const t = testServer();
  await new Promise<void>((ok) => t.server.listen(0, '127.0.0.1', ok));
  const port = (t.server.address() as net.AddressInfo).port;
  const verbinde = () =>
    new Promise<net.Socket>((ok) => {
      const s = net.connect(port, '127.0.0.1', () => ok(s));
    });
  await sende(db, haupt, { an: 'mia@example.org', betreff: 'Hallo', text: 'Zeile 1\n.Zeile mit Punkt' }, { verbinde });
  assert.equal(t.befehle[0], 'EHLO example.org');
  assert.equal(t.befehle[1], `AUTH PLAIN ${Buffer.from('\0app@example.org\0smtp-geheim').toString('base64')}`);
  assert.equal(t.befehle[2], 'MAIL FROM:<app@example.org>');
  assert.equal(t.befehle[3], 'RCPT TO:<mia@example.org>');
  assert.match(t.nachricht(), /^From: Aufgaben <app@example.org>/m);
  assert.ok(t.nachricht().includes(Buffer.from('Zeile 1\r\n.Zeile mit Punkt').toString('base64').slice(0, 20)));
  t.server.close();

  // Server lehnt ab: Fehlermeldung ohne Passwort
  const boese = net.createServer((s) => s.end('554 smtp-geheim abgelehnt\r\n'));
  await new Promise<void>((ok) => boese.listen(0, '127.0.0.1', ok));
  const p2 = (boese.address() as net.AddressInfo).port;
  await assert.rejects(
    sende(db, haupt, { an: 'mia@example.org', betreff: 'x', text: 'y' }, { verbinde: () => new Promise((ok) => { const s = net.connect(p2, '127.0.0.1', () => ok(s)); }) }),
    (err: Error) => err.message.includes('***') && !err.message.includes('smtp-geheim'),
  );
  boese.close();
});

test('Mail mit HTML geht als multipart/alternative, Text bleibt erster Teil', () => {
  const roh = baueNachricht({ absender: 'app@example.org', absender_name: 'Aufgaben-App' }, { an: 'mia@example.org', betreff: 'Hallo', text: 'Nur Text', html: '<p>Mit HTML</p>' });
  const m = /boundary="([^"]+)"/.exec(roh);
  assert.ok(m, 'Grenze vorhanden');
  const teile = roh.split(`--${m[1]}`);
  assert.equal(teile.length, 4, 'Kopf, Text, HTML, Ende');
  assert.match(teile[1], /text\/plain/);
  assert.match(teile[2], /text\/html/);
  const b64 = (t: string) => Buffer.from(t.split('\r\n\r\n')[1].replace(/\r\n/g, ''), 'base64').toString('utf8');
  assert.equal(b64(teile[1]), 'Nur Text');
  assert.equal(b64(teile[2]), '<p>Mit HTML</p>');
  assert.ok(roh.trimEnd().endsWith(`--${m[1]}--`));
});
