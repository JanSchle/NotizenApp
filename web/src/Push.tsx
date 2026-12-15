// Push-Mitteilungen auf diesem Gerät (Web Push ohne Inhalt). Die Erlaubnis wird nur auf Knopfdruck
// erfragt. Der Server schickt nur ein leeres Signal; der Service Worker holt die Zahlen selbst
// (GET /api/push/inhalt) und zeigt die Mitteilung an.

import { useCallback, useEffect, useState } from 'react';
import { api, leseEinstellung, melde, schreibeEinstellung } from './store.ts';
import { Icon } from './ui.tsx';
import './schnell-push.css';

const ZEIT_KEY = 'alltag:push_zeit';
const STANDARD_ZEIT = '07:30';

type Zustand = 'laedt' | 'nicht-unterstuetzt' | 'home-bildschirm' | 'verweigert' | 'an' | 'aus';

const istIos = () => /iPhone|iPad|iPod/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
const istInstalliert = () => window.matchMedia('(display-mode: standalone)').matches || (navigator as Navigator & { standalone?: boolean }).standalone === true;
const unterstuetzt = () => 'serviceWorker' in navigator && 'PushManager' in window && 'Notification' in window;

function geraetName(): string {
  const ua = navigator.userAgent;
  if (/iPhone/.test(ua)) return 'iPhone';
  if (/iPad/.test(ua) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1)) return 'iPad';
  if (/Android/.test(ua)) return 'Android';
  if (/Macintosh/.test(ua)) return 'Mac';
  if (/Windows/.test(ua)) return 'Windows';
  return 'Gerät';
}

function schluesselBytes(b64url: string): Uint8Array<ArrayBuffer> {
  const b64 = b64url.replace(/-/g, '+').replace(/_/g, '/') + '='.repeat((4 - (b64url.length % 4)) % 4);
  const roh = atob(b64);
  const out = new Uint8Array(new ArrayBuffer(roh.length));
  for (let i = 0; i < roh.length; i++) out[i] = roh.charCodeAt(i);
  return out;
}

const gleicheBytes = (a: ArrayBuffer | null | undefined, b: Uint8Array) => {
  if (!a || a.byteLength !== b.length) return false;
  const x = new Uint8Array(a);
  return x.every((v, i) => v === b[i]);
};

/** Abschnitt in den Einstellungen: Mitteilungen auf diesem Gerät ein/aus. */
export function PushGeraet() {
  const [zustand, setZustand] = useState<Zustand>('laedt');
  const [laeuft, setLaeuft] = useState(false);
  const [zeit, setZeit] = useState(STANDARD_ZEIT);
  const [gespeichert, setGespeichert] = useState(STANDARD_ZEIT);
  const [geraete, setGeraete] = useState<number | null>(null);

  const pruefen = useCallback(async () => {
    if (istIos() && !istInstalliert()) return setZustand('home-bildschirm');
    if (!unterstuetzt()) return setZustand('nicht-unterstuetzt');
    if (Notification.permission === 'denied') return setZustand('verweigert');
    try {
      // getRegistration statt ready: ohne Service Worker (Entwicklungsmodus) nicht ewig warten
      const reg = await navigator.serviceWorker.getRegistration();
      const sub = reg ? await reg.pushManager.getSubscription() : null;
      if (sub && Notification.permission === 'granted') {
        // neuer Server-Schlüssel (z. B. nach einer Wiederherstellung): altes Abo taugt nicht mehr
        const { schluessel } = await api<{ schluessel: string }>('GET', '/api/push/schluessel');
        if (!gleicheBytes(sub.options.applicationServerKey, schluesselBytes(schluessel))) {
          await sub.unsubscribe();
          return setZustand('aus');
        }
        // Server auf Stand halten (z. B. nach einem Gerätewechsel des Kontos)
        await api('POST', '/api/push/abo', { endpoint: sub.endpoint, geraet: geraetName() });
        setZustand('an');
      } else setZustand('aus');
    } catch {
      setZustand('aus');
    }
  }, []);

  const status = useCallback(async () => {
    try {
      const s = await api<{ geraete: unknown[]; zeit: string }>('GET', '/api/push/status');
      setGeraete(s.geraete.length);
      setZeit(s.zeit);
      setGespeichert(s.zeit);
    } catch {
      /* ohne Verbindung: Standard anzeigen */
    }
  }, []);

  useEffect(() => {
    void pruefen().then(status);
  }, [pruefen, status]);

  const einschalten = async () => {
    setLaeuft(true);
    try {
      // Erlaubnis nur auf Knopfdruck (Safari verlangt eine Nutzeraktion)
      const erlaubnis = await Notification.requestPermission();
      if (erlaubnis !== 'granted') {
        setZustand(erlaubnis === 'denied' ? 'verweigert' : 'aus');
        return;
      }
      const { schluessel } = await api<{ schluessel: string }>('GET', '/api/push/schluessel');
      const key = schluesselBytes(schluessel);
      const reg = await navigator.serviceWorker.ready;
      let sub = await reg.pushManager.getSubscription();
      if (sub && !gleicheBytes(sub.options.applicationServerKey, key)) {
        await sub.unsubscribe(); // anderer Server-Schlüssel: neu abonnieren
        sub = null;
      }
      sub ??= await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: key });
      await api('POST', '/api/push/abo', { endpoint: sub.endpoint, geraet: geraetName() });
      setZustand('an');
      melde('Mitteilungen auf diesem Gerät eingeschaltet');
      await status();
    } catch (err) {
      melde((err as Error).message || 'Einschalten nicht möglich', 'fehler');
    } finally {
      setLaeuft(false);
    }
  };

  const ausschalten = async () => {
    setLaeuft(true);
    try {
      const reg = await navigator.serviceWorker.ready;
      const sub = await reg.pushManager.getSubscription();
      if (sub) {
        await api('DELETE', '/api/push/abo', { endpoint: sub.endpoint }).catch(() => undefined);
        await sub.unsubscribe();
      }
      setZustand('aus');
      melde('Mitteilungen auf diesem Gerät ausgeschaltet');
      await status();
    } catch (err) {
      melde((err as Error).message, 'fehler');
    } finally {
      setLaeuft(false);
    }
  };

  const testen = async () => {
    setLaeuft(true);
    try {
      const r = await api<{ gesendet: number; entfernt: number; fehler: number }>('POST', '/api/push/test');
      if (r.gesendet) melde(`Test an ${r.gesendet} ${r.gesendet === 1 ? 'Gerät' : 'Geräte'} gesendet. Die Mitteilung kommt in wenigen Sekunden.`);
      else melde('Test nicht zugestellt. Bitte aus- und wieder einschalten.', 'fehler');
      await status();
    } catch (err) {
      melde((err as Error).message, 'fehler');
    } finally {
      setLaeuft(false);
    }
  };

  const zeitSpeichern = async (wert: string) => {
    if (!/^\d{2}:\d{2}$/.test(wert)) return;
    setZeit(wert);
    try {
      await schreibeEinstellung(ZEIT_KEY, wert === STANDARD_ZEIT ? null : wert);
      setGespeichert(wert);
      melde(`Morgen-Mitteilung um ${wert} Uhr`);
    } catch (err) {
      melde((err as Error).message, 'fehler');
    }
  };

  useEffect(() => {
    // Einstellung direkt lesen, falls /api/push/status nicht erreichbar war
    leseEinstellung(ZEIT_KEY)
      .then((z) => {
        if (!z) return;
        setZeit(z);
        setGespeichert(z);
      })
      .catch(() => undefined);
  }, []);

  return (
    <div className="push-geraet">
      <p className="hinweis">
        Morgens ein Hinweis, wenn etwas überfällig, heute fällig oder nachzuhaken ist, und sobald dir ein Kollege eine Aufgabe zuweist. Die Mitteilung zeigt nur Zahlen, nie Titel.
      </p>

      {zustand === 'laedt' && <p className="leise">Prüfe dieses Gerät …</p>}
      {zustand === 'home-bildschirm' && (
        <p className="hinweis warnung">
          Auf iPhone und iPad gehen Mitteilungen nur aus der App auf dem Home-Bildschirm (ab iOS 16.4): in Safari Teilen → „Zum Home-Bildschirm“, dann die App von dort öffnen und hier einschalten.
        </p>
      )}
      {zustand === 'nicht-unterstuetzt' && <p className="hinweis warnung">Dieser Browser unterstützt keine Push-Mitteilungen.</p>}
      {zustand === 'verweigert' && (
        <p className="hinweis warnung">
          Mitteilungen sind für die App verweigert. Ändern: auf dem iPhone unter Einstellungen → Mitteilungen → Aufgaben, auf dem Mac unter Systemeinstellungen → Mitteilungen bzw. in den Website-Einstellungen des Browsers.
        </p>
      )}

      {(zustand === 'an' || zustand === 'aus') && (
        <>
          <p className="push-status">
            <span className={`push-punkt ${zustand === 'an' ? 'push-an' : ''}`} aria-hidden="true" />
            {zustand === 'an' ? 'Auf diesem Gerät eingeschaltet' : 'Auf diesem Gerät aus'}
            {geraete !== null && geraete > 0 && <span className="leise"> · insgesamt {geraete} {geraete === 1 ? 'Gerät' : 'Geräte'}</span>}
          </p>
          <div className="knopf-gruppe">
            {zustand === 'aus' ? (
              <button className="knopf primaer" onClick={einschalten} disabled={laeuft}>
                <Icon name="check" gross={16} /> Auf diesem Gerät einschalten
              </button>
            ) : (
              <>
                <button className="knopf" onClick={testen} disabled={laeuft}>
                  Test senden
                </button>
                <button className="knopf text" onClick={ausschalten} disabled={laeuft}>
                  Ausschalten
                </button>
              </>
            )}
          </div>
        </>
      )}

      <div className="feld feld-schmal push-zeit">
        <label htmlFor="push-zeit">Morgen-Mitteilung um</label>
        <input id="push-zeit" type="time" value={zeit} step={300} onChange={(e) => setZeit(e.target.value)} onBlur={(e) => e.target.value !== gespeichert && zeitSpeichern(e.target.value)} />
      </div>
    </div>
  );
}
