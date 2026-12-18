// Mehrere Zeilen auf einmal in der Schnellerfassung: eine Aufgabe je Zeile.
//
// Leere Zeilen fallen weg, Aufzählungszeichen und Nummern („- “, „• “, „1. “, „[ ]“) werden entfernt.
// Eingerückte Zeilen (mindestens zwei Leerzeichen mehr als die Zeile darüber, Tab = 4) oder Zeilen mit „↳“
// werden Unteraufgaben der Zeile darüber, höchstens MAX_TIEFE Ebenen. Gemeinsam für Oberfläche und Server.

import { MAX_TIEFE } from './types.ts';

export const MAX_ZEILEN = 50;

export interface Zeile {
  /** Kurzschrift-Text ohne Einrückung und Aufzählungszeichen */
  text: string;
  /** 0 = oberste Ebene, 1 = Unteraufgabe, 2 = Unter-Unteraufgabe */
  ebene: number;
  /** Index der Zeile im Originaltext (zum Entfernen in der Vorschau) */
  quelle: number;
}

const AUFZAEHLUNG = /^(?:[-–—•·▪◦‣]\s+|\d{1,2}[.)]\s+)/;
const KAESTCHEN = /^\[[ xX]?\]\s*/;
const PFEIL = /^↳\s*/;

function einzugBreite(s: string): number {
  let n = 0;
  for (const c of s) n += c === '\t' ? 4 : 1;
  return n;
}

/** Entfernt Aufzählungszeichen, Nummern und Kästchen am Zeilenanfang („- [ ] Text“ → „Text“). */
export function ohneAufzaehlung(s: string): string {
  return s.replace(AUFZAEHLUNG, '').replace(KAESTCHEN, '').trim();
}

/** Zerlegt mehrzeiligen Text in Zeilen mit Ebene. */
export function zerlegeZeilen(text: string): Zeile[] {
  const aus: Zeile[] = [];
  const tiefste = MAX_TIEFE - 1;
  // Einrückungen der Zeilen ohne „↳“: Stapel von außen nach innen
  let stapel: { einzug: number; ebene: number }[] = [];
  let letzteOhnePfeil = 0;
  const roh = text.replace(/\r\n?/g, '\n').split('\n');
  for (let i = 0; i < roh.length; i++) {
    const z = roh[i];
    if (!z.trim()) continue;
    const einzugText = /^[ \t ]*/.exec(z)![0];
    let rest = z.slice(einzugText.length);
    const pfeil = PFEIL.test(rest);
    if (pfeil) rest = rest.replace(PFEIL, '');
    rest = ohneAufzaehlung(rest);
    if (!rest) continue;

    let ebene: number;
    if (pfeil) {
      ebene = aus.length ? Math.min(letzteOhnePfeil + 1, tiefste) : 0;
    } else {
      const einzug = einzugBreite(einzugText);
      while (stapel.length && stapel[stapel.length - 1].einzug > einzug + 1) stapel.pop();
      const oben = stapel[stapel.length - 1];
      if (!oben) {
        ebene = 0;
        stapel = [{ einzug, ebene: 0 }];
      } else if (einzug >= oben.einzug + 2) {
        ebene = Math.min(oben.ebene + 1, tiefste);
        stapel.push({ einzug, ebene });
      } else ebene = oben.ebene;
      letzteOhnePfeil = ebene;
    }
    aus.push({ text: rest, ebene, quelle: i });
  }
  return aus;
}

/**
 * Bringt Ebenen in Ordnung (keine Sprünge um mehr als eine Ebene, höchstens MAX_TIEFE) und liefert je Zeile
 * den Index der Eltern-Zeile (null = oberste Ebene).
 */
export function ordneEbenen(ebenen: number[]): { ebene: number; eltern: number | null }[] {
  const aus: { ebene: number; eltern: number | null }[] = [];
  for (let i = 0; i < ebenen.length; i++) {
    const wunsch = Number.isInteger(ebenen[i]) ? Math.max(0, ebenen[i]) : 0;
    const ebene = i === 0 ? 0 : Math.min(wunsch, aus[i - 1].ebene + 1, MAX_TIEFE - 1);
    let eltern: number | null = null;
    if (ebene > 0) for (let j = i - 1; j >= 0; j--) if (aus[j].ebene === ebene - 1) {
      eltern = j;
      break;
    }
    aus.push({ ebene, eltern });
  }
  return aus;
}
