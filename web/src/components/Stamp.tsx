import { useId, type ReactNode } from 'react';

/**
 * A rubber stamp: a double ring, tilted, with the ink worn in small patches. The ink is a cuisine's colour (`ink`, a hex
 * from the palette) or a text colour class from the tokens (`inkClass`, such as text-herb). Its text is real text, so a
 * screen reader reads it as a word.
 */
export function Stamp({
  ink,
  inkClass = '',
  children,
  size = 'md',
  className = '',
}: {
  ink?: string;
  inkClass?: string;
  children: ReactNode;
  size?: 'sm' | 'md';
  className?: string;
}) {
  // One filter per stamp, so two stamps on a screen do not share an id.
  const filterId = `stamp-${useId().replace(/[^a-zA-Z0-9]/g, '')}`;
  const text = size === 'sm' ? 'text-xs' : 'text-sm';
  const rotate = size === 'sm' ? '-rotate-3' : '-rotate-6';
  return (
    <span className={`relative inline-flex shrink-0 select-none items-center justify-center ${rotate} ${className}`}>
      <svg width="0" height="0" className="absolute" aria-hidden="true" focusable="false">
        <defs>
          <filter id={filterId} x="0" y="0" width="100%" height="100%">
            {/* Thresholded noise: where it is high, the ink is left out, so the stamp looks worn in patches. */}
            <feTurbulence type="fractalNoise" baseFrequency="0.75" numOctaves="2" seed="5" result="noise" />
            <feColorMatrix in="noise" type="matrix" values="0 0 0 0 0  0 0 0 0 0  0 0 0 0 0  0 0 0 -4 2.6" result="speckle" />
            <feComposite in="SourceGraphic" in2="speckle" operator="in" />
          </filter>
        </defs>
      </svg>
      <span
        className={`inline-flex items-center rounded-md border-4 border-double px-2.5 py-1 font-semibold uppercase leading-tight tracking-wider ${text} ${inkClass}`}
        style={{ filter: `url(#${filterId})`, ...(ink ? { color: ink } : {}) }}
      >
        {children}
      </span>
    </span>
  );
}
