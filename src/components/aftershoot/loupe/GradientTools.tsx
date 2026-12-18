import { useState } from "react";
import { CircleHalf, Gradient } from "@phosphor-icons/react";
import { maskActions, type P } from "./mask-store";
import { useMaskVersionId } from "./mask-version";

// Linear / Radial gradient handles, ported from ai-region-select
// (components/workspace/tools/LinearGradientTool.tsx + RadialGradientTool.tsx):
// same handles, hit areas, cursors and drag maths, driving this proto's mask
// components (normalized shapes in mask-store) instead of Region maskData.

type LinearShape = { t: "linear"; x1: number; y1: number; x2: number; y2: number };
type RadialShape = { t: "radial"; cx: number; cy: number; rx: number; ry: number; rot: number; feather: number };
type XY = { x: number; y: number };

type Common = {
  maskId: string;
  compId: string;
  box: { w: number; h: number };
  /** Frame zoom (on-screen px per layer px): handles keep a constant on-screen size. */
  k: number;
  toPt: (e: { clientX: number; clientY: number }) => P;
  track: (onMove: (p: P) => void, onUp?: (p: P) => void) => void;
};

const ROTATE_CURSOR =
  "url('data:image/svg+xml;utf8,<svg xmlns=\"http://www.w3.org/2000/svg\" width=\"20\" height=\"20\" viewBox=\"0 0 24 24\" fill=\"none\" stroke=\"white\" stroke-width=\"2\"><path d=\"M21 12a9 9 0 1 1-9-9c2.52 0 4.93 1 6.74 2.74L21 8\"/><path d=\"M21 3v5h-5\"/></svg>') 10 10, auto";

// Keeps a handle its on-screen size inside the zoomed frame (composes with Tailwind v4 translate/scale).
const UNSCALE = { transform: "scale(calc(1 / var(--k, 1)))" } as const;

// Versions 1–3: a gradient's centre shows its mask's icon instead of a plain
// blue dot / square: just the icon, no circle, like every other mask's pin.
const useIconPins = () => useMaskVersionId() <= 3;
const ICON_PIN =
  "pointer-events-auto absolute flex h-[24px] w-[24px] -translate-x-1/2 -translate-y-1/2 items-center justify-center [filter:drop-shadow(0_0.5px_1px_rgba(0,0,0,0.55))_drop-shadow(0_2px_6px_rgba(0,0,0,0.35))] hover:scale-110 transition-transform";
const ICON_PIN_SELECTED = { width: 24, height: 24, background: "#ffffff", color: "#1c1c1e", borderRadius: 9999, boxShadow: "0 0 0 1px rgba(0,0,0,0.45), 0 2px 6px rgba(0,0,0,0.35)" } as const;
// Not selected — no background: a white icon with a thin dark outline drawn
// round its own shape (see GLYPH_OUTLINE), so it reads on white sky and black.
const ICON_PIN_UNSEL = { color: "#ffffff" } as const;
/** A crisp outline hugging the glyph (stroke painted under the fill). */
const GLYPH_OUTLINE = {
  stroke: "rgba(0,0,0,0.72)",
  strokeWidth: 32,
  strokeLinejoin: "round",
  paintOrder: "stroke",
  overflow: "visible",
} as const;

function GradientGlyph({ kind, active }: { kind: "linear" | "radial"; active?: boolean }) {
  const I = kind === "linear" ? Gradient : CircleHalf;
  return <I size={active ? 14 : 16} weight="fill" aria-hidden style={active ? undefined : GLYPH_OUTLINE} />;
}

const cursorForAngle = (deg: number) => {
  const a = ((deg % 180) + 180) % 180;
  return a < 22.5 || a >= 157.5 ? "ew-resize" : a < 67.5 ? "nwse-resize" : a < 112.5 ? "ns-resize" : "nesw-resize";
};

/* ================================================================ Linear */

function perpLine(point: XY, a: XY, b: XY, total = 10000) {
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const len = Math.sqrt(dx * dx + dy * dy);
  if (len < 0.001) return { x1: point.x - total, y1: point.y, x2: point.x + total, y2: point.y };
  const ux = -dy / len;
  const uy = dx / len;
  const h = total / 2;
  return { x1: point.x + ux * h, y1: point.y + uy * h, x2: point.x - ux * h, y2: point.y - uy * h };
}

export function LinearGradientHandles({ maskId, compId, shape, box, k, toPt, track }: Common & { shape: LinearShape }) {
  const iconPins = useIconPins();
  const W = box.w || 1;
  const H = box.h || 1;
  const [dragging, setDragging] = useState<string | null>(null);
  const start = { x: shape.x1 * W, y: shape.y1 * H };
  const end = { x: shape.x2 * W, y: shape.y2 * H };
  const center = { x: (start.x + end.x) / 2, y: (start.y + end.y) / 2 };
  const px = (p: P): XY => ({ x: p[0] * W, y: p[1] * H });
  const commit = (s: XY, e: XY) =>
    maskActions.updateComp(maskId, compId, (c) => ({
      ...c,
      shape: { t: "linear", x1: s.x / W, y1: s.y / H, x2: e.x / W, y2: e.y / H },
    }));

  const down = (e: React.PointerEvent, action: "move-center" | "rotate-start" | "rotate-end" | "rotate-pivot") => {
    if (e.button !== 0) return;
    e.stopPropagation();
    e.preventDefault();
    const s0 = { ...start };
    const e0 = { ...end };
    const c0 = { ...center };
    const p0 = px(toPt(e));
    const offset = { x: p0.x - c0.x, y: p0.y - c0.y };
    const pivotRadius = Math.hypot(s0.x - c0.x, s0.y - c0.y) || 50;
    setDragging(action);
    track(
      (p) => {
        const q = px(p);
        if (action === "move-center") {
          const dx = q.x - offset.x - c0.x;
          const dy = q.y - offset.y - c0.y;
          commit({ x: s0.x + dx, y: s0.y + dy }, { x: e0.x + dx, y: e0.y + dy });
        } else if (action === "rotate-start" || action === "rotate-end") {
          const vx = q.x - c0.x;
          const vy = q.y - c0.y;
          if (Math.hypot(vx, vy) < 5 / k) return;
          const a = { x: c0.x + vx, y: c0.y + vy };
          const b = { x: c0.x - vx, y: c0.y - vy };
          if (action === "rotate-start") commit(a, b);
          else commit(b, a);
        } else {
          const mx = q.x - c0.x;
          const my = q.y - c0.y;
          const mLen = Math.hypot(mx, my);
          if (mLen < 1) return;
          const ux = mx / mLen;
          const uy = my / mLen;
          const dot = -uy * (s0.x - c0.x) + ux * (s0.y - c0.y);
          const [fx, fy] = dot > 0 ? [-uy, ux] : [uy, -ux];
          commit(
            { x: c0.x + fx * pivotRadius, y: c0.y + fy * pivotRadius },
            { x: c0.x - fx * pivotRadius, y: c0.y - fy * pivotRadius },
          );
        }
      },
      () => setDragging(null),
    );
  };

  const centerLine = perpLine(center, start, end);
  const startLine = perpLine(start, start, end);
  const endLine = perpLine(end, start, end);
  const lineCursor = cursorForAngle((Math.atan2(end.y - start.y, end.x - start.x) * 180) / Math.PI);

  return (
    <div data-loupe-ui="brush" data-mask-indicator className="pointer-events-none absolute inset-0" style={{ zIndex: 4 }}>
      <svg className="pointer-events-none absolute inset-0 h-full w-full overflow-visible">
        <line x1={start.x} y1={start.y} x2={end.x} y2={end.y} stroke="rgba(255,255,255,0.4)" strokeWidth={1 / k} strokeDasharray={`${4 / k} ${4 / k}`} />

        <line {...startLine} stroke="transparent" strokeWidth={20 / k} className="pointer-events-auto" style={{ cursor: lineCursor }} onPointerDown={(e) => down(e, "rotate-start")} />
        <line {...startLine} stroke="rgba(200,200,200,0.8)" strokeWidth={1 / k} className="pointer-events-none" />

        <line {...centerLine} stroke="transparent" strokeWidth={20 / k} className="pointer-events-auto" style={{ cursor: ROTATE_CURSOR }} onPointerDown={(e) => down(e, "rotate-pivot")} />
        <line {...centerLine} stroke="white" strokeWidth={1.5 / k} className="pointer-events-none" />

        <line {...endLine} stroke="transparent" strokeWidth={20 / k} className="pointer-events-auto" style={{ cursor: lineCursor }} onPointerDown={(e) => down(e, "rotate-end")} />
        <line {...endLine} stroke="rgba(200,200,200,0.8)" strokeWidth={1 / k} className="pointer-events-none" />
      </svg>

      <div
        className="pointer-events-auto absolute h-8 w-8 -translate-x-1/2 -translate-y-1/2 cursor-grab rounded-full hover:bg-white/10 active:cursor-grabbing"
        style={{ left: start.x, top: start.y, ...UNSCALE }}
        onPointerDown={(e) => down(e, "rotate-start")}
      />
      <div
        className="pointer-events-auto absolute h-8 w-8 -translate-x-1/2 -translate-y-1/2 cursor-grab rounded-full hover:bg-white/10 active:cursor-grabbing"
        style={{ left: end.x, top: end.y, ...UNSCALE }}
        onPointerDown={(e) => down(e, "rotate-end")}
      />
      {iconPins ? (
        <div
          className={`${ICON_PIN} cursor-move hover:scale-110 ${dragging === "move-center" ? "scale-110" : ""}`}
          style={{ left: center.x, top: center.y, ...ICON_PIN_SELECTED, ...UNSCALE }}
          onPointerDown={(e) => down(e, "move-center")}
        >
          <GradientGlyph kind="linear" active />
        </div>
      ) : (
        <div
          className={`pointer-events-auto absolute h-4 w-4 -translate-x-1/2 -translate-y-1/2 cursor-move rounded-sm border-2 border-white bg-[#3B82F6] shadow-sm transition-transform hover:scale-110 ${
            dragging === "move-center" ? "scale-110" : ""
          }`}
          style={{ left: center.x, top: center.y, ...UNSCALE }}
          onPointerDown={(e) => down(e, "move-center")}
        />
      )}
    </div>
  );
}

/* ================================================================ Radial */

type RadialAction =
  | "move-center"
  | "rotate"
  | "resize-outer-n"
  | "resize-outer-s"
  | "resize-outer-e"
  | "resize-outer-w"
  | "resize-outer-free"
  | "resize-inner-e";

function Handle({
  x,
  y,
  cursor,
  inner,
  onDown,
}: {
  x: number;
  y: number;
  cursor: string;
  inner?: boolean;
  onDown: (e: React.PointerEvent) => void;
}) {
  return (
    <div
      className={`pointer-events-auto absolute flex h-4 w-4 -translate-x-1/2 -translate-y-1/2 items-center justify-center rounded-full shadow-[0_2px_4px_rgba(0,0,0,0.2)] transition-[transform,background-color,border-color,box-shadow] hover:scale-125 ${
        inner
          ? "border border-blue-500/50 bg-white/90 ring-2 ring-white/50 hover:bg-blue-50"
          : "border border-gray-300 bg-white ring-2 ring-transparent hover:bg-gray-50 hover:ring-blue-400"
      }`}
      style={{ left: x, top: y, cursor, zIndex: 5, ...UNSCALE }}
      onPointerDown={onDown}
    >
      <div className={`h-1 w-1 rounded-full ${inner ? "bg-blue-400" : "bg-gray-400"}`} />
    </div>
  );
}

export function RadialGradientHandles({
  maskId,
  compId,
  shape,
  invert,
  box,
  k,
  toPt,
  track,
}: Common & { shape: RadialShape; invert: boolean }) {
  const iconPins = useIconPins();
  const W = box.w || 1;
  const H = box.h || 1;
  const [dragging, setDragging] = useState<RadialAction | null>(null);
  const [ringCursor, setRingCursor] = useState("nwse-resize");
  const center = { x: shape.cx * W, y: shape.cy * H };
  const radius = { x: shape.rx * W, y: shape.ry * H };
  // ai-region-select's feather = inner-ring ratio; this proto stores 1 − that.
  const innerRatio = 1 - shape.feather;
  const rotation = shape.rot;
  const px = (p: P): XY => ({ x: p[0] * W, y: p[1] * H });
  const update = (patch: Partial<RadialShape>) =>
    maskActions.updateComp(maskId, compId, (c) =>
      c.shape.t === "radial" ? { ...c, shape: { ...c.shape, ...patch } } : c,
    );

  const down = (e: React.PointerEvent, action: RadialAction) => {
    if (e.button !== 0) return;
    e.stopPropagation();
    e.preventDefault();
    const c0 = { ...center };
    const r0 = { ...radius };
    const p0 = px(toPt(e));
    const offset = { x: p0.x - c0.x, y: p0.y - c0.y };
    setDragging(action);
    track(
      (p) => {
        const q = px(p);
        if (action === "move-center") {
          update({ cx: (q.x - offset.x) / W, cy: (q.y - offset.y) / H });
          return;
        }
        if (action === "rotate") {
          // Handle sits above the ellipse, so pointer angle + 90° keeps it under the cursor.
          const angle = (Math.atan2(q.y - c0.y, q.x - c0.x) * 180) / Math.PI + 90;
          update({ rot: ((angle % 360) + 360) % 360 });
          return;
        }
        // Un-rotate into the ellipse's local space.
        const rr = (-rotation * Math.PI) / 180;
        const dxr = q.x - c0.x;
        const dyr = q.y - c0.y;
        const dx = Math.cos(rr) * dxr - Math.sin(rr) * dyr;
        const dy = Math.sin(rr) * dxr + Math.cos(rr) * dyr;
        if (action === "resize-outer-e" || action === "resize-outer-w") update({ rx: Math.max(5 / k, Math.abs(dx)) / W });
        else if (action === "resize-outer-n" || action === "resize-outer-s") update({ ry: Math.max(5 / k, Math.abs(dy)) / H });
        else if (action === "resize-outer-free")
          update({ rx: Math.max(5 / k, Math.abs(dx)) / W, ry: Math.max(5 / k, Math.abs(dy)) / H });
        else if (action === "resize-inner-e") {
          const ratio = Math.min(1, Math.max(0, Math.abs(dx) / r0.x));
          update({ feather: 1 - ratio });
        }
      },
      () => setDragging(null),
    );
  };

  const rotRad = (rotation * Math.PI) / 180;
  const cosR = Math.cos(rotRad);
  const sinR = Math.sin(rotRad);
  const rotPt = (lx: number, ly: number) => ({
    x: center.x + lx * cosR - ly * sinR,
    y: center.y + lx * sinR + ly * cosR,
  });
  const rotHandle = rotPt(0, -(radius.y + 28 / k));
  const tick = rotPt(0, -radius.y);
  const hN = rotPt(0, -radius.y);
  const hS = rotPt(0, radius.y);
  const hW = rotPt(-radius.x, 0);
  const hE = rotPt(radius.x, 0);
  const hInner = rotPt(radius.x * innerRatio, 0);

  return (
    <div data-loupe-ui="brush" data-mask-indicator className="pointer-events-none absolute inset-0" style={{ zIndex: 4 }}>
      <svg className="pointer-events-none absolute inset-0 h-full w-full overflow-visible">
        <g transform={`rotate(${rotation}, ${center.x}, ${center.y})`}>
          <ellipse cx={center.x} cy={center.y} rx={Math.max(0, radius.x)} ry={Math.max(0, radius.y)} fill="none" stroke="rgba(255,255,255,0.8)" strokeWidth={1 / k} />
          <ellipse
            cx={center.x}
            cy={center.y}
            rx={Math.max(0, radius.x)}
            ry={Math.max(0, radius.y)}
            fill="none"
            stroke="transparent"
            strokeWidth={24 / k}
            style={{ pointerEvents: "stroke", cursor: ringCursor }}
            onPointerMove={(e) => {
              const q = px(toPt(e));
              setRingCursor(cursorForAngle((Math.atan2(q.y - center.y, q.x - center.x) * 180) / Math.PI));
            }}
            onPointerDown={(e) => down(e, "resize-outer-free")}
          />
          <ellipse
            cx={center.x}
            cy={center.y}
            rx={Math.max(0, radius.x * innerRatio)}
            ry={Math.max(0, radius.y * innerRatio)}
            fill="none"
            stroke="rgba(200,200,200,0.6)"
            strokeWidth={1 / k}
            strokeDasharray={`${4 / k} ${4 / k}`}
          />
        </g>
        <line x1={tick.x} y1={tick.y} x2={rotHandle.x} y2={rotHandle.y} stroke="rgba(255,255,255,0.6)" strokeWidth={1 / k} strokeDasharray={`${3 / k} ${3 / k}`} />
      </svg>

      {/* Center */}
      {iconPins ? (
        <div
          className={`${ICON_PIN} cursor-move hover:scale-110 ${dragging === "move-center" ? "scale-110" : ""}`}
          style={{ left: center.x, top: center.y, zIndex: 5, ...ICON_PIN_SELECTED, ...UNSCALE }}
          onPointerDown={(e) => down(e, "move-center")}
        >
          <GradientGlyph kind="radial" active />
        </div>
      ) : (
      <div
        className={`pointer-events-auto absolute flex h-5 w-5 -translate-x-1/2 -translate-y-1/2 cursor-move items-center justify-center rounded-full border-2 border-white bg-blue-500 shadow-[0_2px_5px_rgba(0,0,0,0.3)] ring-2 ring-blue-500/30 transition-[transform,background-color,border-color,box-shadow] ${
          dragging === "move-center" ? "scale-110 ring-4 ring-blue-500/50" : "hover:scale-110 hover:ring-4 hover:ring-blue-500/30"
        }`}
        style={{ left: center.x, top: center.y, zIndex: 5, ...UNSCALE }}
        onPointerDown={(e) => down(e, "move-center")}
      >
        <div className="h-1.5 w-1.5 rounded-full bg-white" />
      </div>
      )}

      {/* Invert */}
      <button
        type="button"
        title={invert ? "Invert: ON" : "Invert"}
        onPointerDown={(e) => e.stopPropagation()}
        onClick={(e) => {
          e.stopPropagation();
          maskActions.updateComp(maskId, compId, (c) => ({ ...c, invert: !c.invert }));
        }}
        className={`pointer-events-auto absolute flex h-[18px] w-[18px] -translate-x-1/2 -translate-y-1/2 items-center justify-center rounded-full border border-gray-200 bg-white shadow-[0_1px_3px_rgba(0,0,0,0.3)] transition-colors ${
          invert ? "text-black" : "text-gray-500"
        }`}
        style={{ left: center.x + 20 / k, top: center.y - 20 / k, zIndex: 5, ...UNSCALE }}
      >
        <svg width="9" height="9" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
          <path d="M12 2v20" />
          <path d="M16 16h4l-4-12v12Z" />
          <path d="M8 16H4L8 4v12Z" />
        </svg>
      </button>

      {/* Rotate */}
      <div
        title="Rotate"
        className="pointer-events-auto absolute flex h-5 w-5 -translate-x-1/2 -translate-y-1/2 cursor-crosshair items-center justify-center rounded-full border border-purple-400 bg-white/90 shadow-[0_2px_4px_rgba(0,0,0,0.3)] ring-2 ring-purple-300/50 hover:scale-125 hover:ring-purple-400"
        style={{ left: rotHandle.x, top: rotHandle.y, zIndex: 5, ...UNSCALE }}
        onPointerDown={(e) => down(e, "rotate")}
      >
        <div className="h-1 w-1 rounded-full bg-purple-400" />
      </div>

      <Handle x={hN.x} y={hN.y} cursor="ns-resize" onDown={(e) => down(e, "resize-outer-n")} />
      <Handle x={hS.x} y={hS.y} cursor="ns-resize" onDown={(e) => down(e, "resize-outer-s")} />
      <Handle x={hW.x} y={hW.y} cursor="ew-resize" onDown={(e) => down(e, "resize-outer-w")} />
      <Handle x={hE.x} y={hE.y} cursor="ew-resize" onDown={(e) => down(e, "resize-outer-e")} />
      <Handle x={hInner.x} y={hInner.y} cursor="ew-resize" inner onDown={(e) => down(e, "resize-inner-e")} />
    </div>
  );
}

/* ======================================================= idle pins (ported) */

/** Gradient pin when the gradient isn't being edited: square (linear) / round (radial). */
export function GradientPin({
  kind,
  x,
  y,
  selected,
  onSelect,
}: {
  kind: "linear" | "radial";
  x: number;
  y: number;
  selected: boolean;
  onSelect: () => void;
}) {
  const iconPins = useIconPins();
  const common = {
    onPointerDown: (e: React.PointerEvent) => e.stopPropagation(),
    onClick: (e: React.MouseEvent) => {
      e.stopPropagation();
      onSelect();
    },
    "data-loupe-ui": "brush",
    "data-mask-indicator": "",
    style: { left: `${x * 100}%`, top: `${y * 100}%`, zIndex: 3, ...UNSCALE },
  };
  if (iconPins)
    return (
      <div
        {...common}
        className={`${ICON_PIN} ${selected ? "cursor-move" : "cursor-pointer"} hover:scale-110`}
        style={{ ...common.style, ...(selected ? ICON_PIN_SELECTED : ICON_PIN_UNSEL) }}
      >
        <GradientGlyph kind={kind} active={selected} />
      </div>
    );
  if (selected)
    return kind === "linear" ? (
      <div {...common} className="pointer-events-auto absolute h-4 w-4 -translate-x-1/2 -translate-y-1/2 cursor-move rounded border-2 border-white bg-blue-600 shadow-md transition-colors hover:bg-blue-500" />
    ) : (
      <div
        {...common}
        className="pointer-events-auto absolute flex h-5 w-5 -translate-x-1/2 -translate-y-1/2 scale-110 cursor-move items-center justify-center rounded-full border-2 border-white bg-blue-600 shadow-[0_2px_5px_rgba(0,0,0,0.2)] ring-4 ring-blue-600/20 transition-[transform,box-shadow] hover:scale-125 hover:ring-blue-600/40"
      >
        <div className="h-1.5 w-1.5 rounded-full bg-white" />
      </div>
    );
  // Unselected: the standard mask pin (white ring, dark fill, shadow) — the
  // same as every other mask's dot, so it reads on any photo.
  return (
    <div
      {...common}
      className="pointer-events-auto absolute h-[14px] w-[14px] -translate-x-1/2 -translate-y-1/2 cursor-pointer rounded-full border-2 border-white bg-black/55 shadow-[0_0_0_1px_rgba(0,0,0,0.6),0_1px_4px_rgba(0,0,0,0.6)] transition-transform hover:scale-110"
    />
  );
}
