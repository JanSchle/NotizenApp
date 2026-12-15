// Datumshilfen. Alle Datumswerte sind lokale Kalendertage im Format YYYY-MM-DD.

export function isoTag(d: Date): string {
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const t = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${t}`;
}

export function ausIso(s: string): Date {
  const [y, m, d] = s.split('-').map(Number);
  return new Date(y, m - 1, d);
}

export function heute(jetzt: Date = new Date()): string {
  return isoTag(jetzt);
}

export function plusTage(iso: string, n: number): string {
  const d = ausIso(iso);
  d.setDate(d.getDate() + n);
  return isoTag(d);
}

/** Addiert Werktage (Mo–Fr), Feiertage werden nicht berücksichtigt. */
export function plusWerktage(iso: string, n: number): string {
  const d = ausIso(iso);
  let rest = n;
  while (rest > 0) {
    d.setDate(d.getDate() + 1);
    const wt = d.getDay();
    if (wt !== 0 && wt !== 6) rest--;
  }
  return isoTag(d);
}

export function tageZwischen(von: string, bis: string): number {
  return Math.round((ausIso(bis).getTime() - ausIso(von).getTime()) / 86400000);
}

/** Montag der Woche, in der iso liegt. */
export function wochenStart(iso: string): string {
  const d = ausIso(iso);
  const wt = (d.getDay() + 6) % 7; // Mo=0
  d.setDate(d.getDate() - wt);
  return isoTag(d);
}

/** ISO-Kalenderwoche. */
export function kalenderwoche(iso: string): number {
  const d = ausIso(iso);
  d.setDate(d.getDate() + 3 - ((d.getDay() + 6) % 7));
  const w1 = new Date(d.getFullYear(), 0, 4);
  return 1 + Math.round(((d.getTime() - w1.getTime()) / 86400000 - 3 + ((w1.getDay() + 6) % 7)) / 7);
}

const WOCHENTAGE = ['so', 'mo', 'di', 'mi', 'do', 'fr', 'sa'];
const WT_LANG = ['sonntag', 'montag', 'dienstag', 'mittwoch', 'donnerstag', 'freitag', 'samstag'];

/**
 * Erkennt ein Datum in deutscher Kurzschreibweise.
 * heute, morgen, übermorgen, mo..so, montag..sonntag, 15.1., 15.1.27, 15.01.2027, +3, +3t, +2w, kw3
 * Liefert null, wenn das Wort kein Datum ist.
 */
export function erkenneDatum(wort: string, basis: string): string | null {
  const w = wort.toLowerCase().replace(/[,;]$/, '');
  if (w === 'heute') return basis;
  if (w === 'morgen') return plusTage(basis, 1);
  if (w === 'übermorgen' || w === 'uebermorgen') return plusTage(basis, 2);

  let idx = WOCHENTAGE.indexOf(w.replace(/\.$/, ''));
  if (idx < 0) idx = WT_LANG.indexOf(w);
  if (idx >= 0) {
    const d = ausIso(basis);
    let diff = (idx - d.getDay() + 7) % 7;
    if (diff === 0) diff = 7; // gleicher Wochentag = nächste Woche
    return plusTage(basis, diff);
  }

  let m = /^\+(\d{1,3})(t|w)?$/.exec(w);
  if (m) {
    const n = Number(m[1]);
    return plusTage(basis, m[2] === 'w' ? n * 7 : n);
  }

  m = /^kw(\d{1,2})$/.exec(w);
  if (m) {
    // Freitag der genannten KW, ggf. im Folgejahr
    const kw = Number(m[1]);
    if (kw < 1 || kw > 53) return null;
    let jahr = ausIso(basis).getFullYear();
    for (let versuch = 0; versuch < 2; versuch++) {
      const jan4 = new Date(jahr, 0, 4);
      const montagKw1 = new Date(jan4);
      montagKw1.setDate(jan4.getDate() - ((jan4.getDay() + 6) % 7));
      const fr = new Date(montagKw1);
      fr.setDate(montagKw1.getDate() + (kw - 1) * 7 + 4);
      const iso = isoTag(fr);
      if (iso >= basis) return iso;
      jahr++;
    }
    return null;
  }

  m = /^(\d{1,2})\.(\d{1,2})\.(\d{2}|\d{4})?$/.exec(w);
  if (m) {
    const tag = Number(m[1]);
    const monat = Number(m[2]);
    if (tag < 1 || tag > 31 || monat < 1 || monat > 12) return null;
    let jahr: number;
    if (m[3]) {
      jahr = Number(m[3]);
      if (jahr < 100) jahr += 2000;
    } else {
      jahr = ausIso(basis).getFullYear();
      const kandidat = isoTag(new Date(jahr, monat - 1, tag));
      // Ohne Jahr: liegt das Datum mehr als 30 Tage zurück, ist das nächste Jahr gemeint
      if (tageZwischen(kandidat, basis) > 30) jahr++;
    }
    const d = new Date(jahr, monat - 1, tag);
    if (d.getMonth() !== monat - 1) return null; // z. B. 31.2.
    return isoTag(d);
  }
  return null;
}

const MONATE = ['Jan', 'Feb', 'Mär', 'Apr', 'Mai', 'Jun', 'Jul', 'Aug', 'Sep', 'Okt', 'Nov', 'Dez'];
const WT_KURZ = ['So', 'Mo', 'Di', 'Mi', 'Do', 'Fr', 'Sa'];

/** Menschliche Anzeige: heute, morgen, gestern, Fr 19. Dez, 3. Feb 2027 */
export function datumText(iso: string | null, basis: string = heute()): string {
  if (!iso) return '';
  const diff = tageZwischen(basis, iso);
  if (diff === 0) return 'heute';
  if (diff === 1) return 'morgen';
  if (diff === -1) return 'gestern';
  const d = ausIso(iso);
  const jahr = d.getFullYear() !== ausIso(basis).getFullYear() ? ` ${d.getFullYear()}` : '';
  if (diff > 1 && diff < 7) return `${WT_KURZ[d.getDay()]} ${d.getDate()}. ${MONATE[d.getMonth()]}`;
  return `${d.getDate()}. ${MONATE[d.getMonth()]}${jahr}`;
}
