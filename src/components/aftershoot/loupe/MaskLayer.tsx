import { fromOriented, type Orient } from "./crop-config";
import { useEffect, useRef, useState, type CSSProperties } from "react";
import { sliderKey, useAlbumHistoryContext } from "../history/album-history";
import { prefetchAnalyses } from "./ai-masks";
import { SAMPLE_COUNT, sampleUrl } from "../cull-data";
import { GradientPin, LinearGradientHandles, RadialGradientHandles } from "./GradientTools";
import {
  brushArmed,
  cancelTool,
  commitColorAt,
  commitComponent,
  commitObjectRect,
  commitObjectStroke,
  landOf,
  ensureAnalysis,
  peopleOf,
  getUi,
  layersOf,
  maskActions,
  maskLook,
  maskKeyFor,
  masksOf,
  maskUrl,
  OVERLAY_MODES,
  pinOf,
  boundsOf,
  cancelArea,
  removalPending,
  removalsOf,
  removeArea,
  scanResultsOf,
  selectedLayer,
  startTool,
  useMaskStore,
  type MaskLike,
  type P,
  type Scope,
} from "./mask-store";

// Everything masking draws on the photo, inside the photo's own box (so it
// follows crop / zoom): the masks' local adjustments (always, After view),
// and — while the Masking tool is open — the overlay, pins, gradient handles,
// brush painting, object marquee and the AI busy state. In Object Removal
// (scope "removal") the same interactions work on the photo's removals, plus
// the Lasso and the scan's preview / status.

export const maskImageStyle = (u: string): CSSProperties => ({
  maskImage: u,
  WebkitMaskImage: u,
  maskSize: "100% 100%",
  WebkitMaskSize: "100% 100%",
  maskRepeat: "no-repeat",
  WebkitMaskRepeat: "no-repeat",
});

const TOOL_HINT: Record<string, string> = {
  linear: "Click and drag to draw a Linear Gradient",
  radial: "Click and drag to draw a Radial Gradient",
  object: "Drag a box around the object",
  objectBrush: "Paint over the object  ·  [ ] size",
  lasso: "Draw around the area to remove",
  color: "Click a colour in the photo to sample it",
  brush: "Paint on the photo  ·  Alt to erase  ·  [ ] size",
};

export function MaskLayer({
  photoKey,
  src,
  baseFilter,
  interactive,
  scope = "mask",
  showEffects,
  showRemovals = true,
  historyImage,
}: {
  /** Draw what's been removed (off in the Before view). */
  showRemovals?: boolean;
  /** Masking or Object Removal (while interactive). */
  scope?: Scope;
  /** Album-history image the Masking sliders store their values under. */
  historyImage: number;
  photoKey: string | number;
  src: string;
  baseFilter?: string;
  interactive: boolean;
  showEffects: boolean;
}) {
  const key = maskKeyFor(src, photoKey);
  const { ui } = useMaskStore();
  const history = useAlbumHistoryContext();
  const getSlider = (scope: string, label: string) =>
    history?.getValue(historyImage, sliderKey("mask", scope, label));
  const rootRef = useRef<HTMLDivElement>(null);
  const cursorRef = useRef<HTMLDivElement>(null);
  const [box, setBox] = useState({ w: 0, h: 0 });
  const [dragging, setDragging] = useState(false);
  const [space, setSpace] = useState(false);
  const [altDown, setAltDown] = useState(false);
  const [draft, setDraft] = useState<{ x1: number; y1: number; x2: number; y2: number } | null>(null);
  const [objStroke, setObjStroke] = useState<P[] | null>(null);
  const [lasso, setLasso] = useState<P[] | null>(null);

  useEffect(() => {
    maskActions.setPhoto(key, src);
  }, [key, src]);

  // The store follows the rail this layer is open in — re-asserted whenever
  // they differ (e.g. after the store module reloads), not just on rail change.
  useEffect(() => {
    if (interactive && ui.scope !== scope) maskActions.setScope(scope);
  }, [interactive, scope, ui.scope]);

  // Opening Masking analyses the photo with the AI models — once per photo
  // file, kept forever (IndexedDB), so Subject / People / Background are instant.
  useEffect(() => {
    if (!interactive || scope !== "mask") return;
    void ensureAnalysis().catch(() => undefined);
    // The rest of the album is analysed in the background, one photo at a time
    // in a worker, so the photo on screen is never kept waiting (it jumps the queue).
    prefetchAnalyses(Array.from({ length: SAMPLE_COUNT }, (_, i) => sampleUrl(i)));
  }, [interactive, scope, key, src]);

  useEffect(() => {
    const el = rootRef.current;
    if (!el) return;
    const ro = new ResizeObserver(() => {
      const w = el.offsetWidth;
      const h = el.offsetHeight;
      setBox({ w, h });
      if (w && h) maskActions.setAspect(w / h);
    });
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  // The layer sits inside the zoomed photo frame. k = on-screen px per layer px,
  // so handles, pins and labels can stay a constant on-screen size.
  const [k, setK] = useState(1);
  useEffect(() => {
    if (!interactive) return;
    let raf = 0;
    let last = 1;
    const tick = () => {
      const el = rootRef.current;
      if (el?.offsetWidth) {
        const z = screenScale(el);
        if (z > 0 && Math.abs(z - last) / last > 0.005) {
          last = z;
          el.style.setProperty("--k", String(z));
          setK(z);
        }
      }
      raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [interactive]);

  const aspect = box.w && box.h ? box.w / box.h : ui.aspect;
  const masks = masksOf(key);
  // What the rows / pins / overlay work on: masks, or removals in Object Removal.
  const removing = interactive && scope === "removal";
  const layers = interactive ? layersOf(key, scope) : masks;
  // Read from this layer's own list (masks or removals), never the other one.
  const selLayer = ui.photo === key ? (layers.find((m) => m.id === ui.selMask) ?? null) : null;
  const sel = { mask: selLayer, comp: selLayer?.components.find((c) => c.id === ui.selComp) ?? null };

  /* ------------------------------------------------------------ keyboard */
  useEffect(() => {
    if (!interactive) return;
    const typing = (t: EventTarget | null) => {
      const el = t as HTMLElement | null;
      return !!el && (/^(INPUT|TEXTAREA|SELECT)$/.test(el.tagName) || el.isContentEditable);
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Alt") setAltDown(e.type === "keydown");
      if (e.code === "Space" && !typing(e.target)) setSpace(e.type === "keydown");
      if (e.type !== "keydown" || typing(e.target) || e.metaKey || e.ctrlKey) return;
      const u = getUi();
      const stop = () => {
        e.preventDefault();
        e.stopPropagation();
        e.stopImmediatePropagation();
      };
      const k = e.key;
      if (k === "Escape") {
        if (u.tool || u.peoplePicker) {
          cancelTool();
          return stop();
        }
        if (u.selComp) {
          maskActions.select(u.selMask, null);
          return stop();
        }
        return;
      }
      // Object Removal: Enter removes the selected area that's waiting.
      if (k === "Enter" && u.scope === "removal" && !u.tool && !u.busy) {
        const r = removalsOf(u.photo).find((x) => x.id === u.selMask);
        if (r && removalPending(r)) {
          removeArea(r.id);
          return stop();
        }
        return;
      }
      if (k === "Delete" || k === "Backspace") {
        const s = selectedLayer();
        if (s.mask && s.comp) maskActions.deleteComp(s.mask.id, s.comp.id);
        else if (s.mask) maskActions.deleteMask(s.mask.id);
        return stop();
      }
      if (k === "o" || k === "O") {
        if (e.shiftKey) {
          const i = OVERLAY_MODES.findIndex((m) => m.id === u.overlay.mode);
          maskActions.overlay({ mode: OVERLAY_MODES[(i + 1) % OVERLAY_MODES.length].id, show: true });
        } else maskActions.overlay({ show: !u.overlay.show });
        return stop();
      }
      if (k === "[" || k === "]") {
        const f = k === "]" ? 1.15 : 1 / 1.15;
        maskActions.brush({ size: Math.max(0.004, Math.min(0.4, u.brush.size * f)) });
        return stop();
      }
      if (k === "h" || k === "H") {
        maskActions.togglePins();
        return stop();
      }
      if (e.shiftKey && u.scope === "mask") {
        const map: Record<string, Parameters<typeof startTool>[0]> = {
          B: "brush",
          M: "linear",
          R: "radial",
          S: "subject",
        };
        const tool = map[k.toUpperCase()];
        if (tool) {
          void startTool(tool, "add", "new");
          return stop();
        }
      }
    };
    window.addEventListener("keydown", onKey, true);
    window.addEventListener("keyup", onKey, true);
    return () => {
      window.removeEventListener("keydown", onKey, true);
      window.removeEventListener("keyup", onKey, true);
    };
  }, [interactive]);

  /* ------------------------------------------------------------- pointer */
  // Undo the frame's zoom on an element (Tailwind v4 translate/scale compose with this).
  const unscale = (origin = "50% 50%"): CSSProperties => ({ transform: "scale(calc(1 / var(--k, 1)))", transformOrigin: origin });
  // Screen → photo point (fractions of the photo as shot), through any
  // Rotate 90° / Flip the photo is drawn with.
  const toPt = (e: { clientX: number; clientY: number }): P => {
    const el = rootRef.current!;
    const r = el.getBoundingClientRect();
    const p = fromOriented(
      { x: (e.clientX - r.left) / r.width, y: (e.clientY - r.top) / r.height },
      orientAt(el),
    );
    return [p.x, p.y];
  };
  // Moves are coalesced to one per frame (latest point wins): mouse moves come
  // faster than a mask can be re-rendered. `raw` passes every point (strokes).
  const track = (onMove: (p: P) => void, onUp?: (p: P) => void, raw = false) => {
    setDragging(true);
    let frame = 0;
    let latest: P | null = null;
    const flush = () => {
      frame = 0;
      if (latest) onMove(latest);
      latest = null;
    };
    const mv = (ev: PointerEvent) => {
      if (raw) return onMove(toPt(ev));
      latest = toPt(ev);
      if (!frame) frame = requestAnimationFrame(flush);
    };
    const up = (ev: PointerEvent) => {
      window.removeEventListener("pointermove", mv);
      window.removeEventListener("pointerup", up);
      cancelAnimationFrame(frame);
      flush();
      setDragging(false);
      onUp?.(toPt(ev));
    };
    window.addEventListener("pointermove", mv);
    window.addEventListener("pointerup", up);
  };
  const stopDown = (e: React.PointerEvent) => {
    e.stopPropagation();
    e.preventDefault();
  };

  const onSurfaceDown = (e: React.PointerEvent) => {
    if (e.button !== 0 || e.metaKey || e.ctrlKey || space) return;
    stopDown(e);
    const p = toPt(e);
    const tool = ui.tool;
    const W = box.w || 1;
    const H = box.h || 1;
    if (tool?.kind === "linear") {
      let ref: { m: string; c: string } | null = null;
      const set = (q: P) => {
        const shape = { t: "linear" as const, x1: p[0], y1: p[1], x2: q[0], y2: q[1] };
        if (!ref) {
          const c = commitComponent("linear", shape);
          ref = { m: getUi().selMask!, c: c.id };
        } else maskActions.updateComp(ref.m, ref.c, (c) => ({ ...c, shape }));
      };
      track(
        (q) => {
          if (ref || Math.hypot((q[0] - p[0]) * W, (q[1] - p[1]) * H) > 6 / k) set(q);
        },
        () => {
          if (!ref) set([p[0], Math.min(1, p[1] + 0.25)]);
        },
      );
      return;
    }
    if (tool?.kind === "radial") {
      let ref: { m: string; c: string } | null = null;
      const set = (rx: number, ry: number) => {
        const shape = { t: "radial" as const, cx: p[0], cy: p[1], rx, ry, rot: 0, feather: 0.5 };
        if (!ref) {
          const c = commitComponent("radial", shape);
          ref = { m: getUi().selMask!, c: c.id };
        } else
          maskActions.updateComp(ref.m, ref.c, (c) =>
            c.shape.t === "radial" ? { ...c, shape: { ...c.shape, rx, ry } } : c,
          );
      };
      track(
        (q) => {
          const rx = Math.abs(q[0] - p[0]);
          const ry = Math.abs(q[1] - p[1]);
          if (ref || Math.hypot(rx * W, ry * H) > 6 / k) set(Math.max(rx, 0.01), Math.max(ry, 0.01));
        },
        () => {
          if (!ref) set(0.18, 0.18 * aspect);
        },
      );
      return;
    }
    if (tool?.kind === "lasso") {
      // Freehand: every point is kept (thinned to ~2 on-screen px), so the area is exactly what was drawn.
      const pts: P[] = [p];
      setLasso([p]);
      let frame = 0;
      track(
        (q) => {
          const l = pts[pts.length - 1];
          if (Math.hypot((q[0] - l[0]) * W, (q[1] - l[1]) * H) < 2 / k) return;
          pts.push(q);
          if (!frame)
            frame = requestAnimationFrame(() => {
              frame = 0;
              setLasso([...pts]);
            });
        },
        () => {
          cancelAnimationFrame(frame);
          setLasso(null);
          // Esc while drawing cancelled the tool: drop the outline.
          if (getUi().tool?.kind !== "lasso" || pts.length < 3) return;
          let area = 0;
          for (let i = 0; i < pts.length; i++) {
            const [x1, y1] = pts[i];
            const [x2, y2] = pts[(i + 1) % pts.length];
            area += (x1 * y2 - x2 * y1) * W * H;
          }
          if (Math.abs(area) / 2 < 16 / (k * k)) return;
          commitComponent("lasso", { t: "blobs", blobs: [pts], feather: 0 });
        },
        true,
      );
      return;
    }
    if (tool?.kind === "object" && getUi().scope === "mask" && getUi().objectMode === "brush") {
      const pts: P[] = [p];
      setObjStroke([p]);
      let frame = 0;
      track(
        (q) => {
          pts.push(q);
          if (!frame)
            frame = requestAnimationFrame(() => {
              frame = 0;
              setObjStroke([...pts]);
            });
        },
        () => {
          cancelAnimationFrame(frame);
          setObjStroke(null);
          commitObjectStroke(pts);
        },
        true,
      );
      return;
    }
    if (tool?.kind === "object") {
      setDraft({ x1: p[0], y1: p[1], x2: p[0], y2: p[1] });
      track(
        (q) => setDraft({ x1: p[0], y1: p[1], x2: q[0], y2: q[1] }),
        (q) => {
          setDraft(null);
          commitObjectRect(Math.min(p[0], q[0]), Math.min(p[1], q[1]), Math.max(p[0], q[0]), Math.max(p[1], q[1]));
        },
      );
      return;
    }
    if (tool?.kind === "color") {
      commitColorAt(p[0], p[1]);
      return;
    }
    if (brushArmed()) {
      const ref = maskActions.beginStroke(p, e.altKey);
      if (!ref) return;
      let last = p;
      // Points are batched and applied once per frame: mouse moves come faster
      // than the mask can be re-rendered, and queuing them makes paint trail.
      let batch: P[] = [];
      let frame = 0;
      const flush = () => {
        frame = 0;
        if (!batch.length) return;
        const pts = batch;
        batch = [];
        maskActions.extendStroke(ref, pts);
      };
      track(
        (q) => {
          // Distances in photo-width units (y scaled by the box aspect).
          const step = getUi().brush.size * 0.1;
          if (Math.hypot(q[0] - last[0], (q[1] - last[1]) / aspect) < step) return;
          last = q;
          batch.push(q);
          if (!frame) frame = requestAnimationFrame(flush);
        },
        () => {
          cancelAnimationFrame(frame);
          flush();
        },
        true,
      );
      return;
    }
  };

  const onSurfaceMove = (e: React.PointerEvent) => {
    const c = cursorRef.current;
    if (!c || !rootRef.current) return;
    // The layer sits inside the zoomed (maybe turned) photo: place the cursor
    // in the layer's own px, or it drifts off the pointer.
    const el = rootRef.current;
    const [px, py] = toPt(e);
    c.style.transform = `translate(${px * el.offsetWidth}px, ${py * el.offsetHeight}px)`;
    c.style.opacity = "1";
  };

  /* ---------------------------------------------------------- rendering */
  // While the people picker is open, the photo previews what's ticked. In
  // Object Removal, the scan's ticked types preview their objects the same way.
  const picked = removing && ui.removalPicks.length ? (scanResultsOf(key) ?? []).filter((o) => ui.removalPicks.includes(o.type)) : [];
  const pickPreview: MaskLike | null = removing
    ? picked.length && ui.overlay.show
      ? {
          components: picked.map((o, i) => ({
            id: `pick${i}`,
            kind: "object",
            label: o.label,
            mode: "add",
            invert: false,
            shape: { t: "blobs", blobs: [o.blob], feather: 0.004 },
          })),
        }
      : null
    : ui.peoplePicker
    ? ({
        id: "people-preview",
        name: "",
        hidden: false,
        inverted: false,
        components: peopleOf()
          .flatMap((p) => [{ key: p.id, ref: p.ref }, ...p.parts.map((x) => ({ key: `${p.id}:${x.key}`, ref: x.ref }))])
          .filter((x) => ui.peopleSel.includes(x.key))
          .map((x) => ({ id: x.key, kind: "people", label: "", mode: "add", invert: false, shape: { t: "raster", ref: x.ref } })),
      } as unknown as MaskLike)
    : ui.landPicker
      ? ({
          id: "land-preview",
          name: "",
          hidden: false,
          inverted: false,
          components: landOf()
            .filter((x) => ui.landSel.includes(x.key))
            .map((x) => ({ id: x.key, kind: "landscape", label: "", mode: "add", invert: false, shape: { t: "raster", ref: x.ref } })),
        } as unknown as MaskLike)
      : null;
  const overlayMask: MaskLike | null =
    pickPreview ||
    // Overlay = the selected mask, only while Show Overlay is on. Nothing
    // appears / disappears on hover or while dragging.
    (ui.overlay.show && sel.mask) ||
    // A drawn area waiting for Remove / Cancel always shows, overlay on or off.
    (removing && sel.mask && removalPending(sel.mask) && sel.mask) ||
    null;
  const objBrush = interactive && !removing && ui.tool?.kind === "object" && ui.objectMode === "brush" && !space;
  const brushOn = (interactive && brushArmed() && !space) || objBrush;
  const erasing = brushOn && !objBrush && (altDown || ui.brush.erase);
  const cursorPx = ui.brush.size * (box.w || 1);

  return (
    // Outside Masking it only paints (mask previews): it must never take the
    // pointer from other tools (the crop box, brushes) drawn over the photo.
    <div ref={rootRef} className="absolute inset-0" style={{ zIndex: 4, pointerEvents: interactive ? undefined : "none" }}>
      {/* What's been removed: filled from its surroundings (mocked with a
          heavy blur of the photo inside the removed area). */}
      {showRemovals &&
        removalsOf(key).map((r) =>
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
                style={{ filter: `${baseFilter ?? ""} blur(${Math.max(8, (box.w || 1000) * 0.025)}px)`.trim(), transform: "scale(1.04)" }}
              />
            </div>
          ),
        )}

      {/* Local adjustments of every visible mask */}
      {showEffects &&
        masks.map((m) => {
          if (m.hidden || !m.components.length) return null;
          const look = maskLook(m, getSlider);
          if (!look) return null;
          return (
            <div
              key={m.id}
              aria-hidden
              className="pointer-events-none absolute inset-0 overflow-hidden"
              style={maskImageStyle(maskUrl(m, aspect))}
            >
              <img
                src={src}
                alt=""
                draggable={false}
                className="absolute inset-0 h-full w-full max-w-none object-cover"
                style={{ filter: `${baseFilter ?? ""} ${look.filter}`.trim() }}
              />
              {look.washes.map((w, i) => (
                <div
                  key={i}
                  className="absolute inset-0"
                  style={{ background: w.color, opacity: w.opacity, mixBlendMode: w.blend as CSSProperties["mixBlendMode"] }}
                />
              ))}
            </div>
          );
        })}

      {interactive && overlayMask && overlayMask.components.length > 0 && (
        <MaskOverlay mask={overlayMask} aspect={aspect} src={src} />
      )}

      {interactive && (
        <>
          {/* Pointer surface */}
          <div
            className="absolute inset-0"
            // While a tool or the brush takes the drag, the zoomed photo must not
            // pan under it (Cmd-drag zoom and Space-pan still pass through).
            data-loupe-ui={brushOn || ui.tool ? "brush" : undefined}
            style={{
              pointerEvents: space ? "none" : "auto",
              cursor: brushOn ? "none" : ui.tool ? "crosshair" : "default",
            }}
            onPointerDown={onSurfaceDown}
            onPointerMove={onSurfaceMove}
            onPointerLeave={() => cursorRef.current && (cursorRef.current.style.opacity = "0")}
            onContextMenu={(e) => ui.tool && e.preventDefault()}
          />

          {/* Object brush stroke */}
          {objStroke && (
            <svg className="pointer-events-none absolute inset-0 h-full w-full" viewBox={`0 0 ${box.w || 1} ${box.h || 1}`}>
              <polyline
                points={objStroke.map(([x, y]) => `${x * box.w},${y * box.h}`).join(" ")}
                fill="none"
                stroke={ui.overlay.color}
                strokeOpacity={0.5}
                strokeWidth={cursorPx}
                strokeLinecap="round"
                strokeLinejoin="round"
              />
            </svg>
          )}

          {/* Lasso outline */}
          {lasso && (
            <svg className="pointer-events-none absolute inset-0 h-full w-full" viewBox={`0 0 ${box.w || 1} ${box.h || 1}`}>
              <polygon
                points={lasso.map(([x, y]) => `${x * box.w},${y * box.h}`).join(" ")}
                fill={ui.overlay.color}
                fillOpacity={0.25}
                stroke="white"
                strokeWidth={1 / k}
                strokeDasharray={`${4 / k} ${3 / k}`}
              />
            </svg>
          )}

          {/* Object marquee */}
          {draft && (
            <div
              className="pointer-events-none absolute border border-dashed border-white shadow-[0_0_0_1px_rgba(0,0,0,0.5)]"
              style={{
                left: `${Math.min(draft.x1, draft.x2) * 100}%`,
                top: `${Math.min(draft.y1, draft.y2) * 100}%`,
                width: `${Math.abs(draft.x2 - draft.x1) * 100}%`,
                height: `${Math.abs(draft.y2 - draft.y1) * 100}%`,
                borderWidth: 1 / k,
              }}
            />
          )}

          {/* Gradient handles for the selected component */}
          {sel.mask && sel.comp && !ui.tool && (sel.comp.shape.t === "linear" || sel.comp.shape.t === "radial") && (
            sel.comp.shape.t === "linear" ? (
              <LinearGradientHandles
                maskId={sel.mask.id}
                compId={sel.comp.id}
                shape={sel.comp.shape}
                box={box}
                k={k}
                toPt={toPt}
                track={track}
              />
            ) : (
              <RadialGradientHandles
                maskId={sel.mask.id}
                compId={sel.comp.id}
                shape={sel.comp.shape}
                invert={sel.comp.invert}
                box={box}
                k={k}
                toPt={toPt}
                track={track}
              />
            )
          )}

          {/* Pins */}
          {ui.pins &&
            !ui.tool &&
            layers.map((m) => {
              const pin = pinOf(m);
              if (!pin) return null;
              const active = m.id === ui.selMask;
              const first = m.components[0];
              // The gradient being edited shows its own handles instead of a pin.
              if (active && sel.comp && first && sel.comp.id === first.id && (first.shape.t === "linear" || first.shape.t === "radial") && !ui.tool)
                return null;
              if (first && (first.shape.t === "linear" || first.shape.t === "radial"))
                return (
                  <GradientPin
                    key={m.id}
                    kind={first.shape.t}
                    x={pin[0]}
                    y={pin[1]}
                    selected={active}
                    onSelect={() => maskActions.select(m.id, first.id)}
                  />
                );
              return (
                <button
                  key={m.id}
                  type="button"
                  title={m.name}
                  data-loupe-ui="brush"
                  onPointerDown={stopDown}
                  onClick={() => maskActions.select(m.id, m.components[0]?.id ?? null)}
                  className="absolute h-[14px] w-[14px] -translate-x-1/2 -translate-y-1/2 rounded-full border-2 border-white shadow-[0_0_0_1px_rgba(0,0,0,0.6),0_1px_4px_rgba(0,0,0,0.6)]"
                  style={{
                    left: `${pin[0] * 100}%`,
                    top: `${pin[1] * 100}%`,
                    background: active ? "#3b82f6" : "rgba(0,0,0,0.55)",
                    zIndex: 3,
                    opacity: m.hidden ? 0.5 : 1,
                    ...unscale(),
                  }}
                />
              );
            })}

          {/* Brush cursor */}
          {brushOn && (
            <div
              ref={cursorRef}
              aria-hidden
              className="pointer-events-none absolute left-0 top-0"
              style={{ opacity: 0, zIndex: 4 }}
            >
              {/* Inner ring = brush size (full strength); outer ring = where the
                  feather fades out, outside the size, as in Lightroom. */}
              <div
                className="absolute rounded-full border border-white shadow-[0_0_0_1px_rgba(0,0,0,0.5)]"
                style={{ width: cursorPx, height: cursorPx, left: -cursorPx / 2, top: -cursorPx / 2, borderWidth: 1 / k }}
              />
              {ui.brush.feather > 0.01 && (
                <div
                  className="absolute rounded-full border border-dashed border-white/70"
                  style={{
                    width: cursorPx * (1 + ui.brush.feather),
                    height: cursorPx * (1 + ui.brush.feather),
                    left: (-cursorPx * (1 + ui.brush.feather)) / 2,
                    top: (-cursorPx * (1 + ui.brush.feather)) / 2,
                    borderWidth: 1 / k,
                  }}
                />
              )}
              <div className="absolute left-0 top-0" style={unscale("0 0")}>
                <div className="absolute -left-[6px] -top-[1px] h-[2px] w-[12px] bg-white" />
                {!erasing && <div className="absolute -left-[1px] -top-[6px] h-[12px] w-[2px] bg-white" />}
              </div>
            </div>
          )}

          {/* Tool hint */}
          {(ui.tool && TOOL_HINT[ui.tool.kind]) || brushOn ? (
            <div className="pointer-events-none absolute left-1/2 top-3 -translate-x-1/2 whitespace-nowrap rounded-md bg-black/75 px-3 py-1 text-[11px] text-white/90" style={{ zIndex: 5 }}>
              {objBrush ? TOOL_HINT.objectBrush : ui.tool ? TOOL_HINT[ui.tool.kind] : erasing ? "Erasing  ·  release Alt to paint" : TOOL_HINT.brush}
              {ui.tool && <span className="ml-2 text-white/50">Esc to cancel</span>}
            </div>
          ) : null}

          {/* AI masks (or the removal scan) still coming in: a small status, nothing blocked */}
          {(removing ? ui.scanning : ui.analyzing) && !ui.busy && (
            <div className="pointer-events-none absolute bottom-3 left-3 flex items-center gap-2 rounded-md bg-black/70 px-2.5 py-1" style={{ zIndex: 5 }}>
              <div className="h-3 w-3 animate-spin rounded-full border-2 border-[#ababab] border-t-transparent" />
              <span className="text-[11px] text-white/85">{removing ? ui.scanning : ui.analyzing}</span>
            </div>
          )}

          {/* A drawn removal waiting: Remove / Cancel under it. */}
          {removing && !ui.tool && !ui.busy && !dragging && (() => {
            const r = removalsOf(key).find((x) => x.id === ui.selMask);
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
                onPointerDown={stopDown}
                onPointerMove={(e) => {
                  e.stopPropagation();
                  if (cursorRef.current) cursorRef.current.style.opacity = "0";
                }}
              >
                <button
                  type="button"
                  onClick={() => cancelArea(r.id)}
                  className="rounded-[5px] px-2.5 py-1 text-[12px] text-[#ababab] transition-colors hover:bg-white/10 hover:text-white"
                >
                  Cancel
                </button>
                <button
                  type="button"
                  onClick={() => removeArea(r.id)}
                  className="rounded-[5px] bg-blue-500/80 px-2.5 py-1 text-[12px] font-medium text-white transition-colors hover:bg-blue-500"
                >
                  Remove
                </button>
              </div>
            );
          })()}

          {/* Select Object running */}
          {ui.busy && (
            <div className="pointer-events-none absolute inset-0 flex items-center justify-center" style={{ zIndex: 6 }}>
              <div className="flex items-center gap-2 rounded-lg bg-black/80 px-3 py-2">
                <div className="h-3.5 w-3.5 animate-spin rounded-full border-2 border-[#ababab] border-t-transparent" />
                <span className="text-[12px] text-[#e2e2e2]">{ui.busy}</span>
              </div>
            </div>
          )}
        </>
      )}
    </div>
  );
}

/* --------------------------------------------------------------- overlay */

function MaskOverlay({ mask, aspect, src }: { mask: MaskLike; aspect: number; src: string }) {
  const { ui } = useMaskStore();
  const { mode, color, opacity } = ui.overlay;
  const op = opacity / 100;
  const u = maskUrl(mask, aspect);
  const base = "pointer-events-none absolute inset-0";
  if (mode === "color" || mode === "colorBW")
    return (
      <>
        {mode === "colorBW" && (
          <img src={src} alt="" className={`${base} h-full w-full max-w-none object-cover`} style={{ filter: "grayscale(1)" }} />
        )}
        <div className={base} style={{ background: color, opacity: op, ...maskImageStyle(u) }} />
      </>
    );
  if (mode === "imageBlack" || mode === "imageWhite")
    return (
      <div
        className={base}
        style={{
          background: mode === "imageBlack" ? "#000" : "#fff",
          opacity: Math.max(0.6, op),
          ...maskImageStyle(maskUrl(mask, aspect, true)),
        }}
      />
    );
  return (
    <>
      <div className={base} style={{ background: "#000" }} />
      <div className={base} style={{ background: "#fff", ...maskImageStyle(u) }} />
    </>
  );
}

/** The Rotate 90° / Flip the photo is drawn with (set by LoupeImage). */
function orientAt(el: Element): Orient | undefined {
  const v = el.closest<HTMLElement>("[data-orient]")?.dataset.orient;
  if (!v) return undefined;
  const [q, fh, fv] = v.split(",").map(Number);
  return { q, fh: fh === 1, fv: fv === 1 };
}

/** On-screen px per layer px (works for a turned layer too). */
function screenScale(el: HTMLElement) {
  const r = el.getBoundingClientRect();
  return Math.sqrt((r.width * r.height) / Math.max(1, el.offsetWidth * el.offsetHeight));
}
