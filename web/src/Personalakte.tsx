// Personalakte je Mitarbeiter: Ziele mit Status, Feedback, Notizen, Entwicklung.
// Immer geschützt: ohne Augen-Schalter (oben rechts) nur die Anzahl; Inhalte werden erst geladen,
// wenn der Schalter an ist, und beim Ausschalten wieder verworfen.

import { useCallback, useEffect, useState, type FormEvent } from 'react';
import { istRunde, type Person } from '../../shared/types.ts';
import { api, melde, useZustand, zeigeVertrauliches } from './store.ts';
import { Abschnitt, frage, Icon, Leer, Sheet } from './ui.tsx';
import './personalakte.css';

type Art = 'ziel' | 'feedback' | 'notiz' | 'entwicklung';
type ZielStatus = 'offen' | 'erreicht' | 'teilweise' | 'verfehlt';

interface Eintrag {
  id: number;
  person_id: number;
  art: Art;
  datum: string;
  status: ZielStatus | null;
  titel: string;
  text: string;
  created_at: string;
  updated_at: string;
}
interface Anzahl {
  gesamt: number;
  je_art: Record<Art, number>;
}

const ARTEN: { art: Art; name: string; mehrzahl: string }[] = [
  { art: 'ziel', name: 'Ziel', mehrzahl: 'Ziele' },
  { art: 'feedback', name: 'Feedback', mehrzahl: 'Feedback' },
  { art: 'entwicklung', name: 'Entwicklung', mehrzahl: 'Entwicklung' },
  { art: 'notiz', name: 'Notiz', mehrzahl: 'Notizen' },
];
const STATUS: { status: ZielStatus; name: string }[] = [
  { status: 'offen', name: 'offen' },
  { status: 'erreicht', name: 'erreicht' },
  { status: 'teilweise', name: 'teilweise' },
  { status: 'verfehlt', name: 'verfehlt' },
];
const artName = (a: Art) => ARTEN.find((x) => x.art === a)!.name;
const deDatum = (d: string) => (d.length === 4 ? d : `${d.slice(8, 10)}.${d.slice(5, 7)}.${d.slice(0, 4)}`);
const heute = () => new Date().toISOString().slice(0, 10);

/** Abschnitt im Personen-Detail. */
export function PersonalakteAbschnitt({ p }: { p: Person }) {
  const { vertraulichZeigen } = useZustand();
  const [anzahl, setAnzahl] = useState<Anzahl | null>(null);
  const [liste, setListe] = useState<Eintrag[] | null>(null);
  const [filter, setFilter] = useState<Art | 'alle'>('alle');
  const [bearbeiten, setBearbeiten] = useState<Eintrag | 'neu' | null>(null);
  const [zusammenfassung, setZusammenfassung] = useState(false);

  const laden = useCallback(async () => {
    try {
      setAnzahl(await api<Anzahl>('GET', `/api/personen/${p.id}/akte/anzahl`));
      // Inhalte nur bei eingeschaltetem Augen-Schalter
      setListe(vertraulichZeigen ? await api<Eintrag[]>('GET', `/api/personen/${p.id}/akte`) : null);
    } catch (err) {
      melde((err as Error).message, 'fehler');
    }
  }, [p.id, vertraulichZeigen]);
  useEffect(() => {
    void laden();
  }, [laden]);
  useEffect(() => {
    if (!vertraulichZeigen) {
      setBearbeiten(null);
      setZusammenfassung(false);
    }
  }, [vertraulichZeigen]);

  // nur für Mitarbeiter; ältere Einträge bleiben sichtbar, falls sich die Beziehung geändert hat
  // Runden (z. B. ein Weekly) haben keine Personalakte
  if ((p.beziehung !== 'mitarbeiter' || istRunde(p)) && !anzahl?.gesamt) return null;

  const loeschen = async (e: Eintrag) => {
    const ok = await frage('Eintrag löschen?', `„${e.titel}“ (${artName(e.art)}) wird endgültig gelöscht.`, [{ wert: 'ja', label: 'Löschen', primaer: true }]);
    if (ok !== 'ja') return;
    try {
      await api('DELETE', `/api/akte/${e.id}`);
      melde('Eintrag gelöscht');
      await laden();
    } catch (err) {
      melde((err as Error).message, 'fehler');
    }
  };

  const gezeigt = (liste ?? []).filter((e) => filter === 'alle' || e.art === filter);

  return (
    <Abschnitt titel="Personalakte" anzahl={anzahl?.gesamt}>
      {!vertraulichZeigen ? (
        <div className="akte-verdeckt">
          <Icon name="schloss" gross={18} />
          <div>
            <p>
              Immer vertraulich.{' '}
              {anzahl?.gesamt
                ? ARTEN.filter((a) => anzahl.je_art[a.art])
                    .map((a) => `${anzahl.je_art[a.art]} ${anzahl.je_art[a.art] === 1 ? a.name : a.mehrzahl}`)
                    .join(', ')
                : 'Noch keine Einträge.'}
            </p>
            <button className="knopf klein" onClick={() => zeigeVertrauliches(true)}>
              <Icon name="auge" gross={16} /> Vertrauliches zeigen
            </button>
          </div>
        </div>
      ) : (
        <>
          <div className="akte-leiste">
            <div className="segmente" role="group" aria-label="Art filtern">
              <button className={`segment ${filter === 'alle' ? 'an' : ''}`} onClick={() => setFilter('alle')}>
                Alle
              </button>
              {ARTEN.map((a) => (
                <button key={a.art} className={`segment ${filter === a.art ? 'an' : ''}`} onClick={() => setFilter(a.art)}>
                  {a.mehrzahl}
                </button>
              ))}
            </div>
            <div className="knopf-gruppe">
              <button className="knopf klein" onClick={() => setZusammenfassung(true)} disabled={!liste}>
                <Icon name="notiz" gross={16} /> Jahresgespräch
              </button>
              {p.beziehung === 'mitarbeiter' && (
                <button className="knopf klein primaer" onClick={() => setBearbeiten('neu')}>
                  <Icon name="plus" gross={16} /> Eintrag
                </button>
              )}
            </div>
          </div>
          {liste && gezeigt.length === 0 && <Leer>{liste.length ? 'Keine Einträge dieser Art.' : 'Noch keine Einträge. Ziele, Feedback und Entwicklung sammeln sich hier fürs Jahresgespräch.'}</Leer>}
          <ul className="akte-liste">
            {gezeigt.map((e) => (
              <li key={e.id} className={`akte-eintrag akte-${e.art}`}>
                <div className="akte-kopf">
                  <span className="chip chip-leise">{artName(e.art)}</span>
                  {e.status && <span className={`chip akte-status akte-status-${e.status}`}>{e.status}</span>}
                  <span className="leise">{deDatum(e.datum)}</span>
                </div>
                <b className="akte-titel">{e.titel}</b>
                {e.text && <p className="akte-text">{e.text}</p>}
                <div className="akte-aktionen">
                  <button className="mini-knopf" onClick={() => setBearbeiten(e)} aria-label={`${e.titel} bearbeiten`}>
                    <Icon name="stift" gross={14} /> Bearbeiten
                  </button>
                  <button className="mini-knopf" onClick={() => loeschen(e)} aria-label={`${e.titel} löschen`}>
                    <Icon name="papierkorb" gross={14} /> Löschen
                  </button>
                </div>
              </li>
            ))}
          </ul>
        </>
      )}

      <Sheet offen={bearbeiten !== null} onZu={() => setBearbeiten(null)} titel={bearbeiten === 'neu' ? 'Neuer Eintrag' : 'Eintrag bearbeiten'}>
        {bearbeiten !== null && (
          <EintragFormular
            personId={p.id}
            eintrag={bearbeiten === 'neu' ? null : bearbeiten}
            vorgabe={filter === 'alle' ? 'feedback' : filter}
            onFertig={async () => {
              setBearbeiten(null);
              await laden();
            }}
          />
        )}
      </Sheet>
      <Sheet offen={zusammenfassung} onZu={() => setZusammenfassung(false)} titel={`Jahresgespräch mit ${p.name.split(' ')[0]}`} breit>
        {zusammenfassung && <Zusammenfassung personId={p.id} />}
      </Sheet>
    </Abschnitt>
  );
}

function EintragFormular({ personId, eintrag, vorgabe, onFertig }: { personId: number; eintrag: Eintrag | null; vorgabe: Art; onFertig: () => void }) {
  const [art, setArt] = useState<Art>(eintrag?.art ?? vorgabe);
  const [nurJahr, setNurJahr] = useState(eintrag ? eintrag.datum.length === 4 : vorgabe === 'ziel');
  const [datum, setDatum] = useState(eintrag && eintrag.datum.length === 10 ? eintrag.datum : heute());
  const [jahr, setJahr] = useState(eintrag ? eintrag.datum.slice(0, 4) : String(new Date().getFullYear()));
  const [status, setStatus] = useState<ZielStatus>(eintrag?.status ?? 'offen');
  const [titel, setTitel] = useState(eintrag?.titel ?? '');
  const [text, setText] = useState(eintrag?.text ?? '');
  const [laeuft, setLaeuft] = useState(false);

  const speichern = async (e: FormEvent) => {
    e.preventDefault();
    setLaeuft(true);
    const daten = { art, datum: art === 'ziel' && nurJahr ? jahr : datum, status: art === 'ziel' ? status : undefined, titel: titel.trim(), text };
    try {
      if (eintrag) await api('PATCH', `/api/akte/${eintrag.id}`, daten);
      else await api('POST', `/api/personen/${personId}/akte`, daten);
      melde(eintrag ? 'Eintrag gespeichert' : 'Eintrag angelegt');
      onFertig();
    } catch (err) {
      melde((err as Error).message, 'fehler');
    } finally {
      setLaeuft(false);
    }
  };

  return (
    <form className="formular" onSubmit={speichern}>
      <div className="feld">
        <label>Art</label>
        <div className="segmente">
          {ARTEN.map((a) => (
            <button
              type="button"
              key={a.art}
              className={`segment ${art === a.art ? 'an' : ''}`}
              onClick={() => {
                setArt(a.art);
                if (!eintrag) setNurJahr(a.art === 'ziel');
              }}
            >
              {a.name}
            </button>
          ))}
        </div>
      </div>
      {art === 'ziel' && (
        <>
          <div className="feld">
            <label>Status</label>
            <div className="segmente">
              {STATUS.map((s) => (
                <button type="button" key={s.status} className={`segment ${status === s.status ? 'an' : ''}`} onClick={() => setStatus(s.status)}>
                  {s.name}
                </button>
              ))}
            </div>
          </div>
          <label className="schalter">
            <input type="checkbox" checked={nurJahr} onChange={(e) => setNurJahr(e.target.checked)} />
            <span>Jahresziel (nur das Jahr statt eines Tages)</span>
          </label>
        </>
      )}
      <div className="feld">
        {art === 'ziel' && nurJahr ? (
          <>
            <label htmlFor="akte-jahr">Jahr</label>
            <input id="akte-jahr" type="number" inputMode="numeric" min={1990} max={2200} value={jahr} onChange={(e) => setJahr(e.target.value)} />
          </>
        ) : (
          <>
            <label htmlFor="akte-datum">Datum</label>
            <input id="akte-datum" type="date" value={datum} onChange={(e) => setDatum(e.target.value)} />
          </>
        )}
      </div>
      <div className="feld">
        <label htmlFor="akte-titel">Titel</label>
        <input
          id="akte-titel"
          value={titel}
          maxLength={300}
          autoFocus
          placeholder={art === 'ziel' ? 'z. B. Notfallhandbuch fertigstellen' : art === 'entwicklung' ? 'z. B. Schulung Incident Response' : 'Worum geht es?'}
          onChange={(e) => setTitel(e.target.value)}
        />
      </div>
      <div className="feld">
        <label htmlFor="akte-text">Text</label>
        <textarea id="akte-text" rows={5} value={text} maxLength={20000} onChange={(e) => setText(e.target.value)} />
      </div>
      <button className="knopf primaer" type="submit" disabled={!titel.trim() || laeuft}>
        <Icon name="check" gross={16} /> Speichern
      </button>
    </form>
  );
}

function Zusammenfassung({ personId }: { personId: number }) {
  const aktuell = new Date().getFullYear();
  const [jahr, setJahr] = useState(aktuell);
  const [text, setText] = useState<string | null>(null);
  useEffect(() => {
    setText(null);
    api<{ text: string }>('GET', `/api/personen/${personId}/akte/zusammenfassung?jahr=${jahr}`)
      .then((z) => setText(z.text))
      .catch((err) => melde((err as Error).message, 'fehler'));
  }, [personId, jahr]);

  const kopieren = async () => {
    if (!text) return;
    try {
      await navigator.clipboard.writeText(text);
      melde('Zusammenfassung kopiert');
    } catch {
      melde('Kopieren nicht möglich, bitte markieren und manuell kopieren', 'fehler');
    }
  };

  return (
    <div className="akte-zusammenfassung">
      <p className="hinweis">
        Ziele mit Status, Feedback der Reihe nach, Entwicklung und Notizen des Jahres. Dazu die im Jahr besprochenen Themen und die an die Person delegierten, erledigten Aufgaben. Achtung: Der kopierte Text enthält vertrauliche Inhalte.
      </p>
      <div className="akte-leiste">
        <div className="segmente" role="group" aria-label="Jahr">
          {[aktuell - 2, aktuell - 1, aktuell].map((j) => (
            <button key={j} className={`segment ${jahr === j ? 'an' : ''}`} onClick={() => setJahr(j)}>
              {j}
            </button>
          ))}
        </div>
        <button className="knopf primaer" onClick={kopieren} disabled={!text}>
          <Icon name="kopie" gross={16} /> Kopieren
        </button>
      </div>
      <pre className="akte-text-vorschau" aria-busy={text === null}>
        {text ?? 'Lädt …'}
      </pre>
    </div>
  );
}
