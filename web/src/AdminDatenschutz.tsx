// Verwaltung → Datenschutz: Löschfristen einstellen. Gerüst; siehe KONZEPT.md Abschnitt 21.4.

type AdminApi = <T>(methode: string, pfad: string, body?: unknown) => Promise<T>;

export function AdminDatenschutz({ admin }: { admin: AdminApi }) {
  void admin;
  return null;
}
