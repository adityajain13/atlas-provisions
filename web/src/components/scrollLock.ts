// Stops the page behind a pop-up from scrolling while it is open. Counted, so pop-ups stacked on each other (a confirm
// over a sheet) unlock only when the last one closes. The scrollbar's width is kept as padding, so the page does not
// shift sideways when the scrollbar goes.
import { useEffect } from 'react';

let locks = 0;

/** Locks the page while `active` is true and the calling component is mounted. */
export function useScrollLock(active = true): void {
  useEffect(() => {
    if (!active) return;
    const root = document.documentElement;
    if (locks === 0) {
      const gap = window.innerWidth - root.clientWidth;
      root.style.overflow = 'hidden';
      if (gap > 0) root.style.paddingRight = `${gap}px`;
    }
    locks += 1;
    return () => {
      locks -= 1;
      if (locks === 0) {
        root.style.overflow = '';
        root.style.paddingRight = '';
      }
    };
  }, [active]);
}
