---
name: Atlas Provisions
description: Dark, quiet, number-first UI shared by the Atlas apps
colors:
  ink: "#0f1110"
  surface: "#171a18"
  field: "#222624"
  line: "#262a27"
  field-edge: "#3d443f"
  text: "#ecebe6"
  muted: "#a9aca5"
  faint: "#8f928b"
  herb: "#8fc48d"
  herb-light: "#b3dcb1"
  herb-deep: "#1d2a1d"
  herb-edge: "#3a5a39"
  warn: "#e06c75"
  warn-light: "#f0959c"
  panel-warn: "#1f1617"
  row-warn: "#2a1d1f"
  edge-warn: "#4a2a2e"
  muted-warn: "#b89c9f"
typography:
  display:
    fontFamily: "Inter, system-ui, sans-serif"
    fontSize: "3rem"
    fontWeight: 600
    lineHeight: 1
    letterSpacing: "-0.025em"
  figure:
    fontFamily: "Inter, system-ui, sans-serif"
    fontSize: "1.875rem"
    fontWeight: 700
    letterSpacing: "-0.025em"
    fontFeature: "tnum"
  title:
    fontFamily: "Inter, system-ui, sans-serif"
    fontSize: "1.25rem"
    fontWeight: 600
    letterSpacing: "-0.025em"
  body:
    fontFamily: "Inter, system-ui, sans-serif"
    fontSize: "1rem"
    fontWeight: 400
  label:
    fontFamily: "Inter, system-ui, sans-serif"
    fontSize: "0.875rem"
    fontWeight: 400
rounded:
  sm: "4px"
  lg: "8px"
  2xl: "16px"
  full: "9999px"
spacing:
  card: "20px"
  stack-phone: "20px"
  stack-desktop: "24px"
  gutter-phone: "24px"
  gutter-desktop: "40px"
components:
  button-primary:
    backgroundColor: "{colors.herb}"
    textColor: "{colors.ink}"
    rounded: "{rounded.lg}"
    padding: "0 16px"
    height: "44px"
  button-secondary:
    textColor: "{colors.text}"
    rounded: "{rounded.lg}"
    padding: "0 16px"
    height: "44px"
  button-danger:
    backgroundColor: "{colors.warn}"
    textColor: "{colors.ink}"
    rounded: "{rounded.lg}"
    padding: "0 16px"
    height: "44px"
  input:
    backgroundColor: "{colors.field}"
    textColor: "{colors.text}"
    rounded: "{rounded.lg}"
    padding: "0 12px"
    height: "44px"
  card:
    backgroundColor: "{colors.surface}"
    rounded: "{rounded.2xl}"
    padding: "20px"
---

# Design System: Atlas Provisions

The look shared by the Atlas apps, taken from Atlas Finances. The code is the source. Colours are CSS variables in
`web/src/index.css`, named in `web/tailwind.config.js`. Control styles are in `web/src/components/ui.ts`. Sheets and
dialogs are in `web/src/index.css` (the `dialog.sheet` rules) and `web/src/components/scrollLock.ts`.
`web/src/styleScale.test.ts` fails the build on hand-typed sizes, radii, letter-spacing, line heights and hex colours,
and on em dashes in interface text. When a token or a rule changes, change this file too.

Token names here differ from the Finances file in three places: `paper` is the main text colour (Finances: `text`),
`edge` is the field-edge outline (Finances: `field-edge`), and `line2` and `chip` are older aliases of `line` and
`field`. Use `paper` and `edge` in new code. The values are the same.

## Overview

A dark, quiet tool for someone who opens it to read a number and leave. Near-black green-grey surfaces, one typeface,
one green, one red. The figures are the loudest thing on the screen. The app has two appearances, Dark (the default)
and Black (see Appearance below). Neither is a light theme.

It is used on a phone as much as on a desktop, so both are designed, not one shrunk from the other.

## Colors

### Primary
- **Herb** (#8fc48d): the main action, money in, under budget, the current choice. Herb light is for links and active
  navigation. Herb deep with herb edge is the quiet filled version, for a pressed filter, a planned cell or a good-news
  panel.

### Neutral
- **Ink** is the page, **surface** a card or a sheet, **field** the inside of an input or a pressed chip.
- **Line** separates: card edges and dividers. **Edge** (field edge) outlines anything a person can press or type in.
- **Paper** is the main text. **Muted** is labels and secondary text. **Faint** is fine print and placeholders.

### Status
- **Warn** (#e06c75) fills bars and destructive buttons. **Warn light** (#f0959c) is red as text.
- **Panel warn**, **row warn**, **edge warn** and **muted warn** are the over-budget versions of surface, row, outline and
  secondary text.

### Appearance: Black
Black (AMOLED) is chosen per device, from Household on a phone and from the sidebar on a desktop. It sets `data-theme`
on `<html>`. Text and herb keep their values so text keeps its contrast. Only the page and the surfaces change.

| Token   | Dark        | Black       |
|---------|-------------|-------------|
| ink     | #0f1110     | #000000     |
| surface | #171a18     | #0a0a0a     |
| field   | #222624     | #161616     |
| line    | #262a27     | #1f1f1f     |
| edge    | #3d443f     | #3d443f     |

The outline stays the same in both, so pressable controls stay visible on black.

### Rules
**The One Red Rule.** Red means over budget, owed, below zero, an error, or a delete. No orange, no second warning colour.

**The Red Text Rule.** Red words and numbers use warn light, never warn.

**The No Red On Green Rule.** A cell that is over gets a red tint, not red text on a green tint. Tints behind text stop at
30% red or 40% herb, which keeps text above 4.5:1.

**The Edge Rule.** If it can be pressed, its outline is edge. If it only holds things, its outline is line.

## Typography

Inter throughout, with tabular figures so columns of money line up.

- **Display** (600, 36px phone, 48px desktop): the screen title.
- **Figure** (700, 24px phone, 30px desktop): the one number a card is about.
- **Title** (600, 18px phone, 20px desktop): a card's heading, or a sheet's heading.
- **Body** (400, 14px phone, 16px desktop). Text inputs stay 16px on phones so iOS does not zoom.
- **Label** (400, 14px) for card labels. 12px is for fine print only, and nothing is smaller.
- Small capitals with wide tracking are for section labels, day headings and the week caption.
- Paragraphs use `text-wrap: pretty` (set once in `web/src/index.css`), so a paragraph does not end on one word.

## Layout

- One column on phones, up to 480px wide with 24px gutters. Desktop starts at 1024px: a fixed 240px sidebar, content up
  to 1680px wide, 40px gutters.
- Cards stack 20px apart on phones and 24px on desktop.
- Phones have a sticky header and a fixed bottom tab bar. Each tab is at least 56px tall, the tabs share the width
  evenly, and the bottom padding of the page clears the bar and the safe-area inset. Desktop has the sidebar instead.
- Every screen must work at 320px wide with nothing overlapping and no sideways scroll for the page. A wide grid scrolls
  inside its own box: the planner grid below about 400px, with a cell at least 40px wide. A table can also scroll inside
  its card with the first column fixed.
- A long list gets the full width rather than one tall column beside an empty one. On a desktop, a store's aisle groups
  flow into two or three columns inside its full-width section, and each group stays whole.
- The week switcher keeps its arrows and range on one row at 320px. "This week" sits on its own line on phones.

## Elevation & Depth

Flat. Depth is the step from ink to surface to field, plus a one-pixel edge. No gradients or glass. A dimmed backdrop
is the only layer over a page. Two things float and carry a shadow: a desktop popover beside a grid cell and a toast.
A menu's list fades out at its foot when more rows are below.

## Shapes

8px for controls and small rows, 16px for cards and sheets, fully round for filters, tags and icon buttons, 4px for tiny
badges and legend squares. Bars are rounded at both ends.

## Components

- **Buttons:** 44px tall, 8px corners, medium weight. Primary is filled herb with ink text, one per view. Secondary is an
  outline in edge. Danger is filled warn, or an outline in warn with warn light text in a confirm. Disabled is 40%
  opacity.
- **Text buttons and links:** at least 44px tall. Where the link sits in running text, a negative vertical margin keeps
  the line height, so the hit area grows and the layout does not.
- **Inputs:** 44px tall, field background, edge outline that turns herb on focus, with a clear button when filled.
- **Cards:** surface, line edge, 20px padding. A card holds one subject.
- **Filters and tags:** round. A filter has an edge outline and fills herb deep when on. A tag has a line outline and
  cannot be pressed.
- **Sheets and dialogs:** every pop-up is a native `<dialog>` with the class `sheet`, or a menu built on the same rules.
  - On a phone (below 1024px) it is a bottom sheet: full width, attached to the bottom, rounded top corners (16px),
    at most 75% of the screen tall (`75dvh`), with its content scrolling inside. It slides up in 260ms, and its backdrop
    fades in over 200ms. Both are off when the device asks for reduced motion.
  - On a desktop it is a centred panel: rounded 16px, at most 520px wide and 92% of the screen tall.
  - The dialog's card is the inner `.sheet-panel`. The dialog itself is transparent, so a click on the backdrop closes it
    and a click in the card does not.
  - Backdrop: black at 60%.
  - A sheet that loads its rows opens at its full height so it does not jump. The store picker does this with a
    fixed minimum height on a phone.
  - The page behind a pop-up does not scroll. `useScrollLock()` in `scrollLock.ts` counts the open pop-ups and unlocks the
    page when the last one closes. It keeps the scrollbar's width as padding, so the page does not shift.
  - Escape closes a pop-up. Focus returns to what opened it. A dialog that is running work cannot be dismissed.
  - A desktop popover that is anchored to a grid cell is not a sheet. It closes on scroll and does not lock the page.
- **Focus:** a 2px herb outline, offset 2px. Motion is off when the device asks for reduced motion.

## Motion

Motion gives feedback and never decorates a number. Every piece is off, or reduced to nothing, when the device asks for
less motion. The code is `web/src/components/motion.tsx` (hooks and components), `web/src/components/ProduceDrift.tsx`
and the "Motion" section of `web/src/index.css`.

- **Press:** the shared button classes in `ui.ts` shrink to 97% while pressed.
- **Switches:** a flipped switch springs (a dip, an overshoot, then rest). One listener in `installMotion()` covers all of them.
- **Saves:** a save shows a spinner while it runs, then a tick for 1.2 s, then the label again (`useSaveState`, `SaveLabel`).
  A failed save goes straight back to the label and shows its error. A save started during the tick starts at once.
- **Shake:** a field that fails validation shakes once with a red outline (`shake`). Shake on submit, or on blur for a
  field that is still wrong. Never on every key.
- **Totals:** a figure that changes rolls to its new value (`CountUp`, money through `dollars`). The week's spending, the
  over-budget amount and the shopping list totals roll.
- **Shopping list:** a checked item's strike-through draws across, and its name fades to the done colour.
- **Open rows:** a Disclosure opens and closes by its height.
- **Cursor glow (desktop only):** an open card or a tip takes a faint herb glow under the cursor (`data-glow`, 7%).
  Touch screens never run it.
- **Produce drift:** faint stroke drawings of produce and herbs sit in one fixed layer behind the Week, List, Pantry and
  Household screens (`Page drift`). The layer is 7% opacity, moves only by transform over 200 s, and takes no pointer
  events. It is never inside a dialog or a sheet, and text never sits on it.

## Provisions specifics

These are in Atlas Provisions and not in Atlas Finances.

- **Placemat mark:** the logo is the app icon without its dark ground or fringe: the globe as a dinner plate, a
  walnut-handled knife and fork, on moss linen. It is drawn in its own colours (`web/src/assets/logo-mark.svg`, shown by
  `web/src/components/Logo.tsx`), so the text colour around it does not matter. It is about one and a half times as wide
  as it is tall.
- **Week grid cells:** a meal is a button that fills the cell. Its state shows in its outline and fill:
  - A planned meal is surface. A leftover meal is transparent with an edge outline, and its link line says where it
    comes from (herb light, or warn light with "(skipped)" when that meal was skipped).
  - A skipped meal is faded, with its name struck through. A meal made instead shows "Made: ..." above the struck name.
  - "Makes ..." lists the later meals this one feeds. A pill of cuisine or tag is at most two per cell. It does not wrap,
    and it ends in an ellipsis, with the full text in the title.
  - Two lines of a status line at most, with an ellipsis. A cell never grows past its own box (it has `overflow-hidden`).
  - Today's day header inverts: paper fill with ink text. A selected day that is not today is herb deep with herb light text.
- **Cravings and fixed meals:** a craving is a removable chip with an edge outline and herb light text. A fixed meal in
  the planner cell reads "Fixed" in muted text, and a changed one is herb deep.
- **Store price-sync dots:** a dot beside each store name in Household. Herb is a fresh price, faint is a stale one, and
  a hollow ring (muted border) is no price read yet. The dot has a title and a screen-reader label with the detail. Its
  text label appears from the small breakpoint up.
- **Prep list:** the prep card (desktop) and the prep block for a day (phone) are h2 headings after the page's h1, with
  the total minutes in the title.
- **Full-screen meal view on a phone:** the meal opens as a full-screen page with a Back button and the day and meal as
  a caption, not a sheet, because cooking needs the whole screen. Focus stays inside it. On a desktop the same meal is a
  side panel of 460px. The page behind does not scroll in either.
- **Planner grids:** the time-caps and who's-eating grids share one layout. Day headers are 36px tall, row headers match
  the cell height, and a bulk "Set to" action and "Clear selection" are 44px. Cells are 44px tall, and 48px on a desktop
  in the who's-eating grid.
- **Household:** an index of five groups; each group is its own page (two panes on desktop).
- **Cuisine colours:** each cuisine has a muted colour in `shared/src/cuisines.ts` (`cuisineColor`). It is a dot beside
  a cuisine's name (Household, the recipe library sheet, a meal's cuisine pill) or a thin stripe down a Week cell. The
  name is always in text beside it. Hues avoid orange (15 to 45 degrees) and red, and stay off herb green. Each is at
  least 5:1 on the Dark surface and the Black page. `basic` is the neutral for a meal with no cuisine.
- **Stamps:** `Stamp` in `web/src/components/Stamp.tsx` is a tilted double ring with worn ink. A past week under budget
  is stamped "Under budget", inked in its most-cooked dinner cuisine (herb when no dinner has one). A past meal cooked as
  planned gets a small "Cooked" stamp on a phone card, and a check mark in a grid cell.
- **Stats strip:** on the Week screen, from `GET /stats` (`planStats` in `shared/src/stats.ts`). It shows meals cooked and
  cuisines this month, and the average weekly spend over the last four planned weeks: saved in herb light, or over in
  warn light. A phone scrolls it sideways. The figures roll with `CountUp`.

## Do's and Don'ts

### Do:
- **Do** use Tailwind's built-in sizes and the shared button and input styles.
- **Do** keep anything tappable at least 44px tall. Small chips that sit in a group, and day headers in a grid, can be 36px.
- **Do** write short, plain labels. One word when one word will do.
- **Do** show dates as "Dec 28, 2026" or "Sun Dec 27", never as ISO dates such as 2026-12-28.
- **Do** keep the reader's place after an edit.
- **Do** name the cell, the chip or the row with a screen-reader label where the visible text is a number or a symbol.

### Don't:
- **Don't** use orange, or a second accent colour.
- **Don't** rely on colour alone. Pair it with a word, a sign or a position.
- **Don't** put em dashes in interface text. Use a comma, a colon or a full stop. A date range keeps its en dash.
- **Don't** use an empty-cell dash as the only marker. An en dash with a screen-reader label is fine.
- **Don't** repeat what the page title already says in a section or a label.
- **Don't** let a sheet or button change size or state just after it opens.
- **Don't** lock the page for a desktop popover, or let a phone sheet go taller than 75% of the screen.
