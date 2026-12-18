import { createContext, forwardRef, Fragment, useContext, useEffect, useLayoutEffect, useRef, useState, type CSSProperties, type ReactNode } from "react";
import { createPortal } from "react-dom";
import {
  Cloud,
  CircleHalf,
  CaretDown,
  CaretLeft,
  CaretRight,
  CaretUp,
  MagicWand,
  Sparkle,
  Copy,
  ArrowCounterClockwise,
  Circle,
  SlidersHorizontal,
  BoundingBox,
  ScribbleLoop,
  PencilSimple,
  DotsThree,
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
  masksOf,
  maskUrl,
  maskFocused,
  nextName,
  objectArmed,
  peopleOf,
  selected,
  startTool,
  TOOL_LABEL,
  useMaskStore,
  type Component,
  type Mask,
  type Mode,
  type Shape,
  type ToolKind,
  pinOf,
  getUi,
} from "./mask-store";
import { MaskBrushToolbar, maskImageStyle, TOOL_HINT, useMaskBrush } from "./MaskLayer";
import { regionComponents, clearDockToast, dockToast, duplicateMaskNamed, removePartWithUndo, maskBounds, maskTitle, removeMaskWithUndo, setDockHover, toggleMaskHidden, toggleMaskInverted, useDockToast } from "./region-pick";
import {
  DOCK_SPACE,
  MASK_VERSIONS,
  getMaskPick,
  openMaskChooser,
  setMaskListLayout,
  setMaskVersion,
  useMaskApple,
  useMaskChooserOpen,
  useMaskListLayout,
  useMaskLook,
  useMaskPick,
  useMaskVersion,
  useMaskVersionId,
} from "./mask-version";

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

export function MaskingPanel() {
  const { ui, masks } = useMaskStore();
  const sel = selected();
  const pendingNew = !!ui.tool && ui.tool.target === "new" && !ui.peoplePicker && !ui.landPicker;
  // People / Landscape picking takes over the panel: the list, overlay toggle
  // and sliders step aside instead of being pushed down under it.
  const picking = ui.peoplePicker || ui.landPicker;
  // Version 2: the Masks list sits in this panel (no Add / Subtract here; the
  // canvas bar has them) and there's no brush section.
  const v2 = useMaskVersion() === 2;
  const look = useMaskLook();
  const v6 = useMaskVersionId() === 6;
  const apple = useMaskApple();
  const listShown = !picking && (masks.length > 0 || pendingNew);
  // Versions 1 / 3: the list floats unless it's been docked here (its header's
  // dock button, as in Lightroom). Version 2 always has it here.
  const listLayout = useMaskListLayout();
  // (Versions 4–6 have their own card, which doesn't dock.)
  const inPanel = v2 || (!look && listLayout.docked);
  // Otherwise, once there are masks, the Masks list floats over the photo
  // (MaskListFloat); the panel keeps the tiles / pickers and the sliders.
  const floating = listShown && !inPanel;
  // Brush and Object Box / Object Brush controls float on the photo
  // (MaskObjectBar), not in the panel.
  const toolTitle = null as string | null;

  return (
    <div className="flex flex-col gap-3">
      {listShown && inPanel && <MaskListFloat docked />}
      {!listShown && (
        <section className="flex flex-col gap-3">
          <div className="flex h-6 items-center justify-between">
            <span className="text-[12px] font-semibold uppercase tracking-wider text-neutral-300">
              {look ? "Masks" : "Create Masks"}
            </span>
          </div>
          {masks.length === 0 && !ui.tool && !picking &&
            (apple ? (
              <p className="text-[12px] leading-[18px] text-neutral-400">
                Start a mask with New, under the photo.
              </p>
            ) : v6 ? (
              <MaskTilesV6 />
            ) : look ? (
              <MaskTilesV4 onPicked={() => undefined} />
            ) : (
              // Versions 1–3: main's own Create Masks panel.
              <MaskTiles onPicked={() => undefined} />
            ))}
          {/* (Version 5 picks on the bar under the photo.) */}
          {ui.peoplePicker && !apple && <PeoplePicker />}
          {ui.landPicker && !apple && <LandscapePicker />}
        </section>
      )}

      {/* Version 5: one header while there are masks, with the overlay — a way
          of viewing all of them — on its right, not in the dock among the masks. */}
      {apple && listShown && (
        <div className="flex h-6 items-center justify-between">
          <span className="text-[12px] font-semibold uppercase tracking-wider text-neutral-300">Masks</span>
          <OverlayToggle />
        </div>
      )}

      {/* Version 5: masks but none picked — say where they are. */}
      {apple && listShown && !sel.mask && !ui.tool && (
        <section className="flex flex-col gap-1.5">
          <p className="text-[12px] leading-[18px] text-neutral-400">
            Pick a mask in the bar under the photo to adjust it, or press New to make another.
          </p>
        </section>
      )}

      {/* Brush / Object tools: the toolbar that used to float on the photo,
          laid out in the panel (the Masks list floats there instead). */}
      {/* Only while that tool is in use (picked from Add / Subtract, or a brush
          part being edited): its own Add / Subtract, Reset and settings. */}
      {/* (Version 5: these live on the dock under the photo instead.) */}
      {!picking && toolTitle && !v2 && !apple && (
        <section className={`flex flex-col gap-3 ${floating ? "" : "border-t border-white/5 pt-3"}`}>
          <MaskBrushToolbar docked title={toolTitle} />
        </section>
      )}

      {/* Tool settings section (Brush, Object, Radial, …) — hidden for now; the
          brush section above has them. */}
      {SHOW_TOOL_SETTINGS && !picking && <ToolOptions comp={sel.comp} maskId={sel.mask?.id ?? null} />}

      {/* Version 5: the selected mask's parts (the dock shows masks, not their parts). */}
      {apple && sel.mask && !pendingNew && !picking && <MaskPartsV5 mask={sel.mask} />}

      {/* While a new mask is pending, the old one's sliders would edit the wrong mask. */}
      {sel.mask && !pendingNew && !picking && (
        <AdjustingArea>
          <MaskSliders
            key={sel.mask.id}
            mask={sel.mask}
            // Nothing above it when the list floats and no brush / object section shows.
            first={floating && !(toolTitle && !v2 && !apple) && !SHOW_TOOL_SETTINGS}
          />
        </AdjustingArea>
      )}
    </div>
  );
}

/** Version 5: show / hide the colour overlay on every mask (O; ⇧O changes its look). */
function OverlayToggle() {
  const { ui } = useMaskStore();
  const on = ui.overlay.show;
  return (
    <IconTooltip label={`${on ? "Hide" : "Show"} the colour overlay  ·  O  (⇧O changes its look)`}>
      <button
        type="button"
        aria-pressed={on}
        aria-label="Overlay"
        onClick={() => maskActions.overlay({ show: !on })}
        className={`flex h-6 items-center gap-1.5 rounded-sm border px-2 text-[11px] transition-colors ${
          on ? "border-[#5e5e5e] bg-white/10 text-white" : "border-transparent text-neutral-400 hover:bg-white/5 hover:text-white"
        }`}
      >
        <SelectionForeground size={14} weight={on ? "regular" : "light"} />
        Overlay
      </button>
    </IconTooltip>
  );
}

const FLOAT_MARGIN = 12;
// Whether the Masks list is folded to its header (all versions); kept while
// Masking is open and across photos, this session.
let listCollapsed = false;
// Version 6: the card as a thin strip of thumbnails only (this session).
let listCompact = false;
// The floating Masks card's last position (px from the canvas's top-left);
// null = its starting place, top right.
let floatPos: { x: number; y: number } | null = null;

/** Prototype version chooser: a blocking overlay over the photo canvas each
 *  time Masking opens, and again from the "Version N" button on the canvas.
 *  The photo can't be used until a version is picked (the panels stay
 *  usable); the current version is highlighted. */
export function MaskVersionSelector() {
  const version = useMaskVersionId();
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
      <div className="flex w-[1000px] max-w-[calc(100%-24px)] flex-col gap-4 rounded-lg border border-white/[0.08] bg-[#1a1a1a] p-5 shadow-2xl shadow-black/50">
        <span className="text-[12px] font-semibold uppercase tracking-wider text-neutral-300">
          Choose masking version
        </span>
        <div className="grid grid-cols-6 gap-2">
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

/** Lights up where a dragged Masks card would land (the side panel or the photo). */
function markDropTarget(el: HTMLElement | null, on: boolean) {
  if (el) el.style.boxShadow = on ? "inset 0 0 0 2px rgba(59,130,246,0.9)" : "";
}
const isOver = (el: Element | null, x: number, y: number) => {
  const r = el?.getBoundingClientRect();
  return !!r && x >= r.left && x <= r.right && y >= r.top && y <= r.bottom;
};

/** The Masks card: main's (Versions 1–3: dock in the panel, collapse, multi-
 *  delete) or the newer look's (Versions 4–6: photo thumbnails, part rows). */
export function MaskListFloat(props: { docked?: boolean } = {}) {
  return useMaskLook() ? <MaskListFloatLook {...props} /> : <MaskListFloatMain {...props} />;
}

/** The Masks list (rows, Add / Subtract / Intersect, Show Overlay) as a
 *  floating card over the photo, top right of the canvas. Shown while the
 *  Masking tool is open and there is at least one mask (or one being made).
 *  As in Lightroom: drag it by its grip onto the side panel to dock it there
 *  (above the sliders), and drag it back out onto the photo to float it; the
 *  arrow in its header collapses it to a narrow, thumbnails-only strip. */
function MaskListFloatMain({ docked = false }: { docked?: boolean } = {}) {
  const { ui, masks } = useMaskStore();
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
  const [pos, setPosState] = useState(floatPos);
  const [dragging, setDragging] = useState(false);
  // Docked: the drag shows a small "Masks" ghost under the pointer.
  const [ghost, setGhost] = useState<{ x: number; y: number } | null>(null);
  const drag = useRef<{ dx: number; dy: number; sx: number; sy: number; start: typeof floatPos; target: HTMLElement | null } | null>(null);
  const setPos = (p: { x: number; y: number } | null) => {
    floatPos = p;
    setPosState(p);
  };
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
    if (docked || !card || !box || !floatPos) return;
    const left =
      leftEdge.current ?? (rightEdge.current ?? floatPos.x + card.offsetWidth) - card.offsetWidth;
    rightEdge.current = null;
    leftEdge.current = null;
    const maxX = Math.max(FLOAT_MARGIN, box.clientWidth - card.offsetWidth - FLOAT_MARGIN);
    const maxY = Math.max(FLOAT_MARGIN, box.clientHeight - card.offsetHeight - FLOAT_MARGIN);
    const x = Math.min(Math.max(FLOAT_MARGIN, left), maxX);
    const y = Math.min(Math.max(FLOAT_MARGIN, floatPos.y), maxY);
    if (x !== floatPos.x || y !== floatPos.y) setPos({ x, y });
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
  if (!docked && (version === 2 || layout.docked)) return null;

  const panelEl = () => document.querySelector<HTMLElement>("[data-rail-panel]");
  const canvasEl = () => document.querySelector<HTMLElement>("[data-loupe-canvas]");
  const onHandleDown = (e: React.PointerEvent) => {
    const card = cardRef.current;
    // Buttons and the Show Overlay checkbox keep their own clicks.
    if (e.button !== 0 || !card || (e.target as HTMLElement).closest("button, label, input")) return;
    if (docked && !movable) return;
    e.currentTarget.setPointerCapture(e.pointerId);
    drag.current = {
      dx: e.clientX - card.offsetLeft,
      dy: e.clientY - card.offsetTop,
      sx: e.clientX,
      sy: e.clientY,
      start: floatPos,
      target: null,
    };
    setDragging(true);
  };
  const onHandleMove = (e: React.PointerEvent) => {
    const d = drag.current;
    const card = cardRef.current;
    if (!d || !card) return;
    // Where it would land: the panel (floating card) or the photo (docked list).
    const over = docked ? canvasEl() : panelEl();
    const hit = movable && isOver(over, e.clientX, e.clientY) ? over : null;
    if (hit !== d.target) {
      markDropTarget(d.target, false);
      markDropTarget(hit, true);
      d.target = hit;
    }
    if (docked) {
      if (Math.hypot(e.clientX - d.sx, e.clientY - d.sy) > 4) setGhost({ x: e.clientX, y: e.clientY });
      return;
    }
    const box = card.parentElement;
    if (!box) return;
    // Keep the whole card inside the canvas.
    const maxX = box.clientWidth - card.offsetWidth - FLOAT_MARGIN;
    const maxY = box.clientHeight - card.offsetHeight - FLOAT_MARGIN;
    setPos({
      x: Math.min(Math.max(FLOAT_MARGIN, e.clientX - d.dx), Math.max(FLOAT_MARGIN, maxX)),
      y: Math.min(Math.max(FLOAT_MARGIN, e.clientY - d.dy), Math.max(FLOAT_MARGIN, maxY)),
    });
  };
  const endDrag = (e: React.PointerEvent) => {
    const d = drag.current;
    drag.current = null;
    setDragging(false);
    setGhost(null);
    if (!d) return;
    markDropTarget(d.target, false);
    if (!d.target || e.type === "pointercancel") return;
    if (docked) {
      // Dropped on the photo: float there, its grip under the pointer.
      const r = d.target.getBoundingClientRect();
      const x = Math.min(Math.max(FLOAT_MARGIN, e.clientX - r.left - 132), Math.max(FLOAT_MARGIN, r.width - 264 - FLOAT_MARGIN));
      const y = Math.min(Math.max(FLOAT_MARGIN, e.clientY - r.top - 12), Math.max(FLOAT_MARGIN, r.height - 120));
      setPos({ x, y });
      setMaskListLayout({ docked: false });
    } else {
      // Dropped on the side panel: dock it; floating again starts where it was picked up.
      setPos(d.start);
      setMaskListLayout({ docked: true, collapsed: false });
    }
  };
  const handle = {
    onPointerDown: onHandleDown,
    onPointerMove: onHandleMove,
    onPointerUp: endDrag,
    onPointerCancel: endDrag,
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
  // The grip at the top: what you drag it by (floating, or docked out of the panel).
  const grip = movable && (
    // Tight: the grip sits in the card's top padding, close to the header.
    <div
      {...handle}
      className={`-mb-1.5 flex h-1.5 touch-none select-none justify-center ${dragging ? "cursor-grabbing" : "cursor-grab"}`}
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

  const floatBox = (w: string, px = "px-3") =>
    // Above the Version pill (z-30), so the notch is never hidden behind it.
    `absolute z-[31] flex max-h-[calc(100%-24px)] ${w} flex-col gap-2 rounded-lg rounded-tl-none border border-white/[0.08] bg-[#1a1a1a] ${px} pb-3 pt-1 shadow-2xl shadow-black/50`;
  const stopPhoto = docked
    ? {}
    : {
        // Clicks and scrolls here stay off the photo (no painting / panning / zooming).
        onPointerDown: (e: React.PointerEvent) => e.stopPropagation(),
        onMouseDown: (e: React.MouseEvent) => e.stopPropagation(),
        onWheel: (e: React.WheelEvent) => e.stopPropagation(),
        // The photo's own wheel handler leaves it alone (see LoupeImage).
        "data-own-wheel": true,
      };
  const placed = pos ? { left: pos.x, top: pos.y } : { right: FLOAT_MARGIN, top: FLOAT_MARGIN };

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
          {...(docked ? {} : handle)}
          className={`flex h-6 items-center justify-between ${
            docked ? "" : `touch-none select-none ${dragging ? "cursor-grabbing" : "cursor-grab"}`
          }`}
        >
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

      {/* Docked: what's dragged out of the panel, under the pointer. */}
      {ghost &&
        createPortal(
          <div
            className="pointer-events-none fixed z-[1000] rounded-lg border border-white/[0.08] bg-[#1a1a1a] px-3 py-2 text-[12px] font-semibold uppercase tracking-wider text-neutral-300 shadow-2xl shadow-black/50"
            style={{ left: ghost.x + 8, top: ghost.y + 8 }}
          >
            Masks
          </div>,
          document.body,
        )}
    </div>
  );
}

/** The Masks list (rows, Add / Subtract / Intersect, Show Overlay) as a
 *  floating card over the photo, top right of the canvas. Shown while the
 *  Masking tool is open and there is at least one mask (or one being made). */
function MaskListFloatLook({ docked = false }: { docked?: boolean } = {}) {
  const { ui, masks } = useMaskStore();
  const version = useMaskVersion();
  const look = useMaskLook();
  // Version 5: the masks live in the dock under the photo instead.
  const apple = useMaskApple();
  const [addMenu, setAddMenu] = useState<{ x: number; y: number } | null>(null);
  const [collapsed, setCollapsedState] = useState(listCollapsed);
  const setCollapsed = (v: boolean) => {
    listCollapsed = v;
    setCollapsedState(v);
  };
  const [compact, setCompactState] = useState(listCompact);
  const setCompact = (v: boolean) => {
    listCompact = v;
    setCompactState(v);
  };
  const [moreMenu, setMoreMenu] = useState<{ x: number; y: number } | null>(null);
  const moreBtn = useRef<HTMLButtonElement>(null);
  const ai = aiMasksOf();
  // A tool picked for a new mask shows its row right away (Lightroom), before
  // anything is painted / dragged / detected. Pickers show their own UI.
  const pendingNew = !!ui.tool && ui.tool.target === "new" && !ui.peoplePicker && !ui.landPicker;
  const picking = ui.peoplePicker || ui.landPicker;
  // Movable: drag it by the Masks header, anywhere inside the canvas. Starts
  // top right; reopens where it was left (this session).
  const cardRef = useRef<HTMLDivElement>(null);
  // Version 6: the same card, finished more tightly (see MaskRowLook, ComponentRowV4).
  const pro = useMaskVersionId() === 6;
  const addBtn = useRef<HTMLButtonElement>(null);
  const [pos, setPosState] = useState(floatPos);
  const [dragging, setDragging] = useState(false);
  const drag = useRef<{ dx: number; dy: number } | null>(null);
  const setPos = (p: { x: number; y: number }) => {
    floatPos = p;
    setPosState(p);
  };
  if (picking || (masks.length === 0 && !pendingNew) || (apple && !docked)) return null;
  // Version 6: "•••" — how the card shows (a list, or thumbnails only) and the overlay.
  const tick = (on: boolean) => (on ? <Check size={14} weight="bold" /> : <span className="inline-block w-[14px]" />);
  const moreButton = (
    <IconTooltip label="View options">
      <button
        ref={moreBtn}
        type="button"
        aria-label="View options"
        onClick={(e) => {
          const r = e.currentTarget.getBoundingClientRect();
          setMoreMenu(moreMenu ? null : compact ? { x: r.right + 8, y: r.top - 8 } : { x: r.right - 200, y: r.bottom + 4 });
        }}
        className={`flex h-[22px] w-[22px] shrink-0 items-center justify-center rounded-[5px] transition-colors hover:bg-white/5 hover:text-white ${
          moreMenu ? "bg-white/[0.08] text-white" : "text-neutral-400"
        }`}
      >
        <DotsThree size={16} weight="bold" />
      </button>
    </IconTooltip>
  );
  // Floating in Versions 1 and 3; Version 2 shows it docked in the side panel.
  if (!docked && version === 2) return null;

  const onHandleDown = (e: React.PointerEvent) => {
    const card = cardRef.current;
    // Buttons and the Show Overlay checkbox keep their own clicks.
    if (e.button !== 0 || !card || (e.target as HTMLElement).closest("button, label, input")) return;
    e.currentTarget.setPointerCapture(e.pointerId);
    drag.current = { dx: e.clientX - card.offsetLeft, dy: e.clientY - card.offsetTop };
    setDragging(true);
  };
  const onHandleMove = (e: React.PointerEvent) => {
    const d = drag.current;
    const card = cardRef.current;
    const box = card?.parentElement;
    if (!d || !card || !box) return;
    // Keep the whole card inside the canvas.
    const maxX = box.clientWidth - card.offsetWidth - FLOAT_MARGIN;
    const maxY = box.clientHeight - card.offsetHeight - FLOAT_MARGIN;
    setPos({
      x: Math.min(Math.max(FLOAT_MARGIN, e.clientX - d.dx), Math.max(FLOAT_MARGIN, maxX)),
      y: Math.min(Math.max(FLOAT_MARGIN, e.clientY - d.dy), Math.max(FLOAT_MARGIN, maxY)),
    });
  };
  const endDrag = () => {
    drag.current = null;
    setDragging(false);
  };

  return (
    <div
      ref={cardRef}
      // Clicks and scrolls here stay off the photo (no painting / panning / zooming).
      onPointerDown={docked ? undefined : (e) => e.stopPropagation()}
      onMouseDown={docked ? undefined : (e) => e.stopPropagation()}
      onWheel={docked ? undefined : (e) => e.stopPropagation()}
      // Version 4 starts top left (the photo's own controls are top right).
      style={docked ? undefined : pos ? { left: pos.x, top: pos.y } : look ? { left: FLOAT_MARGIN, top: FLOAT_MARGIN } : { right: FLOAT_MARGIN, top: FLOAT_MARGIN }}
      className={
        docked
          ? "flex flex-col gap-3"
          : pro
            ? // Version 6: the list scrolls inside, so the fold tab can hang off the
              // card's bottom edge; folded, the card is just its header.
              compact
              ? "absolute z-30 flex max-h-[calc(100%-40px)] w-[60px] flex-col items-center gap-2 rounded-[8px] border border-[#303030] bg-[#1c1c1c] px-2 pb-2 pt-1 text-[#e2e2e2] shadow-2xl shadow-black/50"
              : `absolute z-30 flex max-h-[calc(100%-40px)] w-[288px] flex-col gap-2 rounded-[8px] border border-[#303030] bg-[#1c1c1c] px-4 pt-3 text-[#e2e2e2] shadow-2xl shadow-black/50 ${
                  collapsed ? "pb-3" : "pb-4"
                }`
          : look
            ? "absolute z-30 flex max-h-[calc(100%-24px)] w-[288px] flex-col gap-2 overflow-y-auto rounded border border-[#303030] bg-[#1c1c1c] px-3 pb-3 pt-2 text-[#e2e2e2] shadow-xl"
            : "absolute z-30 flex max-h-[calc(100%-24px)] w-[264px] flex-col gap-3 overflow-y-auto rounded-lg border border-white/[0.08] bg-[#1a1a1a] p-3 shadow-2xl shadow-black/50"
      }
    >
      {pro && compact ? (
        // Version 6, thumbnails only: a grip to move it, New, the masks as
        // small squares (hover for the name), and the view menu.
        <>
          <div
            onPointerDown={onHandleDown}
            onPointerMove={onHandleMove}
            onPointerUp={endDrag}
            onPointerCancel={endDrag}
            className={`flex h-3 w-full touch-none select-none items-center justify-center ${dragging ? "cursor-grabbing" : "cursor-grab"}`}
          >
            <span className="h-[3px] w-5 rounded-full bg-white/15" />
          </div>
          <IconTooltip label="New mask">
            <button
              ref={addBtn}
              type="button"
              aria-label="New mask"
              onClick={(e) => {
                const r = e.currentTarget.getBoundingClientRect();
                setAddMenu(addMenu ? null : { x: r.right + 8, y: r.top });
              }}
              className={`flex h-[22px] w-[22px] shrink-0 items-center justify-center rounded-[5px] text-[#1c1c1c] transition-colors ${
                addMenu ? "bg-white/75" : "bg-[#e2e2e2] hover:bg-white"
              }`}
            >
              <Plus size={14} weight="bold" />
            </button>
          </IconTooltip>
          <span className="h-px w-6 shrink-0 bg-white/10" />
          <div className="-mx-2 flex min-h-0 flex-col items-center gap-1.5 overflow-y-auto px-2 py-0.5">
            {masks.map((m) => {
              const on = !pendingNew && ui.selMask === m.id;
              const name = maskTitle(m, masks);
              return (
                <Fragment key={m.id}>
                <IconTooltip label={m.hidden ? `${name} (hidden)` : name}>
                  <button
                    type="button"
                    aria-label={name}
                    aria-pressed={on}
                    onClick={() => maskActions.select(m.id, m.components[0]?.id ?? null, "mask")}
                    onMouseEnter={() => setDockHover(m.id)}
                    onMouseLeave={() => setDockHover(null)}
                    className={`relative shrink-0 overflow-hidden rounded-[5px] transition-shadow ${
                      on ? "shadow-[0_0_0_1px_#1c1c1c,0_0_0_2px_rgba(255,255,255,0.85)]" : "ring-1 ring-inset ring-white/10 hover:ring-white/40"
                    } ${m.hidden ? "opacity-40" : ""}`}
                  >
                    <DockTile mask={m} size={40} />
                  </button>
                </IconTooltip>
                {/* The selected mask: Add / Subtract right under its picture. */}
                {on && (
                  <div className="-mt-0.5 mb-0.5 flex shrink-0 divide-x divide-[#303030] overflow-hidden rounded-[5px] border border-[#303030]">
                    {(["add", "subtract"] as const).map((md) => (
                      <AddButtonLook
                        key={md}
                        mode={md}
                        maskId={m.id}
                        on={ui.tool?.target === m.id && ui.tool.mode === md}
                        compact={name}
                      />
                    ))}
                  </div>
                )}
                </Fragment>
              );
            })}
          </div>
          <span className="h-px w-6 shrink-0 bg-white/10" />
          {moreButton}
          {addMenu && <FloatingMenu at={addMenu} toggle={addBtn} onClose={() => setAddMenu(null)} items={newMaskItems(ai)} />}
        </>
      ) : (
      <section className={pro ? "flex min-h-0 flex-col gap-3" : "flex flex-col gap-3"}>
        <div
          onPointerDown={docked ? undefined : onHandleDown}
          onPointerMove={docked ? undefined : onHandleMove}
          onPointerUp={docked ? undefined : endDrag}
          onPointerCancel={docked ? undefined : endDrag}
          // Version 6: 16px in from the sides, 12px down; the buttons sit 12px
          // from the top and the right.
          className={`flex ${pro ? "h-[22px]" : look ? "h-8" : "h-6"} items-center justify-between ${
            docked ? "" : `touch-none select-none ${dragging ? "cursor-grabbing" : "cursor-grab"}`
          }`}
        >
          {/* Folds the list to this header; the header's own buttons stay. */}
          <button
            type="button"
            aria-expanded={!collapsed}
            onClick={() => setCollapsed(!collapsed)}
            className={`${pro ? "" : "-ml-0.5"} flex items-center gap-1.5 text-[12px] font-semibold uppercase tracking-wider text-neutral-300 hover:text-white`}
          >
            {/* Version 6: the fold arrow is a tab centred at the card's bottom. */}
            {!pro && (
              <CaretDown
                size={10}
                weight="bold"
                className={`text-neutral-500 transition-transform ${collapsed ? "-rotate-90" : ""}`}
              />
            )}
            Masks
            {(look || collapsed) && masks.length > 0 &&
              (pro ? (
                <span className="ml-0.5 rounded-full bg-white/[0.08] px-1.5 py-px text-[10px] font-medium normal-case tracking-normal text-neutral-400">
                  {masks.length}
                </span>
              ) : (
                <span className="font-normal normal-case tracking-normal text-neutral-500">{masks.length}</span>
              ))}
          </button>
          {masks.length > 0 && (
            <div className={`flex items-center ${pro ? "-mr-1 gap-1" : look ? "gap-1.5" : "gap-3"}`}>
            {/* Show Overlay: an icon toggle in the header, beside Add (O). */}
            <IconTooltip label={ui.overlay.show ? "Hide the colour overlay  ·  O" : "Show the colour overlay  ·  O"}>
              <button
                type="button"
                aria-pressed={ui.overlay.show}
                onClick={() => maskActions.overlay({ show: !ui.overlay.show })}
                className={
                  pro
                    ? // A quiet view toggle: just the icon, bright when the overlay is on.
                      `flex h-[22px] w-[22px] items-center justify-center rounded-[5px] transition-colors hover:bg-white/5 ${
                        ui.overlay.show ? "text-white" : "text-neutral-500 hover:text-white"
                      }`
                    : look
                    ? `flex h-7 w-7 items-center justify-center rounded-sm border transition-colors ${
                        ui.overlay.show ? "border-[#5e5e5e] bg-white/10 text-white" : "border-transparent text-neutral-400 hover:bg-white/5 hover:text-white"
                      }`
                    : `rounded p-0.5 hover:bg-white/5 hover:text-white ${ui.overlay.show ? "bg-white/[0.08] text-white" : "text-neutral-400"}`
                }
              >
                {/* Version 6: the overlay's own icon (a tinted selection), not the
                    eye — the eye on a mask row means show / hide that mask. */}
                {pro ? (
                  <SelectionForeground size={16} weight={ui.overlay.show ? "regular" : "light"} />
                ) : ui.overlay.show ? (
                  <Eye size={16} weight="light" />
                ) : (
                  <EyeSlash size={16} weight="light" />
                )}
              </button>
            </IconTooltip>
            <IconTooltip label={pro ? "New mask" : "Add mask"}>
              <button
                ref={addBtn}
                type="button"
                aria-label="New mask"
                onClick={(e) => {
                  const r = e.currentTarget.getBoundingClientRect();
                  setAddMenu(addMenu ? null : { x: r.right - 180, y: r.bottom + 4 });
                }}
                className={
                  pro
                    ? // Version 6: just the plus, still filled — the card's main action.
                      `flex h-[22px] w-[22px] items-center justify-center rounded-[5px] text-[#1c1c1c] transition-colors ${
                        addMenu ? "bg-white/75" : "bg-[#e2e2e2] hover:bg-white"
                      }`
                    : look
                    ? // Version 4: the panel's main action, a filled button with its name.
                      `flex h-7 items-center gap-1 rounded-sm pl-2 pr-2.5 text-[12px] font-medium text-[#1c1c1c] transition-colors ${
                        addMenu ? "bg-white/75" : "bg-[#e2e2e2] hover:bg-white"
                      }`
                    : `rounded p-0.5 hover:bg-white/5 hover:text-white ${addMenu ? "text-white" : "text-neutral-400"}`
                }
              >
                {pro ? (
                  <Plus size={14} weight="bold" />
                ) : look ? (
                  <>
                    <Plus size={13} weight="bold" />
                    New
                  </>
                ) : (
                  <PlusCircle size={16} weight="light" />
                )}
              </button>
            </IconTooltip>
            {pro && (
              <>
                <span className="mx-1 h-4 w-px bg-white/10" />
                {moreButton}
              </>
            )}
            </div>
          )}

        </div>

        {addMenu && (
          <FloatingMenu
            at={addMenu}
            toggle={addBtn}
            onClose={() => setAddMenu(null)}
            items={newMaskItems(ai)}
          />
        )}

        {!collapsed && (
          <div className={`flex flex-col ${pro ? "-mx-1.5 min-h-0 gap-1 overflow-y-auto px-1.5 pt-1.5" : "gap-2"}`}>
            {masks.map((m) => (
              <MaskRowLook key={m.id} mask={m} active={!pendingNew && ui.selMask === m.id} />
            ))}
            {pendingNew && <PendingMaskRowLook />}
          </div>
        )}
        {pro && (
          <IconTooltip label={collapsed ? "Show masks" : "Fold masks"}>
            <button
              type="button"
              aria-label={collapsed ? "Show masks" : "Fold masks"}
              aria-expanded={!collapsed}
              onClick={() => setCollapsed(!collapsed)}
              // A pull tab on the card's bottom edge (covers the border under it).
              className="absolute -bottom-[12px] left-1/2 flex h-3 w-9 -translate-x-1/2 items-center justify-center rounded-b-[6px] border border-t-0 border-[#303030] bg-[#1c1c1c] text-neutral-500 transition-colors hover:text-white"
            >
              <CaretDown size={9} weight="bold" className={`transition-transform duration-150 ${collapsed ? "" : "rotate-180"}`} />
            </button>
          </IconTooltip>
        )}
      </section>
      )}
      {moreMenu && (
        <FloatingMenu
          at={moreMenu}
          toggle={moreBtn}
          onClose={() => setMoreMenu(null)}
          items={[
            { label: "View", heading: true, onClick: () => undefined },
            { label: "List", icon: tick(!compact), onClick: () => setCompact(false) },
            { label: "Thumbnails only", icon: tick(compact), onClick: () => setCompact(true) },
            { label: "Show", heading: true, onClick: () => undefined },
            { label: "Colour overlay", icon: tick(ui.overlay.show), shortcut: "O", onClick: () => maskActions.overlay({ show: !ui.overlay.show }) },
          ]}
        />
      )}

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
const tileLabel = "w-full truncate text-center text-[11px] text-neutral-400 group-hover:text-white";

const GROUP_LABEL = { subject: "Subject", people: "People", landscape: "Landscape" } as const;

/** The "new mask" menu: what was found in the photo, then the drawing tools. */
function newMaskItems(ai: AiMaskItem[] | null): MenuItem[] {
  return [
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
  ];
}

/** Subject / Sky / Background / a landscape category make a mask right away; a person opens its parts. */
function pickAi(m: AiMaskItem) {
  if (m.group === "people" && m.personId) openPeople(m.personId, "add", "new");
  else createAiMask(m.kind, m.ref, m.label);
}

/** An AI mask tile: its icon (like the Tools tiles), not a photo preview. */
function AiTile({ m }: { m: AiMaskItem }) {
  const { ui } = useMaskStore();
  // People show their face (cropped from the photo); the rest an icon.
  useFaceData(); // re-render when face detection finishes
  const maskHead = useHead(m.personId ? m.url : undefined);
  const person = m.personId ? peopleOf().find((p) => p.id === m.personId) : undefined;
  // Detected face when there is one (accurate); else the head from the mask.
  const head = m.personId ? (faceForPerson(person?.box, maskHead) ?? maskHead) : null;
  return (
    <button type="button" onClick={() => pickAi(m)} className="group flex w-full min-w-0 flex-col items-center gap-1.5 rounded-[4px] py-1.5 transition-colors hover:bg-white/[0.06]">
      {/* A person is a round face, like the people picker's Whole person. */}
      <span
        className={
          m.personId
            ? "relative block h-11 w-11 shrink-0 overflow-hidden rounded-full bg-white/[0.06] ring-1 ring-white/[0.08] transition-[box-shadow,transform] duration-150 group-hover:ring-2 group-hover:ring-white/40 group-active:scale-[0.96]"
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

/* Versions 1–3's Create Masks panel, laid out like a well-made macOS sidebar:
   three calm sections (Select with AI · Draw · People) separated by space,
   not rules; one tile size, one row height, one label style throughout. */

const spinner13 = <span className="h-3.5 w-3.5 animate-spin rounded-full border-[1.5px] border-neutral-500 border-t-transparent" aria-label="Finding…" />;

function Head13({ children, ai = false, trailing }: { children: ReactNode; ai?: boolean; trailing?: ReactNode }) {
  return (
    <div className="flex h-4 items-center gap-1.5">
      {ai && <Sparkle size={11} weight="fill" className="text-neutral-500" />}
      <span className="flex-1 text-[11px] font-medium text-neutral-500">{children}</span>
      {trailing && <span className="text-[11px] tabular-nums text-neutral-600">{trailing}</span>}
    </div>
  );
}

/** One of Subject / Sky / Background / Landscape: icon over name, inside the tile. */
function RegionTile13({ kind, label, wait = false, off = false, tip, onClick, badge }: { kind: ToolKind; label: string; wait?: boolean; off?: boolean; tip: string; onClick: () => void; badge?: ReactNode }) {
  return (
    <IconTooltip label={tip}>
      <button
        type="button"
        disabled={wait}
        aria-disabled={off || undefined}
        onClick={off ? undefined : onClick}
        className={`group relative flex h-[64px] min-w-0 flex-col items-center justify-center gap-2 rounded-[4px] bg-gradient-to-b from-white/[0.07] to-white/[0.035] ring-1 ring-inset ring-white/[0.06] transition-[background,transform,box-shadow] duration-150 ${
          off || wait ? "cursor-default" : "hover:from-white/[0.11] hover:to-white/[0.06] hover:ring-white/[0.1] active:scale-[0.97]"
        }`}
      >
        <span className={`flex h-5 items-center justify-center ${off ? "text-neutral-600" : "text-neutral-300 group-hover:text-white"} [&_svg]:h-[18px] [&_svg]:w-[18px]`}>
          {wait ? spinner13 : ICON[kind]}
        </span>
        {badge && !wait && <span className="absolute right-1.5 top-1 flex items-center gap-0.5 text-[10px] tabular-nums text-neutral-500 group-hover:text-neutral-300">{badge}</span>}
        <span className={`max-w-full truncate px-1 text-[12px] leading-none ${off ? "text-neutral-500" : wait ? "text-neutral-400" : "text-neutral-200 group-hover:text-white"}`}>{label}</span>
      </button>
    </IconTooltip>
  );
}

function MaskTiles({ onPicked }: { onPicked: () => void }) {
  useMaskStore(); // re-render as the AI masks arrive
  const ai = aiMasksOf() ?? [];
  const pending = aiPending();
  const subject = ai.find((m) => m.kind === "subject");
  const sky = ai.find((m) => m.kind === "sky");
  const background = ai.find((m) => m.kind === "background");
  const people = ai.filter((m) => m.group === "people");
  const land = ai.filter((m) => m.group === "landscape" && m.kind !== "sky");
  const [noSky, setNoSky] = useState(false);
  const tool = (kind: ToolKind) => {
    void startTool(kind, "add", "new");
    onPicked();
  };
  const kbd = (k?: string) => (k ? <kbd className="font-sans">{k}</kbd> : null);
  const chevron = <CaretRight size={9} weight="bold" />;

  return (
    <div className="flex flex-col gap-6">
      {/* 1 · What the AI can select in one click (named, never previewed). */}
      <section className="flex flex-col gap-2.5">
        <Head13 ai>Select with AI</Head13>
        <div className="grid grid-cols-2 gap-2">
          <RegionTile13 kind="subject" label="Subject" wait={pending.subject} tip="Mask the main subject" onClick={() => subject && pickAi(subject)} />
          <RegionTile13
            kind="sky"
            label={noSky ? "No sky" : "Sky"}
            wait={pending.land}
            off={noSky}
            tip={noSky ? "No sky found in this photo" : "Mask the sky"}
            onClick={() => (sky ? pickAi(sky) : setNoSky(true))}
          />
          <RegionTile13 kind="background" label="Background" wait={pending.subject} tip="Mask everything but the subject" onClick={() => background && pickAi(background)} />
          <RegionTile13
            kind="landscape"
            label="Landscape"
            wait={pending.land}
            off={!pending.land && !land.length}
            tip={land.length ? "Choose water, plants, ground, mountains…" : "No landscape found in this photo"}
            badge={land.length ? <>{land.length}<CaretRight size={7} weight="bold" /></> : undefined}
            onClick={() => tool("landscape")}
          />
        </div>
      </section>

      {/* 2 · Drawing tools: icon and name with no fill of their own (only a
          hover wash), so the AI tiles above stay the main choice. */}
      <section className="flex flex-col gap-2.5">
        <Head13>Draw</Head13>
        <div className="grid grid-cols-4 gap-1.5">
          {([
            ["brush", "Brush", "Brush"],
            ["object", "Object", "Object"],
            ["linear", "Linear", "Linear Gradient"],
            ["radial", "Radial", "Radial Gradient"],
          ] as [ToolKind, string, string][]).map(([k, short, label]) => (
            <IconTooltip key={k} label={TOOL_KEY[k] ? `${label}  ·  ${TOOL_KEY[k]}` : label}>
              <button
                type="button"
                aria-label={label}
                onClick={() => tool(k)}
                className="group flex h-[52px] flex-col items-center justify-center gap-1.5 rounded-[4px] text-neutral-300 transition-[background,color,transform] duration-150 hover:bg-white/[0.06] hover:text-white active:scale-[0.97] [&_svg]:h-[17px] [&_svg]:w-[17px]"
              >
                {ICON[k]}
                <span className="text-[11px] leading-none text-neutral-400 group-hover:text-white">{short}</span>
              </button>
            </IconTooltip>
          ))}
        </div>
      </section>

      {/* 3 · People, as faces, straight on the panel (the faces are the
          visual; no card behind them). Always there, so a photo without
          anyone says so quietly. */}
      <section className="flex flex-col gap-2.5">
        <Head13 trailing={!pending.people && people.length > 0 ? people.length : undefined}>People</Head13>
        <div>
          {pending.people ? (
            <div className="flex h-8 items-center gap-2.5 text-[12px] text-neutral-500">
              {spinner13}
              Finding people…
            </div>
          ) : people.length > 0 ? (
            <div className="-mx-2.5 flex gap-1 overflow-x-auto [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
              {people.map((m) => (
                <div key={m.ref} className="w-[64px] shrink-0">
                  <AiTile m={m} />
                </div>
              ))}
            </div>
          ) : (
            <div className="flex h-8 items-center gap-2.5 text-[12px] text-neutral-500">
              <span className="flex w-4 justify-center text-neutral-600">{ICON.people}</span>
              No people in this photo
            </div>
          )}
        </div>
      </section>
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
  const { ui } = useMaskStore();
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

/** Foot of the People / Landscape pickers. With two or more things ticked for
 *  a new mask, a choice: one mask holding them all, or a separate mask each;
 *  the Create button says which ("Create Mask", "Create 3 Masks", "Add"). */
function PickerFooter({ count, onCreate }: { count: number; onCreate: () => void }) {
  const pick = useMaskPick();
  if (pick) return <PickerFooterV5 count={count} onCreate={onCreate} />;
  return <PickerFooterV1 count={count} onCreate={onCreate} />;
}

/** Version 5: one checkbox instead of a switch and an explanation; the button
 *  says exactly what will happen ("Create 2 masks", "Add to Person 2"). */
function PickerFooterV5({ count, onCreate }: { count: number; onCreate: () => void }) {
  const { ui } = useMaskStore();
  const forNew = !ui.tool || ui.tool.target === "new";
  const canSplit = forNew && count > 1;
  const separate = canSplit && ui.peopleSeparate;
  const masks = masksOf(ui.photo);
  const target = !forNew ? masks.find((m) => m.id === ui.tool?.target) : undefined;
  const name = target ? maskTitle(target, masks) : "mask";
  const action = !forNew
    ? ui.tool?.mode === "subtract"
      ? `Subtract from ${name}`
      : `Add to ${name}`
    : separate
      ? `Create ${count} masks`
      : "Create mask";
  return (
    <div className="flex flex-col gap-3">
      {/* A setting, not a pick: a switch, so it doesn't read as one of the choices. */}
      {canSplit && (
        <button
          type="button"
          role="switch"
          aria-checked={!separate}
          onClick={() => maskActions.peopleSeparate(!separate)}
          className="flex h-8 items-center justify-between text-left"
        >
          <span className="text-[12px] text-neutral-300">Combine into one mask</span>
          <span className={`relative h-[18px] w-8 shrink-0 rounded-full transition-colors ${separate ? "bg-white/15" : "bg-[#3b5bff]"}`}>
            <span
              className={`absolute top-[2px] h-[14px] w-[14px] rounded-full bg-white shadow transition-[left] duration-150 ${separate ? "left-[2px]" : "left-[16px]"}`}
            />
          </span>
        </button>
      )}
      <div className="flex items-center justify-end gap-2 pt-1">
        <button
          type="button"
          onClick={cancelTool}
          className="flex h-8 items-center rounded-[6px] px-3.5 text-[12px] text-neutral-300 transition-colors hover:bg-white/[0.06] hover:text-white"
        >
          Cancel
        </button>
        <button
          type="button"
          disabled={!count}
          onClick={onCreate}
          className="flex h-8 items-center rounded-[6px] bg-[#3b5bff] px-3.5 text-[12px] font-medium text-white shadow-sm shadow-[#3b5bff]/25 transition-colors hover:bg-[#4866ff] disabled:pointer-events-none disabled:bg-white/10 disabled:text-neutral-500 disabled:shadow-none"
        >
          {count ? action : "Tick what to mask"}
        </button>
      </div>
    </div>
  );
}

function PickerFooterV1({ count, onCreate }: { count: number; onCreate: () => void }) {
  const canCreate = count > 0;
  const { ui } = useMaskStore();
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

// Parts of a person, grouped the way you think of them.
const FACE_PARTS = new Set(["Face Skin", "Eyebrows", "Eye Sclera", "Iris and Pupil", "Lips", "Teeth"]);

/** A part of the person as a toggle chip; hovering previews it on the photo. */
function PartChip({ label, on, hoverKey, onToggle }: { label: string; on: boolean; hoverKey: string; onToggle: () => void }) {
  const { ui } = useMaskStore();
  const hovered = ui.pickHover === hoverKey;
  return (
    <button
      type="button"
      aria-pressed={on}
      onMouseEnter={() => maskActions.pickHover(hoverKey)}
      onClick={() => {
        onToggle();
        // After a click the photo shows the whole selection, not just this part.
        maskActions.pickHover(null);
      }}
      className={`flex h-7 items-center gap-1 rounded-full border px-2.5 text-[12px] transition-colors ${
        on
          ? "border-[#3b5bff] bg-[#3b5bff]/20 text-white"
          : `border-white/10 text-neutral-300 hover:border-white/25 hover:text-white ${hovered ? "border-white/25 text-white" : ""}`
      }`}
    >
      {on && <Check size={11} weight="bold" />}
      {label}
    </button>
  );
}

/** Version 5: one kind of control throughout — the app's checkbox rows. The
 *  whole person on top, its parts indented under it (ticking one clears the
 *  other), hover any row to see it on the photo. */
/** A region's picture for the people picker: a square, zoomed to fit what it covers. */
function FitThumbV6({ item, size, round = false }: { item: AiMaskItem; size: number; round?: boolean }) {
  const a = usePhotoAspect();
  const { ui } = useMaskStore();
  const mask = { components: regionComponents(item), inverted: false };
  const b = maskBounds(mask, a);
  const img: CSSProperties = ui.src ? { backgroundImage: `url("${ui.src}")`, backgroundSize: "100% 100%" } : {};
  let view: CSSProperties = { left: 0, top: 0, width: size * a, height: size };
  if (b) {
    const vh = Math.min(1, Math.max(0.06, (b.x1 - b.x0) * a * 1.25, (b.y1 - b.y0) * 1.25));
    const sc = size / vh;
    const cx = ((b.x0 + b.x1) / 2) * a;
    const cy = (b.y0 + b.y1) / 2;
    view = {
      left: Math.min(0, Math.max(size - a * sc, size / 2 - cx * sc)),
      top: Math.min(0, Math.max(size - sc, size / 2 - cy * sc)),
      width: a * sc,
      height: sc,
    };
  }
  return (
    <span className={`relative block shrink-0 overflow-hidden bg-black ${round ? "rounded-full" : "rounded-[4px]"}`} style={{ width: size, height: size }}>
      <span className="absolute" style={{ ...view, ...img, filter: "grayscale(1) brightness(0.3)" }} />
      <span className="absolute" style={{ ...view, ...img, ...maskImageStyle(maskUrl(mask, a)) }} />
    </span>
  );
}

/** A choice in the people picker: its picture, its name, a tick when chosen. */
function ChoiceTileV6({
  on,
  label,
  hoverKey,
  onClick,
  wide = false,
  sub,
  children,
}: {
  on: boolean;
  label: string;
  sub?: string;
  hoverKey: string;
  onClick: () => void;
  wide?: boolean;
  children: ReactNode;
}) {
  return (
    <button
      type="button"
      aria-pressed={on}
      onClick={onClick}
      onMouseEnter={() => maskActions.pickHover(hoverKey)}
      className={`relative flex min-w-0 items-center gap-2.5 rounded-[6px] text-left transition-colors ${wide ? "h-12 px-2" : "h-10 px-1.5"} ${
        on ? "bg-white/[0.08] ring-1 ring-inset ring-white/60" : "bg-white/[0.03] ring-1 ring-inset ring-white/[0.06] hover:bg-white/[0.06]"
      }`}
    >
      {children}
      <span className="flex min-w-0 flex-1 flex-col">
        <span className={`truncate text-[12px] ${on ? "text-white" : "text-neutral-300"} ${wide ? "font-medium" : ""}`}>{label}</span>
        {sub && <span className="truncate text-[11px] text-neutral-500">{sub}</span>}
      </span>
      <span
        className={`flex h-4 w-4 shrink-0 items-center justify-center rounded-full transition-colors ${
          on ? "bg-[#3b5bff] text-white" : wide ? "ring-1 ring-inset ring-white/20" : ""
        }`}
      >
        {on && <Check size={10} weight="bold" />}
      </span>
    </button>
  );
}

/** Versions 5 and 6: everything you can mask on a person, at once, as
 *  pictures — the whole person (chosen to start), or any of its parts.
 *  Choosing a part leaves "whole person", and the other way round; the photo
 *  shows what's chosen, and hovering a tile shows just that one. */
function PeoplePickerV5() {
  const { ui } = useMaskStore();
  useEffect(() => () => maskActions.pickHover(null), []);
  const people = peopleOf().filter((p) => !ui.peopleOnly || p.id === ui.peopleOnly);
  const sel = ui.peopleSel;
  const set = (key: string, on: boolean) => {
    if (getUi().peopleSel.includes(key) !== on) maskActions.togglePerson(key);
  };
  return (
    <div className="flex flex-col gap-5" onMouseLeave={() => maskActions.pickHover(null)}>
      {people.length === 0 && <span className="text-[12px] text-neutral-400">No people found in this photo</span>}
      {people.map((p) => {
        const keys = p.parts.map((x) => `${p.id}:${x.key}`);
        const whole = sel.includes(p.id);
        const face = p.parts.filter((x) => FACE_PARTS.has(x.label));
        const body = p.parts.filter((x) => !FACE_PARTS.has(x.label));
        const item = (ref: string, label: string) => ({ ref, label, kind: "people" }) as AiMaskItem;
        const part = (x: (typeof p.parts)[number]) => {
          const key = `${p.id}:${x.key}`;
          const on = sel.includes(key);
          return (
            <ChoiceTileV6
              key={key}
              on={on}
              label={x.label}
              hoverKey={key}
              onClick={() => {
                set(p.id, false);
                set(key, !on);
              }}
            >
              <FitThumbV6 item={item(x.ref, x.label)} size={28} />
            </ChoiceTileV6>
          );
        };
        return (
          <div key={p.id} className="flex flex-col gap-2">
            <ChoiceTileV6
              wide
              on={whole}
              label={p.name}
              sub="Whole person"
              hoverKey={p.id}
              onClick={() => {
                keys.forEach((k) => set(k, false));
                set(p.id, !whole);
              }}
            >
              <FitThumbV6 item={item(p.ref, p.name)} size={34} round />
            </ChoiceTileV6>
            {p.parts.length > 0 && (
              <>
                <div className="flex items-center gap-2 pt-1">
                  <span className="text-[11px] text-neutral-500">Or just some parts</span>
                  <span className="h-px flex-1 bg-white/[0.06]" />
                </div>
                <div className="grid grid-cols-2 gap-1.5">
                  {face.map(part)}
                  {body.map(part)}
                </div>
              </>
            )}
          </div>
        );
      })}
      <PickerFooter count={sel.length} onCreate={() => commitPeople(sel)} />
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
function areaBounds(key: string, m: Pick<Mask, "components" | "inverted">, aspect: number) {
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
  const { ui } = useMaskStore();
  const aspect = usePhotoAspect();
  const b = ui.src ? areaBounds(`${ui.src}|${areaKey}`, mask, aspect) : null;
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
  const pick = useMaskPick();
  return pick ? <PeoplePickerV5 /> : <PeoplePickerV1 />;
}

function PeoplePickerV1() {
  const { ui } = useMaskStore();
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
      <PickerFooter count={ui.peopleSel.length} onCreate={() => commitPeople(ui.peopleSel)} />
    </div>
  );
}

function LandscapePicker() {
  const { ui } = useMaskStore();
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
      <PickerFooter count={ui.landSel.length} onCreate={() => commitLandscape(ui.landSel)} />
    </div>
  );
}

/* ------------------------------------------------------------- mask rows */

// The photo's own shape, read from the image (the shared ui.aspect can be
// another photo's), so thumbnails fit the whole photo instead of filling.
const photoAspects = new Map<string, number>();
function usePhotoAspect() {
  const { ui } = useMaskStore();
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

function Thumb({ mask, size }: { mask: Pick<Mask, "components" | "inverted">; size: number }) {
  const a = usePhotoAspect();
  return (
    <div
      className="flex shrink-0 items-center justify-center overflow-hidden rounded bg-white/[0.04]"
      style={{ width: size, height: size }}
    >
      {/* The photo's area is black; the letterbox around it stays the tile tint. */}
      <div className="relative bg-black" style={{ width: a >= 1 ? size : size * a, height: a >= 1 ? size / a : size }}>
        {mask.components.length > 0 && (
          <div className="absolute inset-0 bg-white/80" style={maskImageStyle(maskUrl(mask, a))} />
        )}
      </div>
    </div>
  );
}

/** Masks whose parts are folded away in the Masks list (this session). */
const foldedMasks = new Set<string>();

function MaskRow({ mask, active }: { mask: Mask; active: boolean }) {
  const { ui } = useMaskStore();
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
        <Thumb mask={mask} size={compact ? 48 : 40} />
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

function MaskRowLook({ mask, active }: { mask: Mask; active: boolean }) {
  const { ui } = useMaskStore();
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
  const look = useMaskLook();
  const pro = useMaskVersionId() === 6;
  const { masks } = useMaskStore();
  const listed = mask.components;
  // Version 4: a quiet second line, what's notable about the mask at a glance.
  const summary = [
    mask.hidden ? "Hidden" : null,
    listed.length > 1 ? `${listed.length} parts` : null,
    mask.inverted ? "Inverted" : null,
  ]
    .filter(Boolean)
    .join(" · ");
  // Version 4: repeated part names get numbers ("Object Box 1", "Object Box 2").
  const partName = (c: Component) => {
    const same = listed.filter((x) => x.label === c.label);
    return same.length > 1 ? `${c.label} ${same.indexOf(c) + 1}` : c.label;
  };
  // Accordion (as in the layered checkpoint): clicking the selected mask again,
  // or its caret, collapses / expands its parts and Add / Subtract / Intersect.
  const [expanded, setExpanded] = useState(true);
  const open = active && expanded;
  const select = () => {
    // Already the selected mask as a whole: the click collapses / expands it.
    if (active && maskFocused()) return setExpanded((v) => !v);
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
        // Versions 5 and 6: hovering a mask in the list spotlights it on the photo.
        onMouseEnter={() => getMaskPick() && setDockHover(mask.id)}
        onMouseLeave={() => getMaskPick() && setDockHover(null)}
        onKeyDown={(e) => e.target === e.currentTarget && (e.key === "Enter" || e.key === " ") && select()}
        onContextMenu={(e) => {
          e.preventDefault();
          setMenu({ x: e.clientX, y: e.clientY });
        }}
        className={`group/row -mx-1.5 flex cursor-pointer items-center gap-3 rounded px-1.5 ${pro ? "py-1.5" : "py-1"} ${
          pro
            ? `rounded-[6px] ${active ? "bg-white/[0.07]" : "hover:bg-white/[0.035]"}`
            : active
              ? "bg-white/[0.08]"
              : "hover:bg-white/[0.04]"
        }`}
      >
        {/* Version 6: the same fold arrow as the MASKS header, in the same
            column — every mask opens to its parts and Add / Subtract. */}
        {pro && (
          <button
            type="button"
            aria-label={open ? `Fold ${maskTitle(mask, masks)}` : `Open ${maskTitle(mask, masks)}`}
            aria-expanded={open}
            onClick={(e) => {
              e.stopPropagation();
              if (active) setExpanded((v) => !v);
              else select();
            }}
            className="-mr-1.5 flex h-6 w-2.5 shrink-0 items-center justify-center text-neutral-500 hover:text-white"
          >
            <CaretDown size={10} weight="bold" className={`transition-transform duration-150 ${open ? "" : "-rotate-90"}`} />
          </button>
        )}
        {/* Same accordion caret as Section headers (filled, rotates when closed). */}
        {!pro && <button
          type="button"
          aria-label={open ? "Collapse" : "Expand"}
          onClick={(e) => {
            e.stopPropagation();
            select();
          }}
          className="-mr-1.5 shrink-0"
        >
          <CaretDown
            size={12}
            weight="fill"
            className={`text-neutral-400 transition-transform ${open ? "" : "-rotate-90"}`}
          />
        </button>}
        {look ? <PhotoThumb mask={mask} size={36} ring={pro ? (active ? "on" : "off") : undefined} /> : <Thumb mask={mask} size={40} />}
        {renaming ? (
          <RenameInput mask={mask} onDone={() => setRenaming(false)} />
        ) : look ? (
          <span
            className="flex min-w-0 flex-1 flex-col"
            onDoubleClick={(e) => {
              e.stopPropagation();
              setRenaming(true);
            }}
          >
            <span className={`truncate text-[12px] ${pro ? "font-medium" : ""} ${mask.hidden ? "text-neutral-500" : "text-white"}`}>{maskTitle(mask, masks)}</span>
            {summary && <span className="truncate text-[11px] text-neutral-500">{summary}</span>}
          </span>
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
        <IconTooltip label={mask.inverted ? "Un-invert mask" : "Invert mask"}>
          <button
            type="button"
            aria-pressed={mask.inverted}
            onClick={(e) => {
              e.stopPropagation();
              if (getMaskPick()) return toggleMaskInverted(mask.id);
              maskActions.updateMask(mask.id, { inverted: !mask.inverted });
            }}
            className={`rounded p-0.5 hover:bg-white/5 hover:text-white focus-visible:opacity-100 ${
              mask.inverted ? "bg-white/[0.08] text-white" : `text-neutral-500 ${look ? "opacity-0 group-hover/row:opacity-100" : ""}`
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
              if (getMaskPick()) return toggleMaskHidden(mask.id);
              maskActions.updateMask(mask.id, { hidden: !mask.hidden });
            }}
            className={`rounded p-0.5 text-neutral-500 hover:bg-white/5 hover:text-white focus-visible:opacity-100 ${
              look && !mask.hidden ? "opacity-0 group-hover/row:opacity-100" : ""
            }`}
          >
            {mask.hidden ? <EyeSlash size={16} weight="light" /> : <Eye size={16} weight="light" />}
          </button>
        </IconTooltip>
      </div>

      {/* Every part of the mask, in the order it's applied. */}
      {open && listed.length > 0 && !look && (
        <div className="ml-[58px] flex flex-col gap-1 border-l border-white/10 pl-3">
          {listed.map((c) => (
            <ComponentRow key={c.id} mask={mask} comp={c} first={c.id === mask.components[0]?.id} />
          ))}
        </div>
      )}

      {/* Version 4: the same parts and Add / Subtract, as one column under the
          mask: slim part rows (+ adds, − removes), then quiet text buttons. */}
      {open && look && pro && (
        // Version 6: parts line up under the mask's name, every one marked the
        // same way (+ adds, − takes away), then two small outlined buttons.
        // One part is just the mask (its name is right above): only the buttons.
        // Part rows and the button group share one left edge; names line up
        // with the mask's name.
        <div className="ml-[60px] flex flex-col gap-1.5 pb-1.5 pt-1.5">
          {listed.length > 1 && (
            <div className="flex flex-col">
              {listed.map((c) => (
                <ComponentRowV4 key={c.id} mask={mask} comp={c} name={partName(c)} first={false} />
              ))}
            </div>
          )}
          <div className="pl-[22px]">
            <div className="inline-flex items-center divide-x divide-[#303030] overflow-hidden rounded-[6px] border border-[#303030] bg-white/[0.02]">
              {(["add", "subtract"] as const).map((m) => (
                <AddButtonLook key={m} mode={m} maskId={mask.id} on={doing === m} look pro />
              ))}
            </div>
          </div>
        </div>
      )}
      {open && look && !pro && (listed.length > 0 || version === 1) && (
        <div className="ml-[22px] flex flex-col border-l border-white/10 pl-2">
          {listed.map((c) => (
            <ComponentRowV4 key={c.id} mask={mask} comp={c} name={partName(c)} first={c.id === mask.components[0]?.id} />
          ))}
          {version === 1 && (
            <div className="-ml-1.5 flex items-center gap-0.5 pt-0.5">
              {(["add", "subtract"] as const).map((m) => (
                <AddButtonLook key={m} mode={m} maskId={mask.id} on={doing === m} look />
              ))}
            </div>
          )}
        </div>
      )}

      {/* Add / Subtract stay put (Intersect removed); the one being done is highlighted.
          Versions 2 and 3 have them on the canvas instead (MaskCanvasBar). */}
      {open && version === 1 && !look && (
        <div className="ml-[70px] flex gap-0.5 rounded-[4px] bg-white/[0.04] p-0.5">
          {(["add", "subtract"] as const).map((m) => (
            <AddButtonLook key={m} mode={m} maskId={mask.id} on={doing === m} />
          ))}
        </div>
      )}

      {menu && (
        <FloatingMenu
          at={menu}
          onClose={() => setMenu(null)}
          items={[
            { label: "Rename", onClick: () => setRenaming(true) },
            { label: "Duplicate", onClick: () => (getMaskPick() ? duplicateMaskNamed(mask.id) : maskActions.duplicateMask(mask.id)) },
            { label: "Duplicate and Invert", onClick: () => maskActions.duplicateMask(mask.id, true) },
            { label: "Delete", onClick: () => (getMaskPick() ? removeMaskWithUndo(mask.id) : maskActions.deleteMask(mask.id)) },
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
  const { ui } = useMaskStore();
  const active = !ui.tool && ui.selComp === comp.id;
  const compact = useContext(Compact);
  return (
    <div
      role="button"
      tabIndex={0}
      onClick={() => maskActions.select(mask.id, comp.id)}
      onKeyDown={(e) => e.key === "Enter" && maskActions.select(mask.id, comp.id)}
      className={`-mx-1.5 flex cursor-pointer items-center gap-2 rounded px-1.5 py-1 ${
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

/* ---------------------------------------------- Version 4: the new look */

/** The photo itself, seen through the mask: what it holds in full colour, the
 *  rest dim grey. Shaped like the photo (up to 3:2), so nothing is letterboxed. */
function PhotoThumb({ mask, size, ring }: { mask: Pick<Mask, "components" | "inverted">; size: number; ring?: "on" | "off" }) {
  const a = usePhotoAspect();
  const { ui } = useMaskStore();
  const w = Math.round(size * Math.min(1.5, Math.max(0.75, a)));
  const img: CSSProperties = ui.src ? { backgroundImage: `url("${ui.src}")`, backgroundSize: "100% 100%" } : {};
  // Version 6 (`ring` set): zoomed in on what the mask covers, with a little
  // of the photo around it, so a small mask (a person at the edge) is the
  // picture rather than a few bright pixels in a dark frame.
  const crop = !!ring;
  const bnd = crop && mask.components.length ? maskBounds(mask, a) : null;
  let view: CSSProperties = { left: 0, top: 0, width: w, height: size };
  if (bnd) {
    const r = w / size; // the thumbnail's shape
    const bw = (bnd.x1 - bnd.x0) * a; // the mask's box, photo height = 1
    const bh = bnd.y1 - bnd.y0;
    const maxV = Math.min(1, a / r);
    const byWidth = (bw * 1.4) / r;
    const byHeight = bh * 1.25;
    // Fit the whole mask when it fits; a tall one (a standing person) is fitted
    // by its width and kept from the top, so the face is in the picture.
    const tall = byHeight > Math.max(byWidth, 0.2) && byHeight > maxV * 0.8;
    const vh = Math.min(maxV, Math.max(0.2, byWidth, tall ? 0 : byHeight));
    const sc = size / vh; // px per photo unit
    const cx = ((bnd.x0 + bnd.x1) / 2) * a;
    const cy = tall ? bnd.y0 - vh * 0.08 + vh / 2 : (bnd.y0 + bnd.y1) / 2;
    view = {
      left: Math.min(0, Math.max(w - a * sc, w / 2 - cx * sc)),
      top: Math.min(0, Math.max(size - sc, size / 2 - cy * sc)),
      width: a * sc,
      height: sc,
    };
  }
  return (
    <div
      className={`relative shrink-0 overflow-hidden bg-black ${
        // Version 6: rounder, and the selected mask's picture gets a bright ring.
        ring === "on"
          ? "rounded-[5px] shadow-[0_0_0_1px_#1c1c1c,0_0_0_2px_rgba(255,255,255,0.85)]"
          : ring === "off"
            ? "rounded-[5px] ring-1 ring-inset ring-white/10"
            : "rounded-[3px] ring-1 ring-inset ring-white/10"
      }`}
      style={{ width: w, height: size }}
    >
      {/* Outside the mask: grey and dark, but still readable as the photo. */}
      <div className="absolute" style={{ ...view, ...img, filter: `grayscale(1) brightness(${crop ? 0.34 : 0.22})` }} />
      {mask.components.length > 0 && <div className="absolute" style={{ ...view, ...img, ...maskImageStyle(maskUrl(mask, a)) }} />}
    </div>
  );
}

/** Version 4's part row: how it combines (+ adds, − removes, ∩ keeps the
 *  overlap) and its name; Invert and Remove as in Version 1, shown on hover. */
function ComponentRowV4({ mask, comp, name, first }: { mask: Mask; comp: Component; name: string; first: boolean }) {
  const { ui } = useMaskStore();
  const active = !ui.tool && ui.selComp === comp.id;
  const pro = useMaskVersionId() === 6;
  const op = first ? null : comp.mode;
  return (
    <div
      role="button"
      tabIndex={0}
      onClick={() => maskActions.select(mask.id, comp.id)}
      onKeyDown={(e) => e.key === "Enter" && maskActions.select(mask.id, comp.id)}
      className={`group/part -mx-1.5 flex h-7 cursor-pointer items-center gap-2 px-1.5 ${pro ? "rounded-[6px]" : "rounded"} ${
        active ? (pro ? "bg-white/[0.06]" : "bg-white/[0.08]") : pro ? "hover:bg-white/[0.035]" : "hover:bg-white/[0.04]"
      }`}
    >
      <span
        title={op ? MODE_LABEL[op] : undefined}
        className={`flex w-3.5 shrink-0 justify-center ${op === "subtract" ? "text-[#ff6b61]" : "text-neutral-500"}`}
      >
        {op === "add" ? (
          <Plus size={11} weight="bold" />
        ) : op === "subtract" ? (
          <Minus size={11} weight="bold" />
        ) : op === "intersect" ? (
          MODE_ICON.intersect
        ) : (
          <span className="h-1 w-1 rounded-full bg-neutral-500" />
        )}
      </span>
      <span className={`min-w-0 flex-1 truncate text-[12px] ${active ? "text-white" : "text-neutral-300"}`}>
        {name}
        {comp.invert && <span className="text-neutral-500"> · Inverted</span>}
      </span>
      <IconTooltip label={comp.invert ? "Un-invert" : "Invert"}>
        <button
          type="button"
          aria-pressed={comp.invert}
          onClick={(e) => {
            e.stopPropagation();
            maskActions.updateComp(mask.id, comp.id, (c) => ({ ...c, invert: !c.invert }));
          }}
          className="rounded p-0.5 text-neutral-500 opacity-0 hover:bg-white/5 hover:text-white focus-visible:opacity-100 group-hover/part:opacity-100"
        >
          <SelectionInverse size={14} weight="light" />
        </button>
      </IconTooltip>
      <IconTooltip label="Remove">
        <button
          type="button"
          onClick={(e) => {
            e.stopPropagation();
            // Versions 5 and 6: with Undo in the message (the last part takes the mask with it).
            if (getMaskPick())
              return mask.components.length > 1 ? removePartWithUndo(mask.id, comp.id) : removeMaskWithUndo(mask.id);
            maskActions.deleteComp(mask.id, comp.id);
          }}
          className="rounded p-0.5 text-neutral-500 opacity-0 hover:bg-white/5 hover:text-white focus-visible:opacity-100 group-hover/part:opacity-100"
        >
          <X size={14} weight="light" />
        </button>
      </IconTooltip>
    </div>
  );
}

/** A detected area as the photo seen through it (several masks layer up, as
 *  for Landscape). Photo and masks are cropped alike, so they line up. */
function PhotoTile({ urls, label, onClick, dim = false }: { urls: string[]; label: string; onClick: () => void; dim?: boolean }) {
  const { ui } = useMaskStore();
  const photo: CSSProperties = ui.src ? { backgroundImage: `url("${ui.src}")`, backgroundSize: "cover", backgroundPosition: "center" } : {};
  const through = (u: string): CSSProperties => ({
    ...photo,
    maskImage: `url("${u}")`,
    WebkitMaskImage: `url("${u}")`,
    maskSize: "cover",
    WebkitMaskSize: "cover",
    maskPosition: "center",
    WebkitMaskPosition: "center",
    maskRepeat: "no-repeat",
    WebkitMaskRepeat: "no-repeat",
  });
  return (
    <button type="button" onClick={onClick} className={`group flex min-w-0 flex-col gap-1.5 text-left ${dim ? "cursor-default" : ""}`}>
      <span
        className={`relative block aspect-[4/3] w-full overflow-hidden rounded-md bg-black ring-1 ring-inset ring-white/10 transition-shadow ${
          dim ? "opacity-40" : "group-hover:ring-2 group-hover:ring-white/70"
        }`}
      >
        <span className="absolute inset-0" style={{ ...photo, filter: "grayscale(1) brightness(0.22)" }} />
        {urls.map((u) => (
          <span key={u} className="absolute inset-0" style={through(u)} />
        ))}
      </span>
      <span className={`truncate text-[12px] ${dim ? "text-neutral-500" : "text-neutral-300 group-hover:text-white"}`}>{label}</span>
    </button>
  );
}

function LoadingTileV4({ label }: { label: string }) {
  return (
    <div className="flex min-w-0 flex-col gap-1.5">
      <span className="block aspect-[4/3] w-full animate-pulse rounded-md bg-white/[0.06]" />
      <span className="truncate text-[12px] text-neutral-600">{label}</span>
    </div>
  );
}

/** Sky when the photo has none (as Version 1): a normal Sky tile; clicking it
 *  says "No sky found" instead of making a mask. */
function NoSkyTileV4() {
  const [tried, setTried] = useState(false);
  return <PhotoTile urls={[]} label={tried ? "No sky found" : "Sky"} dim={tried} onClick={() => setTried(true)} />;
}

const DRAW_LABEL: Partial<Record<ToolKind, string>> = { linear: "Linear Gradient", radial: "Radial Gradient" };

/** Version 4's start panel: the same choices as Version 1's tiles, each doing
 *  the same thing, laid out as Draw (the tools) then In This Photo (the
 *  photo's own contents, shown as the photo seen through each). */
function MaskTilesV4({ onPicked }: { onPicked: () => void }) {
  useMaskStore(); // re-render as the AI masks arrive
  const ai = aiMasksOf() ?? [];
  const pending = aiPending();
  const subject = ai.filter((m) => m.group === "subject");
  const people = ai.filter((m) => m.group === "people");
  const land = ai.filter((m) => m.group === "landscape");
  const sky = subject.find((m) => m.kind === "sky");
  const tool = (kind: ToolKind) => {
    void startTool(kind, "add", "new");
    onPicked();
  };
  const tile = (m: AiMaskItem) => <PhotoTile key={m.ref} urls={[m.url]} label={m.label} onClick={() => pickAi(m)} />;
  return (
    <div className="flex flex-col gap-5">
      <p className="-mt-1 text-[12px] leading-relaxed text-neutral-400">Choose what to adjust.</p>

      <div className="flex flex-col gap-2.5">
        <span className="text-[11px] font-medium text-neutral-500">Draw</span>
        <div className="grid grid-cols-2 gap-1.5">
          {MANUAL_TILES.map((t) => (
            <button
              key={t.kind}
              type="button"
              onClick={() => tool(t.kind)}
              className="flex h-9 min-w-0 items-center gap-2 rounded-md bg-white/[0.05] px-2.5 text-[12px] text-neutral-300 transition-colors hover:bg-white/[0.1] hover:text-white"
            >
              <span className="shrink-0 text-neutral-400">{ICON[t.kind]}</span>
              <span className="truncate">{DRAW_LABEL[t.kind] ?? t.label}</span>
            </button>
          ))}
        </div>
      </div>

      <div className="flex flex-col gap-2.5">
        <span className="text-[11px] font-medium text-neutral-500">In This Photo</span>
        <div className="grid grid-cols-3 gap-x-2 gap-y-3">
          {pending.subject ? <LoadingTileV4 label="Subject" /> : subject.filter((m) => m.kind === "subject").map(tile)}
          {sky ? tile(sky) : pending.land ? <LoadingTileV4 label="Sky" /> : <NoSkyTileV4 />}
          {pending.subject ? <LoadingTileV4 label="Background" /> : subject.filter((m) => m.kind !== "subject" && m.kind !== "sky").map(tile)}
          {pending.people ? <LoadingTileV4 label="People" /> : people.map(tile)}
          {pending.land ? (
            <LoadingTileV4 label="Landscape" />
          ) : (
            land.length > 0 && <PhotoTile urls={land.map((m) => m.url)} label="Landscape" onClick={() => tool("landscape")} />
          )}
        </div>
      </div>
    </div>
  );
}

/* --------------------------------------- Version 6's start panel */

const V6_DRAW: { kind: ToolKind; label: string }[] = [
  { kind: "brush", label: "Brush" },
  { kind: "object", label: "Object" },
  { kind: "linear", label: "Linear" },
  { kind: "radial", label: "Radial" },
];

/** A region tile: the photo, everything but the region dimmed, the name inside. */
function RegionTileV6({ urls, label, onClick, dim = false }: { urls: string[]; label: string; onClick: () => void; dim?: boolean }) {
  const { ui } = useMaskStore();
  const photo: CSSProperties = ui.src ? { backgroundImage: `url("${ui.src}")`, backgroundSize: "cover", backgroundPosition: "center" } : {};
  const through = (u: string): CSSProperties => ({
    ...photo,
    maskImage: `url("${u}")`,
    WebkitMaskImage: `url("${u}")`,
    maskSize: "cover",
    WebkitMaskSize: "cover",
    maskPosition: "center",
    WebkitMaskPosition: "center",
    maskRepeat: "no-repeat",
    WebkitMaskRepeat: "no-repeat",
  });
  return (
    <button
      type="button"
      onClick={onClick}
      aria-label={label}
      className={`group relative aspect-[3/2] w-full overflow-hidden rounded-[6px] bg-black text-left ring-1 ring-inset ring-white/[0.08] transition-shadow ${
        dim ? "cursor-default" : "hover:ring-2 hover:ring-white/70"
      }`}
    >
      <span className="absolute inset-0" style={{ ...photo, filter: "grayscale(1) brightness(0.3)" }} />
      {urls.map((u) => (
        <span key={u} className="absolute inset-0 transition-transform duration-300 group-hover:scale-[1.03]" style={through(u)} />
      ))}
      <span className="absolute inset-x-0 bottom-0 h-8 bg-gradient-to-t from-black/75 to-transparent" />
      <span className={`absolute bottom-1.5 left-2 text-[12px] font-medium ${dim ? "text-neutral-500" : "text-white"}`}>{label}</span>
    </button>
  );
}

function LoadingRegionV6({ label }: { label: string }) {
  return (
    <div className="relative aspect-[3/2] w-full animate-pulse overflow-hidden rounded-[6px] bg-white/[0.05]">
      <span className="absolute bottom-1.5 left-2 text-[12px] text-neutral-600">{label}</span>
    </div>
  );
}

/** A person as a round avatar, zoomed in on them and anchored at the top (the face). */
function PersonAvatarV6({ item, size = 44 }: { item: AiMaskItem; size?: number }) {
  const a = usePhotoAspect();
  const { ui } = useMaskStore();
  const mask = { components: regionComponents(item), inverted: false };
  const b = maskBounds(mask, a);
  const img: CSSProperties = ui.src ? { backgroundImage: `url("${ui.src}")`, backgroundSize: "100% 100%" } : {};
  let view: CSSProperties = { left: 0, top: 0, width: size * a, height: size };
  if (b) {
    const vh = Math.min(1, Math.max(0.12, (b.x1 - b.x0) * a * 1.05)); // square view, the person's width
    const sc = size / vh;
    const cx = ((b.x0 + b.x1) / 2) * a;
    const top = b.y0 - vh * 0.04;
    view = {
      left: Math.min(0, Math.max(size - a * sc, size / 2 - cx * sc)),
      top: Math.min(0, Math.max(size - sc, -top * sc)),
      width: a * sc,
      height: sc,
    };
  }
  return (
    <span className="relative block shrink-0 overflow-hidden rounded-full bg-black" style={{ width: size, height: size }}>
      <span className="absolute" style={{ ...view, ...img, filter: "grayscale(1) brightness(0.3)" }} />
      <span className="absolute" style={{ ...view, ...img, ...maskImageStyle(maskUrl(mask, a)) }} />
    </span>
  );
}

/** One thing the AI can select: its icon and name in a row (the Draw tools
 *  above stand upright, so the two kinds read apart). */
function AiChoiceV6({ kind, label, wait, off = false, onClick }: { kind: ToolKind; label: string; wait: boolean; off?: boolean; onClick: () => void }) {
  return (
    <button
      type="button"
      disabled={wait || off}
      onClick={onClick}
      className="group flex h-10 min-w-0 items-center gap-2.5 rounded-[6px] bg-white/[0.04] px-3 text-left ring-1 ring-inset ring-white/[0.04] transition-colors enabled:hover:bg-white/[0.08] disabled:cursor-default"
    >
      <span className={off ? "text-neutral-600" : "text-neutral-400 group-enabled:group-hover:text-white"}>{ICON[kind]}</span>
      <span className={`min-w-0 flex-1 truncate text-[12px] ${off ? "text-neutral-500" : "text-neutral-200 group-enabled:group-hover:text-white"}`}>{label}</span>
      {wait && <span className="h-3 w-3 shrink-0 animate-spin rounded-full border-[1.5px] border-neutral-500 border-t-transparent" aria-label="Finding…" />}
    </button>
  );
}

function SubheadV6({ children }: { children: ReactNode }) {
  return <span className="text-[11px] font-medium text-neutral-500">{children}</span>;
}

/** The start panel (Versions 1–3 and 6), laid out the way Apple's apps group
 *  things: the three one-click AI selections first as big tiles; the drawing
 *  tools as a grouped list with their shortcuts; then People and Landscape,
 *  which open a chooser, as rows with a chevron. Nothing is previewed before
 *  it's picked (the AI can't segment up front) — icons and names only. */
function MaskTilesV6() {
  useMaskStore(); // re-render as the AI finishes
  const ai = aiMasksOf() ?? [];
  const pending = aiPending();
  const subject = ai.find((m) => m.kind === "subject");
  const sky = ai.find((m) => m.kind === "sky");
  const background = ai.find((m) => m.kind === "background");
  const nPeople = pending.people ? 0 : peopleOf().length;
  const nLand = pending.land ? 0 : landOf().filter((x) => x.key !== "sky").length;
  const [noSky, setNoSky] = useState(false);
  const spin = <span className="h-3.5 w-3.5 animate-spin rounded-full border-[1.5px] border-neutral-500 border-t-transparent" aria-label="Finding…" />;

  const tile = (kind: ToolKind, label: string, wait: boolean, off: boolean, run: () => void, key?: string) => (
    <IconTooltip label={off ? `No ${label.toLowerCase()} found in this photo` : `Mask the ${label.toLowerCase()}${key ? `  ·  ${key}` : ""}`}>
      <button
        type="button"
        disabled={wait}
        aria-disabled={off}
        onClick={off ? undefined : run}
        className={`group flex h-[68px] flex-col items-center justify-center gap-2 rounded-[10px] bg-white/[0.05] ring-1 ring-inset ring-white/[0.05] transition-colors ${
          off ? "cursor-default" : "enabled:hover:bg-white/[0.09] enabled:active:bg-white/[0.12]"
        } disabled:cursor-default`}
      >
        <span className={`flex h-5 items-center ${off ? "text-neutral-600" : "text-neutral-300 group-hover:text-white"}`}>{wait ? spin : ICON[kind]}</span>
        <span className={`text-[12px] ${off ? "text-neutral-500" : "text-neutral-200 group-hover:text-white"}`}>{off && kind === "sky" ? "No sky" : label}</span>
      </button>
    </IconTooltip>
  );

  /** A row of a grouped list: icon, name, then what it leads to on the right. */
  const row = (kind: ToolKind, label: string, trailing: ReactNode, run: (() => void) | null, tip?: string) => (
    <IconTooltip key={kind} label={tip ?? label}>
      <button
        type="button"
        disabled={!run}
        onClick={run ?? undefined}
        className="group flex h-10 w-full items-center gap-3 px-3 text-left transition-colors enabled:hover:bg-white/[0.05] enabled:active:bg-white/[0.08] disabled:cursor-default"
      >
        <span className={run ? "text-neutral-400 group-hover:text-white" : "text-neutral-600"}>{ICON[kind]}</span>
        <span className={`flex-1 text-[12px] ${run ? "text-neutral-200 group-hover:text-white" : "text-neutral-500"}`}>{label}</span>
        <span className="flex items-center gap-1.5 text-[11px] text-neutral-500">{trailing}</span>
      </button>
    </IconTooltip>
  );
  const group = (children: ReactNode) => (
    <div className="flex flex-col divide-y divide-white/[0.05] overflow-hidden rounded-[10px] bg-white/[0.03] ring-1 ring-inset ring-white/[0.05]">{children}</div>
  );
  const chevron = <CaretRight size={10} weight="bold" className="text-neutral-500" />;
  const found = (wait: boolean, n: number, one: string, many: string) =>
    wait ? spin : n ? <>{n === 1 ? `1 ${one}` : `${n} ${many}`}{chevron}</> : "None found";
  const kbd = (k?: string) => k && <kbd className="font-sans text-[11px] text-neutral-500">{k}</kbd>;

  return (
    <div className="flex flex-col gap-5">
      <div className="flex flex-col gap-2">
        <span className="flex items-center gap-1.5">
          <Sparkle size={11} weight="fill" className="text-neutral-500" />
          <SubheadV6>Select with AI</SubheadV6>
        </span>
        <div className="grid grid-cols-3 gap-1.5">
          {tile("subject", "Subject", pending.subject, false, () => subject && pickAi(subject), "⇧S")}
          {tile("sky", "Sky", pending.land, noSky, () => (sky ? pickAi(sky) : setNoSky(true)))}
          {tile("background", "Background", pending.subject, false, () => background && pickAi(background))}
        </div>
      </div>

      <div className="flex flex-col gap-2">
        <SubheadV6>Draw</SubheadV6>
        {group(
          <>
            {row("brush", "Brush", kbd(TOOL_KEY.brush), () => void startTool("brush", "add", "new"))}
            {row("linear", "Linear Gradient", kbd(TOOL_KEY.linear), () => void startTool("linear", "add", "new"))}
            {row("radial", "Radial Gradient", kbd(TOOL_KEY.radial), () => void startTool("radial", "add", "new"))}
            {row("object", "Object", kbd(TOOL_KEY.object), () => void startTool("object", "add", "new"), "Drag a box around an object")}
          </>,
        )}
      </div>

      {/* Last: AI choices that open a chooser (who, which area). */}
      <div className="flex flex-col gap-2">
        <span className="flex items-center gap-1.5">
          <Sparkle size={11} weight="fill" className="text-neutral-500" />
          <SubheadV6>Choose with AI</SubheadV6>
        </span>
        {group(
          <>
            {row("people", "People", found(pending.people, nPeople, "person", "people"), nPeople ? () => void startTool("people", "add", "new") : null, "Choose a person, or part of one")}
            {row("landscape", "Landscape", found(pending.land, nLand, "area", "areas"), nLand ? () => void startTool("landscape", "add", "new") : null, "Choose water, plants, ground…")}
          </>,
        )}
      </div>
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

/** The new mask a just-picked tool is about to make, shown selected until it exists. */
function PendingMaskRowLook() {
  const look = useMaskLook();
  return (
    <div className="flex flex-col gap-1">
      <div className="-mx-1.5 flex items-center gap-3 rounded bg-white/[0.08] px-1.5 py-1">
        {look ? <PhotoThumb mask={{ components: [], inverted: false }} size={36} /> : <Thumb mask={{ components: [], inverted: false }} size={40} />}
        <span className="flex-1 truncate text-[12px] text-white">{nextName()}</span>
      </div>
      <div className="ml-[52px]">
        <PendingStatus />
      </div>
    </div>
  );
}

/** What the active tool is about to do to the mask (e.g. "Subtract · Sky · Detecting…"). */
function PendingStatus() {
  const { ui } = useMaskStore();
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

function AddButtonLook({
  mode,
  maskId,
  on = false,
  look = false,
  pro = false,
  compact,
}: {
  mode: Mode;
  maskId: string;
  on?: boolean;
  look?: boolean;
  pro?: boolean;
  /** Version 6's thumbnails strip: icon only, its menu opens beside the strip. */
  compact?: string;
}) {
  const [at, setAt] = useState<{ x: number; y: number } | null>(null);
  const btn = useRef<HTMLButtonElement>(null);
  if (compact)
    return (
      <>
        <IconTooltip label={mode === "add" ? `Add to ${compact}` : `Subtract from ${compact}`}>
          <button
            ref={btn}
            type="button"
            aria-label={mode === "add" ? `Add to ${compact}` : `Subtract from ${compact}`}
            aria-pressed={on}
            onClick={(e) => {
              if (at) return setAt(null);
              const card = e.currentTarget.closest("div.absolute.z-30")?.getBoundingClientRect();
              const r = e.currentTarget.getBoundingClientRect();
              setAt({ x: (card?.right ?? r.right) + 8, y: r.top - 8 });
            }}
            className={`flex h-5 w-5 items-center justify-center transition-colors ${
              on || at ? "bg-white/10 text-white" : "text-neutral-400 hover:bg-white/[0.06] hover:text-white"
            }`}
          >
            {mode === "add" ? <Plus size={11} weight="bold" /> : <Minus size={11} weight="bold" />}
          </button>
        </IconTooltip>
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
        className={
          pro
            ? `flex h-6 items-center gap-1 px-2.5 text-[11px] transition-colors ${
                on || at ? "bg-white/10 text-white" : "text-neutral-300 hover:bg-white/[0.05] hover:text-white"
              }`
            : look
            ? `flex h-7 items-center gap-1.5 rounded px-1.5 text-[12px] transition-colors ${
                on || at ? "bg-white/10 text-white" : "text-neutral-400 hover:bg-white/5 hover:text-white"
              }`
            : `flex h-6 flex-1 items-center justify-center gap-1.5 rounded-[3px] text-[12px] ${
                on || at ? "bg-white/10 text-white" : "text-neutral-400 hover:text-neutral-200"
              }`
        }
      >
        {look ? (mode === "add" ? <Plus size={11} weight="bold" /> : <Minus size={11} weight="bold" />) : MODE_ICON[mode]}
        {pro ? (mode === "add" ? "Add" : "Subtract") : look ? `${mode === "add" ? "Add" : "Remove"}…` : MODE_LABEL[mode]}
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
  const { ui, masks } = useMaskStore();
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
  const actKey = `${ui.selMask}|${ui.selComp}|${mask?.components.length ?? 0}`;
  const lastAct = useRef<string | null>(null);
  useEffect(() => {
    if (lastAct.current !== null && lastAct.current !== actKey) setEngaged(true);
    lastAct.current = actKey;
  }, [actKey]);
  useEffect(() => {
    if (ui.tool) setEngaged(true);
  }, [ui.tool]);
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
    if (!d) return;
    setPos(clamp(e.clientX - d.dx, e.clientY - d.dy));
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
    maskActions.select(null, null);
  };
  // Same pieces and look as Object Removal's edit bar (RemovalEditBar): the
  // kit's DropdownSelector + Menu for Add / Subtract, dividers, IconButtons.
  // Lit: the Add or Subtract the tool in hand was picked from.
  const inHand = ui.tool && ui.tool.target === target ? ui.tool.mode : null;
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
      {/* Which mask (and part) the bar is working on. */}
      {mask && (
        <div className="flex max-w-[180px] items-center gap-2 pl-1.5 pr-2">
          <Thumb mask={mask} size={22} />
          <span className="min-w-0 truncate text-[12px] font-medium text-white">
            {mask.name}
            {part && <span className="font-normal text-neutral-400"> · {part.label}</span>}
          </span>
        </div>
      )}
      {mask && <div className="mx-1 h-5 w-px bg-white/10" />}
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
      {/* Done sits last, at the bar's right end: the action that finishes. */}
      <KitIconButton icon={Check} label="Done" onClick={done} />
    </div>
  );
}

/** Version 2: the floating brush bar from before (Brush + / Eraser, size,
 *  Reset, collapse; drag to any edge) while a brush or object tool is in use. */
export function MaskBrushBarV2() {
  const { ui } = useMaskStore();
  const version = useMaskVersion();
  // A brush / object tool picked, or a Brush / Object part selected.
  const inUse = objectArmed() || brushArmed();
  if (version !== 2 || ui.peoplePicker || ui.landPicker || !inUse) return null;
  return <MaskBrushToolbar noTools />;
}

/** Versions 1, 3, 4 and 6: Brush and Object Box / Object Brush settings
 *  (Brush | Eraser or Box | Brush, Size, Feather, Edge / Opacity) float on
 *  the photo, not in the side panel. Version 2 has
 *  them on MaskBrushBarV2, Version 5 on its dock. */
export function MaskObjectBar() {
  const { ui } = useMaskStore();
  const version = useMaskVersion();
  const apple = useMaskApple();
  const look = useMaskLook();
  if (version === 2 || apple || ui.peoplePicker || ui.landPicker || !(objectArmed() || brushArmed())) return null;
  // The opposite edge to the floating Masks list: Versions 1 / 3 float it top
  // right, Versions 4 / 6 top left.
  return <MaskBrushToolbar noTools dock={look ? "right" : "left"} />;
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
  const { ui } = useMaskStore();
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
  const { ui } = useMaskStore();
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

const SHOW_TOOL_SETTINGS = false;

function ToolOptions({ comp, maskId }: { comp: Component | null; maskId: string | null }) {
  const { ui } = useMaskStore();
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
function MaskSliders({ mask, first = false }: { mask: Mask; first?: boolean }) {
  const section = (title: "White Balance" | "Light" | "Presence") => {
    const scope = maskScope(mask.id, title);
    return (
      <Section title={title} scopes={[scope]} first={first && title === "White Balance"}>
        <SliderScopeContext.Provider value={scope}>
          {MASK_SLIDERS.filter((s) => s.section === title).map((s) => (
            <SliderRow key={s.label} label={s.label} gradient={s.gradient} initial={s.initial} max={s.max} />
          ))}
        </SliderScopeContext.Provider>
      </Section>
    );
  };
  return (
    <>
      {section("White Balance")}
      {section("Light")}
      {section("Presence")}
    </>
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
  /** Its keyboard shortcut, shown at the right. */
  shortcut?: string;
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
                    className={`absolute ${above ? "bottom-[-5px]" : "top-[-5px]"} z-10 flex min-w-[180px] flex-col rounded-md border border-white/10 bg-[#1f1f1f] py-1 shadow-xl ${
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
              {!note && it.shortcut && <span className="ml-auto pl-6 text-[11px] tabular-nums text-neutral-500">{it.shortcut}</span>}
            </button>
          );
        })()
        ),
      )}
    </div>,
    document.body,
  );
}

/* ------------------------------------------------ Version 5: the glass dock */

/** Version 5's side panel: what the selected mask is made of (Version 4's part
 *  rows: pick one to edit it, invert or remove it on hover). */
function MaskPartsV5({ mask }: { mask: Mask }) {
  const listed = mask.components;
  const partName = (c: Component) => {
    const same = listed.filter((x) => x.label === c.label);
    return same.length > 1 ? `${c.label} ${same.indexOf(c) + 1}` : c.label;
  };
  // One part is just the mask itself (the dock already names it): the list
  // only earns its place once there's something to tell apart.
  if (listed.length < 2) return null;
  return (
    <section className="flex flex-col gap-1.5">
      <div className="flex h-6 items-center gap-2">
        <span className="text-[12px] font-semibold uppercase tracking-wider text-neutral-300">Parts</span>
        <span className="text-[12px] text-neutral-500">{listed.length}</span>
      </div>
      <div className="flex flex-col">
        {listed.map((c) => (
          <ComponentRowV4 key={c.id} mask={mask} comp={c} name={partName(c)} first={c.id === listed[0]?.id} />
        ))}
      </div>
    </section>
  );
}

// Version 5 ("how Apple might do it"): no list to manage. Click anything in
// the photo to mask it; the masks sit in a glass dock under the photo, each
// shown as the photo through its mask. Above the dock, a small capsule holds
// what you can do to the selected mask, and turns into the tool's own status
// (what to do, Done / Cancel) while you draw. The side panel keeps the sliders.

// Same surface as the app's floating bars (brush toolbar, Masks card).
const glass = "border border-[#303030] bg-[#1c1c1c] shadow-xl shadow-black/40";
const DOCK_TOOLS: ToolKind[] = ["brush", "linear", "radial", "object"];

/** One mask in the dock: the photo seen through it, framed on the mask
 *  itself (so a face or a sky reads at a glance, not a dark whole photo). */
function DockTile({ mask, size }: { mask: Pick<Mask, "components" | "inverted">; size: number }) {
  const a = usePhotoAspect();
  const { ui } = useMaskStore();
  const b = mask.components.length ? maskBounds(mask, a) : null;
  // Square view in photo units (height = 1, width = a): the mask's box plus a margin.
  const fit = Math.min(a, 1);
  const cx = b ? ((b.x0 + b.x1) / 2) * a : a / 2;
  const cy = b ? (b.y0 + b.y1) / 2 : 0.5;
  const e = b ? Math.min(fit, Math.max(0.18, Math.max((b.x1 - b.x0) * a, b.y1 - b.y0) * 1.15)) : fit;
  const s = size / e;
  const left = Math.min(0, Math.max(size - a * s, size / 2 - cx * s));
  const top = Math.min(0, Math.max(size - s, size / 2 - cy * s));
  const box: CSSProperties = {
    left,
    top,
    width: a * s,
    height: s,
    backgroundImage: ui.src ? `url("${ui.src}")` : undefined,
    backgroundSize: "100% 100%",
  };
  return (
    <div className="relative overflow-hidden bg-black" style={{ width: size, height: size }}>
      <div className="absolute" style={{ ...box, filter: "grayscale(1) brightness(0.22)" }} />
      {b && <div className="absolute" style={{ ...box, ...maskImageStyle(maskUrl(mask, a)) }} />}
    </div>
  );
}


/** A mask at a glance: the whole photo (never zoomed in), dimmed and grey,
 *  with the mask's area in full colour — so it says where the mask is, and
 *  two masks of the same thing still look different. */
function FrameThumb({ mask, height }: { mask: Pick<Mask, "components" | "inverted">; height: number }) {
  const a = usePhotoAspect();
  const { ui } = useMaskStore();
  const w = Math.round(height * Math.min(1.6, Math.max(0.7, a)));
  const photo: CSSProperties = {
    position: "absolute",
    inset: 0,
    backgroundImage: ui.src ? `url("${ui.src}")` : undefined,
    backgroundSize: "100% 100%",
  };
  return (
    <div className="relative shrink-0 overflow-hidden rounded-[5px] bg-black shadow-[inset_0_0_0_1px_rgba(255,255,255,0.08)]" style={{ width: w, height }}>
      <div style={{ ...photo, filter: "grayscale(1) brightness(0.3)" }} />
      {mask.components.length > 0 && <div style={{ ...photo, ...maskImageStyle(maskUrl(mask, a)) }} />}
    </div>
  );
}

/** A dock item: a 32px square (a mask's tile, or an icon); its name shows on hover. */
function DockItem({
  label,
  onClick,
  children,
  selected,
  dim,
  dashed,
  btnRef,
  hoverId,
  onDoubleClick,
  onRemove,
  onContextMenu,
}: {
  onDoubleClick?: () => void;
  /** A mask: a × on hover removes it. */
  onRemove?: () => void;
  onContextMenu?: (e: React.MouseEvent) => void;
  label: string;
  onClick: (e: React.MouseEvent<HTMLButtonElement>) => void;
  children: ReactNode;
  selected?: boolean;
  dim?: boolean;
  dashed?: boolean;
  btnRef?: React.Ref<HTMLButtonElement>;
  /** A mask: spotlit on the photo while the pointer is on it. */
  hoverId?: string;
}) {
  return (
    <div className="group/tile relative shrink-0">
      <IconTooltip label={label}>
        <button
          ref={btnRef}
          type="button"
          aria-label={label}
          aria-pressed={selected}
          onClick={onClick}
          onDoubleClick={onDoubleClick}
          onContextMenu={onContextMenu}
          onPointerEnter={hoverId ? () => setDockHover(hoverId) : undefined}
          onPointerLeave={hoverId ? () => setDockHover(null) : undefined}
          onFocus={hoverId ? () => setDockHover(hoverId) : undefined}
          onBlur={hoverId ? () => setDockHover(null) : undefined}
          className={`flex h-8 w-8 shrink-0 items-center justify-center overflow-hidden rounded-sm outline-none transition-[box-shadow,background-color,color] ${
            selected
              ? "shadow-[0_0_0_1px_#1c1c1c,0_0_0_2px_#e2e2e2]"
              : dashed
                ? "border border-transparent text-[#ababab] hover:bg-white/5 hover:text-white"
                : "ring-1 ring-white/10 hover:ring-[#5e5e5e]"
          } ${dim ? "opacity-40" : ""}`}
        >
          {children}
        </button>
      </IconTooltip>
      {onRemove && (
        <button
          type="button"
          aria-label={`Delete ${label.split("·")[0].trim()}`}
          title="Delete mask"
          onClick={(e) => {
            e.stopPropagation();
            onRemove();
          }}
          className="absolute -right-1 -top-1 z-10 flex h-4 w-4 items-center justify-center rounded-full border border-[#303030] bg-[#2a2a2a] text-[#e2e2e2] opacity-0 shadow-md transition-opacity hover:bg-[#ff453a] hover:text-white group-hover/tile:opacity-100 focus-visible:opacity-100"
        >
          <X size={8} weight="bold" />
        </button>
      )}
    </div>
  );
}



type DockMenu = "new" | "add" | "subtract" | "more" | "overflow" | "ai" | "grad" | "overlay" | "extra" | "mask";
/** Past this many masks the dock keeps the rest in a "+N" stack. */
const DOCK_MAX = 8;
/** Masking's own keys for a new mask with each tool (MaskLayer). */
const TOOL_KEY: Partial<Record<ToolKind, string>> = { brush: "⇧B", linear: "⇧M", radial: "⇧R", subject: "⇧S" };


/** The message line ("Deleted Person 2 · Undo") — above Version 5's dock, or
 *  on its own at the foot of the photo in Version 6. */
function ToastView({ className }: { className: string }) {
  const toast = useDockToast();
  if (!toast) return null;
  return (
    <div
      key={toast.id}
      role="status"
      onPointerDown={(e) => e.stopPropagation()}
      onMouseDown={(e) => e.stopPropagation()}
      className={`${toast.action ? "pointer-events-auto" : "pointer-events-none"} flex items-center gap-2 whitespace-nowrap rounded px-3 py-1.5 text-[12px] ${glass} ${className}`}
      style={{ animation: "as-dock-pop 180ms cubic-bezier(.2,.8,.2,1)" }}
    >
      <style>{`@keyframes as-dock-pop{from{opacity:0;transform:translateY(4px)}to{opacity:1;transform:none}}`}</style>
      {toast.info ? (
        <span className="h-1.5 w-1.5 rounded-full bg-[#ababab]" />
      ) : (
        <Check size={13} weight="bold" className="text-[#e2e2e2]" />
      )}
      <span className="text-[#e2e2e2]">{toast.text}</span>
      {toast.hint && <span className="text-[#777]">{toast.hint}</span>}
      {toast.action && (
        <button
          type="button"
          onClick={() => {
            const run = toast.action!.run;
            clearDockToast();
            run();
          }}
          className="-my-0.5 -mr-1 ml-1 rounded-sm border border-[#5e5e5e] bg-white/10 px-2 py-0.5 text-[12px] font-medium text-white hover:bg-white/15"
        >
          {toast.action.label}
        </button>
      )}
    </div>
  );
}

/** Version 6: no dock, so its messages sit at the foot of the photo. */
export function MaskToast() {
  const v = useMaskVersionId();
  if (v !== 6) return null;
  return (
    <div className="pointer-events-none absolute inset-x-0 bottom-4 z-20 flex justify-center">
      <ToastView className="" />
    </div>
  );
}

// One part on its own, for its picture (a stable array per part, so the
// mask canvas cache holds).
const partAlone = new WeakMap<Component, Component[]>();
const alone = (c: Component) => {
  let a = partAlone.get(c);
  if (!a) partAlone.set(c, (a = [{ ...c, mode: "add", invert: false }]));
  return a;
};

/** Version 5: the selected mask's parts, in a small strip above the dock.
 *  Click one to work on it; a part taken away shows a minus. */
function DockParts({ mask }: { mask: Mask }) {
  const { ui } = useMaskStore();
  const parts = mask.components;
  // One part is the mask itself: nothing to choose between.
  if (parts.length < 2) return null;
  const name = (c: Component) => {
    const same = parts.filter((x) => x.label === c.label);
    return same.length > 1 ? `${c.label} ${same.indexOf(c) + 1}` : c.label;
  };
  const partOn = !maskFocused() ? ui.selComp : null;
  return (
    <div
      onPointerDown={(e) => e.stopPropagation()}
      onMouseDown={(e) => e.stopPropagation()}
      className={`pointer-events-auto flex h-8 items-center gap-0.5 whitespace-nowrap rounded px-0.5 ${glass}`}
    >
      {/* The whole mask, or one of its parts: what Add, Subtract and the sliders work on. */}
      <IconTooltip label="Work on the whole mask">
        <button
          type="button"
          aria-pressed={!partOn}
          onClick={() => maskActions.select(mask.id, null, "mask")}
          className={`flex h-6 items-center rounded-sm border px-2 text-[12px] transition-colors ${
            !partOn ? "border-[#5e5e5e] bg-white/10 text-white" : "border-transparent text-[#ababab] hover:bg-white/5 hover:text-white"
          }`}
        >
          Whole mask
        </button>
      </IconTooltip>
      <span className="mx-0.5 h-4 w-px bg-[#303030]" />
      {parts.map((c) => {
        const on = partOn === c.id;
        return (
          <div key={c.id} className="group/part relative">
            <IconTooltip label={`${c.mode === "subtract" ? "Subtracting" : "Adding"} ${name(c)}`}>
              <button
                type="button"
                aria-pressed={on}
                onClick={() => maskActions.select(mask.id, c.id, "part")}
                className={`flex h-6 items-center gap-1.5 rounded-sm border pl-0.5 pr-2 text-[12px] transition-colors ${
                  on ? "border-[#5e5e5e] bg-white/10 text-white" : "border-transparent text-[#ababab] hover:bg-white/5 hover:text-white"
                }`}
              >
                <span className="relative overflow-hidden rounded-[3px]">
                  <DockTile mask={{ components: alone(c), inverted: false }} size={18} />
                  {c.mode === "subtract" && (
                    <span className="absolute inset-0 flex items-center justify-center bg-black/55 text-white">
                      <Minus size={9} weight="bold" />
                    </span>
                  )}
                </span>
                {name(c)}
              </button>
            </IconTooltip>
            {(
              <button
                type="button"
                aria-label={`Remove ${name(c)}`}
                title={`Remove ${name(c)}`}
                onClick={() => removePartWithUndo(mask.id, c.id)}
                className="absolute -right-1 -top-1 z-10 flex h-4 w-4 items-center justify-center rounded-full border border-[#303030] bg-[#2a2a2a] text-[#e2e2e2] opacity-0 shadow-md transition-opacity hover:bg-[#ff453a] hover:text-white group-hover/part:opacity-100 focus-visible:opacity-100"
              >
                <X size={8} weight="bold" />
              </button>
            )}
          </div>
        );
      })}
    </div>
  );
}

/** Version 5, no masks yet: the start, on the photo itself. Select Subject
 *  first (the common case, filled), the other AI selections as named
 *  buttons (nothing is detected until one is picked, so no previews), then
 *  the drawing tools as icons. */
/** Version 5's bar: a text button (words first, the icon beside them). */
const wordBtn = (on = false, dim = false) =>
  `flex h-8 shrink-0 items-center gap-1.5 rounded-[8px] px-2.5 text-[12px] transition-colors ${
    dim ? "cursor-default text-[#5e5e5e]" : on ? "bg-white/[0.12] text-white" : "text-[#e2e2e2] hover:bg-white/[0.06]"
  } disabled:cursor-default`;
/** The one bright button a state has (Select Subject, Done). */
const brightBtn =
  "flex h-8 shrink-0 items-center gap-1.5 rounded-[8px] bg-[#e2e2e2] px-3 text-[12px] font-medium text-[#1c1c1c] transition-colors hover:bg-white disabled:opacity-60";
const barDivider = <div className="mx-1 h-5 w-px shrink-0 bg-[#303030]" />;
const spinner = (dark = false) => (
  <span className={`h-3 w-3 shrink-0 animate-spin rounded-full border-[1.5px] border-t-transparent ${dark ? "border-[#1c1c1c]" : "border-[#777]"}`} />
);
/** The less-used tools, behind "More". */
const MORE_TOOLS: ToolKind[] = ["object", "landscape", "color", "luminance", "depth"];
/** The bar's width never changes, so nothing on it moves between states. */
const BAR_W = 720;

/** A number you drag sideways to change (Size 25), as in pro apps — no panel to open. */
function ScrubNumber({ label, value, min, max, onChange, narrowHide = false }: { label: string; value: number; min: number; max: number; onChange: (n: number) => void; narrowHide?: boolean }) {
  const start = (e: React.PointerEvent) => {
    e.preventDefault();
    const x0 = e.clientX;
    const v0 = value;
    const prev = document.body.style.cursor;
    document.body.style.cursor = "ew-resize";
    const move = (ev: PointerEvent) => onChange(Math.min(max, Math.max(min, Math.round(v0 + (ev.clientX - x0) / 2))));
    const up = () => {
      document.body.style.cursor = prev;
      window.removeEventListener("pointermove", move);
      window.removeEventListener("pointerup", up);
    };
    window.addEventListener("pointermove", move);
    window.addEventListener("pointerup", up);
  };
  return (
    <IconTooltip label={`Drag left or right to change ${label.toLowerCase()}`}>
      <button type="button" onPointerDown={start} className={`flex h-8 shrink-0 cursor-ew-resize items-center gap-1.5 rounded-[8px] px-2 text-[12px] text-[#ababab] transition-colors hover:bg-white/[0.06] ${narrowHide ? "@max-[600px]:hidden" : ""}`}>
        {label}
        <span className="min-w-[2.5ch] text-left font-medium tabular-nums text-white">{value}</span>
      </button>
    </IconTooltip>
  );
}

/** A mask on the bar: its picture and its name, like a row of Lightroom's list. */
function MaskChip({
  mask,
  title,
  on,
  renaming,
  onSelect,
  onRename,
  onRenamed,
  onMenu,
  compact = false,
  menuOpen = false,
  chipRef,
}: {
  /** The selected chip's menu is open (its caret flips). */
  menuOpen?: boolean;
  chipRef?: React.Ref<HTMLDivElement>;
  mask: Mask;
  title: string;
  /** Picture only (its name on hover): while you start a new mask. */
  compact?: boolean;
  on: boolean;
  renaming: boolean;
  onSelect: () => void;
  onRename: () => void;
  onRenamed: (v: string | null) => void;
  onMenu: (e: React.MouseEvent) => void;
}) {
  return (
    <div
      ref={chipRef}
      onPointerEnter={() => setDockHover(mask.id)}
      onPointerLeave={() => setDockHover(null)}
      title={compact ? title : undefined}
      className={`flex h-9 max-w-[150px] shrink-0 items-center gap-2 rounded-[8px] ${compact ? "px-1" : "pl-1 pr-2.5 @max-[600px]:pr-1"} text-[12px] transition-colors ${
        on ? "bg-white/[0.12] text-white shadow-[inset_0_0_0_1px_#5e5e5e]" : "text-[#cfcfcf] hover:bg-white/[0.06]"
      } ${mask.hidden ? "text-[#777]" : ""}`}
    >
      <button type="button" aria-label={`Select ${title}`} onClick={onSelect} onDoubleClick={onRename} onContextMenu={onMenu} className="relative">
        <FrameThumb mask={mask} height={26} />
        {mask.hidden && (
          <span className="absolute inset-0 flex items-center justify-center rounded-[5px] bg-black/50 text-white/80">
            <EyeSlash size={12} weight="bold" />
          </span>
        )}
      </button>
      {compact ? null : renaming ? (
        <input
          autoFocus
          defaultValue={title}
          onFocus={(e) => e.currentTarget.select()}
          onBlur={(e) => onRenamed(e.currentTarget.value.trim() || null)}
          onKeyDown={(e) => {
            e.stopPropagation();
            if (e.key === "Enter") e.currentTarget.blur();
            if (e.key === "Escape") onRenamed(null);
          }}
          className="h-6 w-[84px] rounded-sm border border-[#5e5e5e] bg-black/40 px-1 text-[12px] text-white outline-none"
        />
      ) : (
        <button
          type="button"
          title={on ? "Mask menu  ·  double-click to rename" : title}
          aria-haspopup={on ? "menu" : undefined}
          aria-expanded={on ? menuOpen : undefined}
          onClick={onSelect}
          onDoubleClick={onRename}
          onContextMenu={onMenu}
          className="flex min-w-0 items-center gap-1.5 text-left @max-[600px]:hidden"
        >
          <span className="truncate">{title}</span>
          {/* The selected mask opens its menu (like a Finder pop-up). */}
          {on && <CaretUp size={9} weight="bold" className={`shrink-0 text-[#8a8a8a] transition-transform ${menuOpen ? "rotate-180" : ""}`} />}
        </button>
      )}
    </div>
  );
}

/** Where you start: what the AI can select (Select Subject first and bright),
 *  then drawing. Every choice makes a new mask in one click. */
function StartChoices({ bright, compact = false, onMenu, menuOpen, refs }: { bright: boolean; compact?: boolean; onMenu: (k: DockMenu, e: React.MouseEvent<HTMLButtonElement>) => void; menuOpen: DockMenu | null; refs: Record<string, React.RefObject<HTMLButtonElement | null>> }) {
  useMaskStore(); // re-render as the AI finishes
  const ai = aiMasksOf() ?? [];
  const pending = aiPending();
  const [noSky, setNoSky] = useState(false);
  const find = (k: ToolKind) => ai.find((m) => m.kind === k);
  const subject = find("subject");
  const sky = find("sky");
  const background = find("background");
  const people = ai.some((m) => m.group === "people");
  const choice = (kind: ToolKind, label: string, wait: boolean, off: boolean, run: () => void) => (
    <IconTooltip key={kind} label={off ? `No ${label.toLowerCase()} found in this photo` : `Mask the ${label.toLowerCase()}`}>
      <button type="button" disabled={wait} aria-disabled={off} onClick={off ? undefined : run} className={wordBtn(false, off)}>
        {wait ? spinner() : <span className={off ? "" : "text-[#ababab]"}>{ICON[kind]}</span>}
        <span className="@max-[640px]:hidden">{off && kind === "sky" ? "No sky" : label}</span>
      </button>
    </IconTooltip>
  );
  return (
    <div className="flex items-center gap-0.5">
      <IconTooltip label="Mask the main subject  ·  ⇧S">
        <button type="button" disabled={pending.subject} onClick={() => subject && pickAi(subject)} className={bright ? brightBtn : wordBtn()}>
          {pending.subject ? spinner(bright) : <span className={bright ? "" : "text-[#ababab]"}>{ICON.subject}</span>}
          <span><span className="@max-[480px]:hidden">Select </span>Subject</span>
        </button>
      </IconTooltip>
      {choice("sky", "Sky", pending.land, noSky, () => (sky ? pickAi(sky) : setNoSky(true)))}
      {choice("background", "Background", pending.subject, false, () => background && pickAi(background))}
      {choice("people", "People", pending.people, !pending.people && !people, () => void startTool("people", "add", "new"))}
      {barDivider}
      <IconTooltip label="Brush  ·  ⇧B">
        <button type="button" aria-label="Brush" onClick={() => void startTool("brush", "add", "new")} className={wordBtn()}>
          <span className="text-[#ababab]">{ICON.brush}</span>
          {!compact && <span className="@max-[640px]:hidden">Brush</span>}
        </button>
      </IconTooltip>
      <IconTooltip label="Linear or Radial Gradient">
        <button ref={refs.grad} type="button" aria-label="Gradient" aria-expanded={menuOpen === "grad"} onClick={(e) => onMenu("grad", e)} className={wordBtn(menuOpen === "grad")}>
          <span className="text-[#ababab]">{ICON.linear}</span>
          {!compact && <span className="@max-[640px]:hidden">Gradient</span>}
          <CaretDown size={8} weight="bold" className="text-[#777]" />
        </button>
      </IconTooltip>
      <IconTooltip label="Object, Landscape, Colour Range, Luminance, Depth">
        <button ref={refs.extra} type="button" aria-label="More tools" aria-expanded={menuOpen === "extra"} onClick={(e) => onMenu("extra", e)} className={wordBtn(menuOpen === "extra")}>
          {compact ? (
            <DotsThree size={16} weight="bold" />
          ) : (
            <>
              <DotsThree size={16} weight="bold" className="hidden @max-[640px]:block" />
              <span className="@max-[640px]:hidden">More</span>
              <CaretDown size={8} weight="bold" className="text-[#777] @max-[640px]:hidden" />
            </>
          )}
        </button>
      </IconTooltip>
    </div>
  );
}

/** Version 5: People / Landscape chosen on the bar itself (nothing in the side
 *  panel). The choices sit in the bar; a picked person's parts sit just above;
 *  Create (or Add to …) on the right says exactly what will happen. */
function PickBar() {
  const { ui } = useMaskStore();
  const people = ui.peoplePicker;
  const [focus, setFocus] = useState<string | null>(null);
  useEffect(() => () => maskActions.pickHover(null), []);
  const sel = people ? ui.peopleSel : (ui.landSel as string[]);
  const count = sel.length;
  const masks = masksOf(ui.photo);
  const forNew = !ui.tool || ui.tool.target === "new";
  const canSplit = forNew && count > 1;
  const separate = canSplit && ui.peopleSeparate;
  const target = !forNew ? masks.find((m) => m.id === ui.tool?.target) : undefined;
  const action = !forNew
    ? `${ui.tool?.mode === "subtract" ? "Subtract from" : "Add to"} ${target ? maskTitle(target, masks) : "mask"}`
    : separate
      ? `Create ${count} masks`
      : "Create mask";
  const create = () => (people ? commitPeople(ui.peopleSel) : commitLandscape(ui.landSel));
  const toggle = (key: string, on: boolean) => {
    if (sel.includes(key) !== on) people ? maskActions.togglePerson(key) : maskActions.toggleLand(key as Parameters<typeof maskActions.toggleLand>[0]);
  };
  const chip = (key: string, label: string, thumb: ReactNode, on: boolean, onClick: () => void) => (
    <button
      key={key}
      type="button"
      aria-pressed={on}
      onMouseEnter={() => maskActions.pickHover(key)}
      onMouseLeave={() => maskActions.pickHover(null)}
      onClick={() => {
        onClick();
        maskActions.pickHover(null);
      }}
      className={`flex h-9 shrink-0 items-center gap-2 rounded-full pl-1 pr-3 text-[12px] transition-colors ${
        on ? "bg-white/[0.14] text-white shadow-[inset_0_0_0_1px_#7a7a7a]" : "text-[#cfcfcf] hover:bg-white/[0.06]"
      }`}
    >
      {thumb}
      {label}
      {on && <Check size={12} weight="bold" className="text-white" />}
    </button>
  );

  const ps = people ? peopleOf().filter((p) => !ui.peopleOnly || p.id === ui.peopleOnly) : [];
  const land = people ? [] : landOf();
  // The person whose parts show above: the one last touched, else the first picked.
  const shownPerson = ps.find((p) => p.id === focus) ?? ps.find((p) => sel.some((k) => k === p.id || k.startsWith(`${p.id}:`))) ?? null;
  const empty = people ? ps.length === 0 : land.length === 0;

  return (
    <>
      {/* Parts of a person, above the bar: tick one to mask just that. */}
      {shownPerson && shownPerson.parts.length > 0 && (
        <div className="absolute bottom-[calc(100%+8px)] left-1/2 -translate-x-1/2">
          <div className={`pointer-events-auto flex h-10 items-center gap-0.5 whitespace-nowrap rounded-[12px] px-1.5 ${glass}`}>
            <span className="px-2 text-[11px] text-[#8a8a8a]">Just part of {shownPerson.name}:</span>
            {shownPerson.parts.map((x) => {
              const key = `${shownPerson.id}:${x.key}`;
              const on = sel.includes(key);
              return (
                <button
                  key={key}
                  type="button"
                  aria-pressed={on}
                  onMouseEnter={() => maskActions.pickHover(key)}
                  onMouseLeave={() => maskActions.pickHover(null)}
                  onClick={() => {
                    toggle(shownPerson.id, false);
                    toggle(key, !on);
                  }}
                  className={`flex h-7 items-center gap-1 rounded-full px-2.5 text-[12px] transition-colors ${
                    on ? "bg-white/[0.14] text-white shadow-[inset_0_0_0_1px_#7a7a7a]" : "text-[#cfcfcf] hover:bg-white/[0.06]"
                  }`}
                >
                  {x.label}
                  {on && <Check size={11} weight="bold" />}
                </button>
              );
            })}
          </div>
        </div>
      )}
      <span className="flex shrink-0 items-center gap-1.5 px-2 text-[12px] text-[#8a8a8a]">
        {people ? <UsersThree size={15} /> : <Mountains size={15} />}
        <span className="@max-[600px]:hidden">{people ? "Who?" : "Which?"}</span>
      </span>
      <div className="flex min-w-0 flex-1 items-center gap-1 overflow-x-auto [scrollbar-width:none]">
        {empty && <span className="px-2 text-[12px] text-[#8a8a8a]">{people ? "No people found in this photo" : "No landscape found in this photo"}</span>}
        {ps.map((p) => {
          const keys = p.parts.map((x) => `${p.id}:${x.key}`);
          const whole = sel.includes(p.id);
          return chip(
            p.id,
            p.name,
            <AreaThumb areaKey={p.id} mask={areaMask(p.id, p.ref, "people")} size={28} round />,
            whole,
            () => {
              setFocus(p.id);
              keys.forEach((k) => toggle(k, false));
              toggle(p.id, !whole);
            },
          );
        })}
        {land.map((x) =>
          chip(x.key, x.label, <AreaThumb areaKey={x.key} mask={areaMask(x.key, x.ref, "landscape")} size={28} round />, sel.includes(x.key), () => toggle(x.key, !sel.includes(x.key))),
        )}
      </div>
      <div className="flex shrink-0 items-center gap-1 pl-1">
        {canSplit && (
          <IconTooltip label={separate ? "Each becomes its own mask" : "All of them in one mask"}>
            <button type="button" onClick={() => maskActions.peopleSeparate(!separate)} className={wordBtn(false)}>
              {separate ? "Separate" : "Together"}
              <CaretDown size={8} weight="bold" className="text-[#777]" />
            </button>
          </IconTooltip>
        )}
        <IconTooltip label="Cancel  ·  Esc">
          <button type="button" onClick={cancelTool} className={wordBtn()}>
            Cancel
          </button>
        </IconTooltip>
        <button type="button" disabled={!count} onClick={create} className={`${brightBtn} disabled:bg-white/10 disabled:text-[#777] disabled:opacity-100`}>
          {count ? action : "Pick one"}
        </button>
      </div>
    </>
  );
}

export function MaskDock() {
  const apple = useMaskApple();
  const { ui, masks } = useMaskStore();
  const [menu, setMenu] = useState<{ kind: DockMenu; x: number; y: number; ctx?: boolean } | null>(null);
  const [renaming, setRenaming] = useState(false);
  const refs = {
    new: useRef<HTMLButtonElement>(null),
    add: useRef<HTMLButtonElement>(null),
    subtract: useRef<HTMLButtonElement>(null),
    more: useRef<HTMLButtonElement>(null),
    overflow: useRef<HTMLButtonElement>(null),
    ai: useRef<HTMLButtonElement>(null),
    grad: useRef<HTMLButtonElement>(null),
    overlay: useRef<HTMLButtonElement>(null),
    extra: useRef<HTMLButtonElement>(null),
    mask: useRef<HTMLButtonElement>(null),
  };
  // The selected mask's chip: its menu opens from it.
  const chipRef = useRef<HTMLDivElement>(null);
  // The row of masks scrolls (no "+N" hiding any); its edges fade where more are.
  const rowRef = useRef<HTMLDivElement>(null);
  const [edges, setEdges] = useState({ l: false, r: false });
  useEffect(() => {
    const el = rowRef.current;
    if (!el) return;
    const read = () => {
      const l = el.scrollLeft > 2;
      const r = el.scrollLeft + el.clientWidth < el.scrollWidth - 2;
      // Only when it changes: this runs after every render.
      setEdges((e) => (e.l === l && e.r === r ? e : { l, r }));
    };
    read();
    el.addEventListener("scroll", read);
    const ro = new ResizeObserver(read);
    ro.observe(el);
    return () => {
      el.removeEventListener("scroll", read);
      ro.disconnect();
    };
  });
  // The selected mask always comes into view.
  useEffect(() => {
    const row = rowRef.current;
    const chip = chipRef.current;
    if (!row || !chip) return;
    const r = row.getBoundingClientRect();
    const c = chip.getBoundingClientRect();
    if (c.left < r.left + 24) row.scrollBy({ left: c.left - r.left - 24, behavior: "smooth" });
    else if (c.right > r.right - 24) row.scrollBy({ left: c.right - r.right + 24, behavior: "smooth" });
  }, [ui.selMask, masks.length]);
  const rowFade = `linear-gradient(to right, ${edges.l ? "transparent" : "#000"}, #000 ${edges.l ? "24px" : "0"}, #000 calc(100% - ${edges.r ? "24px" : "0px"}), ${edges.r ? "transparent" : "#000"})`;
  // The same brush settings the side panel's brush toolbar uses.
  const brush = useMaskBrush(true);
  const toast = useDockToast();
  useEffect(() => () => setDockHover(null), []);
  useEffect(() => setRenaming(false), [ui.selMask]);
  if (!apple) return null;

  const ai = aiMasksOf();
  const picking = ui.peoplePicker || ui.landPicker;
  const sel = masks.find((m) => m.id === ui.selMask) ?? null;
  const pendingNew = !!ui.tool && ui.tool.target === "new" && !picking;
  const toolTarget = ui.tool && ui.tool.target !== "new" ? (masks.find((m) => m.id === ui.tool!.target) ?? null) : null;
  // Painting a brush part / refining an object part that's selected (no tool picked).
  const partTool = !ui.tool && sel ? (brushArmed() ? "brush" : objectArmed() ? "object" : null) : null;
  const toolKind = (ui.tool?.kind ?? partTool) as ToolKind | null;
  // Masks by name: 3 beside a selected mask's actions, else 5; the rest behind
  // "+N" (the selected one always shown). Fits the fixed bar.
  const CHIPS = sel ? 3 : 5;
  const shown = (() => {
    if (masks.length <= CHIPS) return masks;
    const head = masks.slice(0, CHIPS - 1);
    if (sel && !head.includes(sel)) head[head.length - 1] = sel;
    return head;
  })();
  const overflow = masks.filter((m) => !shown.includes(m));

  const open = (kind: DockMenu, e: React.MouseEvent<HTMLButtonElement>) => {
    const r = e.currentTarget.getBoundingClientRect();
    setMenu(menu?.kind === kind ? null : { kind, x: kind === "more" ? r.right - 180 : kind === "new" ? r.left : r.left, y: r.top - 8 });
  };
  const stop = {
    onPointerDown: (e: React.PointerEvent) => e.stopPropagation(),
    onMouseDown: (e: React.MouseEvent) => e.stopPropagation(),
    onWheel: (e: React.WheelEvent) => e.stopPropagation(),
  };
  // Where a tool from a menu goes: the selected mask (Add / Subtract), else a new one.
  const aimAt = (k: ToolKind, mode: Mode = "add") => {
    setMenu(null);
    void startTool(k, mode, sel && menu && (menu.kind === "add" || menu.kind === "subtract") ? sel.id : "new");
  };

  // One quiet line above the bar: what you can do next, in plain words.
  const hint = (() => {
    if (picking) return null;
    if (toolKind === "brush") return "Paint over the photo  ·  hold ⌥ to erase  ·  [ ] changes size";
    if (toolKind === "object") return ui.objectMode === "brush" ? TOOL_HINT.objectBrush : TOOL_HINT.object;
    if (toolKind) return TOOL_HINT[toolKind] ?? null;
    if (!masks.length) return "Start a mask with New";
    if (!sel) return "Pick a mask to adjust it, or start another with New";
    return `Adjust ${maskTitle(sel, masks)} with the sliders on the right`;
  })();

  let bar: ReactNode;
  if (picking) {
    bar = <PickBar />;
  } else if (toolKind) {
    // Drawing: the bar is the tool — what it is, how it paints, its numbers, Done.
    const painting = toolKind === "brush";
    const object = toolKind === "object";
    const into = toolTarget ?? (partTool ? sel : null);
    const subtracting = ui.tool?.mode === "subtract";
    const rows = brush.rows ?? [
      { label: "Size", value: brush.size, min: 1, max: 200, onChange: (n: number) => brush.setSize(n) },
      { label: "Feather", value: brush.feather, min: 0, max: 100, onChange: brush.setFeather },
      { label: "Opacity", value: brush.opacity, min: 1, max: 100, onChange: brush.setOpacity },
    ];
    bar = (
      <>
        <div className="flex min-w-0 shrink items-center gap-2 px-2 text-[12px]">
          <span className="text-[#ababab]">{ICON[toolKind]}</span>
          <span className="truncate font-medium text-white @max-[480px]:hidden">{TOOL_LABEL[toolKind]}</span>
          <span className="truncate text-[#8a8a8a] @max-[640px]:hidden">
            {into ? `${subtracting ? "subtracting from" : "on"} ${maskTitle(into, masks)}` : "new mask"}
          </span>
        </div>
        {(painting || object) && (
          <>
            {barDivider}
            <div className="flex shrink-0 rounded-[8px] bg-white/[0.05] p-0.5">
              {(["add", "subtract"] as const).map((m) => (
                <IconTooltip key={m} label={brush.labels?.[m] ?? m}>
                  <button
                    type="button"
                    aria-pressed={brush.mode === m}
                    onClick={() => brush.mode !== m && brush.toggleMode(m)}
                    className={`flex h-7 items-center gap-1.5 rounded-[6px] px-2.5 text-[12px] transition-colors ${
                      brush.mode === m ? "bg-white/[0.12] text-white" : "text-[#ababab] hover:text-white"
                    }`}
                  >
                    {painting ? (m === "add" ? "Paint" : "Erase") : brush.names?.[m]}
                    {painting && m === "subtract" && <span className="text-[10px] text-[#777]">⌥</span>}
                  </button>
                </IconTooltip>
              ))}
            </div>
            {barDivider}
            {(painting ? rows : brush.rows ?? []).filter((r) => !(brush.hideSize && /Size/.test(r.label))).map((r) => (
              <ScrubNumber key={r.label} narrowHide={r.label === "Opacity"} label={r.label.replace("Brush ", "")} value={r.value} min={r.min} max={r.max} onChange={r.onChange} />
            ))}
            {painting && (
              <IconTooltip label="Clear these strokes">
                <button type="button" aria-label="Clear strokes" onClick={brush.clear} className={`${wordBtn()} w-8 justify-center px-0 @max-[480px]:hidden`}>
                  <ArrowCounterClockwise size={15} />
                </button>
              </IconTooltip>
            )}
          </>
        )}
        <div className="ml-auto flex shrink-0 items-center gap-1 pl-2">
          {pendingNew ? (
            <IconTooltip label="Cancel  ·  Esc">
              <button type="button" onClick={() => cancelTool()} className={wordBtn()}>
                Cancel
              </button>
            </IconTooltip>
          ) : (
            <IconTooltip label="Done  ·  Esc">
              <button type="button" onClick={() => (ui.tool ? cancelTool() : maskActions.select(sel?.id ?? null, null, "mask"))} className={brightBtn}>
                <Check size={13} weight="bold" />
                Done
              </button>
            </IconTooltip>
          )}
        </div>
      </>
    );
  } else {
    const chips = masks.length > 0 && (
      <div
        ref={rowRef}
        onWheel={(e) => {
          // A mouse wheel scrolls the row sideways.
          if (Math.abs(e.deltaY) > Math.abs(e.deltaX)) e.currentTarget.scrollLeft += e.deltaY;
        }}
        className="flex min-w-0 flex-1 items-center gap-1 overflow-x-auto scroll-smooth [scrollbar-width:none] [&::-webkit-scrollbar]:hidden"
        style={{ maskImage: rowFade, WebkitMaskImage: rowFade }}
      >
        {masks.map((m) => {
          const title = maskTitle(m, masks);
          return (
            <MaskChip
              key={m.id}
              mask={m}
              title={title}
              on={sel?.id === m.id}
              chipRef={sel?.id === m.id ? chipRef : undefined}
              menuOpen={menu?.kind === "mask"}
              renaming={renaming && sel?.id === m.id}
              onSelect={() => {
                if (sel?.id !== m.id) return maskActions.select(m.id, null, "mask");
                // Clicking the selected mask opens its menu, just above it.
                const r = chipRef.current?.getBoundingClientRect();
                if (r) setMenu(menu?.kind === "mask" ? null : { kind: "mask", x: r.left, y: r.top - 8 });
              }}
              onRename={() => {
                maskActions.select(m.id, null, "mask");
                setRenaming(true);
              }}
              onRenamed={(v) => {
                if (v && v !== title) maskActions.updateMask(m.id, { name: v });
                setRenaming(false);
              }}
              onMenu={(e) => {
                e.preventDefault();
                maskActions.select(m.id, null, "mask");
                setMenu({ kind: "mask", x: e.clientX, y: e.clientY - 4, ctx: true });
              }}
            />
          );
        })}
      </div>
    );
    if (!sel) {
      // Nothing selected: just your masks (no masks yet: no bar — New starts one).
      bar = masks.length ? chips : null;
    } else {
      const title = maskTitle(sel, masks);
      bar = (
        <>
          {chips}
          {barDivider}
          <IconTooltip label={`Add to ${title}`}>
            <button ref={refs.add} type="button" aria-expanded={menu?.kind === "add"} onClick={(e) => open("add", e)} className={wordBtn(menu?.kind === "add")}>
              <Plus size={12} weight="bold" />
              <span className="@max-[480px]:hidden">Add</span>
              <CaretDown size={8} weight="bold" className="text-[#777]" />
            </button>
          </IconTooltip>
          <IconTooltip label={`Subtract from ${title}`}>
            <button ref={refs.subtract} type="button" aria-expanded={menu?.kind === "subtract"} onClick={(e) => open("subtract", e)} className={wordBtn(menu?.kind === "subtract")}>
              <Minus size={12} weight="bold" />
              <span className="@max-[480px]:hidden">Subtract</span>
              <CaretDown size={8} weight="bold" className="text-[#777]" />
            </button>
          </IconTooltip>
          <div className="ml-auto flex shrink-0 items-center gap-0.5 pl-1">
            <IconTooltip label={sel.hidden ? `Show ${title}  ·  ⇧H` : `Hide ${title}  ·  ⇧H`}>
              <button type="button" aria-label={sel.hidden ? "Show mask" : "Hide mask"} aria-pressed={!!sel.hidden} onClick={() => toggleMaskHidden(sel.id)} className={`${wordBtn(!!sel.hidden)} w-8 justify-center px-0`}>
                {sel.hidden ? <EyeSlash size={16} /> : <Eye size={16} />}
              </button>
            </IconTooltip>
            <IconTooltip label="Rename, Duplicate, Invert, Delete">
              <button ref={refs.more} type="button" aria-label="More mask actions" aria-expanded={menu?.kind === "more"} onClick={(e) => open("more", e)} className={`${wordBtn(menu?.kind === "more")} w-8 justify-center px-0`}>
                <DotsThree size={18} weight="bold" />
              </button>
            </IconTooltip>
          </div>
        </>
      );
    }
  }

  const menuItems = (): MenuItem[] => {
    if (!menu) return [];
    if (menu.kind === "new") {
      // Every way to start a mask, in one place: AI first, then drawing.
      const go = (k: ToolKind) => () => {
        setMenu(null);
        if (ui.tool || picking) cancelTool();
        maskActions.select(null, null, "mask");
        void startTool(k, "add", "new");
      };
      const row = (k: ToolKind): MenuItem => ({ ...toolItem(k, go(k)), shortcut: TOOL_KEY[k] });
      return [
        { label: "Select with AI", heading: true, onClick: () => undefined },
        ...(["subject", "sky", "background", "people", "landscape"] as const).map(row),
        { label: "Draw", heading: true, onClick: () => undefined },
        ...(["brush", "linear", "radial", "object"] as const).map(row),
        { label: "Range", heading: true, onClick: () => undefined },
        ...(["color", "luminance", "depth"] as const).map(row),
      ];
    }
    if (menu.kind === "grad")
      return (["linear", "radial"] as const).map((k) => ({ label: TOOL_LABEL[k], icon: ICON[k], shortcut: TOOL_KEY[k], onClick: () => aimAt(k) }));
    if (menu.kind === "extra")
      return MORE_TOOLS.map((k) => (k === "landscape" ? toolItem(k, () => aimAt(k)) : { label: TOOL_LABEL[k], icon: ICON[k], shortcut: TOOL_KEY[k], onClick: () => aimAt(k) }));
    if (menu.kind === "overflow")
      return overflow.map((m) => {
        const i = masks.indexOf(m);
        return {
          label: maskTitle(m, masks) + (m.hidden ? " (hidden)" : ""),
          icon: <DockTile mask={m} size={20} />,
          shortcut: i < 9 ? `⌥${i + 1}` : undefined,
          onClick: () => maskActions.select(m.id, null, "mask"),
        };
      });
    if (!sel) return [];
    const title = maskTitle(sel, masks);
    if (menu.kind === "mask") {
      // Everything for this mask in one place: change what it covers, then the mask itself.
      const tools = (mode: Mode): MenuItem[] =>
        ADD_TOOLS.map((k) =>
          toolItem(k, () => {
            setMenu(null);
            void startTool(k, mode, sel.id);
          }),
        );
      return [
        { label: title, heading: true, onClick: () => undefined },
        { label: "Add to Mask", icon: <Plus size={16} weight="light" />, onClick: () => undefined, submenu: tools("add") },
        { label: "Subtract from Mask", icon: <Minus size={16} weight="light" />, onClick: () => undefined, submenu: tools("subtract") },
        { label: "Rename", icon: <PencilSimple size={16} weight="light" />, onClick: () => setRenaming(true) },
        { label: "Duplicate", icon: <Copy size={16} weight="light" />, shortcut: "⌘J", onClick: () => duplicateMaskNamed(sel.id) },
        { label: sel.hidden ? "Show Mask" : "Hide Mask", icon: sel.hidden ? <Eye size={16} weight="light" /> : <EyeSlash size={16} weight="light" />, shortcut: "⇧H", onClick: () => toggleMaskHidden(sel.id) },
        { label: sel.inverted ? "Uninvert" : "Invert", icon: <SelectionInverse size={16} weight="light" />, shortcut: "⇧I", onClick: () => toggleMaskInverted(sel.id) },
        { label: "Delete Mask", icon: <Trash size={16} weight="light" />, shortcut: "⌫", onClick: () => removeMaskWithUndo(sel.id) },
      ];
    }
    if (menu.kind === "more")
      return [
        { label: "Rename", icon: <PencilSimple size={16} weight="light" />, onClick: () => setRenaming(true) },
        { label: "Duplicate", icon: <Copy size={16} weight="light" />, shortcut: "⌘J", onClick: () => duplicateMaskNamed(sel.id) },
        { label: sel.hidden ? "Show Mask" : "Hide Mask", icon: sel.hidden ? <Eye size={16} weight="light" /> : <EyeSlash size={16} weight="light" />, shortcut: "⇧H", onClick: () => toggleMaskHidden(sel.id) },
        { label: sel.inverted ? "Uninvert" : "Invert", icon: <SelectionInverse size={16} weight="light" />, shortcut: "⇧I", onClick: () => toggleMaskInverted(sel.id) },
        { label: "Delete Mask", icon: <Trash size={16} weight="light" />, shortcut: "⌫", onClick: () => removeMaskWithUndo(sel.id) },
      ];
    const mode = menu.kind as Mode;
    return [
      { label: `${mode === "add" ? "Add to" : "Subtract from"} ${title}`, heading: true, onClick: () => undefined },
      ...ADD_TOOLS.map((k) => toolItem(k, () => aimAt(k, mode))),
    ];
  };

  return (
    <div className="@container pointer-events-none absolute inset-x-0 bottom-0 z-20 flex items-center justify-center px-3" style={{ height: DOCK_SPACE }}>
      {/* Above the bar: what just happened, else what to do next; then the
          selected mask's parts. */}
      <div className="absolute bottom-[calc(100%-2px)] left-1/2 flex -translate-x-1/2 flex-col items-center gap-1.5">
        {sel && !toolKind && !picking && <DockParts mask={sel} />}
        {toast ? (
          <ToastView className="" />
        ) : (
          hint && (
            <div key={hint} className="whitespace-nowrap rounded-full bg-black/55 px-3 py-1 text-[11px] text-white/75 backdrop-blur-sm animate-[as-dock-pop_.18s_ease-out]">
              {hint}
            </div>
          )
        )}
      </div>
      <div {...stop} className="pointer-events-auto flex max-w-full items-center gap-2">
        {/* New mask: always here, on its own, left of the bar (where you start). It puts down any
            tool and clears the selection, so the bar shows the start choices. */}
        <IconTooltip label="New mask  ·  Subject, Sky, People, Brush, Gradient…">
          <button
            ref={refs.new}
            type="button"
            aria-label="New mask"
            aria-haspopup="menu"
            aria-expanded={menu?.kind === "new"}
            onClick={(e) => open("new", e)}
            className={`flex h-12 shrink-0 items-center gap-1.5 rounded-[12px] px-4 text-[13px] font-medium transition-colors ${glass} ${
              menu?.kind === "new" ? "bg-[#2a2a2a] text-white" : "text-[#e2e2e2] hover:bg-[#262626] hover:text-white"
            }`}
          >
            <Plus size={14} weight="bold" />
            <span className="@max-[860px]:hidden">New</span>
            <CaretUp size={9} weight="bold" className={`text-[#8a8a8a] transition-transform ${menu?.kind === "new" ? "rotate-180" : ""}`} />
          </button>
        </IconTooltip>
        {bar && (
          <div className={`@container flex h-12 min-w-0 items-center gap-0.5 overflow-hidden rounded-[12px] px-1.5 ${glass}`} style={{ width: BAR_W }}>
            {bar}
          </div>
        )}
      </div>
      <style>{`@keyframes as-dock-pop{from{opacity:0;transform:translateY(4px)}to{opacity:1;transform:none}}`}</style>
      {menu && <FloatingMenu above at={menu} toggle={menu.kind === "mask" ? chipRef : refs[menu.kind]} onClose={() => setMenu(null)} items={menuItems()} />}
    </div>
  );
}

