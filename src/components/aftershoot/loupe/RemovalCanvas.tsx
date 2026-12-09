import { useState, type PointerEvent as ReactPointerEvent, type ReactNode } from "react";
import { BoundingBox, Minus, PaintBrush, Plus, ScribbleLoop } from "@phosphor-icons/react";
import { BrushToolbar, type ToolbarBrush } from "./BrushToolbar";
import {
  boundsOf,
  brushArmed,
  cancelTool,
  cancelArea,
  DRAFT_ID,
  draftActions,
  draftLayer,
  maskActions,
  maskUrl,
  startTool,
  removalPending,
  removalsOf,
  removeArea,
  removeDraft,
  scanResultsOf,
  useMaskStore,
  type MaskLike,
} from "./mask-store";
import { maskImageStyle } from "./MaskLayer";

// Object Removal's own pieces on the photo: what's been removed, the Clear /
// Remove bar under a drawn area and the scan's preview (drawn by MaskLayer, the
// canvas both rails share), and its brush toolbar. Change them here for Object
// Removal only.

/** What's been removed: filled from its surroundings (mocked with a heavy blur of the photo inside the area). */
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
  /** The photo box's width in px (sets the blur). */
  width: number;
  baseFilter?: string;
}) {
  return (
    <>
      {removalsOf(photo).map((r) =>
        r.hidden || !r.done?.length ? null : (
          <div
            key={`rm-${r.id}`}
            aria-hidden
            className="pointer-events-none absolute inset-0 overflow-hidden"
            style={maskImageStyle(maskUrl({ components: r.done }, aspect))}
          >
            <img
              src={src}
              alt=""
              draggable={false}
              className="absolute inset-0 h-full w-full max-w-none object-cover"
              style={{
                filter: `${baseFilter ?? ""} blur(${Math.max(8, (width || 1000) * 0.025)}px)`.trim(),
                transform: "scale(1.04)",
              }}
            />
          </div>
        ),
      )}
    </>
  );
}

/** The scan's ticked result types, previewed on the photo like a mask. */
export function scanPreviewOf(photo: string, picks: string[]): MaskLike | null {
  if (!picks.length) return null;
  const picked = (scanResultsOf(photo) ?? []).filter((o) => picks.includes(o.type));
  if (!picked.length) return null;
  return {
    components: picked.map((o, i) => ({
      id: `pick${i}`,
      kind: "object",
      label: o.label,
      mode: "add",
      invert: false,
      shape: { t: "blobs", blobs: [o.blob], feather: 0.004 },
    })),
  };
}

/**
 * A drawn removal waiting: a bar under it. The draft: Clear / Remove. A removed
 * area that was changed: Cancel / Remove.
 */
export function RemovalActionBar({
  photo,
  k,
  onPointerDown,
  onPointerMove,
}: {
  photo: string;
  /** On-screen px per layer px: keeps the bar's gap the same at any zoom. */
  k: number;
  onPointerDown: (e: ReactPointerEvent) => void;
  onPointerMove: (e: ReactPointerEvent) => void;
}) {
  const { ui } = useMaskStore();
  const isDraft = ui.selMask === DRAFT_ID;
  const r = isDraft ? draftLayer() : removalsOf(photo).find((x) => x.id === ui.selMask);
  const b = r && removalPending(r) ? boundsOf(r) : null;
  if (!r || !b) return null;
  return (
    <div
      data-loupe-ui="brush"
      className="absolute flex items-center gap-1 rounded-[8px] bg-black/70 p-1 backdrop-blur-sm"
      style={{
        left: `${Math.max(8, Math.min(92, ((b[0] + b[2]) / 2) * 100))}%`,
        top: `${Math.min(94, b[3] * 100)}%`,
        marginTop: 10 / k,
        transform: "translateX(-50%) scale(calc(1 / var(--k, 1)))",
        transformOrigin: "top center",
        zIndex: 5,
      }}
      onPointerDown={onPointerDown}
      onPointerMove={onPointerMove}
    >
      <button
        type="button"
        onClick={() => (isDraft ? draftActions.clear() : cancelArea(r.id))}
        className="rounded-[5px] px-2.5 py-1 text-[12px] text-[#ababab] transition-colors hover:bg-white/10 hover:text-white"
      >
        {isDraft ? "Clear" : "Cancel"}
      </button>
      <button
        type="button"
        onClick={() => (isDraft ? removeDraft() : removeArea(r.id))}
        className="rounded-[5px] bg-blue-500/80 px-2.5 py-1 text-[12px] font-medium text-white transition-colors hover:bg-blue-500"
      >
        Remove
      </button>
    </div>
  );
}

/* --------------------------------------------------------------- toolbar */

// The shared floating toolbar (BrushToolbar, Masking's look), driven by Object
// Removal's own brush / Select Object settings. The pill picks Brush, Object
// Brush or Object Box; the bar holds that tool's Add / Subtract; clicking the
// pressed one puts the tool down. With nothing selected it starts a new removal.
type BarTool = "brush" | "objBrush" | "objBox";

const plusMinus = (icon: ReactNode, sign: "add" | "subtract") => (
  <span className="relative">
    {icon}
    {sign === "add" ? (
      <Plus size={10} weight="bold" className="absolute -bottom-1 -right-1" />
    ) : (
      <Minus size={10} weight="bold" className="absolute -bottom-1 -right-1" />
    )}
  </span>
);

export function RemovalBrushToolbar() {
  const { ui } = useMaskStore();
  const [menu, setMenu] = useState<{ x: number; y: number } | null>(null);
  const [picked, setPicked] = useState<BarTool>("brush");
  const armed = brushArmed();
  const b = ui.brush;
  const objTool = ui.tool?.kind === "object" ? ui.tool : null;
  const current: BarTool = objTool ? (objTool.variant === "brush" ? "objBrush" : "objBox") : armed ? "brush" : picked;
  const isObj = current !== "brush";
  // Where a tool picked here goes: the tool in hand's removal, else the
  // selected removed area, else the draft / a new removal.
  const saved = ui.selMask && ui.selMask !== DRAFT_ID && removalsOf(ui.photo).some((r) => r.id === ui.selMask);
  const target = ui.tool ? ui.tool.target : saved && ui.selMask ? ui.selMask : "removal";
  const size = Math.max(1, Math.round(b.size / 0.002));
  const setBrushSize = (n: number) => maskActions.brush({ size: Math.max(0.004, Math.min(0.4, n * 0.002)) });

  const startObject = (tool: BarTool, mode: "add" | "subtract") =>
    void startTool("object", mode, target, tool === "objBrush" ? "brush" : "box");
  const startBrush = (erase: boolean) => {
    if (objTool) cancelTool();
    void startTool("brush", "add", target).then(() => maskActions.brush({ erase }));
  };
  const pick = (t: BarTool) => {
    setPicked(t);
    if (t === current) return;
    if (t === "brush") startBrush(false);
    else startObject(t, "add");
  };

  const objIcon = current === "objBrush" ? <ScribbleLoop size={16} /> : <BoundingBox size={16} />;
  const objName = current === "objBrush" ? "Object Brush" : "Object Box";
  // Nothing to subtract from until there's a draft or a removed area.
  const empty = target === "removal" && !draftLayer();
  const brush: ToolbarBrush = {
    mode: isObj ? (objTool?.mode === "subtract" ? "subtract" : "add") : b.erase ? "subtract" : "add",
    off: isObj ? !objTool : !armed,
    toggleMode: (m) => {
      if (isObj) {
        if (objTool && objTool.mode === m) return cancelTool();
        return startObject(current, m);
      }
      const erase = m === "subtract";
      if (armed && erase === b.erase) return cancelTool();
      if (armed) return maskActions.brush({ erase });
      startBrush(erase);
    },
    icons: isObj ? { add: plusMinus(objIcon, "add"), subtract: plusMinus(objIcon, "subtract") } : undefined,
    labels: isObj
      ? { add: `${objName} · Add`, subtract: `${objName} · Subtract` }
      : { add: "Brush", subtract: "Eraser (hold ⌥)" },
    disableSubtract: empty,
    hideSize: current === "objBox",
    rows: isObj
      ? [
          ...(current === "objBrush"
            ? [{ label: "Brush Size", value: size, min: 1, max: 200, initial: 50, onChange: setBrushSize }]
            : []),
          { label: "Feather", value: ui.objectOpts.feather, min: 0, max: 100, initial: 0, onChange: (v: number) => maskActions.objectOpts({ feather: v }) },
          { label: "Edge", value: ui.objectOpts.edge, min: -100, max: 100, initial: 0, centered: true, onChange: (v: number) => maskActions.objectOpts({ edge: v }) },
        ]
      : undefined,
    tools: [
      { id: "brush", label: "Brush", icon: <PaintBrush size={20} />, onSelect: () => pick("brush") },
      { id: "objBrush", label: "Object Brush", icon: <ScribbleLoop size={20} />, onSelect: () => pick("objBrush") },
      { id: "objBox", label: "Object Box", icon: <BoundingBox size={20} />, onSelect: () => pick("objBox") },
    ],
    activeToolId: current,
    disabled: !!ui.busy,
    size,
    setSize: (v) => setBrushSize(typeof v === "function" ? v(size) : v),
    feather: Math.round(b.feather * 100),
    setFeather: (n) => maskActions.brush({ feather: n / 100 }),
    opacity: Math.round(b.flow * 100),
    setOpacity: (n) => maskActions.brush({ flow: Math.max(0.01, n / 100) }),
    defaultOpacity: 100,
    menu,
    setMenu,
    // Reset: the draft clears; on a removed area, its last brush stroke goes.
    clear: () => {
      if (target === "removal" || target === DRAFT_ID) return draftActions.clear();
      const r = removalsOf(ui.photo).find((x) => x.id === target);
      const last = r?.components[r.components.length - 1];
      if (r && last && last.kind === "brush") maskActions.deleteComp(r.id, last.id);
    },
  };
  return <BrushToolbar brush={brush} />;
}
