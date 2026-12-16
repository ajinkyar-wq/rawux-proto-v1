import { useEffect, useLayoutEffect, useRef, useState, type PointerEvent as ReactPointerEvent } from "react";
import {
  ArrowCounterClockwise,
  Button,
  Check,
  Divider,
  DropdownSelector,
  edge,
  IconButton,
  Menu,
  MinusCircle,
  PlusCircle,
  radius,
  shadow,
  spacing,
  stroke,
  surface,
  Trash,
  type Icon,
  type MenuEntry,
} from "@/features/import/ui-kit";
import { activeRemovalTool, REMOVAL_TOOLS } from "./removal-tools";
import { useRetouchVersion } from "./retouch-version";
import {
  boundsOf,
  brushArmed,
  cancelTool,
  cancelArea,
  deleteRemoval,
  DRAFT_ID,
  draftActions,
  draftLayer,
  getUi,
  maskActions,
  maskUrl,
  startTool,
  removalPending,
  removalsOf,
  removeArea,
  useRemovalsOf,
  selectedLayer,
  removeDraft,
  useMaskStore,
  type Component,
  type Mode,
  type Removal,
} from "./mask-store";
import { maskImageStyle } from "./MaskLayer";
import { fillAspectOf, useFill, type Fill } from "./inpaint";

// Object Removal's own pieces on the photo: what's been removed, the Clear /
// Remove bar under a drawn area and the scan's preview (drawn by MaskLayer, the
// canvas both rails share), and its brush toolbar. Change them here for Object
// Removal only.

/**
 * What's been removed: filled from its surroundings by MI-GAN (inpaint.ts),
 * shown under the removal's own mask so its soft edge blends in. Until the
 * fill is ready (a reload, an Undo), or if the model fails, a heavy blur of
 * the photo stands in.
 */
export function RemovedFills({
  photo,
  src,
  aspect,
  width,
  baseFilter,
}: {
  photo: string;
  src: string;
  aspect: number;
  /** The photo box's width in px (sets the stand-in blur). */
  width: number;
  baseFilter?: string;
}) {
  return (
    <>
      {removalsOf(photo).map((r) =>
        r.hidden || !r.done?.length ? null : (
          <RemovedFill key={`rm-${r.id}`} done={r.done} src={src} aspect={aspect} width={width} baseFilter={baseFilter} />
        ),
      )}
    </>
  );
}

function RemovedFill({
  done,
  src,
  aspect,
  width,
  baseFilter,
}: {
  done: Component[];
  src: string;
  aspect: number;
  width: number;
  baseFilter?: string;
}) {
  // Keyed on the store's aspect, the same one Remove / Save Changes made it with.
  const fill = useFill(src, done, useMaskStore().ui.aspect);
  return <FillView fill={fill} done={done} src={src} aspect={aspect} blur={Math.max(8, (width || 1000) * 0.025)} baseFilter={baseFilter} />;
}

/**
 * A thumbnail's removed objects (filmstrip): the fills the loupe made for this
 * photo, reused at any size. Subscribes to this photo's removals only.
 */
export function ThumbRemovedFills({ photo, src, aspect }: { photo: string; src: string; aspect: number }) {
  const removals = useRemovalsOf(photo);
  return (
    <>
      {removals.map((r) =>
        r.hidden || !r.done?.length ? null : (
          <ThumbRemovedFill key={`rm-${r.id}`} done={r.done} src={src} aspect={aspect} />
        ),
      )}
    </>
  );
}

function ThumbRemovedFill({ done, src, aspect }: { done: Component[]; src: string; aspect: number }) {
  // The shape the loupe made this photo's fills at, so the cached one is found.
  const fill = useFill(src, done, fillAspectOf(src) ?? aspect);
  return <FillView fill={fill} done={done} src={src} aspect={aspect} blur={4} />;
}

function FillView({
  fill,
  done,
  src,
  aspect,
  blur,
  baseFilter,
}: {
  fill: Fill | null | undefined;
  done: Component[];
  src: string;
  aspect: number;
  /** The stand-in blur (px) until the fill is ready. */
  blur: number;
  baseFilter?: string;
}) {
  const pct = (v: number) => `${v * 100}%`;
  return (
    <div
      aria-hidden
      className="pointer-events-none absolute inset-0 overflow-hidden"
      style={maskImageStyle(maskUrl({ components: done }, aspect))}
    >
      {fill ? (
        <img
          src={fill.url}
          alt=""
          draggable={false}
          className="absolute max-w-none"
          style={{
            left: pct(fill.rect[0]),
            top: pct(fill.rect[1]),
            width: pct(fill.rect[2] - fill.rect[0]),
            height: pct(fill.rect[3] - fill.rect[1]),
            filter: baseFilter || undefined,
          }}
        />
      ) : (
        <img
          src={src}
          alt=""
          draggable={false}
          className="absolute inset-0 h-full w-full max-w-none object-cover"
          style={{
            filter: `${baseFilter ?? ""} blur(${blur}px)`.trim(),
            transform: "scale(1.04)",
          }}
        />
      )}
    </div>
  );
}

/**
 * The draft waiting: Cancel / Remove, where the mouse let go after
 * drawing it (or under the draft, if it wasn't drawn by a drag). A removed
 * area is changed from its pin's edit bar instead — RemovalEditBar.
 */
export function RemovalActionBar({
  photo,
  k,
  at,
  onPointerDown,
  onPointerMove,
}: {
  photo: string;
  /** On-screen px per layer px: keeps the bar's gap the same at any zoom. */
  k: number;
  /** Where the last drag ended (0–1 of the photo). */
  at: [number, number] | null;
  onPointerDown: (e: ReactPointerEvent) => void;
  onPointerMove: (e: ReactPointerEvent) => void;
}) {
  const { ui } = useMaskStore();
  const v2 = useRetouchVersion() === 2;
  const barRef = useRef<HTMLDivElement>(null);
  const addRef = useRef<HTMLSpanElement>(null);
  const subRef = useRef<HTMLSpanElement>(null);
  const [menu, setMenu] = useState<Mode | null>(null);
  // Below the point; above it when there's no room below. Gap = 12px each side.
  const nudge = useKeepInside(barRef, "down", (h) => h + 24);
  const isDraft = ui.selMask === DRAFT_ID;
  // Gone, or drawing again: close the menu.
  useEffect(() => {
    if (!isDraft) setMenu(null);
  }, [isDraft]);
  // The kit's Menu closes on mousedown, which the photo swallows: close it on
  // any pointer-down outside it as well.
  useEffect(() => {
    if (!menu) return;
    const close = (e: PointerEvent) => {
      const t = e.target as Element | null;
      if (t?.closest?.('[role="menu"]') || barRef.current?.contains(t)) return;
      setMenu(null);
    };
    window.addEventListener("pointerdown", close, true);
    return () => window.removeEventListener("pointerdown", close, true);
  }, [menu]);
  if (!isDraft) return null;
  const d = draftLayer();
  const b = d && removalPending(d) ? boundsOf(d) : null;
  if (!d || !b) return null;
  const [x, y] = at ?? [(b[0] + b[2]) / 2, b[3]];
  // Version 2: what's in hand on the patch (lights Add or Subtract, ticks its type).
  const onDraft = ui.tool && (ui.tool.target === "removal" || ui.tool.target === DRAFT_ID) ? ui.tool : null;
  const brushOn = !ui.tool && brushArmed();
  const mode: Mode | null = onDraft
    ? onDraft.mode
    : brushOn
      ? ui.brush.erase || selectedLayer().comp?.mode === "subtract"
        ? "subtract"
        : "add"
      : null;
  const current = mode ? activeRemovalTool() : null;
  const entries = (m: Mode): MenuEntry[] =>
    REMOVAL_TOOLS.map((t) => ({
      key: t.id,
      label: t.label,
      icon: t.icon,
      isChecked: mode === m && current === t.id,
      onSelect: () => {
        setMenu(null);
        if (getUi().tool) cancelTool();
        void startTool(t.kind, m, "removal", t.variant);
      },
    }));
  const picker = (m: Mode, label: string, icon: Icon, ref: React.RefObject<HTMLSpanElement | null>) => (
    <span ref={ref} className="inline-flex">
      <DropdownSelector
        icon={icon}
        label={label}
        labelTextStyle="body-13"
        active={mode === m}
        isOpen={menu === m}
        onToggle={() => setMenu(menu === m ? null : m)}
        onClose={() => setMenu(null)}
      />
      <Menu isOpen={menu === m} onClose={() => setMenu(null)} anchorRef={ref} entries={entries(m)} />
    </span>
  );
  return (
    <div
      ref={barRef}
      data-loupe-ui="brush"
      className="absolute flex items-center whitespace-nowrap"
      style={{
        left: `${x * 100}%`,
        top: `${y * 100}%`,
        marginTop: 12 / k,
        gap: spacing[4],
        padding: spacing[4],
        background: surface.elevated,
        border: `${stroke[0]} solid ${edge.default}`,
        borderRadius: radius.lg,
        boxShadow: shadow.elevated,
        transform: `translateX(-50%) scale(calc(1 / var(--k, 1))) translate(${nudge.x}px, ${nudge.y}px)`,
        transformOrigin: "top center",
        zIndex: 5,
      }}
      onPointerDown={onPointerDown}
      onPointerMove={onPointerMove}
    >
      {v2 && (
        <>
          {picker("add", "Add", PlusCircle, addRef)}
          {picker("subtract", "Subtract", MinusCircle, subRef)}
          <div style={{ margin: `0 ${spacing[2]}` }}>
            <Divider orientation="vertical" size={20} />
          </div>
        </>
      )}
      <Button
        variant="ghost"
        size="xs"
        onClick={() => {
          if (getUi().tool) cancelTool();
          draftActions.clear();
        }}
      >
        Cancel
      </Button>
      <Button
        variant="secondary"
        size="xs"
        disabled={!!ui.busy}
        onClick={() => {
          if (getUi().tool) cancelTool();
          removeDraft();
        }}
      >
        Remove
      </Button>
    </div>
  );
}

/* ------------------------------------------------------ pins + edit bar */

/** Room kept between a floating bar / tooltip and the canvas edge. */
const EDGE_GAP = 8;

/**
 * The part of the screen an element can show in: its window, cut down by every
 * ancestor that clips (the canvas, the zoomed photo layer).
 */
function visibleRect(el: HTMLElement) {
  let l = 0;
  let t = 0;
  let r = window.innerWidth;
  let b = window.innerHeight;
  for (let p = el.parentElement; p; p = p.parentElement) {
    const cs = getComputedStyle(p);
    if (cs.overflowX === "visible" && cs.overflowY === "visible") continue;
    const c = p.getBoundingClientRect();
    l = Math.max(l, c.left);
    t = Math.max(t, c.top);
    r = Math.min(r, c.right);
    b = Math.min(b, c.bottom);
  }
  return { l, t, r, b };
}

/**
 * Keeps a floating bar / tooltip inside the visible canvas. Returns a nudge in
 * screen px to add to its transform (after its 1/k scale). If it runs off the
 * edge it opens towards, it flips across its point by `flip(height)` px, then
 * slides back in from any edge it still crosses.
 */
function useKeepInside(ref: React.RefObject<HTMLElement | null>, opens: "up" | "down", flip: (h: number) => number) {
  const [nudge, setNudge] = useState({ x: 0, y: 0 });
  // Every render (zoom, pan, a new point): measured against where it'd sit un-nudged.
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    const v = visibleRect(el);
    const box = el.getBoundingClientRect();
    const left = box.left - nudge.x;
    const top = box.top - nudge.y;
    const { width: w, height: h } = box;
    let x = 0;
    if (left + w > v.r - EDGE_GAP) x = v.r - EDGE_GAP - (left + w);
    if (left + x < v.l + EDGE_GAP) x = v.l + EDGE_GAP - left;
    let y = 0;
    if (opens === "down" && top + h > v.b - EDGE_GAP) y = -flip(h);
    if (opens === "up" && top < v.t + EDGE_GAP) y = flip(h);
    if (top + y + h > v.b - EDGE_GAP) y = v.b - EDGE_GAP - (top + h);
    if (top + y < v.t + EDGE_GAP) y = v.t + EDGE_GAP - top;
    if (Math.round(x) !== Math.round(nudge.x) || Math.round(y) !== Math.round(nudge.y)) setNudge({ x, y });
  });
  return nudge;
}

/** Where a removed area's pin sits: the middle of what was removed. */
function pinAt(r: Removal): [number, number] | null {
  const b = boundsOf({ components: r.done ?? r.components });
  if (!b) return null;
  const c = (v: number) => Math.max(0.03, Math.min(0.97, v));
  return [c((b[0] + b[2]) / 2), c((b[1] + b[3]) / 2)];
}

/** What the pin's tooltip calls a removal: a smart one by what it found. */
const pinName = (r: Removal) =>
  r.smart && r.components[0]?.label ? r.components[0].label.replace(/\s+\d+$/, "") : r.name;

/**
 * A dot on every removed area. Hover: "<name> · click to edit". Click: selects
 * it, which opens its edit bar (RemovalEditBar).
 */
export function RemovalPins({
  photo,
  onPointerDown,
}: {
  photo: string;
  onPointerDown: (e: ReactPointerEvent) => void;
}) {
  const { ui } = useMaskStore();
  const [hover, setHover] = useState<string | null>(null);
  // Pins hidden (drawing, a tool picked, leaving): no hover overlay left behind.
  useEffect(() => () => maskActions.hover(null), []);
  return (
    <>
      {removalsOf(photo).map((r) => {
        if (!r.done?.length) return null;
        const at = pinAt(r);
        if (!at) return null;
        const active = ui.selMask === r.id;
        return (
          <div
            key={r.id}
            className="absolute"
            style={{
              left: `${at[0] * 100}%`,
              top: `${at[1] * 100}%`,
              zIndex: active ? 4 : 3,
              transform: "scale(calc(1 / var(--k, 1)))",
              transformOrigin: "0 0",
            }}
          >
            {hover === r.id && !active && <PinTooltip text="Click to edit" />}
            <button
              type="button"
              aria-label={`${pinName(r)}: click to edit`}
              data-loupe-ui="brush"
              onPointerDown={onPointerDown}
              onPointerEnter={() => {
                setHover(r.id);
                // Its mask overlay shows while the pin is hovered (MaskLayer).
                maskActions.hover(r.id);
              }}
              onPointerLeave={() => {
                setHover((h) => (h === r.id ? null : h));
                if (getUi().hoverMask === r.id) maskActions.hover(null);
              }}
              onClick={() => maskActions.select(active ? null : r.id, null)}
              className="absolute h-[18px] w-[18px] -translate-x-1/2 -translate-y-1/2 rounded-full border-[3px] border-white transition-shadow"
              style={{
                background: "#3b82f6",
                opacity: r.hidden ? 0.5 : 1,
                boxShadow: active
                  ? "0 0 0 2px rgba(59,130,246,0.55), 0 1px 4px rgba(0,0,0,0.6)"
                  : "0 0 0 1px rgba(0,0,0,0.35), 0 1px 4px rgba(0,0,0,0.5)",
              }}
            />
          </div>
        );
      })}
    </>
  );
}

/** A pin's hover label: centred above it; below it, or slid in, near an edge. */
function PinTooltip({ text }: { text: string }) {
  const ref = useRef<HTMLDivElement>(null);
  // 18px over the pin's centre; flipped, 18px under it.
  const nudge = useKeepInside(ref, "up", (h) => h + 36);
  return (
    <div
      ref={ref}
      className="pointer-events-none absolute bottom-[18px] left-0 whitespace-nowrap rounded-[8px] bg-white px-2.5 py-1.5 text-[12px] font-medium text-[#1a1a1a] shadow-[0_4px_12px_rgba(0,0,0,0.35)]"
      style={{ transform: `translate(calc(-50% + ${nudge.x}px), ${nudge.y}px)` }}
    >
      {text}
    </div>
  );
}

/**
 * The edit controls for the removed area open from its pin: Add ▾ / Subtract ▾ (the brush types — adding paints more
 * into the removal, subtracting erases from it), Clear Selection (drop the
 * unsaved changes), ✓ (save: re-fill it; nothing changed = close), Delete.
 */
function useEditBar(photo: string, hidden: boolean, barRef: React.RefObject<HTMLElement | null>) {
  const { ui } = useMaskStore();
  const [menu, setMenu] = useState<Mode | null>(null);
  const r = removalsOf(photo).find((x) => x.id === ui.selMask && x.done?.length) ?? null;
  // A different removal selected, or none, or drawing: close the menu.
  useEffect(() => setMenu(null), [r?.id, hidden]);
  // The kit's Menu closes on mousedown, which the photo swallows (it prevents
  // default to paint): close it on any pointer-down outside it as well.
  useEffect(() => {
    if (!menu) return;
    const close = (e: PointerEvent) => {
      const t = e.target as Element | null;
      if (t?.closest?.('[role="menu"]') || barRef.current?.contains(t)) return;
      setMenu(null);
    };
    window.addEventListener("pointerdown", close, true);
    return () => window.removeEventListener("pointerdown", close, true);
  }, [menu, barRef]);
  const show = !!r && !hidden && !ui.busy;
  const changed = !!r && removalPending(r);
  // The tool in hand on this removal (lights Add or Subtract, ticks its type).
  const tool = r && ui.tool?.target === r.id ? ui.tool : null;
  const brushOnIt = !!r && !ui.tool && ui.editing === r.id && brushArmed();
  const mode: Mode | null = tool ? tool.mode : brushOnIt ? (ui.brush.erase ? "subtract" : "add") : null;
  const current = mode ? activeRemovalTool() : null;
  const entries = (m: Mode): MenuEntry[] =>
    REMOVAL_TOOLS.map((t) => ({
      key: t.id,
      label: t.label,
      icon: t.icon,
      isChecked: mode === m && current === t.id,
      onSelect: () => {
        if (!r) return;
        if (getUi().tool) cancelTool();
        void startTool(t.kind, m, r.id, t.variant);
      },
    }));
  const act = (fn: (id: string) => void) => () => {
    if (!r) return;
    if (getUi().tool) cancelTool();
    fn(r.id);
  };
  return {
    r,
    show,
    menu,
    setMenu,
    changed,
    mode,
    entries,
    clear: act(cancelArea),
    save: act((id) => (changed ? removeArea(id) : maskActions.select(null, null))),
    remove: act(deleteRemoval),
  };
}

/** The removed area's edit bar, floating under its pin. Hidden while a stroke is drawn. */
export function RemovalEditBar({
  photo,
  hidden,
  onPointerDown,
  onPointerMove,
}: {
  photo: string;
  /** While a stroke is being drawn. */
  hidden?: boolean;
  onPointerDown: (e: ReactPointerEvent) => void;
  onPointerMove: (e: ReactPointerEvent) => void;
}) {
  const barRef = useRef<HTMLDivElement>(null);
  const addRef = useRef<HTMLSpanElement>(null);
  const subRef = useRef<HTMLSpanElement>(null);
  const bar = useEditBar(photo, !!hidden, barRef);
  // Under the pin; above it when there's no room below (18px gap each side).
  const nudge = useKeepInside(barRef, "down", (h) => h + 36);
  const at = bar.r ? pinAt(bar.r) : null;
  if (!bar.show || !at) return null;
  const { menu, setMenu, mode } = bar;
  const picker = (m: Mode, label: string, icon: Icon, ref: React.RefObject<HTMLSpanElement | null>) => (
    <span ref={ref} className="inline-flex">
      <DropdownSelector
        icon={icon}
        label={label}
        labelTextStyle="body-13"
        active={mode === m}
        isOpen={menu === m}
        onToggle={() => setMenu(menu === m ? null : m)}
        onClose={() => setMenu(null)}
      />
      <Menu isOpen={menu === m} onClose={() => setMenu(null)} anchorRef={ref} entries={bar.entries(m)} />
    </span>
  );
  const divider = (
    <div style={{ margin: `0 ${spacing[2]}` }}>
      <Divider orientation="vertical" size={20} />
    </div>
  );

  return (
    <div
      ref={barRef}
      data-loupe-ui="brush"
      className="absolute flex items-center"
      style={{
        left: `${at[0] * 100}%`,
        top: `${at[1] * 100}%`,
        gap: spacing[4],
        padding: spacing[4],
        background: surface.elevated,
        border: `${stroke[0]} solid ${edge.default}`,
        borderRadius: radius.lg,
        boxShadow: shadow.elevated,
        // Starts just under the pin, its left edge a little left of it.
        transform: `scale(calc(1 / var(--k, 1))) translate(${-24 + nudge.x}px, ${18 + nudge.y}px)`,
        transformOrigin: "0 0",
        zIndex: 5,
      }}
      onPointerDown={onPointerDown}
      onPointerMove={onPointerMove}
    >
      {picker("add", "Add", PlusCircle, addRef)}
      {picker("subtract", "Subtract", MinusCircle, subRef)}
      {divider}
      <IconButton icon={ArrowCounterClockwise} label="Clear Selection" disabled={!bar.changed} onClick={bar.clear} />
      {divider}
      <IconButton icon={Check} label={bar.changed ? "Save changes" : "Done"} onClick={bar.save} />
      <IconButton icon={Trash} label="Delete removal" onClick={bar.remove} />
    </div>
  );
}
