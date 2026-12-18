// Gemeinsame Helfer der Suche (Web und Server): Vergleich ohne Groß-/Kleinschreibung und Akzente,
// alle Wörter müssen vorkommen, Ausschnitt um den ersten Treffer und Markieren der Treffer.

/** Kleinschreibung ohne Akzente (ä → a, É → e). */
export function normal(s: string): string {
  return s.toLowerCase().normalize('NFKD').replace(/[̀-ͯ]/g, '');
}

/** Suchwörter aus der Eingabe (normalisiert, ohne leere). */
export function suchWoerter(q: string): string[] {
  return normal(q.trim()).split(/\s+/).filter(Boolean);
}

/** Kommen alle Wörter im Text vor? (ohne Wörter: ja) */
export function passtAlle(text: string, woerter: string[]): boolean {
  if (!woerter.length) return true;
  const heu = normal(text);
  return woerter.every((w) => heu.includes(w));
}

/** Normalisierter Text mit der Position jedes Zeichens im Original (für Ausschnitt und Markieren). */
function abbildung(text: string): { n: string; pos: number[] } {
  let n = '';
  const pos: number[] = [];
  let i = 0;
  for (const z of text) {
    const t = normal(z);
    n += t;
    for (let j = 0; j < t.length; j++) pos.push(i);
    i += z.length;
  }
  return { n, pos };
}

/** Bereiche [von, bis) im Original, an denen eines der Wörter vorkommt (sortiert, zusammengefasst). */
export function trefferStellen(text: string, woerter: string[]): [number, number][] {
  if (!text || !woerter.length) return [];
  const { n, pos } = abbildung(text);
  const ende = (k: number) => {
    const p = pos[k];
    // Länge des Originalzeichens an Position p (Ersatzpaare zählen doppelt)
    const c = text.codePointAt(p) ?? 0;
    return p + (c > 0xffff ? 2 : 1);
  };
  const roh: [number, number][] = [];
  for (const w of woerter) {
    let ab = 0;
    for (;;) {
      const k = n.indexOf(w, ab);
      if (k < 0) break;
      roh.push([pos[k], ende(k + w.length - 1)]);
      ab = k + Math.max(1, w.length);
    }
  }
  roh.sort((a, b) => a[0] - b[0] || b[1] - a[1]);
  const aus: [number, number][] = [];
  for (const r of roh) {
    const letzt = aus[aus.length - 1];
    if (letzt && r[0] <= letzt[1]) letzt[1] = Math.max(letzt[1], r[1]);
    else aus.push([r[0], r[1]]);
  }
  return aus;
}

/** Text in Stücke zerlegt, `treffer` markiert die gefundenen Wörter (zum Hervorheben mit <mark>). */
export function markiere(text: string, woerter: string[]): { text: string; treffer: boolean }[] {
  const stellen = trefferStellen(text, woerter);
  if (!stellen.length) return text ? [{ text, treffer: false }] : [];
  const teile: { text: string; treffer: boolean }[] = [];
  let i = 0;
  for (const [von, bis] of stellen) {
    if (von > i) teile.push({ text: text.slice(i, von), treffer: false });
    teile.push({ text: text.slice(von, bis), treffer: true });
    i = bis;
  }
  if (i < text.length) teile.push({ text: text.slice(i), treffer: false });
  return teile;
}

/** Leerraum zusammenfassen (Zeilenumbrüche zu Leerzeichen). */
const einzeilig = (s: string) => s.replace(/\s+/g, ' ').trim();

/** Auf höchstens `max` Zeichen kürzen, möglichst an einer Wortgrenze, mit „…“. */
export function kuerze(text: string, max: number): string {
  const t = einzeilig(text);
  if (t.length <= max) return t;
  const schnitt = t.slice(0, max - 1);
  const leer = schnitt.lastIndexOf(' ');
  return `${(leer > max * 0.6 ? schnitt.slice(0, leer) : schnitt).trimEnd()} …`;
}

/**
 * Ausschnitt von etwa `laenge` Zeichen um den ersten Treffer; ohne Treffer der Anfang des Textes.
 * Gekürzte Ränder bekommen „…“.
 */
export function ausschnitt(text: string, woerter: string[], laenge = 160): string {
  const t = einzeilig(text);
  if (t.length <= laenge) return t;
  const erster = trefferStellen(t, woerter)[0];
  if (!erster) return kuerze(t, laenge);
  let von = Math.max(0, erster[0] - Math.floor(laenge / 3));
  let bis = Math.min(t.length, von + laenge);
  von = Math.max(0, bis - laenge);
  // an Wortgrenzen ausrichten, ohne den Treffer abzuschneiden
  if (von > 0) {
    const leer = t.indexOf(' ', von);
    if (leer >= 0 && leer < erster[0]) von = leer + 1;
  }
  if (bis < t.length) {
    const leer = t.lastIndexOf(' ', bis);
    if (leer > erster[1]) bis = leer;
  }
  return `${von > 0 ? '… ' : ''}${t.slice(von, bis).trim()}${bis < t.length ? ' …' : ''}`;
}
