// Tägliche Erinnerung per E-Mail (ab 7 Uhr Berliner Zeit), nur für Benutzer, die sie selbst eingeschaltet haben.
// Inhalt: Top 3, Überfälliges, heute Fälliges, heute nachzuhaken; am Planungstag zusätzlich Wochenplanung
// und Liegengebliebenes (nur Zahlen, je nach Funktionsschalter). Titel vertraulicher Aufgaben werden nie versendet.

import type { DB } from './db.ts';
import type { Aufgabe } from '../shared/types.ts';
import { heuteAnsicht } from '../shared/logik.ts';
import { blockiertDurch } from '../shared/struktur.ts';
import { kontext, leseEmail } from './auth.ts';
import { einstellung, listeAufgaben, listePersonen, rollen, setzeEinstellung, type Kontext } from './repo.ts';
import { mailBereit, sende, type Nachricht } from './mail.ts';
import { abzeichen, esc, F, karte, knopf, mailRahmen } from './mail-html.ts';
import { funktionAn } from './funktionen.ts';
import {
  LIEGEN_TAGE_KEY,
  PLANUNG_KEY,
  PLANUNG_TAG_KEY,
  istPlanungstag,
  liegenTage,
  liegengeblieben,
  planungTag,
  planungen,
  planungsWoche,
} from '../shared/liegengeblieben.ts';

export const ERINNERUNG_AN = 'erinnerung_mail';
const GESENDET = 'erinnerung_mail_gesendet';
const STUNDE = 7;

/** Datum (YYYY-MM-DD) und Stunde in Berlin, unabhängig von der Zeitzone des Containers. */
export function berlin(jetzt = new Date()): { tag: string; stunde: number } {
  const teile = Object.fromEntries(
    new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Berlin', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', hourCycle: 'h23' })
      .formatToParts(jetzt)
      .map((p) => [p.type, p.value]),
  );
  return { tag: `${teile.year}-${teile.month}-${teile.day}`, stunde: Number(teile.hour) };
}

export function erinnerungAn(k: Kontext): boolean {
  return einstellung(k, ERINNERUNG_AN) === '1';
}

export function setzeErinnerung(k: Kontext, an: boolean): void {
  setzeEinstellung(k, ERINNERUNG_AN, an ? '1' : null);
}

const deDatum = (iso: string | null) => (iso ? `${iso.slice(8, 10)}.${iso.slice(5, 7)}.` : '');

const WOCHENTAGE = ['Sonntag', 'Montag', 'Dienstag', 'Mittwoch', 'Donnerstag', 'Freitag', 'Samstag'];
const MONATE = ['Januar', 'Februar', 'März', 'April', 'Mai', 'Juni', 'Juli', 'August', 'September', 'Oktober', 'November', 'Dezember'];
function langesDatum(iso: string): string {
  const d = new Date(`${iso}T12:00:00Z`);
  return `${WOCHENTAGE[d.getUTCDay()]}, ${d.getUTCDate()}. ${MONATE[d.getUTCMonth()]}`;
}

export { esc };

interface Punkt {
  a: Aufgabe;
  titel: string; // bei vertraulichen Aufgaben bereits ersetzt
  person: string | null;
  zusatz: string;
  blockiert: boolean;
}

/** Hinweis oben in der Mail mit Ziel in der App (Pfad ohne #). */
interface Hinweis {
  text: string;
  pfad: string;
}

/**
 * Am Planungstag (Einstellung alltag:planung_tag, Standard Montag): „Heute ist Wochenplanung“, solange die
 * Planung der Woche fehlt, und die Zahl liegengebliebener Aufgaben. Nur mit eingeschalteter Funktion.
 */
export function alltagHinweise(k: Kontext, tag: string, aktiv: Aufgabe[]): Hinweis[] {
  const pt = planungTag(einstellung(k, PLANUNG_TAG_KEY));
  if (!istPlanungstag(tag, pt)) return [];
  const aus: Hinweis[] = [];
  if (funktionAn(k, 'wochenplanung') && !planungen(einstellung(k, PLANUNG_KEY))[planungsWoche(tag, pt)])
    aus.push({ text: `Heute ist Wochenplanung: 15 Minuten für ${pt === 'fr' ? 'die nächste Woche' : 'die Woche'}.`, pfad: '/wochenplanung' });
  if (funktionAn(k, 'liegengeblieben')) {
    const tage = liegenTage(einstellung(k, LIEGEN_TAGE_KEY));
    const n = liegengeblieben(aktiv, tag, tage).length;
    if (n) aus.push({ text: `${n} Aufgabe${n === 1 ? ' liegt' : 'n liegen'} seit über ${tage} Tagen ohne Bewegung.`, pfad: '/heute' });
  }
  return aus;
}

function htmlHinweise(hinweise: Hinweis[], basis?: string): string {
  if (!hinweise.length) return '';
  const zeile = (h: Hinweis) =>
    `<tr><td style="padding:9px 0;border-top:1px solid ${F.linie};font-size:15px;line-height:21px;color:${F.text}">${esc(h.text)}${
      basis ? ` <a href="${esc(`${basis}/#${h.pfad}`)}" style="color:${F.petrol};font-weight:bold">Öffnen</a>` : ''
    }</td></tr>`;
  return karte(`<table role="presentation" width="100%" cellpadding="0" cellspacing="0">${hinweise.map(zeile).join('')}</table>`, {
    ueberschrift: 'Wochenstart',
    farbe: F.petrol,
  });
}

function htmlMail(name: string, tag: string, bloecke: [string, Punkt[], string][], k: Kontext, adresse?: string, hinweise: Hinweis[] = []): string {
  const rollenDefs = rollen(k);
  const basis = adresse?.replace(/\/+$/, '');
  const rolleAbzeichen = (code: string) => abzeichen(code, rollenDefs.find((r) => r.code === code)?.farbe ?? '#888888');
  const zeile = (p: Punkt) => {
    const titel = basis
      ? `<a href="${esc(`${basis}/#/aufgabe/${p.a.id}`)}" style="color:${F.text};text-decoration:none;font-weight:bold">${esc(p.titel)}</a>`
      : `<span style="font-weight:bold">${esc(p.titel)}</span>`;
    const meta = [
      p.person ? `→ ${esc(p.person)}` : '',
      p.zusatz ? esc(p.zusatz) : '',
      p.blockiert ? 'wartet auf Voraussetzung' : '',
    ].filter(Boolean);
    return `<tr><td style="padding:9px 0;border-top:1px solid ${F.linie};vertical-align:top;width:30px">${rolleAbzeichen(p.a.rolle)}</td>
<td style="padding:9px 0;border-top:1px solid ${F.linie};font-size:15px;line-height:21px;color:${F.text}">${titel}${
      meta.length ? `<br><span style="font-size:13px;color:${F.grau}">${meta.join(' · ')}</span>` : ''
    }</td></tr>`;
  };
  const block = ([ueberschrift, punkte, farbe]: [string, Punkt[], string]) =>
    karte(`<table role="presentation" width="100%" cellpadding="0" cellspacing="0">${punkte.map(zeile).join('')}</table>`, {
      ueberschrift,
      anzahl: punkte.length,
      farbe,
    });
  return mailRahmen({
    titel: 'Aufgaben heute',
    unterzeile: langesDatum(tag),
    anrede: `Guten Morgen ${name},`,
    einleitung: 'das steht heute an.',
    inhalt: htmlHinweise(hinweise, basis) + bloecke.map(block).join('') + (basis ? knopf('In der App öffnen', `${basis}/#/heute`) : ''),
    fuss: 'Diese Erinnerung hast du in der App unter Konto eingeschaltet. Dort kannst du sie auch wieder ausschalten. Vertrauliche Aufgaben erscheinen hier ohne Titel.',
  });
}

export function erinnerungsText(k: Kontext, name: string, tag: string, adresse?: string): Omit<Nachricht, 'an'> | null {
  const aktiv = listeAufgaben(k, { status: 'aktiv' });
  const h = heuteAnsicht(aktiv, tag);
  const personen = new Map(listePersonen(k).map((p) => [p.id, p.name]));
  // nur aktive Aufgaben blockieren: die Liste der aktiven genügt für die Prüfung
  const aktivNachId = new Map(aktiv.map((a) => [a.id, a]));
  const punkt = (a: Aufgabe, zusatz = ''): Punkt => ({
    a,
    titel: a.vertraulich ? 'Vertrauliche Aufgabe' : a.titel,
    person: a.wartet_auf_id ? (a.vertraulich ? '…' : (personen.get(a.wartet_auf_id) ?? '?')) : null,
    zusatz,
    blockiert: blockiertDurch(a, aktivNachId).length > 0,
  });
  const bloecke: [string, Punkt[], string][] = [
    ['Top 3 für heute', h.fokus.map((a) => punkt(a)), F.gelb],
    ['Überfällig', h.ueberfaellig.map((a) => punkt(a, `fällig ${deDatum(a.faellig)}`)), F.rot],
    ['Heute fällig', h.heuteFaellig.map((a) => punkt(a)), F.petrol],
    ['Heute nachhaken', h.nachhaken.map((a) => punkt(a, a.nachhaken && a.nachhaken < tag ? `seit ${deDatum(a.nachhaken)}` : '')), F.navy],
  ];
  const gefuellt = bloecke.filter(([, z]) => z.length);
  const hinweise = alltagHinweise(k, tag, aktiv);
  if (!gefuellt.length && !hinweise.length) return null;
  const anzahl = gefuellt.reduce((n, [, z]) => n + z.length, 0);
  const textZeile = (p: Punkt) =>
    `- ${p.titel}${p.person ? ` → ${p.person}` : ''}${p.zusatz ? ` (${p.zusatz})` : ''}${p.blockiert ? ' (wartet auf Voraussetzung)' : ''}`;
  const basis = adresse?.replace(/\/+$/, '');
  const hinweisText = hinweise.map((h) => `${h.text}${basis ? ` ${basis}/#${h.pfad}` : ''}`).join('\n');
  return {
    betreff: anzahl
      ? `Aufgaben heute: ${anzahl} Punkt${anzahl === 1 ? '' : 'e'}`
      : hinweise[0].pfad === '/wochenplanung'
        ? 'Heute ist Wochenplanung'
        : 'Liegengebliebene Aufgaben',
    text:
      `Guten Morgen ${name},\n\n` +
      (hinweisText ? `${hinweisText}${gefuellt.length ? '\n\n' : ''}` : '') +
      gefuellt.map(([t, z]) => `${t} (${z.length})\n${z.map(textZeile).join('\n')}`).join('\n\n') +
      (adresse ? `\n\nZur App: ${adresse}` : '') +
      '\n\n--\nDiese Erinnerung hast du in der App unter Konto eingeschaltet. Dort kannst du sie auch wieder ausschalten.',
    html: htmlMail(name, tag, gefuellt, k, adresse, hinweise),
  };
}

/**
 * Prüft alle Konten und sendet die fällige Erinnerung höchstens einmal pro Tag.
 * `senden` ist für Tests austauschbar.
 */
export async function sendeErinnerungen(
  db: DB,
  haupt: Buffer,
  opt: { jetzt?: Date; adresse?: string; senden?: (n: Nachricht) => Promise<void> } = {},
): Promise<number> {
  const { tag, stunde } = berlin(opt.jetzt);
  if (stunde < STUNDE) return 0;
  const senden = opt.senden ?? ((n: Nachricht) => sende(db, haupt, n));
  if (!opt.senden && !mailBereit(db)) return 0;
  const konten = db.prepare("SELECT id, benutzername, anzeigename FROM users WHERE aktiv = 1 AND password_hash != '' AND email IS NOT NULL").all() as unknown as {
    id: number;
    benutzername: string;
    anzeigename: string;
  }[];
  let gesendet = 0;
  for (const u of konten) {
    try {
      const k = kontext(db, haupt, u.id);
      if (!erinnerungAn(k) || einstellung(k, GESENDET) === tag) continue;
      setzeEinstellung(k, GESENDET, tag); // vor dem Versand: lieber eine verpasste als doppelte Mail
      const an = leseEmail(db, haupt, u.id);
      const n = an ? erinnerungsText(k, u.anzeigename || u.benutzername, tag, opt.adresse) : null;
      if (n) {
        await senden({ an, ...n });
        gesendet++;
      }
    } catch (err) {
      console.error(`Erinnerung für Konto ${u.id} nicht gesendet:`, (err as Error).message);
    }
  }
  return gesendet;
}
