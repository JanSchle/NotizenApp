// Zustand der Oberfläche, Server-Zugriff, Offline-Puffer und Warteschlange.

import { useSyncExternalStore } from 'react';
import type { Aufgabe, AufgabeEingabe, EingehendeZuweisung, Eintrag, Person, Rolle, RollenDef, Termin } from '../../shared/types.ts';
import { MAX_ABHAENGIGKEITEN, MAX_PERSONEN_JE_AUFGABE } from '../../shared/types.ts';
import { parseErfassung, personenDerErfassung } from '../../shared/parse.ts';
import { abgeschlossen, pruefeAbhaengigkeiten, pruefeParent } from '../../shared/struktur.ts';
import { heute } from '../../shared/dates.ts';
import type { AufgabenFilter, GruppierNach } from '../../shared/filter.ts';
import type { Dashboard, DashboardVorlage, WochenWert } from '../../shared/dashboard.ts';
import { blockierer, index, nachkommen } from './logik.ts';

export interface MeldungsAktion {
  label: string;
  ausfuehren: () => void;
}

export interface Zustand {
  angemeldet: boolean | null; // null = unbekannt (lädt)
  eingerichtet: boolean;
  totpEinrichten: boolean; // Passwort ok, Zwei-Faktor muss noch eingerichtet werden
  benutzer: { name: string; anzeigename?: string; admin: boolean; totp: boolean; codesUebrig?: number | null } | null;
  rollen: RollenDef[];
  /** Notizbuch-Scans: warten auf den Leser bzw. sind zu prüfen */
  scans: { neu: number; pruefen: number; leser_zuletzt?: string | null };
  /** Gerade erzeugte Wiederherstellungscodes, einmalig anzeigen */
  neueCodes: string[] | null;
  aufgaben: Aufgabe[];
  personen: Person[];
  offline: boolean;
  stand: string | null;
  warteschlange: number;
  meldung: { text: string; art: 'info' | 'fehler'; aktion?: MeldungsAktion } | null;
  vertraulichZeigen: boolean;
  /** Eigene Dashboards (nur Filter und Layout), kommen mit /api/daten und liegen im Offline-Puffer */
  dashboards: Dashboard[];
  /** Offene Zuweisungen von Kollegen (zum Annehmen oder Ablehnen), kommen mit /api/daten */
  zuweisungen: EingehendeZuweisung[];
  /** Regeltermine (Weekly, Jour fixe …), kommen mit /api/daten */
  termine: Termin[];
}

const CACHE_KEY = 'aufgaben-cache-v1';
const QUEUE_KEY = 'aufgaben-queue-v1';

interface QueueEintrag {
  benutzer?: string;
  client_id: string;
  text: string;
  rolle: Rolle | null;
  basis: string;
  /** Offline erfasste Unteraufgabe: Id der Eltern-Aufgabe */
  parent_id?: number | null;
}

/** Ergänzt Felder, die ältere Server-Stände oder der Puffer noch nicht kennen. */
function normalisiere(a: Aufgabe): Aufgabe {
  const personen = Array.isArray(a.personen) ? a.personen : a.person_id != null ? [a.person_id] : [];
  return { ...a, personen, person_id: personen[0] ?? a.person_id ?? null, parent_id: a.parent_id ?? null, haengt_von: Array.isArray(a.haengt_von) ? a.haengt_von : [] };
}

let z: Zustand = {
  angemeldet: null,
  eingerichtet: true,
  totpEinrichten: false,
  benutzer: null,
  rollen: [],
  scans: { neu: 0, pruefen: 0 },
  neueCodes: null,
  aufgaben: [],
  personen: [],
  offline: false,
  stand: null,
  warteschlange: leseQueue().length,
  meldung: null,
  vertraulichZeigen: false,
  dashboards: [],
  zuweisungen: [],
  termine: [],
};

const hoerer = new Set<() => void>();
function setze(teil: Partial<Zustand>): void {
  z = { ...z, ...teil };
  hoerer.forEach((h) => h());
}

export function useZustand(): Zustand {
  return useSyncExternalStore(
    (h) => {
      hoerer.add(h);
      return () => hoerer.delete(h);
    },
    () => z,
  );
}
export const zustand = () => z;

let meldungTimer: ReturnType<typeof setTimeout> | undefined;
export function melde(text: string, art: 'info' | 'fehler' = 'info', aktion?: MeldungsAktion): void {
  setze({ meldung: { text, art, aktion } });
  clearTimeout(meldungTimer);
  meldungTimer = setTimeout(() => setze({ meldung: null }), art === 'fehler' || aktion ? 7000 : 3000);
}

export function schliesseMeldung(): void {
  clearTimeout(meldungTimer);
  setze({ meldung: null });
}

export function zeigeVertrauliches(an: boolean): void {
  setze({ vertraulichZeigen: an });
}

// ---------- HTTP ----------

export class NetzFehler extends Error {}
export class ApiFehler extends Error {
  status: number;
  constructor(status: number, text: string) {
    super(text);
    this.status = status;
  }
}

export async function api<T>(methode: string, pfad: string, body?: unknown): Promise<T> {
  let res: Response;
  try {
    res = await fetch(pfad, {
      method: methode,
      credentials: 'same-origin',
      headers: { 'X-Aufgaben': '1', ...(body !== undefined ? { 'Content-Type': 'application/json' } : {}) },
      body: body !== undefined ? JSON.stringify(body) : undefined,
    });
  } catch {
    if (!z.offline) setze({ offline: true });
    throw new NetzFehler('Keine Verbindung zum Server');
  }
  if (z.offline) setze({ offline: false });
  if (res.status === 401 && pfad !== '/api/login' && !pfad.startsWith('/api/link/')) {
    setze({ angemeldet: false });
    throw new ApiFehler(401, 'Bitte anmelden');
  }
  const typ = res.headers.get('content-type') ?? '';
  const daten = typ.includes('json') ? await res.json() : await res.text();
  if (res.status === 403 && typeof daten?.fehler === 'string' && daten.fehler.includes('Zwei-Faktor')) {
    setze({ angemeldet: false, totpEinrichten: true });
  }
  if (!res.ok) throw new ApiFehler(res.status, (daten && daten.fehler) || `Fehler ${res.status}`);
  return daten as T;
}

export async function apiText(pfad: string): Promise<string> {
  return api<string>('GET', pfad);
}

// ---------- Laden & Puffer ----------

function speichereCache(): void {
  try {
    localStorage.setItem(
      CACHE_KEY,
      JSON.stringify({ benutzer: z.benutzer, rollen: z.rollen, aufgaben: z.aufgaben, personen: z.personen, dashboards: z.dashboards, zuweisungen: z.zuweisungen, termine: z.termine, stand: z.stand }),
    );
  } catch {
    /* Speicher voll: Puffer ist optional */
  }
}

function ladeCache(): boolean {
  try {
    const roh = localStorage.getItem(CACHE_KEY);
    if (!roh) return false;
    const c = JSON.parse(roh);
    setze({
      benutzer: c.benutzer ?? null,
      rollen: c.rollen ?? [],
      aufgaben: (c.aufgaben ?? []).map(normalisiere),
      personen: c.personen ?? [],
      dashboards: Array.isArray(c.dashboards) ? c.dashboards : [],
      zuweisungen: Array.isArray(c.zuweisungen) ? c.zuweisungen : [],
      termine: Array.isArray(c.termine) ? c.termine : [],
      stand: c.stand ?? null,
    });
    return true;
  } catch {
    return false;
  }
}

interface StatusAntwort {
  eingerichtet: boolean;
  angemeldet: boolean;
  totpEinrichten: boolean;
  benutzer: Zustand['benutzer'];
}

async function status(): Promise<StatusAntwort> {
  const s = await api<StatusAntwort>('GET', '/api/status');
  // Puffer eines anderen Benutzers verwerfen
  try {
    const c = JSON.parse(localStorage.getItem(CACHE_KEY) ?? 'null');
    if (c && s.benutzer && c.benutzer?.name !== s.benutzer.name) localStorage.removeItem(CACHE_KEY);
  } catch {
    localStorage.removeItem(CACHE_KEY);
  }
  setze({ eingerichtet: s.eingerichtet, angemeldet: s.angemeldet, totpEinrichten: s.totpEinrichten, benutzer: s.benutzer });
  return s;
}

export async function start(): Promise<void> {
  try {
    const s = await status();
    if (s.angemeldet) await laden();
  } catch (err) {
    if (err instanceof NetzFehler) {
      // Offline: mit gepufferten Daten weiterarbeiten
      const hatCache = ladeCache();
      setze({ angemeldet: hatCache ? true : false });
    }
  }
}

export async function laden(): Promise<void> {
  const d = await api<{
    aufgaben: Aufgabe[];
    personen: Person[];
    rollen: RollenDef[];
    dashboards?: Dashboard[];
    scans?: Zustand['scans'];
    zuweisungen?: EingehendeZuweisung[];
    termine?: Termin[];
    stand: string;
  }>('GET', '/api/daten');
  setze({
    aufgaben: d.aufgaben.map(normalisiere),
    personen: d.personen,
    rollen: d.rollen,
    // während eine Dashboard-Änderung unterwegs ist, gilt der lokale Stand
    ...(dashboardsUnterwegs ? {} : { dashboards: d.dashboards ?? [] }),
    scans: d.scans ?? { neu: 0, pruefen: 0 },
    // während Annehmen/Ablehnen unterwegs ist, gilt die lokale Liste
    zuweisungen: (d.zuweisungen ?? []).filter((x) => !zuweisungUnterwegs.has(x.id)),
    termine: d.termine ?? [],
    stand: d.stand,
  });
  speichereCache();
  void abarbeiten();
}

/** Anmelden; liefert 'code', wenn der Code aus der Authenticator-App fehlt. */
export async function anmelden(benutzername: string, passwort: string, code?: string): Promise<'ok' | 'code'> {
  try {
    await api('POST', '/api/login', { benutzername, passwort, ...(code ? { code } : {}) });
  } catch (err) {
    if (err instanceof ApiFehler && err.status === 401 && !code && /Code/.test(err.message)) return 'code';
    throw err;
  }
  const s = await status();
  if (s.angemeldet) await laden();
  return 'ok';
}

export async function totpVorbereiten(): Promise<{ geheimnis: string; uri: string }> {
  return api('POST', '/api/totp/vorbereiten');
}

export async function totpAktivieren(code: string): Promise<void> {
  const r = await api<{ codes: string[] }>('POST', '/api/totp/aktivieren', { code });
  setze({ neueCodes: r.codes });
  const s = await status();
  if (s.angemeldet) await laden();
}

export async function passwortAendern(alt: string, neu: string): Promise<void> {
  await api('POST', '/api/passwort', { alt, neu });
  localStorage.removeItem(CACHE_KEY);
  setze({ angemeldet: false, benutzer: null, aufgaben: [], personen: [], dashboards: [], zuweisungen: [], termine: [] });
}

export async function abmelden(): Promise<void> {
  try {
    await api('POST', '/api/logout');
  } finally {
    localStorage.removeItem(CACHE_KEY);
    setze({ angemeldet: false, totpEinrichten: false, benutzer: null, aufgaben: [], personen: [], dashboards: [], zuweisungen: [], termine: [] });
  }
}

// ---------- Aufgaben ----------

function ersetze(roh: Aufgabe): void {
  const a = normalisiere(roh);
  const liste = z.aufgaben.some((x) => x.id === a.id) ? z.aufgaben.map((x) => (x.id === a.id ? a : x)) : [...z.aufgaben, a];
  setze({ aufgaben: liste });
  speichereCache();
}

/** Lokale Vorschau einer Änderung, bis die Antwort des Servers da ist. */
function vorschau(a: Aufgabe, e: AufgabeEingabe): Aufgabe {
  const { zuweisen, ...felder } = e;
  const neu = { ...a, ...felder } as Aufgabe;
  // Zurückziehen nimmt den Hinweis sofort weg (der Server liefert gleich den richtigen Stand)
  if (zuweisen === false && a.zuweisung?.an_name && !a.zuweisung.von_name) neu.zuweisung = undefined;
  if (e.personen) neu.person_id = e.personen[0] ?? null;
  else if (e.person_id !== undefined) {
    // wie der Server: person_id allein ersetzt die Hauptperson, die weiteren bleiben
    const rest = a.personen.slice(1).filter((p) => p !== e.person_id);
    neu.personen = e.person_id == null ? rest : [e.person_id, ...rest];
    neu.person_id = neu.personen[0] ?? null;
  }
  return neu;
}

/** Ändert eine Aufgabe; die Listen zeigen die Änderung sofort und fallen bei einem Fehler auf den alten Stand zurück. */
export async function aendere(id: number, e: AufgabeEingabe): Promise<Aufgabe | undefined> {
  const alt = z.aufgaben.find((x) => x.id === id);
  if (alt) setze({ aufgaben: z.aufgaben.map((x) => (x.id === id ? vorschau(x, e) : x)) });
  try {
    const a = normalisiere(await api<Aufgabe>('PATCH', `/api/aufgaben/${id}`, e));
    ersetze(a);
    return a;
  } catch (err) {
    if (alt) setze({ aufgaben: z.aufgaben.map((x) => (x.id === id ? alt : x)) });
    melde(err instanceof NetzFehler ? 'Offline: Änderung nicht gespeichert. Bitte erneut versuchen, sobald der Server erreichbar ist.' : (err as Error).message, 'fehler');
    return undefined;
  }
}

const anzeigeName = (a: Aufgabe) => (a.vertraulich && !z.vertraulichZeigen ? 'vertrauliche Aufgabe' : `„${a.titel}“`);

/**
 * Erledigen oder Verwerfen mit Rückgängig-Möglichkeit. Mit `mitUnteraufgaben` werden alle offenen
 * Unteraufgaben (alle Ebenen) mit abgeschlossen. Die Meldung nennt Aufgaben, die dadurch frei geworden sind.
 */
export async function schliesseAb(a: Aufgabe, status: 'erledigt' | 'verworfen', opt: { mitUnteraufgaben?: boolean } = {}): Promise<boolean> {
  const idxVorher = index(z.aufgaben);
  const warBlockiert = z.aufgaben.filter((x) => blockierer(x, idxVorher).length).map((x) => x.id);
  const unter = opt.mitUnteraufgaben ? nachkommen(a.id, idxVorher).filter((x) => !abgeschlossen(x.status)) : [];
  const vorher = new Map([a, ...unter].map((x) => [x.id, x.status]));
  const r = await aendere(a.id, { status });
  if (!r) return false;
  const geschlossen: Aufgabe[] = [a];
  for (const u of unter) if (await aendere(u.id, { status })) geschlossen.push(u);

  const idx = index(z.aufgaben);
  const frei = warBlockiert
    .map((id) => idx.nachId.get(id))
    .filter((x): x is Aufgabe => !!x && !vorher.has(x.id) && !abgeschlossen(x.status) && !blockierer(x, idx).length);
  const verb = status === 'erledigt' ? (a.art === 'thema' ? 'Besprochen' : 'Erledigt') : 'Verworfen';
  const n = geschlossen.length - 1;
  let text = `${verb}: ${anzeigeName(a)}${n ? ` und ${n} Unteraufgabe${n === 1 ? '' : 'n'}` : ''}`;
  if (frei.length) text += `. Jetzt frei: ${frei.slice(0, 3).map(anzeigeName).join(', ')}${frei.length > 3 ? ` und ${frei.length - 3} weitere` : ''}`;
  melde(text, 'info', {
    label: 'Rückgängig',
    ausfuehren: () => {
      schliesseMeldung();
      for (const x of geschlossen) {
        const v = vorher.get(x.id)!;
        // "offen" genügt: der Server setzt delegierte Aufgaben wieder auf "wartet"
        void aendere(x.id, { status: v === 'wartet' ? 'offen' : v });
      }
    },
  });
  return true;
}

/** Abnahme: von einem Mitarbeiter als erledigt gemeldete Aufgabe abnehmen (wird erledigt, mit Verlaufseintrag). */
export async function nimmAb(a: Aufgabe): Promise<boolean> {
  try {
    ersetze(normalisiere(await api<Aufgabe>('POST', `/api/aufgaben/${a.id}/abnehmen`)));
    melde(`Abgenommen: ${anzeigeName(a)}`);
    return true;
  } catch (err) {
    melde((err as Error).message, 'fehler');
    return false;
  }
}

/** Abnahme: zurückgeben statt abnehmen (Markierung weg, Grund im Verlauf, beim Kollegen in der App wieder offen). */
export async function gibZurueck(a: Aufgabe, grund: string): Promise<boolean> {
  try {
    ersetze(normalisiere(await api<Aufgabe>('POST', `/api/aufgaben/${a.id}/zurueckgeben`, { grund })));
    melde(`Zurückgegeben: ${anzeigeName(a)}`);
    return true;
  } catch (err) {
    melde((err as Error).message, 'fehler');
    return false;
  }
}

/** Alle Aufgaben inkl. erledigter und verworfener (für die Suche). */
export async function alleAufgaben(): Promise<Aufgabe[]> {
  return (await api<Aufgabe[]>('GET', '/api/aufgaben?status=alle')).map(normalisiere);
}

export async function erstelle(e: AufgabeEingabe & { client_id?: string }): Promise<Aufgabe> {
  const a = normalisiere(await api<Aufgabe>('POST', '/api/aufgaben', e));
  ersetze(a);
  return a;
}

export async function loesche(id: number): Promise<void> {
  try {
    await api('DELETE', `/api/aufgaben/${id}`);
    // Der Server löst Unteraufgaben und Abhängigkeiten; lokal ebenso, bis neu geladen wird
    setze({
      aufgaben: z.aufgaben
        .filter((a) => a.id !== id)
        .map((a) => (a.parent_id === id || a.haengt_von.includes(id) ? { ...a, parent_id: a.parent_id === id ? null : a.parent_id, haengt_von: a.haengt_von.filter((x) => x !== id) } : a)),
    });
    speichereCache();
  } catch (err) {
    melde((err as Error).message, 'fehler');
  }
}

// ---------- Personen, Unteraufgaben, Abhängigkeiten an einer Aufgabe ----------

/** Setzt die Personen einer Aufgabe (Reihenfolge zählt, die erste ist die Hauptperson). */
export async function setzePersonen(id: number, personen: number[]): Promise<Aufgabe | undefined> {
  const liste = [...new Set(personen)];
  if (liste.length > MAX_PERSONEN_JE_AUFGABE) {
    melde(`Höchstens ${MAX_PERSONEN_JE_AUFGABE} Personen je Aufgabe`, 'fehler');
    return undefined;
  }
  return aendere(id, { personen: liste, person_id: liste[0] ?? null });
}

/** Ordnet eine Aufgabe einer übergeordneten Aufgabe zu (null = eigenständig). Prüft Zyklen und Tiefe vorab. */
export async function setzeParent(id: number, parentId: number | null): Promise<Aufgabe | undefined> {
  if (parentId != null) {
    const fehler = pruefeParent(id, parentId, z.aufgaben);
    if (fehler) {
      melde(fehler, 'fehler');
      return undefined;
    }
  }
  return aendere(id, { parent_id: parentId });
}

/** Setzt die Voraussetzungen einer Aufgabe. Neu hinzugekommene werden vorab auf Zyklen geprüft. */
export async function setzeAbhaengigkeiten(a: Aufgabe, vonIds: number[]): Promise<Aufgabe | undefined> {
  const liste = [...new Set(vonIds)];
  if (liste.length > MAX_ABHAENGIGKEITEN) {
    melde(`Höchstens ${MAX_ABHAENGIGKEITEN} Voraussetzungen je Aufgabe`, 'fehler');
    return undefined;
  }
  const neu = liste.filter((x) => !a.haengt_von.includes(x));
  const fehler = neu.length ? pruefeAbhaengigkeiten(a.id, neu, z.aufgaben) : null;
  if (fehler) {
    melde(fehler, 'fehler');
    return undefined;
  }
  return aendere(a.id, { haengt_von: liste });
}

export const abhaengigkeitHinzufuegen = (a: Aufgabe, vonId: number) => setzeAbhaengigkeiten(a, [...a.haengt_von, vonId]);
export const abhaengigkeitEntfernen = (a: Aufgabe, vonId: number) => setzeAbhaengigkeiten(a, a.haengt_von.filter((x) => x !== vonId));

/** Unteraufgabe per Kurzschrift anlegen; ohne Rolle im Text gilt die Rolle der Eltern-Aufgabe. Offline in die Warteschlange. */
export async function erfasseUnteraufgabe(eltern: Aufgabe, text: string): Promise<'gespeichert' | 'vorgemerkt'> {
  const fehler = pruefeParent(null, eltern.id, z.aufgaben);
  if (fehler) throw new ApiFehler(400, fehler);
  return erfasse(text, eltern.rolle, { parent_id: eltern.id });
}

export async function verlauf(id: number): Promise<Eintrag[]> {
  return api<Eintrag[]>('GET', `/api/aufgaben/${id}/verlauf`);
}

export async function neuerEintrag(id: number, text: string): Promise<Eintrag> {
  return api<Eintrag>('POST', `/api/aufgaben/${id}/verlauf`, { text });
}

export async function loescheEintrag(id: number): Promise<void> {
  await api('DELETE', `/api/verlauf/${id}`);
}

// ---------- Personen ----------

export async function erstellePerson(p: Partial<Person>): Promise<Person> {
  const neu = await api<Person>('POST', '/api/personen', p);
  setze({ personen: [...z.personen, neu].sort((a, b) => a.name.localeCompare(b.name, 'de')) });
  speichereCache();
  return neu;
}

export async function aenderePerson(id: number, p: Partial<Person>): Promise<void> {
  try {
    const neu = await api<Person>('PATCH', `/api/personen/${id}`, p);
    setze({ personen: z.personen.map((x) => (x.id === id ? neu : x)) });
    speichereCache();
  } catch (err) {
    melde((err as Error).message, 'fehler');
  }
}

// ---------- Zuweisungen an Kollegen in der App ----------

/** Ids der Zuweisungen, deren Annehmen/Ablehnen gerade unterwegs ist (laden() lässt sie weg). */
const zuweisungUnterwegs = new Set<number>();

/** Kollegen im Verzeichnis suchen (nur wer Zuweisungen empfängt), ab 2 Zeichen, höchstens 10. */
export async function sucheKollegen(suche: string): Promise<{ id: number; anzeigename: string }[]> {
  if (suche.trim().length < 2) return [];
  return api('GET', `/api/benutzer-verzeichnis?suche=${encodeURIComponent(suche.trim())}`);
}

/** Person mit einem App-Benutzer verknüpfen (null löst die Verknüpfung). */
export async function verknuepfePerson(personId: number, benutzerId: number | null): Promise<boolean> {
  try {
    const neu = await api<Person>('PATCH', `/api/personen/${personId}`, { benutzer_id: benutzerId });
    setze({ personen: z.personen.map((x) => (x.id === personId ? neu : x)) });
    speichereCache();
    return true;
  } catch (err) {
    melde((err as Error).message, 'fehler');
    return false;
  }
}

/** Optimistisch: die Zuweisung verschwindet sofort aus „Neu zugewiesen“ und kommt bei einem Fehler zurück. */
async function erledigeZuweisung<T>(id: number, aufruf: () => Promise<T>): Promise<T | undefined> {
  const vorher = z.zuweisungen.find((x) => x.id === id);
  zuweisungUnterwegs.add(id);
  setze({ zuweisungen: z.zuweisungen.filter((x) => x.id !== id) });
  try {
    return await aufruf();
  } catch (err) {
    if (vorher && !z.zuweisungen.some((x) => x.id === id)) setze({ zuweisungen: [...z.zuweisungen, vorher].sort((a, b) => a.created_at.localeCompare(b.created_at)) });
    melde(err instanceof NetzFehler ? 'Offline: bitte erneut versuchen, sobald der Server erreichbar ist.' : (err as Error).message, 'fehler');
    return undefined;
  } finally {
    zuweisungUnterwegs.delete(id);
    speichereCache();
  }
}

/** Annehmen: wird zur eigenen Aufgabe mit der gewählten Rolle. */
export async function nimmZuweisungAn(id: number, rolle: Rolle): Promise<Aufgabe | undefined> {
  const a = await erledigeZuweisung(id, () => api<Aufgabe>('POST', `/api/zuweisungen/${id}/annehmen`, { rolle }));
  if (a) {
    ersetze(a);
    melde(`Angenommen: ${anzeigeName(a)}`);
  }
  return a;
}

/** Ablehnen mit optionalem Grund; beim Kollegen wird die Delegation aufgehoben. */
export async function lehneZuweisungAb(id: number, grund: string): Promise<boolean> {
  const ok = await erledigeZuweisung(id, () => api<{ ok: true }>('POST', `/api/zuweisungen/${id}/ablehnen`, grund.trim() ? { grund: grund.trim() } : {}));
  if (ok) melde('Abgelehnt');
  return !!ok;
}

// ---------- Rollen, Konto ----------

export async function rollenSpeichern(rollen: RollenDef[], ersatz: Record<string, string>): Promise<void> {
  const neu = await api<RollenDef[]>('PUT', '/api/rollen', { rollen, ersatz });
  setze({ rollen: neu });
  await laden();
}

export function zeigeCodes(codes: string[] | null): void {
  setze({ neueCodes: codes });
}

export async function statusNeu(): Promise<void> {
  await status();
}

// ---------- Dashboards ----------

let dashboardsUnterwegs = 0;
let dashboardKette: Promise<unknown> = Promise.resolve();

/**
 * Speichert die ganze Dashboard-Liste. Die Oberfläche zeigt die Änderung sofort; bei einem Fehler
 * fällt sie auf den Stand vor dieser Änderung zurück. Aufrufe laufen nacheinander, damit sich
 * schnelle Änderungen (Ziehen, Pfeile) nicht überholen.
 */
export function speichereDashboards(liste: Dashboard[]): Promise<boolean> {
  const vorher = z.dashboards;
  setze({ dashboards: liste });
  speichereCache();
  dashboardsUnterwegs++;
  const lauf = dashboardKette.then(async () => {
    try {
      const neu = await api<Dashboard[]>('PUT', '/api/dashboards', { dashboards: liste });
      // nur übernehmen, wenn inzwischen nichts Neueres lokal gesetzt wurde
      if (z.dashboards === liste) setze({ dashboards: neu });
      speichereCache();
      return true;
    } catch (err) {
      if (z.dashboards === liste) setze({ dashboards: vorher });
      speichereCache();
      melde(err instanceof NetzFehler ? 'Offline: Dashboard nicht gespeichert. Bitte erneut versuchen, sobald der Server erreichbar ist.' : (err as Error).message, 'fehler');
      return false;
    } finally {
      dashboardsUnterwegs--;
    }
  });
  dashboardKette = lauf;
  return lauf;
}

/** Wochenzahlen über alle Aufgaben (auch älteres Erledigtes), nur Zahlen. */
export async function ladeStatistik(wochen: number, filter: AufgabenFilter, nach?: GruppierNach): Promise<WochenWert[]> {
  const q = new URLSearchParams({ wochen: String(wochen), filter: JSON.stringify(filter) });
  if (nach) q.set('nach', nach);
  return (await api<{ wochen: WochenWert[] }>('GET', `/api/statistik?${q}`)).wochen;
}

/** Mitgelieferte und vom Admin freigegebene Dashboard-Vorlagen. */
export async function ladeDashboardVorlagen(): Promise<DashboardVorlage[]> {
  return api<DashboardVorlage[]>('GET', '/api/dashboard-vorlagen');
}

// ---------- Einstellungen ----------

export async function leseEinstellung(key: string): Promise<string | null> {
  const r = await api<{ value: string | null }>('GET', `/api/einstellungen/${encodeURIComponent(key)}`);
  return r.value;
}

export async function schreibeEinstellung(key: string, value: string | null): Promise<void> {
  await api('PUT', `/api/einstellungen/${encodeURIComponent(key)}`, { value });
}

// ---------- API-Zugänge ----------

export type ApiRecht = 'lesen' | 'schreiben' | 'vertraulich' | 'sicherung' | 'scan';

/** Letzte heruntergeladene Sicherung (Zeitpunkt, Name des API-Zugangs). */
export async function sicherungStatus(): Promise<{ zeit: string | null; durch: string | null }> {
  return api('GET', '/api/sicherung/status');
}

export interface ApiZugang {
  id: number;
  name: string;
  kennung: string;
  rechte: ApiRecht[];
  created_at: string;
  last_used_at: string | null;
  expires_at: string | null;
  revoked_at: string | null;
}

export async function listeApiZugaenge(): Promise<ApiZugang[]> {
  return api<ApiZugang[]>('GET', '/api/tokens');
}

/** Liefert den Klartext-Token genau einmal zurück. */
export async function legeApiZugangAn(name: string, rechte: ApiRecht[], ablaufTage: number | null): Promise<{ token: string; eintrag: ApiZugang }> {
  return api('POST', '/api/tokens', { name, rechte, ablaufTage });
}

export async function widerrufeApiZugang(id: number): Promise<ApiZugang> {
  return api<ApiZugang>('DELETE', `/api/tokens/${id}`);
}

// ---------- Schnellerfassung & Offline-Warteschlange ----------

function leseQueue(): QueueEintrag[] {
  try {
    return JSON.parse(localStorage.getItem(QUEUE_KEY) ?? '[]');
  } catch {
    return [];
  }
}

function schreibeQueue(q: QueueEintrag[]): void {
  localStorage.setItem(QUEUE_KEY, JSON.stringify(q));
  setze({ warteschlange: q.length });
}

function neueId(): string {
  return crypto.randomUUID();
}

/** Legt aus einer Kurzschrift-Zeile eine Aufgabe an; unbekannte Personen werden angelegt. */
async function ausText(text: string, rolle: Rolle | null, basis: string, client_id: string, quelle: 'manuell' | 'offline', parent_id: number | null = null): Promise<Aufgabe> {
  const e = parseErfassung(text, z.personen, basis, z.rollen, { termine: z.termine });
  const loese = async (ref: { roh: string; id: number | null } | null): Promise<number | null> => {
    if (!ref) return null;
    if (ref.id != null) return ref.id;
    const name = ref.roh.charAt(0).toUpperCase() + ref.roh.slice(1);
    const vorhanden = z.personen.find((p) => p.name.toLowerCase() === name.toLowerCase());
    return vorhanden ? vorhanden.id : (await erstellePerson({ name })).id;
  };
  // Alle Personen in der Reihenfolge der Erfassung (Themen-Personen zuerst), unbekannte Namen werden angelegt
  const personen: number[] = [];
  for (const ref of personenDerErfassung(e)) {
    const id = await loese(ref);
    if (id != null && !personen.includes(id)) personen.push(id);
  }
  const wartetId = await loese(e.wartetAuf);
  const r = e.rolle && !e.rolleGeschaetzt ? e.rolle : (rolle ?? e.rolle);
  if (!r) throw new ApiFehler(400, 'Bitte eine Rolle wählen');
  return erstelle({
    client_id,
    titel: e.titel || text.trim(),
    rolle: r,
    art: e.themen.length ? 'thema' : 'aufgabe',
    prio: e.prio,
    faellig: e.faellig,
    nachhaken: e.nachhaken,
    person_id: personen[0] ?? null,
    personen: personen.slice(0, MAX_PERSONEN_JE_AUFGABE),
    wartet_auf_id: wartetId,
    tags: e.tags,
    fokus: e.fokus ? heute() : null,
    wiederholung: e.wiederholung,
    quelle,
    ...(parent_id != null ? { parent_id } : {}),
  });
}

/** Schnellerfassung: online sofort, offline in die Warteschlange (auch Unteraufgaben mit parent_id). */
export async function erfasse(text: string, rolle: Rolle | null, extra: { parent_id?: number | null } = {}): Promise<'gespeichert' | 'vorgemerkt'> {
  const eintrag: QueueEintrag = { benutzer: z.benutzer?.name, client_id: neueId(), text, rolle, basis: heute(), parent_id: extra.parent_id ?? null };
  try {
    await ausText(eintrag.text, eintrag.rolle, eintrag.basis, eintrag.client_id, 'manuell', eintrag.parent_id);
    return 'gespeichert';
  } catch (err) {
    if (err instanceof NetzFehler) {
      schreibeQueue([...leseQueue(), eintrag]);
      return 'vorgemerkt';
    }
    throw err;
  }
}

/**
 * Mehrere Zeilen auf einmal (POST /api/aufgaben/zeilen): eine Aufgabe je Zeile, Unteraufgaben über die Ebene,
 * alles oder nichts. Nur online (NetzFehler wird weitergereicht); unbekannte Personen legt der Server an.
 */
export async function erfasseZeilen(zeilen: { text: string; ebene: number; rolle: Rolle | null }[]): Promise<Aufgabe[]> {
  const r = await api<{ aufgaben: Aufgabe[]; neue_personen?: string[] }>('POST', '/api/aufgaben/zeilen', { zeilen, basis: heute(), client_id: neueId() });
  for (const a of r.aufgaben) ersetze(a);
  if (r.neue_personen?.length) await laden().catch(() => {});
  return r.aufgaben.map(normalisiere);
}

let laeuft = false;
export async function abarbeiten(): Promise<void> {
  if (laeuft || !z.angemeldet) return;
  const q = leseQueue().filter((x) => !x.benutzer || x.benutzer === z.benutzer?.name);
  if (!q.length) return;
  laeuft = true;
  let uebertragen = 0;
  try {
    while (true) {
      const aktuell = leseQueue().filter((x) => !x.benutzer || x.benutzer === z.benutzer?.name);
      if (!aktuell.length) break;
      const e = aktuell[0];
      try {
        await ausText(e.text, e.rolle, e.basis, e.client_id, 'offline', e.parent_id ?? null);
        uebertragen++;
      } catch (err) {
        if (err instanceof NetzFehler || (err instanceof ApiFehler && err.status === 401)) break;
        melde(`Nicht übertragen: „${e.text}“ (${(err as Error).message})`, 'fehler');
      }
      schreibeQueue(leseQueue().filter((x) => x.client_id !== e.client_id));
    }
  } finally {
    laeuft = false;
  }
  if (uebertragen) melde(`${uebertragen} offline erfasste Aufgabe${uebertragen > 1 ? 'n' : ''} übertragen`);
}

export function warteschlangeEintraege(): QueueEintrag[] {
  return leseQueue();
}

// Wiederholt verbinden, wenn offline, und beim Zurückkehren in die App aktualisieren
if (typeof window !== 'undefined') {
  const auffrischen = () => {
    if (document.visibilityState === 'visible' && z.angemeldet) laden().catch(() => {});
  };
  document.addEventListener('visibilitychange', auffrischen);
  window.addEventListener('online', auffrischen);
  setInterval(() => {
    if (z.offline && z.angemeldet) laden().catch(() => {});
  }, 20000);
}

// ---------- Regeltermine ----------

/** Legt einen Regeltermin an (Titel und/oder Person, Regel). */
export async function legeTerminAn(t: Pick<Termin, 'titel' | 'person_id' | 'regel'>): Promise<Termin | undefined> {
  try {
    const neu = await api<Termin>('POST', '/api/termine', t);
    setze({ termine: [...z.termine, neu] });
    speichereCache();
    return neu;
  } catch (err) {
    melde((err as Error).message, 'fehler');
  }
}

/** Ändert einen Regeltermin (auch Abweichungen je Woche und „von Heute entfernen“). */
export async function aendereTermin(id: number, e: Partial<Pick<Termin, 'titel' | 'person_id' | 'regel' | 'aktiv' | 'ausgeblendet_am'>>): Promise<Termin | undefined> {
  try {
    const neu = await api<Termin>('PATCH', `/api/termine/${id}`, e);
    setze({ termine: z.termine.map((x) => (x.id === id ? neu : x)) });
    speichereCache();
    return neu;
  } catch (err) {
    melde((err as Error).message, 'fehler');
  }
}

export async function loescheTermin(id: number): Promise<boolean> {
  try {
    await api('DELETE', `/api/termine/${id}`);
    setze({ termine: z.termine.filter((x) => x.id !== id) });
    speichereCache();
    return true;
  } catch (err) {
    melde((err as Error).message, 'fehler');
    return false;
  }
}
