// Shared control styles. Values follow atlas-finances/DESIGN.md: 44px tall (the tap minimum), 8px corners for
// controls, field edge for anything pressable or typeable, line for non-interactive dividers.
// The button styles carry `press`, so they shrink a little while pressed (index.css, "Motion").

// Small caps for section labels and card labels.
export const eyebrow = 'text-xs uppercase tracking-wider text-muted';

// Text inputs and textareas: field fill, field-edge outline, 16px so iOS does not zoom.
export const fieldCls =
  'h-11 w-full rounded-lg border border-edge bg-field px-3 text-base text-paper placeholder:text-faint focus:border-herb focus:outline-none';

// Round filter and tag chips. A tag is not pressable and uses a line outline. A pressable filter has a field-edge
// outline and fills herb deep when on. Chips in a group may be 36px; these are 44px.
export const chipBase = 'inline-flex h-11 items-center rounded-full border text-sm';

export const ctaBtn =
  'press h-[52px] w-full rounded-lg bg-herb text-base font-medium text-ink disabled:cursor-not-allowed disabled:opacity-40';

// Primary: the one main action in a view. Filled herb with ink text.
export const primaryBtn =
  'press inline-flex h-11 items-center justify-center rounded-lg bg-herb px-4 text-sm font-medium text-ink disabled:opacity-40 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-herb focus-visible:ring-offset-2 focus-visible:ring-offset-ink';

export const addBtn = 'press h-11 shrink-0 rounded-lg bg-herb px-4 text-sm font-medium text-ink';

// Secondary: an outline button, field-edge as it can be pressed.
export const secondaryBtn =
  'press flex h-11 items-center justify-center rounded-lg border border-edge px-4 text-sm text-paper';

// Danger, as an outline: the Remove action of a destructive dialog. Warn edge, warn-light text.
export const dangerOutlineBtn =
  'press flex h-11 items-center justify-center rounded-lg border border-warn px-4 text-sm font-medium text-warnLight';

export const linkBtn = 'min-h-11 text-sm text-herb';

export const removeIconBtn =
  'flex h-11 w-11 shrink-0 items-center justify-center rounded-full text-lg text-muted';

// Filter chips: a filter fills herb deep when on; the off state is an outline.
export function chipTone(selected: boolean): string {
  return selected ? 'border-edge bg-herbDeep text-herbLight' : 'border-edge text-muted';
}
