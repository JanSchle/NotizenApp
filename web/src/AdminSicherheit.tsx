// Verwaltung → Sicherheit: Übersicht je Konto, Hinweise, Admin-Mails. Gerüst; siehe KONZEPT.md Abschnitt 21.5.

type AdminApi = <T>(methode: string, pfad: string, body?: unknown) => Promise<T>;

export function AdminSicherheit({ admin }: { admin: AdminApi }) {
  void admin;
  return null;
}
