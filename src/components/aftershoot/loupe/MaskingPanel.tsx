import { useEffect, useLayoutEffect, useRef, useState, type CSSProperties, type ReactNode } from "react";
import { createPortal } from "react-dom";
import {
  Cloud,
  CircleHalf,
  CaretDown,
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
  type ToolKind,
} from "./mask-store";
import { MaskBrushToolbar, maskImageStyle } from "./MaskLayer";
import { maskTitle } from "./region-pick";
import { MASK_VERSIONS, openMaskChooser, setMaskVersion, useMaskChooserOpen, useMaskLook, useMaskVersion, useMaskVersionId } from "./mask-version";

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
  const listShown = !picking && (masks.length > 0 || pendingNew);
  // Otherwise, once there are masks, the Masks list floats over the photo
  // (MaskListFloat); the panel keeps the tiles / pickers and the sliders.
  const floating = listShown && !v2;
  // The brush / object tool in use, if any — its controls show in the panel.
  const toolTitle =
    objectArmed()
      ? ui.objectMode === "brush"
        ? "Object Brush"
        : "Object Box"
      : brushArmed()
        ? "Brush"
        : null;

  return (
    <div className="flex flex-col gap-3">
      {listShown && v2 && <MaskListFloat docked />}
      {!listShown && (
        <section className="flex flex-col gap-3">
          <div className="flex h-6 items-center justify-between">
            <span className="text-[12px] font-semibold uppercase tracking-wider text-neutral-300">
              {look ? "Masks" : "Create Masks"}
            </span>
          </div>
          {masks.length === 0 && !ui.tool && !picking &&
            (look ? <MaskTilesV4 onPicked={() => undefined} /> : <MaskTiles onPicked={() => undefined} />)}
          {ui.peoplePicker && <PeoplePicker />}
          {ui.landPicker && <LandscapePicker />}
        </section>
      )}

      {/* Brush / Object tools: the toolbar that used to float on the photo,
          laid out in the panel (the Masks list floats there instead). */}
      {/* Only while that tool is in use (picked from Add / Subtract, or a brush
          part being edited): its own Add / Subtract, Reset and settings. */}
      {!picking && toolTitle && !v2 && (
        <section className={`flex flex-col gap-3 ${floating ? "" : "border-t border-white/5 pt-3"}`}>
          <MaskBrushToolbar docked title={toolTitle} />
        </section>
      )}

      {/* Tool settings section (Brush, Object, Radial, …) — hidden for now; the
          brush section above has them. */}
      {SHOW_TOOL_SETTINGS && !picking && <ToolOptions comp={sel.comp} maskId={sel.mask?.id ?? null} />}

      {/* While a new mask is pending, the old one's sliders would edit the wrong mask. */}
      {sel.mask && !pendingNew && !picking && (
        <AdjustingArea>
          <MaskSliders
            key={sel.mask.id}
            mask={sel.mask}
            // Nothing above it when the list floats and no brush / object section shows.
            first={floating && !(toolTitle && !v2) && !SHOW_TOOL_SETTINGS}
          />
        </AdjustingArea>
      )}
    </div>
  );
}

const FLOAT_MARGIN = 12;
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
      <div className="flex w-[680px] max-w-[calc(100%-24px)] flex-col gap-4 rounded-lg border border-white/[0.08] bg-[#1a1a1a] p-5 shadow-2xl shadow-black/50">
        <span className="text-[12px] font-semibold uppercase tracking-wider text-neutral-300">
          Choose masking version
        </span>
        <div className="grid grid-cols-4 gap-2">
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
 *  Masking tool is open and there is at least one mask (or one being made). */
export function MaskListFloat({ docked = false }: { docked?: boolean } = {}) {
  const { ui, masks } = useMaskStore();
  const version = useMaskVersion();
  const look = useMaskLook();
  const [addMenu, setAddMenu] = useState<{ x: number; y: number } | null>(null);
  const ai = aiMasksOf();
  // A tool picked for a new mask shows its row right away (Lightroom), before
  // anything is painted / dragged / detected. Pickers show their own UI.
  const pendingNew = !!ui.tool && ui.tool.target === "new" && !ui.peoplePicker && !ui.landPicker;
  const picking = ui.peoplePicker || ui.landPicker;
  // Movable: drag it by the Masks header, anywhere inside the canvas. Starts
  // top right; reopens where it was left (this session).
  const cardRef = useRef<HTMLDivElement>(null);
  const addBtn = useRef<HTMLButtonElement>(null);
  const [pos, setPosState] = useState(floatPos);
  const [dragging, setDragging] = useState(false);
  const drag = useRef<{ dx: number; dy: number } | null>(null);
  const setPos = (p: { x: number; y: number }) => {
    floatPos = p;
    setPosState(p);
  };
  if (picking || (masks.length === 0 && !pendingNew)) return null;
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
          : look
            ? "absolute z-30 flex max-h-[calc(100%-24px)] w-[288px] flex-col gap-2 overflow-y-auto rounded border border-[#303030] bg-[#1c1c1c] px-3 pb-3 pt-2 text-[#e2e2e2] shadow-xl"
            : "absolute z-30 flex max-h-[calc(100%-24px)] w-[264px] flex-col gap-3 overflow-y-auto rounded-lg border border-white/[0.08] bg-[#1a1a1a] p-3 shadow-2xl shadow-black/50"
      }
    >
      <section className="flex flex-col gap-3">
        <div
          onPointerDown={docked ? undefined : onHandleDown}
          onPointerMove={docked ? undefined : onHandleMove}
          onPointerUp={docked ? undefined : endDrag}
          onPointerCancel={docked ? undefined : endDrag}
          className={`flex ${look ? "h-8" : "h-6"} items-center justify-between ${
            docked ? "" : `touch-none select-none ${dragging ? "cursor-grabbing" : "cursor-grab"}`
          }`}
        >
          <span className="text-[12px] font-semibold uppercase tracking-wider text-neutral-300">
            Masks
            {look && masks.length > 0 && (
              <span className="ml-1.5 font-normal normal-case tracking-normal text-neutral-500">{masks.length}</span>
            )}
          </span>
          {masks.length > 0 && (
            <div className={`flex items-center ${look ? "gap-1.5" : "gap-3"}`}>
            {/* Show Overlay: an icon toggle in the header, beside Add (O). */}
            <IconTooltip label={ui.overlay.show ? "Hide overlay (O)" : "Show overlay (O)"}>
              <button
                type="button"
                aria-pressed={ui.overlay.show}
                onClick={() => maskActions.overlay({ show: !ui.overlay.show })}
                className={
                  look
                    ? `flex h-7 w-7 items-center justify-center rounded-sm border transition-colors ${
                        ui.overlay.show ? "border-[#5e5e5e] bg-white/10 text-white" : "border-transparent text-neutral-400 hover:bg-white/5 hover:text-white"
                      }`
                    : `rounded p-0.5 hover:bg-white/5 hover:text-white ${ui.overlay.show ? "bg-white/[0.08] text-white" : "text-neutral-400"}`
                }
              >
                {ui.overlay.show ? <Eye size={16} weight="light" /> : <EyeSlash size={16} weight="light" />}
              </button>
            </IconTooltip>
            <IconTooltip label="Add mask">
              <button
                ref={addBtn}
                type="button"
                onClick={(e) => {
                  const r = e.currentTarget.getBoundingClientRect();
                  setAddMenu(addMenu ? null : { x: r.right - 180, y: r.bottom + 4 });
                }}
                className={
                  look
                    ? // Version 4: the panel's main action, a filled button with its name.
                      `flex h-7 items-center gap-1 rounded-sm pl-2 pr-2.5 text-[12px] font-medium text-[#1c1c1c] transition-colors ${
                        addMenu ? "bg-white/75" : "bg-[#e2e2e2] hover:bg-white"
                      }`
                    : `rounded p-0.5 hover:bg-white/5 hover:text-white ${addMenu ? "text-white" : "text-neutral-400"}`
                }
              >
                {look ? (
                  <>
                    <Plus size={13} weight="bold" />
                    New
                  </>
                ) : (
                  <PlusCircle size={16} weight="light" />
                )}
              </button>
            </IconTooltip>
            </div>
          )}
        </div>

        {addMenu && (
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
        )}

        <div className="flex flex-col gap-2">
          {masks.map((m) => (
            <MaskRow key={m.id} mask={m} active={!pendingNew && ui.selMask === m.id} />
          ))}
          {pendingNew && <PendingMaskRow />}
        </div>
      </section>

    </div>
  );
}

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
  { kind: "brush", label: "Brush", icon: <PaintBrush size={20} weight="light" /> },
  { kind: "object", label: "Object", icon: <Cube size={20} weight="light" /> },
  { kind: "linear", label: "Linear", icon: <Gradient size={20} weight="light" /> },
  { kind: "radial", label: "Radial", icon: <CircleHalf size={20} weight="light" /> },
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
  const { ui } = useMaskStore();
  // People show their face (cropped from the photo); the rest an icon.
  useFaceData(); // re-render when face detection finishes
  const maskHead = useHead(m.personId ? m.url : undefined);
  const person = m.personId ? peopleOf().find((p) => p.id === m.personId) : undefined;
  // Detected face when there is one (accurate); else the head from the mask.
  const head = m.personId ? (faceForPerson(person?.box, maskHead) ?? maskHead) : null;
  return (
    <button type="button" onClick={() => pickAi(m)} className="group flex min-w-0 flex-col items-center gap-1.5">
      <span className={tileBox}>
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
  useMaskStore(); // re-render as the AI masks arrive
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
  // Subject (Subject, Sky, Background) first, then Tools — with one Landscape
  // tile that opens the landscape picker, as People does — and People last.
  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-col gap-2">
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
      </div>
      <div className="flex flex-col gap-2 border-t border-white/5 pt-4">
        <div className="grid grid-cols-4 gap-x-2.5 gap-y-3">
          {MANUAL_TILES.map((t) => (
            <button
              key={t.kind}
              type="button"
              onClick={() => tool(t.kind)}
              className="group flex min-w-0 flex-col items-center gap-1.5"
            >
              <span className={tileBox}>{t.icon}</span>
              <span className={tileLabel}>{t.label}</span>
            </button>
          ))}
          {pending.land ? (
            <LoadingTile label="Landscape" />
          ) : (
            land.length > 0 && (
              <button
                type="button"
                onClick={() => tool("landscape")}
                className="group flex min-w-0 flex-col items-center gap-1.5"
              >
                <span className={tileBox}>
                  <span className="scale-125">{ICON.landscape}</span>
                </span>
                <span className={tileLabel}>Landscape</span>
              </button>
            )
          )}
        </div>
      </div>
      {(pending.people || people.length > 0) && (
        <div className="flex flex-col gap-2 border-t border-white/5 pt-4">
            <div className="grid grid-cols-4 gap-x-2.5 gap-y-3">
            {pending.people ? <LoadingTile label="People" /> : people.map((m) => <AiTile key={m.ref} m={m} />)}
          </div>
        </div>
      )}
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

function PickerList({ title, children }: { title: string; children: ReactNode }) {
  return (
    <div className="flex flex-col" onMouseLeave={() => maskActions.pickHover(null)}>
      <span className="pb-1 text-[11px] font-medium uppercase tracking-wider text-neutral-500">{title}</span>
      {children}
    </div>
  );
}

function PickerFooter({ canCreate, onCreate }: { canCreate: boolean; onCreate: () => void }) {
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

function PeoplePicker() {
  const { ui } = useMaskStore();
  useEffect(() => () => maskActions.pickHover(null), []);
  const people = peopleOf().filter((p) => !ui.peopleOnly || p.id === ui.peopleOnly);
  return (
    <div className="flex flex-col gap-4">
      {people.length === 0 && <span className="text-[12px] text-neutral-400">No people detected</span>}
      {people.map((p) => (
        <PickerList key={p.id} title={p.name}>
          <PickRow
            label="Entire Person"
            hoverKey={p.id}
            checked={ui.peopleSel.includes(p.id)}
            onToggle={() => {
              // Entire Person and its parts are either/or: ticking it clears the parts.
              if (!ui.peopleSel.includes(p.id))
                for (const x of p.parts) if (ui.peopleSel.includes(`${p.id}:${x.key}`)) maskActions.togglePerson(`${p.id}:${x.key}`);
              maskActions.togglePerson(p.id);
            }}
          />
          {p.parts.length > 0 && <div className="my-1 ml-[28px] border-t border-white/[0.06]" />}
          {p.parts.map((x) => {
            const key = `${p.id}:${x.key}`;
            return (
              <PickRow
                key={key}
                indent
                label={x.label}
                hoverKey={key}
                checked={ui.peopleSel.includes(key)}
                onToggle={() => {
                  // Ticking a part unticks Entire Person.
                  if (!ui.peopleSel.includes(key) && ui.peopleSel.includes(p.id)) maskActions.togglePerson(p.id);
                  maskActions.togglePerson(key);
                }}
              />
            );
          })}
        </PickerList>
      ))}
      <PickerFooter canCreate={ui.peopleSel.length > 0} onCreate={() => commitPeople(ui.peopleSel)} />
    </div>
  );
}

function LandscapePicker() {
  const { ui } = useMaskStore();
  useEffect(() => () => maskActions.pickHover(null), []);
  const land = landOf();
  return (
    <div className="flex flex-col gap-4">
      <PickerList title="Landscape">
        {land.length === 0 && <span className="text-[12px] text-neutral-400">No landscape detected</span>}
        {land.map((x) => (
          <PickRow
            key={x.key}
            label={x.label}
            hoverKey={x.key}
            checked={ui.landSel.includes(x.key)}
            onToggle={() => maskActions.toggleLand(x.key)}
          />
        ))}
      </PickerList>
      <PickerFooter canCreate={ui.landSel.length > 0} onCreate={() => commitLandscape(ui.landSel)} />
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
  const look = useMaskLook();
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
        onKeyDown={(e) => e.target === e.currentTarget && (e.key === "Enter" || e.key === " ") && select()}
        onContextMenu={(e) => {
          e.preventDefault();
          setMenu({ x: e.clientX, y: e.clientY });
        }}
        className={`group/row -mx-1.5 flex cursor-pointer items-center gap-3 rounded px-1.5 py-1 ${
          active ? "bg-white/[0.08]" : "hover:bg-white/[0.04]"
        }`}
      >
        {/* Same accordion caret as Section headers (filled, rotates when closed). */}
        <button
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
        </button>
        {look ? <PhotoThumb mask={mask} size={36} /> : <Thumb mask={mask} size={40} />}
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
            <span className={`truncate text-[12px] ${mask.hidden ? "text-neutral-500" : "text-white"}`}>{maskTitle(mask, masks)}</span>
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
      {open && look && (listed.length > 0 || version === 1) && (
        <div className="ml-[22px] flex flex-col border-l border-white/10 pl-2">
          {listed.map((c) => (
            <ComponentRowV4 key={c.id} mask={mask} comp={c} name={partName(c)} first={c.id === mask.components[0]?.id} />
          ))}
          {version === 1 && (
            <div className="-ml-1.5 flex items-center gap-0.5 pt-0.5">
              {(["add", "subtract"] as const).map((m) => (
                <AddButton key={m} mode={m} maskId={mask.id} on={doing === m} look />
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
            <AddButton key={m} mode={m} maskId={mask.id} on={doing === m} />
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
  const { ui } = useMaskStore();
  const active = !ui.tool && ui.selComp === comp.id;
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
      <Thumb mask={{ components: [{ ...comp, mode: "add" }], inverted: false }} size={24} />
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
    </div>
  );
}

/* ---------------------------------------------- Version 4: the new look */

/** The photo itself, seen through the mask: what it holds in full colour, the
 *  rest dim grey. Shaped like the photo (up to 3:2), so nothing is letterboxed. */
function PhotoThumb({ mask, size }: { mask: Pick<Mask, "components" | "inverted">; size: number }) {
  const a = usePhotoAspect();
  const { ui } = useMaskStore();
  const w = Math.round(size * Math.min(1.5, Math.max(0.75, a)));
  const img: CSSProperties = ui.src ? { backgroundImage: `url("${ui.src}")`, backgroundSize: "100% 100%" } : {};
  return (
    <div className="relative shrink-0 overflow-hidden rounded-[3px] bg-black ring-1 ring-inset ring-white/10" style={{ width: w, height: size }}>
      <div className="absolute inset-0" style={{ ...img, filter: "grayscale(1) brightness(0.22)" }} />
      {mask.components.length > 0 && <div className="absolute inset-0" style={{ ...img, ...maskImageStyle(maskUrl(mask, a)) }} />}
    </div>
  );
}

/** Version 4's part row: how it combines (+ adds, − removes, ∩ keeps the
 *  overlap) and its name; Invert and Remove as in Version 1, shown on hover. */
function ComponentRowV4({ mask, comp, name, first }: { mask: Mask; comp: Component; name: string; first: boolean }) {
  const { ui } = useMaskStore();
  const active = !ui.tool && ui.selComp === comp.id;
  const op = first ? null : comp.mode;
  return (
    <div
      role="button"
      tabIndex={0}
      onClick={() => maskActions.select(mask.id, comp.id)}
      onKeyDown={(e) => e.key === "Enter" && maskActions.select(mask.id, comp.id)}
      className={`group/part -mx-1.5 flex h-7 cursor-pointer items-center gap-2 rounded px-1.5 ${
        active ? "bg-white/[0.08]" : "hover:bg-white/[0.04]"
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

const MODE_LABEL: Record<Mode, string> = { add: "Add", subtract: "Subtract", intersect: "Intersect" };
const MODE_ICON: Record<Mode, ReactNode> = {
  add: <UniteIcon size={13} weight="light" />,
  subtract: <SubtractIcon size={13} weight="light" />,
  intersect: <IntersectIcon size={13} weight="light" />,
};

/** The new mask a just-picked tool is about to make, shown selected until it exists. */
function PendingMaskRow() {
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

function AddButton({ mode, maskId, on = false, look = false }: { mode: Mode; maskId: string; on?: boolean; look?: boolean }) {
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
        className={
          look
            ? `flex h-7 items-center gap-1.5 rounded px-1.5 text-[12px] transition-colors ${
                on || at ? "bg-white/10 text-white" : "text-neutral-400 hover:bg-white/5 hover:text-white"
              }`
            : `flex h-6 flex-1 items-center justify-center gap-1.5 rounded-[3px] text-[12px] ${
                on || at ? "bg-white/10 text-white" : "text-neutral-400 hover:text-neutral-200"
              }`
        }
      >
        {look ? (mode === "add" ? <Plus size={11} weight="bold" /> : <Minus size={11} weight="bold" />) : MODE_ICON[mode]}
        {look ? `${mode === "add" ? "Add" : "Remove"}…` : MODE_LABEL[mode]}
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
  const [menu, setMenu] = useState<{ mode: "add" | "subtract"; x: number; y: number; up: boolean } | null>(null);
  const addRef = useRef<HTMLButtonElement>(null);
  const subRef = useRef<HTMLButtonElement>(null);
  const barRef = useRef<HTMLDivElement>(null);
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
  useLayoutEffect(() => {
    if (!visible) return;
    const bar = barRef.current;
    const box = bar?.offsetParent as HTMLElement | null;
    const dot = maskId ? document.querySelector<HTMLElement>(`[data-mask-pin="${maskId}"]`) : null;
    if (!bar || !box || !dot) return setPos(null);
    const b = box.getBoundingClientRect();
    const d = dot.getBoundingClientRect();
    setPos(clamp(d.left + d.width / 2 - b.left - bar.offsetWidth / 2, d.bottom - b.top + 14));
    // Re-place only when another mask is picked (or the bar shows again).
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [visible, maskId]);
  if (!visible || !target) return null;

  const onFrameDown = (e: React.PointerEvent<HTMLDivElement>) => {
    e.stopPropagation(); // no painting / panning underneath
    const bar = barRef.current;
    const t = e.target as HTMLElement;
    // Buttons keep their own clicks.
    if (e.button !== 0 || !bar || t.closest("button")) return;
    e.currentTarget.setPointerCapture(e.pointerId);
    drag.current = { dx: e.clientX - bar.offsetLeft, dy: e.clientY - bar.offsetTop };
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
    maskActions.select(null, null);
  };
  // Clicking the button whose menu is open closes it.
  const open = (mode: "add" | "subtract", e: React.MouseEvent<HTMLButtonElement>) => {
    if (menu?.mode === mode) return setMenu(null);
    const r = e.currentTarget.getBoundingClientRect();
    // Opens below the bar (as in the design); above when there's no room.
    const up = r.bottom + 380 > window.innerHeight;
    setMenu({ mode, x: r.left, y: up ? r.top - 6 : r.bottom + 6, up });
  };
  const modeBtn = (mode: "add" | "subtract") => {
    const blocked = mode === "subtract" && !mask;
    return (
      <button
        ref={mode === "add" ? addRef : subRef}
        type="button"
        disabled={blocked}
        onClick={(e) => open(mode, e)}
        className={`flex h-8 items-center gap-1.5 rounded-md px-2.5 text-[12px] font-medium transition-colors ${
          menu?.mode === mode
            ? "bg-white/[0.08] text-white"
            : "text-neutral-300 hover:bg-white/5 hover:text-white"
        } ${blocked ? "pointer-events-none opacity-30" : ""}`}
      >
        {mode === "add" ? <PlusCircle size={16} weight="light" /> : <MinusCircle size={16} weight="light" />}
        {mode === "add" ? "Add" : "Subtract"}
        <CaretDown size={9} weight="bold" className="text-neutral-500" />
      </button>
    );
  };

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
      style={pos ? { left: pos.x, top: pos.y } : undefined}
      className={`absolute z-30 flex touch-none select-none items-center gap-0.5 rounded-lg ${
        pos ? "" : "bottom-4 left-1/2 -translate-x-1/2"
      } ${dragging ? "cursor-grabbing" : "cursor-grab"} ${
        drawing ? "pointer-events-none opacity-0" : ""
      } transition-opacity duration-150 [body.as-mask-adjusting_&]:pointer-events-none [body.as-mask-adjusting_&]:opacity-0 border border-white/[0.08] bg-[#1a1a1a] p-1 shadow-2xl shadow-black/50`}
    >
      {modeBtn("add")}
      {modeBtn("subtract")}
      <div className="mx-1 h-5 w-px bg-white/10" />
      {/* The mask's own Invert / Show-Hide, same as on its row in the Masks list. */}
      <IconTooltip label={mask?.inverted ? "Un-invert mask" : "Invert mask"}>
        <button
          type="button"
          disabled={!mask}
          aria-pressed={!!mask?.inverted}
          onClick={() => mask && maskActions.updateMask(mask.id, { inverted: !mask.inverted })}
          className={`flex h-8 w-8 items-center justify-center rounded-md hover:bg-white/5 hover:text-white ${
            mask?.inverted ? "bg-white/[0.08] text-white" : "text-neutral-300"
          } ${mask ? "" : "pointer-events-none opacity-30"}`}
        >
          <SelectionInverse size={16} weight="light" />
        </button>
      </IconTooltip>
      <IconTooltip label={mask?.hidden ? "Show mask" : "Hide mask"}>
        <button
          type="button"
          disabled={!mask}
          aria-pressed={!!mask?.hidden}
          onClick={() => mask && maskActions.updateMask(mask.id, { hidden: !mask.hidden })}
          className={`flex h-8 w-8 items-center justify-center rounded-md text-neutral-300 hover:bg-white/5 hover:text-white ${
            mask ? "" : "pointer-events-none opacity-30"
          }`}
        >
          {mask?.hidden ? <EyeSlash size={16} weight="light" /> : <Eye size={16} weight="light" />}
        </button>
      </IconTooltip>
      <div className="mx-1 h-5 w-px bg-white/10" />
      <IconTooltip label="Done">
        <button
          type="button"
          onClick={done}
          className="flex h-8 w-8 items-center justify-center rounded-md text-neutral-300 hover:bg-white/5 hover:text-white"
        >
          <Check size={16} />
        </button>
      </IconTooltip>
      {/* Deletes what's selected: the whole mask if the mask was selected, else
          the selected part (Subject, Brush, a gradient, …). */}
      <IconTooltip label={part ? `Delete ${part.label}` : "Delete mask"}>
        <button
          type="button"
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
          className={`flex h-8 w-8 items-center justify-center rounded-md text-neutral-300 hover:bg-white/5 hover:text-white ${
            mask ? "" : "pointer-events-none opacity-30"
          }`}
        >
          <Trash size={16} weight="light" />
        </button>
      </IconTooltip>

      {menu && (
        <FloatingMenu
          at={{ x: menu.x, y: menu.y }}
          above={menu.up}
          toggle={menu.mode === "add" ? addRef : subRef}
          onClose={() => setMenu(null)}
          items={ADD_TOOLS.map((k) => toolItem(k, () => void startTool(k, menu.mode, target)))}
        />
      )}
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
          return (
            <button
              key={it.label}
              type="button"
              disabled={off}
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
