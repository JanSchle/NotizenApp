// Prompts für Microsoft 365 Copilot (und andere Assistenten), die Inhalte aus der Office-Welt in ein
// Format bringen, das Claude per MCP direkt in Aufgaben übernimmt (AUFGABEN-IMPORT v1).
// Jeder Benutzer hat eine eigene, bearbeitbare Liste. Die Vorlagen enthalten keine Namen: Platzhalter
// wie {{TEAM}} oder {{ROLLEN}} werden beim Kopieren aus den eigenen Rollen und Personen gefüllt.

import type { Beziehung, Person, RollenDef } from './types.ts';

export interface PromptDef {
  id: string; // a–z, 0–9, Bindestrich
  titel: string;
  beschreibung: string;
  text: string;
  /** Kennung der Vorlage, aus der der Prompt stammt (für „auf Standard zurücksetzen“). */
  vorlage?: string;
}

export const MAX_PROMPTS = 20;
export const MAX_PROMPT_TEXT = 20000;

export const PLATZHALTER: { name: string; bedeutung: string }[] = [
  { name: 'NAME', bedeutung: 'dein Anzeigename' },
  { name: 'DATUM', bedeutung: 'heutiges Datum (JJJJ-MM-TT)' },
  { name: 'ROLLEN', bedeutung: 'deine Rollen mit Buchstaben und den Personen, die sie mitbringen' },
  { name: 'TEAM', bedeutung: 'deine Mitarbeiter (Beziehung Mitarbeiter) mit Bereich' },
  { name: 'CHEF', bedeutung: 'deine Führungskräfte (Beziehung Chef)' },
  { name: 'KOLLEGEN', bedeutung: 'Kollegen (Beziehung Kollege)' },
  { name: 'PERSONEN', bedeutung: 'alle aktiven Personen mit Kürzel und Beziehung' },
  { name: 'IMPORTFORMAT', bedeutung: 'Ausgabeformat AUFGABEN-IMPORT v1 mit allen Regeln' },
];

/** Gemeinsames Ausgabeformat aller Import-Prompts. Claude liest genau dieses Format. */
export const IMPORTFORMAT = `Gib das Ergebnis AUSSCHLIESSLICH als einen einzigen Codeblock im folgenden Format aus, ohne Text davor oder danach:

\`\`\`
AUFGABEN-IMPORT v1
BESPRECHUNG | <Titel bzw. Quelle> | <Datum JJJJ-MM-TT> | <Teilnehmer bzw. Absender, Komma-getrennt>
ART | ROLLE | TITEL | PERSON | FÄLLIG | PRIO | VERTRAULICH | BELEG
<eine Zeile pro Punkt>
\`\`\`

Spalten, getrennt mit " | ", kein "|" innerhalb der Felder:

- ART, genau eines von:
  - NEU: Ich habe etwas übernommen oder soll etwas tun.
  - DELEGIERT: Jemand anderes hat MIR etwas zugesagt oder ich habe es ihm übertragen. Ich muss nachhaken. PERSON = wer es erledigt.
  - THEMA: Etwas soll im nächsten Gespräch mit einer Person besprochen werden (1:1, Jour fixe). PERSON = mit wem.
  - ERLEDIGT: Es wurde gemeldet, dass etwas erledigt ist, das mich betrifft.
  - UPDATE: Neuer Stand zu einem laufenden Thema (z. B. neuer Termin, Zwischenstand). TITEL = gut erkennbares Stichwort des Themas, BELEG = der neue Stand.
  - FRAGE: Etwas blieb offen oder unklar und muss von mir geklärt werden.
- ROLLE, in der ich das tue, ein Buchstabe aus dieser Liste, "-" wenn unklar:
{{ROLLEN}}
- TITEL: kurz, mit Verb, höchstens 10 Wörter, auf Deutsch, z. B. "Angebot Pentest Kunde X freigeben".
- PERSON: voller Name, so wie er in der Quelle vorkommt, oder "-".
- FÄLLIG: Datum JJJJ-MM-TT. Relative Angaben ("bis Freitag", "nächste Woche", "Ende des Monats") rechnest du vom Datum der Quelle aus um; "nächste Woche" = Freitag der nächsten Woche. Ohne Termin "-".
- PRIO: 0 normal, 1 wichtig, 2 dringend. Nur 1 oder 2, wenn es so gesagt wurde oder ein naher Termin daran hängt.
- VERTRAULICH: ja bei Personalthemen (Leistung, Gehalt, Gesundheit, Konflikte, Kündigung) oder ausdrücklich Vertraulichem, sonst nein. Bei ja den TITEL neutral formulieren, Details nicht in BELEG.
- BELEG: höchstens 15 Wörter, worauf sich der Punkt stützt, mit Zeitmarke oder Datum, z. B. "[00:12:30] Max sagt Bericht bis Freitag zu".

Regeln:
- Nur, was in der Quelle tatsächlich steht. Nichts erfinden, nichts aus anderen Quellen ergänzen.
- Punkte, die nur andere untereinander betreffen und mich nicht berühren, weglassen.
- Ein Punkt pro Zeile. Gleiche Punkte zusammenfassen.
- Ist unklar, wer etwas übernimmt oder ob es mich betrifft: als FRAGE aufnehmen, nicht raten.
- Höchstens 30 Zeilen. Wenn es mehr gibt, die wichtigsten.
- Gibt es keinen Punkt für mich, nur die ersten drei Zeilen ausgeben.`;

const SCHLUSS = 'Den Codeblock gebe ich danach Claude, das die Aufgaben in meiner Aufgaben-App anlegt oder aktualisiert.';

export const STANDARD_PROMPTS: PromptDef[] = [
  {
    id: 'besprechung',
    vorlage: 'besprechung',
    titel: 'Besprechung → Aufgaben',
    beschreibung: 'Teams-Besprechung mit Aufzeichnung oder Transkript: Aufgaben, Zusagen, Erledigtes und offene Fragen für mich.',
    text: `Du bist mein Assistent für Aufgaben aus Besprechungen. Ich bin {{NAME}}. Werte die aufgezeichnete Besprechung (Transkript, Notizen und Chat dieser Besprechung) aus und liste alle Aufgaben, Zusagen, Erledigungen und offenen Fragen auf, die MICH betreffen.

{{IMPORTFORMAT}}

${SCHLUSS}`,
  },
  {
    id: 'jourfixe',
    vorlage: 'jourfixe',
    titel: 'Jour fixe → Aufgaben und nächste Agenda',
    beschreibung: 'Jour fixe mit einem Mitarbeiter (1:1), Teamrunde (z. B. Weekly der Führungskräfte) oder mit der Führungskraft: Zusagen, Delegationen, Themen fürs nächste Mal.',
    text: `Du bist mein Assistent für Jour-fixe-Termine. Ich bin {{NAME}}. Werte diesen Jour fixe aus (Transkript, Notizen, Chat und die Einladung).

Bestimme zuerst die Art des Termins aus den Teilnehmern:
- 1:1 mit einem Mitarbeiter: genau eine Person aus meinem Team ist dabei. Mein Team: {{TEAM}}
- Teamrunde (z. B. Weekly der Führungskräfte): mehrere Personen aus meinem Team sind dabei.
- Jour fixe mit meiner Führungskraft: {{CHEF}} ist dabei.
Schreibe die Art in die BESPRECHUNG-Zeile hinter den Titel, z. B. "Jour fixe Max (1:1)", "Weekly (Teamrunde)" oder "Jour fixe Chef".

Was du aufnimmst:
- Was ich zugesagt habe: NEU.
- Was ein Mitarbeiter oder Kollege mir zugesagt hat oder was ich übertragen habe: DELEGIERT, PERSON = wer es erledigt, FÄLLIG = vereinbarter Termin, sonst "-".
- Was meine Führungskraft mir aufgetragen hat: NEU in der Rolle für Aufträge der Führungskraft.
- Themen, die vertagt wurden oder beim nächsten Jour fixe wieder auf den Tisch sollen: THEMA, PERSON = mit wem (bei der Teamrunde die Person, die das Thema einbringt, sonst "-").
- Gemeldete Erledigungen und neue Stände zu laufenden Themen: ERLEDIGT bzw. UPDATE.
- Entscheidungen, die ich nachhalten muss: NEU mit "Entscheidung umsetzen: …" oder UPDATE.
- Personalthemen aus einem 1:1 immer VERTRAULICH ja.

{{IMPORTFORMAT}}

${SCHLUSS}`,
  },
  {
    id: 'morgen',
    vorlage: 'morgen',
    titel: 'Morgens: Neues aus Teams und Outlook',
    beschreibung: 'Am Morgen alles Neue seit gestern Abend (E-Mails, Chats, Kanäle, Erwähnungen, Besprechungen, Einladungen) bestehenden Aufgaben zuordnen oder neue anlegen.',
    text: `Du bist mein Assistent für den Start in den Tag. Ich bin {{NAME}}, heute ist der {{DATUM}}. Geh alles durch, was seit gestern 17 Uhr neu ist (am Montag: seit Freitag 17 Uhr):
- Outlook: neue E-Mails an mich (An oder Cc), Antworten in laufenden Verläufen, neue oder geänderte Termineinladungen.
- Teams: Chats mit mir, Erwähnungen von mir, Kanal-Beiträge, in denen ich gefragt oder genannt werde, und Zusammenfassungen von Besprechungen, an denen ich teilgenommen habe.

Liefere nur, was in diesem Zeitraum dazugekommen ist oder offenbar erledigt wurde. Den Abgleich mit meinen bestehenden Aufgaben macht ein anderes Werkzeug; du musst meine Aufgaben nicht kennen.
- Neue Bitten oder Aufträge an mich: NEU. Zusagen anderer an mich: DELEGIERT. Themen fürs nächste Gespräch mit einer Person: THEMA. Offene Fragen an mich: FRAGE.
- Etwas wurde erledigt, geliefert, abgesagt oder hat sich erledigt: ERLEDIGT, TITEL = gut erkennbares Stichwort der Sache.
- Neuer Stand oder neuer Termin zu einem laufenden Thema: UPDATE, TITEL = Stichwort des Themas, BELEG = der neue Stand.
- Termineinladungen, für die ich etwas vorbereiten muss: NEU mit "Vorbereiten: <Termin>", FÄLLIG = Arbeitstag davor.
Lass Newsletter, automatische Benachrichtigungen, reine Info-Mails und Small Talk weg. Bei BESPRECHUNG trägst du "Morgen-Check", den {{DATUM}} und die Absender ein. Im BELEG Quelle (Mail, Chat, Kanal), Absender und Uhrzeit.

{{IMPORTFORMAT}}

${SCHLUSS}`,
  },
  {
    id: 'mails',
    vorlage: 'mails',
    titel: 'E-Mails → Aufgaben',
    beschreibung: 'Outlook: ausgewählter Mailverlauf oder meine E-Mails der letzten Tage, mit Bitten an mich und Zusagen an mich.',
    text: `Du bist mein Assistent für Aufgaben aus E-Mails. Ich bin {{NAME}}. Werte die E-Mails aus, die ich dir gebe (den geöffneten Verlauf bzw. die ausgewählten Mails). Wenn ich keine auswähle: meine E-Mails der letzten 7 Tage, in denen ich in An oder Cc stehe.

Nimm auf:
- Bitten und Aufträge an mich, auch indirekte ("könntest du …", "wir bräuchten bis …"): NEU.
- Zusagen anderer an mich ("ich schicke dir bis …"): DELEGIERT.
- Rückfragen, die ich noch nicht beantwortet habe: NEU mit "Antworten: …".
- Gemeldete Erledigungen und neue Termine zu laufenden Themen: ERLEDIGT bzw. UPDATE.
Lass Newsletter, Benachrichtigungen, Termineinladungen ohne Inhalt und reine Info-Mails weg. Bei BESPRECHUNG trägst du "E-Mails", das Datum der neuesten Mail und die Absender ein. Im BELEG Betreff und Datum der Mail statt einer Zeitmarke.

{{IMPORTFORMAT}}

${SCHLUSS}`,
  },
  {
    id: 'chat',
    vorlage: 'chat',
    titel: 'Teams-Chat oder Kanal → Aufgaben',
    beschreibung: 'Teams: Chat oder Kanal-Unterhaltung, Zusagen und Bitten mit mir.',
    text: `Du bist mein Assistent für Aufgaben aus Teams-Unterhaltungen. Ich bin {{NAME}}. Werte diesen Chat bzw. diese Kanal-Unterhaltung aus, nur die Nachrichten der letzten 14 Tage.

Nimm Bitten an mich (NEU), Zusagen an mich (DELEGIERT), Themen für ein nächstes Gespräch (THEMA), gemeldete Erledigungen (ERLEDIGT), neue Stände (UPDATE) und offene Fragen an mich (FRAGE) auf. Small Talk, Reaktionen und Links ohne Auftrag lässt du weg. Bei BESPRECHUNG trägst du den Namen des Chats oder Kanals ein. Im BELEG Datum und Absender der Nachricht.

{{IMPORTFORMAT}}

${SCHLUSS}`,
  },
  {
    id: 'woche',
    vorlage: 'woche',
    titel: 'Kalender: Woche vorbereiten',
    beschreibung: 'Outlook-Kalender der nächsten Woche: welche Termine Vorbereitung brauchen, Jour fixes mit offenen Themen.',
    text: `Du bist mein Assistent für die Wochenplanung. Ich bin {{NAME}}. Sieh dir meinen Outlook-Kalender für die nächste Arbeitswoche (Montag bis Freitag nach dem {{DATUM}}) an, mit Einladungstexten und angehängten Unterlagen.

Nimm auf:
- Termine, für die ich etwas vorbereiten, lesen oder liefern muss: NEU, TITEL "Vorbereiten: <Termin>", FÄLLIG = Arbeitstag vor dem Termin.
- Jour fixes mit meinem Team ({{TEAM}}) und meiner Führungskraft ({{CHEF}}): je eine Zeile THEMA mit PERSON = Gesprächspartner und TITEL = "Agenda Jour fixe <Datum> prüfen", nur wenn in der Einladung Themen stehen oder Unterlagen fehlen.
- Konflikte oder Doppelbuchungen, die ich klären muss: FRAGE.
Bei BESPRECHUNG trägst du "Kalender KW <Nummer>" und den {{DATUM}} ein. Im BELEG Datum und Uhrzeit des Termins.

{{IMPORTFORMAT}}

${SCHLUSS}`,
  },
];

const BEZIEHUNGS_TEXT: Record<Beziehung, string> = {
  mitarbeiter: 'Mitarbeiter',
  chef: 'Führungskraft',
  kollege: 'Kollege',
  kunde: 'Kunde',
  privat: 'privat',
  sonstige: 'sonstige',
};

type PersonKurz = Pick<Person, 'name' | 'kuerzel' | 'bereich' | 'beziehung' | 'aktiv'>;

const mitBereich = (p: PersonKurz) => (p.bereich ? `${p.name} (${p.bereich})` : p.name);
const liste = (ps: PersonKurz[], leer: string) => (ps.length ? ps.map(mitBereich).join(', ') : leer);

export interface PromptDaten {
  name: string;
  datum: string;
  rollen: RollenDef[];
  personen: PersonKurz[];
}
// Aufgaben gehen bewusst nie in einen Prompt: Copilot liefert nur Neues, den Abgleich mit dem Bestand macht Claude per MCP.

/** Ersetzt die Platzhalter. Unbekannte Platzhalter bleiben stehen, damit Tippfehler auffallen. */
export function fuellePrompt(text: string, d: PromptDaten): string {
  const aktiv = d.personen.filter((p) => p.aktiv);
  const von = (b: Beziehung) => aktiv.filter((p) => p.beziehung === b);
  const rollen = d.rollen
    .map((r) => {
      const leute = aktiv.filter((p) => r.beziehung.includes(p.beziehung)).map((p) => p.name);
      return `  - ${r.code} = ${r.name}${leute.length ? ` (Themen mit ${leute.join(', ')})` : ''}`;
    })
    .join('\n');
  const werte: Record<string, string> = {
    NAME: d.name,
    DATUM: d.datum,
    ROLLEN: rollen,
    TEAM: liste(von('mitarbeiter'), 'keine Mitarbeiter hinterlegt'),
    CHEF: liste(von('chef'), 'meine Führungskraft'),
    KOLLEGEN: liste(von('kollege'), 'keine Kollegen hinterlegt'),
    PERSONEN: aktiv.map((p) => `${p.name}${p.kuerzel ? ` [${p.kuerzel}]` : ''}, ${BEZIEHUNGS_TEXT[p.beziehung]}${p.bereich ? `, ${p.bereich}` : ''}`).join('; '),
  };
  // IMPORTFORMAT zuerst einsetzen: es enthält selbst {{ROLLEN}}
  return text.replace(/\{\{IMPORTFORMAT\}\}/g, IMPORTFORMAT).replace(/\{\{([A-Z_]+)\}\}/g, (ganz, n: string) => werte[n] ?? ganz);
}

/** Prüft eine Prompt-Liste vom Client. Wirft mit einer verständlichen Meldung. */
export function pruefePrompts(roh: unknown): PromptDef[] {
  if (!Array.isArray(roh)) throw new Error('Liste erwartet');
  if (roh.length > MAX_PROMPTS) throw new Error(`Höchstens ${MAX_PROMPTS} Prompts`);
  const ids = new Set<string>();
  return roh.map((p, i) => {
    if (!p || typeof p !== 'object') throw new Error(`Prompt ${i + 1}: Objekt erwartet`);
    const o = p as Record<string, unknown>;
    const id = typeof o.id === 'string' ? o.id : '';
    if (!/^[a-z0-9-]{1,40}$/.test(id) || ids.has(id)) throw new Error(`Prompt ${i + 1}: ungültige oder doppelte Kennung`);
    ids.add(id);
    const titel = typeof o.titel === 'string' ? o.titel.trim() : '';
    if (!titel || titel.length > 100) throw new Error(`Prompt ${i + 1}: Titel fehlt oder ist zu lang`);
    const text = typeof o.text === 'string' ? o.text : '';
    if (!text.trim() || text.length > MAX_PROMPT_TEXT) throw new Error(`Prompt „${titel}“: Text fehlt oder ist länger als ${MAX_PROMPT_TEXT} Zeichen`);
    const beschreibung = typeof o.beschreibung === 'string' ? o.beschreibung.trim().slice(0, 300) : '';
    const vorlage = typeof o.vorlage === 'string' && STANDARD_PROMPTS.some((s) => s.id === o.vorlage) ? o.vorlage : undefined;
    return { id, titel, beschreibung, text, ...(vorlage ? { vorlage } : {}) };
  });
}
