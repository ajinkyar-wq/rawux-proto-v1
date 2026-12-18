import { useEffect, useLayoutEffect, useRef, useState } from "react";
import {
  ArrowCounterClockwise,
  ArrowsInSimple,
  ArrowsOutSimple,
  CaretDown,
  Eraser,
  PaintBrush,
  Plus,
} from "@phosphor-icons/react";
import { IconTooltip } from "../IconTooltip";
import { DockGrip } from "./DockGrip";

export type BrushMode = "add" | "subtract";

/** What the toolbar needs from a brush — Masking's or Object Removal's (mask-store). */
export type ToolbarBrush = {
  mode: BrushMode;
  /** No brush in hand: both tools show off. */
  off: boolean;
  toggleMode: (m: BrushMode) => void;
  size: number;
  setSize: React.Dispatch<React.SetStateAction<number>>;
  feather: number;
  setFeather: (n: number) => void;
  /** Opacity row: its value, setter and default. */
  opacity: number;
  setOpacity: (n: number) => void;
  defaultOpacity: number;
  /** Brush settings menu opened by right-click (client coords), or null. */
  menu: { x: number; y: number } | null;
  setMenu: (m: { x: number; y: number } | null) => void;
  /** Reset. */
  clear: () => void;

  /** Greyed out (ai-region-select): tools, size and reset off; collapse and drag still work. */
  disabled?: boolean;
  /** Tooltips for the two tools (default: Brush Add / Brush Subtract). */
  labels?: { add: string; subtract: string };
  /** Icons for the Add / Subtract pair (default: brush + / eraser). */
  icons?: { add: React.ReactNode; subtract: React.ReactNode };
  /** Text for the pair where it's labelled (side panel); default Add / Subtract. */
  names?: { add: string; subtract: string };
  /** Subtract greyed out (nothing to subtract from). */
  disableSubtract?: boolean;
  /** No brush size (e.g. Object Box): the bar shows no Size field. */
  hideSize?: boolean;
  /** Show the brush ring on the photo while a setting on the bar is hovered or dragged. */
  preview?: (on: boolean) => void;
  /** Settings panel rows in place of Brush Size / Feather / Opacity. */
  rows?: ToolbarRow[];
  /** Tool switcher (ai-region-select): a pill above the bar with a dropdown. */
  tools?: ToolbarPick[];
  activeToolId?: string;
  /** Hold the tool list open (no tool picked yet): the bar stays folded until one is. */
  toolsOpen?: boolean;
};

/** Dragging the bar into a side panel (Masking): `hover` says the pointer is
 *  over a drop spot (the bar then holds still), `drop` docks it there. */
export type ToolbarDock = { hover: (x: number, y: number) => boolean; drop: (x: number, y: number) => boolean };

export type ToolbarRow = {
  label: string;
  value: number;
  min: number;
  max: number;
  initial: number;
  onChange: (v: number) => void;
  /** Signed: fills from the middle. */
  centered?: boolean;
};

export type ToolbarPick = { id: string; label: string; icon: React.ReactNode; onSelect: () => void };
import { GradientSlider, ResetLabel } from "./slider-primitives";

// One controlled row in the brush settings: label · slider · readout. Same
// slider look as the edit panels, but the value lives in the brush state.
/** One labelled slider with its readout. Also used by Object Removal's panel,
 *  so a brush setting looks and resets the same in both places. */
export function BrushSliderRow({
  label,
  value,
  min,
  max,
  initial,
  onChange,
  centered = false,
  labelWidth = 72,
}: {
  label: string;
  value: number;
  min: number;
  max: number;
  initial: number;
  onChange: (v: number) => void;
  centered?: boolean;
  /** Narrower in the panel, where the label is one short word. */
  labelWidth?: number;
}) {
  const [focused, setFocused] = useState(false);
  const toPos = (v: number) => ((v - min) / (max - min)) * 100;
  const fromPos = (p: number) => Math.round(min + (p / 100) * (max - min));
  const reset = () => onChange(initial);
  return (
    <div
      className="flex items-center"
      onMouseEnter={() => setFocused(true)}
      onMouseLeave={() => setFocused(false)}
    >
      <ResetLabel
        label={label}
        canReset={focused && value !== initial}
        onReset={reset}
        width={labelWidth}
        textClassName={focused ? "text-[#e2e2e2]" : "text-[#777]"}
      />
      <div className="flex-1">
        <GradientSlider
          value={toPos(value)}
          onChange={(p) => onChange(fromPos(p))}
          centered={centered}
          focused={focused}
          onReset={reset}
          isDefault={value === initial}
        />
      </div>
      <span
        className={`w-9 shrink-0 text-right text-[12px] font-medium tabular-nums ${
          focused ? "text-[#e2e2e2]" : "text-[#777]"
        }`}
      >
        {value}
      </span>
    </div>
  );
}

/**
 * A setting's live preview on the bar: what the brush will look like at this
 * value, not a symbol for the setting. Size: a dot that grows; Feather: a dot
 * whose edge softens; Opacity: a dot that fades over a checkerboard; Edge: a
 * dot growing / shrinking past a dashed outline.
 */
function SettingPreview({ label, value, min, max, lit }: { label: string; value: number; min: number; max: number; lit: boolean }) {
  const t = (value - min) / (max - min); // 0…1
  const ink = lit ? "#f2f2f2" : "#c8c8c8";
  const box = "relative flex h-4 w-4 items-center justify-center";
  if (/size/i.test(label)) {
    const d = 3 + t * 13;
    return (
      <span className={box}>
        <span className="rounded-full transition-colors" style={{ width: d, height: d, background: ink }} />
      </span>
    );
  }
  if (/feather/i.test(label)) {
    // Solid core shrinks as the falloff widens.
    const core = Math.max(0, 62 - t * 62);
    return (
      <span className={box}>
        <span
          className="h-3.5 w-3.5 rounded-full"
          style={{ background: `radial-gradient(circle closest-side, ${ink} ${core}%, transparent 100%)` }}
        />
      </span>
    );
  }
  if (/opacity/i.test(label)) {
    return (
      <span className={box}>
        <span
          className="relative h-3.5 w-3.5 overflow-hidden rounded-full"
          style={{ background: "repeating-conic-gradient(#5a5a5a 0% 25%, #2e2e2e 0% 50%) 50% / 6px 6px" }}
        >
          <span className="absolute inset-0 rounded-full" style={{ background: ink, opacity: t }} />
        </span>
      </span>
    );
  }
  if (/edge/i.test(label)) {
    // The mask's edge: a dashed outline where it is now, and the mask's fill
    // pulled in from it (−) or pushed out past it (+), on its own darker disc
    // so the shape and its edge stand apart from the card. At 0 the fill sits
    // just inside the outline.
    const d = 10 + (t - 0.5) * 2 * 6; // 4…16 around a 12px outline
    const past = d > 12;
    return (
      <span className={box}>
        <span className="absolute h-[18px] w-[18px] rounded-full bg-[#0f0f0f]" />
        <span
          className="relative rounded-full transition-[width,height] duration-100"
          style={{ width: d, height: d, background: ink }}
        />
        <span
          className={`absolute h-3 w-3 rounded-full border border-dashed ${past ? "border-[#0f0f0f]/80" : lit ? "border-white/80" : "border-white/55"}`}
        />
      </span>
    );
  }
  return <span className="text-[11px] font-medium leading-none">{label[0]}</span>;
}

/**
 * One setting on the bar, always in reach, drawn like the bar's original
 * Size button: its icon over its value. Drag it sideways to change the
 * value (Shift: fine), on any bar — no click first. While hovered or dragged, a slim slider beside the bar (the panel
 * slider's track and handle) shows its name, value and where it sits.
 * Scroll to nudge (Shift: ×10); arrow keys when focused; double-click to reset.
 */
function ScrubField({
  label,
  value,
  min,
  max,
  initial,
  onChange,
  centered = false,
  disabled = false,
  upright = false,
  side = "left",
  context,
  clearNotch = false,
  onPreview,
}: ToolbarRow & {
  /** In a card with a notch on its left edge ([data-notch-card]): a left
   *  pop-out level with the notch opens past it; others open close as usual. */
  clearNotch?: boolean;
  /** What the setting belongs to, named in its pop-out ("Background · Feather"). */
  context?: string;
  disabled?: boolean;
  upright?: boolean;
  /** Where the slider pops out: away from the edge the bar sits on. */
  side?: "left" | "right" | "top" | "bottom";
  onPreview?: (on: boolean) => void;
}) {
  const ref = useRef<HTMLDivElement>(null);
  const [hover, setHover] = useState(false);
  const [drag, setDrag] = useState(false);
  // Focus ring only for keyboard focus (Tab). Pressing it focuses it from code
  // (after preventDefault), which browsers count as :focus-visible, so the
  // ring showed as a grey border after every scrub.
  const byPointer = useRef(false);
  const [kbFocus, setKbFocus] = useState(false);
  // Running value while dragging (unrounded, so slow / fine drags still move).
  const acc = useRef<{ v: number } | null>(null);
  const span = max - min;
  const clamp = (v: number) => Math.max(min, Math.min(max, v));
  const set = (v: number) => onChange(Math.round(clamp(v)));
  // Drag is always sideways (right = more), matching the pop-out's flat slider.
  // Read as movement, not position: from the press, the pointer is locked
  // (hidden and held in place, as in Lightroom / Photoshop's scrubby sliders),
  // so it never runs off the screen or over the photo, and comes back where
  // it was pressed when let go.
  // Hidden and locked the moment it's pressed: hidden at once by the cursor
  // style (the lock itself takes a moment to apply), so it never shows moving.
  const unlock = () => {
    if (ref.current) ref.current.style.cursor = "";
    document.body.style.cursor = "";
    if (document.pointerLockElement === ref.current) document.exitPointerLock();
  };
  useEffect(() => unlock, []);
  // Latest props for the wheel listener (added once, non-passive).
  const live = useRef({ value, set, disabled });
  live.current = { value, set, disabled };

  // A full sweep of the range takes ~64px of drag, so the cursor stays near
  // the cell; Shift slows it 5× (~320px) for exact values.
  const PX_RANGE = 64;

  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const onWheel = (e: WheelEvent) => {
      if (live.current.disabled) return;
      e.preventDefault();
      e.stopPropagation();
      const d = Math.abs(e.deltaY) >= Math.abs(e.deltaX) ? -e.deltaY : e.deltaX;
      if (!d) return;
      live.current.set(live.current.value + Math.sign(d) * (e.shiftKey ? 10 : 1));
    };
    el.addEventListener("wheel", onWheel, { passive: false });
    return () => el.removeEventListener("wheel", onWheel);
  }, []);

  // Only on a change: a field mounting mustn't hide the ring on the photo.
  const shown = useRef(false);
  useEffect(() => {
    const on = hover || drag;
    if (!onPreview || on === shown.current) return;
    shown.current = on;
    onPreview(on);
  }, [hover, drag, onPreview]);
  useEffect(() => () => void (shown.current && onPreview?.(false)), [onPreview]);

  const pos = ((clamp(value) - min) / span) * 100;
  const from = centered ? Math.min(50, pos) : 0;
  const to = centered ? Math.max(50, pos) : pos;
  const active = hover || drag;
  // Would a left pop-out run into the card's notch (40px tall, at its top)?
  // Checked when hovered: only then is it shown.
  const [nearNotch, setNearNotch] = useState(false);
  useLayoutEffect(() => {
    if (!hover || !clearNotch || side !== "left") return;
    const el = ref.current;
    const card = el?.closest("[data-notch-card]");
    if (!el || !card) return setNearNotch(false);
    const c = el.getBoundingClientRect();
    const top = card.getBoundingClientRect().top;
    const mid = (c.top + c.bottom) / 2;
    const HALF_POP = 30; // about half the pop-out's height, plus a little air
    setNearNotch(mid - HALF_POP < top + 40);
  }, [hover, clearNotch, side]);

  // The pop-out: name · value over the panel slider's track and handle.
  const place = {
    left: `right-full top-1/2 ${clearNotch && nearNotch ? "mr-8" : "mr-4"} -translate-y-1/2`,
    right: "left-full top-1/2 ml-4 -translate-y-1/2",
    top: "bottom-full left-1/2 mb-4 -translate-x-1/2",
    bottom: "top-full left-1/2 mt-4 -translate-x-1/2",
  }[side];
  const popout = (
    <div
      className={`pointer-events-none absolute z-50 flex min-w-[132px] max-w-[240px] flex-col gap-2 whitespace-nowrap rounded border border-[#303030] bg-[#1c1c1c] px-3 pb-2 pt-2.5 shadow-xl transition-opacity duration-150 ${place} ${
        active ? "opacity-100" : "opacity-0"
      }`}
    >
      <div className="flex items-baseline justify-between gap-3 text-[11px] leading-none">
        <span className="truncate text-[#ababab]">
          {context && <span className="text-[#777]">{context} · </span>}
          {label}
        </span>
        {/* Fixed slot (fits "-100"): the pop-out's width never follows the number. */}
        <span className="w-7 shrink-0 text-right font-medium tabular-nums text-[#e2e2e2]">{value}</span>
      </div>
      <div className="relative h-[14px]">
        <div className="absolute inset-x-0 top-1/2 h-1 -translate-y-1/2 overflow-hidden rounded-full bg-[#5e5e5e]">
          <div className="absolute inset-y-0 rounded-full bg-[#ababab]" style={{ left: `${from}%`, width: `${to - from}%` }} />
        </div>
        <div
          className="absolute top-1/2 flex h-[14px] w-2 -translate-x-1/2 -translate-y-1/2 items-center justify-center rounded-full bg-[#1c1c1c]"
          style={{ left: `${pos}%` }}
        >
          <div className="h-3 w-1 rounded-full bg-[#ababab]" />
        </div>
      </div>
    </div>
  );

  return (
    <div
      ref={ref}
      data-scrub
      role="slider"
      tabIndex={disabled ? -1 : 0}
      aria-label={label}
      aria-orientation={upright ? "vertical" : "horizontal"}
      aria-valuemin={min}
      aria-valuemax={max}
      aria-valuenow={value}
      onPointerEnter={() => setHover(true)}
      onPointerLeave={() => setHover(false)}
      onFocus={() => setKbFocus(!byPointer.current)}
      onBlur={() => setKbFocus(false)}
      onPointerDown={(e) => {
        if (disabled || e.button !== 0) return;
        e.preventDefault(); // no mousedown: the bar mustn't start a drag
        e.stopPropagation();
        e.currentTarget.setPointerCapture(e.pointerId);
        byPointer.current = true;
        e.currentTarget.focus();
        byPointer.current = false;
        acc.current = { v: value };
        e.currentTarget.style.cursor = "none";
        document.body.style.cursor = "none";
        // A promise in newer browsers; a refusal just leaves it hidden by style.
        void Promise.resolve(e.currentTarget.requestPointerLock()).catch(() => undefined);
        setDrag(true);
      }}
      onPointerMove={(e) => {
        const a = acc.current;
        if (!a) return;
        const d = e.movementX;
        // Browsers can report one stray jump as the lock starts: skip it.
        if (!d || Math.abs(d) > 120) return;
        a.v = clamp(a.v + (d * span * (e.shiftKey ? 0.2 : 1)) / PX_RANGE);
        set(a.v);
      }}
      onPointerUp={() => {
        acc.current = null;
        setDrag(false);
        unlock();
      }}
      onPointerCancel={() => {
        acc.current = null;
        setDrag(false);
        unlock();
      }}
      onDoubleClick={() => !disabled && set(initial)}
      onKeyDown={(e) => {
        const step = e.shiftKey ? 10 : 1;
        const d = { ArrowRight: step, ArrowUp: step, ArrowLeft: -step, ArrowDown: -step }[e.key];
        if (d === undefined || disabled) return;
        e.preventDefault();
        e.stopPropagation(); // not the loupe's photo navigation
        set(value + d);
      }}
      // Same box as the original Size button: number under the icon on a
      // side bar, beside it (one row high) on a top / bottom bar.
      className={`relative flex shrink-0 touch-none select-none items-center rounded-sm outline-none transition-colors ${kbFocus ? "ring-1 ring-white/30" : ""} ${
        upright ? "h-10 w-[46px] cursor-ew-resize flex-col justify-center gap-1" : "h-8 cursor-ew-resize flex-row gap-1.5 px-2"
      } ${active ? "bg-white/[0.04]" : ""} ${
        disabled ? "pointer-events-none opacity-30" : ""
      }`}
    >
      <SettingPreview label={label} value={value} min={min} max={max} lit={active} />
      {/* Its name, always: the value shows in the pop-out beside it. */}
      <span className={`relative h-2.5 text-[9px] leading-[10px] tracking-[-0.01em] ${upright ? "w-full" : "w-10"}`}>
        <span
          className={`absolute inset-x-0 whitespace-nowrap text-center transition-colors ${
            active ? "text-[#e2e2e2]" : value === initial ? "text-[#8a8a8a]" : "text-[#bdbdbd]"
          }`}
        >
          {label.replace(/^Brush /, "")}
        </span>
      </span>
      {popout}
    </div>
  );
}

/** The settings on the bar: the tool's own rows, or Size / Feather / Opacity. */
function barFields(brush: ToolbarBrush): ToolbarRow[] {
  if (brush.rows) return brush.rows;
  return [
    ...(brush.hideSize
      ? []
      : [{ label: "Brush Size", value: brush.size, min: 1, max: 200, initial: 50, onChange: (n: number) => brush.setSize(n) }]),
    { label: "Feather", value: brush.feather, min: 0, max: 100, initial: 0, onChange: brush.setFeather },
    { label: "Opacity", value: brush.opacity, min: 0, max: 100, initial: brush.defaultOpacity, onChange: brush.setOpacity },
  ];
}

/**
 * The slim bar's controls as one column, for a card that holds them
 * (Masking's tool card, collapsed — as the Masks card collapses to its
 * thumbnails): Add / Subtract (unless `settingsOnly`), the settings as
 * preview cells, and Reset. Same cells and sizes as the floating bar.
 */
export function BrushColumn({
  brush,
  settingsOnly = false,
  side = "left",
  context,
}: {
  brush: ToolbarBrush;
  /** What these controls are for (the selected part), named in each
   *  setting's hover pop-out — not on the bar, where it would read as a control. */
  context?: string;
  /** Just the settings and Reset (a selected AI mask's / Radial's Feather / Edge). */
  settingsOnly?: boolean;
  /** Where tooltips and the settings' hover pop-outs open. */
  side?: "left" | "right";
}) {
  const { mode, off, toggleMode, clear } = brush;
  const dis = !!brush.disabled;
  const dimmed = dis ? "pointer-events-none opacity-30" : "";
  const fields = barFields(brush);
  // Collapse (as the floating bar's): just the tools, the settings and Reset
  // folded away. Without tools there's nothing to fold down to.
  const [folded, setFolded] = useState(false);
  const shut = folded && !settingsOnly;
  const small = `flex h-7 w-[46px] items-center justify-center rounded-sm text-neutral-400 transition-colors hover:bg-white/5 hover:text-white`;
  const btn = (active: boolean) =>
    `flex h-10 w-[46px] items-center justify-center rounded-sm border transition-colors ${
      active ? "border-[#5e5e5e] bg-white/10" : "border-transparent bg-transparent hover:bg-white/5"
    }`;
  const divider = <div className="my-0.5 h-px w-[34px] shrink-0 bg-white/[0.08]" />;
  return (
    <div data-loupe-ui className="flex flex-col items-center gap-1.5 text-[#e2e2e2]">
      {/* The tool and its settings, straight on the card (no inset panel or
          outline); Reset, a divider, then Collapse (as the floating bar). */}
      <div className="flex flex-col items-center gap-1">
      {!settingsOnly && (
        <>
          <div className="flex flex-col gap-0.5">
            <IconTooltip label={brush.labels?.add ?? "Brush Add"} side={side}>
              <button
                type="button"
                aria-pressed={!off && mode === "add"}
                disabled={dis}
                onClick={() => toggleMode("add")}
                className={`${btn(!off && mode === "add")} ${dimmed}`}
              >
                {brush.icons?.add ?? (
                  <span className="relative">
                    <PaintBrush size={16} />
                    <Plus size={10} weight="bold" className="absolute -bottom-1 -right-1" />
                  </span>
                )}
              </button>
            </IconTooltip>
            <IconTooltip label={brush.labels?.subtract ?? "Brush Subtract"} side={side}>
              <button
                type="button"
                aria-pressed={!off && mode === "subtract"}
                disabled={dis || brush.disableSubtract}
                onClick={() => toggleMode("subtract")}
                className={`${btn(!off && mode === "subtract")} ${dis || brush.disableSubtract ? "pointer-events-none opacity-30" : ""}`}
              >
                {brush.icons?.subtract ?? <Eraser size={16} />}
              </button>
            </IconTooltip>
          </div>
        </>
      )}
      {fields.length > 0 && !shut && (
        <div className="flex flex-col gap-1">
          {fields.map((f) => (
            <ScrubField
              key={f.label}
              {...f}
              disabled={dis}
              upright
              side={side}
              context={context}
              // The card's notch hangs off its left edge, level with the top.
              clearNotch
              // The ring shows the brush, so only for its own size / feather / opacity.
              onPreview={/Size/.test(f.label) || (!brush.rows && (f.label === "Feather" || f.label === "Opacity")) ? brush.preview : undefined}
            />
          ))}
        </div>
      )}
      </div>
      {!shut && (
        <IconTooltip label="Reset" side={side}>
          {/* Smaller than the tool buttons: a secondary action, not a tool. */}
          <button type="button" disabled={dis} onClick={clear} className={`${small} ${dimmed}`}>
            <ArrowCounterClockwise size={16} />
          </button>
        </IconTooltip>
      )}
      {!settingsOnly && divider}
      {!settingsOnly && (
        <IconTooltip label={shut ? "Expand toolbar" : "Collapse toolbar"} side={side}>
          <button type="button" onClick={() => setFolded((v) => !v)} className={small}>
            {shut ? <ArrowsOutSimple size={16} /> : <ArrowsInSimple size={16} />}
          </button>
        </IconTooltip>
      )}
    </div>
  );
}

export function SettingsPanel({
  brush,
  className,
  style,
}: {
  brush: ToolbarBrush;
  className?: string;
  style?: React.CSSProperties;
}) {
  return (
    <div
      data-loupe-ui
      className={`flex w-[260px] flex-col gap-3 rounded border border-[#303030] bg-[#1c1c1c]/95 p-4 shadow-xl backdrop-blur-sm ${className ?? ""}`}
      style={style}
      onContextMenu={(e) => e.preventDefault()}
    >
      {brush.rows ? (
        brush.rows.map((r) => <BrushSliderRow key={r.label} {...r} />)
      ) : (
        <>
      <BrushSliderRow
        label="Brush Size"
        value={brush.size}
        min={1}
        max={200}
        initial={50}
        onChange={brush.setSize}
      />
      <BrushSliderRow
        label="Feather"
        value={brush.feather}
        min={0}
        max={100}
        initial={0}
        onChange={brush.setFeather}
      />
      <BrushSliderRow
        label="Opacity"
        value={brush.opacity}
        min={0}
        max={100}
        initial={brush.defaultOpacity}
        onChange={brush.setOpacity}
      />
        </>
      )}
    </div>
  );
}

// Floating brush toolbar (Object Removal and Masking). Drag it by its frame:
// it snaps to the nearest edge of the photo area and slides along it —
// vertical on the left / right edges, horizontal on the top / bottom — with
// its settings panel opening on the inner side. Dragging copied from the
// ai-region-select prototype's DraggableToolbar.
export function BrushToolbar({
  brush,
  dock,
  initialPos = null,
}: {
  brush: ToolbarBrush;
  dock?: ToolbarDock;
  /** Where it first appears (e.g. where it was dropped); default docked top-right. */
  initialPos?: { x: number; y: number } | null;
}) {
  const { mode, off, toggleMode, size, clear, menu, setMenu } = brush;
  const [collapsed, setCollapsed] = useState(false);
  const wrapRef = useRef<HTMLDivElement>(null);
  const barRef = useRef<HTMLDivElement>(null);
  const menuRef = useRef<HTMLDivElement>(null);
  const [menuPos, setMenuPos] = useState<{ left: number; top: number } | null>(null);

  // Exact position once dragged; null = docked top-right (the default).
  const [pos, setPos] = useState<{ x: number; y: number } | null>(initialPos);
  const dockRef = useRef(dock);
  dockRef.current = dock;
  const [orientation, setOrientation] = useState<"vertical" | "horizontal">("vertical");
  const [edge, setEdge] = useState<"left" | "right" | "top" | "bottom">("right");
  const [isDragging, setIsDragging] = useState(false);
  const vertical = orientation === "vertical";

  // Tool switcher pill — a separate floating element sitting just outside the
  // bar on its leading edge (above it vertical, left of it horizontal).
  const tools = brush.tools?.length ? brush.tools : null;
  // A tool with nothing to set (empty rows, e.g. Lasso): no settings button or panel.
  const noSettings = !!brush.rows && brush.rows.length === 0;
  const activeTool = tools?.find((t) => t.id === brush.activeToolId) ?? tools?.[0];
  const [menuToggled, setToolMenuOpen] = useState(false);
  const toolMenuOpen = menuToggled || !!brush.toolsOpen;
  const pillRef = useRef<HTMLDivElement>(null);
  const PILL = 46; // the bar's thickness: 32px button + padding + border
  const PILL_GAP = 8;
  const reserve = tools ? PILL + PILL_GAP : 0;
  const DOCK_TOP = 16 + reserve;

  // Handle dragging
  useEffect(() => {
    const container = barRef.current?.offsetParent as HTMLElement | null;
    if (!isDragging || !barRef.current || !container) return;

    const handleMouseMove = (e: MouseEvent) => {
      // Over the side panel: hold still while it shows where the bar will dock.
      if (dockRef.current?.hover(e.clientX, e.clientY)) return;
      const rect = container.getBoundingClientRect();
      const mouseX = e.clientX - rect.left;
      const mouseY = e.clientY - rect.top;

      const toolbarRect = barRef.current!.getBoundingClientRect();
      const tbWidth = toolbarRect.width;
      const tbHeight = toolbarRect.height;

      // Margins (the photo area here already ends above the filmstrip).
      const MARGIN = 16;
      const BOTTOM_MARGIN = 16;

      const bounds = {
        left: MARGIN,
        right: rect.width - MARGIN - tbWidth,
        top: MARGIN,
        bottom: rect.height - BOTTOM_MARGIN - tbHeight,
      };

      // SNAP to the closest edge, SLIDE along it: the snapped position for
      // each of the 4 edges, and whichever is closest to the mouse wins.
      // The pill needs room on the bar's leading side.
      const leftPos = {
        x: MARGIN,
        y: Math.max(bounds.top + reserve, Math.min(bounds.bottom, mouseY - tbHeight / 2)),
      };
      const distLeft = Math.abs(mouseX - leftPos.x);

      const rightPos = {
        x: rect.width - MARGIN - tbWidth,
        y: Math.max(bounds.top + reserve, Math.min(bounds.bottom, mouseY - tbHeight / 2)),
      };
      const distRight = Math.abs(mouseX - (rightPos.x + tbWidth));

      const topPos = {
        x: Math.max(bounds.left + reserve, Math.min(bounds.right, mouseX - tbWidth / 2)),
        y: MARGIN,
      };
      const distTop = Math.abs(mouseY - topPos.y);

      const bottomPos = {
        x: Math.max(bounds.left + reserve, Math.min(bounds.right, mouseX - tbWidth / 2)),
        y: rect.height - BOTTOM_MARGIN - tbHeight,
      };
      const distBottom = Math.abs(mouseY - (bottomPos.y + tbHeight));

      const minDist = Math.min(distLeft, distRight, distTop, distBottom);

      if (minDist === distLeft) {
        setPos(leftPos);
        setOrientation("vertical");
        setEdge("left");
      } else if (minDist === distRight) {
        setPos(rightPos);
        setOrientation("vertical");
        setEdge("right");
      } else if (minDist === distTop) {
        setPos(topPos);
        setOrientation("horizontal");
        setEdge("top");
      } else {
        setPos(bottomPos);
        setOrientation("horizontal");
        setEdge("bottom");
      }
    };

    const handleMouseUp = (e: MouseEvent) => {
      setIsDragging(false);
      dockRef.current?.drop(e.clientX, e.clientY);
    };

    document.addEventListener("mousemove", handleMouseMove);
    document.addEventListener("mouseup", handleMouseUp);
    return () => {
      document.removeEventListener("mousemove", handleMouseMove);
      document.removeEventListener("mouseup", handleMouseUp);
    };
  }, [isDragging, reserve]);

  const handleMouseDown = (e: React.MouseEvent) => {
    // Drag from the frame, never from a button.
    const isButton = (e.target as HTMLElement).closest("button, [data-scrub]");
    if (!isButton && e.button === 0) {
      setIsDragging(true);
      e.preventDefault(); // no text selection
      e.stopPropagation(); // and no paint stroke underneath
    }
  };

  const getPositionStyle = (): React.CSSProperties => {
    const cursor = isDragging ? "grabbing" : "grab";
    if (!pos) return { right: 16, top: DOCK_TOP, cursor };
    return { left: pos.x, top: pos.y, cursor };
  };

  const getPillStyle = (): React.CSSProperties => {
    if (!pos) return { right: 16, top: 16 };
    return vertical ? { left: pos.x, top: pos.y - reserve } : { left: pos.x - reserve, top: pos.y };
  };

  // Right-click menu: the same settings, placed at the cursor inside the canvas.
  useLayoutEffect(() => {
    const parent = barRef.current?.offsetParent as HTMLElement | null;
    if (!menu || !parent) {
      setMenuPos(null);
      return;
    }
    const r = parent.getBoundingClientRect();
    const w = 260;
    const h = 150;
    setMenuPos({
      left: Math.max(8, Math.min(r.width - w - 8, menu.x - r.left + 12)),
      top: Math.max(8, Math.min(r.height - h - 8, menu.y - r.top + 12)),
    });
  }, [menu]);

  useEffect(() => {
    if (!menu) return;
    const onDown = (e: MouseEvent) => {
      if (menuRef.current && !menuRef.current.contains(e.target as Node)) setMenu(null);
    };
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && setMenu(null);
    window.addEventListener("mousedown", onDown);
    window.addEventListener("keydown", onKey);
    return () => {
      window.removeEventListener("mousedown", onDown);
      window.removeEventListener("keydown", onKey);
    };
  }, [menu, setMenu]);

  // Drawing on the photo (a brush stroke, a box drag): the toolbar gets out of
  // the way until the pointer comes back up.
  const [drawing, setDrawing] = useState(false);
  const armedTool = !off && !brush.disabled;
  useEffect(() => {
    if (!armedTool) return setDrawing(false);
    const onDown = (e: PointerEvent) => {
      const area = barRef.current?.offsetParent;
      const t = e.target as Node;
      if (e.button !== 0 || !area?.contains(t) || wrapRef.current?.contains(t)) return;
      if (menuRef.current?.contains(t)) return;
      setDrawing(true);
    };
    const onUp = () => setDrawing(false);
    window.addEventListener("pointerdown", onDown, true);
    window.addEventListener("pointerup", onUp, true);
    window.addEventListener("pointercancel", onUp, true);
    return () => {
      window.removeEventListener("pointerdown", onDown, true);
      window.removeEventListener("pointerup", onUp, true);
      window.removeEventListener("pointercancel", onUp, true);
    };
  }, [armedTool]);
  const hiddenWhileDrawing = drawing ? "pointer-events-none opacity-0" : "";

  const dis = !!brush.disabled;
  const dimmed = dis ? "pointer-events-none opacity-30" : "";
  // The tool menu closes when the bar is put away, or on a click elsewhere.
  useEffect(() => {
    if (dis || collapsed) setToolMenuOpen(false);
  }, [dis, collapsed]);
  useEffect(() => {
    if (!toolMenuOpen) return;
    const onDown = (e: PointerEvent) => {
      if (pillRef.current && !pillRef.current.contains(e.target as Node)) setToolMenuOpen(false);
    };
    window.addEventListener("pointerdown", onDown, true);
    return () => window.removeEventListener("pointerdown", onDown, true);
  }, [toolMenuOpen]);
  // Buttons on a widened side bar are the size of its settings cells
  // (46×40: 16px preview, 4px gap, name), so the column is one even rhythm.
  // `small`: the tool menu's picks, which stay 32px.
  const btn = (active: boolean, small = false) =>
    `flex ${wide && !small ? "h-10 w-[46px]" : "h-8 w-8"} items-center justify-center rounded-sm border transition-colors ${
      active ? "border-[#5e5e5e] bg-white/10" : "border-transparent bg-transparent hover:bg-white/5"
    }`;
  const fields = barFields(brush);
  // A side bar with settings is a little wider (56px; never past the
  // collapsed Masks card's 70px), so their names have room.
  const SIDE_W = 56;
  // Same width collapsed, so folding the bar doesn't resize it.
  const wide = vertical && fields.length > 0;
  const divider = (
    <div className={vertical ? `h-px shrink-0 bg-[#303030] ${wide ? "w-[46px]" : "w-8"}` : "mx-0.5 h-5 w-px shrink-0 bg-[#303030]"} />
  );
  // Tooltips open away from the edge the bar sits on.
  const tip = edge === "left" ? "right" : edge === "top" ? "bottom" : edge === "bottom" ? "top" : "left";

  return (
    <>
      <div ref={wrapRef} data-loupe-ui className="contents text-[#e2e2e2]">
        {tools && activeTool && !collapsed && (
          <div
            ref={pillRef}
            data-loupe-ui
            className={`absolute z-40 select-none transition-opacity duration-150 [body.as-mask-adjusting_&]:pointer-events-none [body.as-mask-adjusting_&]:opacity-0 ${hiddenWhileDrawing}`}
            style={getPillStyle()}
            onMouseDown={(e) => e.stopPropagation()}
          >
            <div className="relative">
              <IconTooltip label={activeTool.label} side={tip}>
                <button
                  type="button"
                  disabled={dis}
                  onClick={() => setToolMenuOpen((v) => !v)}
                  style={{ width: wide ? SIDE_W : PILL, height: PILL }}
                  className={`flex items-center justify-center rounded border border-[#303030] bg-[#1c1c1c] shadow-xl transition-colors ${
                    // Caret under the icon on a vertical bar, beside it on a horizontal one.
                    vertical ? "flex-col gap-px" : "flex-row gap-1"
                  } ${
                    toolMenuOpen ? "text-white" : "text-[#ababab] hover:text-white"
                  } ${dimmed}`}
                >
                  <span className="flex h-[20px] items-center justify-center">{activeTool.icon}</span>
                  <CaretDown
                    size={8}
                    weight="bold"
                    className={`opacity-60 transition-transform duration-200 ${
                      vertical ? (toolMenuOpen ? "rotate-180" : "") : toolMenuOpen ? "rotate-90" : "-rotate-90"
                    }`}
                  />
                </button>
              </IconTooltip>

              {/* Always mounted so it animates both ways, growing from the pill. */}
              <div
                className={`absolute z-50 flex items-center gap-0.5 rounded border border-[#303030] bg-[#1c1c1c] p-1.5 shadow-xl transition-[opacity,transform] duration-200 ease-[cubic-bezier(0.4,0,0.2,1)] ${
                  // Opens the way the bar runs: down a vertical bar, sideways
                  // (over the folded bar) along a horizontal one.
                  vertical
                    ? `left-0 right-0 top-[calc(100%+6px)] origin-top flex-col ${toolMenuOpen ? "scale-y-100" : "scale-y-[0.12]"}`
                    : `bottom-0 left-[calc(100%+6px)] top-0 origin-left flex-row ${toolMenuOpen ? "scale-x-100" : "scale-x-[0.12]"}`
                } ${toolMenuOpen ? "pointer-events-auto opacity-100" : "pointer-events-none opacity-0"}`}
              >
                {tools.map((t) => (
                  <IconTooltip key={t.id} label={t.label} side={tip}>
                    <button
                      type="button"
                      onClick={() => {
                        setToolMenuOpen(false);
                        t.onSelect();
                      }}
                      className={`${btn(t.id === brush.activeToolId, true)} transition-opacity delay-[40ms] duration-150 ${
                        toolMenuOpen ? "opacity-100" : "opacity-0"
                      }`}
                    >
                      {t.icon}
                    </button>
                  </IconTooltip>
                ))}
              </div>
            </div>
          </div>
        )}

        <div
          ref={barRef}
          data-loupe-ui
          onMouseDown={handleMouseDown}
          style={getPositionStyle()}
          // Masking: out of the way while its sliders are in use (body.as-mask-adjusting).
          className={`absolute z-30 flex select-none rounded border border-[#303030] bg-[#1c1c1c] ${wide ? "p-1" : "p-1.5"} text-[#e2e2e2] shadow-xl transition-[opacity,transform] duration-200 [body.as-mask-adjusting_&]:pointer-events-none [body.as-mask-adjusting_&]:opacity-0 ease-[cubic-bezier(0.4,0,0.2,1)] ${
            vertical ? `flex-col items-center ${wide ? "gap-1" : "gap-2"} origin-top` : "flex-row items-center gap-1 origin-left"
          } ${wide ? "w-[56px]" /* SIDE_W */ : ""} ${
            // While the tool menu is open the bar folds away (ai-region-select).
            toolMenuOpen ? (vertical ? "pointer-events-none scale-y-[0.14] opacity-0" : "pointer-events-none scale-x-[0.14] opacity-0") : hiddenWhileDrawing
          }`}
        >
          <div className={`flex ${vertical ? "flex-col gap-0.5" : "flex-row gap-1"}`}>
            <IconTooltip label={brush.labels?.add ?? "Brush Add"} side={tip}>
              <button
                type="button"
                aria-pressed={!off && mode === "add"}
                disabled={dis}
                onClick={() => toggleMode("add")}
                className={`${btn(!off && mode === "add")} ${dimmed}`}
              >
                {brush.icons?.add ?? (
                  <span className="relative">
                    <PaintBrush size={16} />
                    <Plus size={10} weight="bold" className="absolute -bottom-1 -right-1" />
                  </span>
                )}
              </button>
            </IconTooltip>
            <IconTooltip label={brush.labels?.subtract ?? "Brush Subtract"} side={tip}>
              <button
                type="button"
                aria-pressed={!off && mode === "subtract"}
                disabled={dis || brush.disableSubtract}
                onClick={() => toggleMode("subtract")}
                className={`${btn(!off && mode === "subtract")} ${
                  dis || brush.disableSubtract ? "pointer-events-none opacity-30" : ""
                }`}
              >
                {brush.icons?.subtract ?? <Eraser size={16} />}
              </button>
            </IconTooltip>
          </div>

          {!collapsed && (
            <>
              {fields.length > 0 && (
                <>
                  {divider}
                  <div className={`flex ${vertical ? "flex-col gap-1" : "flex-row gap-1"}`}>
                    {fields.map((f) => (
                      <ScrubField
                        key={f.label}
                        {...f}
                        disabled={dis}
                        upright={vertical}
                        side={tip}
                        // The ring shows the brush, so only for its own size / feather / opacity.
                        onPreview={/Size/.test(f.label) || (!brush.rows && (f.label === "Feather" || f.label === "Opacity")) ? brush.preview : undefined}
                      />
                    ))}
                  </div>
                </>
              )}
              <IconTooltip label="Reset" side={tip}>
                <button type="button" disabled={dis} onClick={clear} className={`${btn(false)} ${dimmed}`}>
                  <ArrowCounterClockwise size={20} />
                </button>
              </IconTooltip>
              {divider}
            </>
          )}

          <IconTooltip label={collapsed ? "Expand toolbar" : "Collapse toolbar"} side={tip}>
            <button
              type="button"
              onClick={() => {
                setCollapsed((v) => !v);
              }}
              className={btn(false)}
            >
              {collapsed ? <ArrowsOutSimple size={20} /> : <ArrowsInSimple size={20} />}
            </button>
          </IconTooltip>
        </div>
      </div>
      {menu && menuPos && !noSettings && (
        <div ref={menuRef} className="absolute z-40" style={menuPos}>
          <SettingsPanel brush={brush} />
        </div>
      )}
    </>
  );
}

/**
 * The same toolbar laid out flat in a side panel (Masking): one row of the
 * bar's buttons — tool picks, Add / Subtract, Reset — and its settings rows
 * shown inline underneath instead of in a popover. No dragging or collapsing.
 */
export function BrushToolbarDocked({ brush, title }: { brush: ToolbarBrush; title?: string }) {
  const { mode, off, toggleMode, clear } = brush;
  const [open, setOpen] = useState(true);
  const dis = !!brush.disabled;
  const tools = brush.tools?.length ? brush.tools : null;
  const noSettings = !!brush.rows && brush.rows.length === 0;
  const btn = (active: boolean) =>
    `flex h-8 w-8 items-center justify-center rounded-sm border transition-colors ${
      active ? "border-[#5e5e5e] bg-white/10" : "border-transparent bg-transparent hover:bg-white/5"
    }`;
  const divider = <div className="mx-1 h-5 w-px bg-[#303030]" />;

  // Reset: in the accordion header (like the panel's other sections) when
  // titled, else at the end of the Add / Subtract row.
  const resetBtn = (header: boolean) => (
    <IconTooltip label="Reset">
      <button
        type="button"
        disabled={dis}
        onClick={clear}
        className={
          header
            ? "rounded p-0.5 text-neutral-500 enabled:hover:bg-white/5 enabled:hover:text-white disabled:opacity-40"
            : `flex h-9 w-9 shrink-0 items-center justify-center rounded-sm text-neutral-300 transition-colors hover:bg-white/5 hover:text-white ${dis ? "pointer-events-none opacity-30" : ""}`
        }
      >
        <ArrowCounterClockwise size={header ? 16 : 20} weight={header ? "light" : "regular"} />
      </button>
    </IconTooltip>
  );

  return (
    <div data-loupe-ui className="flex flex-col gap-3 text-[#e2e2e2]">
      {title && (
        // Same header as the panel's accordion sections (White Balance, Light, …).
        <div className="group/dockhead relative flex h-6 items-center justify-between">
          <DockGrip />
          <button
            type="button"
            onClick={() => setOpen((v) => !v)}
            className="flex items-center gap-2 text-[12px] font-semibold uppercase tracking-wider text-neutral-200"
          >
            <CaretDown
              size={12}
              weight="fill"
              className={`text-neutral-400 transition-transform ${open ? "" : "-rotate-90"}`}
            />
            {title}
          </button>
          {resetBtn(true)}
        </div>
      )}
      {(open || !title) && (
      <>
      <div className="flex items-center gap-1.5">
        {tools && (
          <>
            {tools.map((t) => (
              <IconTooltip key={t.id} label={t.label}>
                <button type="button" onClick={t.onSelect} className={btn(t.id === brush.activeToolId)}>
                  <span className="flex scale-[0.85] items-center justify-center">{t.icon}</span>
                </button>
              </IconTooltip>
            ))}
            {divider}
          </>
        )}
        {/* Lightroom-style Add / Subtract: one segmented control, icon + label. */}
        <div className={`flex flex-1 gap-0.5 rounded-[4px] bg-white/[0.04] p-0.5 ${dis ? "pointer-events-none opacity-30" : ""}`}>
          {(["add", "subtract"] as const).map((m) => {
            const on = !off && mode === m;
            const blocked = dis || (m === "subtract" && brush.disableSubtract);
            return (
              <IconTooltip key={m} label={brush.labels?.[m] ?? (m === "add" ? "Brush Add" : "Brush Subtract")}>
                <button
                  type="button"
                  aria-pressed={on}
                  disabled={blocked}
                  onClick={() => toggleMode(m)}
                  className={`flex h-7 flex-1 items-center justify-center gap-1.5 rounded-[3px] text-[12px] transition-colors ${
                    on ? "bg-white/10 text-white" : "text-neutral-400 hover:bg-white/5 hover:text-neutral-200"
                  } ${blocked ? "pointer-events-none opacity-30" : ""}`}
                >
                  <span className="flex scale-[0.8] items-center justify-center">
                    {m === "add"
                      ? (brush.icons?.add ?? (
                          <span className="relative">
                            <PaintBrush size={16} weight="light" />
                            <Plus size={9} weight="bold" className="absolute -bottom-1 -right-1" />
                          </span>
                        ))
                      : (brush.icons?.subtract ?? <Eraser size={16} weight="light" />)}
                  </span>
                  {brush.names?.[m] ?? (m === "add" ? "Add" : "Subtract")}
                </button>
              </IconTooltip>
            );
          })}
        </div>
        {!title && resetBtn(false)}
      </div>

      {!noSettings && (
        <div className={`flex flex-col gap-3 ${dis ? "pointer-events-none opacity-30" : ""}`}>
          {brush.rows ? (
            brush.rows.map((r) => <BrushSliderRow key={r.label} {...r} />)
          ) : (
            <>
              <BrushSliderRow label="Brush Size" value={brush.size} min={1} max={200} initial={50} onChange={brush.setSize} />
              <BrushSliderRow label="Feather" value={brush.feather} min={0} max={100} initial={0} onChange={brush.setFeather} />
              <BrushSliderRow
                label="Opacity"
                value={brush.opacity}
                min={0}
                max={100}
                initial={brush.defaultOpacity}
                onChange={brush.setOpacity}
              />
            </>
          )}
        </div>
      )}
      </>
      )}
    </div>
  );
}
