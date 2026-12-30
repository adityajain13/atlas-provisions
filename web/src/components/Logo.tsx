import { useId } from 'react';
// The mark's shapes, without the outer svg element. Its clip-path id is __ID__, replaced per instance.
import MARK from '../assets/logo-mark.svg?raw';

type LogoProps = {
  /** Height in pixels. The mark is a placemat, so it is about one and a half times as wide. */
  size?: number;
  className?: string;
  /** The accessible name. */
  title?: string;
};

/**
 * The Atlas Provisions mark: the app icon without its dark ground or fringe, the globe as a dinner plate with a
 * walnut-handled knife and fork on moss linen. Drawn in the icon's own colours, so the text colour around it does not
 * matter.
 */
export function Logo({ size = 20, className, title = 'Atlas Provisions' }: LogoProps) {
  const id = `logo-${useId().replace(/:/g, '')}`;
  return (
    <svg
      width={Math.round(size * 1.48)}
      height={size}
      viewBox="17 29 74 50"
      className={className}
      role="img"
      aria-label={title}
      dangerouslySetInnerHTML={{ __html: MARK.replaceAll('__ID__', id) }}
    />
  );
}
