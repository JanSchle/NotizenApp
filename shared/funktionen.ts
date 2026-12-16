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
  | 'push';

export interface FunktionInfo {
  key: FunktionKey;
  name: string;
  /** ein Satz für die Einstellungen */
  kurz: string;
  /** Id des Hilfe-Dokuments (server/doku.ts) */
  hilfe: string;
  /** Pfad des Menüpunkts, falls die Funktion einen hat */
  pfad?: string;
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
];

export const FUNKTION_KEYS = FUNKTIONEN.map((f) => f.key);

/** Liest „funktionen_aus“ (und das ältere „menue_aus“ mit Pfaden) robust ein. */
export function leseAusgeschaltet(funktionenAus: string | null, menueAus: string | null = null): FunktionKey[] {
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
  return [...aus];
}
