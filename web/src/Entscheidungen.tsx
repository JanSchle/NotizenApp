// Entscheidungslog (#/entscheidungen): Entscheidungen mit Begründung, Beteiligten, Prüfdatum, Status
// und Folgeaufgaben. Gerüst; siehe KONZEPT.md Abschnitt 21.1.

/** Seite „Entscheidungen“ mit Suche, Filter und Export. */
export function EntscheidungenSeite({ id }: { id?: number }) {
  void id;
  return (
    <div className="ansicht">
      <header className="ansicht-kopf">
        <h1>Entscheidungen</h1>
      </header>
    </div>
  );
}

/** Abschnitt auf „Heute“: Entscheidungen, deren Prüfdatum erreicht ist. Nichts, wenn keine. */
export function HeuteEntscheidungen() {
  return null;
}
