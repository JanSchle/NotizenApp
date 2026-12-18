// Funktionen, die jeder Benutzer in den Einstellungen ein- und ausschalten kann.
// Gespeichert als Einstellung „funktionen_aus“ (JSON-Liste der ausgeschalteten Schlüssel).
// Standard: alles an. Ausgeschaltet heißt: in der Oberfläche unsichtbar und der Server
// verschickt dafür nichts (Mail-Abschnitte, Push). API und MCP bleiben unverändert nutzbar.

export type FunktionKey =
  | 'kanban'
  | 'kalender'
  | 'dashboards'
  | 'scan'
  | 'prompts'
  | 'nachhaken'
  | 'gespraech'
  | 'termine'
  | 'chefmappe'
  | 'wiederholung'
  | 'wochenplanung'
  | 'liegengeblieben'
  | 'personalakte'
  | 'schnellerfassung'
  | 'push'
  | 'zielkarten'
  | 'zielnachweis'
  | 'entscheidungen'
  | 'vorhaben'
  | 'team'
  | 'sichten'
  | 'dubletten'
  | 'personenzugang'
  | 'abnahme';

export interface FunktionInfo {
  key: FunktionKey;
  name: string;
  /** ein Satz für die Einstellungen */
  kurz: string;
  /** Id des Hilfe-Dokuments (server/doku.ts) */
  hilfe: string;
  /** Pfad des Menüpunkts, falls die Funktion einen hat */
  pfad?: string;
  /**
   * Standardmäßig aus (Opt-in, Einstellung „funktionen_an“). Ausgeschaltet sperrt der Server
   * auch REST und MCP der Funktion, nicht nur die Oberfläche (z. B. Zielkarten mit Personaldaten).
   */
  optIn?: boolean;
}

export const FUNKTIONEN: FunktionInfo[] = [
  { key: 'kanban', name: 'Kanban', kurz: 'Board mit Spalten nach Status, Rolle, Person oder Priorität.', hilfe: 'f-kanban', pfad: '/kanban' },
  { key: 'kalender', name: 'Kalender', kurz: 'Fälligkeiten und Nachhaken in Monat, Woche und Agenda.', hilfe: 'f-kalender', pfad: '/kalender' },
  { key: 'dashboards', name: 'Dashboards', kurz: 'Eigene Übersichten mit Kennzahlen, Diagrammen und Listen.', hilfe: 'f-dashboards', pfad: '/dashboards' },
  { key: 'scan', name: 'Notizbuch-Scan', kurz: 'Notizbuchseiten fotografieren und als Aufgaben übernehmen.', hilfe: 'scan', pfad: '/scan' },
  { key: 'prompts', name: 'Prompts für Copilot', kurz: 'Vorlagen, um Aufgaben aus Teams und Outlook zu übernehmen.', hilfe: 'f-prompts', pfad: '/prompts' },
  { key: 'nachhaken', name: 'Sammel-Nachhaken', kurz: 'Fertiger Nachhak-Text je Person für Teams oder Outlook.', hilfe: 'f-nachhaken' },
  { key: 'gespraech', name: 'Gesprächsmodus und Runden', kurz: '1:1, Jour fixe und Runden wie ein Weekly live führen, mit Protokoll.', hilfe: 'f-gespraech' },
  { key: 'termine', name: 'Regeltermine', kurz: 'Wiederkehrende Termine wie Weekly oder Jour fixe, je Woche anpassbar, mit Anzeige auf „Heute“.', hilfe: 'f-termine', pfad: '/termine' },
  { key: 'chefmappe', name: 'Chef-Mappe', kurz: 'Themen für den Chef nach Entscheiden, Eskalieren und Informieren.', hilfe: 'f-chefmappe' },
  { key: 'wiederholung', name: 'Wiederkehrende Aufgaben', kurz: 'Aufgaben, die sich nach dem Erledigen von selbst neu anlegen.', hilfe: 'f-wiederholung' },
  { key: 'wochenplanung', name: 'Wochenplanung', kurz: 'Geführte 15 Minuten zum Wochenstart oder -ende.', hilfe: 'f-wochenplanung', pfad: '/wochenplanung' },
  { key: 'liegengeblieben', name: 'Liegengebliebenes', kurz: 'Fragt nach Aufgaben, an denen sich lange nichts getan hat.', hilfe: 'f-liegengeblieben' },
  { key: 'personalakte', name: 'Personalakte', kurz: 'Ziele, Feedback und Notizen je Mitarbeiter, immer vertraulich.', hilfe: 'f-personalakte' },
  { key: 'schnellerfassung', name: 'Siri und Kurzbefehle', kurz: 'Aufgaben per Sprache oder Teilen-Menü auf dem iPhone erfassen.', hilfe: 'f-schnellerfassung' },
  { key: 'push', name: 'Mitteilungen auf dem iPhone', kurz: 'Inhaltslose Push-Mitteilungen zu Fälligem und neuen Zuweisungen.', hilfe: 'f-push' },
  {
    key: 'zielkarten',
    name: 'Zielkarten',
    kurz: 'Gewichtete Jahresziele je Mitarbeiter mit Nachweisen, Ampel und Verlauf. Standardmäßig aus; ausgeschaltet auch für API und MCP gesperrt.',
    hilfe: 'f-zielkarten',
    pfad: '/zielkarten',
    optIn: true,
  },
  {
    key: 'zielnachweis',
    name: 'Nachweis beim Abhaken',
    kurz: 'Fragt beim Abhaken, ob die Aufgabe ein Nachweis für ein Ziel auf der Zielkarte eines Mitarbeiters ist. Wirkt nur mit eingeschalteten Zielkarten.',
    hilfe: 'f-zielnachweis',
  },
  { key: 'entscheidungen', name: 'Entscheidungen', kurz: 'Entscheidungen mit Begründung, Beteiligten, Prüfdatum und Folgeaufgaben festhalten und wiederfinden.', hilfe: 'f-entscheidungen', pfad: '/entscheidungen' },
  { key: 'team', name: 'Team-Übersicht', kurz: 'Je Person, was delegiert ist, wie lange es liegt und was überfällig ist; auch im Weekly.', hilfe: 'f-team', pfad: '/team' },
  { key: 'sichten', name: 'Sichten', kurz: 'Neue und undatierte Aufgaben einzeln entscheiden: heute, diese Woche, delegieren oder verwerfen.', hilfe: 'f-sichten', pfad: '/sichten' },
  { key: 'dubletten', name: 'Hinweis auf Doppeltes', kurz: 'Meldet beim Erfassen, Scan und Import, wenn es eine ähnliche Aufgabe schon gibt.', hilfe: 'f-dubletten' },
  {
    key: 'personenzugang',
    name: 'Zugänge für Personen',
    kurz: 'Je Person ein API-Schlüssel, mit dem ihre eigenen Tools ihre Aufgaben bei dir abrufen und zurückschreiben (REST und MCP). Standardmäßig aus; ausgeschaltet sind alle Personen-Zugänge gesperrt.',
    hilfe: 'f-personenzugang',
    optIn: true,
  },
  {
    key: 'abnahme',
    name: 'Abnahme',
    kurz: 'Was Mitarbeiter als erledigt melden (über ihren Zugang oder die Zuweisung in der App), bleibt farbig markiert in deinen Listen, bis du es abnimmst oder zurückgibst.',
    hilfe: 'f-abnahme',
  },
  { key: 'vorhaben', name: 'Vorhaben', kurz: 'Größere Themen mit Meilensteinen, Ampel und gemeinsamen Aufgaben, auch mit Kollegen in der App.', hilfe: 'f-vorhaben', pfad: '/vorhaben' },
];

export const FUNKTION_KEYS = FUNKTIONEN.map((f) => f.key);
export const OPT_IN_KEYS = FUNKTIONEN.filter((f) => f.optIn).map((f) => f.key);

/**
 * Ausgeschaltete Funktionen aus „funktionen_aus“ (und dem älteren „menue_aus“ mit Pfaden).
 * Opt-in-Funktionen sind aus, solange sie nicht in „funktionen_an“ stehen.
 */
export function leseAusgeschaltet(funktionenAus: string | null, menueAus: string | null = null, funktionenAn: string | null = null): FunktionKey[] {
  const liste = (roh: string | null): unknown[] => {
    try {
      const x = JSON.parse(roh ?? '[]');
      return Array.isArray(x) ? x : [];
    } catch {
      return [];
    }
  };
  const aus = new Set<FunktionKey>();
  for (const k of liste(funktionenAus)) if (FUNKTION_KEYS.includes(k as FunktionKey)) aus.add(k as FunktionKey);
  // ältere Einstellung: Pfade der ausgeblendeten Menüpunkte
  for (const p of liste(menueAus)) {
    const f = FUNKTIONEN.find((x) => x.pfad === p);
    if (f) aus.add(f.key);
  }
  const an = new Set(liste(funktionenAn));
  for (const k of OPT_IN_KEYS) {
    if (an.has(k)) aus.delete(k);
    else aus.add(k);
  }
  return [...aus];
}
