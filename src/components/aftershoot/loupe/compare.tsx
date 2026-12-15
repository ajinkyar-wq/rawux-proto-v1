import { useEffect, useRef, useState } from "react";
import { ChevronDown } from "lucide-react";

// Before / After compare on the unified Edit & Retouch canvas.
//   Before = the photo as imported (crop + straighten stay on so both line up).
//   After  = Full changes (default), Only edits, or Only retouch — the choice
//            exists only when the photo has both edits and retouching.
// Using a tool, moving a slider, changing photo or leaving the loupe goes back
// to After · Full changes.

export type CompareMode = "full" | "edits" | "retouch";
export type CompareState = { after: boolean; mode: CompareMode };
export const COMPARE_DEFAULT: CompareState = { after: true, mode: "full" };

// The shortcut as the DS dropdown item shows one: plain text in its right
// slot (`rightLabel`, e.g. "⌘⇧S"), in the row's own text colour.
export const COMPARE_OPTIONS: { id: CompareMode; label: string; shortcut: string }[] = [
  { id: "full", label: "Full changes", shortcut: "\\" },
  { id: "edits", label: "Only edits", shortcut: "⇧\\" },
  { id: "retouch", label: "Only retouch", shortcut: "⌥\\" },
];

/** A compare shortcut: shows After(`mode`), or Before if that's already showing. */
export function toggleCompare(c: CompareState, mode: CompareMode): CompareState {
  return c.after && c.mode === mode ? { after: false, mode } : { after: true, mode };
}

/** What the canvas label says while comparing (null = normal After · Full changes). */
export function compareLabel(c: CompareState): string | null {
  if (!c.after) return "Before";
  if (c.mode === "edits") return "After · Only edits";
  if (c.mode === "retouch") return "After · Only retouch";
  return null;
}

// The DS dropdown, size sm (design-system-v2/src/dropdown-menu/styles.ts), on
// the proto's copy of the DS tokens.
//   Panel: surface-2 fill, 1px edge-4 border, rounded-lg, 4px padding, no shadow.
//   Item:  8px padding, rounded-sm, 12/16 regular, label left and `rightLabel` right.
//          Text type-2; selected type-1; hover overlay3 fill with type-1 text;
//          disabled type-4 (the DS accent-disable, grey-700) on surface-2.
const DS_PANEL =
  "z-50 w-[160px] rounded-[var(--ui-rounded-lg)] border border-[var(--ui-edge-4)] bg-[var(--ui-surface-2)] p-[var(--ui-spacing-4)]";
const DS_ITEM =
  "flex w-full items-center justify-between rounded-[var(--ui-rounded-sm)] p-[var(--ui-spacing-8)] text-left text-[12px] font-normal leading-4";
const dsItemState = (selected: boolean, disabled: boolean) =>
  disabled
    ? "pointer-events-none cursor-default bg-[var(--ui-surface-2)] text-[var(--ui-type-4)]"
    : `cursor-pointer hover:bg-[var(--ui-surface-transparent--overlay3)] hover:text-[var(--ui-type-1)] ${
        selected ? "text-[var(--ui-type-1)]" : "text-[var(--ui-type-2)]"
      }`;

/** What After shows: a DS dropdown (sm), each item with its shortcut as the
 *  item's `rightLabel` text. */
export function CompareMenu({
  value,
  onPick,
  limited = false,
  className = "",
}: {
  value: CompareState;
  onPick: (m: CompareMode) => void;
  /** The photo doesn't have both edits and retouching: only Full changes applies. */
  limited?: boolean;
  className?: string;
}) {
  return (
    <div role="listbox" className={`${DS_PANEL} ${className}`}>
      {COMPARE_OPTIONS.map((o) => {
        const selected = value.after && value.mode === o.id;
        const disabled = limited && o.id !== "full";
        return (
          <button
            key={o.id}
            type="button"
            role="option"
            aria-selected={selected}
            disabled={disabled}
            onClick={() => onPick(o.id)}
            className={`${DS_ITEM} ${dsItemState(selected, disabled)}`}
          >
            <span>{o.label}</span>
            <span className="flex items-center">{o.shortcut}</span>
          </button>
        );
      })}
    </div>
  );
}

/** Closes on an outside mouse-down or Esc. */
export function useDismiss(open: boolean, setOpen: (v: boolean) => void) {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    const close = (e: MouseEvent) => {
      if (!ref.current?.contains(e.target as Node)) setOpen(false);
    };
    const key = (e: KeyboardEvent) => {
      if (e.key !== "Escape") return;
      e.preventDefault();
      e.stopPropagation();
      setOpen(false);
    };
    document.addEventListener("mousedown", close);
    window.addEventListener("keydown", key, true);
    return () => {
      document.removeEventListener("mousedown", close);
      window.removeEventListener("keydown", key, true);
    };
  }, [open, setOpen]);
  return ref;
}

/**
 * The label on the canvas while comparing ("Before", "After · Only edits"…).
 * With both kinds of change it opens the compare menu; otherwise it's a plain tag.
 */
export function CompareLabel({
  value,
  split,
  limited = false,
  onPick,
}: {
  value: CompareState;
  /** Opens the compare menu (Editing / Retouching); false = a plain tag. */
  split: boolean;
  limited?: boolean;
  onPick: (m: CompareMode) => void;
}) {
  const [open, setOpen] = useState(false);
  const ref = useDismiss(open, setOpen);
  const text = compareLabel(value);
  if (!text) return null;
  const tag = "rounded bg-black/60 px-2 py-0.5 text-[11px] font-medium text-white";
  if (!split)
    return <span className={`pointer-events-none absolute left-6 top-6 ${tag}`}>{text}</span>;
  return (
    <div ref={ref} className="absolute left-6 top-6 z-30">
      <button
        type="button"
        aria-haspopup="menu"
        aria-expanded={open}
        onClick={() => setOpen((v) => !v)}
        className={`flex items-center gap-1 hover:bg-black/80 ${tag}`}
      >
        {text}
        <ChevronDown className="h-3 w-3" strokeWidth={2} />
      </button>
      {open && (
        <CompareMenu
          value={value}
          limited={limited}
          className="absolute left-0 top-full mt-1"
          onPick={(m) => {
            onPick(m);
            setOpen(false);
          }}
        />
      )}
    </div>
  );
}
