// Vorhaben (#/vorhaben, #/vorhaben/<id>): gemeinsame Themen mehrerer Benutzer mit Meilensteinen,
// Ampel, Aufgaben und Verlauf. Gerüst; siehe KONZEPT.md Abschnitt 21.2.

/** Liste der Vorhaben bzw. Detail eines Vorhabens. */
export function VorhabenSeite({ id }: { id?: number }) {
  void id;
  return (
    <div className="ansicht">
      <header className="ansicht-kopf">
        <h1>Vorhaben</h1>
      </header>
    </div>
  );
}

/** Abschnitt auf „Heute“: fällige und überfällige Vorhaben-Aufgaben, für die ich zuständig bin. */
export function HeuteVorhaben() {
  return null;
}

/** Block im Gesprächsmodus: Stand der Vorhaben, an denen die Person bzw. Runde beteiligt ist. */
export function GespraechVorhaben({ personId }: { personId: number }) {
  void personId;
  return null;
}
