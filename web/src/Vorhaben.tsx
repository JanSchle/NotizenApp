// Vorhaben (#/vorhaben, #/vorhaben/<id>): gemeinsame Themen mehrerer Benutzer mit Meilensteinen,
// Ampel, Aufgaben und Verlauf (KONZEPT.md Abschnitt 21.2). Daten kommen direkt über api(), nicht
// über den Offline-Puffer: Vorhaben sind geteilt und brauchen den Server.
//
// Außerdem: Abschnitt auf „Heute“ (meine fälligen gemeinsamen Aufgaben), Block im Gesprächsmodus,
// Einträge im Kalender (Fälligkeiten und Meilensteine) und „Ins Vorhaben verschieben“ im Aufgaben-Detail.

import { createContext, useContext, useEffect, useMemo, useState, useSyncExternalStore, type ReactNode } from 'react';
import type { Aufgabe } from '../../shared/types.ts';
import { datumText, heute, plusTage } from '../../shared/dates.ts';
import {
  AMPEL_TEXT,
  istOffen,
  type Ampel,
  type KalenderMeilenstein,
  type MeineVorhabenAufgabe,
  type VorhabenAufgabe,
  type VorhabenAufgabeStatus,
  type VorhabenDetail,
  type VorhabenKurz,
  type VorhabenMeilenstein,
  type VorhabenStatus,
  type VorhabenVerlauf,
  parseVorhabenKurzschrift,
  type VorhabenBeteiligter,
} from '../../shared/vorhaben.ts';
import { api, laden, melde, sucheKollegen, zustand } from './store.ts';

/** Rollen des Benutzers: ein vorangestellter Rollenbuchstabe wird in Vorhaben ignoriert */
const rollenDefs = () => zustand().rollen;
import { Abschnitt, frage, Icon, Leer, Sheet } from './ui.tsx';
import { navigiere } from './navigation.ts';
import { useFunktion } from './funktionen.tsx';
import './vorhaben.css';

// ---------- Daten ----------

// Jede Änderung zählt den Stand hoch; alle Ansichten mit Vorhaben-Daten laden dann neu.
let stand = 0;
const hoerer = new Set<() => void>();
function geaendert(): void {
  stand++;
  for (const h of hoerer) h();
}
const useStand = () =>
  useSyncExternalStore(
    (h) => {
      hoerer.add(h);
      return () => hoerer.delete(h);
    },
    () => stand,
  );

/** Lädt pfad (neu bei jeder Änderung); null = lädt, Fehler werden gemeldet. */
function useDaten<T>(pfad: string | null): { daten: T | null; fehler: string | null } {
  const s = useStand();
  const [zustand, setZustand] = useState<{ pfad: string | null; daten: T | null; fehler: string | null }>({ pfad: null, daten: null, fehler: null });
  useEffect(() => {
    if (!pfad) return;
    let aktiv = true;
    api<T>('GET', pfad).then(
      (d) => aktiv && setZustand({ pfad, daten: d, fehler: null }),
      (err: Error) => aktiv && setZustand({ pfad, daten: null, fehler: err.message }),
    );
    return () => {
      aktiv = false;
    };
  }, [pfad, s]);
  return zustand.pfad === pfad ? zustand : { daten: null, fehler: null };
}

/** Schreibt und lädt danach alle Vorhaben-Ansichten neu; Fehler als Meldung, Rückgabe dann null. */
async function schreibe<T>(methode: string, pfad: string, body?: unknown): Promise<T | null> {
  try {
    const r = await api<T>(methode, pfad, body);
    geaendert();
    return r;
  } catch (err) {
    melde((err as Error).message, 'fehler');
    return null;
  }
}

const TAG = new Intl.DateTimeFormat('de-DE', { day: '2-digit', month: '2-digit', year: 'numeric' });
const tagText = (iso: string | null) => (iso ? TAG.format(new Date(`${iso}T12:00:00`)) : '');
const zeitraum = (von: string | null, bis: string | null) => (von || bis ? `${von ? tagText(von) : '…'} – ${bis ? tagText(bis) : '…'}` : '');
const STATUS_TEXT: Record<VorhabenAufgabeStatus, string> = { offen: 'offen', wartet: 'wartet', erledigt: 'erledigt', verworfen: 'verworfen' };

// ---------- Bausteine ----------

export function AmpelPunkt({ ampel, gross = false }: { ampel: Ampel; gross?: boolean }) {
  return <span className={`vh-ampel vh-ampel-${ampel} ${gross ? 'vh-ampel-gross' : ''}`} role="img" aria-label={`Ampel ${AMPEL_TEXT[ampel]}`} title={`Ampel ${AMPEL_TEXT[ampel]}`} />;
}

function VorhabenChip({ id, name }: { id: number; name: string }) {
  return (
    <button
      type="button"
      className="chip vh-chip"
      title={`Vorhaben „${name}“ öffnen`}
      onClick={(ev) => {
        ev.stopPropagation();
        navigiere(`/vorhaben/${id}`);
      }}
    >
      <Icon name="vorhaben" gross={12} /> {name}
    </button>
  );
}

// ---------- Seite ----------

/** Liste der Vorhaben bzw. Detail eines Vorhabens. */
export function VorhabenSeite({ id }: { id?: number }) {
  return id ? <VorhabenDetailSeite key={id} id={id} /> : <VorhabenUebersicht />;
}

function VorhabenUebersicht() {
  const { daten, fehler } = useDaten<VorhabenKurz[]>('/api/vorhaben');
  const [neu, setNeu] = useState(false);
  const [abgeschlosseneZeigen, setAbgeschlosseneZeigen] = useState(false);
  const laufend = (daten ?? []).filter((v) => v.status !== 'abgeschlossen');
  const fertig = (daten ?? []).filter((v) => v.status === 'abgeschlossen');
  return (
    <div className="ansicht vh-seite">
      <header className="ansicht-kopf">
        <div>
          <h1>Vorhaben</h1>
          <p className="leise">Größere Themen über Wochen, mit Meilensteinen und gemeinsamen Aufgaben, auch mit Kollegen in der App.</p>
        </div>
        <button className="knopf primaer" onClick={() => setNeu(true)}>
          <Icon name="plus" gross={16} /> Vorhaben
        </button>
      </header>
      {fehler && <p className="hinweis">{fehler}</p>}
      {!daten && !fehler && <p className="leise">lädt …</p>}
      {daten && (
        <Abschnitt titel="Laufend" anzahl={laufend.length}>
          {laufend.length ? (
            <ul className="liste vh-liste">
              {laufend.map((v) => (
                <VorhabenZeile key={v.id} v={v} />
              ))}
            </ul>
          ) : (
            <Leer>Noch keine Vorhaben. Lege eins an, zum Beispiel „Rezertifizierung ISO 27001“.</Leer>
          )}
        </Abschnitt>
      )}
      {fertig.length > 0 && (
        <Abschnitt titel="Abgeschlossen" anzahl={fertig.length}>
          {abgeschlosseneZeigen ? (
            <ul className="liste vh-liste">
              {fertig.map((v) => (
                <VorhabenZeile key={v.id} v={v} />
              ))}
            </ul>
          ) : (
            <button className="knopf text" onClick={() => setAbgeschlosseneZeigen(true)}>
              Zeigen
            </button>
          )}
        </Abschnitt>
      )}
      {neu && <VorhabenSheet onZu={() => setNeu(false)} />}
    </div>
  );
}

function VorhabenZeile({ v }: { v: VorhabenKurz }) {
  const t = heute();
  const ms = v.naechster_meilenstein;
  return (
    <li className="zeile vh-zeile">
      <AmpelPunkt ampel={v.ampel} gross />
      <button className="zeile-text" onClick={() => navigiere(`/vorhaben/${v.id}`)}>
        <span className="zeile-titel">{v.name}</span>
        {v.ziel && <span className="leise vh-ziel-kurz">{v.ziel}</span>}
        <span className="zeile-meta">
          {v.status !== 'aktiv' && <span className="chip">{v.status}</span>}
          {ms && (
            <span className={`chip ${ms.datum < t ? 'chip-warn' : ''}`} title="nächster Meilenstein">
              <Icon name="ziel" gross={12} /> {ms.titel} · {datumText(ms.datum, t)}
            </span>
          )}
          <span className="chip chip-leise">{v.offen} offen</span>
          {v.ueberfaellig > 0 && <span className="chip chip-warn">{v.ueberfaellig} überfällig</span>}
          {v.meine_offen > 0 && <span className="chip">{v.meine_offen} bei mir</span>}
          <span className="chip chip-leise">{v.rolle === 'verantwortlich' ? 'verantwortlich' : `Mitglied · ${v.verantwortlich_name}`}</span>
        </span>
      </button>
    </li>
  );
}

/** Anlegen bzw. Kopf bearbeiten (Name, Ziel, Zeitraum, Status). */
function VorhabenSheet({ v, onZu }: { v?: VorhabenDetail; onZu: () => void }) {
  const [name, setName] = useState(v?.name ?? '');
  const [ziel, setZiel] = useState(v?.ziel ?? '');
  const [von, setVon] = useState(v?.von ?? '');
  const [bis, setBis] = useState(v?.bis ?? '');
  const [status, setStatus] = useState<VorhabenStatus>(v?.status ?? 'aktiv');
  const speichern = async () => {
    const body = { name: name.trim(), ziel: ziel.trim(), von: von || null, bis: bis || null, ...(v ? { status } : {}) };
    const r = v ? await schreibe<VorhabenDetail>('PATCH', `/api/vorhaben/${v.id}`, body) : await schreibe<VorhabenDetail>('POST', '/api/vorhaben', body);
    if (!r) return;
    onZu();
    if (!v) navigiere(`/vorhaben/${r.id}`);
  };
  return (
    <Sheet offen onZu={onZu} titel={v ? 'Vorhaben bearbeiten' : 'Neues Vorhaben'}>
      <div className="feld">
        <label htmlFor="vh-name">Name</label>
        <input id="vh-name" value={name} autoFocus maxLength={200} placeholder="z. B. Rezertifizierung ISO 27001" onChange={(e) => setName(e.target.value)} />
      </div>
      <div className="feld">
        <label htmlFor="vh-ziel">Ziel</label>
        <textarea id="vh-ziel" rows={3} value={ziel} placeholder="Woran merken wir, dass es geschafft ist?" onChange={(e) => setZiel(e.target.value)} />
      </div>
      <div className="vh-zwei">
        <div className="feld">
          <label htmlFor="vh-von">Von</label>
          <input id="vh-von" type="date" value={von} onChange={(e) => setVon(e.target.value)} />
        </div>
        <div className="feld">
          <label htmlFor="vh-bis">Bis</label>
          <input id="vh-bis" type="date" value={bis} onChange={(e) => setBis(e.target.value)} />
        </div>
      </div>
      {v && (
        <div className="feld">
          <label htmlFor="vh-status">Status</label>
          <select id="vh-status" value={status} onChange={(e) => setStatus(e.target.value as VorhabenStatus)}>
            <option value="aktiv">aktiv</option>
            <option value="pausiert">pausiert</option>
            <option value="abgeschlossen">abgeschlossen</option>
          </select>
        </div>
      )}
      <div className="detail-fuss">
        <button className="knopf" onClick={onZu}>
          Abbrechen
        </button>
        <button className="knopf primaer" onClick={speichern} disabled={!name.trim()}>
          {v ? 'Speichern' : 'Anlegen'}
        </button>
      </div>
    </Sheet>
  );
}

// ---------- Detail ----------

type Offen = { art: 'kopf' } | { art: 'ampel' } | { art: 'meilenstein'; m: VorhabenMeilenstein | null } | { art: 'aufgabe'; a: VorhabenAufgabe } | null;

function VorhabenDetailSeite({ id }: { id: number }) {
  const { daten: v, fehler } = useDaten<VorhabenDetail>(`/api/vorhaben/${id}`);
  const [offen, setOffen] = useState<Offen>(null);
  const zu = () => setOffen(null);
  if (fehler)
    return (
      <div className="ansicht vh-seite">
        <ZurueckLink />
        <Leer>{fehler}</Leer>
      </div>
    );
  if (!v)
    return (
      <div className="ansicht vh-seite">
        <ZurueckLink />
        <p className="leise">lädt …</p>
      </div>
    );
  const verantwortlich = v.rolle === 'verantwortlich';
  return (
    <div className="ansicht vh-seite">
      <ZurueckLink />
      <header className="ansicht-kopf vh-kopf">
        <div className="vh-kopf-text">
          <h1>
            <AmpelPunkt ampel={v.ampel} gross /> {v.name}
          </h1>
          <p className="leise">
            {[zeitraum(v.von, v.bis), v.status !== 'aktiv' ? v.status : '', `verantwortlich: ${v.verantwortlich_name}`].filter(Boolean).join(' · ')}
          </p>
        </div>
        <button className="knopf" onClick={() => setOffen({ art: 'kopf' })}>
          <Icon name="stift" gross={16} /> Bearbeiten
        </button>
      </header>

      {v.ziel && (
        <section className="vh-ziel">
          <h3>Ziel</h3>
          <p>{v.ziel}</p>
        </section>
      )}

      <div className="vh-ampel-leiste">
        <span>
          Ampel <strong>{AMPEL_TEXT[v.ampel]}</strong>
          {v.ampel_manuell ? ` (von Hand${v.ampel_kommentar ? `: ${v.ampel_kommentar}` : ''}; automatisch wäre ${AMPEL_TEXT[v.ampel_auto]})` : ' (automatisch)'}
        </span>
        <button className="knopf klein" onClick={() => setOffen({ art: 'ampel' })}>
          Ampel setzen
        </button>
      </div>

      <div className="vh-raster">
        <div className="vh-haupt">
          <Meilensteine v={v} onOeffnen={(m) => setOffen({ art: 'meilenstein', m })} />
          <Aufgaben v={v} onOeffnen={(a) => setOffen({ art: 'aufgabe', a })} />
        </div>
        <div className="vh-seitlich">
          <Mitglieder v={v} />
          <Verlauf v={v} />
          {verantwortlich && (
            <button
              className="knopf gefahr-leise vh-loeschen"
              onClick={async () => {
                if (!confirm(`Vorhaben „${v.name}“ mit allen Meilensteinen, Aufgaben und dem Verlauf für alle Mitglieder löschen? Das lässt sich nicht rückgängig machen.`)) return;
                if ((await schreibe('DELETE', `/api/vorhaben/${v.id}`)) !== null) navigiere('/vorhaben');
              }}
            >
              <Icon name="papierkorb" gross={16} /> Vorhaben löschen
            </button>
          )}
        </div>
      </div>

      {offen?.art === 'kopf' && <VorhabenSheet v={v} onZu={zu} />}
      {offen?.art === 'ampel' && <AmpelSheet v={v} onZu={zu} />}
      {offen?.art === 'meilenstein' && <MeilensteinSheet v={v} m={offen.m} onZu={zu} />}
      {offen?.art === 'aufgabe' && <AufgabeSheet v={v} a={v.aufgaben.find((x) => x.id === offen.a.id) ?? offen.a} onZu={zu} />}
    </div>
  );
}

function ZurueckLink() {
  return (
    <button className="knopf text links vh-zurueck" onClick={() => navigiere('/vorhaben')}>
      <Icon name="zurueck" gross={16} /> Alle Vorhaben
    </button>
  );
}

function AmpelSheet({ v, onZu }: { v: VorhabenDetail; onZu: () => void }) {
  const [wahl, setWahl] = useState<Ampel | 'auto'>(v.ampel_manuell ?? 'auto');
  const [kommentar, setKommentar] = useState(v.ampel_kommentar);
  const speichern = async () => {
    const body = wahl === 'auto' ? { ampel: null } : { ampel: wahl, ampel_kommentar: kommentar.trim() };
    if ((await schreibe('PATCH', `/api/vorhaben/${v.id}`, body)) !== null) onZu();
  };
  return (
    <Sheet offen onZu={onZu} titel="Ampel setzen">
      <p className="hinweis">
        Automatisch: rot bei überfälligem Meilenstein oder mehr als einem Viertel überfälliger Aufgaben, gelb bei einem Meilenstein in den nächsten 14 Tagen mit offenen Aufgaben oder
        überfälligen Aufgaben, sonst grün. Gerade wäre sie <strong>{AMPEL_TEXT[v.ampel_auto]}</strong>.
      </p>
      <div className="segmente vh-ampel-wahl" role="group" aria-label="Ampel">
        {(['auto', 'gruen', 'gelb', 'rot'] as const).map((w) => (
          <button key={w} className={`segment ${wahl === w ? 'an' : ''}`} aria-pressed={wahl === w} onClick={() => setWahl(w)}>
            {w === 'auto' ? 'automatisch' : AMPEL_TEXT[w]}
          </button>
        ))}
      </div>
      {wahl !== 'auto' && (
        <div className="feld">
          <label htmlFor="vh-ampel-grund">Grund (steht im Verlauf)</label>
          <input id="vh-ampel-grund" value={kommentar} maxLength={1000} onChange={(e) => setKommentar(e.target.value)} placeholder="z. B. Auditor noch nicht bestätigt" />
        </div>
      )}
      <div className="detail-fuss">
        <button className="knopf" onClick={onZu}>
          Abbrechen
        </button>
        <button className="knopf primaer" onClick={speichern} disabled={wahl !== 'auto' && !kommentar.trim()}>
          Speichern
        </button>
      </div>
    </Sheet>
  );
}

// ---------- Meilensteine ----------

function Meilensteine({ v, onOeffnen }: { v: VorhabenDetail; onOeffnen: (m: VorhabenMeilenstein | null) => void }) {
  const t = heute();
  return (
    <Abschnitt titel="Meilensteine" anzahl={v.meilensteine.length}>
      {v.meilensteine.length ? (
        <ol className="vh-zeitleiste">
          {v.meilensteine.map((m) => {
            const erreicht = m.erledigt_at != null;
            const offen = v.aufgaben.filter((a) => a.meilenstein_id === m.id && istOffen(a.status)).length;
            return (
              <li key={m.id} className={`vh-meilenstein ${erreicht ? 'vh-erreicht' : m.datum < t ? 'vh-ueber' : ''}`}>
                <button
                  className={`haken ${erreicht ? 'an' : ''}`}
                  aria-label={erreicht ? `Meilenstein „${m.titel}“ wieder öffnen` : `Meilenstein „${m.titel}“ erreicht`}
                  onClick={() => schreibe('PATCH', `/api/vorhaben/${v.id}/meilensteine/${m.id}`, { erledigt: !erreicht })}
                >
                  <Icon name="check" gross={16} />
                </button>
                <button className="zeile-text" onClick={() => onOeffnen(m)}>
                  <span className="zeile-titel">{m.titel}</span>
                  <span className="zeile-meta">
                    <span className={`chip ${!erreicht && m.datum < t ? 'chip-warn' : ''}`}>
                      <Icon name="kalender" gross={12} /> {tagText(m.datum)}
                    </span>
                    {offen > 0 && <span className="chip chip-leise">{offen} offen</span>}
                    {erreicht && <span className="chip chip-leise">erreicht</span>}
                  </span>
                </button>
              </li>
            );
          })}
        </ol>
      ) : (
        <Leer>Noch keine Meilensteine.</Leer>
      )}
      <button className="knopf klein" onClick={() => onOeffnen(null)}>
        <Icon name="plus" gross={14} /> Meilenstein
      </button>
    </Abschnitt>
  );
}

function MeilensteinSheet({ v, m, onZu }: { v: VorhabenDetail; m: VorhabenMeilenstein | null; onZu: () => void }) {
  const [titel, setTitel] = useState(m?.titel ?? '');
  const [datum, setDatum] = useState(m?.datum ?? plusTage(heute(), 14));
  const [notiz, setNotiz] = useState(m?.notiz ?? '');
  const speichern = async () => {
    const body = { titel: titel.trim(), datum, notiz: notiz.trim() };
    const r = m ? await schreibe('PATCH', `/api/vorhaben/${v.id}/meilensteine/${m.id}`, body) : await schreibe('POST', `/api/vorhaben/${v.id}/meilensteine`, body);
    if (r !== null) onZu();
  };
  return (
    <Sheet offen onZu={onZu} titel={m ? 'Meilenstein' : 'Neuer Meilenstein'}>
      <div className="feld">
        <label htmlFor="vh-ms-titel">Titel</label>
        <input id="vh-ms-titel" value={titel} autoFocus maxLength={200} placeholder="z. B. Internes Audit abgeschlossen" onChange={(e) => setTitel(e.target.value)} />
      </div>
      <div className="feld">
        <label htmlFor="vh-ms-datum">Datum</label>
        <input id="vh-ms-datum" type="date" value={datum} onChange={(e) => setDatum(e.target.value)} />
      </div>
      <div className="feld">
        <label htmlFor="vh-ms-notiz">Notiz</label>
        <textarea id="vh-ms-notiz" rows={3} value={notiz} onChange={(e) => setNotiz(e.target.value)} />
      </div>
      <div className="detail-fuss">
        {m && (
          <button
            className="knopf gefahr-leise"
            onClick={async () => {
              if (!confirm(`Meilenstein „${m.titel}“ löschen? Seine Aufgaben bleiben ohne Meilenstein erhalten.`)) return;
              if ((await schreibe('DELETE', `/api/vorhaben/${v.id}/meilensteine/${m.id}`)) !== null) onZu();
            }}
          >
            <Icon name="papierkorb" gross={16} /> Löschen
          </button>
        )}
        <button className="knopf" onClick={onZu}>
          Abbrechen
        </button>
        <button className="knopf primaer" onClick={speichern} disabled={!titel.trim() || !datum}>
          Speichern
        </button>
      </div>
    </Sheet>
  );
}

// ---------- Aufgaben ----------

function Aufgaben({ v, onOeffnen }: { v: VorhabenDetail; onOeffnen: (a: VorhabenAufgabe) => void }) {
  const [erledigteZeigen, setErledigteZeigen] = useState(false);
  const sichtbar = v.aufgaben.filter((a) => erledigteZeigen || istOffen(a.status));
  const nErledigt = v.aufgaben.length - v.aufgaben.filter((a) => istOffen(a.status)).length;
  const gruppen: { key: string; titel: string; mid: number | null; liste: VorhabenAufgabe[] }[] = [
    ...v.meilensteine.map((m) => ({ key: `m${m.id}`, titel: `${m.titel} · ${tagText(m.datum)}`, mid: m.id as number | null, liste: sichtbar.filter((a) => a.meilenstein_id === m.id) })),
    { key: 'ohne', titel: v.meilensteine.length ? 'Ohne Meilenstein' : 'Aufgaben', mid: null, liste: sichtbar.filter((a) => a.meilenstein_id == null) },
  ];
  return (
    <Abschnitt titel="Aufgaben" anzahl={v.offen}>
      {gruppen.map((g) => (
        <div key={g.key} className="vh-gruppe">
          {(v.meilensteine.length > 0 || g.mid !== null) && <h4 className="vh-gruppe-kopf">{g.titel}</h4>}
          {g.liste.length > 0 && (
            <ul className="liste">
              {sortiert(g.liste).map((a) => (
                <AufgabeZeile key={a.id} v={v} a={a} onOeffnen={() => onOeffnen(a)} />
              ))}
            </ul>
          )}
          <SchnellAufgabe v={v} mid={g.mid} />
        </div>
      ))}
      {nErledigt > 0 && (
        <button className="knopf text" onClick={() => setErledigteZeigen(!erledigteZeigen)}>
          {erledigteZeigen ? 'Erledigte ausblenden' : `Erledigte zeigen (${nErledigt})`}
        </button>
      )}
    </Abschnitt>
  );
}

const sortiert = (l: VorhabenAufgabe[]) =>
  [...l].sort((a, b) => Number(!istOffen(a.status)) - Number(!istOffen(b.status)) || (a.faellig ?? '9999').localeCompare(b.faellig ?? '9999') || b.prio - a.prio || a.id - b.id);

function AufgabeZeile({ v, a, onOeffnen }: { v: VorhabenDetail; a: VorhabenAufgabe; onOeffnen: () => void }) {
  const t = heute();
  const erledigt = !istOffen(a.status);
  const ueber = !erledigt && a.faellig !== null && a.faellig < t;
  // Abnahme: von einer eingebundenen Person als erledigt gemeldet; der Haken nimmt ab
  const gemeldet = !erledigt && !!a.gemeldet_at;
  return (
    <li className={`zeile ${erledigt ? 'zeile-erledigt' : ''} ${gemeldet ? 'zeile-gemeldet' : ''}`}>
      <button
        className={`haken ${erledigt ? 'an' : ''}`}
        aria-label={erledigt ? 'Wieder öffnen' : gemeldet ? 'Abnehmen' : 'Erledigt'}
        onClick={() =>
          gemeldet
            ? schreibe('POST', `/api/vorhaben/${v.id}/aufgaben/${a.id}/abnehmen`)
            : schreibe('PATCH', `/api/vorhaben/${v.id}/aufgaben/${a.id}`, { status: erledigt ? 'offen' : 'erledigt' })
        }
      >
        <Icon name="check" gross={16} />
      </button>
      <button className="zeile-text" onClick={onOeffnen}>
        <span className="zeile-titel">{a.titel}</span>
        <span className="zeile-meta">
          {gemeldet && (
            <span className="chip chip-gemeldet" title="Als erledigt gemeldet. Abnehmen oder zurückgeben.">
              <Icon name="check" gross={12} /> erledigt gemeldet{a.gemeldet_von ? ` · ${a.gemeldet_von}` : ''}
            </span>
          )}
          {a.prio > 0 && <span className="chip chip-prio">{a.prio === 2 ? '!!' : '!'}</span>}
          {a.faellig && !erledigt && (
            <span className={`chip ${ueber ? 'chip-warn' : ''}`}>
              <Icon name="kalender" gross={12} /> {datumText(a.faellig, t)}
            </span>
          )}
          {a.zustaendig_name && (
            <span className={`chip ${a.zustaendig_id === v.ich ? '' : 'chip-leise'}`} title={a.zustaendig_person_id != null ? 'Person ohne Konto, über ihren Zugang für Tools' : undefined}>
              <Icon name="person" gross={12} /> {a.zustaendig_id === v.ich ? 'ich' : a.zustaendig_name}
              {a.zustaendig_person_id != null ? ' · Tool' : ''}
            </span>
          )}
          {a.status === 'wartet' && <span className="chip chip-wartet">wartet</span>}
          {a.status === 'verworfen' && <span className="chip chip-leise">verworfen</span>}
        </span>
      </button>
    </li>
  );
}

/** Mitglieder und eingebundene Personen des Vorhabens für die Kurzschrift */
function beteiligteVon(v: VorhabenDetail): VorhabenBeteiligter[] {
  return [
    ...v.mitglieder_liste.map((m) => ({ art: 'mitglied' as const, id: m.user_id, name: m.name })),
    ...v.personen_liste.map((p) => ({ art: 'person' as const, id: p.person_id, name: p.name })),
  ];
}

/** Schnellerfassung mit derselben Kurzschrift wie überall: „>Martina Lagebild bis fr !“ */
function SchnellAufgabe({ v, mid }: { v: VorhabenDetail; mid: number | null }) {
  const [text, setText] = useState('');
  const t = heute();
  const vorschau = useMemo(() => (text.trim() ? parseVorhabenKurzschrift(text, beteiligteVon(v), t, rollenDefs()) : null), [text, v, t]);
  const anlegen = async () => {
    const kurzschrift = text.trim();
    if (!kurzschrift) return;
    if ((await schreibe('POST', `/api/vorhaben/${v.id}/aufgaben`, { kurzschrift, meilenstein_id: mid })) !== null) setText('');
  };
  const zust = vorschau?.zustaendig?.name ?? vorschau?.zustaendig_frei ?? null;
  return (
    <div className="vh-schnell-block">
      <div className="mit-knopf vh-schnell">
        <input
          value={text}
          placeholder="Neue Aufgabe … z. B. >Martina Lagebild bis fr !"
          aria-label="Neue gemeinsame Aufgabe (Kurzschrift)"
          enterKeyHint="done"
          onChange={(e) => setText(e.target.value)}
          onKeyDown={(e) => e.key === 'Enter' && anlegen()}
        />
        <button className="knopf klein" onClick={anlegen} disabled={!text.trim()}>
          Anlegen
        </button>
      </div>
      {vorschau && (zust || vorschau.faellig || vorschau.prio > 0) && (
        <p className="zeile-meta vh-vorschau">
          <b>{vorschau.titel}</b>
          {zust && (
            <span className={`chip ${vorschau.zustaendig ? '' : 'chip-leise'}`} title={vorschau.zustaendig ? undefined : 'kein Mitglied und keine eingebundene Person: wird als Name eingetragen'}>
              <Icon name="person" gross={12} /> {zust}
              {vorschau.zustaendig?.art === 'person' ? ' · Tool' : ''}
            </span>
          )}
          {vorschau.faellig && (
            <span className="chip">
              <Icon name="kalender" gross={12} /> {datumText(vorschau.faellig, t)}
            </span>
          )}
          {vorschau.prio > 0 && <span className="chip chip-prio">{vorschau.prio === 2 ? '!!' : '!'}</span>}
        </p>
      )}
    </div>
  );
}

function AufgabeSheet({ v, a, onZu }: { v: VorhabenDetail; a: VorhabenAufgabe; onZu: () => void }) {
  const [titel, setTitel] = useState(a.titel);
  const [notiz, setNotiz] = useState(a.notiz);
  const [faellig, setFaellig] = useState(a.faellig ?? '');
  const [prio, setPrio] = useState<0 | 1 | 2>(a.prio);
  const [status, setStatus] = useState<VorhabenAufgabeStatus>(a.status);
  const [mid, setMid] = useState(a.meilenstein_id == null ? '' : String(a.meilenstein_id));
  // Zuständig: Mitglied (u<id>), eingebundene Person ohne Konto (p<id>), frei eingetragener Name („frei“) oder niemand („“)
  const [zust, setZust] = useState(
    a.zustaendig_id != null ? `u${a.zustaendig_id}` : a.zustaendig_person_id != null ? `p${a.zustaendig_person_id}` : a.zustaendig_name ? 'frei' : '',
  );
  const [frei, setFrei] = useState(a.zustaendig_id == null && a.zustaendig_person_id == null ? a.zustaendig_name : '');
  const [grund, setGrund] = useState('');
  const [zurueck, setZurueck] = useState(false);
  const gemeldet = istOffen(a.status) && !!a.gemeldet_at;
  const speichern = async () => {
    const body = {
      titel: titel.trim(),
      notiz,
      faellig: faellig || null,
      prio,
      status,
      meilenstein_id: mid ? Number(mid) : null,
      ...(zust.startsWith('u')
        ? { zustaendig_id: Number(zust.slice(1)) }
        : zust.startsWith('p')
          ? { zustaendig_person_id: Number(zust.slice(1)) }
          : { zustaendig_id: null, zustaendig_person_id: null, zustaendig_name: zust === 'frei' ? frei.trim() : '' }),
    };
    // unveränderte Zuständigkeit nicht mitschicken: das würde eine offene Meldung zur Abnahme beenden
    const vorher = a.zustaendig_id != null ? `u${a.zustaendig_id}` : a.zustaendig_person_id != null ? `p${a.zustaendig_person_id}` : null;
    if (vorher && zust === vorher) {
      delete (body as Record<string, unknown>).zustaendig_id;
      delete (body as Record<string, unknown>).zustaendig_person_id;
    }
    if (status === a.status) delete (body as Record<string, unknown>).status;
    if ((await schreibe('PATCH', `/api/vorhaben/${v.id}/aufgaben/${a.id}`, body)) !== null) onZu();
  };
  return (
    <Sheet offen onZu={onZu} titel="Gemeinsame Aufgabe">
      {gemeldet && (
        <div className="abnahme-box" role="note">
          <Icon name="check" gross={18} />
          <div className="abnahme-inhalt">
            <p>
              <b>Erledigt gemeldet</b>
              {a.gemeldet_von ? ` von ${a.gemeldet_von}` : ''} am {new Date(a.gemeldet_at!).toLocaleDateString('de-DE')}. Prüfe das Ergebnis und nimm die Aufgabe ab, oder gib sie mit einem Hinweis zurück.
            </p>
            {zurueck ? (
              <div className="abnahme-zurueck">
                <textarea value={grund} rows={2} maxLength={2000} placeholder="Was fehlt noch? (steht im Verlauf des Vorhabens)" onChange={(e) => setGrund(e.target.value)} autoFocus />
                <div className="abnahme-knoepfe">
                  <button
                    className="knopf"
                    onClick={async () => {
                      if ((await schreibe('POST', `/api/vorhaben/${v.id}/aufgaben/${a.id}/zurueckgeben`, { grund: grund.trim() })) !== null) onZu();
                    }}
                  >
                    Zurückgeben
                  </button>
                  <button className="knopf text" onClick={() => setZurueck(false)}>
                    Abbrechen
                  </button>
                </div>
              </div>
            ) : (
              <div className="abnahme-knoepfe">
                <button
                  className="knopf primaer"
                  onClick={async () => {
                    if ((await schreibe('POST', `/api/vorhaben/${v.id}/aufgaben/${a.id}/abnehmen`)) !== null) onZu();
                  }}
                >
                  <Icon name="check" gross={16} /> Abnehmen
                </button>
                <button className="knopf" onClick={() => setZurueck(true)}>
                  Zurückgeben …
                </button>
              </div>
            )}
          </div>
        </div>
      )}
      <div className="feld">
        <label htmlFor="vh-a-titel">Titel</label>
        <input id="vh-a-titel" value={titel} maxLength={500} onChange={(e) => setTitel(e.target.value)} />
      </div>
      <div className="vh-zwei">
        <div className="feld">
          <label htmlFor="vh-a-zust">Zuständig</label>
          <select id="vh-a-zust" value={zust} onChange={(e) => setZust(e.target.value)}>
            <option value="">niemand</option>
            {v.mitglieder_liste.map((m) => (
              <option key={m.user_id} value={`u${m.user_id}`}>
                {m.user_id === v.ich ? `ich (${m.name})` : m.name}
              </option>
            ))}
            {v.personen_liste.map((p) => (
              <option key={`p${p.person_id}`} value={`p${p.person_id}`}>
                {p.name} (Tool)
              </option>
            ))}
            <option value="frei">anderer Name …</option>
          </select>
        </div>
        {zust === 'frei' && (
          <div className="feld">
            <label htmlFor="vh-a-frei">Name</label>
            <input id="vh-a-frei" value={frei} maxLength={100} placeholder="z. B. Externe Beratung" onChange={(e) => setFrei(e.target.value)} />
          </div>
        )}
        <div className="feld">
          <label htmlFor="vh-a-faellig">Fällig</label>
          <input id="vh-a-faellig" type="date" value={faellig} onChange={(e) => setFaellig(e.target.value)} />
        </div>
        <div className="feld">
          <label htmlFor="vh-a-prio">Priorität</label>
          <select id="vh-a-prio" value={prio} onChange={(e) => setPrio(Number(e.target.value) as 0 | 1 | 2)}>
            <option value={0}>normal</option>
            <option value={1}>! wichtig</option>
            <option value={2}>!! sehr wichtig</option>
          </select>
        </div>
        <div className="feld">
          <label htmlFor="vh-a-status">Status</label>
          <select id="vh-a-status" value={status} onChange={(e) => setStatus(e.target.value as VorhabenAufgabeStatus)}>
            {(Object.keys(STATUS_TEXT) as VorhabenAufgabeStatus[]).map((s) => (
              <option key={s} value={s}>
                {STATUS_TEXT[s]}
              </option>
            ))}
          </select>
        </div>
        <div className="feld">
          <label htmlFor="vh-a-ms">Meilenstein</label>
          <select id="vh-a-ms" value={mid} onChange={(e) => setMid(e.target.value)}>
            <option value="">ohne</option>
            {v.meilensteine.map((m) => (
              <option key={m.id} value={m.id}>
                {m.titel}
              </option>
            ))}
          </select>
        </div>
      </div>
      <div className="feld">
        <label htmlFor="vh-a-notiz">Notiz</label>
        <textarea id="vh-a-notiz" rows={4} value={notiz} onChange={(e) => setNotiz(e.target.value)} />
      </div>
      <p className="leise klein-text">Alle Mitglieder des Vorhabens sehen und ändern diese Aufgabe.</p>
      <div className="detail-fuss">
        <button
          className="knopf gefahr-leise"
          onClick={async () => {
            if (!confirm(`Aufgabe „${a.titel}“ für alle Mitglieder löschen?`)) return;
            if ((await schreibe('DELETE', `/api/vorhaben/${v.id}/aufgaben/${a.id}`)) !== null) onZu();
          }}
        >
          <Icon name="papierkorb" gross={16} /> Löschen
        </button>
        <button className="knopf" onClick={onZu}>
          Abbrechen
        </button>
        <button className="knopf primaer" onClick={speichern} disabled={!titel.trim() || (zust === 'frei' && !frei.trim())}>
          Speichern
        </button>
      </div>
    </Sheet>
  );
}

// ---------- Mitglieder ----------

/**
 * Eigene Personen mit gültigem Schlüssel (Zugang für Tools) einbinden: Sie haben kein Konto in der App, rufen das
 * Vorhaben aber über ihren Schlüssel per API oder MCP ab, melden eigene Aufgaben als erledigt und kommentieren.
 */
function PersonenEinbinden({ v }: { v: VorhabenDetail }) {
  const an = useFunktion('personenzugang');
  const { daten } = useDaten<{ id: number; name: string }[]>(an ? '/api/vorhaben/personen-auswahl' : null);
  const [wahl, setWahl] = useState('');
  const frei = (daten ?? []).filter((p) => !v.personen_liste.some((x) => x.person_id === p.id));
  if (!an || !frei.length) return null;
  return (
    <div className="feld vh-personen-einbinden">
      <label htmlFor="vh-person">Person mit Zugang für Tools einbinden</label>
      <div className="mit-knopf">
        <select id="vh-person" value={wahl} onChange={(e) => setWahl(e.target.value)}>
          <option value="">Person wählen …</option>
          {frei.map((p) => (
            <option key={p.id} value={p.id}>
              {p.name}
            </option>
          ))}
        </select>
        <button
          className="knopf klein"
          disabled={!wahl}
          onClick={async () => {
            if ((await schreibe('POST', `/api/vorhaben/${v.id}/personen`, { person_id: Number(wahl) })) !== null) setWahl('');
          }}
        >
          Einbinden
        </button>
      </div>
      <p className="hinweis">Nur deine Personen mit gültigem Schlüssel. Sie rufen das Vorhaben per API oder MCP ab, melden ihre Aufgaben als erledigt (zur Abnahme) und kommentieren.</p>
    </div>
  );
}

function Mitglieder({ v }: { v: VorhabenDetail }) {
  const verantwortlich = v.rolle === 'verantwortlich';
  const [suche, setSuche] = useState('');
  const [treffer, setTreffer] = useState<{ id: number; anzeigename: string }[]>([]);
  useEffect(() => {
    if (suche.trim().length < 2) {
      setTreffer([]);
      return;
    }
    let aktiv = true;
    const z = setTimeout(() => {
      sucheKollegen(suche).then(
        (l) => aktiv && setTreffer(l.filter((x) => !v.mitglieder_liste.some((m) => m.user_id === x.id))),
        () => aktiv && setTreffer([]),
      );
    }, 250);
    return () => {
      aktiv = false;
      clearTimeout(z);
    };
  }, [suche, v.mitglieder_liste]);

  return (
    <Abschnitt titel="Mitglieder" anzahl={v.mitglieder_liste.length}>
      <ul className="liste">
        {v.mitglieder_liste.map((m) => (
          <li key={m.user_id} className="zeile vh-mitglied">
            <span className="zeile-text vh-kein-klick">
              <span className="zeile-titel">
                {m.name}
                {m.user_id === v.ich ? ' (ich)' : ''}
              </span>
              <span className="zeile-meta">
                {m.verantwortlich && <span className="chip">verantwortlich</span>}
                <span className="chip chip-leise">seit {tagText(m.seit.slice(0, 10))}</span>
              </span>
            </span>
            {verantwortlich && !m.verantwortlich && (
              <span className="zeile-aktionen">
                <button
                  className="knopf klein"
                  title="Verantwortung übergeben"
                  onClick={async () => {
                    const ok = await frage('Verantwortung übergeben?', `${m.name} wird verantwortlich und kann das Vorhaben löschen und Mitglieder verwalten. Du bleibst Mitglied.`, [
                      { wert: 'ja', label: 'Übergeben', primaer: true },
                    ]);
                    if (ok) await schreibe('POST', `/api/vorhaben/${v.id}/uebergeben`, { user_id: m.user_id });
                  }}
                >
                  Übergeben
                </button>
                <button
                  className="icon-knopf leise"
                  aria-label={`${m.name} entfernen`}
                  onClick={async () => {
                    if (confirm(`${m.name} aus dem Vorhaben entfernen? Seine Aufgaben behalten den Namen als freien Eintrag.`))
                      await schreibe('DELETE', `/api/vorhaben/${v.id}/mitglieder/${m.user_id}`);
                  }}
                >
                  <Icon name="x" gross={14} />
                </button>
              </span>
            )}
          </li>
        ))}
        {v.personen_liste.map((p) => (
          <li key={`p${p.person_id}`} className="zeile vh-mitglied">
            <span className="zeile-text vh-kein-klick">
              <span className="zeile-titel">{p.name}</span>
              <span className="zeile-meta">
                <span className="chip" title="Ohne eigenes Konto: ruft das Vorhaben mit ihrem Schlüssel per API oder MCP ab und meldet zurück">
                  <Icon name="kette" gross={12} /> Zugang für Tools
                </span>
                <span className="chip chip-leise">über {p.eingebunden_von === v.ich ? 'mich' : p.eingebunden_von_name}</span>
                <span className="chip chip-leise">seit {tagText(p.seit.slice(0, 10))}</span>
              </span>
            </span>
            {(p.eingebunden_von === v.ich || verantwortlich) && (
              <span className="zeile-aktionen">
                <button
                  className="icon-knopf leise"
                  aria-label={`${p.name} entfernen`}
                  onClick={async () => {
                    if (confirm(`${p.name} aus dem Vorhaben entfernen? Ihre Aufgaben behalten den Namen als freien Eintrag, ihr Zugang sieht das Vorhaben nicht mehr.`))
                      await schreibe('DELETE', `/api/vorhaben/${v.id}/personen/${p.person_id}`);
                  }}
                >
                  <Icon name="x" gross={14} />
                </button>
              </span>
            )}
          </li>
        ))}
      </ul>
      <PersonenEinbinden v={v} />
      {verantwortlich ? (
        <div className="feld vh-mitglied-suche">
          <label htmlFor="vh-suche">Kollegen hinzufügen</label>
          <input id="vh-suche" type="search" value={suche} placeholder="Anzeigename, mindestens 2 Zeichen" onChange={(e) => setSuche(e.target.value)} />
          {treffer.length > 0 && (
            <ul className="liste vh-treffer">
              {treffer.map((x) => (
                <li key={x.id} className="zeile">
                  <button
                    className="zeile-text"
                    onClick={async () => {
                      if ((await schreibe('POST', `/api/vorhaben/${v.id}/mitglieder`, { user_id: x.id })) !== null) setSuche('');
                    }}
                  >
                    <span className="zeile-titel">
                      <Icon name="plus" gross={14} /> {x.anzeigename}
                    </span>
                  </button>
                </li>
              ))}
            </ul>
          )}
          <p className="hinweis">Nur Kollegen, die im Konto „Aufgaben von Kollegen empfangen“ eingeschaltet haben.</p>
        </div>
      ) : (
        <button
          className="knopf klein"
          onClick={async () => {
            if (!confirm(`Aus dem Vorhaben „${v.name}“ austreten? Du siehst es danach nicht mehr.`)) return;
            if ((await schreibe('DELETE', `/api/vorhaben/${v.id}/mitglieder/${v.ich}`)) !== null) navigiere('/vorhaben');
          }}
        >
          Austreten
        </button>
      )}
    </Abschnitt>
  );
}

// ---------- Verlauf ----------

function Verlauf({ v }: { v: VorhabenDetail }) {
  const [art, setArt] = useState<'notiz' | 'entscheidung'>('notiz');
  const [text, setText] = useState('');
  const [begruendung, setBegruendung] = useState('');
  const [entschiedenVon, setEntschiedenVon] = useState('');
  const [alle, setAlle] = useState(false);
  const eintragen = async () => {
    const body = art === 'entscheidung' ? { art, text: text.trim(), begruendung: begruendung.trim(), entschieden_von: entschiedenVon.trim() } : { art, text: text.trim() };
    if ((await schreibe('POST', `/api/vorhaben/${v.id}/verlauf`, body)) === null) return;
    setText('');
    setBegruendung('');
    setEntschiedenVon('');
  };
  const liste = alle ? v.verlauf : v.verlauf.slice(0, 15);
  return (
    <Abschnitt titel="Verlauf" anzahl={v.verlauf.length}>
      <div className="segmente vh-art" role="group" aria-label="Art des Eintrags">
        <button className={`segment ${art === 'notiz' ? 'an' : ''}`} aria-pressed={art === 'notiz'} onClick={() => setArt('notiz')}>
          Notiz
        </button>
        <button className={`segment ${art === 'entscheidung' ? 'an' : ''}`} aria-pressed={art === 'entscheidung'} onClick={() => setArt('entscheidung')}>
          Entscheidung
        </button>
      </div>
      <div className="feld">
        <textarea
          rows={2}
          value={text}
          aria-label={art === 'notiz' ? 'Notiz' : 'Entscheidung'}
          placeholder={art === 'notiz' ? 'Stand, Ergebnis, Rückmeldung …' : 'Was wurde entschieden?'}
          onChange={(e) => setText(e.target.value)}
        />
      </div>
      {art === 'entscheidung' && (
        <>
          <div className="feld">
            <input value={begruendung} aria-label="Begründung" placeholder="Begründung" onChange={(e) => setBegruendung(e.target.value)} />
          </div>
          <div className="feld">
            <input value={entschiedenVon} aria-label="Entschieden von" placeholder="Entschieden von (z. B. Lenkungskreis)" maxLength={200} onChange={(e) => setEntschiedenVon(e.target.value)} />
          </div>
        </>
      )}
      <button className="knopf klein" onClick={eintragen} disabled={!text.trim()}>
        Eintragen
      </button>
      <ul className="vh-verlauf">
        {liste.map((l) => (
          <VerlaufEintrag key={l.id} v={v} l={l} />
        ))}
      </ul>
      {v.verlauf.length > 15 && (
        <button className="knopf text" onClick={() => setAlle(!alle)}>
          {alle ? 'Weniger zeigen' : `Alle ${v.verlauf.length} zeigen`}
        </button>
      )}
    </Abschnitt>
  );
}

function VerlaufEintrag({ v, l }: { v: VorhabenDetail; l: VorhabenVerlauf }) {
  const loeschbar = l.user_id === v.ich && (l.art === 'notiz' || l.art === 'entscheidung');
  return (
    <li className={`vh-eintrag vh-eintrag-${l.art}`}>
      <div className="vh-eintrag-kopf">
        <time>{tagText(l.datum)}</time>
        <span>{l.autor}</span>
        {l.art === 'entscheidung' && <span className="chip">Entscheidung</span>}
        {loeschbar && (
          <button
            className="icon-knopf leise"
            aria-label="Eintrag löschen"
            onClick={async () => {
              if (confirm('Eintrag löschen?')) await schreibe('DELETE', `/api/vorhaben/${v.id}/verlauf/${l.id}`);
            }}
          >
            <Icon name="x" gross={14} />
          </button>
        )}
      </div>
      <p className={l.art === 'system' || l.art === 'status' ? 'leise' : ''}>{l.text}</p>
      {l.art === 'entscheidung' && (l.begruendung || l.entschieden_von) && (
        <p className="leise klein-text">
          {l.begruendung && <>Begründung: {l.begruendung}</>}
          {l.begruendung && l.entschieden_von && ' · '}
          {l.entschieden_von && <>entschieden von {l.entschieden_von}</>}
        </p>
      )}
    </li>
  );
}

// ---------- Heute ----------

/** Abschnitt auf „Heute“: fällige und überfällige Vorhaben-Aufgaben, für die ich zuständig bin. */
export function HeuteVorhaben() {
  const t = heute();
  const { daten } = useDaten<MeineVorhabenAufgabe[]>(`/api/vorhaben/meine-aufgaben?bis=${plusTage(t, 7)}`);
  if (!daten?.length) return null;
  return (
    <Abschnitt titel="Vorhaben: bald fällig" anzahl={daten.length}>
      <ul className="liste">
        {daten.map((a) => (
          <MeineZeile key={a.id} a={a} />
        ))}
      </ul>
    </Abschnitt>
  );
}

function MeineZeile({ a }: { a: MeineVorhabenAufgabe }) {
  const t = heute();
  const ueber = a.faellig !== null && a.faellig < t;
  return (
    <li className="zeile">
      <button className="haken" aria-label="Erledigt" onClick={() => schreibe('PATCH', `/api/vorhaben/${a.vorhaben_id}/aufgaben/${a.id}`, { status: 'erledigt' })}>
        <Icon name="check" gross={16} />
      </button>
      <button className="zeile-text" onClick={() => navigiere(`/vorhaben/${a.vorhaben_id}`)}>
        <span className="zeile-titel">{a.titel}</span>
        <span className="zeile-meta">
          <VorhabenChip id={a.vorhaben_id} name={a.vorhaben_name} />
          {a.prio > 0 && <span className="chip chip-prio">{a.prio === 2 ? '!!' : '!'}</span>}
          {a.faellig && (
            <span className={`chip ${ueber ? 'chip-warn' : ''}`}>
              <Icon name="kalender" gross={12} /> {datumText(a.faellig, t)}
            </span>
          )}
        </span>
      </button>
    </li>
  );
}

// ---------- Gesprächsmodus ----------

/** Block im Gesprächsmodus: Stand der Vorhaben, an denen die Person bzw. Runde beteiligt ist. */
export function GespraechVorhaben({ personId }: { personId: number }) {
  const { daten } = useDaten<VorhabenKurz[]>(`/api/vorhaben?person=${personId}`);
  if (!daten?.length) return null;
  return (
    <Abschnitt titel="Vorhaben" anzahl={daten.length}>
      <ul className="liste vh-gespraech">
        {daten.map((v) => (
          <GespraechVorhabenZeile key={v.id} v={v} />
        ))}
      </ul>
    </Abschnitt>
  );
}

function GespraechVorhabenZeile({ v }: { v: VorhabenKurz }) {
  const t = heute();
  // überfällige Aufgaben nur laden, wenn es welche gibt
  const { daten } = useDaten<VorhabenDetail>(v.ueberfaellig ? `/api/vorhaben/${v.id}` : null);
  const ueber = (daten?.aufgaben ?? []).filter((a) => istOffen(a.status) && a.faellig !== null && a.faellig < t).slice(0, 3);
  const ms = v.naechster_meilenstein;
  return (
    <li className="zeile vh-zeile">
      <AmpelPunkt ampel={v.ampel} gross />
      <button className="zeile-text" onClick={() => navigiere(`/vorhaben/${v.id}`)}>
        <span className="zeile-titel">{v.name}</span>
        <span className="zeile-meta">
          {ms && (
            <span className={`chip ${ms.datum < t ? 'chip-warn' : ''}`}>
              <Icon name="ziel" gross={12} /> {ms.titel} · {datumText(ms.datum, t)}
            </span>
          )}
          <span className="chip chip-leise">{v.offen} offen</span>
          {v.ueberfaellig > 0 && <span className="chip chip-warn">{v.ueberfaellig} überfällig</span>}
          {v.ampel_manuell && v.ampel_kommentar && <span className="chip chip-leise">Ampel: {v.ampel_kommentar}</span>}
        </span>
        {ueber.length > 0 && (
          <ul className="vh-ueber-liste">
            {ueber.map((a) => (
              <li key={a.id}>
                {a.titel}
                {a.zustaendig_name ? ` · ${a.zustaendig_name}` : ''} · {datumText(a.faellig, t)}
              </li>
            ))}
          </ul>
        )}
      </button>
    </li>
  );
}

// ---------- Kalender ----------

interface KalVorhaben {
  aufgaben: Map<string, MeineVorhabenAufgabe[]>;
  meilensteine: Map<string, KalenderMeilenstein[]>;
}
const LEER: KalVorhaben = { aufgaben: new Map(), meilensteine: new Map() };
const KalKontext = createContext<KalVorhaben>(LEER);

function nachTag<T extends { datum?: string; faellig?: string | null }>(liste: T[], datum: (x: T) => string): Map<string, T[]> {
  const m = new Map<string, T[]>();
  for (const x of liste) {
    const d = datum(x);
    m.set(d, [...(m.get(d) ?? []), x]);
  }
  return m;
}

/**
 * Stellt dem Kalender meine Vorhaben-Fälligkeiten und die Meilensteine meiner aktiven Vorhaben bereit
 * (rund um den angezeigten Monat). Nur sichtbar mit eingeschalteter Funktion „Vorhaben“.
 */
export function VorhabenKalender({ datum, children }: { datum: string; children: ReactNode }) {
  const an = useFunktion('vorhaben');
  const anker = `${datum.slice(0, 7)}-01`;
  const { daten } = useDaten<{ aufgaben: MeineVorhabenAufgabe[]; meilensteine: KalenderMeilenstein[] }>(
    an ? `/api/vorhaben/kalender?von=${plusTage(anker, -45)}&bis=${plusTage(anker, 90)}` : null,
  );
  const wert = useMemo<KalVorhaben>(
    () => (daten ? { aufgaben: nachTag(daten.aufgaben, (a) => a.faellig!), meilensteine: nachTag(daten.meilensteine, (m) => m.datum) } : LEER),
    [daten],
  );
  return <KalKontext.Provider value={wert}>{children}</KalKontext.Provider>;
}

function useKal(tag: string) {
  const k = useContext(KalKontext);
  return { aufgaben: k.aufgaben.get(tag) ?? [], meilensteine: k.meilensteine.get(tag) ?? [] };
}

/** Anzahl der Vorhaben-Einträge je Tag (Agenda und Tagesabschnitte zeigen Tage auch nur mit ihnen). */
export function useVorhabenAnzahl(): (tag: string) => number {
  const k = useContext(KalKontext);
  return (tag: string) => (k.aufgaben.get(tag)?.length ?? 0) + (k.meilensteine.get(tag)?.length ?? 0);
}

/** Chips eines Tages in Monat und Woche (nicht ziehbar; Antippen öffnet das Vorhaben). */
export function VorhabenChips({ tag, lang = false }: { tag: string; lang?: boolean }) {
  const { aufgaben, meilensteine } = useKal(tag);
  const chip = (key: string, vid: number, icon: string, text: string, titel: string, extra = '') => (
    <button
      key={key}
      type="button"
      className={`kal-chip kal-vorhaben ${extra} ${lang ? 'kal-chip-lang' : ''}`}
      title={titel}
      aria-label={titel}
      onClick={(ev) => {
        ev.stopPropagation();
        navigiere(`/vorhaben/${vid}`);
      }}
    >
      <Icon name={icon} gross={11} />
      <span>{text}</span>
    </button>
  );
  return (
    <>
      {meilensteine.map((m) =>
        chip(`m${m.id}`, m.vorhaben_id, 'ziel', m.titel, `Meilenstein „${m.titel}“ · Vorhaben ${m.vorhaben_name}${m.erledigt ? ' (erreicht)' : ''}`, `kal-meilenstein ${m.erledigt ? 'kal-erreicht' : ''}`),
      )}
      {aufgaben.map((a) => chip(`a${a.id}`, a.vorhaben_id, 'vorhaben', a.titel, `${a.titel} · Vorhaben ${a.vorhaben_name}`))}
    </>
  );
}

/** Punkt im kompakten Monat (iPhone), wenn der Tag Vorhaben-Einträge hat. */
export function VorhabenPunkt({ tag }: { tag: string }) {
  const { aufgaben, meilensteine } = useKal(tag);
  return aufgaben.length || meilensteine.length ? <i className="kal-punkt kal-vorhaben-punkt" /> : null;
}

/** Liste eines Tages (Agenda, Wochenliste, Tag-Sheet). */
export function VorhabenListe({ tag }: { tag: string }) {
  const { aufgaben, meilensteine } = useKal(tag);
  if (!aufgaben.length && !meilensteine.length) return null;
  return (
    <ul className="liste kal-liste kal-vorhaben-liste" onClick={(ev) => ev.stopPropagation()}>
      {meilensteine.map((m) => (
        <li key={`m${m.id}`} className="zeile kal-zeile">
          <button className="zeile-text" onClick={() => navigiere(`/vorhaben/${m.vorhaben_id}`)}>
            <span className="zeile-titel">
              <Icon name="ziel" gross={14} /> {m.titel}
            </span>
            <span className="zeile-meta">
              <span className="chip kal-art-chip kal-art-vorhaben">Meilenstein</span>
              <span className="chip chip-leise">{m.vorhaben_name}</span>
              {m.erledigt && <span className="chip chip-leise">erreicht</span>}
            </span>
          </button>
        </li>
      ))}
      {aufgaben.map((a) => (
        <li key={`a${a.id}`} className="zeile kal-zeile">
          <button className="zeile-text" onClick={() => navigiere(`/vorhaben/${a.vorhaben_id}`)}>
            <span className="zeile-titel">{a.titel}</span>
            <span className="zeile-meta">
              <span className="chip kal-art-chip kal-art-vorhaben">Vorhaben</span>
              <span className="chip chip-leise">{a.vorhaben_name}</span>
            </span>
          </button>
        </li>
      ))}
    </ul>
  );
}

// ---------- Ins Vorhaben verschieben (Aufgaben-Detail) ----------

/** Knopf im Aufgaben-Detail: eigene Aufgabe als gemeinsame Aufgabe in ein Vorhaben verschieben. */
export function InsVorhabenKnopf({ a, onFertig }: { a: Aufgabe; onFertig: () => void }) {
  const [offen, setOffen] = useState(false);
  if (a.vertraulich || a.status === 'erledigt' || a.status === 'verworfen') return null;
  return (
    <>
      <button className="knopf" onClick={() => setOffen(true)} title="Als gemeinsame Aufgabe in ein Vorhaben verschieben">
        <Icon name="vorhaben" gross={16} /> Ins Vorhaben
      </button>
      {offen && <InsVorhabenSheet a={a} onZu={() => setOffen(false)} onFertig={onFertig} />}
    </>
  );
}

function InsVorhabenSheet({ a, onZu, onFertig }: { a: Aufgabe; onZu: () => void; onFertig: () => void }) {
  const { daten } = useDaten<VorhabenKurz[]>('/api/vorhaben?status=aktiv');
  const [vid, setVid] = useState<number | null>(null);
  const { daten: detail } = useDaten<VorhabenDetail>(vid ? `/api/vorhaben/${vid}` : null);
  const [mid, setMid] = useState('');
  const verschieben = async () => {
    if (!vid) return;
    const r = await schreibe('POST', `/api/aufgaben/${a.id}/ins-vorhaben`, { vorhaben_id: vid, ...(mid ? { meilenstein_id: Number(mid) } : {}) });
    if (r === null) return;
    onZu();
    onFertig();
    await laden();
    melde(`„${a.titel}“ liegt jetzt im Vorhaben.`, 'info', { label: 'Öffnen', ausfuehren: () => navigiere(`/vorhaben/${vid}`) });
  };
  return (
    <Sheet offen onZu={onZu} titel="Ins Vorhaben verschieben">
      <p className="hinweis">
        Die Aufgabe wird eine gemeinsame Aufgabe im Vorhaben (Titel, Notiz, Fälligkeit und Priorität; zuständig: du) und verschwindet aus deinen eigenen Listen. Alle Mitglieder sehen sie. Ihr
        bisheriger Verlauf bleibt privat und wird mit der eigenen Aufgabe gelöscht.
      </p>
      {!daten && <p className="leise">lädt …</p>}
      {daten && !daten.length && <Leer>Du bist in keinem aktiven Vorhaben. Lege zuerst eins unter „Vorhaben“ an.</Leer>}
      {daten && daten.length > 0 && (
        <>
          <div className="feld">
            <label htmlFor="vh-ziel-vorhaben">Vorhaben</label>
            <select
              id="vh-ziel-vorhaben"
              value={vid ?? ''}
              onChange={(e) => {
                setVid(e.target.value ? Number(e.target.value) : null);
                setMid('');
              }}
            >
              <option value="">bitte wählen</option>
              {daten.map((v) => (
                <option key={v.id} value={v.id}>
                  {v.name}
                </option>
              ))}
            </select>
          </div>
          {detail && detail.id === vid && detail.meilensteine.length > 0 && (
            <div className="feld">
              <label htmlFor="vh-ziel-ms">Meilenstein</label>
              <select id="vh-ziel-ms" value={mid} onChange={(e) => setMid(e.target.value)}>
                <option value="">ohne</option>
                {detail.meilensteine
                  .filter((m) => m.erledigt_at == null)
                  .map((m) => (
                    <option key={m.id} value={m.id}>
                      {m.titel} · {tagText(m.datum)}
                    </option>
                  ))}
              </select>
            </div>
          )}
        </>
      )}
      <div className="detail-fuss">
        <button className="knopf" onClick={onZu}>
          Abbrechen
        </button>
        <button className="knopf primaer" onClick={verschieben} disabled={!vid}>
          Verschieben
        </button>
      </div>
    </Sheet>
  );
}
