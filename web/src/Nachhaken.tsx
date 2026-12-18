// Sammel-Nachhaken: fertiger Text je Person für Teams oder Outlook. Punkte an- und abwählen,
// Text bearbeiten, kopieren und als nachgehakt vermerken (Zähler, nächstes Datum, Verlauf).
// Vertrauliche Aufgaben stehen standardmäßig nicht im Text und lassen sich bewusst einschließen.

import { useState } from 'react';
import type { Aufgabe, Person } from '../../shared/types.ts';
import { heute } from '../../shared/dates.ts';
import { nachhakDatum } from '../../shared/nachhakfrist.ts';
import { nachhakText, nachhakZeile, wartetAufPerson } from '../../shared/nachhaken.ts';
import { api, laden, melde, useZustand } from './store.ts';
import { Icon, Sheet } from './ui.tsx';
import './gespraech.css';

/** Text in die Zwischenablage; false, wenn der Browser es nicht erlaubt. */
export async function kopiere(text: string, meldung = 'Kopiert, z. B. in Teams oder Outlook einfügen'): Promise<boolean> {
  try {
    await navigator.clipboard.writeText(text);
    if (meldung) melde(meldung);
    return true;
  } catch {
    melde('Kopieren nicht möglich. Bitte den Text markieren und selbst kopieren.', 'fehler');
    return false;
  }
}

/** Vermerkt „nachgehakt“ auf dem Server und lädt danach neu. */
async function vermerke(personId: number, ids: number[], naechstes: string): Promise<boolean> {
  try {
    await api('POST', `/api/nachhaken/${personId}`, { aufgaben: ids, naechstes });
    await laden();
    return true;
  } catch (err) {
    melde((err as Error).message, 'fehler');
    return false;
  }
}

const punkteWort = (n: number) => (n === 1 ? '1 vertraulicher Punkt' : `${n} vertrauliche Punkte`);

/** Punkte, Text, nächstes Datum und Knöpfe für eine Person. */
function NachhakBlock({ person, aufgaben, onFertig }: { person: Person; aufgaben: Aufgabe[]; onFertig?: () => void }) {
  const { benutzer, vertraulichZeigen } = useZustand();
  const absender = benutzer?.anzeigename || benutzer?.name || '';
  const [gewaehlt, setGewaehlt] = useState<Set<number>>(() => new Set(aufgaben.filter((a) => !a.vertraulich).map((a) => a.id)));
  const [naechstes, setNaechstes] = useState(() => nachhakDatum(person, heute()));
  const [eigenerText, setEigenerText] = useState<string | null>(null);
  const [beschaeftigt, setBeschaeftigt] = useState(false);

  const punkte = aufgaben.filter((a) => gewaehlt.has(a.id));
  const text = eigenerText ?? nachhakText({ person, aufgaben: punkte, absender });
  const vertraulichAus = aufgaben.filter((a) => a.vertraulich && !gewaehlt.has(a.id)).length;

  const umschalten = (id: number, an: boolean) => {
    const neu = new Set(gewaehlt);
    if (an) neu.add(id);
    else neu.delete(id);
    setGewaehlt(neu);
  };

  const vermerken = async () => {
    if (!punkte.length || beschaeftigt) return;
    setBeschaeftigt(true);
    const kopiert = await kopiere(text, '');
    const ok = await vermerke(
      person.id,
      punkte.map((a) => a.id),
      naechstes,
    );
    setBeschaeftigt(false);
    if (ok) {
      melde(`${kopiert ? 'Kopiert und ' : ''}bei ${person.name} als nachgehakt vermerkt, wieder am ${naechstes.split('-').reverse().join('.')}`);
      onFertig?.();
    }
  };

  return (
    <div className="nachhak-block">
      <ul className="nachhak-punkte">
        {aufgaben.map((a) => {
          const verdeckt = a.vertraulich && !vertraulichZeigen;
          return (
            <li key={a.id}>
              <label className="schalter">
                <input type="checkbox" checked={gewaehlt.has(a.id)} onChange={(e) => umschalten(a.id, e.target.checked)} />
                <span>
                  {a.vertraulich && <Icon name="schloss" gross={14} titel="Vertraulich" />}
                  {verdeckt ? 'Vertrauliche Aufgabe' : nachhakZeile(a)}
                  {a.nachgehakt_n > 0 && <span className="chip chip-leise">{a.nachgehakt_n}× nachgehakt</span>}
                </span>
              </label>
            </li>
          );
        })}
      </ul>
      {vertraulichAus > 0 && (
        <p className="hinweis nachhak-hinweis">
          <Icon name="schloss" gross={14} /> {punkteWort(vertraulichAus)} nicht im Text.{' '}
          <button
            className="knopf text klein"
            onClick={() => setGewaehlt(new Set([...gewaehlt, ...aufgaben.filter((a) => a.vertraulich).map((a) => a.id)]))}
          >
            Bewusst einschließen
          </button>
        </p>
      )}
      <div className="feld">
        <label htmlFor={`nh-text-${person.id}`}>Text</label>
        <textarea id={`nh-text-${person.id}`} rows={Math.min(14, 8 + punkte.length)} value={text} onChange={(e) => setEigenerText(e.target.value)} />
        {eigenerText !== null && (
          <button className="knopf text klein links-knopf" onClick={() => setEigenerText(null)}>
            Text neu aus den Punkten erzeugen
          </button>
        )}
      </div>
      <div className="feld nachhak-datum">
        <label htmlFor={`nh-datum-${person.id}`}>Wieder nachhaken am</label>
        <input id={`nh-datum-${person.id}`} type="date" value={naechstes} onChange={(e) => setNaechstes(e.target.value || nachhakDatum(person, heute()))} />
      </div>
      <div className="knopf-gruppe nachhak-knoepfe">
        <button className="knopf primaer" onClick={vermerken} disabled={!punkte.length || beschaeftigt}>
          <Icon name="check" gross={16} /> Kopieren und als nachgehakt vermerken
        </button>
        <button className="knopf" onClick={() => void kopiere(text)}>
          <Icon name="kopie" gross={16} /> Nur kopieren
        </button>
      </div>
    </div>
  );
}

/** Knopf in der Kopfzeile des Personen-Details: Nachhak-Text für diese Person. */
export function PersonNachhaken({ p }: { p: Person }) {
  const { aufgaben } = useZustand();
  const [offen, setOffen] = useState(false);
  const wartend = wartetAufPerson(aufgaben, p.id);
  if (!wartend.length) return null;
  return (
    <>
      <button className="knopf" onClick={() => setOffen(true)} title="Nachhak-Text für alles, was auf diese Person wartet">
        <Icon name="warten" gross={16} /> Nachhaken
      </button>
      <Sheet offen={offen} onZu={() => setOffen(false)} titel={`Nachhaken bei ${p.name}`}>
        {offen && <NachhakBlock person={p} aufgaben={wartend} onFertig={() => setOffen(false)} />}
      </Sheet>
    </>
  );
}

/** Knopf im Abschnitt „Heute nachhaken“: Texte für alle Personen auf einmal, nach Person gruppiert. */
export function SammelNachhakenKnopf({ aufgaben }: { aufgaben: Aufgabe[] }) {
  const { personen } = useZustand();
  const [offen, setOffen] = useState(false);
  const gruppen = new Map<number, Aufgabe[]>();
  for (const a of aufgaben) if (a.status === 'wartet' && a.wartet_auf_id != null) gruppen.set(a.wartet_auf_id, [...(gruppen.get(a.wartet_auf_id) ?? []), a]);
  const liste = [...gruppen.entries()]
    .map(([id, l]) => ({ person: personen.find((p) => p.id === id), aufgaben: l }))
    .filter((g): g is { person: Person; aufgaben: Aufgabe[] } => !!g.person)
    .sort((a, b) => a.person.name.localeCompare(b.person.name, 'de'));
  if (!liste.length) return null;
  return (
    <>
      <button className="knopf klein sammel-nachhaken" onClick={() => setOffen(true)}>
        <Icon name="kopie" gross={14} /> Nachhak-Texte für {liste.length === 1 ? liste[0].person.name : `${liste.length} Personen`}
      </button>
      <Sheet offen={offen} onZu={() => setOffen(false)} titel="Heute nachhaken" breit>
        {offen &&
          liste.map((g) => (
            <section key={g.person.id} className="nachhak-person">
              <h3>
                {g.person.name} <span className="zaehler">{g.aufgaben.length}</span>
              </h3>
              <NachhakBlock key={g.aufgaben.map((a) => a.id).join(',')} person={g.person} aufgaben={g.aufgaben} />
            </section>
          ))}
      </Sheet>
    </>
  );
}
