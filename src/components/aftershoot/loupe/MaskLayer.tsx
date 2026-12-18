import { cropViewOf, fromOriented, type Orient } from "./crop-config";
import { useEffect, useLayoutEffect, useRef, useState, type CSSProperties } from "react";
import { sliderKey, useAlbumHistoryContext } from "../history/album-history";
import { prefetchAnalyses, warmObjectModel } from "./ai-masks";
import { SAMPLE_COUNT, sampleUrl } from "../cull-data";
import { RemovalActionBar, RemovalEditBar, RemovalPins, RemovedFills } from "./RemovalCanvas";
import { scanPreviewOf } from "./removal-tools";
import { useRetouchVersion } from "./retouch-version";
import { GradientPin, LinearGradientHandles, RadialGradientHandles } from "./GradientTools";
import { createPortal } from "react-dom";
import { usePhotoChrome } from "./photo-chrome";
import { BrushToolbar, BrushToolbarDocked, type ToolbarBrush, type ToolbarDock } from "./BrushToolbar";
import { useMaskHistory } from "./mask-history";
import { BoundingBox, PaintBrush, ScribbleLoop } from "@phosphor-icons/react";
import {
  brushArmed,
  brushSizeOnPhoto,
  setBrushViewZoom,
  cancelTool,
  DRAFT_ID,
  commitColorAt,
  commitComponent,
  commitObjectRect,
  maskFocused,
  partIsOff,
  objectArmed,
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
  maskCanvas,
  OVERLAY_MODES,
  pinOf,
  draftActions,
  draftLayer,
  hasDraft,
  removeDraft,
  removalPending,
  removalsOf,
  removeArea,
  deleteRemoval,
  selected,
  selectedLayer,
  startTool,
  useMaskStore,
  type MaskLike,
  type Mask,
  type Shape,
  type P,
  type Scope,
  objectPartInHand,
} from "./mask-store";

// Everything masking draws on the photo, inside the photo's own box (so it
// follows crop / zoom): the masks' local adjustments (always, After view),
// and — while the Masking tool is open — the overlay, pins, gradient handles,
// brush painting, object marquee and the AI busy state. In Object Removal
// (scope "removal") the same interactions work on the photo's removals, plus
// the Lasso; its own pieces (removed fill, Remove bar, scan preview) are in RemovalCanvas.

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
  src: nextSrc,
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
  // Moving to another photo: keep showing this photo's masks (and the panel's)
  // until the next photo has decoded and is on screen — the WebGL photo holds
  // the old frame until then too — and then swap both together, so the next
  // photo's masks never appear over the previous photo.
  const nextKey = maskKeyFor(nextSrc, photoKey);
  const [shown, setShown] = useState({ key: nextKey, src: nextSrc });
  useEffect(() => {
    if (shown.key === nextKey && shown.src === nextSrc) return;
    let dead = false;
    const im = new Image();
    im.src = nextSrc;
    im.decode()
      .catch(() => undefined)
      .then(() => {
        if (!dead) setShown({ key: nextKey, src: nextSrc });
      });
    return () => {
      dead = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [nextKey, nextSrc]);
  const { key, src } = shown;
  // Mask operations are history steps (⌘Z / ⇧⌘Z undo / redo them).
  useMaskHistory(historyImage, nextKey);
  const { ui } = useMaskStore();
  const history = useAlbumHistoryContext();
  // The applied crop: pins sit on the part of the photo it shows.
  const cropView = cropViewOf(history, historyImage);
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
  // Leaving Object Removal (another tool or tab, or the loupe) drops an unsaved draft.
  useEffect(() => {
    if (!interactive || scope !== "removal") draftActions.discard();
  }, [interactive, scope]);
  useEffect(() => () => draftActions.discard(), []);

  // Object select: load the object model and encode this photo as soon as
  // Masking or Object Removal opens, so the first box gets a mask at once.
  useEffect(() => {
    if (interactive && src) warmObjectModel(src);
  }, [interactive, src]);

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
          setBrushViewZoom(z);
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
  const retouchV2 = useRetouchVersion() === 2;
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
      // ⌘Z / ⇧⌘Z while a removal is being drawn: the draft's own undo / redo
      // (ahead of the album's, which never sees it).
      if (
        e.type === "keydown" &&
        (e.metaKey || e.ctrlKey) &&
        e.key.toLowerCase() === "z" &&
        !typing(e.target) &&
        getUi().scope === "removal" &&
        hasDraft()
      ) {
        e.preventDefault();
        e.stopPropagation();
        e.stopImmediatePropagation();
        if (e.shiftKey) draftActions.redo();
        else draftActions.undo();
        return;
      }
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
      // Object Removal: Enter removes the draft (or a removed area that was changed).
      if (k === "Enter" && u.scope === "removal" && !u.tool && !u.busy) {
        if (draftLayer()) {
          removeDraft();
          return stop();
        }
        // A removed area with changes: Enter is Save Changes. Editing with
        // nothing changed: Enter closes it.
        const r = removalsOf(u.photo).find((x) => x.id === (u.editing ?? u.selMask));
        if (r && removalPending(r)) {
          removeArea(r.id);
          return stop();
        }
        if (u.editing) {
          maskActions.doneEditing();
          return stop();
        }
        return;
      }
      if (k === "Delete" || k === "Backspace") {
        // Object Removal: the selected part, else the removal. Masking (no
        // layers): the mask — or, while a gradient's handles are up, just that gradient.
        if (getUi().scope === "removal") {
          const r = selectedLayer();
          if (r.mask && r.comp) maskActions.deleteComp(r.mask.id, r.comp.id);
          else if (r.mask && removalsOf(getUi().photo).some((x) => x.id === r.mask!.id)) deleteRemoval(r.mask.id);
          else if (r.mask) maskActions.deleteMask(r.mask.id);
          return stop();
        }
        // Masking: same as the Delete button — the mask if the mask itself was
        // selected (its row / dot), else the selected part (Subject, Brush,
        // gradient, …), then carry on with the mask's first remaining part.
        const s = selected();
        if (!s.mask) return;
        if (u.tool) cancelTool();
        if (s.comp && !maskFocused()) {
          const rest = s.mask.components.filter((c) => c.id !== s.comp!.id);
          maskActions.deleteComp(s.mask.id, s.comp.id);
          if (rest.length) maskActions.select(s.mask.id, rest[0].id);
        } else maskActions.deleteMask(s.mask.id);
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
  // Where the last drag (a stroke, a box, a lasso) let go: Object Removal's
  // Cancel / Remove Object bar appears there.
  const [lastUp, setLastUp] = useState<P | null>(null);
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
      const end = toPt(ev);
      setLastUp(end);
      onUp?.(end);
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
    // Object: picked from Add / Subtract, or (Masking) an Object part selected —
    // then the pick refines that part (see commitObjectRect).
    if (objectArmed() && objectVariant() === "brush") {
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
    if (objectArmed()) {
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
          const step = brushSizeOnPhoto() * 0.1;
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

  // Brush settings being changed off the photo (the toolbar, the collapsed
  // tool card): the brush ring shows in the middle of the photo, so its size
  // and feather can be seen changing. See previewBrushCursor.
  useEffect(() => {
    const on = (e: Event) => {
      const c = cursorRef.current;
      const el = rootRef.current;
      if (!c || !el) return;
      if ((e as CustomEvent<boolean>).detail) {
        // The middle of the photo as you see it: zoomed in or panned, the
        // photo's own middle may be off-screen, so clip it to what shows
        // (every clipping ancestor) and take that area's centre.
        let r = el.getBoundingClientRect();
        let L = r.left, T = r.top, R = r.right, B = r.bottom;
        for (let a = el.parentElement; a; a = a.parentElement) {
          if (getComputedStyle(a).overflow === "visible") continue;
          r = a.getBoundingClientRect();
          L = Math.max(L, r.left);
          T = Math.max(T, r.top);
          R = Math.min(R, r.right);
          B = Math.min(B, r.bottom);
        }
        L = Math.max(L, 0);
        T = Math.max(T, 0);
        R = Math.min(R, window.innerWidth);
        B = Math.min(B, window.innerHeight);
        const [px, py] = R > L && B > T ? toPt({ clientX: (L + R) / 2, clientY: (T + B) / 2 }) : [0.5, 0.5];
        c.style.transform = `translate(${px * el.offsetWidth}px, ${py * el.offsetHeight}px)`;
        c.style.opacity = "1";
      } else c.style.opacity = "0";
    };
    window.addEventListener(BRUSH_PREVIEW_EVENT, on);
    return () => window.removeEventListener(BRUSH_PREVIEW_EVENT, on);
  }, []);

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
  // While a picker is open, the photo previews what's ticked — or, while the
  // mouse is over a row, just that row's mask. In Object Removal, the scan's
  // ticked types preview their objects the same way.
  const scanPreview: MaskLike | null = removing && ui.overlay.show ? scanPreviewOf(key, ui.removalPicks) : null;
  const pickPreview: MaskLike | null = ui.peoplePicker
    ? ({
        id: "people-preview",
        name: "",
        hidden: false,
        inverted: false,
        components: peopleOf()
          .flatMap((p) => [{ key: p.id, ref: p.ref }, ...p.parts.map((x) => ({ key: `${p.id}:${x.key}`, ref: x.ref }))])
          .filter((x) => (ui.pickHover ? x.key === ui.pickHover : ui.peopleSel.includes(x.key)))
          .map((x) => ({ id: x.key, kind: "people", label: "", mode: "add", invert: false, shape: { t: "raster", ref: x.ref } })),
      } as unknown as MaskLike)
    : ui.landPicker
      ? ({
          id: "land-preview",
          name: "",
          hidden: false,
          inverted: false,
          components: landOf()
            .filter((x) => (ui.pickHover ? x.key === ui.pickHover : ui.landSel.includes(x.key)))
            .map((x) => ({ id: x.key, kind: "landscape", label: "", mode: "add", invert: false, shape: { t: "raster", ref: x.ref } })),
        } as unknown as MaskLike)
      : removing
        ? scanPreview
        : null;
  const overlayMask: MaskLike | null =
    pickPreview ||
    // Overlay = the selected mask, only while Show Overlay is on. Nothing
    // appears / disappears on hover or while dragging.
    // A tool picked for a NEW mask (Brush, Object, gradients, …) starts
    // clean: the previously selected mask's overlay goes right away.
    // A hidden mask shows no overlay either.
    // Exception: hovering a mask's thumbnail in the Masks list previews that
    // mask (hidden or not, overlay on or off) until the mouse leaves it.
    (!removing && layers.find((l) => l.id === ui.hoverMask)) ||
    (ui.overlay.show && !(ui.tool && ui.tool.target === "new") && sel.mask && !sel.mask.hidden && sel.mask) ||
    // Object Removal: the selected area always shows (the draft, or a removed
    // area opened from its pin), overlay on or off; else the one whose pin is hovered.
    (removing && sel.mask) ||
    (removing && !ui.tool && layers.find((l) => l.id === ui.hoverMask)) ||
    null;
  const objArmed = interactive && objectArmed();
  const objBrush = objArmed && objectVariant() === "brush" && !space;
  const brushOn = (interactive && brushArmed() && !space) || objBrush;
  const erasing = brushOn && !objBrush && (altDown !== ui.brush.erase);
  // A Subtract brush (Subtract → Brush) takes area away when it paints, so its
  // cursor shows "−"; its eraser gives area back, so that shows "+".
  const subtractBrush = ui.tool
    ? ui.tool.kind === "brush" && ui.tool.mode === "subtract"
    : sel.comp?.shape.t === "brush" && sel.comp.mode === "subtract";
  const takesAway = erasing !== subtractBrush;
  // Same on-screen size at any zoom (see brushSizeOnPhoto).
  const cursorPx = brushSizeOnPhoto(ui.brush.size) * (box.w || 1);

  return (
    // Outside Masking it only paints (mask previews): it must never take the
    // pointer from other tools (the crop box, brushes) drawn over the photo.
    <div ref={rootRef} className="absolute inset-0" style={{ zIndex: 4, pointerEvents: interactive ? undefined : "none" }}>
      {/* What's been removed: filled from its surroundings (mocked with a
          heavy blur of the photo inside the removed area). */}
      {showRemovals && (
        <RemovedFills photo={key} src={src} aspect={aspect} width={box.w} baseFilter={baseFilter} />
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

      {/* Hidden while the pointer is on the mask's adjustment sliders (the
          panel sets body.as-mask-adjusting), so you see the edit itself. */}
      {interactive && overlayMask && overlayMask.components.length > 0 && (
        <div
          className={`pointer-events-none absolute inset-0 transition-opacity duration-150 ${
            pickPreview ? "" : "[body.as-mask-adjusting_&]:opacity-0"
          }`}
        >
          <MaskOverlay mask={overlayMask} aspect={aspect} src={src} />
        </div>
      )}

      {interactive && (
        <>
          {/* Pointer surface */}
          <div
            className="absolute inset-0"
            // Marks the drawing surface (the Add / Subtract bar hides while you draw on it).
            data-mask-surface
            // While a tool or the brush takes the drag, the zoomed photo must not
            // pan under it (Cmd-drag zoom and Space-pan still pass through).
            data-loupe-ui={brushOn || ui.tool || objArmed ? "brush" : undefined}
            style={{
              pointerEvents: space ? "none" : "auto",
              cursor: brushOn ? "none" : ui.tool || objArmed ? "crosshair" : "default",
            }}
            onPointerDown={onSurfaceDown}
            onPointerMove={onSurfaceMove}
            onPointerLeave={() => cursorRef.current && (cursorRef.current.style.opacity = "0")}
            onContextMenu={(e) => {
              if (ui.tool) e.preventDefault();
            }}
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

          {/* Drawn unclipped over the photo: a gradient's lines and handles stay
              visible (and draggable) past the photo's edge, as in Lightroom. */}
          <PhotoChrome k={k}>
          {/* Gradient tool armed: the press can start off the photo too (the
              drag already runs anywhere), so this surface reaches past its
              edge to the whole canvas. */}
          {(ui.tool?.kind === "linear" || ui.tool?.kind === "radial") && !space && (
            <div
              data-loupe-ui="brush"
              className="pointer-events-auto absolute"
              style={{ inset: -10000, cursor: "crosshair" }}
              onPointerDown={onSurfaceDown}
              onContextMenu={(e) => e.preventDefault()}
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
          </PhotoChrome>

          {/* Object Removal: a dot on each removed area (hover: name · click to
              edit), and the selected one's Add / Subtract / ✓ / delete bar. */}
          {removing && ui.pins && !ui.tool && !dragging && <RemovalPins photo={key} onPointerDown={stopDown} />}
          {removing && (
            <RemovalEditBar
              photo={key}
              hidden={dragging}
              onPointerDown={stopDown}
              onPointerMove={(e) => {
                e.stopPropagation();
                if (cursorRef.current) cursorRef.current.style.opacity = "0";
              }}
            />
          )}

          <PhotoChrome k={k}>
          {/* Pins — hidden while dragging (a gradient's handles, a stroke, …)
              so they don't sit on top of what you're working on. */}
          {ui.pins &&
            !removing &&
            !ui.tool &&
            !dragging &&
            layers.map((m) => {
              const pin = pinOf(m, cropView);
              if (!pin) return null;
              const active = m.id === ui.selMask;
              const first = m.components[0];
              // No layers: the selected mask shows a pin on EVERY gradient in it,
              // so each stays editable (click → its handles) without a parts list.
              if (active) {
                const grads = m.components.filter((c) => c.shape.t === "linear" || c.shape.t === "radial");
                const gradPins = grads
                  .filter((c) => c.id !== sel.comp?.id)
                  .map((c) => {
                    const sh = c.shape as Extract<Shape, { t: "linear" | "radial" }>;
                    const c0: [number, number] = sh.t === "linear" ? [(sh.x1 + sh.x2) / 2, (sh.y1 + sh.y2) / 2] : [sh.cx, sh.cy];
                    const [x, y] = cropView ? cropView.clamp(c0, 0.03) : c0;
                    return (
                      <GradientPin key={c.id} kind={sh.t} x={x} y={y} selected onSelect={() => maskActions.select(m.id, c.id)} />
                    );
                  });
                if (first && (first.shape.t === "linear" || first.shape.t === "radial")) return gradPins;
                return [
                  ...gradPins,
                  <button
                    key={m.id}
                    type="button"
                    title={m.name}
                    data-loupe-ui="brush"
                    data-mask-pin={m.id}
                    data-mask-indicator
                    onPointerDown={stopDown}
                    onClick={() => maskActions.select(m.id, m.components[0]?.id ?? null, "mask")}
                    className="pointer-events-auto absolute h-[14px] w-[14px] -translate-x-1/2 -translate-y-1/2 rounded-full border-2 border-white shadow-[0_0_0_1px_rgba(0,0,0,0.6),0_1px_4px_rgba(0,0,0,0.6)]"
                    style={{ left: `${pin[0] * 100}%`, top: `${pin[1] * 100}%`, background: "#3b82f6", zIndex: 3, opacity: m.hidden ? 0.5 : 1, ...unscale() }}
                  />,
                ];
              }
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
                  data-mask-pin={m.id}
                  data-mask-indicator
                  onPointerDown={stopDown}
                  onClick={() => maskActions.select(m.id, m.components[0]?.id ?? null, "mask")}
                  className="pointer-events-auto absolute h-[14px] w-[14px] -translate-x-1/2 -translate-y-1/2 rounded-full border-2 border-white shadow-[0_0_0_1px_rgba(0,0,0,0.6),0_1px_4px_rgba(0,0,0,0.6)]"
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
          </PhotoChrome>

          {/* Brush cursor */}
          {brushOn && (
            <div
              ref={cursorRef}
              aria-hidden
              className="pointer-events-none absolute left-0 top-0"
              style={{ opacity: 0, zIndex: 4 }}
            >
              {/* Inner ring = brush size (full strength); outer ring = where the
                  feather fades out, outside the size, as in Lightroom. The
                  inside is tinted by the opacity (flow), so changing it shows. */}
              <div
                className="absolute rounded-full border border-white shadow-[0_0_0_1px_rgba(0,0,0,0.5)]"
                style={{
                  width: cursorPx,
                  height: cursorPx,
                  left: -cursorPx / 2,
                  top: -cursorPx / 2,
                  borderWidth: 1 / k,
                  background: `rgba(255,255,255,${(ui.brush.flow * 0.35).toFixed(3)})`,
                }}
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
                {!takesAway && <div className="absolute -left-[1px] -top-[6px] h-[12px] w-[2px] bg-white" />}
              </div>
            </div>
          )}

          {/* Tool hint */}
          {(ui.tool && TOOL_HINT[ui.tool.kind]) || brushOn ? (
            <div className="pointer-events-none absolute left-1/2 top-3 -translate-x-1/2 whitespace-nowrap rounded-md bg-black/75 px-3 py-1 text-[11px] text-white/90" style={{ zIndex: 5 }}>
              {objBrush
                ? TOOL_HINT.objectBrush
                : removing && brushOn
                  ? // Object Removal: Brush · Add / Subtract, as on its toolbar.
                    erasing
                    ? altDown
                      ? "Brush · Subtract  ·  release ⌥ to add"
                      : "Brush · Subtract  ·  hold ⌥ to add  ·  [ ] size"
                    : altDown
                      ? "Brush · Add  ·  release ⌥ to subtract"
                      : "Brush · Add  ·  hold ⌥ to subtract  ·  [ ] size"
                  : ui.tool
                    ? TOOL_HINT[ui.tool.kind]
                    : erasing
                      ? altDown
                        ? "Eraser  ·  release Alt for Brush"
                        : "Eraser  ·  hold Alt for Brush"
                      : TOOL_HINT.brush}
              {ui.tool && <span className="ml-2 text-white/50">Esc to cancel</span>}
            </div>
          ) : null}

          {/* AI masks (or the removal scan) still coming in: a small status, nothing blocked */}
          {(removing ? (ui.scanning ?? ui.analyzing) : ui.analyzing) && !ui.busy && (
            <div className="pointer-events-none absolute bottom-3 left-3 flex items-center gap-2 rounded-md bg-black/70 px-2.5 py-1" style={{ zIndex: 5 }}>
              <div className="h-3 w-3 animate-spin rounded-full border-2 border-[#ababab] border-t-transparent" />
              <span className="text-[11px] text-white/85">{removing ? (ui.scanning ?? ui.analyzing) : ui.analyzing}</span>
            </div>
          )}

          {/* A drawn removal waiting: Remove / Cancel under it. */}
          {/* Version 2 keeps it up while a tool picked from its Add / Subtract is in hand. */}
          {removing && (!ui.tool || (retouchV2 && (ui.tool.target === "removal" || ui.tool.target === DRAFT_ID))) && !ui.busy && !dragging && (
            <RemovalActionBar
              photo={key}
              k={k}
              at={lastUp}
              onPointerDown={stopDown}
              onPointerMove={(e) => {
                e.stopPropagation();
                if (cursorRef.current) cursorRef.current.style.opacity = "0";
              }}
            />
          )}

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
  const base = "pointer-events-none absolute inset-0";
  if (mode === "color" || mode === "colorBW")
    return (
      <>
        {mode === "colorBW" && (
          <img src={src} alt="" className={`${base} h-full w-full max-w-none object-cover`} style={{ filter: "grayscale(1)" }} />
        )}
        <OverlayCanvas mask={mask} aspect={aspect} fill={color} opacity={op} />
      </>
    );
  if (mode === "imageBlack" || mode === "imageWhite")
    return (
      <OverlayCanvas mask={mask} aspect={aspect} invert fill={mode === "imageBlack" ? "#000" : "#fff"} opacity={Math.max(0.6, op)} />
    );
  return (
    <>
      <div className={base} style={{ background: "#000" }} />
      <OverlayCanvas mask={mask} aspect={aspect} fill="#fff" opacity={1} />
    </>
  );
}

/** The overlay drawn straight from the mask's canvas (fill where the mask is),
 *  not as a PNG data URL in a CSS mask: dragging a gradient or painting
 *  redraws a canvas each frame instead of encoding and decoding a PNG. */
function OverlayCanvas({
  mask,
  aspect,
  fill,
  opacity,
  invert = false,
}: {
  mask: MaskLike;
  aspect: number;
  fill: string;
  opacity: number;
  invert?: boolean;
}) {
  const ref = useRef<HTMLCanvasElement>(null);
  const src = maskCanvas(mask, aspect, invert);
  useLayoutEffect(() => {
    const cv = ref.current;
    if (!cv) return;
    if (cv.width !== src.width) cv.width = src.width;
    if (cv.height !== src.height) cv.height = src.height;
    const ctx = cv.getContext("2d")!;
    ctx.globalCompositeOperation = "source-over";
    ctx.clearRect(0, 0, cv.width, cv.height);
    ctx.drawImage(src, 0, 0);
    ctx.globalCompositeOperation = "source-in";
    ctx.fillStyle = fill;
    ctx.fillRect(0, 0, cv.width, cv.height);
    ctx.globalCompositeOperation = "source-over";
  }, [src, fill]);
  return <canvas ref={ref} className="pointer-events-none absolute inset-0 h-full w-full" style={{ opacity }} />;
}

/** Select Object's box / brush for the active run: the tool's own choice, else Masking's switch (Object Removal: box). */
function objectVariant(): "box" | "brush" {
  const u = getUi();
  return u.tool?.variant ?? (u.scope === "mask" ? u.objectMode : "box");
}

/**
 * Renders its children in LoupeImage's unclipped layer over the photo (same
 * box, crop, straightening and orientation), so controls can run past the
 * photo's edge. Falls back to rendering in place when there is no such layer.
 */
function PhotoChrome({ k, children }: { k: number; children: React.ReactNode }) {
  const el = usePhotoChrome();
  if (!el) return <>{children}</>;
  return createPortal(
    <div className="pointer-events-none absolute inset-0" style={{ "--k": k } as CSSProperties}>
      {children}
    </div>,
    el,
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

/**
 * Masking's brush as the proto's floating brush toolbar (same one as Object
 * Removal, like the main app): Brush / Eraser, size + settings, reset,
 * collapse. Shown while the brush is armed on the Masking tab.
 */
// Always on the photo while Masking is open (ai-region-select's toolbar):
// disabled until a mask is selected. The pill above it picks the tool — Brush,
// Object Brush or Object Box — and the bar holds that tool's Add / Subtract;
// clicking the pressed one puts the tool down.
type BarTool = "brush" | "objBrush" | "objBox";
// The tool-switcher pill above the toolbar.
const SHOW_TOOL_PILL = true;

/** `docked`: laid out flat in the Masking side panel instead of floating on the photo. */
const BRUSH_PREVIEW_EVENT = "mask-brush-preview";
/** Show (or hide) the brush ring on the photo while its settings change elsewhere. */
export function previewBrushCursor(on: boolean) {
  window.dispatchEvent(new CustomEvent(BRUSH_PREVIEW_EVENT, { detail: on }));
}

export function MaskBrushToolbar({
  docked = false,
  noTools = false,
  title,
  dock,
  initialPos,
}: {
  docked?: boolean;
  noTools?: boolean;
  title?: string;
  dock?: ToolbarDock;
  initialPos?: { x: number; y: number } | null;
} = {}) {
  // noTools: no Brush / Object tool picks (Version 2 picks tools from Add / Subtract).
  const brush = useMaskBrush(docked || noTools);
  return docked ? <BrushToolbarDocked brush={brush} title={title} /> : <BrushToolbar brush={brush} dock={dock} initialPos={initialPos} />;
}

/** Masking's brush / object tool state as the toolbars need it (also used by
 *  Version 2's canvas bar for its size and settings). `docked`: no tool picks. */
export function useMaskBrush(docked = false): ToolbarBrush {
  const { ui } = useMaskStore();
  const [menu, setMenu] = useState<{ x: number; y: number } | null>(null);
  const [picked, setPicked] = useState<BarTool>("brush");
  const armed = brushArmed();
  const b = ui.brush;
  const objTool = ui.tool?.kind === "object" ? ui.tool : null;
  // Object works like Brush: picked from Add / Subtract it makes a new object
  // part; with an Object part selected, its add / subtract refine that part
  // only (subtract = erase from it, never Subtract on the mask).
  const objArmed = objectArmed();
  const objPart = objArmed && !ui.tool;
  // The tool in hand wins; otherwise the one last picked in the pill.
  const current: BarTool = objArmed ? (ui.objectMode === "brush" ? "objBrush" : "objBox") : armed ? "brush" : picked;
  const isObj = current !== "brush";
  // An existing Object part being tuned: the sliders show (and change) its own values.
  const objPartHand = isObj ? objectPartInHand() : null;
  // Where a tool picked here goes: the tool in hand's mask, else the selected one.
  const target = ui.tool ? ui.tool.target : (ui.selMask ?? "new");
  // Size: the photo-width fraction shown on the proto's 1–200 scale.
  const size = Math.max(1, Math.round(b.size / 0.002));
  // Switched off, the bar keeps showing the tool that was last in use.
  useEffect(() => {
    if (current !== picked && (armed || objArmed)) setPicked(current);
  }, [current, armed, objArmed, picked]);
  // Off: drop the tool in hand; the Brush / Object part it painted stays
  // selected (switched off), so turning it back on carries on in that part.
  const putDown = () => {
    if (ui.tool) cancelTool();
    maskActions.partOff(true);
  };
  // The part switched off here, if it's this kind: turning on goes back to it.
  const offPart = (kind: "brush" | "object") => {
    const c = partIsOff() ? selected().comp : null;
    return !!c && (kind === "brush" ? c.shape.t === "brush" : c.kind === "object");
  };

  const startObject = (tool: BarTool, mode: "add" | "subtract") => {
    maskActions.objectMode(tool === "objBrush" ? "brush" : "box");
    if (offPart("object")) return maskActions.partOff(false);
    void startTool("object", mode, target);
  };
  const startBrush = (erase: boolean) => {
    if (objTool) cancelTool();
    if (offPart("brush")) {
      maskActions.partOff(false);
      return maskActions.brush({ erase });
    }
    void startTool("brush", "add", target).then(() => maskActions.brush({ erase }));
  };
  const pick = (t: BarTool) => {
    setPicked(t);
    if (t === current) return;
    // Box ⇄ Brush on a selected object part: same part, just how you pick.
    if (t !== "brush" && objPart) return maskActions.objectMode(t === "objBrush" ? "brush" : "box");
    if (t === "brush") startBrush(false);
    else startObject(t, "add");
  };

  const brush: ToolbarBrush = {
    // Object tools: the pair is Object Box / Object Brush (how you pick), not
    // + / −. Every pick adds to the object part; whether that part adds to or
    // subtracts from the mask is set by the Add / Subtract it was picked from.
    mode: isObj ? (current === "objBox" ? "add" : "subtract") : b.erase ? "subtract" : "add",
    off: isObj ? !objArmed : !armed,
    toggleMode: (m) => {
      if (isObj) {
        const variant = m === "add" ? "box" : "brush";
        if (objArmed && variant === ui.objectMode) return putDown();
        maskActions.objectMode(variant);
        if (!objArmed) startObject(variant === "box" ? "objBox" : "objBrush", "add");
        return;
      }
      const erase = m === "subtract";
      if (armed && erase === b.erase) return putDown();
      if (armed) return maskActions.brush({ erase });
      startBrush(erase);
    },
    icons: isObj ? { add: <BoundingBox size={16} />, subtract: <ScribbleLoop size={16} /> } : undefined,
    labels: isObj ? { add: "Object Box", subtract: "Object Brush" } : { add: "Brush", subtract: "Eraser (hold ⌥)" },
    names: isObj ? { add: "Box", subtract: "Brush" } : { add: "Brush", subtract: "Eraser" },
    hideSize: current === "objBox",
    // Object tools: the panel's Select Object settings (Feather / Edge), plus
    // Size for Object Brush.
    rows: isObj
      ? [
          ...(current === "objBrush"
            ? [{ label: "Brush Size", value: size, min: 1, max: 200, initial: 50, onChange: (n: number) => maskActions.brush({ size: Math.max(0.004, Math.min(0.4, n * 0.002)) }) }]
            : []),
          { label: "Feather", value: objPartHand?.feather ?? ui.objectOpts.feather, min: 0, max: 100, initial: 0, onChange: (v: number) => maskActions.objectOpts({ feather: v }) },
          { label: "Edge", value: objPartHand?.edge ?? ui.objectOpts.edge, min: -100, max: 100, initial: 0, centered: true, onChange: (v: number) => maskActions.objectOpts({ edge: v }) },
        ]
      : undefined,
    // Docked (side panel): only the tool in hand's own controls, no tool picks.
    tools: SHOW_TOOL_PILL && !docked ? [
      { id: "brush", label: "Brush", icon: <PaintBrush size={20} />, onSelect: () => pick("brush") },
      { id: "objBrush", label: "Object Brush", icon: <ScribbleLoop size={20} />, onSelect: () => pick("objBrush") },
      { id: "objBox", label: "Object Box", icon: <BoundingBox size={20} />, onSelect: () => pick("objBox") },
    ] : undefined,
    activeToolId: current,
    // ai-region-select: the whole bar greys out with no paintable mask selected
    // (none, a gradient, or another tool in hand). Collapse and drag still work.
    disabled:
      !armed && !objArmed && (!ui.selMask || !!ui.tool || ["linear", "radial"].includes(selected().comp?.shape.t ?? "")),
    // Changing a setting on the bar shows the brush ring on the photo.
    preview: previewBrushCursor,
    size,
    setSize: (v) => {
      const n = typeof v === "function" ? v(size) : v;
      maskActions.brush({ size: Math.max(0.004, Math.min(0.4, n * 0.002)) });
    },
    feather: Math.round(b.feather * 100),
    setFeather: (n) => maskActions.brush({ feather: n / 100 }),
    opacity: Math.round(b.flow * 100),
    setOpacity: (n) => maskActions.brush({ flow: Math.max(0.01, n / 100) }),
    defaultOpacity: 100,
    menu,
    setMenu,
    // Reset: clears the brush strokes on this mask (the rest of it stays).
    clear: () => {
      const s = selected();
      if (s.mask && s.comp?.shape.t === "brush") return maskActions.deleteComp(s.mask.id, s.comp.id);
      const id = ui.tool ? (ui.tool.target !== "new" ? ui.tool.target : null) : ui.selMask;
      const m = id ? masksOf(ui.photo).find((x) => x.id === id) : undefined;
      const last = m?.components[m.components.length - 1];
      if (m && last && last.kind === "brush" && last.mode === "add") maskActions.deleteComp(m.id, last.id);
    },
  };
  return brush;
}
