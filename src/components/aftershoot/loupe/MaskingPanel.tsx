import { createContext, forwardRef, useContext, useEffect, useLayoutEffect, useRef, useState, type CSSProperties, type ReactNode } from "react";
import { createPortal } from "react-dom";
import {
  ArrowCounterClockwise,
  Cloud,
  CircleHalf,
  CaretDown,
  CaretLeft,
  CaretRight,
  DotsSixVertical,
  SelectionForeground,
  SelectionSlash,
  Check,
  Eraser,
  Trash,
  Intersect as IntersectIcon,
  Minus,
  MinusCircle,
  Plus,
  Subtract as SubtractIcon,
  Unite as UniteIcon,
  Cube,
  Eye,
  EyeSlash,
  Gradient,
  Lasso,
  Mountains,
  PaintBrush,
  Palette,
  PlusCircle,
  SelectionInverse,
  X,
  Stack,
  Sun,
  User,
  UsersThree,
} from "@phosphor-icons/react";
import {
  Button as KitButton,
  Checkbox as KitCheckbox,
  MenuItem as KitMenuItem,
  Divider as KitDivider,
  DropdownSelector,
  IconButton as KitIconButton,
  Menu as KitMenu,
  type Icon as KitIcon,
  type MenuEntry,
  edge as kitEdge,
  radius as kitRadius,
  shadow as kitShadow,
  spacing as kitSpacing,
  stroke as kitStroke,
  surface as kitSurface,
} from "@/features/import/ui-kit";
import { Checkbox } from "../primitives";
import { IconTooltip } from "../IconTooltip";
import { faceCount, faceRect, useFaceData } from "../faces";
import { SliderHistoryContext, SliderScopeContext } from "../history/album-history";
import { SliderRow } from "./slider-primitives";
import { Section } from "./EditPanel";
import {
  aiMasksOf,
  aiPending,
  brushArmed,
  cancelTool,
  getUi,
  commitPeople,
  commitLandscape,
  landOf,
  openPeople,
  type AiMaskItem,
  createAiMask,
  MASK_SLIDERS,
  maskActions,
  maskScope,
  maskCanvas,
  maskUrl,
  maskFocused,
  nextName,
  objectArmed,
  peopleOf,
  selected,
  partIsOff,
  startTool,
  TOOL_LABEL,
  useMaskStore,
  type Component,
  type Mask,
  type Mode,
  type Shape,
  type ToolKind,
  pinOf,
} from "./mask-store";
import { MaskBrushToolbar, maskImageStyle, previewBrushCursor, useMaskBrush } from "./MaskLayer";
import { BrushColumn, BrushSliderRow, type ToolbarBrush, type ToolbarRow } from "./BrushToolbar";
import {
  MASK_VERSIONS,
  openMaskChooser,
  floatMaskBlock,
  setMaskBlockCollapsed,
  setMaskListLayout,
  setMaskVersion,
  useMaskChooserOpen,
  useMaskListLayout,
  setMaskSliderOrder,
  SLIDER_BLOCKS,
  useMaskPanelLayout,
  useMaskSliderOrder,
  useMaskVersion,
  type MaskBlock,
} from "./mask-version";
import { beginBlockDrag, beginRowDrag, CORNER_SNAP } from "./dock-drag";
import { DockGrip, DockGripContext } from "./DockGrip";

// Masking panel. Same building blocks and look as the rest of the loupe panels
// (Section, SliderRow, Checkbox, the Masks list rows); the masks themselves come
// from mask-store (AI masks, gradients, brush, Add / Subtract / Intersect).

const ICON: Record<ToolKind, ReactNode> = {
  subject: <User size={16} weight="light" />,
  sky: <Cloud size={16} weight="light" />,
  landscape: <Mountains size={16} weight="light" />,
  background: <SelectionInverse size={16} weight="light" />,
  object: <Cube size={16} weight="light" />,
  people: <UsersThree size={16} weight="light" />,
  brush: <PaintBrush size={16} weight="light" />,
  linear: <Gradient size={16} weight="light" />,
  radial: <CircleHalf size={16} weight="light" />,
  color: <Palette size={16} weight="light" />,
  luminance: <Sun size={16} weight="light" />,
  depth: <Stack size={16} weight="light" />,
  lasso: <Lasso size={16} weight="light" />,
};

/** The same icons as components, for the kit's Menu (Add / Subtract on the canvas bar). */
const ICON_COMP: Record<ToolKind, KitIcon> = {
  subject: User,
  sky: Cloud,
  landscape: Mountains,
  background: SelectionInverse,
  object: Cube,
  people: UsersThree,
  brush: PaintBrush,
  linear: Gradient,
  radial: CircleHalf,
  color: Palette,
  luminance: Sun,
  depth: Stack,
  lasso: Lasso,
};

/** What the Masking panel's blocks (Masks list, tool settings, slider sections) show
 *  right now, and where each one is: shared by the side panel and the cards
 *  floating over the photo. */
function useMaskBlocks() {
  const { ui, masks } = useMaskStore(true);
  const sel = selected();
  const pendingNew = !!ui.tool && ui.tool.target === "new" && !ui.peoplePicker && !ui.landPicker;
  // People / Landscape picking takes over the panel: the list, overlay toggle
  // and sliders step aside instead of being pushed down under it.
  const picking = ui.peoplePicker || ui.landPicker;
  // Version 2: the Masks list sits in the side panel (no Add / Subtract there;
  // the canvas bar has them) and there's no brush section.
  const version = useMaskVersion();
  const v2 = version === 2;
  const v1 = version === 1;
  const listShown = !picking && (masks.length > 0 || pendingNew);
  // The brush / object tool in use, if any — its controls show in the panel.
  const toolTitle = objectArmed()
    ? ui.objectMode === "brush"
      ? "Object Brush"
      : "Object Box"
    : brushArmed()
      ? "Brush"
      : null;
  // Switched off on its own bar, the section stays (with the last tool's title).
  const brushShown = useBrushBarShown();
  const [lastTitle, setLastTitle] = useState("Brush");
  useEffect(() => {
    if (toolTitle) setLastTitle(toolTitle);
  }, [toolTitle]);
  // The selected part's own Feather / Edge (AI masks) or Feather (Radial),
  // laid out like the Brush section. All versions: AI masks and radials have
  // no floating bar, so the panel is where these live (Version 2 too).
  const edgePart =
    !picking && !toolTitle && !ui.tool && sel.mask && sel.comp && partEdgeKind(sel.comp) ? sel.comp : null;
  const brushSection = !picking && brushShown && !v2;
  const layout = useMaskPanelLayout();
  // Version 1: only the Masks list moves (floats over the photo, docks back).
  // Version 2: everything stays in the side panel (reorder only).
  // Version 3: the Masks list and the tool settings float; all reorder.
  // The slider sections never float.
  const floats = (id: MaskBlock) =>
    !v2 && (id === "masks" || (id === "tools" && !v1)) && id in layout.float;
  // While a new mask is pending, the old one's sliders would edit the wrong mask.
  const sliders = !!sel.mask && !pendingNew && !picking;
  const shown: Record<MaskBlock, boolean> = {
    masks: listShown,
    tools: brushSection || !!edgePart,
    wb: sliders,
    light: sliders,
    presence: sliders,
  };
  return { ui, masks, sel, picking, v1, v2, listShown, toolTitle, lastTitle, edgePart, brushSection, layout, floats, shown };
}
type MaskBlocks = ReturnType<typeof useMaskBlocks>;

const BLOCK_LABEL: Record<MaskBlock, string> = {
  masks: "Masks",
  tools: "Tool Settings",
  wb: "White Balance",
  light: "Light",
  presence: "Presence",
};
const SECTION_TITLE = { wb: "White Balance", light: "Light", presence: "Presence" } as const;

export function MaskingPanel() {
  const b = useMaskBlocks();
  const { ui, masks, picking, listShown } = b;
  // The blocks in the side panel, in the order they were dragged into.
  const docked = b.layout.order.filter((id) => b.shown[id] && !b.floats(id));

  return (
    <div className="flex flex-col gap-3">
      {!listShown && (
        <section className="flex flex-col gap-3">
          <div className="flex h-6 items-center justify-between">
            <span className="text-[12px] font-semibold uppercase tracking-wider text-neutral-300">
              Create Masks
            </span>
          </div>
          {masks.length === 0 && !ui.tool && !picking && <MaskTiles onPicked={() => undefined} />}
          {ui.peoplePicker && <PeoplePicker />}
          {ui.landPicker && <LandscapePicker />}
        </section>
      )}

      {/* Masks list, tool settings and the slider sections: drag one by its grip
          to put the panel in another order (the Masks list and tool settings
          also onto the photo, to float there). */}
      <div data-mask-panel-root className="flex flex-col gap-3">
        {docked.map((id, i) => {
          // Nothing above it in the panel (Create Masks isn't showing).
          const top = i === 0 && listShown;
          return (
            <DockBlock
              key={id}
              id={id}
              // Version 1: only the Masks list has a grip (out onto the photo, back,
              // or to another place); the rest stay put. Version 2: all reorder,
              // none float. Version 3: all reorder; Masks and tool settings float.
              movable={!b.v1 || id === "masks"}
              canFloat={!b.v2 && (id === "masks" || (id === "tools" && !b.v1))}
            >
              <BlockBody
                id={id}
                b={b}
                atTop={top}
                // A block drops its divider at the top, or under the tool band:
                // the band's colour is the edge.
                first={top || docked[i - 1] === "tools"}
              />
            </DockBlock>
          );
        })}
      </div>

      {/* Tool settings section (Brush, Object, Radial, …) — hidden for now; the
          brush section above has them. */}
      {SHOW_TOOL_SETTINGS && !picking && <ToolOptions comp={b.sel.comp} maskId={b.sel.mask?.id ?? null} />}
    </div>
  );
}

/** One block's contents, in the side panel or a floating card (`floating`). */
function BlockBody({
  id,
  b,
  atTop = false,
  first = true,
  afterBand = false,
  floating = false,
  noBrush = false,
}: {
  id: MaskBlock;
  b: MaskBlocks;
  atTop?: boolean;
  first?: boolean;
  afterBand?: boolean;
  floating?: boolean;
  /** Leave out the brush settings (floating, they're the brush toolbar). */
  noBrush?: boolean;
}) {
  const grip = useContext(DockGripContext);
  if (id === "masks")
    // On the panel's own colour; under another block (not a tool band), the
    // same divider the slider sections have.
    return first ? (
      <MaskListFloat docked />
    ) : (
      <div className="border-t border-white/5 pt-3">
        <MaskListFloat docked />
      </div>
    );
  if (id === "tools")
    return (
      <>
        {/* Brush / Object tools: their own Add / Subtract, Reset and settings. */}
        {b.brushSection && !noBrush && (
          <ToolSurface atTop={atTop} joined={afterBand} bare={floating}>
            {/* Brush ring stays on the photo while these are used. */}
            <div {...BRUSH_PREVIEW_HANDLERS}>
              <MaskBrushToolbar docked title={b.toolTitle ?? b.lastTitle} />
            </div>
          </ToolSurface>
        )}
        {b.edgePart && b.sel.mask && (
          <ToolSurface
            atTop={atTop && !(b.brushSection && !noBrush)}
            // Under the brush band (or another band above the block): joined to it.
            joined={(b.brushSection && !noBrush) || afterBand}
            bare={floating}
          >
            {/* One grip per block: the brush header above has it when shown. */}
            <DockGripContext.Provider value={b.brushSection && !noBrush ? null : grip}>
              <PartEdgeSettings key={b.edgePart.id} maskId={b.sel.mask.id} comp={b.edgePart} />
            </DockGripContext.Provider>
          </ToolSurface>
        )}
      </>
    );
  if (!b.sel.mask) return null;
  return (
    <AdjustingArea>
      <MaskSection key={b.sel.mask.id} mask={b.sel.mask} title={SECTION_TITLE[id]} first={first} />
    </AdjustingArea>
  );
}

/** A block in the side panel, with a grip its header renders (DockGrip). Two
 *  kinds of drag, two looks:
 *  - Can be pulled out onto the photo (Masks list, tool settings): the pill
 *    handle centred just above the title, always shown, the same one the
 *    floating cards carry at their top, so it reads as "this is a card".
 *  - Reorder only (White Balance, Light, Presence): the six dots in the left
 *    gutter, shown while the header is hovered, as each slider row has for
 *    reordering within a section. */
function DockBlock({
  id,
  movable,
  canFloat,
  children,
}: {
  id: MaskBlock;
  /** false: no grip at all (it can't be dragged). */
  movable: boolean;
  canFloat: boolean;
  children: ReactNode;
}) {
  const ref = useRef<HTMLDivElement>(null);
  const down = (e: React.PointerEvent) => beginBlockDrag(e, id, ref.current, { canFloat });
  const grip = canFloat ? (
    // 4px lower than the middle of the strip above the header: clear of the
    // divider / band edge above, closer to the title it belongs to.
    <IconTooltip label="Drag onto the photo, or to reorder">
      <div
        aria-label={`Move ${BLOCK_LABEL[id]}`}
        onPointerDown={down}
        className="group/pill absolute bottom-full left-1/2 z-10 flex h-3 w-14 -translate-x-1/2 translate-y-1 cursor-grab touch-none items-center justify-center"
      >
        <div className="h-1 w-8 rounded-full bg-white/20 transition-colors group-hover/pill:bg-white/50" />
      </div>
    </IconTooltip>
  ) : (
    <IconTooltip label="Drag to reorder">
      <div
        aria-label={`Reorder ${BLOCK_LABEL[id]}`}
        onPointerDown={down}
        className="absolute -left-3 top-1/2 z-10 flex h-5 w-3 -translate-y-1/2 cursor-grab touch-none items-center justify-center text-neutral-500 opacity-0 transition-opacity hover:text-white group-hover/dockhead:opacity-100"
      >
        <DotsSixVertical size={12} weight="bold" />
      </div>
    </IconTooltip>
  );
  return (
    <div ref={ref} data-dock-block={id} className="group/dock relative flex flex-col gap-3">
      <DockGripContext.Provider value={movable ? grip : null}>{children}</DockGripContext.Provider>
    </div>
  );
}

/** Clicks and scrolls on a floating card stay off the photo (no painting / panning / zooming). */
const STOP_PHOTO = {
  onPointerDown: (e: React.PointerEvent) => e.stopPropagation(),
  onMouseDown: (e: React.MouseEvent) => e.stopPropagation(),
  onWheel: (e: React.WheelEvent) => e.stopPropagation(),
  // The photo's own wheel handler leaves it alone (see LoupeImage).
  "data-own-wheel": true,
};

/** Keeps a floating card inside the canvas (after a resize, or a card that grew). */
function useKeepInside(ref: React.RefObject<HTMLDivElement | null>, id: MaskBlock, pos: { x: number; y: number } | null) {
  useLayoutEffect(() => {
    const card = ref.current;
    const box = card?.parentElement;
    if (!card || !box || !pos || !box.clientWidth) return;
    const maxX = Math.max(FLOAT_MARGIN, box.clientWidth - card.offsetWidth - FLOAT_MARGIN);
    const maxY = Math.max(FLOAT_MARGIN, box.clientHeight - Math.min(card.offsetHeight, 160) - FLOAT_MARGIN);
    const x = Math.min(Math.max(FLOAT_MARGIN, pos.x), maxX);
    const y = Math.min(Math.max(FLOAT_MARGIN, pos.y), maxY);
    // Near the top-right corner: into the corner (null), 5px off the top bar
    // and the side panel, as the Masks card.
    if (box.clientWidth - x - card.offsetWidth <= CORNER_SNAP && y <= CORNER_SNAP) floatMaskBlock(id, null);
    else if (x !== pos.x || y !== pos.y) floatMaskBlock(id, { x, y });
  });
}

/** Masking's blocks that float over the photo (rendered in the canvas overlay):
 *  the Masks list, and the tool card when dragged out of the panel. */
export function MaskFloatingBlocks() {
  const b = useMaskBlocks();
  const tools = !b.v2 && b.shown.tools && b.floats("tools");
  // In their default place (not moved by hand), the cards stack in the photo's
  // top-right corner, 5px off the top bar, the side panel and each other: the
  // Masks list, then the tool card under it. (Both placed there by position
  // put one on top of the other, its collapse tab lost behind the other's.)
  const masksInCorner = b.floats("masks") && b.layout.float.masks == null;
  const toolsInCorner = tools && b.layout.float.tools == null;
  return (
    <div data-mask-float-host className="pointer-events-none absolute inset-0">
      <div
        className="pointer-events-none absolute flex flex-col items-end"
        style={{ top: CORNER_GAP, right: CORNER_GAP, bottom: CORNER_GAP, gap: CORNER_GAP }}
      >
        {masksInCorner && <MaskListFloat />}
        {toolsInCorner && <ToolCard b={b} />}
      </div>
      {!masksInCorner && <MaskListFloat />}
      {tools && !toolsInCorner && <ToolCard b={b} />}
    </div>
  );
}

/**
 * Masking's tool settings dragged out of the side panel: one contextual card
 * showing whatever the panel's tool section would (Brush / Object tools; a
 * selected AI mask's Feather & Edge; a Radial's Feather). It behaves as the
 * Masks card does: dragged by the grip at its top (onto the photo, or back
 * into the panel); the notch on its left edge, or dragging either side edge
 * in / out, folds it to a narrow column (the slim bar's controls) and opens
 * it back out (the panel section as it is). The other edge stays put.
 */
function ToolCard({ b }: { b: MaskBlocks }) {
  const layout = b.layout;
  // Folded by default: the slim bar is what a floated brush section always was.
  const collapsed = layout.collapsed?.tools ?? true;
  const pos = layout.float.tools ?? null;
  const cardRef = useRef<HTMLDivElement>(null);

  // Collapsing / expanding keeps one edge where it is (as the Masks card).
  const rightEdge = useRef<number | null>(null);
  const leftEdge = useRef<number | null>(null);
  const setCollapsed = (v: boolean, keep: "left" | "right" = "right") => {
    const card = cardRef.current;
    rightEdge.current = card && keep === "right" ? card.offsetLeft + card.offsetWidth : null;
    leftEdge.current = card && keep === "left" ? card.offsetLeft : null;
    setMaskBlockCollapsed("tools", v);
  };
  // Resize by dragging the left or right edge: pulled in far enough it
  // collapses, pulled out it expands.
  const resize = useRef<{ edge: "left" | "right"; x: number } | null>(null);
  const SNAP = 48;
  const onEdgeDown = (edge: "left" | "right") => (e: React.PointerEvent) => {
    if (e.button !== 0) return;
    e.stopPropagation();
    e.currentTarget.setPointerCapture(e.pointerId);
    resize.current = { edge, x: e.clientX };
  };
  const onEdgeMove = (e: React.PointerEvent) => {
    const r = resize.current;
    if (!r) return;
    const out = r.edge === "left" ? r.x - e.clientX : e.clientX - r.x;
    const keep = r.edge === "left" ? "right" : "left";
    if (collapsed && out > SNAP) {
      resize.current = null;
      setCollapsed(false, keep);
    } else if (!collapsed && out < -SNAP) {
      resize.current = null;
      setCollapsed(true, keep);
    }
  };
  const onEdgeUp = () => {
    resize.current = null;
  };
  useKeepInside(cardRef, "tools", pos);
  // After a resize: place it by the edge that stays, inside the photo.
  useLayoutEffect(() => {
    const card = cardRef.current;
    const box = card?.parentElement;
    if (!card || !box || !pos) return;
    const left = leftEdge.current ?? (rightEdge.current ?? pos.x + card.offsetWidth) - card.offsetWidth;
    rightEdge.current = null;
    leftEdge.current = null;
    const maxX = Math.max(FLOAT_MARGIN, box.clientWidth - card.offsetWidth - FLOAT_MARGIN);
    const x = Math.min(Math.max(FLOAT_MARGIN, left), maxX);
    if (x !== pos.x) floatMaskBlock("tools", { x, y: pos.y });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [collapsed]);

  const edges = (["left", "right"] as const).map((edge) => (
    <div
      key={edge}
      aria-label={collapsed ? "Drag to expand" : "Drag to collapse"}
      onPointerDown={onEdgeDown(edge)}
      onPointerMove={onEdgeMove}
      onPointerUp={onEdgeUp}
      onPointerCancel={onEdgeUp}
      className={`absolute inset-y-2 z-10 w-1.5 cursor-ew-resize touch-none ${edge === "left" ? "left-0" : "right-0"}`}
    />
  ));
  const notch = (
    <IconTooltip label={collapsed ? "Expand" : "Collapse"}>
      <button
        type="button"
        aria-label={collapsed ? "Expand" : "Collapse"}
        onPointerDown={(e) => e.stopPropagation()}
        onClick={() => setCollapsed(!collapsed)}
        className="absolute -left-[15px] -top-px z-20 flex h-10 w-4 items-center justify-center rounded-l-md border border-r-0 border-white/[0.08] bg-[#1a1a1a] text-neutral-400 hover:text-white"
      >
        {collapsed ? <CaretLeft size={10} weight="bold" /> : <CaretRight size={10} weight="bold" />}
      </button>
    </IconTooltip>
  );
  const grip = (
    <div
      onPointerDown={(e) => beginBlockDrag(e, "tools", cardRef.current)}
      className="-mb-1.5 flex h-1.5 cursor-grab touch-none select-none justify-center"
    >
      <div className="h-1 w-8 rounded-full bg-white/20" />
    </div>
  );
  // Pop-outs and tooltips open towards the middle of the photo.
  const box = cardRef.current?.parentElement;
  const side: "left" | "right" = pos && box && pos.x < box.clientWidth / 2 ? "right" : "left";

  return (
    <div
      ref={cardRef}
      // Its settings' pop-outs keep clear of the notch (see ScrubField).
      // Out of the way while the mask's sliders are in use, as the Masks card.
      data-notch-card
      {...STOP_PHOTO}
      // Not moved: in the corner stack (MaskFloatingBlocks), in its flow.
      style={pos ? { left: pos.x, top: pos.y } : undefined}
      className={`pointer-events-auto ${pos ? "absolute max-h-[calc(100%-24px)]" : "relative min-h-0"} z-[31] flex flex-col gap-2 rounded-lg rounded-tl-none border border-white/[0.08] bg-[#1a1a1a] pt-1 shadow-2xl shadow-black/50 transition-opacity duration-150 [body.as-mask-adjusting_&]:pointer-events-none [body.as-mask-adjusting_&]:opacity-0 ${
        // Collapsed: 60px (the 46px buttons + 6px each side), tighter top and bottom.
        collapsed ? "w-fit px-1.5 pb-2" : "w-[264px] px-3 pb-3"
      }`}
    >
      {edges}
      {grip}
      {notch}
      {collapsed ? (
        // No scroll box here: the settings' pop-outs open outside the card.
        <div className="mt-0.5">
          {b.brushSection ? (
            <MaskBrushColumn side={side} />
          ) : b.edgePart && b.sel.mask ? (
            <PartColumn key={b.edgePart.id} maskId={b.sel.mask.id} comp={b.edgePart} side={side} />
          ) : null}
        </div>
      ) : (
        <div className="-mx-1.5 flex min-h-0 flex-col gap-3 overflow-y-auto px-1.5">
          <BlockBody id="tools" b={b} floating />
        </div>
      )}
    </div>
  );
}

/** The brush / object tool's controls, collapsed. */
function MaskBrushColumn({ side }: { side: "left" | "right" }) {
  const brush = useMaskBrush(true);
  return <BrushColumn brush={brush} side={side} />;
}

/** A selected AI mask's / Radial's Feather (and Edge), collapsed. */
function PartColumn({ maskId, comp, side }: { maskId: string; comp: Component; side: "left" | "right" }) {
  const kind = partEdgeKind(comp);
  const upd = (fn: (c: Component) => Component) => maskActions.updateComp(maskId, comp.id, fn);
  const setRadial = (v: number) =>
    upd((c) => (c.shape.t === "radial" ? { ...c, shape: { ...c.shape, feather: v / 100 } } : c));
  const feather = kind === "radial" && comp.shape.t === "radial" ? Math.round(comp.shape.feather * 100) : (comp.feather ?? 0);
  const rows: ToolbarRow[] =
    kind === "radial"
      ? [{ label: "Feather", value: feather, min: 0, max: 100, initial: RADIAL_FEATHER, onChange: setRadial }]
      : [
          { label: "Feather", value: feather, min: 0, max: 100, initial: 0, onChange: (v) => upd((c) => ({ ...c, feather: v })) },
          { label: "Edge", value: comp.edge ?? 0, min: -100, max: 100, initial: 0, centered: true, onChange: (v) => upd((c) => ({ ...c, edge: v })) },
        ];
  const noop = () => undefined;
  const brush: ToolbarBrush = {
    rows,
    clear: () => (kind === "radial" ? setRadial(RADIAL_FEATHER) : upd((c) => ({ ...c, feather: 0, edge: 0 }))),
    // No brush here: the rest of the toolbar's brush state is unused.
    mode: "add",
    off: true,
    toggleMode: noop,
    size: 0,
    setSize: noop,
    feather: 0,
    setFeather: noop,
    opacity: 0,
    setOpacity: noop,
    defaultOpacity: 100,
    menu: null,
    setMenu: noop,
  };
  // Named in each setting's pop-out: "Background · Feather".
  return <BrushColumn brush={brush} settingsOnly side={side} context={comp.label} />;
}

const FLOAT_MARGIN = 12;
/** The Masks / tool card in its top-right corner: this far off the top bar and side panel. */
const CORNER_GAP = 5;

/** Prototype version chooser: a blocking overlay over the photo canvas each
 *  time Masking opens, and again from the "Version N" button on the canvas.
 *  The photo can't be used until a version is picked (the panels stay
 *  usable); the current version is highlighted. */
export function MaskVersionSelector() {
  const version = useMaskVersion();
  const open = useMaskChooserOpen();
  // Opens with the Masking tool (this mounts with it), closes when it's put away.
  useEffect(() => {
    openMaskChooser(true);
    return () => openMaskChooser(false);
  }, []);
  if (!open) {
    return (
      <button
        type="button"
        onPointerDown={(e) => e.stopPropagation()}
        onMouseDown={(e) => e.stopPropagation()}
        onClick={() => openMaskChooser(true)}
        className="absolute left-1/2 top-3 z-30 flex h-7 -translate-x-1/2 items-center gap-1.5 rounded-full border border-white/[0.08] bg-[#1a1a1a] px-3 text-[12px] font-medium text-neutral-300 shadow-xl shadow-black/40 hover:text-white"
      >
        {MASK_VERSIONS.find((v) => v.id === version)?.label}
        <CaretDown size={10} weight="bold" className="text-neutral-500" />
      </button>
    );
  }
  const pick = (v: (typeof MASK_VERSIONS)[number]["id"]) => {
    setMaskVersion(v);
    openMaskChooser(false);
  };
  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Choose masking version"
      onPointerDown={(e) => e.stopPropagation()}
      onMouseDown={(e) => e.stopPropagation()}
      onWheel={(e) => e.stopPropagation()}
      className="absolute inset-0 z-50 flex items-center justify-center bg-black/60 backdrop-blur-sm"
    >
      <div className="flex w-[520px] max-w-[calc(100%-24px)] flex-col gap-4 rounded-lg border border-white/[0.08] bg-[#1a1a1a] p-5 shadow-2xl shadow-black/50">
        <span className="text-[12px] font-semibold uppercase tracking-wider text-neutral-300">
          Choose masking version
        </span>
        <div className="grid grid-cols-3 gap-2">
          {MASK_VERSIONS.map((v) => (
            <button
              key={v.id}
              type="button"
              autoFocus={version === v.id}
              onClick={() => pick(v.id)}
              className={`flex flex-col items-start gap-1.5 rounded-[4px] border p-3 text-left transition-colors ${
                version === v.id
                  ? "border-[#5e5e5e] bg-white/10 text-white"
                  : "border-transparent bg-white/[0.04] text-neutral-300 hover:bg-white/[0.08] hover:text-white"
              }`}
            >
              <span className="text-[13px] font-medium">{v.label}</span>
              <span className="text-[11px] leading-4 text-neutral-400">{v.hint}</span>
            </button>
          ))}
        </div>
      </div>
    </div>
  );
}

/** The album image Masking is on (set by the loupe), to look up its detected faces. */
let faceImage = -1;
export function setMaskFaceImage(image: number) {
  faceImage = image;
}

/** The person's face from the album's face detection: the detected face inside
 *  their outline that's closest to the head found in their mask. */
function faceForPerson(box: [number, number, number, number] | undefined, head: Head | null): Head | null {
  if (!box || faceImage < 0) return null;
  const [x1, y1, x2, y2] = box;
  const bw = Math.max(1e-3, x2 - x1);
  const bh = Math.max(1e-3, y2 - y1);
  const ref = head ?? { cx: (x1 + x2) / 2, cy: y1 + bh * 0.1, h: 0 };
  let best: { d: number; f: Head } | null = null;
  for (let k = 0; k < faceCount(faceImage); k++) {
    const r = faceRect(faceImage, k);
    if (!r) return null; // no real detections for this photo
    const fx = r.fx ?? r.x;
    const fy = r.fy ?? r.y;
    const fw = r.fw ?? r.w;
    const fh = r.fh ?? r.h;
    const cx = fx + fw / 2;
    const cy = fy + fh / 2;
    if (cx < x1 - bw * 0.05 || cx > x2 + bw * 0.05 || cy < y1 - bh * 0.05 || cy > y2) continue;
    const d = Math.hypot((cx - ref.cx) / bw, (cy - ref.cy) / bh);
    if (!best || d < best.d) best = { d, f: { cx, cy, h: fh } };
  }
  return best?.f ?? null;
}

/** Where a person's head is, found from their mask (the topmost part of it),
 *  as fractions of the photo: centre x / y and head height. Cached per mask. */
type Head = { cx: number; cy: number; h: number };
const headCache = new Map<string, Head | null>();
function findHead(url: string): Promise<Head | null> {
  if (headCache.has(url)) return Promise.resolve(headCache.get(url)!);
  return new Promise((done) => {
    const img = new Image();
    img.onload = () => {
      const W = 160;
      const H = Math.max(1, Math.round((W * img.naturalHeight) / img.naturalWidth));
      const c = document.createElement("canvas");
      c.width = W;
      c.height = H;
      const g = c.getContext("2d", { willReadFrequently: true });
      if (!g) return done(null);
      g.drawImage(img, 0, 0, W, H);
      const d = g.getImageData(0, 0, W, H).data;
      const on = (x: number, y: number) => d[(y * W + x) * 4 + 3] > 128;
      const span = (y: number) => {
        let l = -1;
        let r = -1;
        for (let x = 0; x < W; x++) if (on(x, y)) (l < 0 && (l = x), (r = x));
        return l < 0 ? null : { l, r };
      };
      let top = -1;
      let bottom = -1;
      for (let y = 0; y < H; y++) if (span(y)) (top < 0 && (top = y), (bottom = y));
      if (top < 0) return done(null);
      // A row through the head (8% down the person) gives its width and centre.
      const row = span(Math.min(bottom, top + Math.round((bottom - top) * 0.08))) ?? span(top)!;
      const headW = Math.max(2, row.r - row.l + 1);
      const headH = headW * 1.3;
      const head = { cx: (row.l + row.r + 1) / 2 / W, cy: (top + headH * 0.5) / H, h: headH / H };
      headCache.set(url, head);
      done(head);
    };
    img.onerror = () => done(null);
    img.src = url;
  });
}
function useHead(url: string | undefined) {
  const [head, setHead] = useState<Head | null>(url ? (headCache.get(url) ?? null) : null);
  useEffect(() => {
    if (!url) return;
    let live = true;
    void findHead(url).then((h) => live && setHead(h));
    return () => {
      live = false;
    };
  }, [url]);
  return head;
}

/** The photo, at its own proportions, zoomed so the face fills most of the
 *  tile's height and centred on it (whatever the tile's shape). */
function FaceCrop({ src, head }: { src: string; head: Head }) {
  const h = Math.min(0.9, head.h * 1.3); // tile height, as a fraction of the photo's height
  return (
    <span className="relative block h-full w-full overflow-hidden bg-[#111]">
      <img
        src={src}
        alt=""
        draggable={false}
        className="absolute left-1/2 top-1/2 max-w-none"
        style={{
          height: `${100 / h}%`,
          width: "auto",
          // Move the face's point to the tile's centre (percent of the image itself).
          transform: `translate(${-head.cx * 100}%, ${-head.cy * 100}%)`,
        }}
      />
    </span>
  );
}

/** The Masks list (rows, Add / Subtract / Intersect, Show Overlay) as a
 *  floating card over the photo, top right of the canvas. Shown while the
 *  Masking tool is open and there is at least one mask (or one being made).
 *  As in Lightroom: drag it by its grip onto the side panel to dock it there
 *  (above the sliders), and drag it back out onto the photo to float it; the
 *  arrow in its header collapses it to a narrow, thumbnails-only strip. */
export function MaskListFloat({ docked = false }: { docked?: boolean } = {}) {
  const { ui, masks } = useMaskStore(true);
  const version = useMaskVersion();
  const layout = useMaskListLayout();
  const [addMenu, setAddMenu] = useState<{ x: number; y: number } | null>(null);
  const ai = aiMasksOf();
  // A tool picked for a new mask shows its row right away (Lightroom), before
  // anything is painted / dragged / detected. Pickers show their own UI.
  const pendingNew = !!ui.tool && ui.tool.target === "new" && !ui.peoplePicker && !ui.landPicker;
  const picking = ui.peoplePicker || ui.landPicker;
  // Collapsed (floating only): the narrow strip of thumbnails.
  const collapsed = !docked && layout.collapsed;
  // Version 2 keeps the list in the panel: no docking / floating there.
  const movable = version !== 2;
  const cardRef = useRef<HTMLDivElement>(null);
  const addBtn = useRef<HTMLButtonElement>(null);
  // Floating: its place over the photo (null = top right); see mask-version.
  const panelLayout = useMaskPanelLayout();
  const isFloating = movable && "masks" in panelLayout.float;
  const pos = panelLayout.float.masks ?? null;
  const setPos = (p: { x: number; y: number } | null) => floatMaskBlock("masks", p);
  // Collapsing / expanding keeps the card's right edge where it is (it grows
  // or shrinks to the left), and the card always stays inside the photo area:
  // a moved card is placed by its left edge, so without this a collapsed card
  // was left far from where it had been, and expanding one near the right
  // edge pushed it under the side panel.
  // Which edge stays put: the right one, or the left one when resizing by the right edge.
  const rightEdge = useRef<number | null>(null);
  const leftEdge = useRef<number | null>(null);
  const setCollapsed = (v: boolean, keep: "left" | "right" = "right") => {
    const card = cardRef.current;
    rightEdge.current = card && keep === "right" ? card.offsetLeft + card.offsetWidth : null;
    leftEdge.current = card && keep === "left" ? card.offsetLeft : null;
    setMaskListLayout({ collapsed: v });
  };
  // Resize by dragging the card's left or right edge (no buttons): pulled in
  // far enough it collapses to the narrow strip, pulled out it expands. The
  // other edge stays where it is.
  const resize = useRef<{ edge: "left" | "right"; x: number } | null>(null);
  const SNAP = 48;
  const onEdgeDown = (edge: "left" | "right") => (e: React.PointerEvent) => {
    if (e.button !== 0) return;
    e.stopPropagation();
    e.currentTarget.setPointerCapture(e.pointerId);
    resize.current = { edge, x: e.clientX };
  };
  const onEdgeMove = (e: React.PointerEvent) => {
    const r = resize.current;
    if (!r) return;
    // > 0: pulled outwards (wider), < 0: pushed inwards (narrower).
    const out = r.edge === "left" ? r.x - e.clientX : e.clientX - r.x;
    const keep = r.edge === "left" ? "right" : "left";
    // One switch per drag: the card re-renders as the other layout, and this
    // edge (with its pointer capture) goes with it.
    if (collapsed && out > SNAP) {
      resize.current = null;
      setCollapsed(false, keep);
    } else if (!collapsed && out < -SNAP) {
      resize.current = null;
      setAddMenu(null);
      setCollapsed(true, keep);
    }
  };
  const onEdgeUp = () => {
    resize.current = null;
  };
  const edges = !docked && (
    <>
      {(["left", "right"] as const).map((edge) => (
        <div
          key={edge}
          aria-label={collapsed ? "Drag to expand masks" : "Drag to collapse masks"}
          onPointerDown={onEdgeDown(edge)}
          onPointerMove={onEdgeMove}
          onPointerUp={onEdgeUp}
          onPointerCancel={onEdgeUp}
          className={`absolute inset-y-2 z-10 w-1.5 cursor-ew-resize touch-none ${edge === "left" ? "left-0" : "right-0"}`}
        />
      ))}
    </>
  );
  useLayoutEffect(() => {
    const card = cardRef.current;
    const box = card?.parentElement;
    if (docked || !card || !box || !pos) return;
    const left =
      leftEdge.current ?? (rightEdge.current ?? pos.x + card.offsetWidth) - card.offsetWidth;
    rightEdge.current = null;
    leftEdge.current = null;
    const maxX = Math.max(FLOAT_MARGIN, box.clientWidth - card.offsetWidth - FLOAT_MARGIN);
    const maxY = Math.max(FLOAT_MARGIN, box.clientHeight - card.offsetHeight - FLOAT_MARGIN);
    const x = Math.min(Math.max(FLOAT_MARGIN, left), maxX);
    const y = Math.min(Math.max(FLOAT_MARGIN, pos.y), maxY);
    // Near the top-right corner (e.g. dropped there before it snapped): into
    // the corner instead, 5px off the top bar and the side panel.
    if (box.clientWidth - x - card.offsetWidth <= CORNER_SNAP && y <= CORNER_SNAP) setPos(null);
    else if (x !== pos.x || y !== pos.y) setPos({ x, y });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [collapsed, docked]);
  // ---- Options (⋯): Show Overlay, expand / collapse the list, Delete masks… ----
  // "Delete masks…": pick masks in the list, then delete them together.
  const [toDelete, setToDelete] = useState<Set<string> | null>(null);
  const pickCtx = toDelete && {
    picked: toDelete,
    toggle: (id: string) =>
      setToDelete((p) => {
        const n = new Set(p);
        if (n.has(id)) n.delete(id);
        else n.add(id);
        return n;
      }),
  };
  // A mask that goes away while toDelete drops out of the pick.
  useEffect(() => {
    if (!toDelete) return;
    const ids = new Set(masks.map((m) => m.id));
    if ([...toDelete].some((id) => !ids.has(id))) setToDelete(new Set([...toDelete].filter((id) => ids.has(id))));
    if (masks.length === 0) setToDelete(null);
  }, [masks, toDelete]);
  if (picking || (masks.length === 0 && !pendingNew)) return null;
  // Floating in Versions 1 and 3 (unless docked); Version 2 shows it docked in the side panel.
  if (!docked && !isFloating) return null;

  // Dragged by its grip / header: out of the panel onto the photo, back into
  // the panel (at the line shown), or to another place in either (dock-drag).
  const handle = {
    onPointerDown: (e: React.PointerEvent) =>
      beginBlockDrag(e, "masks", docked ? cardRef.current?.closest<HTMLElement>("[data-dock-block]") ?? null : cardRef.current, {
        canFloat: movable,
      }),
  };
  const openAddMenu = (e: React.MouseEvent<HTMLButtonElement>, alignRight = true) => {
    const r = e.currentTarget.getBoundingClientRect();
    setAddMenu(addMenu ? null : { x: alignRight ? r.right - 180 : r.left, y: r.bottom + 4 });
  };
  // Show Overlay at the bottom of the card: the kit's checkbox, as in Object
  // Removal's panel. Collapsed: the box alone, its name in the tooltip.
  const deletePicked = () => {
    if (!toDelete) return;
    for (const id of toDelete) maskActions.deleteMask(id);
    setToDelete(null);
  };
  // Bottom row: Show Overlay (left) and Delete masks… (right), as icons.
  // Bottom row: Show Overlay (left) and Delete masks… (right). Icons only in
  // the narrow strip; icon and label in the full card.
  // Overlay on: the selection square; off: the same, crossed out.
  const overlayIcon = ui.overlay.show ? SelectionForeground : SelectionSlash;
  const toggleOverlay = () => maskActions.overlay({ show: !ui.overlay.show });
  const footer = (wide: boolean) => (
    <div className={`flex items-center justify-between ${wide ? "-mx-2" : ""}`}>
      {wide ? (
        <>
          <KitButton size="xs" variant="ghost" icon={overlayIcon} onClick={toggleOverlay}>
            {ui.overlay.show ? "Hide Overlay" : "Show Overlay"}
          </KitButton>
          <KitButton size="xs" variant="ghost" icon={Trash} onClick={() => setToDelete(new Set())}>
            Delete masks
          </KitButton>
        </>
      ) : (
        <>
          <KitIconButton
            icon={overlayIcon}
            label={ui.overlay.show ? "Hide Overlay (O)" : "Show Overlay (O)"}
            variant="flat"
            onClick={toggleOverlay}
          />
          <KitIconButton
            icon={Trash}
            label="Delete masks…"
            tooltipAlign="end"
            variant="flat"
            onClick={() => setToDelete(new Set())}
          />
        </>
      )}
    </div>
  );
  // The notch: a tab on the card's outside left edge, near the top, that
  // collapses the list to its narrow strip (and expands it back).
  const notch = !docked && (
    <IconTooltip label={collapsed ? "Expand list" : "Collapse list"}>
      <button
        type="button"
        aria-label={collapsed ? "Expand list" : "Collapse list"}
        onPointerDown={(e) => e.stopPropagation()}
        onClick={() => setCollapsed(!collapsed)}
        className="absolute -left-[15px] -top-px z-20 flex h-10 w-4 items-center justify-center rounded-l-md border border-r-0 border-white/[0.08] bg-[#1a1a1a] text-neutral-400 hover:text-white"
      >
        {collapsed ? <CaretLeft size={10} weight="bold" /> : <CaretRight size={10} weight="bold" />}
      </button>
    </IconTooltip>
  );
  // While toDelete: what's ticked, and Delete / Cancel (in place of the options).
  const pickBar = (wide: boolean) =>
    toDelete &&
    (wide ? (
      <div className="flex items-center gap-2">
        <span className="flex-1 text-[12px] text-neutral-400">{toDelete.size} selected</span>
        <KitButton size="xs" variant="ghost" onClick={() => setToDelete(null)}>
          Cancel
        </KitButton>
        <KitButton size="xs" variant="primary" icon={Trash} disabled={toDelete.size === 0} onClick={deletePicked}>
          Delete
        </KitButton>
      </div>
    ) : (
      <div className="flex items-center justify-center gap-1">
        <KitIconButton icon={X} label="Cancel" onClick={() => setToDelete(null)} />
        <KitIconButton
          icon={Trash}
          label={`Delete ${toDelete.size} mask${toDelete.size === 1 ? "" : "s"}`}
          disabled={toDelete.size === 0}
          onClick={deletePicked}
        />
      </div>
    ));
  // The grip at the top: what you drag it by (floating; docked, the panel block has its own).
  const grip = !docked && (
    // Tight: the grip sits in the card's top padding, close to the header.
    <div
      {...handle}
      className="-mb-1.5 flex h-1.5 cursor-grab touch-none select-none justify-center"
    >
      <div className="h-1 w-8 rounded-full bg-white/20" />
    </div>
  );

  const addMenuEl = addMenu && (
    <FloatingMenu
      at={addMenu}
      toggle={addBtn}
      onClose={() => setAddMenu(null)}
      items={[
        ...(["subject", "people", "landscape"] as const).flatMap((g): MenuItem[] => {
          const items = (ai ?? []).filter((m) => m.group === g);
          if (!items.length) return [];
          const rows: MenuItem[] = items.map((m) => ({ label: m.label, icon: ICON[m.kind], onClick: () => pickAi(m) }));
          // Sky is always listed, so it's clear it's possible: greyed out when not found.
          if (g === "subject" && !items.some((m) => m.kind === "sky")) {
            const at = Math.max(0, items.findIndex((m) => m.kind === "subject") + 1);
            rows.splice(at, 0, toolItem("sky", () => undefined));
          }
          return [{ label: GROUP_LABEL[g], heading: true, onClick: () => undefined }, ...rows];
        }),
        { label: "Tools", heading: true, onClick: () => undefined },
        ...MANUAL_TILES.map((t) => ({
          label: t.label,
          icon: ICON[t.kind],
          onClick: () => void startTool(t.kind, "add", "new"),
        })),
      ]}
    />
  );

  // Floating: out of the way while the mask's sliders are in use
  // (body.as-mask-adjusting), as everything else on the photo.
  const floatBox = (w: string, px = "px-3") =>
    // Above the Version pill (z-30), so the notch is never hidden behind it.
    `pointer-events-auto ${pos ? "absolute max-h-[calc(100%-24px)]" : "relative min-h-0"} z-[31] flex ${w} flex-col gap-2 rounded-lg rounded-tl-none border border-white/[0.08] bg-[#1a1a1a] ${px} pb-3 pt-1 shadow-2xl shadow-black/50 transition-opacity duration-150 [body.as-mask-adjusting_&]:pointer-events-none [body.as-mask-adjusting_&]:opacity-0`;
  const stopPhoto = docked ? {} : STOP_PHOTO;
  // Not moved: in the corner stack (MaskFloatingBlocks), 5px off the top bar
  // and the side panel, in its flow.
  const placed = pos ? { left: pos.x, top: pos.y } : undefined;

  /* ---- collapsed: the same card and rows, narrow (thumbnails, no names) ---- */
  if (collapsed) {
    return (
      <div ref={cardRef} {...stopPhoto} style={placed} className={floatBox("w-fit", "px-2")}>
        {edges}
        {grip}
        {notch}
        <Compact.Provider value={true}>
          <PickToDelete.Provider value={pickCtx}>
          <section className="flex min-h-0 flex-col gap-3">
            {/* Hierarchy, top to bottom: Add mask (the main action, full width),
                the masks (mask thumbnail strongest, its parts smaller and dimmed
                until picked), Add / Subtract, then Show Overlay (last). */}
            {masks.length > 0 && (
              // Vertically centred between the grip and the first mask: 8px
              // each side (the grip left it 4px above and 12px below).
              <div className="-mb-1 mt-1">
                <IconTooltip label="Add mask">
                  <AddMaskButton ref={addBtn} wide open={!!addMenu} onClick={(e) => openAddMenu(e, false)} />
                </IconTooltip>
              </div>
            )}
            {addMenuEl}
            {/* Only the masks scroll; Add mask above and the bottom buttons stay put. */}
            <div className="-mx-1.5 flex min-h-0 flex-col gap-2 overflow-y-auto px-1.5">
              {pendingNew && <PendingMaskRow />}
              {[...masks].reverse().map((m) => (
                <MaskRow key={m.id} mask={m} active={!pendingNew && ui.selMask === m.id} />
              ))}
            </div>
            {masks.length > 0 && (toDelete ? pickBar(false) : footer(false))}
          </section>
          </PickToDelete.Provider>
        </Compact.Provider>
      </div>
    );
  }

  /* ---- expanded (floating or docked) ---- */
  return (
    <div
      ref={cardRef}
      {...stopPhoto}
      style={docked ? undefined : placed}
      className={docked ? "flex flex-col gap-2" : floatBox("w-[264px]")}
    >
      {edges}
      {grip}
      {notch}
      <section className="flex min-h-0 flex-col gap-3">
        <div
          {...handle}
          className="group/dockhead relative flex h-6 cursor-grab touch-none select-none items-center justify-between"
        >
          {docked && <DockGrip />}
          <span className="text-[12px] font-semibold uppercase tracking-wider text-neutral-300">Masks</span>
          {masks.length > 0 && (
            <div className="flex items-center gap-3">
              <IconTooltip label="Add mask">
                <AddMaskButton ref={addBtn} open={!!addMenu} onClick={(e) => openAddMenu(e)} />
              </IconTooltip>
            </div>
          )}
        </div>

        {addMenuEl}

        <PickToDelete.Provider value={pickCtx}>
          {/* Only the masks scroll; the header and the bottom buttons stay put. */}
          <div className={`flex flex-col gap-2 ${docked ? "" : "-mx-1.5 min-h-0 overflow-y-auto px-1.5"}`}>
            {pendingNew && <PendingMaskRow />}
            {[...masks].reverse().map((m) => (
              <MaskRow key={m.id} mask={m} active={!pendingNew && ui.selMask === m.id} />
            ))}
          </div>
        </PickToDelete.Provider>
        {masks.length > 0 && (toDelete ? pickBar(true) : footer(true))}
      </section>

    </div>
  );
}

/** Add mask: the card's main action, so it's filled with the kit's primary
 *  colour (as "Remove from this Image") and doesn't sink among the plain icons. */
const AddMaskButton = forwardRef<
  HTMLButtonElement,
  { open: boolean; wide?: boolean; onClick: (e: React.MouseEvent<HTMLButtonElement>) => void }
>(function AddMaskButton({ open, wide = false, onClick }, ref) {
  const [hover, setHover] = useState(false);
  return (
    <button
      ref={ref}
      type="button"
      aria-expanded={open}
      onClick={onClick}
      onPointerEnter={() => setHover(true)}
      onPointerLeave={() => setHover(false)}
      // wide: the collapsed card's full-width main button.
      className={`flex items-center justify-center rounded text-white ${wide ? "h-6 w-full" : "h-5 w-5"}`}
      style={{ background: open || hover ? kitSurface.primaryHover : kitSurface.primary }}
    >
      <Plus size={14} weight="bold" />
    </button>
  );
});

/** The collapsed Masks card: the same rows, names and per-row buttons left out. */
const Compact = createContext(false);

/** "Delete masks…": while on, each mask row ticks itself instead of selecting. */
const PickToDelete = createContext<{ picked: Set<string>; toggle: (id: string) => void } | null>(null);

/** The mask's adjustment sliders: while the pointer is on them the overlay
 *  hides (body.as-mask-adjusting, read by MaskLayer), and shows again after. */
/** Tool controls in the panel (Brush, Object, an AI mask's / Radial's Feather
 *  and Edge): a #242424 band across the panel's full width (out past its
 *  12px padding), so they read apart from the mask's adjustments. */
function ToolSurface({
  children,
  atTop,
  joined = false,
  bare = false,
}: {
  children: ReactNode;
  atTop: boolean;
  /** Right under another band: pulled up over the 12px gap between blocks and
   *  split from it by a divider, so two bands read as one surface, not two
   *  with a strip of panel between. */
  joined?: boolean;
  bare?: boolean;
}) {
  // In a floating card: just the controls (the card is the surface).
  if (bare) return <section className="flex flex-col gap-3">{children}</section>;
  return (
    <section
      className="flex flex-col gap-3"
      style={{
        background: kitSurface.elevated,
        // Out to both panel edges; no divider below — the colour is the
        // boundary. First thing in the panel (the Masks list floats): up over
        // the panel's top padding. Under the docked Masks list (Version 2, or
        // docked): the panel's usual gap above it.
        margin: `${atTop || joined ? `calc(-1 * ${kitSpacing[12]})` : "0"} calc(-1 * ${kitSpacing[12]}) 0`,
        borderTop: joined && !atTop ? "1px solid rgba(255,255,255,0.05)" : undefined,
        padding: kitSpacing[12],
      }}
    >
      {children}
    </section>
  );
}

function AdjustingArea({ children }: { children: ReactNode }) {
  const set = (on: boolean) => document.body.classList.toggle("as-mask-adjusting", on);
  useEffect(() => () => set(false), []);
  return (
    <div className="flex flex-col gap-3" onPointerEnter={() => set(true)} onPointerLeave={() => set(false)}>
      {children}
    </div>
  );
}

/* ------------------------------------------------- tiles (create a mask) */

const MANUAL_TILES: { kind: ToolKind; label: string; icon: ReactNode }[] = [
  { kind: "brush", label: "Brush", icon: <PaintBrush size={16} weight="light" /> },
  { kind: "object", label: "Object", icon: <Cube size={16} weight="light" /> },
  { kind: "linear", label: "Linear", icon: <Gradient size={16} weight="light" /> },
  { kind: "radial", label: "Radial", icon: <CircleHalf size={16} weight="light" /> },
];

const tileBox =
  "relative flex h-[54px] w-full items-center justify-center overflow-hidden rounded-[4px] bg-white/[0.06] text-neutral-400 transition-colors group-hover:bg-white/[0.1] group-hover:text-white";
const tileLabel = "w-full truncate text-center text-[12px] text-neutral-300 group-hover:text-white";

const GROUP_LABEL = { subject: "Subject", people: "People", landscape: "Landscape" } as const;

/** Subject / Sky / Background / a landscape category make a mask right away; a person opens its parts. */
function pickAi(m: AiMaskItem) {
  if (m.group === "people" && m.personId) openPeople(m.personId, "add", "new");
  else createAiMask(m.kind, m.ref, m.label);
}

/** An AI mask tile: its icon (like the Tools tiles), not a photo preview. */
function AiTile({ m }: { m: AiMaskItem }) {
  const { ui } = useMaskStore(true);
  // People show their face (cropped from the photo); the rest an icon.
  useFaceData(); // re-render when face detection finishes
  const maskHead = useHead(m.personId ? m.url : undefined);
  const person = m.personId ? peopleOf().find((p) => p.id === m.personId) : undefined;
  // Detected face when there is one (accurate); else the head from the mask.
  const head = m.personId ? (faceForPerson(person?.box, maskHead) ?? maskHead) : null;
  return (
    <button type="button" onClick={() => pickAi(m)} className="group flex min-w-0 flex-col items-center gap-1.5">
      {/* A person is a round face, like the people picker's Whole person. */}
      <span
        className={
          m.personId
            ? "relative block h-[54px] w-[54px] shrink-0 overflow-hidden rounded-full bg-white/[0.06] ring-1 ring-transparent transition-shadow group-hover:ring-white/30"
            : tileBox
        }
      >
        {head && ui.src ? (
          <FaceCrop src={ui.src} head={head} />
        ) : (
          <span className="flex scale-125 items-center justify-center">{ICON[m.kind]}</span>
        )}
      </span>
      <span className={tileLabel}>{m.label}</span>
    </button>
  );
}

/** Sky when the photo has none: a normal Sky button; clicking it says so
 *  (greyed out, "No sky found") instead of making a mask. */
function NoSkyTile() {
  const [tried, setTried] = useState(false);
  if (!tried)
    return (
      <button type="button" onClick={() => setTried(true)} className="group flex min-w-0 flex-col items-center gap-1.5">
        <span className={tileBox}>
          <span className="flex scale-125 items-center justify-center">{ICON.sky}</span>
        </span>
        <span className={tileLabel}>Sky</span>
      </button>
    );
  return (
    <IconTooltip label="No sky found in this photo">
      <div className="flex min-w-0 cursor-default flex-col items-center gap-1.5" aria-disabled>
        <span className={`${tileBox} pointer-events-none opacity-40`}>
          <span className="flex scale-125 items-center justify-center">{ICON.sky}</span>
        </span>
        <span className={`${tileLabel} text-neutral-500 group-hover:text-neutral-500`}>No sky found</span>
      </div>
    </IconTooltip>
  );
}

/** People when the photo has nobody in it: a greyed-out tile that says so. */
function NoPeopleTile() {
  return (
    <IconTooltip label="No people found in this photo">
      <div className="flex min-w-0 cursor-default flex-col items-center gap-1.5" aria-disabled>
        <span className={`${tileBox} pointer-events-none opacity-40`}>
          <span className="flex scale-125 items-center justify-center">{ICON.people}</span>
        </span>
        <span className="w-full text-center text-[12px] leading-tight text-neutral-500">No people found</span>
      </div>
    </IconTooltip>
  );
}

function LoadingTile({ label }: { label: string }) {
  return (
    <div className="flex min-w-0 flex-col items-center gap-1.5">
      <span className={`${tileBox} animate-pulse`}>
        <div className="h-3.5 w-3.5 animate-spin rounded-full border-2 border-[#ababab] border-t-transparent" />
      </span>
      <span className={`${tileLabel} text-neutral-500`}>{label}</span>
    </div>
  );
}

function MaskTiles({ onPicked }: { onPicked: () => void }) {
  useMaskStore(true); // re-render as the AI masks arrive
  const ai = aiMasksOf() ?? [];
  // Each group shows up the moment its masks are ready.
  const pending = aiPending();
  const subject = ai.filter((m) => m.group === "subject");
  const people = ai.filter((m) => m.group === "people");
  const land = ai.filter((m) => m.group === "landscape");
  const tool = (kind: ToolKind) => {
    void startTool(kind, "add", "new");
    onPicked();
  };
  // Like Lightroom: the three AI tiles on top, then every other way to make a
  // mask as a plain list (Landscape first), then People.
  return (
    <div className="flex flex-col gap-4">
      <div className="grid grid-cols-4 gap-x-2.5 gap-y-3">
        {/* Subject, Sky, Background — Sky always has a card (loading, or
            greyed out when the photo has none) so it's clear it exists. */}
        {pending.subject ? <LoadingTile label="Subject" /> : subject.filter((m) => m.kind === "subject").map((m) => <AiTile key={m.ref} m={m} />)}
        {subject.find((m) => m.kind === "sky") ? (
          <AiTile m={subject.find((m) => m.kind === "sky")!} />
        ) : pending.land ? (
          <LoadingTile label="Sky" />
        ) : (
          <NoSkyTile />
        )}
        {pending.subject ? <LoadingTile label="Background" /> : subject.filter((m) => m.kind !== "subject" && m.kind !== "sky").map((m) => <AiTile key={m.ref} m={m} />)}
      </div>
      {/* Every other way to make a mask: the design system's menu rows. Pulled
          out by the row padding so the icons line up with the tiles. */}
      <div className="border-t border-white/5 pt-3">
        <div className="-mx-2 flex flex-col gap-0.5">
          {MANUAL_TILES.map((t) => (
            <KitMenuItem isProminent key={t.kind} label={t.label} icon={ICON_COMP[t.kind]} onSelect={() => tool(t.kind)} />
          ))}
          {pending.land ? (
            <div className="flex items-center gap-2 p-2 text-[12px] text-neutral-500">
              <span className="h-4 w-4 animate-spin rounded-full border-2 border-[#ababab] border-t-transparent" />
              Landscape
            </div>
          ) : (
            land.length > 0 && <KitMenuItem isProminent label="Landscape" icon={ICON_COMP.landscape} onSelect={() => tool("landscape")} />
          )}
        </div>
      </div>
      {/* People: always shown, so a photo without anyone says so instead of
          the section just not being there. */}
      <div className="flex flex-col gap-2.5 border-t border-white/5 pt-3">
        <span className="text-[12px] text-neutral-400">People</span>
        <div className="grid grid-cols-4 gap-x-2.5 gap-y-3">
          {pending.people ? (
            <LoadingTile label="People" />
          ) : people.length > 0 ? (
            people.map((m) => <AiTile key={m.ref} m={m} />)
          ) : (
            <NoPeopleTile />
          )}
        </div>
      </div>
    </div>
  );
}

/* --------------------------------------------------------- people picker */

/** People / Landscape picker: the same checkbox list as the cull filters (32px
 *  rows, hover tint). Hovering a row previews its mask on the photo; rows only
 *  set it and leaving the whole list clears it, so moving row to row never
 *  flashes back to the ticked masks in between. */
function PickRow({
  label,
  checked,
  onToggle,
  hoverKey,
  indent = false,
}: {
  label: string;
  checked: boolean;
  onToggle: () => void;
  hoverKey?: string;
  indent?: boolean;
}) {
  const { ui } = useMaskStore(true);
  const hovered = !!hoverKey && ui.pickHover === hoverKey;
  return (
    <label
      onMouseEnter={hoverKey ? () => maskActions.pickHover(hoverKey) : undefined}
      className={`-mx-1.5 flex h-8 cursor-pointer items-center gap-2.5 rounded px-1.5 ${indent ? "pl-[34px]" : ""} ${
        hovered ? "bg-white/[0.06]" : "hover:bg-white/[0.03]"
      }`}
    >
      <Checkbox
        checked={checked}
        onChange={() => {
          onToggle();
          // After a click the photo shows the whole ticked selection (e.g. Entire
          // Person + Face Skin), not just this row; hovering another row previews again.
          maskActions.pickHover(null);
        }}
      />
      <span className={`text-[12px] ${indent ? "text-neutral-300" : "text-neutral-200"}`}>{label}</span>
    </label>
  );
}

function PickerFooter({ canCreate, onCreate }: { canCreate: boolean; onCreate: () => void }) {
  const { ui } = useMaskStore(true);
  return (
    <div className="flex flex-col gap-3 border-t border-white/5 pt-3">
      {ui.tool?.target === "new" && (
        <PickRow
          label="Create separate masks"
          checked={ui.peopleSeparate}
          onToggle={() => maskActions.peopleSeparate(!ui.peopleSeparate)}
        />
      )}
      <div className="flex items-center justify-end gap-2">
        <button
          type="button"
          onClick={cancelTool}
          className="flex h-7 items-center rounded-md px-3 text-[12px] text-neutral-400 hover:bg-white/5 hover:text-white"
        >
          Cancel
        </button>
        <button
          type="button"
          disabled={!canCreate}
          onClick={onCreate}
          className="flex h-7 items-center rounded-md bg-[#3b5bff] px-3 text-[12px] font-medium text-white hover:bg-[#4866ff] disabled:pointer-events-none disabled:opacity-40"
        >
          Create
        </button>
      </div>
    </div>
  );
}

/** A detected area (a person, a part, a landscape region) as a one-part mask,
 *  so its tile shows the same thumbnail as the Masks list. */
function areaMask(key: string, ref: unknown, kind: ToolKind): Pick<Mask, "components" | "inverted"> {
  return {
    inverted: false,
    components: [{ id: key, kind, label: "", mode: "add", invert: false, shape: { t: "raster", ref } as Shape }],
  };
}

/** Where a mask sits on the photo (0–1 of width / height), cached per mask. */
const boundsCache = new Map<string, { x: number; y: number; w: number; h: number } | null>();
function maskBounds(key: string, m: Pick<Mask, "components" | "inverted">, aspect: number) {
  const k = `${key}|${aspect.toFixed(3)}`;
  if (boundsCache.has(k)) return boundsCache.get(k)!;
  const c = maskCanvas(m, aspect);
  const { width: W, height: H } = c;
  const d = c.getContext("2d")!.getImageData(0, 0, W, H).data;
  let x0 = W, y0 = H, x1 = -1, y1 = -1;
  for (let y = 0; y < H; y += 2)
    for (let x = 0; x < W; x += 2)
      if (d[(y * W + x) * 4 + 3] > 40) {
        if (x < x0) x0 = x;
        if (x > x1) x1 = x;
        if (y < y0) y0 = y;
        if (y > y1) y1 = y;
      }
  const b = x1 < 0 ? null : { x: x0 / W, y: y0 / H, w: (x1 - x0 + 2) / W, h: (y1 - y0 + 2) / H };
  if (boundsCache.size > 200) boundsCache.clear();
  boundsCache.set(k, b);
  return b;
}

/** A picker thumbnail: the photo zoomed in on the area, greyed and dimmed,
 *  with the area itself in full colour. */
function AreaThumb({
  areaKey,
  mask,
  size,
  round = false,
}: {
  areaKey: string;
  mask: Pick<Mask, "components" | "inverted">;
  size: number;
  round?: boolean;
}) {
  const { ui } = useMaskStore(true);
  const aspect = usePhotoAspect();
  const b = ui.src ? maskBounds(`${ui.src}|${areaKey}`, mask, aspect) : null;
  // A square crop (in pixels) around the area, with some room around it.
  let side = 0.2; // of the photo's height
  let cx = 0.5;
  let cy = 0.5;
  if (b) {
    side = Math.min(1, Math.max(0.08, Math.max(b.w * aspect, b.h) * 1.3));
    cx = b.x + b.w / 2;
    cy = b.y + b.h / 2;
  }
  const w = side / aspect; // crop width, as a share of the photo's width
  const x = Math.min(Math.max(0, cx - w / 2), Math.max(0, 1 - w));
  const y = Math.min(Math.max(0, cy - side / 2), Math.max(0, 1 - side));
  const pw = size / w;
  const ph = size / side;
  const photo: CSSProperties = { position: "absolute", left: -x * pw, top: -y * ph, width: pw, height: ph, maxWidth: "none" };
  return (
    <div
      className={`relative shrink-0 overflow-hidden bg-white/[0.04] ${round ? "rounded-full" : "rounded"}`}
      style={{ width: size, height: size }}
    >
      {ui.src && (
        <>
          <img src={ui.src} alt="" draggable={false} style={{ ...photo, filter: "grayscale(1) brightness(0.4)" }} />
          <div style={{ ...photo, ...maskImageStyle(maskUrl(mask, aspect)) }}>
            <img src={ui.src} alt="" draggable={false} className="h-full w-full" />
          </div>
        </>
      )}
    </div>
  );
}

/** Ticked: the kit's primary colour, a white tick. */
function PickCheck() {
  return (
    <span
      className="flex h-5 w-5 shrink-0 items-center justify-center rounded-full text-white"
      style={{ background: kitSurface.primary }}
    >
      <Check size={12} weight="bold" />
    </span>
  );
}

/** A picker tile: the area's mask thumbnail and its name. Hovering previews it on the photo. */
function AreaTile({
  label,
  sub,
  thumb,
  checked,
  onToggle,
  hoverKey,
  big = false,
}: {
  label: string;
  sub?: string;
  thumb: Pick<Mask, "components" | "inverted">;
  checked: boolean;
  onToggle: () => void;
  hoverKey: string;
  big?: boolean;
}) {
  return (
    <button
      type="button"
      onMouseEnter={() => maskActions.pickHover(hoverKey)}
      onClick={() => {
        onToggle();
        // After a click the photo shows the whole ticked selection again.
        maskActions.pickHover(null);
      }}
      className={`flex min-w-0 items-center gap-3 rounded-md border text-left transition-colors ${big ? "p-2.5" : "p-2"} ${
        checked ? "border-white/40 bg-white/[0.06]" : "border-white/[0.06] bg-white/[0.02] hover:bg-white/[0.05]"
      }`}
    >
      <AreaThumb areaKey={hoverKey} mask={thumb} size={big ? 44 : 36} round={big} />
      <span className="flex min-w-0 flex-1 flex-col">
        <span className={`truncate ${big ? "text-[13px] font-medium text-white" : "text-[12px] text-neutral-200"}`}>{label}</span>
        {sub && <span className="truncate text-[12px] text-neutral-500">{sub}</span>}
      </span>
      {checked && <PickCheck />}
    </button>
  );
}

function PeoplePicker() {
  const { ui } = useMaskStore(true);
  useEffect(() => () => maskActions.pickHover(null), []);
  const people = peopleOf().filter((p) => !ui.peopleOnly || p.id === ui.peopleOnly);
  return (
    <div className="flex flex-col gap-4">
      {people.length === 0 && <span className="text-[12px] text-neutral-400">No people detected</span>}
      {people.map((p) => (
        <div key={p.id} className="flex flex-col gap-3" onMouseLeave={() => maskActions.pickHover(null)}>
          <AreaTile
            big
            label={p.name}
            sub="Whole person"
            thumb={areaMask(p.id, p.ref, "people")}
            hoverKey={p.id}
            checked={ui.peopleSel.includes(p.id)}
            onToggle={() => {
              // The whole person and its parts are either/or: ticking it clears the parts.
              if (!ui.peopleSel.includes(p.id))
                for (const x of p.parts) if (ui.peopleSel.includes(`${p.id}:${x.key}`)) maskActions.togglePerson(`${p.id}:${x.key}`);
              maskActions.togglePerson(p.id);
            }}
          />
          {p.parts.length > 0 && (
            <>
              <div className="flex items-center gap-2">
                <span className="text-[12px] text-neutral-500">Or just some parts</span>
                <span className="h-px flex-1 bg-white/[0.06]" />
              </div>
              <div className="grid grid-cols-2 gap-2">
                {p.parts.map((x) => {
                  const key = `${p.id}:${x.key}`;
                  return (
                    <AreaTile
                      key={key}
                      label={x.label}
                      thumb={areaMask(key, x.ref, "people")}
                      hoverKey={key}
                      checked={ui.peopleSel.includes(key)}
                      onToggle={() => {
                        // Ticking a part unticks the whole person.
                        if (!ui.peopleSel.includes(key) && ui.peopleSel.includes(p.id)) maskActions.togglePerson(p.id);
                        maskActions.togglePerson(key);
                      }}
                    />
                  );
                })}
              </div>
            </>
          )}
        </div>
      ))}
      <PickerFooter canCreate={ui.peopleSel.length > 0} onCreate={() => commitPeople(ui.peopleSel)} />
    </div>
  );
}

function LandscapePicker() {
  const { ui } = useMaskStore(true);
  useEffect(() => () => maskActions.pickHover(null), []);
  const land = landOf();
  return (
    <div className="flex flex-col gap-4">
      {land.length === 0 && <span className="text-[12px] text-neutral-400">No landscape detected</span>}
      {land.length > 0 && (
        <div className="grid grid-cols-2 gap-2" onMouseLeave={() => maskActions.pickHover(null)}>
          {land.map((x) => (
            <AreaTile
              key={x.key}
              label={x.label}
              thumb={areaMask(x.key, x.ref, "landscape")}
              hoverKey={x.key}
              checked={ui.landSel.includes(x.key)}
              onToggle={() => maskActions.toggleLand(x.key)}
            />
          ))}
        </div>
      )}
      <PickerFooter canCreate={ui.landSel.length > 0} onCreate={() => commitLandscape(ui.landSel)} />
    </div>
  );
}

/* ------------------------------------------------------------- mask rows */

// The photo's own shape, read from the image (the shared ui.aspect can be
// another photo's), so thumbnails fit the whole photo instead of filling.
const photoAspects = new Map<string, number>();
function usePhotoAspect() {
  const { ui } = useMaskStore(true);
  const [, bump] = useState(0);
  const known = ui.src ? photoAspects.get(ui.src) : undefined;
  useEffect(() => {
    if (!ui.src || photoAspects.has(ui.src)) return;
    const src = ui.src;
    const img = new Image();
    img.onload = () => {
      if (img.naturalWidth && img.naturalHeight) photoAspects.set(src, img.naturalWidth / img.naturalHeight);
      bump((n) => n + 1);
    };
    img.src = src;
  }, [ui.src]);
  return known ?? (ui.aspect || 1.5);
}

// While the pointer is held (dragging a gradient, painting, moving a slider)
// the Masks list thumbnails keep their last picture and catch up on release:
// re-encoding each one as a PNG every frame is what made drags stutter.
let pointerHeld = false;
const releaseListeners = new Set<() => void>();
if (typeof window !== "undefined") {
  window.addEventListener("pointerdown", () => (pointerHeld = true), true);
  const up = () => {
    if (!pointerHeld) return;
    pointerHeld = false;
    releaseListeners.forEach((f) => f());
  };
  window.addEventListener("pointerup", up, true);
  window.addEventListener("pointercancel", up, true);
}
function useSettledMaskUrl(mask: Pick<Mask, "components" | "inverted">, aspect: number) {
  const [, bump] = useState(0);
  useEffect(() => {
    const f = () => bump((n) => n + 1);
    releaseListeners.add(f);
    return () => void releaseListeners.delete(f);
  }, []);
  const last = useRef<{ url: string; aspect: number } | null>(null);
  if (!mask.components.length) return null;
  if (pointerHeld && last.current && last.current.aspect === aspect) return last.current.url;
  const url = maskUrl(mask, aspect);
  last.current = { url, aspect };
  return url;
}

function Thumb({
  mask,
  size,
  previewId,
}: {
  mask: Pick<Mask, "components" | "inverted">;
  size: number;
  /** Hovering the thumbnail previews this mask's overlay on the photo. */
  previewId?: string;
}) {
  const a = usePhotoAspect();
  const url = useSettledMaskUrl(mask, a);
  // Leaving (or the row going away) ends the preview, unless another thumbnail took over.
  const end = () => previewId && getUi().hoverMask === previewId && maskActions.hover(null);
  useEffect(() => () => void end(), [previewId]); // eslint-disable-line react-hooks/exhaustive-deps
  return (
    <div
      className="flex shrink-0 items-center justify-center overflow-hidden rounded bg-white/[0.04]"
      style={{ width: size, height: size }}
      onMouseEnter={previewId ? () => maskActions.hover(previewId) : undefined}
      onMouseLeave={previewId ? end : undefined}
    >
      {/* The photo's area is black; the letterbox around it stays the tile tint. */}
      <div className="relative bg-black" style={{ width: a >= 1 ? size : size * a, height: a >= 1 ? size / a : size }}>
        {url && <div className="absolute inset-0 bg-white/80" style={maskImageStyle(url)} />}
      </div>
    </div>
  );
}

/** Masks whose parts are folded away in the Masks list (this session). */
const foldedMasks = new Set<string>();

function MaskRow({ mask, active }: { mask: Mask; active: boolean }) {
  const { ui } = useMaskStore(true);
  // No layers: a mask is one area. Add / Subtract / Intersect change it in
  // place (applied in the order you do them); its parts aren't listed.
  const pendingHere = !!ui.tool && ui.tool.target === mask.id && !ui.peoplePicker && !ui.landPicker;
  // What's being done to this mask right now. Brush on a mask is Brush (adds)
  // or Eraser (subtracts), whether just picked or carrying on its strokes.
  const brushing =
    (pendingHere && ui.tool!.kind === "brush" && ui.tool!.mode !== "intersect") ||
    (!ui.tool && active && brushArmed());
  // Painting on a layer (Brush / Eraser) is neither Add nor Subtract on the
  // mask, so nothing is highlighted for it.
  const doing: Mode | null = brushing
    ? null
    : pendingHere
      ? ui.tool!.mode
      : null;
  const [renaming, setRenaming] = useState(false);
  const [menu, setMenu] = useState<{ x: number; y: number } | null>(null);
  const version = useMaskVersion();
  const compact = useContext(Compact);
  // Newest part on top: each Add / Subtract / Intersect pushes the earlier
  // ones down (the first part ends up at the bottom).
  const listed = [...mask.components].reverse();
  // Accordion (as in the layered checkpoint): clicking the selected mask again,
  // or its caret, collapses / expands its parts and Add / Subtract / Intersect.
  // Kept per mask outside the row, so it survives the card collapsing,
  // expanding or docking (each re-creates the rows).
  const [expanded, setExpandedState] = useState(!foldedMasks.has(mask.id));
  const setExpanded = (v: boolean) => {
    if (v) foldedMasks.delete(mask.id);
    else foldedMasks.add(mask.id);
    setExpandedState(v);
  };
  const pick = useContext(PickToDelete);
  const picked = !!pick?.picked.has(mask.id);
  const open = !pick && active && expanded;
  const select = () => {
    if (pick) return pick.toggle(mask.id);
    // Already the selected mask as a whole: the click collapses / expands it.
    if (active && maskFocused()) return setExpanded(!expanded);
    setExpanded(true);
    // Selecting the mask (also when one of its parts was selected) selects it
    // as a whole — Delete removes the whole mask — with its first part highlighted.
    maskActions.select(mask.id, mask.components[0]?.id ?? null, "mask");
  };

  return (
    <div className="flex flex-col gap-1">
      <div
        role="button"
        tabIndex={0}
        aria-pressed={active}
        onClick={select}
        onKeyDown={(e) => e.target === e.currentTarget && (e.key === "Enter" || e.key === " ") && select()}
        onContextMenu={(e) => {
          e.preventDefault();
          setMenu({ x: e.clientX, y: e.clientY });
        }}
        className={`-mx-1.5 flex cursor-pointer items-center ${compact ? "gap-1" : "gap-3"} rounded px-1.5 py-1 ${
          (pick ? picked : active) ? "bg-white/[0.08]" : "hover:bg-white/[0.04]"
        }`}
      >
        {/* Same accordion caret as Section headers (filled, rotates when closed);
            while picking masks to delete, a checkbox in its place. */}
        {pick ? (
          <span className="inline-flex shrink-0" onClick={(e) => e.stopPropagation()}>
            <KitCheckbox size="sm" checked={picked} onChange={() => pick.toggle(mask.id)} />
          </span>
        ) : (
        <button
          type="button"
          aria-label={open ? "Collapse" : "Expand"}
          onClick={(e) => {
            e.stopPropagation();
            // The caret always folds / unfolds (one click), whatever part is
            // selected; on another mask it selects that mask, unfolded.
            if (active) setExpanded(!expanded);
            else select();
          }}
          // Collapsed card: no pull towards the thumbnail (it hid the caret's tip).
          className={compact ? "shrink-0" : "-mr-1.5 shrink-0"}
        >
          <CaretDown
            size={8}
            weight="fill"
            className={`text-neutral-500 transition-transform hover:text-neutral-300 ${open ? "" : "-rotate-90"}`}
          />
        </button>
        )}
        <Thumb mask={mask} size={40} previewId={mask.id} />
        {compact ? null : renaming ? (
          <RenameInput mask={mask} onDone={() => setRenaming(false)} />
        ) : (
          <span
            className={`flex-1 truncate text-[12px] ${mask.hidden ? "text-neutral-500" : "text-white"}`}
            onDoubleClick={(e) => {
              e.stopPropagation();
              setRenaming(true);
            }}
          >
            {mask.name}
          </span>
        )}
        {!compact && (
        <>
        <IconTooltip label={mask.inverted ? "Un-invert mask" : "Invert mask"}>
          <button
            type="button"
            aria-pressed={mask.inverted}
            onClick={(e) => {
              e.stopPropagation();
              maskActions.updateMask(mask.id, { inverted: !mask.inverted });
            }}
            className={`rounded p-0.5 hover:bg-white/5 hover:text-white ${
              mask.inverted ? "bg-white/[0.08] text-white" : "text-neutral-500"
            }`}
          >
            <SelectionInverse size={16} weight="light" />
          </button>
        </IconTooltip>
        <IconTooltip label={mask.hidden ? "Show mask" : "Hide mask"}>
          <button
            type="button"
            aria-pressed={mask.hidden}
            onClick={(e) => {
              e.stopPropagation();
              maskActions.updateMask(mask.id, { hidden: !mask.hidden });
            }}
            className="rounded p-0.5 text-neutral-500 hover:bg-white/5 hover:text-white"
          >
            {mask.hidden ? <EyeSlash size={16} weight="light" /> : <Eye size={16} weight="light" />}
          </button>
        </IconTooltip>
        </>
        )}
      </div>

      {/* Every part of the mask, in the order it's applied. */}
      {open && listed.length > 0 && (
        <div className={`${compact ? "ml-[5px] pl-2" : "ml-[58px] pl-3"} flex flex-col gap-1 border-l border-white/10`}>
          {listed.map((c) => (
            <ComponentRow key={c.id} mask={mask} comp={c} first={c.id === mask.components[0]?.id} />
          ))}
        </div>
      )}

      {/* Add / Subtract stay put (Intersect removed); the one being done is highlighted.
          Versions 2 and 3 have them on the canvas instead (MaskCanvasBar). */}
      {open && version === 1 && (
        <div className={`${compact ? "" : "ml-[70px]"} flex gap-0.5 rounded-[4px] bg-white/[0.04] p-0.5`}>
          {(["add", "subtract"] as const).map((m) => (
            <AddButton key={m} mode={m} maskId={mask.id} on={doing === m} compact={compact} />
          ))}
        </div>
      )}

      {menu && (
        <FloatingMenu
          at={menu}
          onClose={() => setMenu(null)}
          items={[
            { label: "Rename", onClick: () => setRenaming(true) },
            { label: "Duplicate", onClick: () => maskActions.duplicateMask(mask.id) },
            { label: "Duplicate and Invert", onClick: () => maskActions.duplicateMask(mask.id, true) },
            {
              label: "Intersect Mask With",
              onClick: () => undefined,
              // Keeps only where this mask and the new selection overlap.
              submenu: ADD_TOOLS.map((k) => toolItem(k, () => void startTool(k, "intersect", mask.id))),
            },
            { label: "Delete", onClick: () => maskActions.deleteMask(mask.id) },
          ]}
        />
      )}
    </div>
  );
}

function RenameInput({ mask, onDone }: { mask: Mask; onDone: () => void }) {
  const [name, setName] = useState(mask.name);
  const commit = () => {
    if (name.trim()) maskActions.updateMask(mask.id, { name: name.trim() });
    onDone();
  };
  return (
    <input
      autoFocus
      value={name}
      onChange={(e) => setName(e.target.value)}
      onBlur={commit}
      onClick={(e) => e.stopPropagation()}
      onKeyDown={(e) => {
        e.stopPropagation();
        if (e.key === "Enter") commit();
        if (e.key === "Escape") onDone();
      }}
      className="min-w-0 flex-1 rounded bg-black/40 px-1 py-0.5 text-[12px] text-white outline-none"
    />
  );
}

function ComponentRow({ mask, comp, first }: { mask: Mask; comp: Component; first: boolean }) {
  const { ui } = useMaskStore(true);
  const active = !ui.tool && ui.selComp === comp.id;
  const compact = useContext(Compact);
  return (
    <div
      role="button"
      tabIndex={0}
      onClick={() => maskActions.select(mask.id, comp.id)}
      onKeyDown={(e) => e.key === "Enter" && maskActions.select(mask.id, comp.id)}
      // Collapsed card: the part's icon sits at the right, under the right edge
      // of the mask's thumbnail.
      className={`-mx-1.5 flex cursor-pointer items-center gap-2 rounded px-1.5 py-1 ${compact ? "justify-end" : ""} ${
        active ? "bg-white/[0.08]" : "hover:bg-white/[0.04]"
      }`}
    >
      {compact ? (
        // Collapsed card: the part's tool icon (Subject, Object, Brush, …), the
        // same icons as the tool menus, in place of its thumbnail.
        // In the same box as the thumbnails (Thumb's), so parts read as smaller
        // versions of the mask's thumbnail above them.
        <IconTooltip label={comp.label}>
          <span
            className={`flex h-8 w-8 shrink-0 items-center justify-center rounded bg-white/[0.04] ${
              active ? "text-white" : "text-neutral-400"
            }`}
          >
            {ICON[comp.kind]}
          </span>
        </IconTooltip>
      ) : (
        <Thumb mask={{ components: [{ ...comp, mode: "add" }], inverted: false }} size={24} />
      )}
      {!compact && (
        <>
      <span className="min-w-0 flex-1 truncate text-[12px] text-neutral-200">
        {!first && comp.mode !== "add" ? `${MODE_LABEL[comp.mode]} · ` : ""}
        {comp.label}
      </span>
      <IconTooltip label={comp.invert ? "Un-invert" : "Invert"}>
        <button
          type="button"
          aria-pressed={comp.invert}
          onClick={(e) => {
            e.stopPropagation();
            maskActions.updateComp(mask.id, comp.id, (c) => ({ ...c, invert: !c.invert }));
          }}
          className={`rounded p-0.5 hover:bg-white/5 hover:text-white ${
            comp.invert ? "bg-white/[0.08] text-white" : "text-neutral-500"
          }`}
        >
          <SelectionInverse size={14} weight="light" />
        </button>
      </IconTooltip>
      <IconTooltip label="Remove">
        <button
          type="button"
          onClick={(e) => {
            e.stopPropagation();
            maskActions.deleteComp(mask.id, comp.id);
          }}
          className="rounded p-0.5 text-neutral-500 hover:bg-white/5 hover:text-white"
        >
          <X size={14} weight="light" />
        </button>
      </IconTooltip>
        </>
      )}
    </div>
  );
}

const MODE_LABEL: Record<Mode, string> = { add: "Add", subtract: "Subtract", intersect: "Intersect" };
const MODE_ICON: Record<Mode, ReactNode> = {
  add: <UniteIcon size={13} weight="light" />,
  subtract: <SubtractIcon size={13} weight="light" />,
  intersect: <IntersectIcon size={13} weight="light" />,
};

/** The new mask a just-picked tool is about to make, shown selected until it exists. */
function PendingMaskRow() {
  const compact = useContext(Compact);
  return (
    <div className="flex flex-col gap-1">
      <div className="-mx-1.5 flex items-center gap-3 rounded bg-white/[0.08] px-1.5 py-1">
        <Thumb mask={{ components: [], inverted: false }} size={40} />
        {!compact && <span className="flex-1 truncate text-[12px] text-white">{nextName()}</span>}
      </div>
      {!compact && (
        <div className="ml-[52px]">
          <PendingStatus />
        </div>
      )}
    </div>
  );
}

/** What the active tool is about to do to the mask (e.g. "Subtract · Sky · Detecting…"). */
function PendingStatus() {
  const { ui } = useMaskStore(true);
  const tool = ui.tool;
  if (!tool) return null;
  const waitsOnAi =
    ((tool.kind === "subject" || tool.kind === "background") && aiPending().subject) ||
    (tool.kind === "sky" && aiPending().land);
  return (
    <span className="text-[12px] text-neutral-400">
      {tool.kind === "brush" && tool.mode !== "intersect" ? (
        // Brush on a mask is just Brush (adds) or Eraser (removes).
        ui.brush.erase ? "Eraser" : "Brush"
      ) : (
        <>
          {tool.target === "new" ? "" : `${MODE_LABEL[tool.mode]} · `}
          {TOOL_LABEL[tool.kind]}
        </>
      )}
      {waitsOnAi && <span className="text-neutral-500"> · Detecting…</span>}
    </span>
  );
}

const ADD_TOOLS: ToolKind[] = ["subject", "sky", "background", "people", "landscape", "object", "brush", "linear", "radial"];

function AddButton({
  mode,
  maskId,
  on = false,
  compact = false,
}: {
  mode: Mode;
  maskId: string;
  on?: boolean;
  /** Icon only (the collapsed Masks card). */
  compact?: boolean;
}) {
  const [at, setAt] = useState<{ x: number; y: number } | null>(null);
  const btn = useRef<HTMLButtonElement>(null);
  return (
    <>
      <button
        ref={btn}
        type="button"
        onClick={(e) => {
          // Clicking it again closes its menu.
          if (at) return setAt(null);
          const r = e.currentTarget.getBoundingClientRect();
          setAt({ x: r.left, y: r.bottom + 4 });
        }}
        aria-pressed={on}
        aria-label={MODE_LABEL[mode]}
        className={`flex h-6 flex-1 items-center justify-center gap-1.5 rounded-[3px] text-[12px] ${
          on || at ? "bg-white/10 text-white" : "text-neutral-400 hover:text-neutral-200"
        }`}
      >
        {compact ? mode === "add" ? <Plus size={14} weight="light" /> : <Minus size={14} weight="light" /> : MODE_ICON[mode]}
        {!compact && MODE_LABEL[mode]}
      </button>
      {at && (
        <FloatingMenu
          at={at}
          toggle={btn}
          onClose={() => setAt(null)}
          items={ADD_TOOLS.map((k) => toolItem(k, () => void startTool(k, mode, maskId)))}
        />
      )}
    </>
  );
}

/* ------------------------------------------- Version 2: canvas Add / Subtract */

/** Version 2's control bar on the photo (bottom centre) for the selected mask:
 *  Add ⌄ / Subtract ⌄ (pick any tool), ✓ done, and delete. A brush in hand
 *  gets the floating brush bar (MaskBrushBarV2) for its size / Brush / Eraser. The side panel has no
 *  Add / Subtract in this version. */
export function MaskCanvasBar() {
  const { ui, masks } = useMaskStore(true);
  const version = useMaskVersion();
  const [menu, setMenu] = useState<"add" | "subtract" | null>(null);
  // Sky picked in a photo with none: the note shows from then until the menu closes.
  const [skyTried, setSkyTried] = useState(false);
  useEffect(() => {
    if (!menu) setSkyTried(false);
  }, [menu]);
  const addRef = useRef<HTMLSpanElement>(null);
  const subRef = useRef<HTMLSpanElement>(null);
  const barRef = useRef<HTMLDivElement>(null);
  // As in Object Removal's bar: the kit's Menu closes on mousedown, which the
  // photo swallows (it prevents default to paint), so also close it on any
  // pointer-down outside the menu and the bar.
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
  const picking = ui.peoplePicker || ui.landPicker;
  // The mask the bar works on: the tool in hand's, else the selected one.
  const target = ui.tool ? ui.tool.target : ui.selMask;
  const mask = target && target !== "new" ? masks.find((m) => m.id === target) : undefined;
  // What Delete removes: the mask when the mask itself was selected (its row
  // or dot), the part when a part was selected (its row, or just made).
  const part =
    mask && ui.selMask === mask.id && !maskFocused() ? mask.components.find((c) => c.id === ui.selComp) : undefined;
  // Where the bar sits (px in the canvas): just under the mask's dot when a
  // mask is picked, then wherever it's dragged. null = bottom centre.
  const [pos, setPos] = useState<{ x: number; y: number } | null>(null);
  const drag = useRef<{ dx: number; dy: number } | null>(null);
  const [dragging, setDragging] = useState(false);
  const clamp = (x: number, y: number) => {
    const bar = barRef.current;
    const box = bar?.offsetParent as HTMLElement | null;
    if (!bar || !box) return { x, y };
    const M = 12;
    return {
      x: Math.min(Math.max(M, x), Math.max(M, box.clientWidth - bar.offsetWidth - M)),
      y: Math.min(Math.max(M, y), Math.max(M, box.clientHeight - bar.offsetHeight - M)),
    };
  };
  // Only once you've done something: it stays hidden on opening Masking (with
  // a mask already selected) until you pick a tool, select a mask / part or
  // its dot, or change the mask; ✓ Done hides it again.
  const [engaged, setEngaged] = useState(false);
  // The tool last picked from this bar's Add / Subtract menu.
  const menuPick = useRef<{ kind: string; mode: "add" | "subtract" } | null>(null);
  useEffect(() => {
    if (!ui.tool) menuPick.current = null;
  }, [ui.tool]);
  const actKey = `${ui.selMask}|${ui.selComp}|${mask?.components.length ?? 0}`;
  const lastAct = useRef<string | null>(null);
  useEffect(() => {
    // Not when a part is just let go of (putting the brush down clears it).
    if (lastAct.current !== null && lastAct.current !== actKey && ui.selComp) setEngaged(true);
    lastAct.current = actKey;
  }, [actKey]);
  useEffect(() => {
    if (!target) setEngaged(false);
  }, [target]);
  // Versions 2 and 3. Never for a mask that doesn't exist yet.
  const visible = version !== 1 && !picking && !!mask && engaged;
  // Out of the way only while actually painting / drawing on the photo
  // (pointer down on the canvas, outside the bar), back on pointer up.
  // Listening even while the bar is hidden: the first stroke of a new mask
  // creates the mask mid-stroke, and the bar must not pop up until pointer up.
  const [drawing, setDrawing] = useState(false);
  useEffect(() => {
    if (version === 1) return setDrawing(false);
    const onDown = (e: PointerEvent) => {
      const t = e.target as HTMLElement;
      // A press on the photo's drawing surface, or on a mask's dot / gradient
      // handles (dragging a gradient) — not on any other UI over it.
      if (e.button !== 0 || !t.closest("[data-mask-surface], [data-mask-indicator]")) return;
      setDrawing(true);
      // A mask's dot brings the bar back after ✓ Done, even for the selected mask.
      if (t.closest("[data-mask-indicator]")) setEngaged(true);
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
  }, [version]);
  const maskId = mask?.id ?? null;
  // Dragged by hand: stays where it was put until another mask is picked.
  const placedByHand = useRef(false);
  useEffect(() => {
    placedByHand.current = false;
  }, [maskId]);
  useLayoutEffect(() => {
    if (!visible || drawing || placedByHand.current) return;
    const bar = barRef.current;
    const box = bar?.offsetParent as HTMLElement | null;
    const dot = maskId ? document.querySelector<HTMLElement>(`[data-mask-pin="${maskId}"]`) : null;
    if (!bar || !box) return setPos(null);
    const b = box.getBoundingClientRect();
    if (dot) {
      const d = dot.getBoundingClientRect();
      return setPos(clamp(d.left + d.width / 2 - b.left - bar.offsetWidth / 2, d.bottom - b.top + 14));
    }
    // No dot (a mask that starts with a Linear / Radial gradient shows its
    // handles instead): sit just under the gradient's centre on the photo.
    const surface = document.querySelector<HTMLElement>("[data-mask-surface]");
    const m = masks.find((x) => x.id === maskId);
    const selPart = m?.components.find((c) => c.id === ui.selComp);
    const g = selPart && (selPart.shape.t === "linear" || selPart.shape.t === "radial") ? selPart.shape : null;
    const at: [number, number] | null = g
      ? g.t === "linear"
        ? [(g.x1 + g.x2) / 2, (g.y1 + g.y2) / 2]
        : [g.cx, g.cy]
      : m
        ? pinOf(m)
        : null;
    if (!surface || !at) return setPos(null);
    const s = surface.getBoundingClientRect();
    setPos(clamp(s.left + at[0] * s.width - b.left - bar.offsetWidth / 2, s.top + at[1] * s.height - b.top + 28));
    // Re-placed when another mask is picked, the bar shows again, or a drag on
    // the photo ends (a gradient just drawn or moved: follow it).
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [visible, maskId, drawing]);
  if (!visible || !target) return null;

  const onFrameDown = (e: React.PointerEvent<HTMLDivElement>) => {
    e.stopPropagation(); // no painting / panning underneath
    const bar = barRef.current;
    const t = e.target as HTMLElement;
    // Buttons keep their own clicks.
    if (e.button !== 0 || !bar || t.closest("button")) return;
    e.currentTarget.setPointerCapture(e.pointerId);
    drag.current = { dx: e.clientX - bar.offsetLeft, dy: e.clientY - bar.offsetTop };
    placedByHand.current = true;
    setDragging(true);
  };
  const onFrameMove = (e: React.PointerEvent) => {
    const d = drag.current;
    if (d) setPos(clamp(e.clientX - d.dx, e.clientY - d.dy));
  };
  const endDrag = () => {
    drag.current = null;
    setDragging(false);
  };

  // Add / Subtract are only for picking a tool that makes a new part of the
  // mask. Painting on a layer (Brush / Eraser, Object) is neither, so nothing
  // here is highlighted for it — only the button whose menu is open.
  const done = () => {
    cancelTool();
    setEngaged(false);
  };
  // Same pieces and look as Object Removal's edit bar (RemovalEditBar): the
  // kit's DropdownSelector + Menu for Add / Subtract, dividers, IconButtons.
  // Lit: the Add or Subtract the tool in hand was picked from.
  // Only a tool picked from this bar's own menu (not the side panel's Brush).
  const fromMenu = menuPick.current;
  const inHand =
    ui.tool && ui.tool.target === target && fromMenu?.kind === ui.tool.kind && fromMenu.mode === ui.tool.mode
      ? ui.tool.mode
      : null;
  const entries = (mode: "add" | "subtract"): MenuEntry[] =>
    ADD_TOOLS.map((k) => {
      const sky = k === "sky" ? skyState() : "found";
      // No sky in the photo: Sky looks like any other entry; picking it says
      // "No sky found" (and does nothing). Still being looked for: "Finding…".
      const note = sky === "pending" || (sky === "none" && skyTried) ? SKY_NOTE[sky] : null;
      return {
        key: k,
        label: note ? `${TOOL_LABEL[k]} · ${note}` : TOOL_LABEL[k],
        icon: ICON_COMP[k],
        isChecked: inHand === mode && ui.tool?.kind === k,
        keepOpen: sky !== "found",
        onSelect: () => {
          if (sky === "none") return setSkyTried(true);
          if (sky !== "found") return;
          if (ui.tool) cancelTool();
          menuPick.current = { kind: k, mode };
          void startTool(k, mode, target);
        },
      };
    });
  const modeBtn = (mode: "add" | "subtract") => {
    const ref = mode === "add" ? addRef : subRef;
    return (
      <span ref={ref} className={`inline-flex ${!mask ? "pointer-events-none opacity-30" : ""}`}>
        <DropdownSelector
          icon={mode === "add" ? PlusCircle : MinusCircle}
          label={mode === "add" ? "Add" : "Subtract"}
          labelTextStyle="body-13"
          active={inHand === mode}
          isOpen={menu === mode}
          onToggle={() => setMenu(menu === mode ? null : mode)}
          onClose={() => setMenu(null)}
        />
        <KitMenu isOpen={menu === mode} onClose={() => setMenu(null)} anchorRef={ref} entries={entries(mode)} />
      </span>
    );
  };
  const divider = (
    <div style={{ margin: `0 ${kitSpacing[2]}` }}>
      <KitDivider orientation="vertical" size={20} />
    </div>
  );

  return (
    <div
      ref={barRef}
      data-loupe-ui
      // Drag it by its frame; clicks here stay off the photo.
      onPointerDown={onFrameDown}
      onPointerMove={onFrameMove}
      onPointerUp={endDrag}
      onPointerCancel={endDrag}
      onMouseDown={(e) => e.stopPropagation()}
      onWheel={(e) => e.stopPropagation()}
      style={{
        ...(pos ? { left: pos.x, top: pos.y } : {}),
        gap: kitSpacing[4],
        padding: kitSpacing[4],
        background: kitSurface.elevated,
        border: `${kitStroke[0]} solid ${kitEdge.default}`,
        borderRadius: kitRadius.lg,
        boxShadow: kitShadow.elevated,
      }}
      className={`absolute z-30 flex touch-none select-none items-center ${
        pos ? "" : "bottom-4 left-1/2 -translate-x-1/2"
      } ${dragging ? "cursor-grabbing" : "cursor-grab"} ${
        drawing ? "pointer-events-none opacity-0" : ""
      } transition-opacity duration-150 [body.as-mask-adjusting_&]:pointer-events-none [body.as-mask-adjusting_&]:opacity-0`}
    >
      {/* Grip: the bar can be dragged (by this or its frame). Same pill as the
          Masks card's grip, standing up. */}
      <div aria-hidden className="flex h-6 items-center px-0.5">
        <div className="h-4 w-1 rounded-full bg-white/20" />
      </div>
      {modeBtn("add")}
      {modeBtn("subtract")}
      {divider}
      {/* The mask's own Invert / Show-Hide, same as on its row in the Masks list. */}
      <KitIconButton
        icon={SelectionInverse}
        label={mask?.inverted ? "Un-invert mask" : "Invert mask"}
        active={!!mask?.inverted}
        aria-pressed={!!mask?.inverted}
        disabled={!mask}
        onClick={() => mask && maskActions.updateMask(mask.id, { inverted: !mask.inverted })}
      />
      <KitIconButton
        icon={mask?.hidden ? EyeSlash : Eye}
        label={mask?.hidden ? "Show mask" : "Hide mask"}
        aria-pressed={!!mask?.hidden}
        disabled={!mask}
        onClick={() => mask && maskActions.updateMask(mask.id, { hidden: !mask.hidden })}
      />
      {divider}
      <KitIconButton icon={Check} label="Done" onClick={done} />
      {/* Deletes what's selected: the whole mask if the mask was selected, else
          the selected part (Subject, Brush, a gradient, …). */}
      <KitIconButton
        icon={Trash}
        label={part ? `Delete ${part.label}` : "Delete mask"}
        disabled={!mask}
        onClick={() => {
          if (ui.tool) cancelTool();
          if (!mask) return;
          if (!part) return maskActions.deleteMask(mask.id);
          const rest = mask.components.filter((c) => c.id !== part.id);
          maskActions.deleteComp(mask.id, part.id);
          // Carry on with the mask's first remaining part.
          if (rest.length) maskActions.select(mask.id, rest[0].id);
        }}
      />
    </div>
  );
}

/** A brush / object tool in use — or switched off on its own bar, which then
 *  stays up (tool shown off) for that mask; another mask or tool puts it away. */
function useBrushBarShown(): boolean {
  const { ui } = useMaskStore(true);
  const inUse = objectArmed() || brushArmed();
  // Switched off on its bar: stays up only while that Brush / Object part is
  // still the one selected. Selecting anything else (Subject, another part,
  // the mask itself) puts it away.
  const c = selected().comp;
  const offHere = !ui.tool && partIsOff() && !!c && (c.shape.t === "brush" || c.kind === "object");
  return inUse || offHere;
}

/** Version 2: the floating brush bar from before (Brush + / Eraser, size,
 *  Reset, collapse; drag to any edge) while a brush or object tool is in use. */
export function MaskBrushBarV2() {
  const { ui } = useMaskStore(true);
  const version = useMaskVersion();
  // A brush / object tool picked, or a Brush / Object part selected.
  const shown = useBrushBarShown();
  if (version !== 2 || ui.peoplePicker || ui.landPicker || !shown) return null;
  return <MaskBrushToolbar noTools />;
}

/* ------------------------------------------------------------ tool options */

// Brush / Radial / Range settings. Same SliderRow as everywhere, but local
// (not album history) — these are tool settings, not edits.
// These sliders keep their own value; the floating toolbar changes the same
// settings, so a slider re-mounts (with the new value) when it changed there.
function useOutsideKey(value: number) {
  const own = useRef(value);
  const ver = useRef(0);
  if (Math.abs(value - own.current) > 0.01) {
    own.current = value;
    ver.current++;
  }
  return [ver.current, (v: number) => (own.current = v)] as const;
}

// Two-way switch (Box | Brush, Brush | Eraser): same look in both sections.
function Segmented<T extends string>({
  value,
  options,
  onChange,
}: {
  value: T;
  options: { id: T; label: string; icon: ReactNode; disabled?: boolean }[];
  onChange: (v: T) => void;
}) {
  return (
    <div className="flex gap-0.5 rounded-[4px] bg-white/[0.04] p-0.5">
      {options.map((o) => (
        <button
          key={o.id}
          type="button"
          aria-pressed={value === o.id}
          disabled={o.disabled}
          onClick={() => onChange(o.id)}
          className={`flex h-6 flex-1 items-center justify-center gap-1.5 rounded-[3px] text-[12px] disabled:pointer-events-none disabled:opacity-30 ${
            value === o.id ? "bg-white/10 text-white" : "text-neutral-400 hover:text-neutral-200"
          }`}
        >
          {o.icon}
          {o.label}
        </button>
      ))}
    </div>
  );
}

// Edge is −100…100; a signed slider's position is 0…100 with 0 at 50.
const edgePos = (edge: number) => edge / 2 + 50;
const posEdge = (pos: number) => Math.round((pos - 50) * 2);

// Brush size readout on the toolbar's 1–200 scale (size is a photo-width fraction).
const sizePos = (size: number) => (size / 0.4) * 100;
const setSizePos = (v: number) => maskActions.brush({ size: Math.max(0.004, Math.min(0.4, (v / 100) * 0.4)) });

/** Brush: the same settings as its floating toolbar. */
function BrushOptions() {
  const { ui } = useMaskStore(true);
  const b = ui.brush;
  const [kSize, ownSize] = useOutsideKey(sizePos(b.size));
  const [kFeather, ownFeather] = useOutsideKey(b.feather * 100);
  const [kFlow, ownFlow] = useOutsideKey(b.flow * 100);
  return (
    <SliderHistoryContext.Provider value={null}>
      <Section title="Brush">
        <Segmented
          value={b.erase ? "erase" : "paint"}
          options={[
            { id: "paint", label: "Brush", icon: <PaintBrush size={13} weight="light" /> },
            { id: "erase", label: "Eraser", icon: <Eraser size={13} weight="light" /> },
          ]}
          onChange={(v) => maskActions.brush({ erase: v === "erase" })}
        />
        <SliderRow
          key={`b-size-${kSize}`}
          label="Size"
          signed={false}
          max={200}
          initial={sizePos(b.size)}
          onChange={(v) => {
            ownSize(v);
            setSizePos(v);
          }}
        />
        <SliderRow
          key={`b-feather-${kFeather}`}
          label="Feather"
          signed={false}
          initial={b.feather * 100}
          onChange={(v) => {
            ownFeather(v);
            maskActions.brush({ feather: v / 100 });
          }}
        />
        <SliderRow
          key={`b-flow-${kFlow}`}
          label="Opacity"
          signed={false}
          initial={b.flow * 100}
          onChange={(v) => {
            ownFlow(v);
            maskActions.brush({ flow: Math.max(0.01, v / 100) });
          }}
        />
      </Section>
    </SliderHistoryContext.Provider>
  );
}

/** Select Object: draw a box, or paint over the object. */
function ObjectOptions() {
  const { ui } = useMaskStore(true);
  const [kSize, ownSize] = useOutsideKey(sizePos(ui.brush.size));
  const [kFeather, ownFeather] = useOutsideKey(ui.objectOpts.feather);
  const [kEdge, ownEdge] = useOutsideKey(ui.objectOpts.edge);
  return (
    <SliderHistoryContext.Provider value={null}>
      {/* Box vs Brush is picked on the toolbar's tool pill; here, Add / Subtract. */}
      <Section title={ui.objectMode === "box" ? "Object Box" : "Object Brush"}>
        <Segmented
          value={ui.tool?.mode === "subtract" ? "subtract" : "add"}
          options={[
            { id: "add", label: "Add", icon: <Plus size={13} weight="light" /> },
            {
              id: "subtract",
              label: "Subtract",
              icon: <Minus size={13} weight="light" />,
              disabled: !ui.tool || ui.tool.target === "new",
            },
          ]}
          onChange={(m) => {
            const t = ui.tool;
            if (t && t.mode !== m) void startTool("object", m, t.target);
          }}
        />
        {ui.objectMode === "brush" && (
          <SliderRow
            key={`obj-size-${kSize}`}
            label="Size"
            signed={false}
            max={200}
            initial={sizePos(ui.brush.size)}
            onChange={(v) => {
              ownSize(v);
              setSizePos(v);
            }}
          />
        )}
        <SliderRow
          key={`obj-feather-${kFeather}`}
          label="Feather"
          signed={false}
          initial={ui.objectOpts.feather}
          onChange={(v) => {
            ownFeather(v);
            maskActions.objectOpts({ feather: v });
          }}
        />
        <SliderRow
          key={`obj-edge-${kEdge}`}
          label="Edge"
          initial={edgePos(ui.objectOpts.edge)}
          onChange={(v) => {
            ownEdge(posEdge(v));
            maskActions.objectOpts({ edge: posEdge(v) });
          }}
        />
      </Section>
    </SliderHistoryContext.Provider>
  );
}

/** A selected object: tune its Feather / Edge after it's made. */
function ObjectEdgeOptions({ comp, maskId }: { comp: Component; maskId: string }) {
  const upd = (patch: Partial<Component>) => maskActions.updateComp(maskId, comp.id, (c) => ({ ...c, ...patch }));
  return (
    <SliderHistoryContext.Provider value={null}>
      <Section title={comp.label}>
        <SliderRow
          key={`feather-${comp.id}`}
          label="Feather"
          signed={false}
          initial={comp.feather ?? 0}
          onChange={(v) => upd({ feather: v })}
        />
        <SliderRow
          key={`edge-${comp.id}`}
          label="Edge"
          initial={edgePos(comp.edge ?? 0)}
          onChange={(v) => upd({ edge: posEdge(v) })}
        />
      </Section>
    </SliderHistoryContext.Provider>
  );
}

/** AI masks (Subject, Sky, Background, People, Landscape): Feather + Edge.
 *  Radial Gradient: Feather. Anything else: none. */
const AI_KINDS: readonly ToolKind[] = ["subject", "sky", "background", "people", "landscape"];
function partEdgeKind(c: Component): "ai" | "radial" | null {
  if (c.shape.t === "radial") return "radial";
  return AI_KINDS.includes(c.kind) && c.shape.t === "raster" ? "ai" : null;
}
const RADIAL_FEATHER = 50; // MaskLayer draws new radials with feather 0.5

/* ------------------------------------------- collapsed tool card */

/** Pointer handlers for a box of brush settings: while it's hovered or a
 *  control in it is being dragged, the brush ring stays on the photo. */
const BRUSH_PREVIEW_HANDLERS = {
  onPointerEnter: () => previewBrushCursor(true),
  onPointerLeave: (e: React.PointerEvent) => {
    if (e.buttons) {
      // Still dragging a control: hide once the button goes up.
      const up = () => {
        previewBrushCursor(false);
        window.removeEventListener("pointerup", up);
      };
      window.addEventListener("pointerup", up);
    } else previewBrushCursor(false);
  },
};

function PartEdgeSettings({ maskId, comp }: { maskId: string; comp: Component }) {
  const [open, setOpen] = useState(true);
  const kind = partEdgeKind(comp);
  const upd = (fn: (c: Component) => Component) => maskActions.updateComp(maskId, comp.id, fn);
  const setRadial = (v: number) =>
    upd((c) => (c.shape.t === "radial" ? { ...c, shape: { ...c.shape, feather: v / 100 } } : c));
  const feather = kind === "radial" && comp.shape.t === "radial" ? Math.round(comp.shape.feather * 100) : (comp.feather ?? 0);
  const edge = comp.edge ?? 0;
  const atDefault = kind === "radial" ? feather === RADIAL_FEATHER : feather === 0 && edge === 0;
  const reset = () => (kind === "radial" ? setRadial(RADIAL_FEATHER) : upd((c) => ({ ...c, feather: 0, edge: 0 })));
  return (
    <div data-loupe-ui className="flex flex-col gap-3 text-[#e2e2e2]">
      <div className="group/dockhead relative flex h-6 items-center justify-between">
        <DockGrip />
        <button
          type="button"
          onClick={() => setOpen((v) => !v)}
          className="flex items-center gap-2 text-[12px] font-semibold uppercase tracking-wider text-neutral-200"
        >
          <CaretDown size={12} weight="fill" className={`text-neutral-400 transition-transform ${open ? "" : "-rotate-90"}`} />
          {comp.label}
        </button>
        <IconTooltip label="Reset">
          <button
            type="button"
            disabled={atDefault}
            onClick={reset}
            className="rounded p-0.5 text-neutral-500 enabled:hover:bg-white/5 enabled:hover:text-white disabled:opacity-40"
          >
            <ArrowCounterClockwise size={16} weight="light" />
          </button>
        </IconTooltip>
      </div>
      {open && (
        <div className="flex flex-col gap-3">
          {kind === "radial" ? (
            <BrushSliderRow label="Feather" value={feather} min={0} max={100} initial={RADIAL_FEATHER} onChange={setRadial} />
          ) : (
            <>
              <BrushSliderRow label="Feather" value={feather} min={0} max={100} initial={0} onChange={(v) => upd((c) => ({ ...c, feather: v }))} />
              <BrushSliderRow label="Edge" value={edge} min={-100} max={100} initial={0} centered onChange={(v) => upd((c) => ({ ...c, edge: v }))} />
            </>
          )}
        </div>
      )}
    </div>
  );
}

const SHOW_TOOL_SETTINGS = false;

function ToolOptions({ comp, maskId }: { comp: Component | null; maskId: string | null }) {
  const { ui } = useMaskStore(true);
  const brush = brushArmed();
  if (ui.tool?.kind === "object") return <ObjectOptions />;
  if (comp?.kind === "object" && maskId) return <ObjectEdgeOptions comp={comp} maskId={maskId} />;
  // Brush: here and on its floating toolbar (MaskBrushToolbar), like Object.
  if (brush) return <BrushOptions />;
  if ((comp?.shape.t !== "radial" && comp?.refine === undefined)) return null;
  const upd = (fn: (c: Component) => Component) => comp && maskId && maskActions.updateComp(maskId, comp.id, fn);
  return (
    <SliderHistoryContext.Provider value={null}>
      <Section title={comp ? comp.label : "Tool"}>
        {!brush && comp?.shape.t === "radial" && (
          <SliderRow
            key={`rfeather-${comp.id}`}
            label="Feather"
            signed={false}
            initial={comp.shape.feather * 100}
            onChange={(v) => upd((c) => (c.shape.t === "radial" ? { ...c, shape: { ...c.shape, feather: v / 100 } } : c))}
          />
        )}
        {!brush && comp?.refine !== undefined && (
          <SliderRow
            key={`refine-${comp.id}`}
            label="Refine"
            signed={false}
            initial={comp.refine}
            onChange={(v) => upd((c) => ({ ...c, refine: v }))}
          />
        )}
      </Section>
    </SliderHistoryContext.Provider>
  );
}

/* ------------------------------------------------------------- adjustments */

// The original Masking sliders — White Balance, Light, Presence — stored per
// mask in the album history (scope "<mask id> · <section>").
/** `first`: nothing above it in the panel, so no divider over White Balance. */
/** One of the mask's slider sections (White Balance, Light, Presence). Its
 *  sliders can be put in another order by the grip left of each one. */
function MaskSection({
  mask,
  title,
  first,
}: {
  mask: Mask;
  title: "White Balance" | "Light" | "Presence";
  first: boolean;
}) {
  const scope = maskScope(mask.id, title);
  const saved = useMaskSliderOrder()[title];
  const defs = MASK_SLIDERS.filter((s) => s.section === title);
  // The saved order; sliders it doesn't name keep their default place after it.
  const rank = (label: string) => {
    const i = saved?.indexOf(label) ?? -1;
    return i >= 0 ? i : 100 + defs.findIndex((d) => d.label === label);
  };
  const rows = [...defs].sort((a, c) => rank(a.label) - rank(c.label));
  const move = (label: string, to: number) => {
    const labels = rows.map((r) => r.label).filter((l) => l !== label);
    labels.splice(to, 0, label);
    setMaskSliderOrder(title, labels);
  };
  return (
    <Section title={title} scopes={[scope]} first={first}>
      <SliderScopeContext.Provider value={scope}>
        {rows.map((s) => (
          <ReorderRow key={s.label} label={s.label} onMove={(to) => move(s.label, to)}>
            <SliderRow label={s.label} gradient={s.gradient} initial={s.initial} max={s.max} />
          </ReorderRow>
        ))}
      </SliderScopeContext.Provider>
    </Section>
  );
}

/** A slider with a grip just left of it (on hover) that drags it up or down its section. */
function ReorderRow({ label, onMove, children }: { label: string; onMove: (to: number) => void; children: ReactNode }) {
  const ref = useRef<HTMLDivElement>(null);
  return (
    <div ref={ref} data-reorder-row className="group/row relative">
      <div
        aria-label={`Move ${label}`}
        title="Drag to reorder"
        onPointerDown={(e) => beginRowDrag(e, ref.current, onMove)}
        className="absolute -left-3 top-1/2 flex h-5 w-3 -translate-y-1/2 cursor-grab touch-none items-center justify-center text-neutral-500 opacity-0 transition-opacity hover:text-white group-hover/row:opacity-100"
      >
        <DotsSixVertical size={12} weight="bold" />
      </div>
      {children}
    </div>
  );
}

/* ------------------------------------------------------------ floating menu */

type MenuItem = {
  label: string;
  onClick: () => void;
  icon?: ReactNode;
  heading?: boolean;
  /** Shown greyed out with `note` (e.g. "Finding…") and can't be picked. */
  disabled?: boolean;
  note?: string;
  /** Looks like a normal entry; picking it shows this note (greyed out) instead. */
  missing?: string;
  /** Opens a second menu beside this entry (hover or click), e.g. "Intersect Mask With". */
  submenu?: MenuItem[];
};

/** Sky isn't in every photo: "found", still being looked for, or "none". */
function skyState(): "found" | "pending" | "none" {
  if (aiPending().land) return "pending";
  return landOf().some((x) => x.key === "sky") ? "found" : "none";
}
const SKY_NOTE = { pending: "Finding…", none: "No sky found" } as const;
/** A tools menu's entry for this kind (Sky greyed out when there's none). */
function toolItem(k: ToolKind, pick: () => void): MenuItem {
  const sky = k === "sky" ? skyState() : "found";
  if (sky === "found") return { label: TOOL_LABEL[k], icon: ICON[k], onClick: pick };
  if (sky === "pending")
    return { label: TOOL_LABEL[k], icon: ICON[k], onClick: () => undefined, disabled: true, note: SKY_NOTE.pending };
  return { label: TOOL_LABEL[k], icon: ICON[k], onClick: () => undefined, missing: SKY_NOTE.none };
}

function FloatingMenu({
  at,
  items,
  onClose,
  toggle,
  above = false,
}: {
  at: { x: number; y: number };
  /** Opens upward: `at.y` is the menu's bottom edge (for a bar at the bottom). */
  above?: boolean;
  items: MenuItem[];
  onClose: () => void;
  /** The button that toggles this menu: a press on it is left to its own click. */
  toggle?: React.RefObject<HTMLElement | null>;
}) {
  // Entries picked that aren't available (e.g. Sky with none): they show their note.
  const [tried, setTried] = useState<string[]>([]);
  // The entry whose submenu is open.
  const [sub, setSub] = useState<string | null>(null);
  // Submenus open to the right, or to the left near the window's right edge.
  const subLeft = at.x + 2 * 220 > window.innerWidth;
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const close = (e: PointerEvent) => {
      const t = e.target as Node;
      if (ref.current?.contains(t) || toggle?.current?.contains(t)) return;
      onClose();
    };
    const esc = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    // Capture phase: the floating Masks card stops pointerdown from bubbling
    // (to keep it off the photo), so a bubbling listener would never hear a
    // press inside it and menus would pile up.
    window.addEventListener("pointerdown", close, true);
    window.addEventListener("keydown", esc);
    return () => {
      window.removeEventListener("pointerdown", close, true);
      window.removeEventListener("keydown", esc);
    };
  }, [onClose]);
  // Rendered at the top of the page: a menu opened from a card or bar on the
  // photo would otherwise be trapped under other floating pieces (e.g. the
  // Version pill), whatever its own z-index.
  return createPortal(
    <div
      ref={ref}
      className="fixed z-[200] flex min-w-[160px] flex-col rounded-md border border-white/10 bg-[#1f1f1f] py-1 shadow-xl"
      style={above ? { left: at.x, bottom: window.innerHeight - at.y } : { left: at.x, top: at.y }}
    >
      {items.map((it, i) =>
        it.heading ? (
          <div
            key={`h-${it.label}`}
            className={`px-3 pb-1 pt-1.5 text-[11px] text-neutral-500 ${i > 0 ? "mt-1 border-t border-white/10" : ""}`}
          >
            {it.label}
          </div>
        ) : (
        (() => {
          const off = it.disabled || tried.includes(it.label);
          const note = it.note ?? (tried.includes(it.label) ? it.missing : undefined);
          if (it.submenu)
            return (
              <div key={it.label} className="relative" onMouseEnter={() => setSub(it.label)}>
                <button
                  type="button"
                  onClick={() => setSub((v) => (v === it.label ? null : it.label))}
                  className={`flex w-full items-center gap-2 px-3 py-1.5 text-left text-[12px] text-neutral-200 ${
                    sub === it.label ? "bg-white/[0.07]" : "hover:bg-white/[0.07]"
                  }`}
                >
                  {it.icon && <span className="text-neutral-400">{it.icon}</span>}
                  {it.label}
                  <CaretRight size={10} weight="bold" className="ml-auto pl-0 text-neutral-500" />
                </button>
                {sub === it.label && (
                  <div
                    className={`absolute top-[-5px] z-10 flex min-w-[180px] flex-col rounded-md border border-white/10 bg-[#1f1f1f] py-1 shadow-xl ${
                      subLeft ? "right-full mr-1" : "left-full ml-1"
                    }`}
                  >
                    {it.submenu.map((x) => (
                      <button
                        key={x.label}
                        type="button"
                        disabled={x.disabled}
                        onClick={() => {
                          onClose();
                          x.onClick();
                        }}
                        className={`flex items-center gap-2 px-3 py-1.5 text-left text-[12px] ${
                          x.disabled ? "cursor-default text-neutral-500" : "text-neutral-200 hover:bg-white/[0.07]"
                        }`}
                      >
                        {x.icon && <span className={x.disabled ? "text-neutral-600" : "text-neutral-400"}>{x.icon}</span>}
                        {x.label}
                        {x.note && <span className="ml-auto pl-4 text-[11px] text-neutral-500">{x.note}</span>}
                      </button>
                    ))}
                  </div>
                )}
              </div>
            );
          return (
            <button
              key={it.label}
              type="button"
              disabled={off}
              onMouseEnter={() => setSub(null)}
              onClick={() => {
                // Not available: say so here, keep the menu open.
                if (it.missing) return setTried((t) => [...t, it.label]);
                onClose();
                it.onClick();
              }}
              className={`flex items-center gap-2 px-3 py-1.5 text-left text-[12px] ${
                off ? "cursor-default text-neutral-500" : "text-neutral-200 hover:bg-white/[0.07]"
              }`}
            >
              {it.icon && <span className={off ? "text-neutral-600" : "text-neutral-400"}>{it.icon}</span>}
              {it.label}
              {note && <span className="ml-auto pl-4 text-[11px] text-neutral-500">{note}</span>}
            </button>
          );
        })()
        ),
      )}
    </div>,
    document.body,
  );
}
