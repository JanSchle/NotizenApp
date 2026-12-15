// Ziehen von Kalender-Einträgen auf einen anderen Tag, mit Pointer Events und ohne Abhängigkeit.
// Maus und Stift: Ziehen beginnt nach ein paar Pixeln Bewegung. Touch: erst nach langem Drücken,
// damit normales Wischen weiter scrollt. Ziel ist jedes Element mit data-kal-tag="YYYY-MM-DD".

import { useCallback, useEffect, useLayoutEffect, useRef, useState, type PointerEvent as ReactPointerEvent } from 'react';

const LANG_DRUECKEN_MS = 420;
const TOUCH_TOLERANZ = 10; // so weit darf der Finger beim langen Drücken wandern
const MAUS_SCHWELLE = 5;
const RAND = 56; // Abstand zum Fensterrand, ab dem beim Ziehen gescrollt wird

/** Tag unter dem Punkt, oder null. */
function tagAn(x: number, y: number): string | null {
  const el = document.elementFromPoint(x, y)?.closest('[data-kal-tag]');
  return el?.getAttribute('data-kal-tag') ?? null;
}

/** Unterdrückt den Klick, den der Browser nach dem Loslassen noch auslöst. */
function klickSchlucken(): void {
  const weg = (e: Event) => {
    e.stopPropagation();
    e.preventDefault();
  };
  window.addEventListener('click', weg, { capture: true, once: true });
  setTimeout(() => window.removeEventListener('click', weg, { capture: true }), 400);
}

export interface Zug<T> {
  ding: T;
  /** Tag, über dem gerade gezogen wird */
  ziel: string | null;
}

/**
 * Liefert den laufenden Zug, eine Ref für das mitlaufende Abbild (wird direkt positioniert,
 * ohne bei jeder Bewegung neu zu rendern) und `griff(ding)` mit den Handlern für das Element.
 */
export function useZiehen<T>(onAblegen: (ding: T, tag: string) => void, darf: (ding: T) => boolean = () => true) {
  const [zug, setZug] = useState<Zug<T> | null>(null);
  const abbild = useRef<HTMLDivElement>(null);
  const pos = useRef({ x: 0, y: 0 });
  const abbrechen = useRef<(() => void) | null>(null);
  const ablegen = useRef(onAblegen);
  ablegen.current = onAblegen;
  // Solange gezogen wird, darf die Seite unter dem Finger nicht scrollen. Der Hörer hängt dauerhaft
  // (nicht passiv), damit der Browser ihn schon beim Aufsetzen des Fingers kennt.
  const ziehtGerade = useRef(false);
  useEffect(() => {
    const h = (e: TouchEvent) => {
      if (ziehtGerade.current) e.preventDefault();
    };
    window.addEventListener('touchmove', h, { passive: false });
    return () => window.removeEventListener('touchmove', h);
  }, []);

  // Abbild vor dem Zeichnen an die aktuelle Position setzen
  useLayoutEffect(() => {
    if (zug && abbild.current) abbild.current.style.transform = `translate(${pos.current.x}px, ${pos.current.y}px)`;
  }, [zug]);

  useEffect(() => () => abbrechen.current?.(), []);

  const start = useCallback(
    (ev: ReactPointerEvent, ding: T) => {
      if (!darf(ding) || abbrechen.current) return;
      if (ev.pointerType === 'mouse' && ev.button !== 0) return;
      const id = ev.pointerId;
      const touch = ev.pointerType === 'touch';
      const x0 = ev.clientX;
      const y0 = ev.clientY;
      pos.current = { x: x0, y: y0 };
      let aktiv = false;
      let ziel: string | null = null;
      let timer: ReturnType<typeof setTimeout> | undefined;
      let scroller: ReturnType<typeof setInterval> | undefined;

      const setzeAbbild = () => {
        if (abbild.current) abbild.current.style.transform = `translate(${pos.current.x}px, ${pos.current.y}px)`;
      };
      const pruefeZiel = () => {
        const neu = tagAn(pos.current.x, pos.current.y);
        if (neu !== ziel) {
          ziel = neu;
          setZug({ ding, ziel });
        }
      };
      const aktivieren = () => {
        aktiv = true;
        ziehtGerade.current = true;
        document.body.classList.add('kal-zieht');
        if (touch) navigator.vibrate?.(12);
        window.getSelection()?.removeAllRanges();
        ziel = tagAn(pos.current.x, pos.current.y);
        setZug({ ding, ziel });
        // am Rand weiterscrollen, auch wenn der Finger stillsteht
        scroller = setInterval(() => {
          const y = pos.current.y;
          const dy = y < RAND ? -14 : y > window.innerHeight - RAND ? 14 : 0;
          if (dy) {
            window.scrollBy(0, dy);
            pruefeZiel();
          }
        }, 30);
      };

      const bewegen = (e: PointerEvent) => {
        if (e.pointerId !== id) return;
        pos.current = { x: e.clientX, y: e.clientY };
        if (!aktiv) {
          const weg = Math.hypot(e.clientX - x0, e.clientY - y0);
          if (touch) {
            if (weg > TOUCH_TOLERANZ) ende(false); // der Finger will scrollen
          } else if (weg > MAUS_SCHWELLE) aktivieren();
          return;
        }
        e.preventDefault();
        setzeAbbild();
        pruefeZiel();
      };
      const los = (e: PointerEvent) => {
        if (e.pointerId !== id) return;
        pos.current = { x: e.clientX, y: e.clientY };
        ende(true);
      };
      const abbruch = (e: PointerEvent) => {
        if (e.pointerId === id) ende(false);
      };
      const taste = (e: KeyboardEvent) => {
        if (e.key === 'Escape' && aktiv) {
          e.stopPropagation();
          ende(false);
        }
      };

      function ende(ablegenJa: boolean) {
        clearTimeout(timer);
        clearInterval(scroller);
        window.removeEventListener('pointermove', bewegen);
        window.removeEventListener('pointerup', los);
        window.removeEventListener('pointercancel', abbruch);
        window.removeEventListener('keydown', taste, true);
        abbrechen.current = null;
        ziehtGerade.current = false;
        if (aktiv) {
          klickSchlucken();
          document.body.classList.remove('kal-zieht');
          const tag = ablegenJa ? tagAn(pos.current.x, pos.current.y) : null;
          setZug(null);
          if (tag) ablegen.current(ding, tag);
        }
      }

      window.addEventListener('pointermove', bewegen);
      window.addEventListener('pointerup', los);
      window.addEventListener('pointercancel', abbruch);
      window.addEventListener('keydown', taste, true);
      abbrechen.current = () => ende(false);
      if (touch) timer = setTimeout(aktivieren, LANG_DRUECKEN_MS);
    },
    [darf],
  );

  const griff = (ding: T) => ({
    onPointerDown: (ev: ReactPointerEvent) => start(ev, ding),
    // langes Drücken soll kein Kontextmenü öffnen
    onContextMenu: (ev: { preventDefault: () => void }) => {
      if (darf(ding)) ev.preventDefault();
    },
  });

  return { zug, abbild, griff };
}
