// Siri und Kurzbefehle: Anleitung für den Kurzbefehl „Aufgabe notieren“ (POST /api/schnell),
// Adresse zum Kopieren und Standard-Rolle für Erfassungen ohne Rolle.

import { useEffect, useState } from 'react';
import { leseEinstellung, melde, schreibeEinstellung, useZustand } from './store.ts';
import { Abschnitt, Icon } from './ui.tsx';
import './schnell-push.css';

const ROLLE_KEY = 'alltag:schnell_rolle';

export async function kopiere(text: string, meldung = 'Kopiert'): Promise<boolean> {
  try {
    await navigator.clipboard.writeText(text);
    melde(meldung);
    return true;
  } catch {
    melde('Kopieren nicht möglich, bitte markieren und manuell kopieren', 'fehler');
    return false;
  }
}

/** Ein Wert zum Kopieren mit eigenem Knopf. */
export function KopierZeile({ text, label }: { text: string; label: string }) {
  const [kopiert, setKopiert] = useState(false);
  return (
    <div className="befehl-zeile">
      <code className="befehl">{text}</code>
      <button type="button" className="icon-knopf" aria-label={`${label} kopieren`} title={`${label} kopieren`} onClick={async () => setKopiert(await kopiere(text, `${label} kopiert`))}>
        <Icon name={kopiert ? 'check' : 'kopie'} gross={16} />
      </button>
    </div>
  );
}

/** Abschnitt im Konto. */
export function SchnellerfassungEinrichten() {
  const { rollen } = useZustand();
  const [rolle, setRolle] = useState<string | null>(null);
  const url = `${location.origin}/api/schnell`;

  useEffect(() => {
    leseEinstellung(ROLLE_KEY)
      .then((r) => setRolle(r))
      .catch(() => setRolle(null));
  }, []);

  const waehle = async (code: string | null) => {
    try {
      await schreibeEinstellung(ROLLE_KEY, code);
      setRolle(code);
      melde(code ? `Standard-Rolle: ${rollen.find((r) => r.code === code)?.name ?? code}` : `Standard-Rolle: erste Rolle (${rollen[0]?.name ?? ''})`);
    } catch (err) {
      melde((err as Error).message, 'fehler');
    }
  };

  return (
    <Abschnitt
      titel="Siri und Kurzbefehle"
      hinweis="Aufgaben per Sprache („Hey Siri, Aufgabe notieren“) oder aus dem Teilen-Menü erfassen, z. B. eine Mail. Der Text wird wie in der App als Kurzschrift gelesen."
    >
      <div className="feld">
        <label>Adresse für den Kurzbefehl</label>
        <KopierZeile text={url} label="Adresse" />
      </div>

      <div className="feld">
        <label>Rolle, wenn du keine nennst</label>
        <div className="segmente" role="group" aria-label="Standard-Rolle">
          {rollen.map((r) => (
            <button key={r.code} type="button" className={`segment ${(rolle ?? rollen[0]?.code) === r.code ? 'an' : ''}`} onClick={() => waehle(r.code === rollen[0]?.code ? null : r.code)} title={r.name}>
              {r.code} · {r.kurz}
            </button>
          ))}
        </div>
        <p className="leise klein-text">Ein Rollenbuchstabe am Anfang („S Firewall prüfen“) oder eine Person mit Rolle geht immer vor.</p>
      </div>

      <details className="hilfe schnell-anleitung">
        <summary>Kurzbefehl „Aufgabe notieren“ einrichten (iPhone, iPad, Mac)</summary>
        <ol className="schnell-schritte">
          <li>
            <b>API-Zugang anlegen.</b> In der App unter Einstellungen → API-Zugänge einen Zugang mit Recht <b>Schreiben</b> anlegen, z. B. „Kurzbefehl iPhone“. Den Token kopieren, er wird nur einmal angezeigt.
          </li>
          <li>
            <b>Kurzbefehl anlegen.</b> Kurzbefehle-App öffnen → <b>+</b>. Als erste Aktion <b>„Diktierten Text“</b> hinzufügen (für Siri). Wer lieber tippt, nimmt <b>„Nach Eingabe fragen“</b> (Typ Text).
          </li>
          <li>
            <b>„Inhalte von URL abrufen“</b> hinzufügen. URL: die Adresse oben. Auf „Mehr“ tippen:
            <ul>
              <li>Methode: <b>POST</b></li>
              <li>
                Header: <code>Authorization</code> = <code>Bearer </code> + dein Token, dazu <code>Accept</code> = <code>text/plain</code>
              </li>
              <li>
                Anfragetext: <b>JSON</b>, Feld <code>text</code> (Typ Text) = die Variable „Diktierter Text“ bzw. „Eingegebener Text“. Optional Feld <code>rolle</code>, z. B. <code>S</code>.
              </li>
            </ul>
          </li>
          <li>
            <b>„Ergebnis sprechen“</b> bzw. „Text sprechen“ mit dem Inhalt von URL hinzufügen. Siri sagt dann z. B. „Notiert: Angebot prüfen, fällig am 18.12.“
          </li>
          <li>
            <b>Name: „Aufgabe notieren“.</b> Dann reicht „Hey Siri, Aufgabe notieren“.
          </li>
          <li>
            <b>Teilen-Menü:</b> In den Details des Kurzbefehls „Im Share-Sheet anzeigen“ einschalten, Eingabe <b>Text</b> und <b>Mail</b> (bzw. „Artikel“). Statt „Diktierter Text“ dann die <b>Kurzbefehleingabe</b> als <code>text</code> senden. Bei einer Mail wird die erste Zeile der Titel, der Rest die Notiz.
          </li>
        </ol>
        <p className="hinweis">
          <b>Mac:</b> Die Kurzbefehle-App gibt es auch auf dem Mac (ab macOS 12). Kurzbefehle über iCloud erscheinen dort von selbst; auslösen über Siri, die Menüleiste, eine Tastenkombination oder das Teilen-Menü, z. B. in Mail.
        </p>
        <p className="hinweis">
          Kurzschrift funktioniert auch per Sprache, z. B. „S Firewall-Regeln prüfen bis Freitag“. Unbekannte Namen nach <code>&gt;</code>, <code>+</code> oder <code>@</code> legt die App als Person an. Ist die Funktion unter Einstellungen → Funktionen aus, antwortet die App „Nicht notiert“.
        </p>
        <p className="leise klein-text">
          Der Token steckt im Kurzbefehl. Teile den Kurzbefehl nicht weiter; wenn ein Gerät verloren geht, den Zugang unter Einstellungen → API-Zugänge widerrufen.
        </p>
      </details>
    </Abschnitt>
  );
}
