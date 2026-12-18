// Team-Übersicht (#/team): je Person, was delegiert ist, wie lange es liegt und was überfällig ist. Gerüst.

export function TeamSeite() {
  return (
    <div className="ansicht">
      <header className="ansicht-kopf">
        <h1>Team</h1>
      </header>
    </div>
  );
}

/** Kompakter Team-Stand für den Gesprächsmodus einer Runde (Weekly). Nichts, wenn keine Daten. */
export function GespraechTeam({ personId }: { personId: number }) {
  void personId;
  return null;
}
