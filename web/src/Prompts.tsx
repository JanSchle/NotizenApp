// Prompts für Microsoft 365 Copilot (#/prompts): kopieren, bearbeiten, eigene anlegen.
// Platzhalter wie {{TEAM}} werden beim Kopieren aus den eigenen Rollen, Personen und Aufgaben gefüllt.

import { useEffect, useState } from 'react';
import { fuellePrompt, MAX_PROMPTS, PLATZHALTER, STANDARD_PROMPTS, type PromptDef } from '../../shared/prompts.ts';
import { heute } from '../../shared/dates.ts';
import { api, melde, useZustand, zustand } from './store.ts';
import { Icon, Leer } from './ui.tsx';

function gefuellt(p: PromptDef): string {
  const z = zustand();
  return fuellePrompt(p.text, {
    name: z.benutzer?.anzeigename || z.benutzer?.name || 'ich',
    datum: heute(),
    rollen: z.rollen,
    personen: z.personen,
  });
}

async function kopieren(p: PromptDef): Promise<void> {
  try {
    await navigator.clipboard.writeText(gefuellt(p));
    melde(`„${p.titel}“ kopiert. In Copilot einfügen, das Ergebnis an Claude geben.`);
  } catch {
    melde('Kopieren nicht möglich. Bitte die Vorschau öffnen und den Text markieren.', 'fehler');
  }
}

const neueId = (liste: PromptDef[]) => {
  for (let i = 1; ; i++) if (!liste.some((p) => p.id === `eigen-${i}`)) return `eigen-${i}`;
};

export function Prompts() {
  useZustand(); // neu zeichnen, wenn sich Rollen oder Personen ändern
  const [liste, setListe] = useState<PromptDef[] | null>(null);
  const [offen, setOffen] = useState<string | null>(null);
  const [bearbeite, setBearbeite] = useState<PromptDef | null>(null);
  const [laeuft, setLaeuft] = useState(false);

  useEffect(() => {
    api<PromptDef[]>('GET', '/api/prompts').then(setListe, (e: Error) => melde(e.message, 'fehler'));
  }, []);

  const speichern = async (neu: PromptDef[], meldung: string) => {
    setLaeuft(true);
    try {
      setListe(await api<PromptDef[]>('PUT', '/api/prompts', { prompts: neu }));
      melde(meldung);
      return true;
    } catch (e) {
      melde((e as Error).message, 'fehler');
      return false;
    } finally {
      setLaeuft(false);
    }
  };

  if (!liste) return <div className="ansicht" aria-busy="true" />;
  const fehlend = STANDARD_PROMPTS.filter((s) => !liste.some((p) => p.vorlage === s.id || p.id === s.id));

  if (bearbeite) {
    const vorlage = STANDARD_PROMPTS.find((s) => s.id === bearbeite.vorlage);
    const istNeu = !liste.some((p) => p.id === bearbeite.id);
    return (
      <div className="ansicht prompts">
        <button className="knopf text links" onClick={() => setBearbeite(null)}>
          <Icon name="zurueck" gross={16} /> Alle Prompts
        </button>
        <header className="ansicht-kopf">
          <h1>{istNeu ? 'Neuer Prompt' : 'Prompt bearbeiten'}</h1>
        </header>
        <div className="feld">
          <label>Titel</label>
          <input value={bearbeite.titel} maxLength={100} onChange={(e) => setBearbeite({ ...bearbeite, titel: e.target.value })} />
        </div>
        <div className="feld">
          <label>Wofür</label>
          <input value={bearbeite.beschreibung} maxLength={300} onChange={(e) => setBearbeite({ ...bearbeite, beschreibung: e.target.value })} />
        </div>
        <div className="feld">
          <label>Text</label>
          <textarea className="prompt-text" rows={18} value={bearbeite.text} onChange={(e) => setBearbeite({ ...bearbeite, text: e.target.value })} />
        </div>
        <details className="prompt-platzhalter">
          <summary>Platzhalter, die beim Kopieren gefüllt werden</summary>
          <ul>
            {PLATZHALTER.map((p) => (
              <li key={p.name}>
                <code>{`{{${p.name}}}`}</code> {p.bedeutung}
              </li>
            ))}
          </ul>
          <p className="hinweis">Damit Claude das Ergebnis direkt übernehmen kann, sollte der Prompt <code>{'{{IMPORTFORMAT}}'}</code> enthalten.</p>
        </details>
        <div className="detail-fuss">
          {vorlage && (
            <button className="knopf" disabled={laeuft} onClick={() => setBearbeite({ ...bearbeite, titel: vorlage.titel, beschreibung: vorlage.beschreibung, text: vorlage.text })}>
              Vorlage wiederherstellen
            </button>
          )}
          {!istNeu && (
            <button
              className="knopf"
              disabled={laeuft}
              onClick={async () => {
                if (!confirm(`„${bearbeite.titel}“ löschen?`)) return;
                if (await speichern(liste.filter((p) => p.id !== bearbeite.id), 'Prompt gelöscht')) setBearbeite(null);
              }}
            >
              Löschen
            </button>
          )}
          <button
            className="knopf primaer"
            disabled={laeuft}
            onClick={async () => {
              const neu = istNeu ? [...liste, bearbeite] : liste.map((p) => (p.id === bearbeite.id ? bearbeite : p));
              if (await speichern(neu, 'Prompt gespeichert')) setBearbeite(null);
            }}
          >
            Speichern
          </button>
        </div>
      </div>
    );
  }

  return (
    <div className="ansicht prompts">
      <header className="ansicht-kopf">
        <div>
          <h1>Prompts für Copilot</h1>
          <p className="leise">
            In Microsoft 365 Copilot (Teams, Outlook oder Copilot Chat) einfügen. Das Ergebnis, ein Block <code>AUFGABEN-IMPORT v1</code>, gibst du Claude: Es ordnet
            alles deinen Aufgaben zu, zeigt dir den Plan und legt nach deinem Ja an oder aktualisiert.
          </p>
        </div>
      </header>

      {liste.length ? (
        <ul className="prompt-liste">
          {liste.map((p) => (
            <li key={p.id} className="prompt-karte">
              <div className="prompt-kopf">
                <div>
                  <h3>{p.titel}</h3>
                  {p.beschreibung && <p className="leise">{p.beschreibung}</p>}
                </div>
                <div className="prompt-knoepfe">
                  <button className="knopf primaer klein" onClick={() => void kopieren(p)}>
                    Kopieren
                  </button>
                  <button className="knopf klein" onClick={() => setOffen(offen === p.id ? null : p.id)}>
                    {offen === p.id ? 'Schließen' : 'Vorschau'}
                  </button>
                  <button className="icon-knopf leise" aria-label={`${p.titel} bearbeiten`} title="Bearbeiten" onClick={() => setBearbeite({ ...p })}>
                    <Icon name="stift" gross={18} />
                  </button>
                </div>
              </div>
              {offen === p.id && <pre className="prompt-vorschau">{gefuellt(p)}</pre>}
            </li>
          ))}
        </ul>
      ) : (
        <Leer>Keine Prompts. Lege einen an oder stelle die Vorlagen wieder her.</Leer>
      )}

      <div className="detail-fuss links">
        {liste.length < MAX_PROMPTS && (
          <button className="knopf" onClick={() => setBearbeite({ id: neueId(liste), titel: '', beschreibung: '', text: 'Ich bin {{NAME}}. …\n\n{{IMPORTFORMAT}}' })}>
            <Icon name="plus" gross={16} /> Neuer Prompt
          </button>
        )}
        {fehlend.length > 0 && liste.length + fehlend.length <= MAX_PROMPTS && (
          <button className="knopf" disabled={laeuft} onClick={() => void speichern([...liste, ...fehlend], `${fehlend.length} Vorlage${fehlend.length === 1 ? '' : 'n'} ergänzt`)}>
            Neue Vorlagen ergänzen ({fehlend.length})
          </button>
        )}
        <button
          className="knopf text"
          disabled={laeuft}
          onClick={async () => {
            if (!confirm('Alle Prompts auf die Vorlagen zurücksetzen? Eigene Änderungen gehen verloren.')) return;
            setListe(await api<PromptDef[]>('DELETE', '/api/prompts'));
            melde('Auf die Vorlagen zurückgesetzt');
          }}
        >
          Alle zurücksetzen
        </button>
      </div>
    </div>
  );
}
