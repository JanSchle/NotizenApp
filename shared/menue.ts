// Reihenfolge des Menüs je Benutzer (Einstellungen → Menü). Gespeichert wird nur die Liste der Pfade
// in der gewünschten Reihenfolge; neue Menüpunkte, die es beim Speichern noch nicht gab, erscheinen
// an ihrem Standardplatz (hinter ihrem Vorgänger aus der Standardreihenfolge).

export const MENUE_EINSTELLUNG = 'menue_reihenfolge';

/** Liest die gespeicherte Reihenfolge (JSON-Liste von Pfaden); Unbekanntes und Doppeltes fällt weg. */
export function leseMenueReihenfolge(roh: string | null | undefined, standard: readonly string[]): string[] | null {
  if (!roh) return null;
  try {
    const x = JSON.parse(roh);
    if (!Array.isArray(x)) return null;
    const gueltig = [...new Set(x.filter((p): p is string => typeof p === 'string' && standard.includes(p)))];
    return gueltig.length ? gueltig : null;
  } catch {
    return null;
  }
}

/** Vollständige Reihenfolge: gespeicherte Pfade zuerst in ihrer Ordnung, fehlende an ihrem Standardplatz. */
export function ordneMenue(standard: readonly string[], gespeichert: readonly string[] | null): string[] {
  if (!gespeichert?.length) return [...standard];
  const aus = gespeichert.filter((p) => standard.includes(p));
  standard.forEach((p, i) => {
    if (aus.includes(p)) return;
    // hinter den nächsten Vorgänger aus der Standardreihenfolge, der schon einsortiert ist
    let pos = 0;
    for (let j = i - 1; j >= 0; j--) {
      const k = aus.indexOf(standard[j]);
      if (k >= 0) {
        pos = k + 1;
        break;
      }
    }
    aus.splice(pos, 0, p);
  });
  return aus;
}

/**
 * Verschiebt einen Pfad um eine Stelle unter den sichtbaren Punkten (ausgeblendete bleiben, wo sie sind):
 * richtung -1 nach oben, +1 nach unten. Gibt die neue vollständige Reihenfolge zurück.
 */
export function verschiebeMenue(reihenfolge: readonly string[], sichtbar: readonly string[], pfad: string, richtung: -1 | 1): string[] {
  const sicht = reihenfolge.filter((p) => sichtbar.includes(p));
  const i = sicht.indexOf(pfad);
  const j = i + richtung;
  if (i < 0 || j < 0 || j >= sicht.length) return [...reihenfolge];
  const aus = [...reihenfolge];
  const a = aus.indexOf(sicht[i]);
  const b = aus.indexOf(sicht[j]);
  [aus[a], aus[b]] = [aus[b], aus[a]];
  return aus;
}
