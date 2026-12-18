// Notizbuch-Scan: Seiten fotografieren und hochladen, Status verfolgen, Vorschläge des Lesers prüfen
// und übernehmen. Übernommen wird über die normalen Aufgaben-Funktionen (Quelle "scan").

import { useEffect, useMemo, useState } from 'react';
import type { Aufgabe, AufgabeEingabe } from '../../shared/types.ts';
import { findePerson } from '../../shared/parse.ts';
import { heute } from '../../shared/dates.ts';
import { nachhakDatum } from '../../shared/nachhakfrist.ts';
import { aehnlichText, findeAehnliche } from '../../shared/dubletten.ts';
import { pruefeParent } from '../../shared/struktur.ts';
import { useFunktion } from './funktionen.tsx';
import { aendere, api, erstelle, erstellePerson, laden, melde, neuerEintrag, useZustand, zustand } from './store.ts';
import { navigiere } from './navigation.ts';
import { Abschnitt, Icon, Leer, RollenBadge, rolleKurz, rollenCodes } from './ui.tsx';

// ---------- Typen (wie server/scans.ts) ----------

type Art = 'neu' | 'erledigt' | 'nachtrag' | 'delegiert' | 'frage' | 'notiz';

interface Zeile {
  roh: string;
  abschnitt: string | null;
  markierung: string;
  farbe: string;
  art: Art;
  aufgabe_id: number | null;
  felder: { titel: string | null; rolle: string | null; person: string | null; wartet_auf: string | null; faellig: string | null; prio: number; tags: string[] };
  unterpunkte: string[];
  sicherheit: number;
  hinweis: string | null;
}

interface Ergebnis {
  kopf: { datum: string | null; termin: string | null; rolle: string | null; person: string | null };
  zeilen: Zeile[];
  seitenhinweis: string | null;
}

interface ScanInfo {
  id: number;
  status: 'neu' | 'in_arbeit' | 'vorschlag' | 'erledigt' | 'fehler';
  groesse: number;
  created_at: string;
  erkannt_at: string | null;
  abgeschlossen_at: string | null;
  bild_vorhanden: boolean;
  leser: string | null;
  hinweis: string | null;
  zeilen: number | null;
  seite: { datum: string | null; termin: string | null } | null;
}

const STATUS: Record<ScanInfo['status'], string> = {
  neu: 'wartet auf den Leser',
  in_arbeit: 'wird gelesen',
  vorschlag: 'zum Prüfen',
  erledigt: 'übernommen',
  fehler: 'nicht lesbar',
};

const deDatum = (iso: string | null | undefined) => (iso ? `${iso.slice(8, 10)}.${iso.slice(5, 7)}.${iso.slice(0, 4)}` : '');
const zeit = (iso: string) => new Date(iso).toLocaleString('de-DE', { dateStyle: 'short', timeStyle: 'short' });

// ---------- Foto vorbereiten ----------

/** Verkleinert auf höchstens 1600 px und codiert neu als JPEG. Dabei fallen EXIF-Daten und Standort weg. */
async function vorbereiten(datei: File): Promise<string> {
  const bild = await createImageBitmap(datei, { imageOrientation: 'from-image' });
  const f = Math.min(1, 1600 / Math.max(bild.width, bild.height)); // Claude liest Bilder bis etwa 1568 px
  const leinwand = document.createElement('canvas');
  leinwand.width = Math.round(bild.width * f);
  leinwand.height = Math.round(bild.height * f);
  leinwand.getContext('2d')!.drawImage(bild, 0, 0, leinwand.width, leinwand.height);
  bild.close();
  const blob = await new Promise<Blob | null>((ok) => leinwand.toBlob(ok, 'image/jpeg', 0.85));
  if (!blob) throw new Error('Foto konnte nicht umgewandelt werden');
  return new Promise((ok, nein) => {
    const r = new FileReader();
    r.onload = () => ok(String(r.result));
    r.onerror = () => nein(r.error);
    r.readAsDataURL(blob);
  });
}

async function ladeBild(id: number): Promise<string> {
  const res = await fetch(`/api/scans/${id}/bild`, { credentials: 'same-origin' });
  if (!res.ok) throw new Error(res.status === 410 ? 'Foto nach der Übernahme gelöscht' : `Foto nicht abrufbar (${res.status})`);
  return URL.createObjectURL(await res.blob());
}

/** Lädt Fotos hoch (verkleinert, ohne EXIF); meldet Fehler je Datei. Liefert die Zahl erfolgreicher Uploads. */
async function ladeHoch(dateien: FileList, fortschritt: (offen: number) => void): Promise<number> {
  let ok = 0;
  let offen = dateien.length;
  fortschritt(offen);
  for (const d of Array.from(dateien)) {
    try {
      await api('POST', '/api/scans', { bild: await vorbereiten(d) });
      ok++;
    } catch (err) {
      melde(`${d.name}: ${(err as Error).message}`, 'fehler');
    }
    fortschritt(--offen);
  }
  return ok;
}

/** Ist ein Leser aktiv? Er meldet sich bei jeder Vorprüfung (etwa jede Minute). */
export function leserStatus(zuletzt: string | null | undefined): { aktiv: boolean; text: string } {
  if (!zuletzt) return { aktiv: false, text: 'Kein Leser aktiv. Jetzt lesen lassen: in Claude Code /aufgaben:scan aufrufen (Einrichtung: Hilfe → Claude Code einrichten).' };
  const min = Math.round((Date.now() - new Date(zuletzt).getTime()) / 60000);
  if (min <= 3) return { aktiv: true, text: 'Leser aktiv: Die Seite wird in ein bis zwei Minuten gelesen.' };
  return {
    aktiv: false,
    text: `Leser zuletzt vor ${min < 120 ? `${min} Minuten` : `${Math.round(min / 60)} Stunden`} aktiv. Jetzt lesen lassen: in Claude Code /aufgaben:scan aufrufen.`,
  };
}

/**
 * Kompakter Scan für den Tagesabschluss: fotografieren, Status live verfolgen, direkt prüfen.
 * Fragt alle 5 Sekunden nach, solange eine Seite auf den Leser wartet oder gelesen wird.
 */
export function ScanSchnell({ onPruefen }: { onPruefen: (id: number) => void }) {
  const z = useZustand();
  const [liste, setListe] = useState<ScanInfo[] | null>(null);
  const [laeuft, setLaeuft] = useState(0);
  const neuLaden = () =>
    api<ScanInfo[]>('GET', '/api/scans')
      .then(setListe)
      .catch(() => {});
  const offen = (liste ?? []).filter((s) => s.status !== 'erledigt');
  const wartet = offen.some((s) => s.status === 'neu' || s.status === 'in_arbeit');
  useEffect(() => {
    void neuLaden();
  }, []);
  useEffect(() => {
    const t = setInterval(
      () => {
        if (document.visibilityState !== 'visible') return;
        void neuLaden();
        if (wartet) void laden().catch(() => {});
      },
      wartet ? 5000 : 30000,
    );
    return () => clearInterval(t);
  }, [wartet]);

  const hochladen = async (dateien: FileList | null) => {
    if (!dateien?.length) return;
    const ok = await ladeHoch(dateien, setLaeuft);
    if (ok) melde(`${ok} Seite${ok === 1 ? '' : 'n'} hochgeladen`);
    void neuLaden();
    void laden().catch(() => {});
  };
  const leser = leserStatus(z.scans.leser_zuletzt);

  return (
    <div className="scan-schnell">
      <label className={`scan-aufnahme ${laeuft ? 'laeuft' : ''}`}>
        <input type="file" accept="image/*" multiple disabled={!!laeuft || z.offline} onChange={(e) => void hochladen(e.target.files).finally(() => (e.target.value = ''))} />
        <Icon name="kamera" gross={24} />
        <span>{laeuft ? `Lade hoch … (${laeuft})` : z.offline ? 'Offline: Hochladen nicht möglich' : 'Notizbuchseiten fotografieren'}</span>
      </label>
      {offen.length > 0 && (
        <ul className="liste">
          {offen.map((s) => (
            <li key={s.id} className="zeile scan-zeile">
              <div className="zeile-text">
                <span className="zeile-titel">
                  {s.seite?.termin || `Seite vom ${zeit(s.created_at)}`}
                  {s.seite?.datum && <span className="leise"> · {deDatum(s.seite.datum)}</span>}
                </span>
                <span className="zeile-meta">
                  <span className={`chip ${s.status === 'vorschlag' ? 'chip-akzent' : s.status === 'fehler' ? 'chip-warn' : 'chip-hinweis'}`}>
                    {(s.status === 'neu' || s.status === 'in_arbeit') && <span className="scan-puls" aria-hidden="true" />}
                    {STATUS[s.status]}
                  </span>
                  {s.zeilen !== null && <span className="leise">{s.zeilen} Zeilen</span>}
                </span>
              </div>
              <div className="zeile-aktionen">
                {s.status === 'vorschlag' && (
                  <button className="knopf primaer klein" onClick={() => onPruefen(s.id)}>
                    Prüfen
                  </button>
                )}
              </div>
            </li>
          ))}
        </ul>
      )}
      {wartet && <p className={`hinweis ${leser.aktiv ? '' : 'warnung'}`}>{leser.text}</p>}
    </div>
  );
}

// ---------- Übersicht ----------

export function ScanSeite() {
  const z = useZustand();
  const [liste, setListe] = useState<ScanInfo[] | null>(null);
  const [laeuft, setLaeuft] = useState(0);

  const neuLaden = () =>
    api<ScanInfo[]>('GET', '/api/scans')
      .then(setListe)
      .catch((err) => melde((err as Error).message, 'fehler'));
  useEffect(() => {
    void neuLaden();
    // solange der Leser arbeitet, regelmäßig nachsehen
    const t = setInterval(() => document.visibilityState === 'visible' && void neuLaden(), 20000);
    return () => clearInterval(t);
  }, []);

  const hochladen = async (dateien: FileList | null) => {
    if (!dateien?.length) return;
    const ok = await ladeHoch(dateien, setLaeuft);
    if (ok) melde(`${ok} Seite${ok === 1 ? '' : 'n'} hochgeladen. Der Leser auf deinem Rechner wertet sie aus.`);
    void neuLaden();
    void laden().catch(() => {});
  };

  const loeschen = async (s: ScanInfo) => {
    if (!confirm('Scan mit Foto löschen?')) return;
    await api('DELETE', `/api/scans/${s.id}`).catch((err) => melde((err as Error).message, 'fehler'));
    void neuLaden();
  };
  const nochmal = async (s: ScanInfo) => {
    await api('POST', `/api/scans/${s.id}/neu`).catch((err) => melde((err as Error).message, 'fehler'));
    void neuLaden();
  };

  const offen = (liste ?? []).filter((s) => s.status !== 'erledigt');
  const fertig = (liste ?? []).filter((s) => s.status === 'erledigt').slice(0, 20);

  return (
    <div className="ansicht scan-seite">
      <header className="ansicht-kopf">
        <h1>Notizbuch-Scan</h1>
        <p className="leise">Seiten fotografieren. Der Leser auf deinem Rechner (Claude) erkennt sie, du prüfst und übernimmst.</p>
      </header>

      <label className={`scan-aufnahme ${laeuft ? 'laeuft' : ''}`}>
        <input type="file" accept="image/*" multiple disabled={!!laeuft || z.offline} onChange={(e) => void hochladen(e.target.files).finally(() => (e.target.value = ''))} />
        <Icon name="kamera" gross={28} />
        <span>{laeuft ? `Lade hoch … (${laeuft})` : z.offline ? 'Offline: Hochladen nicht möglich' : 'Seite fotografieren oder Fotos wählen'}</span>
      </label>
      <p className="hinweis">Tipp: Seite flach und hell, ganz im Bild, ein Foto pro Seite. Das Foto wird vor dem Hochladen verkleinert, Standortdaten fallen weg.</p>

      <Abschnitt titel="Offen" anzahl={offen.length}>
        {liste === null ? null : offen.length ? (
          <ul className="liste">
            {offen.map((s) => (
              <li key={s.id} className="zeile scan-zeile">
                <div className="zeile-text">
                  <span className="zeile-titel">
                    {s.seite?.termin || `Seite vom ${zeit(s.created_at)}`}
                    {s.seite?.datum && <span className="leise"> · {deDatum(s.seite.datum)}</span>}
                  </span>
                  <span className="zeile-meta">
                    <span className={`chip ${s.status === 'vorschlag' ? 'chip-akzent' : s.status === 'fehler' ? 'chip-warn' : 'chip-hinweis'}`}>{STATUS[s.status]}</span>
                    {s.zeilen !== null && <span className="leise">{s.zeilen} Zeilen</span>}
                    {s.hinweis && <span className="leise">{s.hinweis}</span>}
                    <span className="leise">hochgeladen {zeit(s.created_at)}</span>
                  </span>
                </div>
                <div className="zeile-aktionen">
                  {s.status === 'vorschlag' && (
                    <button className="knopf primaer klein" onClick={() => navigiere(`/scan/${s.id}`)}>
                      Prüfen
                    </button>
                  )}
                  {s.status === 'fehler' && (
                    <button className="knopf klein" onClick={() => nochmal(s)}>
                      Nochmal
                    </button>
                  )}
                  <button className="icon-knopf leise" aria-label="Löschen" onClick={() => loeschen(s)}>
                    <Icon name="papierkorb" gross={18} />
                  </button>
                </div>
              </li>
            ))}
          </ul>
        ) : (
          <Leer>Keine offenen Scans.</Leer>
        )}
      </Abschnitt>

      {z.scans.neu > 0 && (
        <p className="hinweis">
          {z.scans.neu} Seite{z.scans.neu === 1 ? ' wartet' : 'n warten'} auf den Leser. Er läuft auf deinem Rechner, sobald dieser wach ist (Einrichtung: Konto → Notizbuch-Scan).
        </p>
      )}

      {fertig.length > 0 && (
        <Abschnitt titel="Zuletzt übernommen" anzahl={fertig.length}>
          <ul className="liste">
            {fertig.map((s) => (
              <li key={s.id} className="zeile">
                <button className="zeile-text knopf-flach" onClick={() => navigiere(`/scan/${s.id}`)}>
                  <span className="zeile-titel">{s.seite?.termin || 'Seite'}</span>
                  <span className="zeile-meta leise">
                    {deDatum(s.seite?.datum)} · übernommen {s.abgeschlossen_at ? zeit(s.abgeschlossen_at) : ''}
                    {!s.bild_vorhanden && ' · Foto gelöscht'}
                  </span>
                </button>
              </li>
            ))}
          </ul>
        </Abschnitt>
      )}
    </div>
  );
}

// ---------- Prüfen und übernehmen ----------

type Aktion = 'neu' | 'erledigt' | 'nachtrag' | 'ignorieren';

interface Wahl {
  an: boolean;
  aktion: Aktion;
  aufgabeId: number | null;
  titel: string;
  rolle: string;
  person: string;
  wartetAuf: string;
  faellig: string;
  prio: number;
  /** Unterpunkte (↳) als Unteraufgaben der neuen bzw. zugeordneten Aufgabe anlegen statt nur in Notiz/Verlauf */
  unterAlsAufgaben: boolean;
}

function startWahl(z: Zeile, kopf: Ergebnis['kopf'], codes: string[]): Wahl {
  const f = z.felder;
  let aktion: Aktion;
  switch (z.art) {
    case 'notiz':
      aktion = 'ignorieren';
      break;
    case 'nachtrag':
      aktion = z.aufgabe_id ? 'nachtrag' : 'neu';
      break;
    case 'erledigt':
      aktion = 'erledigt';
      break;
    default:
      aktion = z.aufgabe_id ? 'nachtrag' : 'neu';
  }
  // ohne Titel (z. B. Notiz): Rohzeile ohne Zeichen am Anfang (–, -, •, ☐ …)
  const titel = f.titel?.trim() || z.roh.replace(/^[\s–—\-•·*☐☒✓→>]+/u, '').trim() || 'Unleserliche Zeile nachlesen';
  return {
    an: aktion !== 'ignorieren', // immer eine Aufgabe, auch bei unsicherer Lesung (Vorgabe 13.12.2026)
    aktion,
    aufgabeId: z.aufgabe_id,
    titel: z.art === 'frage' && !/^klären/i.test(titel) ? `Klären: ${titel}` : titel,
    rolle: f.rolle && codes.includes(f.rolle) ? f.rolle : kopf.rolle && codes.includes(kopf.rolle) ? kopf.rolle : '',
    person: f.person ?? '',
    wartetAuf: f.wartet_auf ?? '',
    faellig: f.faellig ?? '',
    prio: f.prio,
    unterAlsAufgaben: true,
  };
}

export function ScanPruefen({ id, onFertig }: { id: number; onFertig?: () => void }) {
  const z = useZustand();
  const [scan, setScan] = useState<(ScanInfo & { ergebnis: Ergebnis | null }) | null>(null);
  const [bild, setBild] = useState<string | null>(null);
  const [bildFehler, setBildFehler] = useState('');
  const [wahl, setWahl] = useState<Wahl[]>([]);
  const [zeigeNotizen, setZeigeNotizen] = useState(false);
  const [laeuft, setLaeuft] = useState(false);

  useEffect(() => {
    let url: string | null = null;
    api<ScanInfo & { ergebnis: Ergebnis | null }>('GET', `/api/scans/${id}`)
      .then((s) => {
        setScan(s);
        if (s.ergebnis) setWahl(s.ergebnis.zeilen.map((zl) => startWahl(zl, s.ergebnis!.kopf, rollenCodes())));
      })
      .catch((err) => melde((err as Error).message, 'fehler'));
    ladeBild(id)
      .then((u) => setBild((url = u)))
      .catch((err) => setBildFehler((err as Error).message));
    return () => {
      if (url) URL.revokeObjectURL(url);
    };
  }, [id]);

  const offeneAufgaben = useMemo(() => z.aufgaben.filter((a) => a.status === 'offen' || a.status === 'wartet'), [z.aufgaben]);
  const dublettenAn = useFunktion('dubletten');
  /** Hinweis auf Doppeltes für eine neue Zeile: ähnliche bestehende Aufgaben (offen, wartet, kürzlich erledigt). */
  const aehnlicheZu = (w: Wahl) =>
    dublettenAn
      ? findeAehnliche(
          { titel: w.titel, personen: [findePerson(w.person, z.personen)?.id ?? null, findePerson(w.wartetAuf, z.personen)?.id ?? null] },
          z.aufgaben,
          { heute: heute(), max: 1 },
        )
      : [];
  const aufgabe = (aid: number | null) => (aid ? z.aufgaben.find((a) => a.id === aid) : undefined);
  const aendereWahl = (i: number, teil: Partial<Wahl>) => setWahl(wahl.map((w, j) => (j === i ? { ...w, ...teil } : w)));

  if (!scan) return <div className="ansicht" aria-busy="true" />;
  const e = scan.ergebnis;
  const kopf = e?.kopf;
  const nurAnsehen = scan.status !== 'vorschlag';
  const indizes = (e?.zeilen ?? []).map((_, i) => i);
  const aufgabenZeilen = indizes.filter((i) => e!.zeilen[i].art !== 'notiz');
  const notizZeilen = indizes.filter((i) => e!.zeilen[i].art === 'notiz');
  const gewaehlt = wahl.filter((w) => w.an && w.aktion !== 'ignorieren').length;

  const übernehmen = async () => {
    if (!e) return;
    setLaeuft(true);
    const seite = [deDatum(kopf?.datum), kopf?.termin].filter(Boolean).join(', ');
    const personId = async (name: string): Promise<number | null> => {
      const n = name.trim();
      if (!n) return null;
      const p = findePerson(n, zustand().personen);
      return p ? p.id : (await erstellePerson({ name: n.charAt(0).toUpperCase() + n.slice(1) })).id;
    };
    // Unterpunkte als Unteraufgaben: Titel ohne Zeichen am Anfang, Rolle der Eltern-Aufgabe (vertraulich übernimmt der Server)
    const unterpunkteAnlegen = async (eltern: Aufgabe, punkte: string[]): Promise<void> => {
      const tiefe = pruefeParent(null, eltern.id, zustand().aufgaben);
      if (tiefe) {
        melde(`Unterpunkte nur im Verlauf vermerkt: ${tiefe}`, 'fehler');
        return;
      }
      for (const u of punkte) {
        const titel = u.replace(/^[\s↳–—\-•·*☐]+/u, '').trim();
        if (!titel) continue;
        await erstelle({
          client_id: crypto.randomUUID(),
          titel,
          rolle: eltern.rolle,
          parent_id: eltern.id,
          termin: kopf?.termin ?? '',
          termin_datum: kopf?.datum ?? null,
          quelle: 'scan',
        });
      }
    };
    let ok = 0;
    let fehler = 0;
    for (const i of indizes) {
      const w = wahl[i];
      const zl = e.zeilen[i];
      if (!w.an || w.aktion === 'ignorieren') continue;
      const verlauf = [`Notizbuch${seite ? ` (${seite})` : ''}: ${zl.roh}`, ...zl.unterpunkte.map((u) => `↳ ${u}`)].join('\n');
      const mitUnter = w.unterAlsAufgaben && zl.unterpunkte.length > 0 && (w.aktion === 'neu' || w.aktion === 'nachtrag');
      try {
        if ((w.aktion === 'nachtrag' || w.aktion === 'erledigt') && w.aufgabeId) {
          const text = w.aktion === 'nachtrag' ? `Erneut notiert${kopf?.datum ? ` am ${deDatum(kopf.datum)}` : ''}${kopf?.termin ? ` (${kopf.termin})` : ''}: ${zl.roh}${zl.unterpunkte.length ? '\n' + zl.unterpunkte.map((u) => `↳ ${u}`).join('\n') : ''}` : `Im Notizbuch abgehakt. ${verlauf}`;
          await neuerEintrag(w.aufgabeId, text);
          const teil: AufgabeEingabe = {};
          if (w.aktion === 'erledigt') teil.status = 'erledigt';
          if (w.aktion === 'nachtrag' && w.faellig && w.faellig !== aufgabe(w.aufgabeId)?.faellig) teil.faellig = w.faellig;
          if (Object.keys(teil).length) await aendere(w.aufgabeId, teil);
          const ziel = zustand().aufgaben.find((a) => a.id === w.aufgabeId);
          if (mitUnter && ziel) await unterpunkteAnlegen(ziel, zl.unterpunkte);
        } else {
          const rolle = w.rolle || kopf?.rolle || rollenCodes()[0];
          const wartetId = await personId(w.wartetAuf);
          const pid = await personId(w.person);
          const a: Aufgabe = await erstelle({
            client_id: crypto.randomUUID(),
            titel: w.titel.trim() || zl.roh,
            rolle,
            prio: (w.prio as 0 | 1 | 2) ?? 0,
            faellig: w.faellig || null,
            person_id: pid,
            personen: pid != null ? [pid] : [],
            wartet_auf_id: wartetId,
            nachhaken: wartetId ? w.faellig || nachhakDatum(zustand().personen.find((p) => p.id === wartetId), kopf?.datum ?? heute()) : null,
            tags: zl.felder.tags,
            notiz: mitUnter ? '' : zl.unterpunkte.join('\n'),
            termin: kopf?.termin ?? '',
            termin_datum: kopf?.datum ?? null,
            quelle: 'scan',
          });
          await neuerEintrag(a.id, verlauf);
          if (mitUnter) await unterpunkteAnlegen(a, zl.unterpunkte);
          if (w.aktion === 'erledigt') await aendere(a.id, { status: 'erledigt' });
        }
        ok++;
      } catch (err) {
        fehler++;
        melde(`„${zl.roh.slice(0, 40)}“: ${(err as Error).message}`, 'fehler');
      }
    }
    try {
      if (!fehler) await api('POST', `/api/scans/${id}/abschliessen`);
      await laden();
      melde(fehler ? `${ok} übernommen, ${fehler} mit Fehler. Der Scan bleibt offen.` : `${ok} Zeile${ok === 1 ? '' : 'n'} übernommen`);
      if (!fehler) (onFertig ? onFertig() : navigiere('/scan'));
    } finally {
      setLaeuft(false);
    }
  };

  const zeilenAnsicht = (i: number) => {
    const zl = e!.zeilen[i];
    const w = wahl[i];
    if (!w) return null;
    const ziel = aufgabe(w.aufgabeId);
    return (
      <li key={i} className={`scan-vorschlag ${w.an && w.aktion !== 'ignorieren' ? 'an' : ''}`}>
        <label className="scan-haken">
          <input type="checkbox" checked={w.an && w.aktion !== 'ignorieren'} disabled={nurAnsehen} onChange={(ev) => aendereWahl(i, { an: ev.target.checked, aktion: w.aktion === 'ignorieren' ? 'neu' : w.aktion })} />
        </label>
        <div className="scan-vorschlag-inhalt">
          <div className="scan-roh">
            <span className={`farbpunkt farbe-${zl.farbe}`} aria-hidden="true" />
            {zl.roh}
            <span className={`chip ${zl.sicherheit < 0.6 ? 'chip-warn' : 'chip-leise'}`}>{Math.round(zl.sicherheit * 100)} %</span>
          </div>
          {zl.unterpunkte.length > 0 && (
            <ul className="scan-unterpunkte">
              {zl.unterpunkte.map((u, j) => (
                <li key={j}>↳ {u}</li>
              ))}
            </ul>
          )}
          {zl.hinweis && <p className="hinweis leise">{zl.hinweis}</p>}
          {!nurAnsehen && zl.art === 'notiz' && !(w.an && w.aktion !== 'ignorieren') && (
            <button className="knopf klein scan-als-aufgabe" onClick={() => aendereWahl(i, { an: true, aktion: 'neu' })}>
              <Icon name="plus" gross={14} /> Als Aufgabe übernehmen
            </button>
          )}
          {!nurAnsehen && w.an && (
            <div className="scan-felder">
              <div className="segmente">
                {(
                  [
                    ['neu', 'Neue Aufgabe'],
                    ['nachtrag', 'Nachtrag'],
                    ['erledigt', 'Erledigt'],
                    ['ignorieren', 'Ignorieren'],
                  ] as const
                ).map(([a, name]) => (
                  <button key={a} className={`segment ${w.aktion === a ? 'an' : ''}`} onClick={() => aendereWahl(i, { aktion: a })}>
                    {name}
                  </button>
                ))}
              </div>
              {(w.aktion === 'nachtrag' || w.aktion === 'erledigt') && (
                <div className="feld">
                  <label>{w.aktion === 'nachtrag' ? 'Zu Aufgabe' : 'Erledigt: bestehende Aufgabe (leer = neue, gleich erledigt)'}</label>
                  <select value={w.aufgabeId ?? ''} onChange={(ev) => aendereWahl(i, { aufgabeId: ev.target.value ? Number(ev.target.value) : null })}>
                    <option value="">{w.aktion === 'nachtrag' ? 'bitte wählen …' : 'neue Aufgabe anlegen'}</option>
                    {(ziel && !offeneAufgaben.includes(ziel) ? [ziel, ...offeneAufgaben] : offeneAufgaben).map((a) => (
                      <option key={a.id} value={a.id}>
                        {a.rolle} · {a.vertraulich && !z.vertraulichZeigen ? 'Vertrauliche Aufgabe' : a.titel}
                      </option>
                    ))}
                  </select>
                </div>
              )}
              {w.aktion === 'neu' &&
                aehnlicheZu(w).map((x) => (
                  <p key={x.aufgabe.id} className="hinweis scan-aehnlich">
                    <b>Ähnlich:</b>{' '}
                    {aehnlichText(x, { heute: heute(), zeigeVertraulich: z.vertraulichZeigen, personName: (pid) => z.personen.find((p) => p.id === pid)?.name })}{' '}
                    <button className="knopf klein" onClick={() => aendereWahl(i, { aktion: 'nachtrag', aufgabeId: x.aufgabe.id })} title="Statt einer neuen Aufgabe als Nachtrag in den Verlauf der bestehenden">
                      Als Nachtrag zuordnen
                    </button>
                  </p>
                ))}
              {(w.aktion === 'neu' || (w.aktion === 'erledigt' && !w.aufgabeId)) && (
                <>
                  <div className="feld">
                    <label>Titel</label>
                    <input value={w.titel} onChange={(ev) => aendereWahl(i, { titel: ev.target.value })} />
                  </div>
                  <div className="feld-reihe umbruch">
                    <div className="feld">
                      <label>Rolle</label>
                      <select value={w.rolle} onChange={(ev) => aendereWahl(i, { rolle: ev.target.value })}>
                        <option value="">{kopf?.rolle ? `wie Seite (${kopf.rolle})` : `Standard (${rollenCodes()[0]})`}</option>
                        {rollenCodes().map((c) => (
                          <option key={c} value={c}>
                            {c} · {rolleKurz(c)}
                          </option>
                        ))}
                      </select>
                    </div>
                    <div className="feld">
                      <label>Betrifft</label>
                      <input value={w.person} list="scan-personen" onChange={(ev) => aendereWahl(i, { person: ev.target.value })} />
                    </div>
                    <div className="feld">
                      <label>Delegiert an</label>
                      <input value={w.wartetAuf} list="scan-personen" onChange={(ev) => aendereWahl(i, { wartetAuf: ev.target.value })} />
                    </div>
                    <div className="feld">
                      <label>Fällig</label>
                      <input type="date" value={w.faellig} onChange={(ev) => aendereWahl(i, { faellig: ev.target.value })} />
                    </div>
                  </div>
                </>
              )}
              {zl.unterpunkte.length > 0 && (w.aktion === 'neu' || w.aktion === 'nachtrag') && (
                <label className="schalter scan-unter-schalter">
                  <input type="checkbox" checked={w.unterAlsAufgaben} onChange={(ev) => aendereWahl(i, { unterAlsAufgaben: ev.target.checked })} />
                  <span>
                    Unterpunkte als Unteraufgaben anlegen ({zl.unterpunkte.length})
                    {!w.unterAlsAufgaben && <span className="leise"> · sonst {w.aktion === 'neu' ? 'in der Notiz' : 'nur im Verlauf'}</span>}
                  </span>
                </label>
              )}
              {w.aktion === 'nachtrag' && (
                <div className="feld feld-schmal-breit">
                  <label>Neues Fälligkeitsdatum (optional)</label>
                  <input type="date" value={w.faellig} onChange={(ev) => aendereWahl(i, { faellig: ev.target.value })} />
                </div>
              )}
            </div>
          )}
          {nurAnsehen && ziel && <p className="hinweis leise">Aufgabe: {ziel.titel}</p>}
        </div>
        {!nurAnsehen && !w.an && w.rolle && <RollenBadge rolle={w.rolle} />}
      </li>
    );
  };

  return (
    <div className={`ansicht scan-pruefen ${onFertig ? 'eingebettet' : ''}`}>
      <button className="knopf text links" onClick={() => (onFertig ? onFertig() : navigiere('/scan'))}>
        <Icon name="zurueck" gross={16} /> {onFertig ? 'Zurück zum Tagesabschluss' : 'Alle Scans'}
      </button>
      <header className="ansicht-kopf">
        <h1>{kopf?.termin || 'Notizbuchseite'}</h1>
        <p className="leise">
          {kopf?.datum ? deDatum(kopf.datum) : 'ohne Datum'}
          {kopf?.person && ` · ${kopf.person}`}
          {kopf?.rolle && ` · Rolle ${kopf.rolle}`} · {STATUS[scan.status]}
        </p>
        {e?.seitenhinweis && <p className="hinweis">{e.seitenhinweis}</p>}
      </header>

      <div className="scan-raster">
        <figure className="scan-foto">
          {bild ? (
            <a href={bild} target="_blank" rel="noopener">
              <img src={bild} alt="Fotografierte Notizbuchseite" />
            </a>
          ) : (
            <p className="leer">{bildFehler || 'Foto wird geladen …'}</p>
          )}
        </figure>

        <div className="scan-zeilen">
          {!e ? (
            <Leer>{scan.status === 'fehler' ? `Nicht lesbar: ${scan.hinweis ?? ''}` : 'Noch keine Erkennung.'}</Leer>
          ) : (
            <>
              <datalist id="scan-personen">
                {z.personen.filter((p) => p.aktiv).map((p) => (
                  <option key={p.id} value={p.name} />
                ))}
              </datalist>
              <Abschnitt titel="Aufgaben und Erledigtes" anzahl={aufgabenZeilen.length}>
                {aufgabenZeilen.length ? <ul className="scan-liste">{aufgabenZeilen.map(zeilenAnsicht)}</ul> : <Leer>Keine Aufgaben erkannt.</Leer>}
              </Abschnitt>
              {notizZeilen.length > 0 && (
                <section className="abschnitt">
                  <div className="scan-notizen-kopf">
                    <button className="knopf text links" onClick={() => setZeigeNotizen(!zeigeNotizen)}>
                      {zeigeNotizen ? 'Notizen ausblenden' : `Notizen anzeigen (${notizZeilen.length})`}
                    </button>
                    {!nurAnsehen && notizZeilen.some((i) => !(wahl[i]?.an && wahl[i]?.aktion !== 'ignorieren')) && (
                      <button
                        className="knopf klein"
                        onClick={() => {
                          setWahl(wahl.map((w, i) => (notizZeilen.includes(i) ? { ...w, an: true, aktion: 'neu' } : w)));
                          setZeigeNotizen(true);
                        }}
                      >
                        <Icon name="plus" gross={14} /> Alle Notizen als Aufgaben
                      </button>
                    )}
                  </div>
                  {zeigeNotizen && <ul className="scan-liste">{notizZeilen.map(zeilenAnsicht)}</ul>}
                </section>
              )}
              {!nurAnsehen && (
                <div className="scan-aktionen">
                  <button className="knopf primaer" disabled={laeuft} onClick={übernehmen}>
                    {gewaehlt ? `${gewaehlt} übernehmen und abschließen` : 'Ohne Übernahme abschließen'}
                  </button>
                  <button
                    className="knopf"
                    disabled={laeuft}
                    onClick={() => setWahl(wahl.map((w, i) => ({ ...w, an: w.aktion !== 'ignorieren' && e.zeilen[i].sicherheit >= 0.8 })))}
                  >
                    Nur sichere (ab 80 %)
                  </button>
                  <button
                    className="knopf"
                    disabled={laeuft}
                    onClick={async () => {
                      await api('POST', `/api/scans/${id}/neu`).catch((err) => melde((err as Error).message, 'fehler'));
                      melde('Seite wird beim nächsten Lauf des Lesers neu gelesen');
                      if (onFertig) onFertig();
                      else navigiere('/scan');
                    }}
                  >
                    Neu lesen lassen
                  </button>
                </div>
              )}
            </>
          )}
        </div>
      </div>
    </div>
  );
}
