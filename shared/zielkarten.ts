// Modul „Zielkarten“: Typen, Rechenregeln und neutrale Startwerte der Stammdaten.
// Die Rechenregeln entsprechen der fachlichen Referenz (Excel-Vorlage und Python-Referenz der Übergabe):
//   Ist         = ist_manuell, sonst Summe der BESTÄTIGTEN Nachweise des Ziels (nur Zieltyp „Menge“)
//   Erreichung  = Menge: min(ist / zielwert; 1,2), ohne Zielwert leer; Stufe: 1,2 / 1,0 / 0,5 / 0, ohne Bewertung leer
//   Gewichtet   = Erreichung × Gewicht
//   Summen      = Σ Gewichte (muss 1,0 sein), bisher bewertet = Σ gewichtet ÷ Σ Gewicht der bewerteten Ziele,
//                 gesamt = Σ gewichtet (offene Ziele zählen 0), Ampel-Zählung
//   Ampel Menge = zeitanteilig (siehe ampel), Stufe = bewertete Stufe oder unterjährige Einschätzung
// Berechnete Werte werden nie gespeichert (Ausnahme: das beim Abschluss festgeschriebene Gesamtergebnis).
// Die KI bewertet nie: Stufen vergeben und abschließen geht nur in der Oberfläche, nicht über MCP.

export type Zieltyp = 'menge' | 'stufe';
export type Stufe = 'uebertroffen' | 'erfuellt' | 'teilweise' | 'nicht_erfuellt';
export type Ampel = 'gruen' | 'gelb' | 'rot';
export type Herkunft = 'fakt_eigen' | 'fakt_system' | 'ki_vorschlag';
export type Anlass = 'zielvereinbarung' | 'jour_fixe' | 'quartalsreview' | 'halbjahresgespraech' | 'zielanpassung' | 'jahresabschluss';
export type KartenStatus = 'entwurf' | 'vereinbart' | 'abgeschlossen';

export const MAX_ZIELE = 8;
export const DECKEL = 1.2; // Zielerreichung „Menge“ höchstens 120 %
export const GRUEN_AB = 0.9;
export const GELB_AB = 0.6;

export const STUFENWERT: Record<Stufe, number> = { uebertroffen: 1.2, erfuellt: 1.0, teilweise: 0.5, nicht_erfuellt: 0 };
export const STUFEN: { schluessel: Stufe; bezeichnung: string }[] = [
  { schluessel: 'uebertroffen', bezeichnung: 'übertroffen (120 %)' },
  { schluessel: 'erfuellt', bezeichnung: 'erfüllt (100 %)' },
  { schluessel: 'teilweise', bezeichnung: 'teilweise (50 %)' },
  { schluessel: 'nicht_erfuellt', bezeichnung: 'nicht erfüllt (0 %)' },
];
export const AMPEL_TEXT: Record<Ampel, string> = { gruen: 'grün', gelb: 'gelb', rot: 'rot' };
/** Symbol zusätzlich zur Farbe (Barrierefreiheit) */
export const AMPEL_SYMBOL: Record<Ampel, string> = { gruen: '●', gelb: '◐', rot: '○' };
export const HERKUNFT_TEXT: Record<Herkunft, string> = {
  fakt_eigen: 'FAKT – eigene Erfassung',
  fakt_system: 'FAKT – Systemexport',
  ki_vorschlag: 'KI – Vorschlag, ungeprüft',
};
export const ANLASS_TEXT: Record<Anlass, string> = {
  zielvereinbarung: 'Zielvereinbarung',
  jour_fixe: 'Jour fixe',
  quartalsreview: 'Quartalsreview',
  halbjahresgespraech: 'Halbjahresgespräch',
  zielanpassung: 'Zielanpassung',
  jahresabschluss: 'Jahresabschluss',
};
export const STATUS_TEXT: Record<KartenStatus, string> = { entwurf: 'Entwurf', vereinbart: 'vereinbart', abgeschlossen: 'abgeschlossen' };
/** Art eines Nachweises ohne Punktekatalog */
export const ART_MANUELL = 'Wert (manuell)';

// ---------- Datentypen (so liefert sie der Server) ----------

export interface Zielkarte {
  id: number;
  person_id: number;
  zeitraum_von: string; // YYYY-MM-DD
  zeitraum_bis: string;
  /** Stichtag der Betrachtung; null = heute */
  stand_per: string | null;
  status: KartenStatus;
  vereinbart_am: string | null;
  abgeschlossen_am: string | null;
  /** beim Abschluss festgeschriebene Gesamtzielerreichung (Anteil) */
  ergebnis_gesamt: number | null;
  funktion: string;
  abteilung: string;
  fuehrungskraft: string;
  created_at: string;
  updated_at: string;
}

export interface Ziel {
  id: number;
  zielkarte_id: number;
  nr: number; // 1–8, Reihenfolge
  bereich: string;
  ziel: string;
  messgroesse_nachweis: string;
  zieltyp: Zieltyp;
  /** nur Menge, > 0 */
  zielwert: number | null;
  einheit: string; // z. B. Punkte, T€, Anzahl
  stichtag: string | null;
  /** Anteil 0–1 */
  gewicht: number;
  stufe_120: string;
  stufe_100: string;
  stufe_50: string;
  abnahme_durch: string;
  /** hat Vorrang vor der Summe der Nachweise */
  ist_manuell: number | null;
  /** nur in der Oberfläche setzbar, nie über MCP */
  bewertete_stufe: Stufe | null;
  /** unterjährig, nur Stufenziele */
  einschaetzung: Ampel | null;
  kommentar: string;
}

export interface Nachweis {
  id: number;
  ziel_id: number;
  datum: string;
  art: string; // aus dem Punktekatalog oder ART_MANUELL
  titel: string;
  fundstelle: string;
  /** beim Anlegen festgeschrieben (Punktwert oder manuell) */
  wert: number;
  erfasst_von: string;
  herkunft: Herkunft;
  /** null = offen, true = zählt, false = abgelehnt */
  bestaetigt: boolean | null;
  bestaetigt_von: string | null;
  bestaetigt_am: string | null;
  ablehnungsgrund: string;
}

export interface Zielanpassung {
  feld: string;
  alt: unknown;
  neu: unknown;
  grund: string;
}

export interface ZielVerlauf {
  id: number;
  zielkarte_id: number;
  /** null = ganze Zielkarte */
  ziel_id: number | null;
  datum: string;
  anlass: Anlass;
  stand: string;
  massnahme: string;
  wer: string;
  bis: string | null;
  herkunft: Herkunft;
  aufgabe_id: number | null;
  /** bei Anlass „zielanpassung“: automatisch erzeugt */
  aenderung: Zielanpassung[] | null;
  erstellt_von: string;
  created_at: string;
}

// ---------- Stammdaten ----------

export interface PunkteArt {
  art: string;
  punkte: number;
  was_zaehlt: string;
  aktiv?: boolean;
}

export interface BibliotheksZiel {
  bereich: string;
  ziel: string;
  zieltyp: Zieltyp;
  messgroesse_nachweis: string;
  zielwert_beispiel: string;
  stufe_120: string;
  stufe_100: string;
  stufe_50: string;
}

export interface Stammdaten {
  bereiche: string[];
  punktekatalog: PunkteArt[];
  zielbibliothek: BibliotheksZiel[];
}

/** Neutrale Startwerte. Eigene Kataloge spielt der Admin ein (Verwaltung oder scripts/zielkarten-stammdaten.ts). */
export const STANDARD_STAMMDATEN: Stammdaten = {
  bereiche: ['Marketing / Sichtbarkeit', 'Delivery', 'Kundenzufriedenheit', 'Vertrieb / Wachstum', 'Führung / Team', 'Portfolio / Innovation', 'Qualität / Prozesse'],
  punktekatalog: [
    { art: 'Social-Media-Beitrag', punkte: 1, was_zaehlt: 'Eigener Text mit Fachbezug. Reposts und Likes zählen nicht.' },
    { art: 'News-Beitrag (Intranet oder Website)', punkte: 1, was_zaehlt: 'Veröffentlichter Beitrag zu einem Erfolg oder Thema.' },
    { art: 'Blogbeitrag', punkte: 3, was_zaehlt: 'Veröffentlichter Fachbeitrag im Unternehmensblog.' },
    { art: 'Fachartikel extern', punkte: 5, was_zaehlt: 'Artikel in Fachmedium oder Magazin.' },
    { art: 'Vortrag Kundenevent / Meetup', punkte: 3, was_zaehlt: 'Gehaltener Vortrag, Agenda als Nachweis.' },
    { art: 'Vortrag Konferenz / Messe', punkte: 5, was_zaehlt: 'Angenommener und gehaltener Vortrag.' },
    { art: 'Webinar', punkte: 3, was_zaehlt: 'Durchgeführtes Webinar mit Teilnehmenden.' },
    { art: 'Whitepaper / Studie', punkte: 5, was_zaehlt: 'Veröffentlichtes Whitepaper als Haupt- oder Mitautor.' },
  ],
  zielbibliothek: [
    {
      bereich: 'Marketing / Sichtbarkeit',
      ziel: 'Fachliche Sichtbarkeit durch Veröffentlichungen',
      zieltyp: 'menge',
      messgroesse_nachweis: 'Punkte laut Punktekatalog, Nachweis = Link zur Veröffentlichung',
      zielwert_beispiel: '20 Punkte',
      stufe_120: '',
      stufe_100: '',
      stufe_50: '',
    },
    {
      bereich: 'Delivery',
      ziel: 'Lieferung eines vereinbarten Ergebnisses bis Stichtag',
      zieltyp: 'stufe',
      messgroesse_nachweis: 'Abnahme durch die benannte Stelle, z. B. per Mail',
      zielwert_beispiel: '',
      stufe_120: 'Einen Monat früher und mit Zusatznutzen (z. B. Schulung)',
      stufe_100: 'Zum Stichtag, alle Abnahmekriterien erfüllt',
      stufe_50: 'Einen Monat später oder nur Kernumfang',
    },
    {
      bereich: 'Vertrieb / Wachstum',
      ziel: 'Auftragseingang im eigenen Service',
      zieltyp: 'menge',
      messgroesse_nachweis: 'Volumen in T€ laut CRM, je Auftrag ein Nachweis',
      zielwert_beispiel: '500 T€',
      stufe_120: '',
      stufe_100: '',
      stufe_50: '',
    },
    {
      bereich: 'Führung / Team',
      ziel: 'Zertifizierungen im Team',
      zieltyp: 'menge',
      messgroesse_nachweis: 'Bestandene Prüfungen, Zertifikat als Nachweis',
      zielwert_beispiel: '4',
      stufe_120: '',
      stufe_100: '',
      stufe_50: '',
    },
    {
      bereich: 'Kundenzufriedenheit',
      ziel: 'Kundenfeedback nach Projektabschluss',
      zieltyp: 'stufe',
      messgroesse_nachweis: 'Durchschnittsnote aus Feedbackbögen (1 = sehr gut)',
      zielwert_beispiel: '',
      stufe_120: 'Ø ≤ 1,5 und Rücklauf ≥ 70 %',
      stufe_100: 'Ø ≤ 1,8 und Rücklauf ≥ 50 %',
      stufe_50: 'Ø ≤ 2,2',
    },
  ],
};

// ---------- Rechenregeln ----------

const tag = (iso: string) => Date.UTC(+iso.slice(0, 4), +iso.slice(5, 7) - 1, +iso.slice(8, 10)) / 86400000;
/** Differenz in ganzen Kalendertagen (b − a) */
export const tageDiff = (a: string, b: string): number => Math.round(tag(b) - tag(a));

type IstZiel = Pick<Ziel, 'id' | 'zieltyp' | 'ist_manuell'>;
type IstNachweis = Pick<Nachweis, 'ziel_id' | 'wert' | 'bestaetigt'>;

/** Ist eines Mengenziels: Ist manuell, sonst Summe der bestätigten Nachweise. Stufenziele: null. */
export function istVon(z: IstZiel, nachweise: IstNachweis[]): number | null {
  if (z.zieltyp !== 'menge') return null;
  if (z.ist_manuell !== null && z.ist_manuell !== undefined) return z.ist_manuell;
  return nachweise.filter((n) => n.ziel_id === z.id && n.bestaetigt === true).reduce((s, n) => s + n.wert, 0);
}

/** Zielerreichung als Anteil (0 … 1,2) oder null (noch nicht bewertbar). */
export function zielerreichung(z: Pick<Ziel, 'zieltyp' | 'zielwert' | 'bewertete_stufe'>, ist: number | null): number | null {
  if (z.zieltyp === 'menge') {
    if (!z.zielwert) return null;
    return Math.min((ist ?? 0) / z.zielwert, DECKEL);
  }
  return z.bewertete_stufe ? STUFENWERT[z.bewertete_stufe] : null;
}

/** Zeitanteil zwischen Beginn und Stichtag, auf 0 … 1 begrenzt. */
export function zeitanteil(beginn: string, stand: string, stichtag: string): number {
  const tage = Math.max(1, tageDiff(beginn, stichtag));
  return Math.max(0, Math.min(1, tageDiff(beginn, stand) / tage));
}

/** Ampel nach den Regeln der Referenz; null = keine Ampel. */
export function ampel(
  z: Pick<Ziel, 'zieltyp' | 'zielwert' | 'stichtag' | 'bewertete_stufe' | 'einschaetzung'>,
  ist: number | null,
  erreichung: number | null,
  beginn: string,
  stand: string | null,
): Ampel | null {
  if (z.zieltyp === 'menge') {
    if (!z.zielwert || !z.stichtag || !stand) return null;
    const i = ist ?? 0;
    if (i >= z.zielwert) return 'gruen';
    if (stand > z.stichtag) return 'rot';
    const anteil = zeitanteil(beginn, stand, z.stichtag);
    if (anteil === 0) return 'gruen';
    const quote = i / (z.zielwert * anteil);
    // kleine Toleranz gegen Rundungsfehler bei genau 0,9 bzw. 0,6
    return quote >= GRUEN_AB - 1e-9 ? 'gruen' : quote >= GELB_AB - 1e-9 ? 'gelb' : 'rot';
  }
  if (z.bewertete_stufe) {
    const e = erreichung ?? 0;
    return e >= 1 ? 'gruen' : e >= 0.5 ? 'gelb' : 'rot';
  }
  return z.einschaetzung ?? null;
}

export interface ZielErgebnis {
  ziel_id: number;
  ist: number | null;
  zielerreichung: number | null;
  gewichtet: number | null;
  ampel: Ampel | null;
  /** offene (noch nicht bestätigte oder abgelehnte) Nachweise */
  unbestaetigt: number;
}

export interface KartenErgebnis {
  ziele: ZielErgebnis[];
  summe_gewichte: number;
  gewichte_ok: boolean;
  /** Σ gewichtet ÷ Σ Gewicht der bewerteten Ziele (null, wenn keins bewertet) */
  zielerreichung_bewertet: number | null;
  /** Σ gewichtet, offene Ziele zählen 0 */
  gesamtzielerreichung: number;
  ampel_zaehlung: Record<Ampel, number>;
  unbestaetigt: number;
}

export const gewichteOk = (summe: number): boolean => Math.round(summe * 10000) / 10000 === 1;

/** Wertet eine Zielkarte zum Stichtag `stand` aus (Standard: stand_per der Karte). */
export function auswerten(
  karte: Pick<Zielkarte, 'zeitraum_von' | 'stand_per'>,
  ziele: Ziel[],
  nachweise: Pick<Nachweis, 'ziel_id' | 'wert' | 'bestaetigt'>[],
  stand: string | null = karte.stand_per,
): KartenErgebnis {
  const ergebnisse = ziele.map((z): ZielErgebnis => {
    const ist = istVon(z, nachweise);
    const e = zielerreichung(z, ist);
    return {
      ziel_id: z.id,
      ist,
      zielerreichung: e,
      gewichtet: e === null ? null : e * z.gewicht,
      ampel: ampel(z, ist, e, karte.zeitraum_von, stand),
      unbestaetigt: nachweise.filter((n) => n.ziel_id === z.id && n.bestaetigt === null).length,
    };
  });
  const summe_gewichte = ziele.reduce((s, z) => s + z.gewicht, 0);
  const gewBewertet = ziele.reduce((s, z, i) => s + (ergebnisse[i].zielerreichung !== null ? z.gewicht : 0), 0);
  const summeGewichtet = ergebnisse.reduce((s, r) => s + (r.gewichtet ?? 0), 0);
  const zaehlung: Record<Ampel, number> = { gruen: 0, gelb: 0, rot: 0 };
  for (const r of ergebnisse) if (r.ampel) zaehlung[r.ampel]++;
  return {
    ziele: ergebnisse,
    summe_gewichte,
    gewichte_ok: gewichteOk(summe_gewichte),
    zielerreichung_bewertet: gewBewertet ? summeGewichtet / gewBewertet : null,
    gesamtzielerreichung: summeGewichtet,
    ampel_zaehlung: zaehlung,
    unbestaetigt: ergebnisse.reduce((s, r) => s + r.unbestaetigt, 0),
  };
}

// ---------- Antworten des Servers ----------

/** Eine Zeile der Übersicht (GET /api/zielkarten) */
export interface UebersichtKarte {
  karte: Zielkarte;
  person: { id: number; name: string };
  ziele: Pick<Ziel, 'id' | 'nr' | 'ziel' | 'zieltyp' | 'stichtag' | 'gewicht'>[];
  /** ausgewertet zu karte.stand_per, sonst heute */
  ergebnis: KartenErgebnis;
  /** Ziele mit Stichtag in den nächsten 30 Tagen (ab heute, nicht bei abgeschlossenen Karten) */
  stichtage_30: { ziel_id: number; nr: number; ziel: string; stichtag: string }[];
}

export interface Uebersicht {
  /** heute */
  stand: string;
  karten: UebersichtKarte[];
}

/** Eine Zielkarte mit allem (GET /api/zielkarten/:id) */
export interface ZielkarteDetail {
  karte: Zielkarte;
  person: { id: number; name: string };
  /** nach nr */
  ziele: Ziel[];
  nachweise: Nachweis[];
  /** neueste zuerst */
  verlauf: ZielVerlauf[];
  ergebnis: KartenErgebnis;
  /** Stichtag der Auswertung: ?stand=, sonst stand_per der Karte, sonst heute */
  stand: string;
}

/** Prozent mit Komma, z. B. 0,589 → „58,9 %“; null → „–“ */
export function prozent(x: number | null, stellen = 1): string {
  if (x === null || Number.isNaN(x)) return '–';
  return `${(x * 100).toFixed(stellen).replace('.', ',')} %`;
}
