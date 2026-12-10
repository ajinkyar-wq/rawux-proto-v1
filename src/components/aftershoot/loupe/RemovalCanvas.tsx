import { useEffect, useState, type PointerEvent as ReactPointerEvent, type ReactNode } from "react";
import { Minus, Plus } from "@phosphor-icons/react";
import { BrushToolbar, type ToolbarBrush } from "./BrushToolbar";
import { activeRemovalTool, REMOVAL_TOOLS, removalTool, type RemovalToolId } from "./removal-tools";
import {
  boundsOf,
  brushArmed,
  cancelTool,
  cancelArea,
  changeBoundsOf,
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
  useMaskStore,
  type Component,
} from "./mask-store";
import { maskImageStyle } from "./MaskLayer";
import { useFill } from "./inpaint";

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
            filter: `${baseFilter ?? ""} blur(${Math.max(8, (width || 1000) * 0.025)}px)`.trim(),
            transform: "scale(1.04)",
          }}
        />
      )}
    </div>
  );
}

/**
 * A drawn removal waiting: a bar under it. The draft: Clear / Remove. A removed
 * area that was changed: Clear (back to what was removed) / Save Changes.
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
  // Under what was drawn: the whole draft, or just the change on a removed area.
  const b = r && removalPending(r) ? ((!isDraft && changeBoundsOf(r)) || boundsOf(r)) : null;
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
        Clear
      </button>
      <button
        type="button"
        onClick={() => (isDraft ? removeDraft() : removeArea(r.id))}
        className="rounded-[5px] bg-blue-500/80 px-2.5 py-1 text-[12px] font-medium text-white transition-colors hover:bg-blue-500"
      >
        {isDraft ? "Remove" : "Save Changes"}
      </button>
    </div>
  );
}

/* --------------------------------------------------------------- toolbar */

// The shared floating toolbar (BrushToolbar, Masking's look), driven by Object
// Removal's own brush / Select Object settings. The pill picks the same tools
// as the Manual Patch row (removal-tools): Brush, Object Brush, Object Box,
// Lasso. The bar holds that tool's Add / Subtract; clicking the pressed one
// puts the tool down. With nothing selected it starts a new removal. Until a
// tool is picked, the tool list stays open (no tool chosen for you).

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
  // Last tool picked here or in the panel; none yet = the tool list stays open.
  const [picked, setPicked] = useState<RemovalToolId | null>(null);
  const armed = brushArmed();
  const b = ui.brush;
  // The tool in hand wins; otherwise the one last picked in the pill.
  const inHand = activeRemovalTool();
  useEffect(() => {
    if (inHand) setPicked(inHand);
  }, [inHand]);
  const chosen = inHand ?? picked;
  const current = chosen ?? "brush";
  const tool = removalTool(current);
  const shapeTool = current !== "brush" && ui.tool?.kind === tool.kind ? ui.tool : null;
  // Where a tool picked here goes: the tool in hand's removal, else the
  // selected removed area, else the draft / a new removal.
  const saved = ui.selMask && ui.selMask !== DRAFT_ID && removalsOf(ui.photo).some((r) => r.id === ui.selMask);
  const target = ui.tool ? ui.tool.target : saved && ui.selMask ? ui.selMask : "removal";
  const size = Math.max(1, Math.round(b.size / 0.002));
  const setBrushSize = (n: number) => maskActions.brush({ size: Math.max(0.004, Math.min(0.4, n * 0.002)) });

  const startShape = (id: RemovalToolId, mode: "add" | "subtract") => {
    const t = removalTool(id);
    void startTool(t.kind, mode, target, t.variant);
  };
  const startBrush = (erase: boolean) => {
    if (ui.tool) cancelTool();
    void startTool("brush", "add", target).then(() => maskActions.brush({ erase }));
  };
  const pick = (id: RemovalToolId) => {
    setPicked(id);
    if (id === inHand) return;
    if (id === "brush") startBrush(false);
    else startShape(id, "add");
  };

  const Ico = tool.icon;
  const objectRows = [
    { label: "Feather", value: ui.objectOpts.feather, min: 0, max: 100, initial: 0, onChange: (v: number) => maskActions.objectOpts({ feather: v }) },
    { label: "Edge", value: ui.objectOpts.edge, min: -100, max: 100, initial: 0, centered: true, onChange: (v: number) => maskActions.objectOpts({ edge: v }) },
  ];
  // Nothing to subtract from until there's a draft or a removed area.
  const empty = target === "removal" && !draftLayer();
  const brush: ToolbarBrush = {
    mode: current === "brush" ? (b.erase ? "subtract" : "add") : shapeTool?.mode === "subtract" ? "subtract" : "add",
    off: current === "brush" ? !armed : !shapeTool,
    toggleMode: (m) => {
      if (current !== "brush") {
        if (shapeTool && shapeTool.mode === m) return cancelTool();
        return startShape(current, m);
      }
      const erase = m === "subtract";
      if (armed && erase === b.erase) return cancelTool();
      if (armed) return maskActions.brush({ erase });
      startBrush(erase);
    },
    icons:
      current === "brush"
        ? undefined
        : { add: plusMinus(<Ico size={16} />, "add"), subtract: plusMinus(<Ico size={16} />, "subtract") },
    labels:
      current === "brush"
        ? { add: "Brush · Add", subtract: "Brush · Subtract (hold ⌥)" }
        : { add: `${tool.label} · Add`, subtract: `${tool.label} · Subtract` },
    disableSubtract: empty,
    // Object Box and Lasso have no brush size; Lasso has no settings at all.
    hideSize: current === "objBox" || current === "lasso",
    rows:
      current === "objBrush"
        ? [{ label: "Brush Size", value: size, min: 1, max: 200, initial: 50, onChange: setBrushSize }, ...objectRows]
        : current === "objBox"
          ? objectRows
          : current === "lasso"
            ? []
            : undefined,
    tools: REMOVAL_TOOLS.map((t) => {
      const I = t.icon;
      return { id: t.id, label: t.label, icon: <I size={20} />, onSelect: () => pick(t.id) };
    }),
    activeToolId: chosen ?? undefined,
    toolsOpen: !chosen,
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
