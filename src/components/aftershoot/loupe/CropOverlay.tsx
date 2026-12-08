import { useContext, useEffect, useRef, useState } from "react";
import {
  SliderHistoryContext,
  useAlbumHistoryContext,
  useHistoryValues,
} from "../history/album-history";
import {
  CROP_KEYS,
  cropFlipped,
  cropOf,
  cropRatioOf,
  cycleCropOverlay,
  fitCropToRotation,
  orientedAspect,
  recordCropAspect,
  straightenOf,
  useCropOverlay,
  type CropOverlayKind,
} from "./crop-config";

// Adjustable crop frame rendered over the loupe image — Lightroom's crop:
//
// - Box in % of the photo; 8 handles (corners + sides), drag inside to move.
// - A picked Aspect Ratio locks the box's shape: corners keep it (anchored at
//   the opposite corner), sides resize about the box's centre line. Custom is
//   free; hold Shift to keep the current shape.
// - Drag outside the box to straighten (rotates about the photo's centre).
// - Keys: X turns the ratio (portrait ↔ landscape), O cycles the overlay.
// - Overlay (Thirds / Golden Ratio / Grid / Diagonal / None) from the panel;
//   a fine grid shows while straightening.

type Rect = { x: number; y: number; w: number; h: number };
type HandleId = "nw" | "n" | "ne" | "e" | "se" | "s" | "sw" | "w";
type DragMode =
  | { kind: "move"; startX: number; startY: number; orig: Rect }
  | { kind: "resize"; handle: HandleId; startX: number; startY: number; orig: Rect }
  | { kind: "rotate"; a0: number; deg0: number; stored: number | undefined; pos: number };

const MIN_SIZE = 5; // percent

// Curved-arrows cursor shown outside the box (drag there to straighten).
const ROTATE_CURSOR = `url("data:image/svg+xml,${encodeURIComponent(
  '<svg xmlns="http://www.w3.org/2000/svg" width="24" height="24" viewBox="0 0 24 24"><g fill="none" stroke-linecap="round" stroke-linejoin="round"><path d="M5 9a8 8 0 0 1 14 0M19 15a8 8 0 0 1-14 0" stroke="#000" stroke-width="4"/><path d="M16 9h3V6M8 15H5v3" stroke="#000" stroke-width="4"/><path d="M5 9a8 8 0 0 1 14 0M19 15a8 8 0 0 1-14 0" stroke="#fff" stroke-width="1.6"/><path d="M16 9h3V6M8 15H5v3" stroke="#fff" stroke-width="1.6"/></g></svg>',
)}") 12 12, crosshair`;

export function CropOverlay() {
  const containerRef = useRef<HTMLDivElement>(null);
  // Crop box lives in the album history: one step per move / resize.
  // Starts at the photo's current crop (full photo, or a picked aspect ratio)
  // so the box matches what the canvas showed before opening Crop.
  const where = useContext(SliderHistoryContext);
  const history = useAlbumHistoryContext();
  const image = where?.image ?? 0;
  // The box is in the oriented photo (after Rotate / Flip); `o` isn't a stored field.
  const { o, ...current } = cropOf(history, image);
  const crop = useHistoryValues<keyof Rect>(
    "Crop Box",
    current,
    (r) => `${Math.round(r.w)}% × ${Math.round(r.h)}%`,
  );
  const deg = straightenOf(history, image);
  // Lightroom-style: while straightened, the box shown (and applied) is the
  // stored box shrunk to fit inside the rotated photo — never empty corners.
  const rect: Rect = fitCropToRotation({ ...crop.value, o }, deg, image);
  const setRect = crop.onChange;
  const ratio = cropRatioOf(history, image);
  const pa = orientedAspect(image, o);
  const dragRef = useRef<DragMode | null>(null);
  const [rotating, setRotating] = useState(false);
  const overlay = useCropOverlay();

  // Latest values for the key handler.
  const keyState = useRef({ history, image, rect, ratio });
  keyState.current = { history, image, rect, ratio };
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.metaKey || e.ctrlKey || e.altKey) return;
      const t = e.target as HTMLElement | null;
      if (t && (t.tagName === "INPUT" || t.tagName === "TEXTAREA" || t.isContentEditable)) return;
      const k = e.key.toLowerCase();
      if (k === "o") {
        e.preventDefault();
        cycleCropOverlay();
      } else if (k === "x") {
        const { history: h, image: img } = keyState.current;
        if (!h) return;
        e.preventDefault();
        recordCropAspect(h, img, { flipped: !cropFlipped(h, img) }, "Turned");
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  // Convert mouse delta (px) to delta in percent of container size.
  const pxToPercent = (dx: number, dy: number) => {
    const el = containerRef.current;
    if (!el) return { dxp: 0, dyp: 0 };
    const { width, height } = el.getBoundingClientRect();
    return { dxp: (dx / width) * 100, dyp: (dy / height) * 100 };
  };
  const angleAt = (e: React.PointerEvent) => {
    const r = containerRef.current!.getBoundingClientRect();
    return Math.atan2(e.clientY - (r.top + r.height / 2), e.clientX - (r.left + r.width / 2));
  };

  const capture = (e: React.PointerEvent) => {
    e.stopPropagation();
    (e.currentTarget as Element).setPointerCapture(e.pointerId);
  };

  const onPointerDownBody = (e: React.PointerEvent) => {
    capture(e);
    dragRef.current = { kind: "move", startX: e.clientX, startY: e.clientY, orig: rect };
  };

  const onPointerDownHandle = (handle: HandleId) => (e: React.PointerEvent) => {
    capture(e);
    dragRef.current = { kind: "resize", handle, startX: e.clientX, startY: e.clientY, orig: rect };
  };

  // Outside the box: straighten.
  const onPointerDownOutside = (e: React.PointerEvent) => {
    if (e.target !== e.currentTarget || !history || !where) return;
    capture(e);
    const stored = history.getValue(image, CROP_KEYS.straighten);
    dragRef.current = { kind: "rotate", a0: angleAt(e), deg0: deg, stored, pos: stored ?? 50 };
    setRotating(true);
  };

  const onPointerMove = (e: React.PointerEvent) => {
    const d = dragRef.current;
    if (!d) return;

    if (d.kind === "rotate") {
      if (!history || !where) return;
      let delta = ((angleAt(e) - d.a0) * 180) / Math.PI;
      if (delta > 180) delta -= 360;
      if (delta < -180) delta += 360;
      const next = Math.max(-45, Math.min(45, d.deg0 + delta));
      d.pos = 50 + (next / 45) * 50;
      history.setLive(image, CROP_KEYS.straighten, d.pos);
      return;
    }

    const { dxp, dyp } = pxToPercent(e.clientX - d.startX, e.clientY - d.startY);

    if (d.kind === "move") {
      const x = clamp(d.orig.x + dxp, 0, 100 - d.orig.w);
      const y = clamp(d.orig.y + dyp, 0, 100 - d.orig.h);
      setRect({ x, y, w: d.orig.w, h: d.orig.h });
      return;
    }

    // Shape lock: the picked ratio, or (Custom) the current shape with Shift.
    const lockReal = ratio ?? (e.shiftKey ? (d.orig.w / d.orig.h) * pa : null);
    setRect(
      lockReal === null
        ? resizeFree(d.orig, d.handle, dxp, dyp)
        : resizeLocked(d.orig, d.handle, dxp, dyp, lockReal / pa),
    );
  };

  const onPointerUp = (e: React.PointerEvent) => {
    const d = dragRef.current;
    dragRef.current = null;
    if (d?.kind === "rotate") {
      setRotating(false);
      if (history && where && Math.abs(d.pos - (d.stored ?? 50)) > 0.001)
        history.record({
          kind: "change",
          op: "Straightening",
          value: `${(((d.pos - 50) / 50) * 45).toFixed(2)}°`,
          view: "loupe",
          tool: "crop",
          images: [image],
          effects: [{ image, key: CROP_KEYS.straighten, prev: d.stored, next: d.pos }],
        });
    } else if (d) crop.onCommit();
    try {
      (e.currentTarget as Element).releasePointerCapture(e.pointerId);
    } catch {
      /* no-op */
    }
  };

  // Box size in px, for overlays that depend on its real shape (Diagonal).
  const [px, setPx] = useState({ w: 0, h: 0 });
  useEffect(() => {
    const el = containerRef.current;
    if (!el) return;
    const ro = new ResizeObserver(([en]) => setPx({ w: en.contentRect.width, h: en.contentRect.height }));
    ro.observe(el);
    return () => ro.disconnect();
  }, []);
  const boxPx = { w: (px.w * rect.w) / 100, h: (px.h * rect.h) / 100 };

  return (
    <div
      ref={containerRef}
      data-loupe-ui="crop"
      // Above every photo layer (masks, faces, the WebGL photo).
      className="absolute inset-0 z-20"
      style={{ cursor: ROTATE_CURSOR }}
      onPointerDown={onPointerDownOutside}
      onPointerMove={onPointerMove}
      onPointerUp={onPointerUp}
      onPointerCancel={onPointerUp}
    >
      {/* Darken the area outside the crop using box-shadow trick on the frame */}
      <div
        className="pointer-events-none absolute"
        style={{
          left: `${rect.x}%`,
          top: `${rect.y}%`,
          width: `${rect.w}%`,
          height: `${rect.h}%`,
          boxShadow: "0 0 0 9999px rgba(0,0,0,0.45)",
        }}
      />

      {/* Frame + handles */}
      <div
        className="absolute cursor-move outline outline-1 outline-white/70"
        style={{
          left: `${rect.x}%`,
          top: `${rect.y}%`,
          width: `${rect.w}%`,
          height: `${rect.h}%`,
        }}
        onPointerDown={onPointerDownBody}
      >
        <Guides kind={rotating ? "Grid" : overlay} fine={rotating} size={boxPx} />
        <CornerBrackets />
        <MidSideStubs />
        <ResizeHandles onPointerDownHandle={onPointerDownHandle} />
      </div>
    </div>
  );
}

/** Free resize: each dragged edge follows the pointer. */
function resizeFree(o: Rect, hd: HandleId, dxp: number, dyp: number): Rect {
  let { x, y, w, h } = o;
  const right = x + w;
  const bottom = y + h;
  if (hd.includes("w")) {
    const nx = clamp(x + dxp, 0, right - MIN_SIZE);
    w = right - nx;
    x = nx;
  }
  if (hd.includes("e")) w = clamp(w + dxp, MIN_SIZE, 100 - x);
  if (hd.includes("n")) {
    const ny = clamp(y + dyp, 0, bottom - MIN_SIZE);
    h = bottom - ny;
    y = ny;
  }
  if (hd.includes("s")) h = clamp(h + dyp, MIN_SIZE, 100 - y);
  return { x, y, w, h };
}

/**
 * Shape-locked resize (`rp` = w% / h%). Corners anchor the opposite corner
 * and follow whichever axis the pointer moved further; sides change one
 * dimension and grow the other about the box's centre line. Always inside
 * the photo.
 */
function resizeLocked(o: Rect, hd: HandleId, dxp: number, dyp: number, rp: number): Rect {
  const corner = hd.length === 2;
  const sx = hd.includes("e") ? 1 : hd.includes("w") ? -1 : 0;
  const sy = hd.includes("s") ? 1 : hd.includes("n") ? -1 : 0;
  if (corner) {
    const ax = sx > 0 ? o.x : o.x + o.w; // anchor
    const ay = sy > 0 ? o.y : o.y + o.h;
    let w = o.w + sx * dxp;
    const hFromW = w / rp;
    const hFromY = o.h + sy * dyp;
    // Follow the axis that asks for the bigger box.
    let h = Math.max(hFromW, hFromY);
    w = h * rp;
    const maxW = sx > 0 ? 100 - ax : ax;
    const maxH = sy > 0 ? 100 - ay : ay;
    h = Math.min(h, maxH, maxW / rp);
    h = Math.max(h, MIN_SIZE, MIN_SIZE / rp);
    w = h * rp;
    return { x: sx > 0 ? ax : ax - w, y: sy > 0 ? ay : ay - h, w, h };
  }
  if (sx !== 0) {
    // Left / right side: width follows, height about the horizontal centre line.
    const ax = sx > 0 ? o.x : o.x + o.w;
    const cy = o.y + o.h / 2;
    let w = o.w + sx * dxp;
    const maxW = sx > 0 ? 100 - ax : ax;
    const maxH = 2 * Math.min(cy, 100 - cy);
    w = clamp(w, MIN_SIZE, Math.min(maxW, maxH * rp));
    const h = w / rp;
    return { x: sx > 0 ? ax : ax - w, y: cy - h / 2, w, h };
  }
  // Top / bottom side: height follows, width about the vertical centre line.
  const ay = sy > 0 ? o.y : o.y + o.h;
  const cx = o.x + o.w / 2;
  let h = o.h + sy * dyp;
  const maxH = sy > 0 ? 100 - ay : ay;
  const maxW = 2 * Math.min(cx, 100 - cx);
  h = clamp(h, MIN_SIZE, Math.min(maxH, maxW / rp));
  const w = h * rp;
  return { x: cx - w / 2, y: sy > 0 ? ay : ay - h, w, h };
}

/** The guide lines inside the box (Lightroom's crop overlays). */
function Guides({ kind, fine, size }: { kind: CropOverlayKind; fine: boolean; size: { w: number; h: number } }) {
  if (kind === "None") return null;
  const line = "pointer-events-none absolute bg-white/40";
  const at = (fracs: number[]) => (
    <>
      {fracs.map((f) => (
        <div key={`v${f}`} className={`${line} top-0 bottom-0 w-px`} style={{ left: `${f * 100}%` }} />
      ))}
      {fracs.map((f) => (
        <div key={`h${f}`} className={`${line} left-0 right-0 h-px`} style={{ top: `${f * 100}%` }} />
      ))}
    </>
  );
  if (kind === "Thirds") return at([1 / 3, 2 / 3]);
  if (kind === "Golden Ratio") return at([0.382, 0.618]);
  if (kind === "Grid") {
    const n = fine ? 12 : 6;
    return at(Array.from({ length: n - 1 }, (_, i) => (i + 1) / n));
  }
  // Diagonal: 45° lines from each corner.
  const { w, h } = size;
  if (!w || !h) return null;
  const m = Math.min(w, h);
  return (
    <svg className="pointer-events-none absolute inset-0 h-full w-full" viewBox={`0 0 ${w} ${h}`}>
      <g stroke="rgba(255,255,255,0.45)" strokeWidth={1} vectorEffect="non-scaling-stroke">
        <line x1={0} y1={0} x2={m} y2={m} />
        <line x1={w} y1={0} x2={w - m} y2={m} />
        <line x1={0} y1={h} x2={m} y2={h - m} />
        <line x1={w} y1={h} x2={w - m} y2={h - m} />
      </g>
    </svg>
  );
}

function CornerBrackets() {
  const armLen = 18;
  const thickness = 2;
  const arm = `${armLen}px`;
  const thick = `${thickness}px`;
  // L-shaped white brackets at each corner.
  return (
    <>
      {/* NW */}
      <div
        className="pointer-events-none absolute -left-[2px] -top-[2px]"
        style={{ width: arm, height: thick, background: "white" }}
      />
      <div
        className="pointer-events-none absolute -left-[2px] -top-[2px]"
        style={{ width: thick, height: arm, background: "white" }}
      />
      {/* NE */}
      <div
        className="pointer-events-none absolute -right-[2px] -top-[2px]"
        style={{ width: arm, height: thick, background: "white" }}
      />
      <div
        className="pointer-events-none absolute -right-[2px] -top-[2px]"
        style={{ width: thick, height: arm, background: "white" }}
      />
      {/* SW */}
      <div
        className="pointer-events-none absolute -left-[2px] -bottom-[2px]"
        style={{ width: arm, height: thick, background: "white" }}
      />
      <div
        className="pointer-events-none absolute -left-[2px] -bottom-[2px]"
        style={{ width: thick, height: arm, background: "white" }}
      />
      {/* SE */}
      <div
        className="pointer-events-none absolute -right-[2px] -bottom-[2px]"
        style={{ width: arm, height: thick, background: "white" }}
      />
      <div
        className="pointer-events-none absolute -right-[2px] -bottom-[2px]"
        style={{ width: thick, height: arm, background: "white" }}
      />
    </>
  );
}

function MidSideStubs() {
  // Small perpendicular tick on the middle of each side.
  const len = 14;
  const thick = 2;
  return (
    <>
      {/* top */}
      <div
        className="pointer-events-none absolute -translate-x-1/2"
        style={{ left: "50%", top: -2, width: len, height: thick, background: "white" }}
      />
      {/* bottom */}
      <div
        className="pointer-events-none absolute -translate-x-1/2"
        style={{ left: "50%", bottom: -2, width: len, height: thick, background: "white" }}
      />
      {/* left */}
      <div
        className="pointer-events-none absolute -translate-y-1/2"
        style={{ top: "50%", left: -2, width: thick, height: len, background: "white" }}
      />
      {/* right */}
      <div
        className="pointer-events-none absolute -translate-y-1/2"
        style={{ top: "50%", right: -2, width: thick, height: len, background: "white" }}
      />
    </>
  );
}

function ResizeHandles({
  onPointerDownHandle,
}: {
  onPointerDownHandle: (h: HandleId) => (e: React.PointerEvent) => void;
}) {
  const base = "absolute z-10 h-4 w-4 rounded-full"; // invisible hit areas
  // Each handle gets a fat hit region for easier dragging.
  return (
    <>
      <span
        className={`${base} -left-2 -top-2 cursor-nwse-resize`}
        onPointerDown={onPointerDownHandle("nw")}
      />
      <span
        className={`${base} left-1/2 -top-2 -translate-x-1/2 cursor-ns-resize`}
        onPointerDown={onPointerDownHandle("n")}
      />
      <span
        className={`${base} -right-2 -top-2 cursor-nesw-resize`}
        onPointerDown={onPointerDownHandle("ne")}
      />
      <span
        className={`${base} -right-2 top-1/2 -translate-y-1/2 cursor-ew-resize`}
        onPointerDown={onPointerDownHandle("e")}
      />
      <span
        className={`${base} -right-2 -bottom-2 cursor-nwse-resize`}
        onPointerDown={onPointerDownHandle("se")}
      />
      <span
        className={`${base} left-1/2 -bottom-2 -translate-x-1/2 cursor-ns-resize`}
        onPointerDown={onPointerDownHandle("s")}
      />
      <span
        className={`${base} -left-2 -bottom-2 cursor-nesw-resize`}
        onPointerDown={onPointerDownHandle("sw")}
      />
      <span
        className={`${base} -left-2 top-1/2 -translate-y-1/2 cursor-ew-resize`}
        onPointerDown={onPointerDownHandle("w")}
      />
    </>
  );
}

function clamp(v: number, lo: number, hi: number) {
  return Math.max(lo, Math.min(hi, v));
}
