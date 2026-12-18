import { fromOriented, type Orient } from "./crop-config";
import { useEffect, useRef, useState, type CSSProperties } from "react";
import { sliderKey, useAlbumHistoryContext } from "../history/album-history";
import { prefetchAnalyses, warmObjectModel } from "./ai-masks";
import { SAMPLE_COUNT, sampleUrl } from "../cull-data";
import { RemovalActionBar, RemovalEditBar, RemovalPins, RemovedFills } from "./RemovalCanvas";
import { scanPreviewOf } from "./removal-tools";
import { GradientPin, LinearGradientHandles, RadialGradientHandles } from "./GradientTools";
import { BrushToolbar, BrushToolbarDocked, type ToolbarBrush } from "./BrushToolbar";
import { useMaskHistory } from "./mask-history";
import { getMaskPick, useMaskApple, useMaskPick, useMaskVersionId } from "./mask-version";
import { dockToast, duplicateMaskNamed, removeMaskWithUndo, removePartWithUndo, maskAt, maskTitle, regionsAt, regionComponents, toggleMaskHidden, toggleMaskInverted, useDockHover } from "./region-pick";
import {
  BoundingBox,
  CircleHalf,
  Cloud,
  Cube,
  Gradient,
  Lasso,
  Mountains,
  PaintBrush,
  Palette,
  ScribbleLoop,
  SelectionInverse,
  Stack,
  Sun,
  User,
  UsersThree,
  type Icon,
} from "@phosphor-icons/react";
import {
  brushArmed,
  cancelTool,
  commitColorAt,
  commitComponent,
  createAiMask,
  restoreMasks,
  aiMasksOf,
  type AiMaskItem,
  type ToolKind,
  commitObjectRect,
  maskFocused,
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

export const TOOL_HINT: Record<string, string> = {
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
  const getSlider = (scope: string, label: string) =>
    history?.getValue(historyImage, sliderKey("mask", scope, label));
  const rootRef = useRef<HTMLDivElement>(null);
  const cursorRef = useRef<HTMLDivElement>(null);
  // A short readout by the brush cursor whenever size / feather / opacity
  // change (keys, bar or panel), then it fades: the number only while adjusting.
  const [brushHud, setBrushHud] = useState<string | null>(null);
  const brushSeen = useRef<{ size: number; feather: number; flow: number } | null>(null);
  const [box, setBox] = useState({ w: 0, h: 0 });
  const [dragging, setDragging] = useState(false);
  const [space, setSpace] = useState(false);
  const [altDown, setAltDown] = useState(false);
  // Version 5: point and click on the photo.
  // Versions 5 and 6 (point and click); `dock`: Version 5's dock under the photo.
  const apple = useMaskPick();
  // Versions 1–3: a mask's marker on the photo is its icon (Subject, Sky, …).
  const iconPins = useMaskVersionId() <= 3;
  const dock = useMaskApple();
  // Clicking the photo to make a mask: Version 6 only. Version 5 can't — the
  // AI can't segment everything up front — so masks start from the bar.
  const photoPick = apple && !dock;
  const [shiftDown, setShiftDown] = useState(false);
  // What a click here would take. `level` / `next`: where Tab is on the ladder
  // of regions under the pointer (Person 2 → Subject → Background).
  type Pick = { item: AiMaskItem | null; mask: Mask | null; level: number; count: number; next: string | null };
  const [hover, setHover] = useState<Pick | null>(null);
  const pickLevel = useRef(0);
  const ladderKey = useRef("");
  const lastPt = useRef<P | null>(null);
  const tabPt = useRef<P | null>(null);
  const cycleRef = useRef<(dir: 1 | -1) => boolean>(() => false);
  // A click made before the photo's analysis is ready: done when it lands.
  const [queued, setQueued] = useState<{ p: P; shift: boolean; alt: boolean; photo: string } | null>(null);
  const hoverFrame = useRef(0);
  // Version 5: a mask just picked (in the dock or on the photo) flashes once.
  const [flash, setFlash] = useState<string | null>(null);
  const lastSel = useRef<string | null>(null);
  useEffect(() => {
    const prev = lastSel.current;
    lastSel.current = ui.selMask;
    if (!apple || !interactive || !ui.selMask || ui.selMask === prev || ui.overlay.show) return;
    setFlash(`${ui.selMask}:${Date.now()}`);
    const t = window.setTimeout(() => setFlash(null), 1150);
    return () => window.clearTimeout(t);
  }, [ui.selMask, apple, interactive, ui.overlay.show]);
  const chipRef = useRef<HTMLDivElement>(null);
  const chipPos = useRef({ x: 0, y: 0, flip: false });
  const [draft, setDraft] = useState<{ x1: number; y1: number; x2: number; y2: number } | null>(null);
  const [objStroke, setObjStroke] = useState<P[] | null>(null);
  const [lasso, setLasso] = useState<P[] | null>(null);

  useEffect(() => {
    maskActions.setPhoto(key, src);
  }, [key, src]);

  // Version 5: Masking opens on a clean photo — nothing picked, so no mask is
  // drawn over it until you choose one (in the dock or on the photo). Also on
  // moving to another photo, and on switching to Version 5.
  useEffect(() => {
    if (interactive && apple && scope === "mask" && !getUi().tool) maskActions.select(null);
  }, [interactive, apple, scope, key]);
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
      if (e.key === "Shift") setShiftDown(e.type === "keydown");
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
      // Version 5: ⌘J duplicates the selected mask (as a layer in Photoshop).
      if (
        e.type === "keydown" &&
        (e.metaKey || e.ctrlKey) &&
        e.code === "KeyJ" &&
        !typing(e.target) &&
        getMaskPick() &&
        getUi().scope === "mask" &&
        getUi().selMask
      ) {
        e.preventDefault();
        e.stopPropagation();
        e.stopImmediatePropagation();
        duplicateMaskNamed(getUi().selMask!);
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
        setQueued(null);
        if (u.tool || u.peoplePicker) {
          cancelTool();
          return stop();
        }
        if (u.selComp) {
          maskActions.select(u.selMask, null);
          return stop();
        }
        // Version 5: Esc again clears the selection (nothing picked in the dock).
        if (getMaskPick() && u.scope === "mask" && u.selMask) {
          maskActions.select(null);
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
        // Version 5: a part only when one of several is picked (Parts list);
        // otherwise the mask — always with Undo in the message.
        if (getMaskPick()) {
          if (s.comp && !maskFocused() && s.mask.components.length > 1) removePartWithUndo(s.mask.id, s.comp.id);
          else removeMaskWithUndo(s.mask.id);
          return stop();
        }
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
      // Version 5 keys (none of them taken by the app: 1–9 rate, G is Grid…).
      if (getMaskPick() && u.scope === "mask" && !u.tool) {
        const ms = masksOf(u.photo);
        // ⌥1–⌥9: the mask in that place in the dock.
        if (e.altKey && /^Digit[1-9]$/.test(e.code)) {
          const m = ms[Number(e.code.slice(5)) - 1];
          if (m) maskActions.select(m.id, null, "mask");
          return stop();
        }
        // ⌥[ / ⌥]: the previous / next mask.
        if (e.altKey && (e.code === "BracketLeft" || e.code === "BracketRight")) {
          if (ms.length) {
            const d = e.code === "BracketRight" ? 1 : -1;
            const i = ms.findIndex((m) => m.id === u.selMask);
            const n = i < 0 ? (d > 0 ? 0 : ms.length - 1) : (i + d + ms.length) % ms.length;
            maskActions.select(ms[n].id, null, "mask");
          }
          return stop();
        }
        if (e.shiftKey && !e.altKey && e.code === "KeyH" && u.selMask) {
          toggleMaskHidden(u.selMask);
          return stop();
        }
        if (e.shiftKey && !e.altKey && e.code === "KeyI" && u.selMask) {
          toggleMaskInverted(u.selMask);
          return stop();
        }
        // Tab over the photo: step up what a click would take (Person → Subject → Background).
        if (k === "Tab" && !e.altKey && cycleRef.current(e.shiftKey ? -1 : 1)) return stop();
      }
      // [ ] brush size; ⇧[ ⇧] feather (softer / harder), as in Photoshop.
      if (!e.altKey && (e.code === "BracketLeft" || e.code === "BracketRight")) {
        const up = e.code === "BracketRight";
        if (e.shiftKey) {
          maskActions.brush({ feather: Math.max(0, Math.min(1, Math.round((u.brush.feather + (up ? 0.1 : -0.1)) * 10) / 10)) });
        } else {
          const f = up ? 1.15 : 1 / 1.15;
          maskActions.brush({ size: Math.max(0.004, Math.min(0.4, u.brush.size * f)) });
        }
        return stop();
      }
      // With a brush in hand, 1–9 set its opacity to 10–90%, 0 to 100% (as in
      // Photoshop). Otherwise the keys keep their usual jobs (ratings).
      if (brushArmed() && !e.altKey && !e.shiftKey && /^Digit[0-9]$/.test(e.code)) {
        const n = Number(e.code.slice(5));
        maskActions.brush({ flow: n === 0 ? 1 : n / 10 });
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

  // Version 5: point and click is on whenever nothing else takes the pointer.
  const canPick = () => {
    const u = getUi();
    return (
      photoPick && interactive && scope === "mask" && !u.tool && !brushArmed() && !objectArmed() &&
      !u.peoplePicker && !u.landPicker && !space
    );
  };
  const pickAt = (p: P): Pick => {
    const ladder = regionsAt(p, aspect);
    const lk = ladder.map((x) => x?.ref ?? "-").join("|");
    // A new spot starts at the smallest thing again.
    const t = tabPt.current;
    const moved = !!t && Math.hypot(p[0] - t[0], p[1] - t[1]) > 0.03;
    if (lk !== ladderKey.current || moved) {
      ladderKey.current = lk;
      pickLevel.current = 0;
      tabPt.current = null;
    }
    const level = Math.min(pickLevel.current, ladder.length - 1);
    const n = ladder.length > 1 ? ladder[(level + 1) % ladder.length] : undefined;
    return {
      item: ladder[level] ?? null,
      // Stepped up with Tab: you want the region, not the mask that's there.
      mask: level === 0 ? maskAt(masksOf(getUi().photo), p, aspect) : null,
      level,
      count: ladder.length,
      next: n === undefined ? null : (n?.label ?? "Nothing"),
    };
  };
  cycleRef.current = (dir) => {
    const p = lastPt.current;
    if (!p || !hover || hover.count < 2) return false;
    pickLevel.current = (hover.level + dir + hover.count) % hover.count;
    tabPt.current = p;
    setHover(pickAt(p));
    return true;
  };
  // Click: select the mask that's there, or make one from what's there.
  // ⇧-click / ⌥-click: add it to / take it from the selected mask.
  const doPick = (p: P, shift: boolean, alt: boolean) => {
    const h = pickAt(p);
    const photo = getUi().photo;
    const cur = selected().mask;
    const all = masksOf(photo);
    const it = h.item;
    if (cur && it && (shift || alt)) {
      const mode = alt ? "subtract" : "add";
      const name = maskTitle(cur, all);
      // Already there the same way: nothing to do (no duplicate parts).
      if (cur.components.some((c) => c.shape.t === "raster" && c.shape.ref === it.ref && c.mode === mode))
        return dockToast(`${it.label} is already ${mode === "add" ? "in" : "taken out of"} ${name}`, undefined, true);
      commitComponent(it.kind, { t: "raster", ref: it.ref }, { label: it.label, mode, target: cur.id });
      dockToast(mode === "add" ? `Added ${it.label} to ${name}` : `Took ${it.label} out of ${name}`, undefined, false, {
        label: "Undo",
        run: () => {
          restoreMasks(photo, all);
          maskActions.select(cur.id, null, "mask");
        },
      });
    } else if (h.mask) maskActions.select(h.mask.id, null, "mask");
    else if (it) {
      createAiMask(it.kind, it.ref, it.label);
      // A click that made a mask you didn't want is one tap away from gone.
      dockToast(`Masked ${it.label}`, undefined, false, {
        label: "Undo",
        run: () => {
          restoreMasks(photo, all);
          maskActions.select(cur?.id ?? null, null, "mask");
        },
      });
    } else maskActions.select(null);
  };
  // The queued click, once the photo's regions are in.
  const aiReady = !!aiMasksOf()?.length;
  useEffect(() => {
    if (!queued) return;
    if (getUi().photo !== queued.photo || !canPick()) return setQueued(null);
    if (!aiReady) return;
    setQueued(null);
    doPick(queued.p, queued.shift, queued.alt);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [queued, aiReady, key]);

  const onSurfaceDown = (e: React.PointerEvent) => {
    if (e.button !== 0 || e.metaKey || e.ctrlKey || space) return;
    stopDown(e);
    const p = toPt(e);
    // Click: select the mask that's there, or make one from what's there.
    // ⇧-click / ⌥-click: add it to / take it from the selected mask.
    // Acts on release, and only if the pointer stayed put: a press that
    // wanders off is not a click (nothing is made by accident).
    if (canPick()) {
      const sx = e.clientX;
      const sy = e.clientY;
      const up = (ev: PointerEvent) => {
        window.removeEventListener("pointerup", up, true);
        if (Math.hypot(ev.clientX - sx, ev.clientY - sy) > 5 || !canPick()) return;
        setHover(null);
        // The photo is still being looked at: keep the click and do it the
        // moment the regions are in, rather than doing nothing.
        if (!aiMasksOf()?.length) {
          setQueued({ p, shift: ev.shiftKey, alt: ev.altKey, photo: getUi().photo });
          dockToast("Finding what's in this photo…", "Your click is kept: it'll be masked in a moment", true);
          return;
        }
        doPick(p, ev.shiftKey, ev.altKey);
      };
      window.addEventListener("pointerup", up, true);
      return;
    }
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
    // No hover preview until the photo has a mask: a clean photo stays clean
    // (clicking still makes the first mask).
    if (canPick() && masksOf(getUi().photo).length > 0) {
      const p = toPt(e);
      const el = rootRef.current;
      if (el) {
        // Near the right edge the label sits on the cursor's left.
        chipPos.current = { x: p[0] * el.offsetWidth, y: p[1] * el.offsetHeight, flip: p[0] > 0.72 };
        if (chipRef.current) chipRef.current.style.transform = `translate(${chipPos.current.x}px, ${chipPos.current.y}px)`;
      }
      lastPt.current = p;
      cancelAnimationFrame(hoverFrame.current);
      hoverFrame.current = requestAnimationFrame(() => {
        const h = pickAt(p);
        setHover((o) =>
          o && o.item?.ref === h.item?.ref && o.mask?.id === h.mask?.id && o.level === h.level && o.count === h.count ? o : h,
        );
      });
    } else if (hover) setHover(null);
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
  const cursorPx = ui.brush.size * (box.w || 1);
  useEffect(() => {
    const b = { size: ui.brush.size, feather: ui.brush.feather, flow: ui.brush.flow };
    const was = brushSeen.current;
    brushSeen.current = b;
    if (!was) return;
    const text =
      b.size !== was.size
        ? `Size ${Math.max(1, Math.round(b.size / 0.002))}`
        : b.feather !== was.feather
          ? `Feather ${Math.round(b.feather * 100)}`
          : b.flow !== was.flow
            ? `Opacity ${Math.round(b.flow * 100)}%`
            : null;
    if (!text) return;
    setBrushHud(text);
    const t = setTimeout(() => setBrushHud(null), 900);
    return () => clearTimeout(t);
  }, [ui.brush.size, ui.brush.feather, ui.brush.flow]);

  // Version 5: the dock item under the pointer is spotlit on the photo.
  const dockHoverId = useDockHover();
  const dockMask = apple && interactive ? (masks.find((m) => m.id === dockHoverId && m.components.length) ?? null) : null;
  // What a click would do here, shown on the photo before you click.
  const pickOn = photoPick && interactive && scope === "mask" && !ui.tool && !brushOn && !objArmed && !ui.peoplePicker && !ui.landPicker && !space;
  const selMaskObj = ui.selMask ? (masks.find((m) => m.id === ui.selMask) ?? null) : null;
  const pick: { url: string; tint: string; title: string; hint: string } | null = (() => {
    if (!pickOn || !hover || dockMask) return null;
    const it = hover.item;
    if (!it && !hover.mask && !aiMasksOf()?.length)
      return { url: "", tint: "#ffffff", title: "Finding what's in this photo…", hint: "Clicking works in a moment" };
    const regionUrl = (x: AiMaskItem) => maskUrl({ components: regionComponents(x), inverted: false }, aspect);
    const tabHint = hover.next ? `  ·  Tab: ${hover.next}` : "";
    if (selMaskObj && it && (shiftDown || altDown)) {
      const add = !altDown;
      return {
        url: regionUrl(it),
        tint: add ? "#0a84ff" : "#ff453a",
        title: `${add ? "Add" : "Remove"} ${it.label}`,
        hint: `${add ? "to" : "from"} ${maskTitle(selMaskObj, masks)}`,
      };
    }
    if (hover.mask) {
      const isSel = hover.mask.id === ui.selMask;
      return {
        url: maskUrl(hover.mask, aspect),
        tint: "#ffffff",
        title: maskTitle(hover.mask, masks),
        hint: (isSel ? (it ? `⇧ Add ${it.label}  ·  ⌥ Remove` : "Selected") : "Click to select") + tabHint,
      };
    }
    if (it)
      return {
        url: regionUrl(it),
        tint: "#ffffff",
        title: it.label,
        hint: (selMaskObj ? "Click for a new mask  ·  ⇧ Add  ·  ⌥ Remove" : "Click to mask") + tabHint,
      };
    return null;
  })();
  // Spotlight: the dock's hovered mask, else what a click would take.
  const spot = dockMask ? maskUrl(dockMask, aspect, true) : null;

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

      {/* Version 5: the dock's hovered mask stays lit, the rest of the photo dims. */}
      {apple && interactive && (
        <div
          className="pointer-events-none absolute inset-0 bg-black transition-opacity duration-200"
          style={{ opacity: spot ? 0.6 : 0, ...(spot ? maskImageStyle(spot) : {}) }}
        />
      )}

      {/* Version 5: what a click would take, softly lit, and its name at the pointer. */}
      {/* Version 5: the mask you just picked flashes on the photo (overlay off),
          so it's always clear where it is. */}
      {apple && interactive && flash && selMaskObj && selMaskObj.components.length > 0 && (
        <div
          key={flash}
          className="pointer-events-none absolute inset-0"
          style={{ background: ui.overlay.color, animation: "as-mask-flash 1100ms ease-out forwards", ...maskImageStyle(maskUrl(selMaskObj, aspect)) }}
        />
      )}
      {apple && interactive && <style>{`@keyframes as-mask-flash{0%{opacity:0}18%{opacity:.55}100%{opacity:0}}`}</style>}

      {/* A click waiting for the photo's analysis: a spinner where it was made. */}
      {apple && interactive && queued && queued.photo === key && (
        <div
          aria-label="Masking here when the photo is ready"
          className="pointer-events-none absolute z-10 -ml-3 -mt-3 h-6 w-6 animate-spin rounded-full border-2 border-white/30 border-t-white shadow-[0_0_0_1px_rgba(0,0,0,0.4)]"
          style={{ left: `${queued.p[0] * 100}%`, top: `${queued.p[1] * 100}%`, ...unscale() }}
        />
      )}

      {pick && (
        <>
          {pick.url && <div
            className="pointer-events-none absolute inset-0 transition-opacity duration-150"
            style={{ background: pick.tint, opacity: pick.tint === "#ffffff" ? 0.3 : 0.42, ...maskImageStyle(pick.url) }}
          />}
          <div
            ref={chipRef}
            className="pointer-events-none absolute left-0 top-0"
            style={{ zIndex: 6, transform: `translate(${chipPos.current.x}px, ${chipPos.current.y}px)` }}
          >
            <div
              style={{
                transform: `scale(${1 / k}) translate(${chipPos.current.flip ? "calc(-100% - 14px)" : "14px"}, 18px)`,
                transformOrigin: "0 0",
              }}
            >
              <div className="whitespace-nowrap rounded-[10px] border border-white/15 bg-[#1c1c1e]/75 px-2.5 py-1.5 leading-tight text-white shadow-2xl shadow-black/40 backdrop-blur-xl">
                <div className="text-[12px] font-semibold tracking-[-0.01em]">{pick.title}</div>
                <div className="text-[11px] text-white/55">{pick.hint}</div>
              </div>
            </div>
          </div>
        </>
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
              cursor: brushOn ? "none" : ui.tool || objArmed ? "crosshair" : pick ? "pointer" : "default",
            }}
            onPointerDown={onSurfaceDown}
            onPointerMove={onSurfaceMove}
            onPointerLeave={() => {
              if (cursorRef.current) cursorRef.current.style.opacity = "0";
              cancelAnimationFrame(hoverFrame.current);
              setHover(null);
            }}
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

          {/* Pins — hidden while dragging (a gradient's handles, a stroke, …)
              so they don't sit on top of what you're working on. */}
          {ui.pins &&
            !removing &&
            !ui.tool &&
            !dragging &&
            layers.map((m) => {
              const pin = pinOf(m);
              if (!pin) return null;
              const active = m.id === ui.selMask;
              // Version 5: the photo stays clean — only the mask you picked
              // shows its dot / handles (click the photo to pick another).
              if (apple && !removing && !active) return null;
              const first = m.components[0];
              // No layers: the selected mask shows a pin on EVERY gradient in it,
              // so each stays editable (click → its handles) without a parts list.
              if (active) {
                const grads = m.components.filter((c) => c.shape.t === "linear" || c.shape.t === "radial");
                const gradPins = grads
                  .filter((c) => c.id !== sel.comp?.id)
                  .map((c) => {
                    const sh = c.shape as Extract<Shape, { t: "linear" | "radial" }>;
                    const [x, y] = sh.t === "linear" ? [(sh.x1 + sh.x2) / 2, (sh.y1 + sh.y2) / 2] : [sh.cx, sh.cy];
                    return (
                      // Versions 1–3: only the one thing you're editing gets the circle.
                      <GradientPin key={c.id} kind={sh.t} x={x} y={y} selected={!iconPins} onSelect={() => maskActions.select(m.id, c.id)} />
                    );
                  });
                if (first && (first.shape.t === "linear" || first.shape.t === "radial")) return gradPins;
                // Editing a gradient in this mask: its handle is the selected
                // thing, so the mask's own icon drops its circle.
                const pinLit = !(sel.comp && (sel.comp.shape.t === "linear" || sel.comp.shape.t === "radial"));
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
                    className={iconPins ? PIN_ICON_CLASS : "absolute h-[14px] w-[14px] -translate-x-1/2 -translate-y-1/2 rounded-full border-2 border-white shadow-[0_0_0_1px_rgba(0,0,0,0.6),0_1px_4px_rgba(0,0,0,0.6)]"}
                    style={{ left: `${pin[0] * 100}%`, top: `${pin[1] * 100}%`, ...(iconPins ? (pinLit ? PIN_ICON_SELECTED : PIN_ICON_UNSEL) : { background: "#3b82f6" }), zIndex: 3, opacity: m.hidden ? 0.5 : 1, ...unscale() }}
                  >
                    {iconPins && <PinIcon kind={first?.kind} active={pinLit} />}
                  </button>,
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
                  className={iconPins ? PIN_ICON_CLASS : "absolute h-[14px] w-[14px] -translate-x-1/2 -translate-y-1/2 rounded-full border-2 border-white shadow-[0_0_0_1px_rgba(0,0,0,0.6),0_1px_4px_rgba(0,0,0,0.6)]"}
                  style={{
                    left: `${pin[0] * 100}%`,
                    top: `${pin[1] * 100}%`,
                    ...(iconPins ? { ...(active ? PIN_ICON_SELECTED : PIN_ICON_UNSEL) } : { background: active ? "#3b82f6" : "rgba(0,0,0,0.55)" }),
                    zIndex: 3,
                    opacity: m.hidden ? 0.5 : 1,
                    ...unscale(),
                  }}
                >
                  {iconPins && <PinIcon kind={first?.kind} active={active} />}
                </button>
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
              {brushHud && (
                <div className="absolute left-0" style={{ top: (cursorPx * (1 + ui.brush.feather)) / 2, ...unscale("0 0") }}>
                  <div className="mt-2 -translate-x-1/2 whitespace-nowrap rounded-full bg-black/75 px-2.5 py-0.5 text-[11px] font-medium tabular-nums text-white shadow">
                    {brushHud}
                  </div>
                </div>
              )}
              <div className="absolute left-0 top-0" style={unscale("0 0")}>
                <div className="absolute -left-[6px] -top-[1px] h-[2px] w-[12px] bg-white" />
                {!takesAway && <div className="absolute -left-[1px] -top-[6px] h-[12px] w-[2px] bg-white" />}
              </div>
            </div>
          )}

          {/* Tool hint (Version 5 shows it in its dock) */}
          {!(dock && !removing) && ((ui.tool && TOOL_HINT[ui.tool.kind]) || brushOn) ? (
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
          {removing && !ui.tool && !ui.busy && !dragging && (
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

/** Select Object's box / brush for the active run: the tool's own choice, else Masking's switch (Object Removal: box). */
function objectVariant(): "box" | "brush" {
  const u = getUi();
  return u.tool?.variant ?? (u.scope === "mask" ? u.objectMode : "box");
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
export function MaskBrushToolbar({
  docked = false,
  noTools = false,
  title,
  dock,
}: { docked?: boolean; noTools?: boolean; title?: string; dock?: "left" | "right" } = {}) {
  // noTools: no Brush / Object tool picks (Version 2 picks tools from Add / Subtract).
  const brush = useMaskBrush(docked || noTools);
  return docked ? <BrushToolbarDocked brush={brush} title={title} /> : <BrushToolbar brush={brush} dock={dock} />;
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
  const putDown = () => (ui.tool ? cancelTool() : maskActions.select(ui.selMask, null));

  const startObject = (tool: BarTool, mode: "add" | "subtract") => {
    maskActions.objectMode(tool === "objBrush" ? "brush" : "box");
    void startTool("object", mode, target);
  };
  const startBrush = (erase: boolean) => {
    if (objTool) cancelTool();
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

// Versions 1–3: the marker on the photo shows the mask's icon instead of a
// plain dot — just the icon with a soft shadow; the selected mask's icon sits
// in a white circle (dark icon).
const PIN_ICON_CLASS =
  "absolute flex -translate-x-1/2 -translate-y-1/2 items-center justify-center transition-[opacity,transform] duration-150 hover:scale-110 hover:opacity-100";
/** Selected: the icon sits in a white circle, dark icon. */
const PIN_ICON_SELECTED = {
  width: 26,
  height: 26,
  borderRadius: 9999,
  background: "#ffffff",
  color: "#1c1c1e",
  // A soft halo round the white chip: "this one" without a colour.
  boxShadow: "0 0 0 3px rgba(255,255,255,0.28), 0 2px 10px rgba(0,0,0,0.45)",
} as const;
// Not selected: a small frosted-glass chip with a white icon.
const PIN_ICON_UNSEL = {
  width: 22,
  height: 22,
  borderRadius: 9999,
  color: "#ffffff",
  // Frosted glass (as Apple's on-photo controls): reads on white sky and black.
  background: "rgba(24,24,26,0.5)",
  backdropFilter: "blur(10px) saturate(1.8)",
  WebkitBackdropFilter: "blur(10px) saturate(1.8)",
  boxShadow: "inset 0 0 0 0.5px rgba(255,255,255,0.35), 0 1px 4px rgba(0,0,0,0.35)",
} as const;

const PIN_ICONS: Partial<Record<ToolKind, Icon>> = {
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

function PinIcon({ kind, active }: { kind: ToolKind | undefined; active?: boolean }) {
  const I = (kind && PIN_ICONS[kind]) || PaintBrush;
  return <I size={active ? 14 : 12} weight="fill" aria-hidden />;
}
