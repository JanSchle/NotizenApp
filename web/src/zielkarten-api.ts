// Aufrufe des Moduls „Zielkarten“ (REST-Vertrag, siehe server/alltag/zielkarten.ts).
// Die Inhalte liegen nicht im Offline-Puffer: Zielkarten werden nur bei eingeschaltetem
// Augen-Schalter geladen und beim Ausschalten verworfen.

import type { Anlass, Herkunft, KartenErgebnis, Nachweis, Stammdaten, Ziel, Zielkarte, ZielVerlauf, Zieltyp } from '../../shared/zielkarten.ts';
import { api } from './store.ts';

export interface PersonKurz {
  id: number;
  name: string;
}

export interface UebersichtKarte {
  karte: Zielkarte;
  person: PersonKurz;
  ziele: { id: number; nr: number; ziel: string; zieltyp: Zieltyp; stichtag: string | null; gewicht: number }[];
  ergebnis: KartenErgebnis;
  stichtage_30: { ziel_id: number; nr: number; ziel: string; stichtag: string }[];
}

export interface Uebersicht {
  stand: string;
  karten: UebersichtKarte[];
}

export interface ZielkarteDetail {
  karte: Zielkarte;
  person: PersonKurz;
  ziele: Ziel[];
  nachweise: Nachweis[];
  /** neueste zuerst */
  verlauf: ZielVerlauf[];
  ergebnis: KartenErgebnis;
  stand: string;
}

export type ZielFelder = Partial<Omit<Ziel, 'id' | 'zielkarte_id'>>;

export interface NeueKarte {
  person_id: number;
  jahr?: number;
  funktion?: string;
  abteilung?: string;
  fuehrungskraft?: string;
  /** Indizes in der Zielbibliothek */
  bibliothek?: number[];
}

export interface NeuerNachweis {
  datum: string;
  art: string;
  titel: string;
  fundstelle?: string;
  wert?: number;
  herkunft?: Herkunft;
  bestaetigen?: boolean;
}

export interface NeuerVerlauf {
  datum?: string;
  anlass: Anlass;
  ziel_id?: number | null;
  stand?: string;
  massnahme?: string;
  wer?: string;
  bis?: string | null;
  als_aufgabe?: boolean;
}

const q = (p: Record<string, string | number | null | undefined>): string => {
  const s = new URLSearchParams();
  for (const [k, v] of Object.entries(p)) if (v !== null && v !== undefined && v !== '') s.set(k, String(v));
  const t = s.toString();
  return t ? `?${t}` : '';
};

// ---------- Zielkarten ----------

export const ladeUebersicht = (f: { jahr?: number; person?: number; status?: string } = {}) => api<Uebersicht>('GET', `/api/zielkarten${q(f)}`);
export const legeKarteAn = (k: NeueKarte) => api<ZielkarteDetail>('POST', '/api/zielkarten', k);
export const ladeKarte = (id: number, stand?: string | null) => api<ZielkarteDetail>('GET', `/api/zielkarten/${id}${q({ stand })}`);
export const aendereKarte = (
  id: number,
  e: Partial<Pick<Zielkarte, 'stand_per' | 'funktion' | 'abteilung' | 'fuehrungskraft' | 'zeitraum_von' | 'zeitraum_bis'>>,
) => api<ZielkarteDetail>('PATCH', `/api/zielkarten/${id}`, e);
export const vereinbaren = (id: number) => api<unknown>('POST', `/api/zielkarten/${id}/vereinbaren`, {});
export const abschliessen = (id: number) => api<unknown>('POST', `/api/zielkarten/${id}/abschliessen`, {});
export const zuruecksetzen = (id: number, grund: string) => api<unknown>('POST', `/api/zielkarten/${id}/zuruecksetzen`, { grund });
export const loescheKarte = (id: number) => api<unknown>('DELETE', `/api/zielkarten/${id}`);
export const excelPfad = (id: number) => `/api/zielkarten/${id}/excel`;

// ---------- Ziele ----------

export const legeZielAn = (karteId: number, z: ZielFelder & { grund?: string }) => api<Ziel>('POST', `/api/zielkarten/${karteId}/ziele`, z);
export const aendereZiel = (id: number, z: ZielFelder & { grund?: string }) => api<Ziel>('PATCH', `/api/ziele/${id}`, z);
export const loescheZiel = (id: number, grund?: string) => api<unknown>('DELETE', `/api/ziele/${id}${q({ grund })}`);

// ---------- Nachweise ----------

export const erfasseNachweis = (zielId: number, n: NeuerNachweis) => api<Nachweis>('POST', `/api/ziele/${zielId}/nachweise`, n);
export const bestaetigeNachweis = (id: number) => api<Nachweis>('POST', `/api/nachweise/${id}/bestaetigen`, {});
export const lehneNachweisAb = (id: number, grund: string) => api<Nachweis>('POST', `/api/nachweise/${id}/ablehnen`, { grund });
export const loescheNachweis = (id: number) => api<unknown>('DELETE', `/api/nachweise/${id}`);

// ---------- Verlauf ----------

export const legeVerlaufAn = (karteId: number, v: NeuerVerlauf) => api<ZielVerlauf>('POST', `/api/zielkarten/${karteId}/verlauf`, v);
export const loescheVerlauf = (id: number) => api<unknown>('DELETE', `/api/ziel-verlauf/${id}`);

// ---------- Stammdaten ----------

export const ladeStammdaten = () => api<Stammdaten>('GET', '/api/zielkarten-stammdaten');
export const speichereStammdaten = (s: Stammdaten) => api<Stammdaten>('PUT', '/api/zielkarten-stammdaten', s);
