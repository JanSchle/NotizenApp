// OpenAPI-Beschreibung der REST-API (3.1). Pfade, Methoden, Anmeldung und Rechte kommen aus
// den tatsächlich registrierten Routen (app.ts); hier steht nur die fachliche Beschreibung.
// Eine Route ohne Beschreibung fällt im Test auf (undokumentierteRouten).
//
// Der MCP-Endpunkt ist JSON-RPC, keine REST-Ressource, und wird hier bewusst nicht genannt.

import { RECHTE } from './tokens.ts';
import { ALLTAG } from './alltag/index.ts';
import { MAX_ABHAENGIGKEITEN, MAX_PERSONEN_JE_AUFGABE, MAX_TIEFE } from '../shared/types.ts';
import { MAX_BAUSTEINE, MAX_DASHBOARDS, MAX_KALENDER_TAGE, MAX_STATISTIK_WOCHEN } from '../shared/dashboard.ts';

export interface RoutenInfo {
  methode: string;
  pfad: string; // mit :param
  zugang: 'offen' | 'einrichtung' | 'voll' | 'admin';
  recht: string; // Recht für API-Tokens oder 'sitzung'
}

type Schema = Record<string, unknown>;
const ref = (name: string): Schema => ({ $ref: `#/components/schemas/${name}` });
const liste = (s: Schema): Schema => ({ type: 'array', items: s });
const json = (s: Schema) => ({ 'application/json': { schema: s } });
const ok = (s: Schema, beschreibung = 'OK') => ({ description: beschreibung, content: json(s) });
const OK_JSON = ok({ type: 'object', properties: { ok: { const: true } } });
const datum = { type: ['string', 'null'], format: 'date', description: 'YYYY-MM-DD' };

export interface Doku {
  summary: string;
  tag: string;
  description?: string;
  parameters?: Schema[];
  body?: Schema;
  antwort: Record<string, unknown>; // erfolgreiche Antwort (Statuscode → Response)
}

const STATUS_PARAM = {
  name: 'status',
  in: 'query',
  schema: { type: 'string', enum: ['aktiv', 'offen', 'wartet', 'erledigt', 'verworfen', 'alle'], default: 'aktiv' },
  description: 'aktiv = offen und wartet',
};

const OBJ: Schema = { type: 'object' };
const ID_PARAM = { name: 'id', in: 'path', required: true, schema: { type: 'integer' } };
const CODE_BODY: Schema = { type: 'object', required: ['code'], properties: { code: { type: 'string' } } };
const verwaltung = (summary: string, extra: Partial<Doku> = {}): Doku => ({
  tag: 'Verwaltung',
  summary,
  description: 'Nur für Admins in einer Sitzung mit frischer Bestätigung (POST /api/admin/bestaetigen, 15 Minuten). Nie mit API-Token.',
  antwort: { 200: ok(OBJ) },
  ...extra,
});
const konto = (summary: string, extra: Partial<Doku> = {}): Doku => ({ tag: 'Konto', summary, antwort: { 200: ok(OBJ) }, ...extra });

const GRUND_DOKU: Record<string, Doku> = {
  'POST /api/link/pruefen': {
    tag: 'Anmeldung',
    summary: 'Einladungs- oder Reset-Link prüfen (Token aus dem Fragment des Links)',
    body: { type: 'object', required: ['token'], properties: { token: { type: 'string' } } },
    antwort: { 200: ok(OBJ) },
  },
  'POST /api/link/einloesen': {
    tag: 'Anmeldung',
    summary: 'Passwort über einen Einmal-Link setzen (widerruft alle API-Zugänge)',
    body: { type: 'object', required: ['token', 'passwort'], properties: { token: { type: 'string' }, passwort: { type: 'string' } } },
    antwort: { 200: ok(OBJ) },
  },
  'GET /api/konto': konto('Eigenes Konto (Anzeigename, E-Mail, Zwei-Faktor, Erinnerungen, Zusammenarbeit)'),
  'PATCH /api/konto': konto('Anzeigename, E-Mail, E-Mail-Erinnerungen oder Zusammenarbeit ändern', {
    description:
      '`empfangen` (true/false): „Aufgaben von Kollegen empfangen“, nur dann ist das Konto im Benutzer-Verzeichnis auffindbar. `zuweisungMail` (true/false): Mail bei neuen Zuweisungen (braucht eine E-Mail-Adresse). Beide standardmäßig aus. Nur in der angemeldeten Oberfläche.',
    body: {
      type: 'object',
      properties: {
        anzeigename: { type: 'string', maxLength: 80 },
        email: { type: 'string' },
        erinnerungMail: { type: 'boolean' },
        empfangen: { type: 'boolean' },
        zuweisungMail: { type: 'boolean' },
      },
    },
  }),
  'GET /api/konto/sitzungen': konto('Angemeldete Geräte'),
  'DELETE /api/konto/sitzungen/{id}': konto('Ein Gerät abmelden', { parameters: [ID_PARAM] }),
  'POST /api/konto/sitzungen/andere-beenden': konto('Alle anderen Geräte abmelden'),
  'GET /api/konto/protokoll': konto('Eigene Sicherheitsereignisse'),
  'POST /api/konto/codes': konto('Neue Wiederherstellungscodes (mit aktuellem Code)', { body: CODE_BODY }),
  'POST /api/konto/totp-wechsel': konto('Zwei-Faktor auf ein neues Gerät umziehen, Schritt 1', { body: CODE_BODY }),
  'POST /api/konto/totp-wechsel/bestaetigen': konto('Zwei-Faktor umziehen, Schritt 2 (Code des neuen Geräts)', { body: CODE_BODY }),
  'GET /api/scans': { tag: 'Notizbuch-Scan', summary: 'Eigene Scans (ohne Foto)', antwort: { 200: ok(liste(OBJ)) } },
  'GET /api/scans/anzahl': {
    tag: 'Notizbuch-Scan',
    summary: 'Anzahl neuer und zu prüfender Scans (für den Leser vor dem Start)',
    description: 'Mit API-Token braucht es das Recht scan.',
    antwort: { 200: ok({ type: 'object', properties: { neu: { type: 'integer' }, pruefen: { type: 'integer' } } }) },
  },
  'POST /api/scans': {
    tag: 'Notizbuch-Scan',
    summary: 'Seitenfoto hochladen (JPEG, PNG oder WebP als Base64 oder data-URL, höchstens 8 MB)',
    body: { type: 'object', required: ['bild'], properties: { bild: { type: 'string' } } },
    antwort: { 201: ok(OBJ) },
  },
  'GET /api/scans/{id}': { tag: 'Notizbuch-Scan', summary: 'Scan mit erkannten Zeilen', parameters: [ID_PARAM], antwort: { 200: ok(OBJ) } },
  'GET /api/scans/{id}/bild': {
    tag: 'Notizbuch-Scan',
    summary: 'Seitenfoto',
    parameters: [ID_PARAM],
    antwort: { 200: { description: 'Bild', content: { 'image/jpeg': {}, 'image/png': {}, 'image/webp': {} } } },
  },
  'POST /api/scans/{id}/abschliessen': { tag: 'Notizbuch-Scan', summary: 'Scan nach der Übernahme abschließen', parameters: [ID_PARAM], antwort: { 200: ok(OBJ) } },
  'POST /api/scans/{id}/neu': { tag: 'Notizbuch-Scan', summary: 'Scan erneut erkennen lassen', parameters: [ID_PARAM], antwort: { 200: ok(OBJ) } },
  'DELETE /api/scans/{id}': { tag: 'Notizbuch-Scan', summary: 'Scan mit Foto löschen', parameters: [ID_PARAM], antwort: { 200: OK_JSON } },
  'GET /api/rollen': { tag: 'Rollen', summary: 'Eigene Rollen (Buchstabe, Name, Farbe, Beziehung)', antwort: { 200: ok(liste(OBJ)) } },
  'PUT /api/rollen': {
    tag: 'Rollen',
    summary: 'Rollen speichern; entfernte Buchstaben brauchen eine Zuordnung in ersatz',
    body: { type: 'object', required: ['rollen'], properties: { rollen: liste(OBJ), ersatz: OBJ } },
    antwort: { 200: ok(liste(OBJ)) },
  },
  'POST /api/admin/bestaetigen': {
    tag: 'Verwaltung',
    summary: 'Verwaltung für 15 Minuten freischalten (TOTP-Code)',
    body: CODE_BODY,
    antwort: { 200: OK_JSON },
  },
  'GET /api/admin/benutzer': verwaltung('Konten auflisten (ohne Inhalte)'),
  'POST /api/admin/benutzer': verwaltung('Konto anlegen und Einladungslink erzeugen', { body: OBJ, antwort: { 201: ok(OBJ) } }),
  'POST /api/admin/benutzer/{id}/link': verwaltung('Neuen Einladungs- oder Reset-Link erzeugen', { parameters: [ID_PARAM], body: OBJ }),
  'POST /api/admin/benutzer/{id}/sperren': verwaltung('Konto sperren (beendet Sitzungen)', { parameters: [ID_PARAM] }),
  'POST /api/admin/benutzer/{id}/entsperren': verwaltung('Konto entsperren', { parameters: [ID_PARAM] }),
  'POST /api/admin/benutzer/{id}/totp-zuruecksetzen': verwaltung('Zwei-Faktor zurücksetzen', { parameters: [ID_PARAM] }),
  'POST /api/admin/benutzer/{id}/sitzungen-beenden': verwaltung('Alle Sitzungen beenden', { parameters: [ID_PARAM] }),
  'POST /api/admin/benutzer/{id}/admin': verwaltung('Admin-Recht geben oder entziehen', { parameters: [ID_PARAM], body: OBJ }),
  'PATCH /api/admin/benutzer/{id}': verwaltung('Anzeigename oder E-Mail ändern', { parameters: [ID_PARAM], body: OBJ }),
  'DELETE /api/admin/benutzer/{id}': verwaltung('Gesperrtes Konto mit allen Inhalten löschen', { parameters: [ID_PARAM], body: OBJ }),
  'GET /api/admin/einstellungen': verwaltung('Globale Einstellungen'),
  'PUT /api/admin/einstellungen': verwaltung('Globale Einstellungen ändern', { body: OBJ }),
  'GET /api/admin/dashboard-vorlagen': verwaltung('Dashboard-Vorlagen (mitgelieferte und freigegebene) und Auswahl für neue Konten'),
  'PUT /api/admin/dashboard-vorlagen': verwaltung('Vorlagen für neue Konten wählen ({ neu: [Vorlagen-Ids] }, Standard wochenstart)', {
    body: { type: 'object', required: ['neu'], properties: { neu: liste({ type: 'string' }) } },
  }),
  'POST /api/admin/dashboard-vorlagen': verwaltung('Eigenes Dashboard als Vorlage freigeben (nur Aufbau, Personen-Ids werden entfernt)', {
    body: { type: 'object', required: ['dashboard'], properties: { dashboard: { type: 'string', description: 'Id des eigenen Dashboards' } } },
    antwort: { 201: ok(OBJ) },
  }),
  'DELETE /api/admin/dashboard-vorlagen/{id}': verwaltung('Freigegebene Vorlage entfernen'),
  'GET /api/admin/mail': verwaltung('SMTP-Konfiguration (ohne Passwort)'),
  'PUT /api/admin/mail': verwaltung('SMTP-Konfiguration ändern', { body: OBJ }),
  'POST /api/admin/mail/test': verwaltung('Test-Mail senden', { body: OBJ }),
  'GET /api/admin/protokoll': verwaltung('Sicherheitsprotokoll aller Konten'),
  'GET /api/status': {
    tag: 'Anmeldung',
    summary: 'Anmeldestatus der Sitzung',
    antwort: { 200: ok(ref('Status')) },
  },
  'POST /api/login': {
    tag: 'Anmeldung',
    summary: 'Anmelden mit Benutzername, Passwort und ggf. TOTP-Code (setzt das Sitzungs-Cookie)',
    description: 'Antwortet mit 401 und `totp: true`, wenn der Code fehlt. Nach 5 Fehlversuchen je Benutzer bzw. IP 429.',
    body: {
      type: 'object',
      required: ['benutzername', 'passwort'],
      properties: { benutzername: { type: 'string' }, passwort: { type: 'string' }, code: { type: 'string', description: '6-stelliger Code oder Wiederherstellungscode xxxx-xxxx-xxxx-xxxx' } },
    },
    antwort: { 200: OK_JSON },
  },
  'POST /api/logout': { tag: 'Anmeldung', summary: 'Abmelden', antwort: { 200: OK_JSON } },
  'POST /api/totp/vorbereiten': {
    tag: 'Anmeldung',
    summary: 'Zwei-Faktor-Anmeldung vorbereiten (neues Geheimnis)',
    antwort: { 200: ok({ type: 'object', properties: { geheimnis: { type: 'string' }, uri: { type: 'string' } } }) },
  },
  'POST /api/totp/aktivieren': {
    tag: 'Anmeldung',
    summary: 'Zwei-Faktor-Anmeldung mit einem Code aktivieren',
    body: { type: 'object', required: ['code'], properties: { code: { type: 'string' } } },
    antwort: { 200: OK_JSON },
  },
  'POST /api/passwort': {
    tag: 'Anmeldung',
    summary: 'Passwort ändern (beendet alle Sitzungen, widerruft alle API-Zugänge)',
    body: { type: 'object', required: ['alt', 'neu'], properties: { alt: { type: 'string' }, neu: { type: 'string', minLength: 12 } } },
    antwort: { 200: OK_JSON },
  },
  'GET /api/tokens': { tag: 'API-Zugänge', summary: 'Eigene API-Zugänge auflisten', antwort: { 200: ok(liste(ref('ApiZugang'))) } },
  'POST /api/tokens': {
    tag: 'API-Zugänge',
    summary: 'API-Zugang anlegen; der Token wird nur in dieser Antwort im Klartext geliefert',
    description: 'Nur aus einer Sitzung mit bestätigter Zwei-Faktor-Anmeldung.',
    body: {
      type: 'object',
      required: ['name', 'rechte'],
      properties: {
        name: { type: 'string', maxLength: 60 },
        rechte: liste({ type: 'string', enum: Object.keys(RECHTE) }),
        ablaufTage: { type: ['integer', 'null'], minimum: 1, maximum: 366, description: 'null = unbegrenzt' },
      },
    },
    antwort: { 201: ok({ type: 'object', properties: { token: { type: 'string', pattern: '^aufg_' }, eintrag: ref('ApiZugang') } }, 'Angelegt') },
  },
  'DELETE /api/tokens/{id}': { tag: 'API-Zugänge', summary: 'API-Zugang widerrufen (wirkt sofort)', antwort: { 200: ok(ref('ApiZugang')) } },
  'GET /api/zugang': { tag: 'API-Zugänge', summary: 'Wer bin ich: Benutzer, Art der Anmeldung, Rechte des Tokens', antwort: { 200: ok(ref('Zugang')) } },
  'GET /api/openapi.json': { tag: 'API-Zugänge', summary: 'Diese Beschreibung', antwort: { 200: ok({ type: 'object' }) } },
  'GET /api/doku': { tag: 'Konto', summary: 'Liste der Dokumentation (nur Sitzung; README und Konzept nur für Admins)', antwort: { 200: ok({ type: 'array' }) } },
  'GET /api/prompts': { tag: 'Konto', summary: 'Eigene Prompts für Copilot (sonst die Vorlagen), nur Sitzung', antwort: { 200: ok({ type: 'array' }) } },
  'PUT /api/prompts': { tag: 'Konto', summary: 'Eigene Prompts speichern ({ prompts: [...] }, höchstens 20)', antwort: { 200: ok({ type: 'array' }), 400: { description: 'ungültig' } } },
  'DELETE /api/prompts': { tag: 'Konto', summary: 'Alle Prompts auf die Vorlagen zurücksetzen', antwort: { 200: ok({ type: 'array' }) } },
  'GET /api/einrichtung/paket': { tag: 'Konto', summary: 'Einrichtungspaket für Claude Code (Plugin als Zip, nur Sitzung)', antwort: { 200: { description: 'Zip', content: { 'application/zip': { schema: { type: 'string', format: 'binary' } } } } } },
  'GET /api/doku/{id}': { tag: 'Konto', summary: 'Ein Dokument als Markdown mit Verweisen auf andere Dokumente', antwort: { 200: ok({ type: 'object' }), 404: { description: 'unbekannt oder nicht freigegeben' } } },

  'GET /api/daten': {
    tag: 'Aufgaben',
    summary: 'Aktive Aufgaben, in den letzten 21 Tagen Erledigtes und alle Personen',
    antwort: {
      200: ok({
        type: 'object',
        properties: {
          aufgaben: liste(ref('Aufgabe')),
          personen: liste(ref('Person')),
          dashboards: liste(ref('Dashboard')),
          zuweisungen: { ...liste(ref('EingehendeZuweisung')), description: 'offene Zuweisungen von Kollegen (zum Annehmen oder Ablehnen)' },
          stand: { type: 'string', format: 'date-time' },
        },
      }),
    },
  },
  'GET /api/benutzer-verzeichnis': {
    tag: 'Zuweisungen',
    summary: 'Kollegen zum Verknüpfen suchen (nur wer „Aufgaben von Kollegen empfangen“ eingeschaltet hat)',
    description:
      'Sucht im Anzeigenamen (bzw. Benutzernamen, wenn der Anzeigename leer ist). Mindestens 2 Zeichen, höchstens 10 Treffer. Gesperrte Konten und das eigene erscheinen nie.',
    parameters: [{ name: 'suche', in: 'query', required: true, schema: { type: 'string', minLength: 2, maxLength: 80 } }],
    antwort: { 200: ok(liste({ type: 'object', properties: { id: { type: 'integer' }, anzeigename: { type: 'string' } } })), 400: { description: 'weniger als 2 Zeichen' } },
  },
  'GET /api/zuweisungen': {
    tag: 'Zuweisungen',
    summary: 'Eigene Zuweisungen: offene eingehende, angenommene eingehende und ausgehende',
    antwort: {
      200: ok({
        type: 'object',
        properties: {
          eingehend: liste(ref('EingehendeZuweisung')),
          angenommen: liste({
            type: 'object',
            properties: { id: { type: 'integer' }, status: { type: 'string' }, von_name: { type: 'string' }, aufgabe_id: { type: 'integer', description: 'eigene Aufgabe' } },
          }),
          ausgehend: liste({
            type: 'object',
            properties: {
              id: { type: 'integer' },
              status: { type: 'string', enum: ['offen', 'angenommen', 'abgelehnt', 'erledigt', 'verworfen'] },
              aufgabe_id: { type: ['integer', 'null'], description: 'eigene (delegierte) Aufgabe' },
              an_name: { type: 'string' },
              grund: { type: 'string', description: 'Grund einer Ablehnung' },
              unteraufgaben: { type: 'object', properties: { erledigt: { type: 'integer' }, gesamt: { type: 'integer' } }, description: 'nur Zahlen, keine Titel' },
              created_at: { type: 'string', format: 'date-time' },
              updated_at: { type: 'string', format: 'date-time' },
            },
          }),
        },
      }),
    },
  },
  'POST /api/zuweisungen/{id}/annehmen': {
    tag: 'Zuweisungen',
    summary: 'Offene Zuweisung annehmen: wird zur eigenen Aufgabe',
    description:
      'Ohne `rolle` gilt der Vorschlag: Rolle aus der Beziehung der mit dem Absender verknüpften Person, sonst die erste eigene Rolle. Diese Person wird Hauptperson. Fremde Ids: 404, nicht mehr offen: 409, vertraulich ohne Recht „vertraulich“: 403.',
    parameters: [ID_PARAM],
    body: { type: 'object', properties: { rolle: { type: 'string', pattern: '^[A-Z]$' } } },
    antwort: { 200: ok(ref('Aufgabe')) },
  },
  'POST /api/zuweisungen/{id}/ablehnen': {
    tag: 'Zuweisungen',
    summary: 'Offene Zuweisung ablehnen (Grund optional): beim Absender wird die Delegation aufgehoben',
    parameters: [ID_PARAM],
    body: { type: 'object', properties: { grund: { type: 'string', maxLength: 500 } } },
    antwort: { 200: OK_JSON },
  },
  'GET /api/dashboards': {
    tag: 'Dashboards',
    summary: 'Eigene Dashboards (nur Filter und Layout, keine Aufgabeninhalte)',
    antwort: { 200: ok(liste(ref('Dashboard'))) },
  },
  'PUT /api/dashboards': {
    tag: 'Dashboards',
    summary: `Alle Dashboards ersetzen ({ dashboards: [...] }, höchstens ${MAX_DASHBOARDS} mit je ${MAX_BAUSTEINE} Bausteinen, höchstens eines mit start)`,
    body: { type: 'object', required: ['dashboards'], properties: { dashboards: liste(ref('Dashboard')) } },
    antwort: { 200: ok(liste(ref('Dashboard'))) },
  },
  'GET /api/dashboard-vorlagen': {
    tag: 'Dashboards',
    summary: 'Vorlagen für „Aus Vorlage“: mitgelieferte und vom Admin freigegebene',
    antwort: { 200: ok(liste(OBJ)) },
  },
  'GET /api/statistik': {
    tag: 'Dashboards',
    summary: 'Erledigt und neu je Woche über alle Aufgaben (nur Zahlen, keine Titel)',
    description:
      'Rechnet über alle Aufgaben, auch über die 21 Tage von /api/daten hinaus. „erledigt“ zählt nach dem Erledigt-Datum, „neu“ nach dem Anlagedatum. Die laufende Woche steht zuletzt.',
    parameters: [
      { name: 'wochen', in: 'query', schema: { type: 'integer', minimum: 1, maximum: MAX_STATISTIK_WOCHEN, default: 8 } },
      { name: 'filter', in: 'query', schema: { type: 'string' }, description: 'Aufgabenfilter als JSON (wie in den Bausteinen)' },
      { name: 'nach', in: 'query', schema: { type: 'string', enum: ['rolle', 'person', 'status', 'prio', 'tag'] }, description: 'zusätzlich je Gruppe' },
    ],
    antwort: {
      200: ok({
        type: 'object',
        properties: {
          wochen: liste({
            type: 'object',
            properties: {
              start: { type: 'string', format: 'date', description: 'Montag' },
              kw: { type: 'integer' },
              erledigt: { type: 'integer' },
              neu: { type: 'integer' },
              gruppen: liste({ type: 'object', properties: { schluessel: { type: 'string' }, label: { type: 'string' }, erledigt: { type: 'integer' }, neu: { type: 'integer' } } }),
            },
          }),
          nach: { type: ['string', 'null'] },
        },
      }),
    },
  },
  'GET /api/kalender': {
    tag: 'Dashboards',
    summary: `Kalendereinträge im Zeitraum (höchstens ${MAX_KALENDER_TAGE} Tage): fällig, nachhaken, termin`,
    parameters: [
      { name: 'von', in: 'query', required: true, schema: { type: 'string', format: 'date' } },
      { name: 'bis', in: 'query', required: true, schema: { type: 'string', format: 'date' } },
    ],
    antwort: {
      200: ok(
        liste({
          type: 'object',
          properties: { datum: { type: 'string', format: 'date' }, art: { type: 'string', enum: ['faellig', 'nachhaken', 'termin'] }, aufgabe: ref('Aufgabe') },
        }),
      ),
    },
  },
  'GET /api/aufgaben': {
    tag: 'Aufgaben',
    summary: 'Aufgaben nach Status',
    parameters: [STATUS_PARAM, { name: 'seit', in: 'query', schema: { type: 'string', format: 'date-time' }, description: 'nur seit diesem Zeitpunkt geändert oder erstellt' }],
    antwort: { 200: ok(liste(ref('Aufgabe'))) },
  },
  'POST /api/aufgaben': {
    tag: 'Aufgaben',
    summary: 'Aufgabe anlegen',
    description:
      'Mit API-Token ist die Quelle immer `api`. Eine wiederholte `client_id` liefert die vorhandene Aufgabe (Idempotenz). `rolle` ist Pflicht, außer bei einer Unteraufgabe (`parent_id`): Sie übernimmt Rolle und Vertraulichkeit der Eltern-Aufgabe. Unbekannte oder fremde Ids in `personen`, `parent_id` oder `haengt_von`, Zyklen und zu tiefe Verschachtelung ergeben 400 mit deutscher Meldung.',
    body: { allOf: [ref('AufgabeEingabe'), { required: ['titel'], properties: { client_id: { type: 'string', pattern: '^[\\w-]{8,64}$' } } }] },
    antwort: { 201: ok(ref('Aufgabe'), 'Angelegt') },
  },
  'GET /api/aufgaben/{id}': { tag: 'Aufgaben', summary: 'Eine Aufgabe', antwort: { 200: ok(ref('Aufgabe')) } },
  'PATCH /api/aufgaben/{id}': {
    tag: 'Aufgaben',
    summary: 'Aufgabe ändern (nur angegebene Felder)',
    description:
      'Delegation und Status bleiben stimmig: `wartet_auf_id` setzt den Status auf `wartet`, `null` holt die Aufgabe zurück. Ohne `nachhaken` und ohne bisheriges Nachhak-Datum gilt beim Delegieren die übliche Frist der Person (`nachhak_tage`, Standard 3 Werktage). `personen` und `haengt_von` ersetzen die Liste; nur `person_id` ersetzt die Hauptperson, weitere Personen bleiben. Fremde Ids, Zyklen und zu tiefe Verschachtelung ergeben 400. Wird eine Aufgabe erledigt oder verworfen, bekommen dadurch frei gewordene Aufgaben den Verlaufseintrag „Voraussetzung erledigt“. Änderungen per API-Token werden im Verlauf protokolliert.\n\nZuweisen: `{ "wartet_auf_id": <Person>, "zuweisen": true }` legt die Aufgabe zusätzlich in der App des mit der Person verknüpften Kollegen zum Annehmen bereit (409, wenn die Person nicht verknüpft ist oder der Kollege keine Zuweisungen empfängt; 429 über 50 Zuweisungen pro Stunde oder 200 offene beim Kollegen). Delegation aufheben, an jemand anderen delegieren, Verwerfen oder Löschen zieht die Zuweisung zurück. Titel, Notiz und Fälligkeit kommen beim Kollegen an.',
    body: ref('AufgabeEingabe'),
    antwort: { 200: ok(ref('Aufgabe')) },
  },
  'DELETE /api/aufgaben/{id}': { tag: 'Aufgaben', summary: 'Aufgabe löschen', antwort: { 200: OK_JSON } },
  'GET /api/aufgaben/{id}/verlauf': { tag: 'Verlauf', summary: 'Verlauf einer Aufgabe, neueste zuerst', antwort: { 200: ok(liste(ref('Eintrag'))) } },
  'POST /api/aufgaben/{id}/verlauf': {
    tag: 'Verlauf',
    summary: 'Eintrag an den Verlauf hängen',
    body: { type: 'object', required: ['text'], properties: { text: { type: 'string', maxLength: 20000 } } },
    antwort: { 201: ok(ref('Eintrag'), 'Angelegt') },
  },
  'DELETE /api/verlauf/{id}': { tag: 'Verlauf', summary: 'Verlaufseintrag löschen', antwort: { 200: OK_JSON } },

  'GET /api/personen': { tag: 'Personen', summary: 'Alle Personen', antwort: { 200: ok(liste(ref('Person'))) } },
  'POST /api/personen': {
    tag: 'Personen',
    summary: 'Person anlegen',
    body: { allOf: [ref('PersonEingabe'), { required: ['name'] }] },
    antwort: { 201: ok(ref('Person'), 'Angelegt') },
  },
  'PATCH /api/personen/{id}': { tag: 'Personen', summary: 'Person ändern', body: ref('PersonEingabe'), antwort: { 200: ok(ref('Person')) } },

  'GET /api/einstellungen/{key}': {
    tag: 'Einstellungen',
    summary: 'Wochenziel, Tagesabschluss oder Wochenrückblick lesen',
    antwort: { 200: ok(ref('Einstellung')) },
  },
  'PUT /api/einstellungen/{key}': {
    tag: 'Einstellungen',
    summary: 'Einstellung setzen (null löscht)',
    body: { type: 'object', required: ['value'], properties: { value: { type: ['string', 'null'], maxLength: 2000 } } },
    antwort: { 200: ok(ref('Einstellung')) },
  },

  'GET /api/sicherung': {
    tag: 'Sicherung',
    summary: 'Verschlüsselte Sicherung aller eigenen Daten herunterladen',
    description:
      'Aufgaben, Verlauf, Personen und Einstellungen, verschlüsselt mit dem Datenschlüssel des Benutzers (AES-256-GCM, gebunden an Benutzer und Zeitpunkt). Nur über diesen Server wieder lesbar und nur für denselben Benutzer einspielbar.',
    antwort: { 200: ok(ref('Sicherung'), 'Sicherungsdatei') },
  },
  'GET /api/sicherung/status': {
    tag: 'Sicherung',
    summary: 'Zeitpunkt und Auslöser der letzten heruntergeladenen Sicherung',
    antwort: { 200: ok({ type: 'object', properties: { zeit: { type: ['string', 'null'], format: 'date-time' }, durch: { type: ['string', 'null'] } } }) },
  },
  'POST /api/sicherung/pruefen': {
    tag: 'Sicherung',
    summary: 'Sicherung prüfen, ohne etwas zu ändern (Anzahl in der Sicherung und aktuell)',
    body: ref('Sicherung'),
    antwort: { 200: ok(ref('Pruefung')) },
  },
  'POST /api/sicherung/einspielen': {
    tag: 'Sicherung',
    summary: 'Sicherung einspielen: ersetzt ALLE eigenen Daten',
    description: 'Mit API-Token zusätzlich die Rechte `schreiben` und `vertraulich` nötig. Bis 50 MB; hinter einem Reverse Proxy gilt zusätzlich dessen Grenze (z. B. `client_max_body_size`).',
    body: {
      type: 'object',
      required: ['sicherung', 'bestaetigung'],
      properties: { sicherung: ref('Sicherung'), bestaetigung: { const: 'ALLES ERSETZEN' } },
    },
    antwort: { 200: ok(ref('Pruefung'), 'Eingespielt; aktuell = Stand vor dem Einspielen') },
  },

  'GET /api/export/csv': {
    tag: 'Export',
    summary: 'CSV für Excel (Semikolon, UTF-8 mit BOM, Schutz gegen Formel-Injection)',
    parameters: [{ name: 'alle', in: 'query', schema: { type: 'string', enum: ['1'] }, description: '1 = auch Erledigtes' }],
    antwort: { 200: { description: 'CSV', content: { 'text/csv': { schema: { type: 'string' } } } } },
  },
  'GET /api/export/markdown': {
    tag: 'Export',
    summary: 'Offene Aufgaben als Markdown je Rolle',
    antwort: { 200: { description: 'Markdown', content: { 'text/markdown': { schema: { type: 'string' } } } } },
  },
  'GET /api/export/json': {
    tag: 'Export',
    summary: 'Vollständige Sicherung als JSON (alle Aufgaben mit Verlauf, Personen)',
    antwort: { 200: { description: 'JSON', content: { 'application/json': { schema: { type: 'object' } } } } },
  },
  'GET /api/agenda/{id}': {
    tag: 'Export',
    summary: 'Agenda für ein 1:1 oder den Jour fixe mit einer Person (ID der Person) als Markdown',
    antwort: { 200: { description: 'Markdown', content: { 'text/markdown': { schema: { type: 'string' } } } } },
  },
};

// Routen der Alltagsmodule beschreiben sich selbst (AlltagModul.doku)
const DOKU: Record<string, Doku> = Object.assign({}, GRUND_DOKU, ...ALLTAG.map((m) => m.doku ?? {}));

const PARAM_BESCHREIBUNG: Record<string, Schema> = {
  id: { type: 'integer', minimum: 1 },
  key: { type: 'string', pattern: '^(wochenziel:\\d{4}-W\\d{2}:[KPCSX]|tagesabschluss:\\d{4}-\\d{2}-\\d{2}|wochenrueckblick:\\d{4}-W\\d{2})$' },
};

const SCHEMAS: Record<string, Schema> = {
  Fehler: { type: 'object', properties: { fehler: { type: 'string' } }, required: ['fehler'] },
  Status: {
    type: 'object',
    properties: {
      eingerichtet: { type: 'boolean' },
      angemeldet: { type: 'boolean' },
      totpEinrichten: { type: 'boolean' },
      totpPflicht: { type: 'boolean' },
      benutzer: { type: ['object', 'null'], properties: { name: { type: 'string' }, admin: { type: 'boolean' }, totp: { type: 'boolean' } } },
    },
  },
  Zugang: {
    type: 'object',
    properties: {
      benutzer: { type: 'string' },
      art: { type: 'string', enum: ['sitzung', 'token'] },
      token: { type: ['object', 'null'], properties: { name: { type: 'string' }, rechte: liste({ type: 'string' }) } },
    },
  },
  ApiZugang: {
    type: 'object',
    properties: {
      id: { type: 'integer' },
      name: { type: 'string' },
      kennung: { type: 'string', description: 'Anfang des Tokens zum Wiedererkennen' },
      rechte: liste({ type: 'string', enum: Object.keys(RECHTE) }),
      created_at: { type: 'string', format: 'date-time' },
      last_used_at: { type: ['string', 'null'], format: 'date-time' },
      expires_at: { type: ['string', 'null'], format: 'date-time' },
      revoked_at: { type: ['string', 'null'], format: 'date-time' },
    },
  },
  Aufgabe: {
    type: 'object',
    properties: {
      id: { type: 'integer' },
      titel: { type: 'string' },
      notiz: { type: 'string' },
      rolle: { type: 'string', enum: ['K', 'P', 'C', 'S', 'X'], description: 'K Kaufmännisch, P Personal, C Chef, S Security, X Privat' },
      art: { type: 'string', enum: ['aufgabe', 'thema'], description: 'thema = Gesprächsthema für die Agenda mit person_id' },
      status: { type: 'string', enum: ['offen', 'wartet', 'erledigt', 'verworfen'] },
      prio: { type: 'integer', enum: [0, 1, 2] },
      faellig: datum,
      person_id: { type: ['integer', 'null'], description: 'Hauptperson = personen[0] (bei Themen die erste Agenda-Person)' },
      personen: { ...liste({ type: 'integer' }), description: 'Alle betroffenen Personen in Reihenfolge; Themen stehen auf der Agenda jeder dieser Personen' },
      wartet_auf_id: { type: ['integer', 'null'], description: 'delegiert an (immer genau eine Person)' },
      parent_id: { type: ['integer', 'null'], description: 'Unteraufgabe von (Eltern-Aufgabe)' },
      haengt_von: { ...liste({ type: 'integer' }), description: 'Voraussetzungen: blockiert, solange eine davon offen ist oder wartet' },
      nachhaken: datum,
      delegiert_at: { type: ['string', 'null'], format: 'date-time' },
      termin: { type: 'string' },
      termin_datum: datum,
      vertraulich: { type: 'boolean' },
      fokus: { ...datum, description: 'Tag, für den die Aufgabe Top 3 ist' },
      tags: liste({ type: 'string' }),
      quelle: { type: 'string', enum: ['manuell', 'scan', 'offline', 'api', 'mcp'] },
      created_at: { type: 'string', format: 'date-time' },
      updated_at: { type: 'string', format: 'date-time' },
      erledigt_at: { type: ['string', 'null'], format: 'date-time' },
      verdeckt: { type: 'boolean', description: 'nur mit API-Token ohne Recht „vertraulich“: Titel „Vertraulich“, Inhalte leer' },
      zuweisung: {
        type: 'object',
        description: 'nur bei Zuweisungen: an_name = in der App dieses Kollegen (mit status, grund nach Ablehnung, unteraufgaben als Zahlen), von_name = von diesem Kollegen erhalten',
        properties: {
          id: { type: 'integer' },
          status: { type: 'string', enum: ['offen', 'angenommen', 'abgelehnt', 'zurueckgezogen', 'erledigt', 'verworfen'] },
          an_name: { type: 'string' },
          von_name: { type: 'string' },
          grund: { type: 'string' },
          unteraufgaben: { type: 'object', properties: { erledigt: { type: 'integer' }, gesamt: { type: 'integer' } } },
        },
      },
    },
  },
  EingehendeZuweisung: {
    type: 'object',
    properties: {
      id: { type: 'integer' },
      status: { type: 'string', const: 'offen' },
      von_name: { type: 'string' },
      titel: { type: 'string' },
      notiz: { type: 'string' },
      faellig: datum,
      vertraulich: { type: 'boolean' },
      verdeckt: { type: 'boolean', description: 'API-Token ohne Recht „vertraulich“: Titel und Notiz verdeckt' },
      created_at: { type: 'string', format: 'date-time' },
      vorschlag: { type: 'object', properties: { rolle: { type: 'string' }, person_id: { type: ['integer', 'null'] } }, description: 'Vorbelegung beim Annehmen' },
    },
  },
  AufgabeEingabe: {
    type: 'object',
    properties: {
      titel: { type: 'string', maxLength: 500 },
      notiz: { type: 'string', maxLength: 20000 },
      rolle: { type: 'string', enum: ['K', 'P', 'C', 'S', 'X'] },
      art: { type: 'string', enum: ['aufgabe', 'thema'] },
      status: { type: 'string', enum: ['offen', 'wartet', 'erledigt', 'verworfen'] },
      prio: { type: 'integer', enum: [0, 1, 2] },
      faellig: datum,
      personen: {
        type: ['array', 'null'],
        maxItems: MAX_PERSONEN_JE_AUFGABE,
        items: { type: 'integer' },
        description: 'ersetzt die Liste vollständig (null oder [] leert); hat Vorrang vor person_id',
      },
      person_id: { type: ['integer', 'null'], description: 'ohne personen: ersetzt nur die Hauptperson, weitere Personen bleiben; null entfernt sie' },
      wartet_auf_id: { type: ['integer', 'null'] },
      parent_id: { type: ['integer', 'null'], description: `Eltern-Aufgabe; höchstens ${MAX_TIEFE} Ebenen, keine Zyklen. Neue Unteraufgaben übernehmen ohne eigene Angabe rolle und vertraulich` },
      haengt_von: {
        type: ['array', 'null'],
        maxItems: MAX_ABHAENGIGKEITEN,
        items: { type: 'integer' },
        description: 'ersetzt die Liste der Voraussetzungen (null oder [] leert); Zyklen werden abgelehnt',
      },
      nachhaken: datum,
      termin: { type: 'string', maxLength: 200 },
      termin_datum: datum,
      vertraulich: { type: 'boolean' },
      fokus: datum,
      tags: { type: 'array', maxItems: 20, items: { type: 'string', maxLength: 50 } },
      quelle: { type: 'string', enum: ['manuell', 'scan', 'offline', 'api', 'mcp', 'zuweisung'], description: 'mit API-Token ignoriert' },
      zuweisen: { type: 'boolean', description: 'true (mit wartet_auf_id): in der App des verknüpften Kollegen zuweisen; false: eine bestehende Zuweisung zurückziehen, die Delegation bleibt' },
    },
  },
  Eintrag: {
    type: 'object',
    properties: {
      id: { type: 'integer' },
      task_id: { type: 'integer' },
      text: { type: 'string' },
      quelle: { type: 'string' },
      created_at: { type: 'string', format: 'date-time' },
    },
  },
  Person: {
    type: 'object',
    properties: {
      id: { type: 'integer' },
      name: { type: 'string' },
      kuerzel: { type: 'string' },
      bereich: { type: 'string' },
      beziehung: { type: 'string', enum: ['mitarbeiter', 'chef', 'kollege', 'kunde', 'privat', 'sonstige'] },
      aktiv: { type: 'boolean' },
      benutzer_id: { type: ['integer', 'null'], description: 'verknüpfter App-Benutzer (Kollege mit eigenem Konto)' },
      benutzer_name: { type: ['string', 'null'], description: 'Anzeigename des verknüpften App-Benutzers' },
      zuweisbar: { type: 'boolean', description: 'der verknüpfte App-Benutzer empfängt zurzeit Zuweisungen' },
      nachhak_tage: { type: ['integer', 'null'], description: 'übliche Nachhakfrist in Werktagen (1–60); null = Standard der App (3 Werktage)' },
    },
  },
  PersonEingabe: {
    type: 'object',
    properties: {
      name: { type: 'string', maxLength: 100 },
      kuerzel: { type: 'string', maxLength: 100 },
      bereich: { type: 'string', maxLength: 100 },
      beziehung: { type: 'string', enum: ['mitarbeiter', 'chef', 'kollege', 'kunde', 'privat', 'sonstige'] },
      aktiv: { type: 'boolean' },
      benutzer_id: {
        type: ['integer', 'null'],
        description: 'mit einem App-Benutzer aus GET /api/benutzer-verzeichnis verknüpfen (404, wenn er nicht auffindbar ist); null löst die Verknüpfung',
      },
      nachhak_tage: {
        type: ['integer', 'null'],
        minimum: 1,
        maximum: 60,
        description: 'übliche Nachhakfrist in Werktagen: beim Delegieren ohne Nachhak-Datum gilt heute + so viele Werktage; null = Standard (3)',
      },
    },
  },
  Baustein: {
    type: 'object',
    required: ['id', 'art', 'titel', 'groesse'],
    properties: {
      id: { type: 'string', pattern: '^[A-Za-z0-9][A-Za-z0-9_-]{0,39}$' },
      art: { type: 'string', enum: ['kennzahl', 'balken', 'verlauf', 'anteil', 'liste', 'kanban', 'kalender'] },
      titel: { type: 'string', maxLength: 80 },
      filter: { type: 'object', description: 'Aufgabenfilter: rollen, personen, status, arten, prio, tags, faellig, erledigtTage, nurBlockiert, nurDelegiert, unteraufgaben, suche' },
      groesse: { type: 'string', enum: ['viertel', 'halb', 'voll'] },
      optionen: {
        type: 'object',
        description:
          'kennzahl: schwelle; balken: nach; verlauf: messgroesse (erledigt|neu), wochen (8|12|26), darstellung (linie|flaeche); anteil: vergleich (delegiert|ueberfaellig|blockiert|art) oder nach; liste: sortierung (faellig|prio|neu|erledigt), max (1–50); kanban: spaltenNach (fluss|rolle|person|prio); kalender: tage (7|14)',
      },
    },
  },
  Dashboard: {
    type: 'object',
    required: ['id', 'name'],
    properties: {
      id: { type: 'string', pattern: '^[A-Za-z0-9][A-Za-z0-9_-]{0,39}$' },
      name: { type: 'string', maxLength: 60 },
      start: { type: 'boolean', description: 'Startseite der App (höchstens ein Dashboard)' },
      bausteine: { ...liste(ref('Baustein')), maxItems: MAX_BAUSTEINE },
    },
  },
  Einstellung: { type: 'object', properties: { key: { type: 'string' }, value: { type: ['string', 'null'] } } },
  Anzahl: {
    type: 'object',
    properties: { aufgaben: { type: 'integer' }, eintraege: { type: 'integer' }, personen: { type: 'integer' }, einstellungen: { type: 'integer' } },
  },
  Sicherung: {
    type: 'object',
    required: ['format', 'version', 'schema', 'erstellt', 'benutzer', 'daten'],
    properties: {
      format: { const: 'aufgaben-sicherung' },
      version: { const: 1 },
      schema: { type: 'integer', description: 'Datenbank-Migration beim Erstellen' },
      erstellt: { type: 'string', format: 'date-time' },
      benutzer: { type: 'string' },
      anzahl: ref('Anzahl'),
      daten: { type: 'string', pattern: '^v1:', description: 'AES-256-GCM, base64(iv | tag | chiffrat)' },
    },
  },
  Pruefung: {
    type: 'object',
    properties: { benutzer: { type: 'string' }, erstellt: { type: 'string', format: 'date-time' }, anzahl: ref('Anzahl'), aktuell: ref('Anzahl') },
  },
};

const openapiPfad = (pfad: string) => pfad.replace(/:(\w+)/g, '{$1}');
const schluessel = (r: RoutenInfo) => `${r.methode} ${openapiPfad(r.pfad)}`;

/** Für den Test: registrierte Routen ohne Beschreibung. */
export function undokumentierteRouten(routen: RoutenInfo[]): string[] {
  return routen.map(schluessel).filter((s) => !DOKU[s]);
}

const fehlerAntwort = (beschreibung: string) => ({ description: beschreibung, content: json(ref('Fehler')) });

export function openapiDokument(routen: RoutenInfo[], version: string): Record<string, unknown> {
  const paths: Record<string, Record<string, unknown>> = {};
  for (const r of routen) {
    const d = DOKU[schluessel(r)];
    if (!d) continue;
    const pfad = openapiPfad(r.pfad);
    const namen = [...pfad.matchAll(/\{(\w+)\}/g)].map((m) => m[1]);
    const mitToken = r.recht !== 'sitzung';
    const security = r.zugang === 'offen' ? [] : mitToken ? [{ bearer: [] }, { sitzung: [] }] : [{ sitzung: [] }];
    const antworten: Record<string, unknown> = { ...d.antwort };
    if (r.zugang !== 'offen') {
      antworten[401] = fehlerAntwort('Nicht angemeldet bzw. API-Token ungültig, abgelaufen oder widerrufen');
      antworten[403] = fehlerAntwort(mitToken ? 'Recht fehlt, vertrauliche Aufgabe oder Zwei-Faktor-Anmeldung fehlt' : 'Mit API-Token nicht möglich');
      antworten[429] = fehlerAntwort('Zu viele Fehlversuche bzw. Anfragen');
    }
    if (d.body) antworten[400] = fehlerAntwort('Ungültige Eingabe');
    if (namen.length) antworten[404] = fehlerAntwort('Nicht gefunden (auch: gehört einem anderen Benutzer)');
    paths[pfad] ??= {};
    paths[pfad][r.methode.toLowerCase()] = {
      tags: [d.tag],
      summary: d.summary,
      ...(d.description ? { description: d.description } : {}),
      operationId: `${r.methode.toLowerCase()}${pfad.replace(/[^a-zA-Z0-9]+(.)?/g, (_, c: string | undefined) => (c ? c.toUpperCase() : ''))}`,
      security,
      ...(mitToken ? { 'x-recht': r.recht } : { 'x-nur-sitzung': true }),
      parameters: [
        ...namen.map((n) => ({ name: n, in: 'path', required: true, schema: PARAM_BESCHREIBUNG[n] ?? { type: 'string' } })),
        ...(d.parameters ?? []),
      ],
      ...(d.body ? { requestBody: { required: true, content: json(d.body) } } : {}),
      responses: antworten,
    };
  }

  return {
    openapi: '3.1.0',
    info: {
      title: 'Aufgaben · Notizen, Delegation, Termine',
      version,
      description: [
        'REST-API der persönlichen Aufgabenverwaltung. Alle Inhalte gehören genau einem Benutzer; fremde IDs liefern 404.',
        '',
        '**Anmeldung**',
        '- `bearer`: persönlicher API-Token (Einstellungen → API-Zugänge), `Authorization: Bearer aufg_…`. Opaker 256-Bit-Zufallswert, kein JWT. Mit diesem Header wird das Cookie nie ausgewertet; ein CSRF-Header ist nicht nötig.',
        '- `sitzung`: Cookie der Oberfläche. Ändernde Anfragen brauchen zusätzlich den Header `X-Aufgaben: 1` und dürfen nur vom eigenen Ursprung kommen.',
        '',
        `**Rechte** (Feld \`x-recht\` je Operation): ${Object.entries(RECHTE)
          .map(([r, b]) => `\`${r}\` ${b}`)
          .join('; ')}. Operationen mit \`x-nur-sitzung\` sind mit API-Token gesperrt.`,
        '',
        'Ohne Recht `vertraulich` liefert die API vertrauliche Aufgaben verdeckt (`verdeckt: true`) und lehnt Änderungen, Verlauf und Löschen daran mit 403 ab.',
        '',
        '**Grenzen:** 120 Anfragen pro Minute je Token. Ungültige Tokens zählen für die Login-Bremse (429 nach 5 Fehlversuchen je IP).',
        '',
        '**Transport:** HTTPS (TLS 1.3, Post-Quanten-Schlüsselaustausch ML-KEM, sobald der Reverse Proxy ihn beherrscht) oder für Betreiber über einen SSH-Tunnel.',
      ].join('\n'),
    },
    servers: [{ url: '/', description: 'dieser Server' }],
    tags: ['Anmeldung', 'API-Zugänge', 'Aufgaben', 'Verlauf', 'Personen', 'Zuweisungen', 'Dashboards', 'Einstellungen', 'Sicherung', 'Export'].map((name) => ({ name })),
    paths,
    components: {
      securitySchemes: {
        bearer: { type: 'http', scheme: 'bearer', bearerFormat: 'aufg_<256 Bit base64url>', description: 'Persönlicher API-Token' },
        sitzung: { type: 'apiKey', in: 'cookie', name: '__Host-sid', description: 'Sitzungs-Cookie der Oberfläche (lokal ohne HTTPS: sid)' },
      },
      schemas: SCHEMAS,
    },
  };
}
