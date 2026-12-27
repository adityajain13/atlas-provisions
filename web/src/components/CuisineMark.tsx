import { cuisineColor } from '@provisions/shared';

// The colour of a cuisine, as a dot or a stripe. It is decoration: the cuisine's name is always in text beside it.

/** A small dot in a cuisine's colour. A meal with no cuisine gets the neutral colour. */
export function CuisineDot({ cuisine, className = '' }: { cuisine: string | undefined; className?: string }) {
  return (
    <span
      aria-hidden="true"
      className={`inline-block h-2.5 w-2.5 shrink-0 rounded-full ${className}`}
      style={{ backgroundColor: cuisineColor(cuisine) }}
    />
  );
}

/** A thin stripe down the left edge of a cell, in the cuisine's colour. The cell must be `relative` and `overflow-hidden`. */
export function CuisineStripe({ cuisine }: { cuisine: string }) {
  return <span aria-hidden="true" className="absolute inset-y-0 left-0 w-1" style={{ backgroundColor: cuisineColor(cuisine) }} />;
}
