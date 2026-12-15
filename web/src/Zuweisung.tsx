// Aufgaben an Kollegen in der App zuweisen: „Neu zugewiesen“ in Heute, Chips in Listen,
// Status im Aufgaben-Detail und Verknüpfung einer Person mit einem App-Benutzer.

import { useEffect, useState } from 'react';
import type { Aufgabe, EingehendeZuweisung, Person, ZuweisungStatus } from '../../shared/types.ts';
import { datumText, heute } from '../../shared/dates.ts';
import { aendere, lehneZuweisungAb, nimmZuweisungAn, sucheKollegen, useZustand, verknuepfePerson } from './store.ts';
import { Abschnitt, Icon, frage } from './ui.tsx';
import './zuweisung.css';

/** Genitiv für „In Martinas App“ (Max → Max’). */
export function genitiv(name: string): string {
  return /[sßxz]$/i.test(name) ? `${name}’` : `${name}s`;
}

const STATUS_TEXT: Record<ZuweisungStatus, string> = {
  offen: 'wartet auf Annahme',
  angenommen: 'angenommen',
  abgelehnt: 'abgelehnt',
  zurueckgezogen: 'zurückgezogen',
  erledigt: 'erledigt',
  verworfen: 'verworfen',
};

/** Die Verknüpfung besteht (noch offen oder beim Kollegen als Aufgabe). */
const laufend = (s: ZuweisungStatus) => s === 'offen' || s === 'angenommen' || s === 'erledigt' || s === 'verworfen';

// ---------- Heute: Neu zugewiesen ----------

export function NeuZugewiesen() {
  const { zuweisungen } = useZustand();
  if (!zuweisungen.length) return null;
  return (
    <Abschnitt titel="Neu zugewiesen" anzahl={zuweisungen.length} akzent hinweis="Von Kollegen in der App. Nach dem Annehmen ist es deine eigene Aufgabe.">
      <ul className="zuweisung-liste">
        {zuweisungen.map((z) => (
          <ZuweisungKarte key={z.id} z={z} />
        ))}
      </ul>
    </Abschnitt>
  );
}

function ZuweisungKarte({ z }: { z: EingehendeZuweisung }) {
  const { rollen, vertraulichZeigen } = useZustand();
  const [rolle, setRolle] = useState(rollen.some((r) => r.code === z.vorschlag.rolle) ? z.vorschlag.rolle : (rollen[0]?.code ?? z.vorschlag.rolle));
  const [ablehnen, setAblehnen] = useState(false);
  const [grund, setGrund] = useState('');
  const [laeuft, setLaeuft] = useState(false);
  const verdeckt = z.vertraulich && !vertraulichZeigen;
  const t = heute();

  const los = async (fn: () => Promise<unknown>) => {
    setLaeuft(true);
    try {
      await fn();
    } finally {
      setLaeuft(false);
    }
  };

  return (
    <li className="zuweisung-karte">
      <div className="zuweisung-inhalt">
        <span className="zuweisung-titel">
          {verdeckt ? (
            <>
              <Icon name="schloss" gross={14} /> Vertrauliche Aufgabe
            </>
          ) : (
            z.titel
          )}
        </span>
        <span className="zeile-meta">
          <span className="chip chip-zuweisung">
            <Icon name="person" gross={12} /> von {z.von_name}
          </span>
          {z.faellig && (
            <span className={`chip ${z.faellig < t ? 'chip-warn' : ''}`}>
              <Icon name="kalender" gross={12} /> {datumText(z.faellig, t)}
            </span>
          )}
          {z.vertraulich && !verdeckt && (
            <span className="chip chip-leise">
              <Icon name="schloss" gross={12} /> vertraulich
            </span>
          )}
        </span>
        {!verdeckt && z.notiz && <p className="zuweisung-notiz">{z.notiz}</p>}
      </div>
      {ablehnen ? (
        <div className="zuweisung-ablehnen">
          <label htmlFor={`zw-grund-${z.id}`}>Grund (optional, {z.von_name} sieht ihn)</label>
          <input
            id={`zw-grund-${z.id}`}
            value={grund}
            maxLength={500}
            autoFocus
            placeholder="z. B. keine Kapazität bis Februar"
            onChange={(e) => setGrund(e.target.value)}
            onKeyDown={(e) => e.key === 'Enter' && !laeuft && los(() => lehneZuweisungAb(z.id, grund))}
          />
          <div className="zuweisung-knoepfe">
            <button className="knopf text" onClick={() => setAblehnen(false)} disabled={laeuft}>
              Abbrechen
            </button>
            <button className="knopf gefahr-leise" onClick={() => los(() => lehneZuweisungAb(z.id, grund))} disabled={laeuft}>
              Ablehnen
            </button>
          </div>
        </div>
      ) : (
        <div className="zuweisung-knoepfe">
          <label className="zuweisung-rolle">
            <span>Rolle</span>
            <select value={rolle} onChange={(e) => setRolle(e.target.value)} aria-label="Rolle der neuen Aufgabe">
              {rollen.map((r) => (
                <option key={r.code} value={r.code}>
                  {r.code} · {r.kurz}
                </option>
              ))}
            </select>
          </label>
          <span className="zuweisung-abstand" />
          <button className="knopf text" onClick={() => setAblehnen(true)} disabled={laeuft}>
            Ablehnen …
          </button>
          <button className="knopf primaer" onClick={() => los(() => nimmZuweisungAn(z.id, rolle))} disabled={laeuft}>
            <Icon name="check" gross={16} /> Annehmen
          </button>
        </div>
      )}
    </li>
  );
}

// ---------- Listen: dezente Chips ----------

/** „von Max“ bzw. „in Martinas App“, dazu der Fortschritt der Unteraufgaben beim Kollegen (nur Zahlen). */
export function ZuweisungChips({ a }: { a: Aufgabe }) {
  const z = a.zuweisung;
  if (!z) return null;
  return (
    <>
      {z.von_name && (
        <span className="chip chip-zuweisung" title={`Von ${z.von_name} in der App zugewiesen${z.status === 'zurueckgezogen' && !z.an_name ? ' (zurückgezogen)' : ''}`}>
          von {z.von_name}
        </span>
      )}
      {z.an_name && laufend(z.status) && (
        <span className={`chip chip-zuweisung ${z.status === 'offen' ? 'chip-zuweisung-offen' : ''}`} title={`In ${genitiv(z.an_name)} App: ${STATUS_TEXT[z.status]}`}>
          in {genitiv(z.an_name)} App{z.status === 'offen' ? ' · wartet auf Annahme' : ''}
        </span>
      )}
      {z.an_name && z.unteraufgaben && (
        <span className="chip chip-fortschritt" title={`${z.unteraufgaben.erledigt} von ${z.unteraufgaben.gesamt} Unteraufgaben bei ${z.an_name} erledigt`}>
          ↳ {z.unteraufgaben.erledigt}/{z.unteraufgaben.gesamt} bei {z.an_name}
        </span>
      )}
      {z.an_name && z.status === 'abgelehnt' && (
        <span className="chip chip-zuweisung chip-zuweisung-abgelehnt" title={z.grund ? `Grund: ${z.grund}` : undefined}>
          abgelehnt von {z.an_name}
        </span>
      )}
    </>
  );
}

// ---------- Aufgaben-Detail ----------

/** Hinweis oben im Detail einer erhaltenen Aufgabe. */
export function ZuweisungVon({ a }: { a: Aufgabe }) {
  const z = a.zuweisung;
  if (!z?.von_name) return null;
  return (
    <p className="zuweisung-von">
      <Icon name="person" gross={14} /> Von {z.von_name} in der App zugewiesen
      {z.status === 'zurueckgezogen' && !z.an_name ? '. Die Zuweisung ist zurückgezogen, die Aufgabe gehört jetzt nur dir.' : '. Erledigt, Verworfen und Verlaufseinträge sieht der Absender.'}
    </p>
  );
}

/**
 * Vor dem Speichern einer Delegation an eine verknüpfte Person: Option „In <Name>s App zuweisen“,
 * standardmäßig an.
 */
export function ZuweisenVormerken({ person, onDelegieren, onAbbrechen }: { person: Person; onDelegieren: (inApp: boolean) => void; onAbbrechen: () => void }) {
  const [inApp, setInApp] = useState(true);
  return (
    <div className="zuweisung-panel" role="group" aria-label={`An ${person.name} delegieren`}>
      <label className="schalter">
        <input type="checkbox" checked={inApp} onChange={(e) => setInApp(e.target.checked)} />
        <span>In {genitiv(person.name)} App zuweisen</span>
      </label>
      <p className="hinweis">
        {inApp
          ? `${person.name} sieht Titel, Notiz und Fälligkeit, nimmt die Aufgabe an oder lehnt sie ab. Erledigt kommt automatisch zu dir zurück.`
          : `Nur bei dir als „wartet auf ${person.name}“ vermerken.`}
      </p>
      <div className="zuweisung-knoepfe">
        <button className="knopf text" onClick={onAbbrechen}>
          Abbrechen
        </button>
        <button className="knopf primaer" onClick={() => onDelegieren(inApp)}>
          {inApp ? 'Delegieren und zuweisen' : 'Delegieren'}
        </button>
      </div>
    </div>
  );
}

/** Status der Zuweisung unter der Delegation, mit Zuweisen bzw. Zurückziehen. */
export function ZuweisungFeld({ a }: { a: Aufgabe }) {
  const { personen } = useZustand();
  const z = a.zuweisung?.an_name ? a.zuweisung : undefined;
  const p = personen.find((x) => x.id === a.wartet_auf_id);
  const verknuepft = !!p && p.benutzer_id != null;
  const aktiv = !!z && (z.status === 'offen' || z.status === 'angenommen');

  const umschalten = async (an: boolean) => {
    if (!an && z?.status === 'angenommen') {
      const w = await frage(
        'Zuweisung zurückziehen?',
        <p>
          {z.an_name} hat die Aufgabe schon angenommen. Ihre Aufgabe bleibt bestehen und bekommt einen Hinweis, wird aber nicht mehr abgeglichen. Die Delegation bei dir bleibt.
        </p>,
        [{ wert: 'ja', label: 'Zurückziehen', primaer: true }],
      );
      if (!w) return;
    }
    await aendere(a.id, { zuweisen: an });
  };

  if (!z && !(verknuepft && a.status === 'wartet')) return null;
  return (
    <div className="zuweisung-panel">
      {(verknuepft && a.status === 'wartet') || aktiv ? (
        <label className="schalter">
          <input type="checkbox" checked={aktiv} disabled={!aktiv && !p?.zuweisbar} onChange={(e) => umschalten(e.target.checked)} />
          <span>
            In {genitiv(z?.an_name ?? p!.name)} App zuweisen
            {!aktiv && p && !p.zuweisbar && <span className="leise"> (empfängt zurzeit keine Zuweisungen)</span>}
          </span>
        </label>
      ) : null}
      {z && (
        <p className={`zuweisung-stand ${z.status === 'abgelehnt' ? 'abgelehnt' : ''}`}>
          <Icon name="person" gross={14} />
          <span>
            In {genitiv(z.an_name!)} App: <b>{STATUS_TEXT[z.status]}</b>
            {z.status === 'abgelehnt' && z.grund ? `: „${z.grund}“` : ''}
          </span>
          {z.unteraufgaben && (
            <span className="chip chip-fortschritt" title="Unteraufgaben, die der Kollege angelegt hat (nur Zahlen)">
              ↳ {z.unteraufgaben.erledigt}/{z.unteraufgaben.gesamt} bei {z.an_name}
            </span>
          )}
        </p>
      )}
      {z && laufend(z.status) && (
        <p className="hinweis">Titel, Notiz und Fälligkeit, die du hier änderst, kommen bei {z.an_name} an. Verlaufseinträge sehen beide.</p>
      )}
    </div>
  );
}

// ---------- Personen-Detail: Verknüpfung mit einem App-Benutzer ----------

export function AppBenutzerVerknuepfung({ p }: { p: Person }) {
  const [suche, setSuche] = useState(false);
  const [text, setText] = useState('');
  const [treffer, setTreffer] = useState<{ id: number; anzeigename: string }[] | null>(null);

  useEffect(() => {
    if (!suche || text.trim().length < 2) {
      setTreffer(null);
      return;
    }
    let aktuell = true;
    const t = setTimeout(() => {
      sucheKollegen(text)
        .then((r) => aktuell && setTreffer(r))
        .catch(() => aktuell && setTreffer([]));
    }, 250);
    return () => {
      aktuell = false;
      clearTimeout(t);
    };
  }, [text, suche]);

  const waehle = async (id: number) => {
    if (await verknuepfePerson(p.id, id)) {
      setSuche(false);
      setText('');
    }
  };

  return (
    <Abschnitt
      titel="Verknüpft mit App-Benutzer"
      hinweis={
        p.benutzer_id == null
          ? 'Nutzt die Person die App selbst, landen ihr delegierte Aufgaben auf Wunsch direkt in ihrer App. Zu finden ist nur, wer im Konto „Aufgaben von Kollegen empfangen“ eingeschaltet hat.'
          : undefined
      }
    >
      {p.benutzer_id != null ? (
        <div className="zuweisung-verknuepft">
          <Icon name="person" gross={18} />
          <div>
            <b>{p.benutzer_name ?? 'App-Benutzer'}</b>
            <span className="leise">{p.zuweisbar ? 'Delegierte Aufgaben lassen sich in die App zuweisen.' : 'Empfängt zurzeit keine Zuweisungen.'}</span>
          </div>
          <button className="knopf klein" onClick={() => verknuepfePerson(p.id, null)}>
            Lösen
          </button>
        </div>
      ) : suche ? (
        <div className="such-auswahl">
          <div className="mit-knopf">
            <input
              type="search"
              value={text}
              autoFocus
              placeholder="Anzeigename, mindestens 2 Zeichen …"
              aria-label="App-Benutzer suchen"
              enterKeyHint="search"
              autoComplete="off"
              onChange={(e) => setText(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter' && treffer?.[0]) void waehle(treffer[0].id);
                if (e.key === 'Escape') setSuche(false);
              }}
            />
            <button className="knopf klein" onClick={() => setSuche(false)}>
              Fertig
            </button>
          </div>
          <ul className="such-treffer" aria-label="Treffer" aria-live="polite">
            {text.trim().length < 2 && <li className="leise such-leer">Mindestens 2 Zeichen eingeben.</li>}
            {treffer?.length === 0 && <li className="leise such-leer">Niemand gefunden, der Zuweisungen empfängt.</li>}
            {treffer?.map((t) => (
              <li key={t.id}>
                <button className="such-treffer-knopf" onClick={() => waehle(t.id)}>
                  <Icon name="person" gross={16} />
                  <span className="such-titel">{t.anzeigename}</span>
                </button>
              </li>
            ))}
          </ul>
        </div>
      ) : (
        <button className="knopf klein links-knopf" onClick={() => setSuche(true)}>
          <Icon name="plus" gross={14} /> Mit App-Benutzer verknüpfen
        </button>
      )}
    </Abschnitt>
  );
}
