// QR-Code-Erzeugung ohne Fremdabhängigkeit (Byte-Modus, Fehlerkorrektur M, Version automatisch).
// Aufbau nach ISO/IEC 18004, Struktur angelehnt an den bekannten Referenz-Algorithmus von Nayuki.
// Genutzt für die Einrichtung der Zwei-Faktor-Anmeldung (otpauth://-Link).

const ECC_PRO_BLOCK_M = [-1, 10, 16, 26, 18, 24, 16, 18, 22, 22, 26, 30, 22, 22, 24, 24, 28, 28, 26, 26, 26, 26, 28, 28, 28, 28, 28, 28, 28, 28, 28, 28, 28, 28, 28, 28, 28, 28, 28, 28, 28];
const BLOECKE_M = [-1, 1, 1, 1, 2, 2, 4, 4, 4, 5, 5, 5, 8, 9, 9, 10, 10, 11, 13, 14, 16, 17, 17, 18, 20, 21, 23, 25, 26, 28, 29, 31, 33, 35, 37, 38, 40, 43, 45, 47, 49];
const FORMAT_M = 0; // Format-Bits der Stufe M

const bit = (x: number, i: number) => ((x >>> i) & 1) !== 0;

function rohModule(ver: number): number {
  let r = (16 * ver + 128) * ver + 64;
  if (ver >= 2) {
    const n = Math.floor(ver / 7) + 2;
    r -= (25 * n - 10) * n - 55;
    if (ver >= 7) r -= 36;
  }
  return r;
}

const datenCodewoerter = (ver: number) => Math.floor(rohModule(ver) / 8) - ECC_PRO_BLOCK_M[ver] * BLOECKE_M[ver];

function gfMal(x: number, y: number): number {
  let z = 0;
  for (let i = 7; i >= 0; i--) {
    z = (z << 1) ^ ((z >>> 7) * 0x11d);
    z ^= ((y >>> i) & 1) * x;
  }
  return z;
}

function rsTeiler(grad: number): number[] {
  const r = new Array<number>(grad).fill(0);
  r[grad - 1] = 1;
  let wurzel = 1;
  for (let i = 0; i < grad; i++) {
    for (let j = 0; j < r.length; j++) {
      r[j] = gfMal(r[j], wurzel);
      if (j + 1 < r.length) r[j] ^= r[j + 1];
    }
    wurzel = gfMal(wurzel, 0x02);
  }
  return r;
}

function rsRest(daten: number[], teiler: number[]): number[] {
  const r = teiler.map(() => 0);
  for (const b of daten) {
    const f = b ^ (r.shift() as number);
    r.push(0);
    teiler.forEach((k, i) => (r[i] ^= gfMal(k, f)));
  }
  return r;
}

/** Liefert die Modul-Matrix (true = dunkel) für einen Text. */
export function qrMatrix(text: string): boolean[][] {
  const bytes = Array.from(new TextEncoder().encode(text));

  // Version wählen
  let ver = 1;
  for (; ver <= 40; ver++) {
    const ccBits = ver <= 9 ? 8 : 16;
    if (4 + ccBits + bytes.length * 8 <= datenCodewoerter(ver) * 8) break;
  }
  if (ver > 40) throw new Error('Text zu lang für einen QR-Code');
  const ccBits = ver <= 9 ? 8 : 16;

  // Bitstrom
  const bits: number[] = [];
  const schreibe = (wert: number, laenge: number) => {
    for (let i = laenge - 1; i >= 0; i--) bits.push((wert >>> i) & 1);
  };
  schreibe(0b0100, 4);
  schreibe(bytes.length, ccBits);
  for (const b of bytes) schreibe(b, 8);
  const kapazitaet = datenCodewoerter(ver) * 8;
  schreibe(0, Math.min(4, kapazitaet - bits.length));
  schreibe(0, (8 - (bits.length % 8)) % 8);
  for (let pad = 0xec; bits.length < kapazitaet; pad ^= 0xec ^ 0x11) schreibe(pad, 8);
  const daten: number[] = [];
  for (let i = 0; i < bits.length; i += 8) daten.push(parseInt(bits.slice(i, i + 8).join(''), 2));

  // Fehlerkorrektur und Verschränkung
  const anzahl = BLOECKE_M[ver];
  const eccLen = ECC_PRO_BLOCK_M[ver];
  const roh = Math.floor(rohModule(ver) / 8);
  const kurze = anzahl - (roh % anzahl);
  const kurzLen = Math.floor(roh / anzahl);
  const teiler = rsTeiler(eccLen);
  const bloecke: number[][] = [];
  for (let i = 0, k = 0; i < anzahl; i++) {
    const d = daten.slice(k, k + kurzLen - eccLen + (i < kurze ? 0 : 1));
    k += d.length;
    const ecc = rsRest(d, teiler);
    if (i < kurze) d.push(0);
    bloecke.push(d.concat(ecc));
  }
  const codewoerter: number[] = [];
  for (let i = 0; i < bloecke[0].length; i++)
    bloecke.forEach((b, j) => {
      if (i !== kurzLen - eccLen || j >= kurze) codewoerter.push(b[i]);
    });

  // Matrix
  const groesse = ver * 4 + 17;
  const modul: boolean[][] = Array.from({ length: groesse }, () => new Array<boolean>(groesse).fill(false));
  const fest: boolean[][] = Array.from({ length: groesse }, () => new Array<boolean>(groesse).fill(false));
  const setze = (x: number, y: number, dunkel: boolean) => {
    modul[y][x] = dunkel;
    fest[y][x] = true;
  };

  for (let i = 0; i < groesse; i++) {
    setze(6, i, i % 2 === 0);
    setze(i, 6, i % 2 === 0);
  }
  const finder = (x: number, y: number) => {
    for (let dy = -4; dy <= 4; dy++)
      for (let dx = -4; dx <= 4; dx++) {
        const d = Math.max(Math.abs(dx), Math.abs(dy));
        const xx = x + dx;
        const yy = y + dy;
        if (xx >= 0 && xx < groesse && yy >= 0 && yy < groesse) setze(xx, yy, d !== 2 && d !== 4);
      }
  };
  finder(3, 3);
  finder(groesse - 4, 3);
  finder(3, groesse - 4);

  const ausrichtung: number[] = [];
  if (ver > 1) {
    const n = Math.floor(ver / 7) + 2;
    const schritt = ver === 32 ? 26 : Math.ceil((ver * 4 + 4) / (n * 2 - 2)) * 2;
    ausrichtung.push(6);
    for (let pos = groesse - 7; ausrichtung.length < n; pos -= schritt) ausrichtung.splice(1, 0, pos);
  }
  const n = ausrichtung.length;
  for (let i = 0; i < n; i++)
    for (let j = 0; j < n; j++) {
      if ((i === 0 && j === 0) || (i === 0 && j === n - 1) || (i === n - 1 && j === 0)) continue;
      for (let dy = -2; dy <= 2; dy++)
        for (let dx = -2; dx <= 2; dx++) setze(ausrichtung[i] + dx, ausrichtung[j] + dy, Math.max(Math.abs(dx), Math.abs(dy)) !== 1);
    }

  const formatBits = (maske: number) => {
    const d = (FORMAT_M << 3) | maske;
    let rest = d;
    for (let i = 0; i < 10; i++) rest = (rest << 1) ^ ((rest >>> 9) * 0x537);
    const b = ((d << 10) | rest) ^ 0x5412;
    for (let i = 0; i <= 5; i++) setze(8, i, bit(b, i));
    setze(8, 7, bit(b, 6));
    setze(8, 8, bit(b, 7));
    setze(7, 8, bit(b, 8));
    for (let i = 9; i < 15; i++) setze(14 - i, 8, bit(b, i));
    for (let i = 0; i < 8; i++) setze(groesse - 1 - i, 8, bit(b, i));
    for (let i = 8; i < 15; i++) setze(8, groesse - 15 + i, bit(b, i));
    setze(8, groesse - 8, true);
  };
  formatBits(0); // Platzhalter, damit die Bereiche als fest gelten

  if (ver >= 7) {
    let rest = ver;
    for (let i = 0; i < 12; i++) rest = (rest << 1) ^ ((rest >>> 11) * 0x1f25);
    const b = (ver << 12) | rest;
    for (let i = 0; i < 18; i++) {
      const a = groesse - 11 + (i % 3);
      const c = Math.floor(i / 3);
      setze(a, c, bit(b, i));
      setze(c, a, bit(b, i));
    }
  }

  // Daten im Zickzack
  let i = 0;
  for (let rechts = groesse - 1; rechts >= 1; rechts -= 2) {
    if (rechts === 6) rechts = 5;
    for (let v = 0; v < groesse; v++)
      for (let j = 0; j < 2; j++) {
        const x = rechts - j;
        const hoch = ((rechts + 1) & 2) === 0;
        const y = hoch ? groesse - 1 - v : v;
        if (!fest[y][x] && i < codewoerter.length * 8) {
          modul[y][x] = bit(codewoerter[i >>> 3], 7 - (i & 7));
          i++;
        }
      }
  }

  // Maske mit der geringsten Strafpunktzahl wählen
  const maskiere = (m: number) => {
    for (let y = 0; y < groesse; y++)
      for (let x = 0; x < groesse; x++) {
        if (fest[y][x]) continue;
        const k = [
          (x + y) % 2 === 0,
          y % 2 === 0,
          x % 3 === 0,
          (x + y) % 3 === 0,
          (Math.floor(x / 3) + Math.floor(y / 2)) % 2 === 0,
          ((x * y) % 2) + ((x * y) % 3) === 0,
          (((x * y) % 2) + ((x * y) % 3)) % 2 === 0,
          (((x + y) % 2) + ((x * y) % 3)) % 2 === 0,
        ][m];
        if (k) modul[y][x] = !modul[y][x];
      }
  };
  const strafe = () => {
    let s = 0;
    for (let a = 0; a < 2; a++)
      for (let p = 0; p < groesse; p++) {
        let lauf = 1;
        for (let q = 1; q < groesse; q++) {
          const jetzt = a ? modul[q][p] : modul[p][q];
          const vorher = a ? modul[q - 1][p] : modul[p][q - 1];
          if (jetzt === vorher) {
            lauf++;
            if (lauf === 5) s += 3;
            else if (lauf > 5) s++;
          } else lauf = 1;
        }
      }
    let dunkel = 0;
    for (let y = 0; y < groesse; y++)
      for (let x = 0; x < groesse; x++) {
        if (modul[y][x]) dunkel++;
        if (x < groesse - 1 && y < groesse - 1) {
          const c = modul[y][x];
          if (c === modul[y][x + 1] && c === modul[y + 1][x] && c === modul[y + 1][x + 1]) s += 3;
        }
      }
    const gesamt = groesse * groesse;
    s += Math.ceil(Math.abs(dunkel * 20 - gesamt * 10) / gesamt - 1) * 10;
    return s;
  };
  let beste = 0;
  let besteStrafe = Infinity;
  for (let m = 0; m < 8; m++) {
    maskiere(m);
    formatBits(m);
    const st = strafe();
    if (st < besteStrafe) {
      beste = m;
      besteStrafe = st;
    }
    maskiere(m); // zurücknehmen (XOR)
  }
  maskiere(beste);
  formatBits(beste);
  return modul;
}

/** SVG-Pfad (ein Rechteck je dunklem Modul) mit 4 Modulen Ruhezone. */
export function qrSvgPfad(matrix: boolean[][]): { pfad: string; groesse: number } {
  const rand = 4;
  let pfad = '';
  matrix.forEach((zeile, y) =>
    zeile.forEach((d, x) => {
      if (d) pfad += `M${x + rand} ${y + rand}h1v1h-1z`;
    }),
  );
  return { pfad, groesse: matrix.length + 2 * rand };
}
