// Ziehen von Kanban-Karten mit Pointer Events, ohne Bibliothek.
// Maus und Stift: Ziehen beginnt nach 5 px Bewegung. Touch: erst nach langem Drücken (450 ms),
// vorher bricht jede Bewegung ab, damit seitliches Wischen und Scrollen wie gewohnt funktionieren.
// Während des Ziehens verhindert ein nicht-passiver touchmove-Hörer das Scrollen der Seite.

import { useCallback, useEffect, useLayoutEffect, useRef, useState, type PointerEvent as ReactPointerEvent, type RefObject } from 'react';

const LANG_DRUECKEN_MS = 450;
const TOUCH_TOLERANZ = 10;
const MAUS_SCHWELLE = 5;
const RAND = 48;

/** Elemente in der Karte, die selbst bedient werden und kein Ziehen starten. */
const NICHT_ZIEHEN = '.haken, .stern, .kanban-menue-knopf, input, select, textarea, a';

export interface Ziehen {
  /** Id der gezogenen Karte, solange gezogen wird */
  ziehtId: number | null;
  /** Spalte unter dem Finger bzw. Mauszeiger */
  zielSpalte: string | null;
  /** An onPointerDown der Karte hängen */
  start: (e: ReactPointerEvent<HTMLElement>, id: number, vonSpalte: string) => void;
  /** An onClickCapture der Karte hängen: schluckt den Klick, der auf ein Ablegen folgt */
  klickNachZiehen: (e: { preventDefault: () => void; stopPropagation: () => void }) => void;
}

export function useZiehen(boardRef: RefObject<HTMLElement | null>, ablegen: (id: number, ziel: string) => void): Ziehen {
  const [ziehtId, setZiehtId] = useState<number | null>(null);
  const [zielSpalte, setZielSpalte] = useState<string | null>(null);
  const ablegenRef = useRef(ablegen);
  useLayoutEffect(() => {
    ablegenRef.current = ablegen;
  });
  const abbrechenRef = useRef<(() => void) | null>(null);
  const zuletztGezogen = useRef(0);

  // Beim Verlassen der Ansicht ein laufendes Ziehen sauber beenden
  useEffect(() => () => abbrechenRef.current?.(), []);

  const start = useCallback(
    (e: ReactPointerEvent<HTMLElement>, id: number, vonSpalte: string) => {
      if (e.pointerType === 'mouse' && e.button !== 0) return;
      if ((e.target as HTMLElement).closest(NICHT_ZIEHEN)) return;
      abbrechenRef.current?.();

      const karte = e.currentTarget;
      const touch = e.pointerType === 'touch';
      const pid = e.pointerId;
      const x0 = e.clientX;
      const y0 = e.clientY;
      let x = x0;
      let y = y0;
      let aktiv = false;
      let geist: HTMLElement | null = null;
      let versatzX = 0;
      let versatzY = 0;
      let ziel: string | null = null;
      let timer: ReturnType<typeof setTimeout> | undefined;
      let raf = 0;

      const spalteUnter = (): string | null => document.elementFromPoint(x, y)?.closest<HTMLElement>('[data-spalte]')?.dataset.spalte ?? null;
      const zielPruefen = () => {
        const z = spalteUnter();
        if (z !== ziel) {
          ziel = z;
          setZielSpalte(z);
        }
      };
      const geistSetzen = () => {
        if (geist) geist.style.transform = `translate(${x - versatzX}px, ${y - versatzY}px) rotate(1.5deg)`;
      };

      // Am Rand des Boards seitlich, am Rand des Fensters senkrecht mitrollen
      const rollen = () => {
        const b = boardRef.current;
        if (b) {
          const r = b.getBoundingClientRect();
          if (x < r.left + RAND) b.scrollLeft -= 14;
          else if (x > r.right - RAND) b.scrollLeft += 14;
        }
        if (y < 70) window.scrollBy(0, -12);
        else if (y > window.innerHeight - 90) window.scrollBy(0, 12);
        zielPruefen();
        raf = requestAnimationFrame(rollen);
      };

      const aktivieren = () => {
        aktiv = true;
        const r = karte.getBoundingClientRect();
        versatzX = x - r.left;
        versatzY = y - r.top;
        geist = karte.cloneNode(true) as HTMLElement;
        geist.classList.add('kanban-geist');
        if (karte.closest('.kanban-kompakt')) geist.classList.add('kanban-kompakt');
        geist.setAttribute('aria-hidden', 'true');
        geist.style.width = `${r.width}px`;
        document.body.appendChild(geist);
        geistSetzen();
        document.body.classList.add('kanban-zieht');
        window.getSelection()?.removeAllRanges();
        navigator.vibrate?.(10);
        setZiehtId(id);
        zielPruefen();
        raf = requestAnimationFrame(rollen);
      };

      const bewegt = (ev: PointerEvent) => {
        if (ev.pointerId !== pid) return;
        x = ev.clientX;
        y = ev.clientY;
        if (!aktiv) {
          const weg = Math.hypot(x - x0, y - y0);
          if (touch) {
            if (weg > TOUCH_TOLERANZ) ende(false); // Wischen/Scrollen, kein langes Drücken
          } else if (weg > MAUS_SCHWELLE) aktivieren();
          return;
        }
        ev.preventDefault();
        geistSetzen();
        zielPruefen();
      };
      const losgelassen = (ev: PointerEvent) => {
        if (ev.pointerId === pid) ende(aktiv);
      };
      const abgebrochen = (ev: PointerEvent) => {
        if (ev.pointerId === pid) ende(false);
      };
      const taste = (ev: KeyboardEvent) => {
        if (ev.key === 'Escape' && aktiv) {
          ev.preventDefault();
          ev.stopPropagation();
          ende(false);
        }
      };
      // Nur während des Ziehens: Seite nicht scrollen (muss nicht-passiv sein, sonst ignoriert iOS das)
      const touchBewegt = (ev: TouchEvent) => {
        if (aktiv && ev.cancelable) ev.preventDefault();
      };
      // Langes Drücken öffnet sonst das Kontextmenü (Android) bzw. die Auswahl (iOS)
      const kontextmenue = (ev: Event) => {
        if (touch) ev.preventDefault();
      };

      function ende(ablegenJetzt: boolean) {
        clearTimeout(timer);
        cancelAnimationFrame(raf);
        document.removeEventListener('pointermove', bewegt);
        document.removeEventListener('pointerup', losgelassen);
        document.removeEventListener('pointercancel', abgebrochen);
        document.removeEventListener('keydown', taste, true);
        document.removeEventListener('touchmove', touchBewegt);
        karte.removeEventListener('contextmenu', kontextmenue);
        abbrechenRef.current = null;
        if (!aktiv) return;
        geist?.remove();
        document.body.classList.remove('kanban-zieht');
        zuletztGezogen.current = Date.now();
        setZiehtId(null);
        setZielSpalte(null);
        if (ablegenJetzt && ziel && ziel !== vonSpalte) ablegenRef.current(id, ziel);
      }

      if (touch) timer = setTimeout(aktivieren, LANG_DRUECKEN_MS);
      document.addEventListener('pointermove', bewegt, { passive: false });
      document.addEventListener('pointerup', losgelassen);
      document.addEventListener('pointercancel', abgebrochen);
      document.addEventListener('keydown', taste, true);
      document.addEventListener('touchmove', touchBewegt, { passive: false });
      karte.addEventListener('contextmenu', kontextmenue);
      abbrechenRef.current = () => ende(false);
    },
    [boardRef],
  );

  const klickNachZiehen = useCallback((e: { preventDefault: () => void; stopPropagation: () => void }) => {
    if (Date.now() - zuletztGezogen.current < 400) {
      e.preventDefault();
      e.stopPropagation();
    }
  }, []);

  return { ziehtId, zielSpalte, start, klickNachZiehen };
}
