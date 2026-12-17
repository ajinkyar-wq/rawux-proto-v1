// One visual vocabulary for the search bar, its dropdowns and the sets row,
// built from the app's design tokens (src/features/import/styles/tokens.css)
// so search reads as part of the toolbar rather than a bolt-on.
//
// Rules:
//  - Greys come only from the token scale (type-0…4, edge-*, surface-*).
//  - Every chip, pill, button and menu row uses radius-sm (4px).
//  - Heights: 28px for the field and bar buttons, 24px for set pills, 20px
//    for chips inside the field.
//  - The AI hue marks AI only: the sparkle on semantic chips, AI suggestions
//    and the Sections group. Nothing else (not OR, not selection) uses it.
//  - Warning (yellow) means "closest matches, not strong ones"; error means
//    AI search is unavailable.

/** The one AI accent (Figma search dropdown: the blue sparkle). Used only on sparkle glyphs. */
export const AI_ACCENT = "var(--ui-type-accent)";

const focusRing =
  "outline-none focus-visible:outline focus-visible:outline-1 focus-visible:outline-offset-1 focus-visible:outline-[var(--ui-edge-accent--default--focus)]";

export const ui = {
  focusRing,

  /** The search field: a recessed well, like the AppBar's tab switcher. */
  field: (focused: boolean) =>
    `flex h-7 min-w-0 flex-1 cursor-text items-center gap-1.5 rounded-[var(--ui-rounded-sm)] border bg-[#111] pl-2 pr-1 transition-colors duration-200 ${
      focused
        ? "border-[var(--ui-edge-4)]"
        : "border-[var(--ui-edge-6)] hover:border-[var(--ui-edge-5)]"
    }`,

  /** A filter chip inside the field. Weak = closest matches only. */
  chip: (weak: boolean) =>
    `flex h-5 shrink-0 items-center gap-1 whitespace-nowrap rounded-[var(--ui-rounded-sm)] pl-1.5 pr-0.5 text-[12px] leading-4 ${
      weak
        ? "bg-[var(--ui-color-yellow-500)]/12 text-[var(--ui-type-accent--default--warning)]"
        : "bg-[var(--ui-surface-3)] text-[var(--ui-type-1)]"
    }`,

  /** Small square icon button (chip remove, clear field, pill ⋯). */
  iconBtn: (size: "sm" | "md" = "md") =>
    `flex shrink-0 items-center justify-center rounded-[var(--ui-rounded-sm)] text-[var(--ui-type-2)] transition-colors duration-200 hover:bg-[var(--ui-surface-clear--default--hover)] hover:text-[var(--ui-type-0)] ${
      size === "sm" ? "h-4 w-4" : "h-5 w-5"
    } ${focusRing}`,

  /** Text+icon action on the bars (Save set, Move N photos). */
  action: (open: boolean) =>
    `flex h-7 shrink-0 items-center gap-1.5 whitespace-nowrap rounded-[var(--ui-rounded-sm)] px-2 text-[12px] font-medium transition-colors duration-200 disabled:pointer-events-none disabled:opacity-40 ${
      open
        ? "bg-[var(--ui-surface-clear--default--active)] text-[var(--ui-type-0)]"
        : "text-[var(--ui-type-2)] hover:bg-[var(--ui-surface-clear--default--hover)] hover:text-[var(--ui-type-1)]"
    } ${focusRing}`,

  /** A set pill (kit Pill spec: no edge until hovered, outlined when active). */
  pill: (active: boolean) =>
    `group flex h-6 shrink-0 items-center rounded-[var(--ui-rounded-sm)] border-[0.5px] transition-colors duration-200 ${
      active
        ? "border-[var(--ui-edge-3)] bg-[var(--ui-surface-2)]"
        : "border-transparent hover:border-[var(--ui-edge-4)] hover:bg-[var(--ui-surface-2)]"
    }`,

  /** Group label in the sets row ("Sections", "Quick sets"). */
  groupLabel:
    "flex shrink-0 items-center gap-1 pl-1 pr-0.5 text-[11px] font-medium text-[var(--ui-type-3)]",

  /** Inline hint text (empty / loading states in a row). */
  hint: "whitespace-nowrap px-1 text-[11px] text-[var(--ui-type-3)]",

  /** Floating surface for the suggestion menu and the save popover (kit Menu spec). */
  surface:
    "fixed z-[110] rounded-[var(--ui-rounded-lg)] border border-[var(--ui-edge-6)] bg-[var(--ui-surface-2)] shadow-[var(--ui-shadow-elevated)]",

  /** Menu row (kit MenuItem spec). */
  menuRow: (highlighted: boolean) =>
    `flex w-full items-center gap-2 rounded-[var(--ui-rounded-sm)] p-2 text-left text-[12px] font-medium leading-4 transition-colors duration-200 ${
      highlighted
        ? "bg-[var(--ui-surface-clear--default--hover)] text-[var(--ui-type-1)]"
        : "text-[var(--ui-type-2)]"
    }`,

  /** Menu section header (kit Menu header: subheading-11, muted). */
  menuHeader: "px-2 pb-0.5 pt-1.5 text-[11px] font-semibold leading-3 text-[var(--ui-type-2)]",

  /** Small print at the foot of a menu. */
  menuNote: "px-2 py-1.5 text-[11px] leading-4 text-[var(--ui-type-3)]",

  /** Text input inside a popover or a renaming pill. */
  input:
    "h-7 rounded-[var(--ui-rounded-sm)] border border-[var(--ui-edge-5)] bg-[#111] px-2 text-[12px] text-[var(--ui-type-0)] outline-none transition-colors duration-200 focus:border-[var(--ui-edge-4)]",

  /** Popover buttons (kit Button ghost / primary). */
  ghostBtn: `h-7 rounded-[var(--ui-rounded-sm)] px-3 text-[12px] font-medium text-[var(--ui-type-2)] transition-colors duration-200 hover:bg-[var(--ui-surface-clear--default--hover)] hover:text-[var(--ui-type-1)] ${focusRing}`,
  primaryBtn: `h-7 rounded-[var(--ui-rounded-sm)] bg-[var(--ui-surface-primary)] px-3 text-[12px] font-medium text-white transition-colors duration-200 hover:bg-[var(--ui-surface-primary--default--hover)] disabled:pointer-events-none disabled:opacity-40 ${focusRing}`,
} as const;

/** The one loading indicator for search and sets. */
export const Spinner = ({ size = 12 }: { size?: number }) => (
  <span
    aria-hidden
    className="inline-block shrink-0 animate-spin rounded-full border-[1.5px] border-[var(--ui-type-3)] border-t-transparent"
    style={{ width: size, height: size }}
  />
);
