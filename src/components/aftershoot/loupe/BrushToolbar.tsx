import { useEffect, useLayoutEffect, useRef, useState } from "react";
import {
  ArrowCounterClockwise,
  ArrowsInSimple,
  ArrowsOutSimple,
  CaretDown,
  SlidersHorizontal,
  Eraser,
  PaintBrush,
  Plus,
} from "@phosphor-icons/react";
import { IconTooltip } from "../IconTooltip";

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
  /** No brush size (e.g. Object Box): the size slot becomes a settings button. */
  hideSize?: boolean;
  /** Settings panel rows in place of Brush Size / Feather / Opacity. */
  rows?: ToolbarRow[];
  /** Tool switcher (ai-region-select): a pill above the bar with a dropdown. */
  tools?: ToolbarPick[];
  activeToolId?: string;
  /** Hold the tool list open (no tool picked yet): the bar stays folded until one is. */
  toolsOpen?: boolean;
};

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
/** `dock`: the edge it sits on until dragged (default right, top). */
export function BrushToolbar({ brush, dock = "right" }: { brush: ToolbarBrush; dock?: "left" | "right" }) {
  const { mode, off, toggleMode, size, clear, menu, setMenu } = brush;
  const [showSize, setShowSize] = useState(false);
  const [collapsed, setCollapsed] = useState(false);
  const wrapRef = useRef<HTMLDivElement>(null);
  const barRef = useRef<HTMLDivElement>(null);
  const menuRef = useRef<HTMLDivElement>(null);
  const [menuPos, setMenuPos] = useState<{ left: number; top: number } | null>(null);

  // Exact position once dragged; null = docked top-right (the default).
  const [pos, setPos] = useState<{ x: number; y: number } | null>(null);
  const [orientation, setOrientation] = useState<"vertical" | "horizontal">("vertical");
  const [edge, setEdge] = useState<"left" | "right" | "top" | "bottom">(dock);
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
  const PILL = 46; // same as the bar's width: 32px button + padding + border
  const PILL_GAP = 8;
  const reserve = tools ? PILL + PILL_GAP : 0;
  const DOCK_TOP = 16 + reserve;

  // Handle dragging
  useEffect(() => {
    const container = barRef.current?.offsetParent as HTMLElement | null;
    if (!isDragging || !barRef.current || !container) return;

    const handleMouseMove = (e: MouseEvent) => {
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

    const handleMouseUp = () => setIsDragging(false);

    document.addEventListener("mousemove", handleMouseMove);
    document.addEventListener("mouseup", handleMouseUp);
    return () => {
      document.removeEventListener("mousemove", handleMouseMove);
      document.removeEventListener("mouseup", handleMouseUp);
    };
  }, [isDragging, reserve]);

  const handleMouseDown = (e: React.MouseEvent) => {
    // Drag from the frame, never from a button.
    const isButton = (e.target as HTMLElement).closest("button");
    if (!isButton && e.button === 0) {
      setIsDragging(true);
      e.preventDefault(); // no text selection
      e.stopPropagation(); // and no paint stroke underneath
    }
  };

  const getPositionStyle = (): React.CSSProperties => {
    const cursor = isDragging ? "grabbing" : "grab";
    if (!pos) return dock === "left" ? { left: 16, top: DOCK_TOP, cursor } : { right: 16, top: DOCK_TOP, cursor };
    return { left: pos.x, top: pos.y, cursor };
  };

  const getPillStyle = (): React.CSSProperties => {
    if (!pos) return dock === "left" ? { left: 16, top: 16 } : { right: 16, top: 16 };
    return vertical ? { left: pos.x, top: pos.y - reserve } : { left: pos.x - reserve, top: pos.y };
  };

  // Settings panel: on the inner side of whichever edge the bar is on.
  // Settings panel: on the inner side of whichever edge the bar is on,
  // centred on the button that opened it.
  const sizeBtnRef = useRef<HTMLButtonElement>(null);
  const getSettingsStyle = (): React.CSSProperties => {
    const GAP = 8;
    const PANEL_WIDTH = 260;
    const PANEL_HALF = 72; // about half the panel's height (three rows)
    const bar = barRef.current;
    const trig = sizeBtnRef.current;
    if (!bar || !trig) return dock === "left" ? { left: 16 + 46 + GAP, top: DOCK_TOP } : { right: 16 + 46 + GAP, top: DOCK_TOP };
    const b = bar.getBoundingClientRect();
    const t = trig.getBoundingClientRect();
    const x = bar.offsetLeft;
    const y = bar.offsetTop;
    const cx = x + (t.left - b.left) + t.width / 2;
    const cy = y + (t.top - b.top) + t.height / 2;
    switch (pos ? edge : dock) {
      // Centred on its button, but never off the top of the photo area.
      case "left":
        return { left: x + bar.offsetWidth + GAP, top: Math.max(8, cy - PANEL_HALF) };
      case "right":
        return { left: x - PANEL_WIDTH - GAP, top: Math.max(8, cy - PANEL_HALF) };
      case "top":
        return { left: cx, top: y + bar.offsetHeight + GAP, transform: "translateX(-50%)" };
      default:
        return { left: cx, top: y - GAP, transform: "translate(-50%, -100%)" };
    }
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

  useEffect(() => {
    if (!showSize) return;
    // pointerdown (capture): the canvas cancels pointerdown, so no mousedown follows.
    const onDown = (e: PointerEvent) => {
      if (wrapRef.current && !wrapRef.current.contains(e.target as Node)) setShowSize(false);
    };
    window.addEventListener("pointerdown", onDown, true);
    return () => window.removeEventListener("pointerdown", onDown, true);
  }, [showSize]);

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

  // Plain brushes (not Object Box / Brush): a second click on the tool in hand opens its options.
  const optionsOnReclick = !brush.rows && !brush.hideSize;
  const dis = !!brush.disabled;
  const dimmed = dis ? "pointer-events-none opacity-30" : "";
  // Disabling closes the size panel (ai-region-select).
  useEffect(() => {
    if (dis) setShowSize(false);
  }, [dis]);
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
  const btn = (active: boolean) =>
    `flex h-8 w-8 items-center justify-center rounded-sm border transition-colors ${
      active ? "border-[#5e5e5e] bg-white/10" : "border-transparent bg-transparent hover:bg-white/5"
    }`;
  // A segment of the tool card: the one in hand is a raised thumb (as in a
  // macOS segmented control); the other sits flat in the card.
  const seg = (active: boolean) =>
    `flex h-8 w-8 items-center justify-center rounded-[5px] transition-[background-color,color,box-shadow] duration-150 ${
      active
        ? "bg-[#3d3d3d] text-white shadow-[0_1px_2px_rgba(0,0,0,0.55),inset_0_0.5px_0_rgba(255,255,255,0.12)]"
        : "text-[#9a9a9a] hover:bg-white/[0.05] hover:text-white"
    }`;
  // Tooltips open away from the edge the bar sits on.
  const tip = edge === "left" ? "right" : edge === "top" ? "bottom" : edge === "bottom" ? "top" : "left";

  return (
    <>
      <div ref={wrapRef} data-loupe-ui className="contents text-[#e2e2e2]">
        {showSize && !collapsed && !noSettings && (
          <div className="absolute z-30 [body.as-mask-adjusting_&]:pointer-events-none [body.as-mask-adjusting_&]:opacity-0" style={getSettingsStyle()} onMouseDown={(e) => e.stopPropagation()}>
            <SettingsPanel brush={brush} />
          </div>
        )}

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
                  style={{ width: PILL, height: PILL }}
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
                      className={`${btn(t.id === brush.activeToolId)} transition-opacity delay-[40ms] duration-150 ${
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
          className={`absolute z-30 flex select-none rounded border border-[#303030] bg-[#1c1c1c] p-1.5 text-[#e2e2e2] shadow-xl transition-[opacity,transform] duration-200 [body.as-mask-adjusting_&]:pointer-events-none [body.as-mask-adjusting_&]:opacity-0 ease-[cubic-bezier(0.4,0,0.2,1)] ${
            vertical ? "flex-col gap-2 origin-top" : "flex-row items-center gap-1 origin-left"
          } ${
            // While the tool menu is open the bar folds away (ai-region-select).
            toolMenuOpen ? (vertical ? "pointer-events-none scale-y-[0.14] opacity-0" : "pointer-events-none scale-x-[0.14] opacity-0") : hiddenWhileDrawing
          }`}
        >
          {/* The tool card: Brush / Eraser as one segmented control, and — in the
              same card — the size of whichever is in hand. One object, not a row
              of separate features (Apple's segmented control + its attribute). */}
          <div
            className={`flex rounded-[8px] bg-[#111] p-[3px] shadow-[inset_0_1px_2px_rgba(0,0,0,0.6)] ring-1 ring-inset ring-white/[0.09] ${
              vertical ? "flex-col gap-[2px]" : "flex-row items-center gap-[2px]"
            }`}
          >
          <div className={`flex ${vertical ? "flex-col gap-[2px]" : "flex-row gap-[2px]"}`}>
            <IconTooltip label={(brush.labels?.add ?? "Brush Add") + (optionsOnReclick && !off && mode === "add" ? " · click for options" : "")} side={tip}>
              <button
                type="button"
                aria-pressed={!off && mode === "add"}
                disabled={dis}
                // Apple-style: clicking the brush in hand again opens its options
                // (Feather, Opacity) — like the iPad's pen picker. Esc puts it down.
                onClick={() => (optionsOnReclick && !off && mode === "add" ? setShowSize((v) => !v) : toggleMode("add"))}
                ref={optionsOnReclick && mode === "add" ? sizeBtnRef : undefined}
                className={`${seg(!off && mode === "add")} ${dimmed}`}
              >
                {brush.icons?.add ?? (
                  <span className="relative">
                    <PaintBrush size={16} />
                    <Plus size={10} weight="bold" className="absolute -bottom-1 -right-1" />
                  </span>
                )}
              </button>
            </IconTooltip>
            <IconTooltip label={(brush.labels?.subtract ?? "Brush Subtract") + (optionsOnReclick && !off && mode === "subtract" ? " · click for options" : "")} side={tip}>
              <button
                type="button"
                aria-pressed={!off && mode === "subtract"}
                disabled={dis || brush.disableSubtract}
                onClick={() =>
                  optionsOnReclick && !off && mode === "subtract" ? setShowSize((v) => !v) : toggleMode("subtract")
                }
                ref={optionsOnReclick && mode === "subtract" ? sizeBtnRef : undefined}
                className={`${seg(!off && mode === "subtract")} ${
                  dis || brush.disableSubtract ? "pointer-events-none opacity-30" : ""
                }`}
              >
                {brush.icons?.subtract ?? <Eraser size={16} />}
              </button>
            </IconTooltip>
          </div>
          {/* The active tool's size, inside the card: a recessed well under a
              hairline. Brush shows solid dots, Eraser hollow ones. */}
          {!collapsed && !noSettings && !brush.hideSize && (
            <>
              <div className={vertical ? "mx-2 my-[1px] h-px bg-white/[0.14]" : "mx-[1px] my-2 w-px self-stretch bg-white/[0.14]"} />
              <SizeSlider
                size={size}
                setSize={brush.setSize}
                vertical={vertical}
                disabled={dis || off}
                hollow={!brush.icons && mode === "subtract"}
                tip={tip}
              />
            </>
          )}
          </div>

          {!collapsed && (
            <>
              {noSettings ? null : brush.hideSize ? (
                <IconTooltip label="Settings" side={tip}>
                  <button
                    type="button"
                    disabled={dis}
                    ref={sizeBtnRef}
                    onClick={() => setShowSize((v) => !v)}
                    className={`${btn(showSize)} ${dimmed}`}
                  >
                    <SlidersHorizontal size={18} />
                  </button>
                </IconTooltip>
              ) : (
                <>
                  {brush.rows && (
                    // Tools with their own settings (Object Brush): a settings button.
                    <IconTooltip label="Settings" side={tip}>
                      <button
                        type="button"
                        disabled={dis}
                        ref={sizeBtnRef}
                        onClick={() => setShowSize((v) => !v)}
                        className={`${btn(showSize)} ${dimmed}`}
                      >
                        <SlidersHorizontal size={18} />
                      </button>
                    </IconTooltip>
                  )}
                </>
              )}
              <IconTooltip label="Reset" side={tip}>
                <button type="button" disabled={dis} onClick={clear} className={`${btn(false)} text-[#9a9a9a] hover:text-white ${dimmed}`}>
                  <ArrowCounterClockwise size={18} />
                </button>
              </IconTooltip>
              <div className={vertical ? "mx-1 h-px bg-[#303030]" : "mx-1 h-5 w-px bg-[#303030]"} />
            </>
          )}

          <IconTooltip label={collapsed ? "Expand toolbar" : "Collapse toolbar"} side={tip}>
            <button
              type="button"
              onClick={() => {
                setCollapsed((v) => !v);
                setShowSize(false);
              }}
              className={`${btn(false)} text-[#9a9a9a] hover:text-white`}
            >
              {collapsed ? <ArrowsOutSimple size={18} /> : <ArrowsInSimple size={18} />}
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

const SIZE_MIN = 1;
const SIZE_MAX = 200;
const SIZE_TRACK = 84; // px along the bar

/**
 * The tool in hand's size, inside the tool card: a short slider running along
 * the bar. Drag on it or scroll over it (Shift: finer); [ ] on the keyboard.
 * Its knob grows with the brush — solid for Brush, a ring for Eraser — and
 * the number sits under it.
 */
function SizeSlider({
  size,
  setSize,
  vertical,
  disabled,
  hollow = false,
  tip,
}: {
  size: number;
  setSize: React.Dispatch<React.SetStateAction<number>>;
  vertical: boolean;
  disabled: boolean;
  /** Eraser in hand: the knob is a ring, so the size reads as the eraser's. */
  hollow?: boolean;
  tip: "left" | "right" | "top" | "bottom";
}) {
  const trackRef = useRef<HTMLDivElement>(null);
  const [active, setActive] = useState(false);
  const clamp = (v: number) => Math.max(SIZE_MIN, Math.min(SIZE_MAX, Math.round(v)));
  const frac = (size - SIZE_MIN) / (SIZE_MAX - SIZE_MIN);

  const fromPointer = (e: { clientX: number; clientY: number }) => {
    const r = trackRef.current?.getBoundingClientRect();
    if (!r) return;
    const f = vertical ? (r.bottom - e.clientY) / r.height : (e.clientX - r.left) / r.width;
    setSize(clamp(SIZE_MIN + Math.max(0, Math.min(1, f)) * (SIZE_MAX - SIZE_MIN)));
  };

  // Scroll: a non-passive listener, so the photo doesn't zoom as well.
  useEffect(() => {
    const el = trackRef.current;
    if (!el || disabled) return;
    const onWheel = (e: WheelEvent) => {
      e.preventDefault();
      e.stopPropagation();
      const d = Math.abs(e.deltaY) > Math.abs(e.deltaX) ? -e.deltaY : e.deltaX;
      if (!d) return;
      setSize((v) => clamp(v + Math.sign(d) * (e.shiftKey ? 1 : 4)));
    };
    el.addEventListener("wheel", onWheel, { passive: false });
    return () => el.removeEventListener("wheel", onWheel);
  }, [disabled, setSize]);

  // The knob: 7px at the smallest brush, 16px at the largest.
  const knob = 7 + frac * 9;
  const pct = `${frac * 100}%`;
  // Keep the knob inside the track at both ends.
  const along = `calc(${pct} - ${knob * frac}px)`;

  return (
    <IconTooltip label="Size · drag or scroll" side={tip}>
      <div
        className={`flex items-center ${vertical ? "w-8 flex-col gap-1.5 pb-1.5 pt-1" : "h-8 flex-row gap-2 pl-1 pr-1.5"} ${
          disabled ? "pointer-events-none opacity-35" : ""
        }`}
      >
        <div
          ref={trackRef}
          role="slider"
          tabIndex={disabled ? -1 : 0}
          aria-label="Brush size"
          aria-orientation={vertical ? "vertical" : "horizontal"}
          aria-valuemin={SIZE_MIN}
          aria-valuemax={SIZE_MAX}
          aria-valuenow={size}
          // Keep the bar's own drag-to-move out of it.
          onMouseDown={(e) => e.stopPropagation()}
          onPointerDown={(e) => {
            e.stopPropagation();
            e.currentTarget.setPointerCapture(e.pointerId);
            setActive(true);
            fromPointer(e);
          }}
          onPointerMove={(e) => active && fromPointer(e)}
          onPointerUp={() => setActive(false)}
          onPointerCancel={() => setActive(false)}
          onKeyDown={(e) => {
            const up = e.key === "ArrowUp" || e.key === "ArrowRight";
            const down = e.key === "ArrowDown" || e.key === "ArrowLeft";
            if (!up && !down) return;
            e.preventDefault();
            setSize((v) => clamp(v + (up ? 1 : -1) * (e.shiftKey ? 10 : 2)));
          }}
          className={`group relative cursor-pointer outline-none ${vertical ? "w-8" : "h-8"}`}
          style={vertical ? { height: SIZE_TRACK } : { width: SIZE_TRACK }}
        >
          {/* Track: tapers from thin (small) to thick (big), so it reads as size. */}
          <div
            className="absolute bg-white/[0.10]"
            style={
              vertical
                ? { left: "50%", top: 0, bottom: 0, width: 6, transform: "translateX(-50%)", clipPath: "polygon(0 0, 100% 0, 66% 100%, 34% 100%)", borderRadius: 3 }
                : { top: "50%", left: 0, right: 0, height: 6, transform: "translateY(-50%)", clipPath: "polygon(0 34%, 100% 0, 100% 100%, 0 66%)", borderRadius: 3 }
            }
          />
          {/* Fill up to the knob */}
          <div
            className={`absolute transition-colors ${active ? "bg-white/75" : "bg-white/40 group-hover:bg-white/55"}`}
            style={
              vertical
                ? { left: "50%", bottom: 0, height: pct, width: 6, transform: "translateX(-50%)", clipPath: "polygon(0 0, 100% 0, 66% 100%, 34% 100%)", borderRadius: 3 }
                : { top: "50%", left: 0, width: pct, height: 6, transform: "translateY(-50%)", clipPath: "polygon(0 34%, 100% 0, 100% 100%, 0 66%)", borderRadius: 3 }
            }
          />
          {/* Knob: grows with the brush; solid for Brush, a ring for Eraser. */}
          <div
            className={`absolute rounded-full shadow-[0_1px_3px_rgba(0,0,0,0.6)] transition-[background-color,border-color] ${
              hollow
                ? `border-[1.5px] bg-[#111] ${active ? "border-white" : "border-[#d8d8d8] group-hover:border-white"}`
                : active
                  ? "bg-white"
                  : "bg-[#e6e6e6] group-hover:bg-white"
            }`}
            style={{
              width: knob,
              height: knob,
              ...(vertical
                ? { left: "50%", bottom: along, transform: "translateX(-50%)" }
                : { top: "50%", left: along, transform: "translateY(-50%)" }),
            }}
          />
        </div>
        <span
          className={`text-[10px] font-medium leading-none tabular-nums transition-colors ${active ? "text-white" : "text-[#9a9a9a]"}`}
        >
          {size}
        </span>
      </div>
    </IconTooltip>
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
        <div className="flex h-6 items-center justify-between">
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
