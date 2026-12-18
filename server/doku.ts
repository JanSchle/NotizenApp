// Dokumentation in der App (#/hilfe). Nur für angemeldete Sitzungen; Dateien aus einer festen Liste,
// nie über einen Pfad aus der Anfrage. README und Konzept beschreiben Server-Interna und sind nur für Admins.

import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { Fehler } from './repo.ts';

const wurzel = fileURLToPath(new URL('..', import.meta.url));

interface DokuEintrag {
  id: string;
  titel: string;
  datei: string;
  admin: boolean;
}

export const DOKUMENTE: DokuEintrag[] = [
  { id: 'zeichen', titel: 'Notizbuch-Zeichen', datei: 'docs/notizbuch-zeichen.md', admin: false },
  { id: 'scan', titel: 'Notizbuch-Scan', datei: 'docs/scan.md', admin: false },
  { id: 'api', titel: 'API und MCP-Server', datei: 'docs/api.md', admin: false },
  { id: 'sicherung', titel: 'Sicherung und Wiederherstellung', datei: 'docs/sicherung.md', admin: false },
  { id: 'f-suche', titel: 'Suche über alles', datei: 'docs/funktionen/suche.md', admin: false },
  { id: 'f-mehrfachauswahl', titel: 'Mehrfachauswahl', datei: 'docs/funktionen/mehrfachauswahl.md', admin: false },
  // Funktionen (je eine Seite; in den Einstellungen ein- und ausschaltbar, siehe shared/funktionen.ts)
  { id: 'f-nachhaken', titel: 'Sammel-Nachhaken', datei: 'docs/funktionen/nachhaken.md', admin: false },
  { id: 'f-gespraech', titel: 'Gesprächsmodus und Runden', datei: 'docs/funktionen/gespraech.md', admin: false },
  { id: 'f-termine', titel: 'Regeltermine', datei: 'docs/funktionen/termine.md', admin: false },
  { id: 'f-entscheidungen', titel: 'Entscheidungen', datei: 'docs/funktionen/entscheidungen.md', admin: false },
  { id: 'f-vorhaben', titel: 'Vorhaben', datei: 'docs/funktionen/vorhaben.md', admin: false },
  { id: 'f-team', titel: 'Team-Übersicht', datei: 'docs/funktionen/team.md', admin: false },
  { id: 'f-personenzugang', titel: 'Zugänge für Personen', datei: 'docs/funktionen/personenzugang.md', admin: false },
  { id: 'f-abnahme', titel: 'Abnahme', datei: 'docs/funktionen/abnahme.md', admin: false },
  { id: 'f-zielkarten', titel: 'Zielkarten', datei: 'docs/funktionen/zielkarten.md', admin: false },
  { id: 'f-zielnachweis', titel: 'Nachweis beim Abhaken', datei: 'docs/funktionen/zielnachweis.md', admin: false },
  { id: 'f-chefmappe', titel: 'Chef-Mappe', datei: 'docs/funktionen/chefmappe.md', admin: false },
  { id: 'f-wiederholung', titel: 'Wiederkehrende Aufgaben', datei: 'docs/funktionen/wiederholung.md', admin: false },
  { id: 'f-wochenplanung', titel: 'Wochenplanung', datei: 'docs/funktionen/wochenplanung.md', admin: false },
  { id: 'f-sichten', titel: 'Sichten', datei: 'docs/funktionen/sichten.md', admin: false },
  { id: 'f-dubletten', titel: 'Hinweis auf Doppeltes', datei: 'docs/funktionen/dubletten.md', admin: false },
  { id: 'f-liegengeblieben', titel: 'Liegengebliebenes', datei: 'docs/funktionen/liegengeblieben.md', admin: false },
  { id: 'f-personalakte', titel: 'Personalakte', datei: 'docs/funktionen/personalakte.md', admin: false },
  { id: 'f-datenschutz', titel: 'Datenschutz: Meine Daten und Löschfristen', datei: 'docs/funktionen/datenschutz.md', admin: false },
  { id: 'f-schnellerfassung', titel: 'Siri und Kurzbefehle', datei: 'docs/funktionen/schnellerfassung.md', admin: false },
  { id: 'f-push', titel: 'Mitteilungen auf dem iPhone', datei: 'docs/funktionen/push.md', admin: false },
  { id: 'f-kanban', titel: 'Kanban', datei: 'docs/funktionen/kanban.md', admin: false },
  { id: 'f-kalender', titel: 'Kalender', datei: 'docs/funktionen/kalender.md', admin: false },
  { id: 'f-dashboards', titel: 'Dashboards', datei: 'docs/funktionen/dashboards.md', admin: false },
  { id: 'f-prompts', titel: 'Prompts für Copilot', datei: 'docs/funktionen/prompts.md', admin: false },
  { id: 'f-sicherheit', titel: 'Sicherheitsübersicht (Admins)', datei: 'docs/funktionen/sicherheit.md', admin: true },
  { id: 'readme', titel: 'Betrieb und Entwicklung (README)', datei: 'README.md', admin: true },
  { id: 'konzept', titel: 'Konzept', datei: 'KONZEPT.md', admin: true },
];

export function dokuListe(admin: boolean): { id: string; titel: string; admin: boolean }[] {
  return DOKUMENTE.filter((d) => admin || !d.admin).map(({ id, titel, admin: a }) => ({ id, titel, admin: a }));
}

export function dokuLesen(id: string, admin: boolean): { id: string; titel: string; text: string; verweise: Record<string, string> } {
  const d = DOKUMENTE.find((x) => x.id === id);
  if (!d || (d.admin && !admin)) throw new Fehler(404, 'Dokument nicht gefunden');
  let text: string;
  try {
    text = readFileSync(`${wurzel}${d.datei}`, 'utf8');
  } catch {
    throw new Fehler(404, 'Dokument nicht vorhanden');
  }
  // Verweise zwischen den Dokumenten (Dateiname → id), nur auf Dokumente, die dieser Benutzer sehen darf
  const verweise: Record<string, string> = {};
  for (const x of DOKUMENTE) {
    if (x.admin && !admin) continue;
    const name = x.datei.split('/').pop()!;
    verweise[name] = x.id;
    verweise[x.datei] = x.id;
  }
  return { id: d.id, titel: d.titel, text, verweise };
}
