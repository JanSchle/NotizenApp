// Nachweis beim Abhaken (KONZEPT.md 21.3): Nach dem Abhaken fragt die App, ob die Aufgabe ein Nachweis für ein
// Ziel auf der vereinbarten Zielkarte einer ihrer Personen ist. Ein Knopf je Ziel, „Nein“ (nie wieder fragen)
// und „Später“ (nur schließen). Ziel-Titel sind vertraulich: nur mit offenem Auge oder nach „Titel zeigen“.
// Einmal in App.tsx eingehängt (ZielnachweisHost), ausgelöst über frageNachweis(id).

import { useState } from 'react';
import { api, melde, useZustand } from './store.ts';
import { funktionAn } from './funktionen.tsx';
import { navigiere } from './navigation.ts';
import { Icon, Sheet } from './ui.tsx';

interface ZielVorschlag {
  ziel_id: number;
  nr: number;
  titel: string;
}

interface KartenVorschlag {
  zielkarte_id: number;
  person_id: number;
  person: string;
  ziele: ZielVorschlag[];
}

interface Vorschlag {
  aufgabe_id: number;
  karten: KartenVorschlag[];
}

let setzeVorschlag: (v: Vorschlag | null) => void = () => {};

/**
 * Nach dem Abhaken aufrufen: fragt den Server nach passenden Zielen und zeigt bei Treffern die Rückfrage.
 * Ohne eingeschaltete Zielkarten und Nachweis-Vorschlag passiert nichts; Fehler bleiben still.
 */
export async function frageNachweis(aufgabeId: number): Promise<void> {
  if (!funktionAn('zielkarten') || !funktionAn('zielnachweis')) return;
  try {
    const v = await api<Vorschlag>('GET', `/api/zielnachweis/vorschlag?aufgabe=${aufgabeId}`);
    if (v.karten.length) setzeVorschlag(v);
  } catch {
    /* offline oder ausgeschaltet: nicht fragen */
  }
}

/** „Martina“ → „Martinas“, „Max“ → „Max’“ */
export const genitiv = (name: string) => (/[sßxz]$/i.test(name.trim()) ? `${name.trim()}’` : `${name.trim()}s`);

export function ZielnachweisHost() {
  const [v, setV] = useState<Vorschlag | null>(null);
  const [titelZeigen, setTitelZeigen] = useState(false);
  const [laeuft, setLaeuft] = useState(false);
  const { vertraulichZeigen } = useZustand();
  setzeVorschlag = (x) => {
    setTitelZeigen(false);
    setV(x);
  };
  if (!v) return null;
  const zeigen = vertraulichZeigen || titelZeigen;
  const zu = () => setV(null);
  const titel = v.karten.length === 1 ? `Als Nachweis für ${genitiv(v.karten[0].person)} Zielkarte?` : 'Als Nachweis für eine Zielkarte?';

  const waehle = async (k: KartenVorschlag, z: ZielVorschlag) => {
    setLaeuft(true);
    try {
      await api('POST', '/api/zielnachweis', { aufgabe_id: v.aufgabe_id, ziel_id: z.ziel_id });
      zu();
      melde(`Nachweis für Ziel ${z.nr} angelegt. Er zählt, sobald du ihn in der Zielkarte bestätigst.`, 'info', {
        label: 'Zielkarte',
        ausfuehren: () => navigiere(`/zielkarten/${k.zielkarte_id}`),
      });
    } catch (err) {
      melde((err as Error).message, 'fehler');
    } finally {
      setLaeuft(false);
    }
  };

  const nein = async () => {
    setLaeuft(true);
    try {
      await api('POST', '/api/zielnachweis/nein', { aufgabe_id: v.aufgabe_id });
      zu();
    } catch (err) {
      melde((err as Error).message, 'fehler');
    } finally {
      setLaeuft(false);
    }
  };

  return (
    <Sheet offen onZu={zu} titel={titel}>
      <div className="zielnachweis">
        <p className="hinweis">Ein Tipp legt einen unbestätigten Nachweis an. Bestätigt wird in der Zielkarte.</p>
        {v.karten.map((k) => (
          <div key={k.zielkarte_id} className="zielnachweis-karte">
            {v.karten.length > 1 && (
              <p>
                <b>{genitiv(k.person)} Zielkarte</b>
              </p>
            )}
            <div className="knopf-gruppe umbruch">
              {k.ziele.map((z) => (
                <button key={z.ziel_id} className="knopf" disabled={laeuft} onClick={() => void waehle(k, z)}>
                  Ziel {z.nr}
                  {zeigen && ` · ${z.titel}`}
                </button>
              ))}
            </div>
          </div>
        ))}
        {!zeigen && (
          <button className="knopf text klein" onClick={() => setTitelZeigen(true)}>
            <Icon name="auge" gross={16} /> Titel zeigen
          </button>
        )}
        <div className="knopf-gruppe umbruch">
          <button className="knopf" disabled={laeuft} onClick={() => void nein()}>
            Nein
          </button>
          <button className="knopf text" onClick={zu}>
            Später
          </button>
        </div>
      </div>
    </Sheet>
  );
}
