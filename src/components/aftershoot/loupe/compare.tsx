import { useEffect, useRef, useState } from "react";
import { ChevronDown } from "lucide-react";
import { ZoomRow } from "../BottomBar";

// Before / After compare on the unified Edit & Retouch canvas.
//   Before = the photo as imported (crop + straighten stay on so both line up).
//   After  = Full changes (default), Only edits, or Only retouch — the choice
//            exists only when the photo has both edits and retouching.
// Using a tool, moving a slider, changing photo or leaving the loupe goes back
// to After · Full changes.

export type CompareMode = "full" | "edits" | "retouch";
export type CompareState = { after: boolean; mode: CompareMode };
export const COMPARE_DEFAULT: CompareState = { after: true, mode: "full" };

export const COMPARE_OPTIONS: { id: CompareMode; label: string; keys: string[] }[] = [
  { id: "full", label: "Full changes", keys: ["\\"] },
  { id: "edits", label: "Only edits", keys: ["⇧", "\\"] },
  { id: "retouch", label: "Only retouch", keys: ["⌥", "\\"] },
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

/** What After shows — the zoom menu's own look and rows. */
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
    <div
      role="listbox"
      className={`z-50 min-w-[132px] overflow-hidden rounded-lg border border-white/10 bg-[#212121] shadow-xl ${className}`}
    >
      <div className="py-1">
        {COMPARE_OPTIONS.map((o) => (
          <ZoomRow
            key={o.id}
            selected={value.after && value.mode === o.id}
            disabled={limited && o.id !== "full"}
            onClick={() => onPick(o.id)}
          >
            {o.label}
          </ZoomRow>
        ))}
      </div>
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
