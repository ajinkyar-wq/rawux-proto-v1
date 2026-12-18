import { useSyncExternalStore } from "react";
import {
  analyzePhoto,
  cachedAnalysis,
  idbGet,
  idbSet,
  photoFileKey,
  segmentObject,
  type AiMaskOut,
  type AnalyzeResult,
} from "./ai-masks";
import { LANDSCAPE_PARTS, PERSON_PARTS, type LandKey, type PartKey } from "./person-parts";
import { useCullStore } from "@/features/import/store/useCullStore";
import { ensureFill } from "./inpaint";
import type { CropView } from "./crop-config";

// Lightroom-style masking model for the prototype.
//
// A photo has a list of Masks. Each mask is built from Components (Subject,
// Sky, Brush, Linear/Radial Gradient, …) combined with Add / Subtract /
// Intersect, can be inverted / hidden, and carries its own local adjustments.
//
// "AI" detections are dummy shapes generated deterministically per photo the
// first time they're asked for (with a fake "Detecting…" delay), then cached in
// localStorage forever. Masks themselves are persisted in localStorage too.

/* ------------------------------------------------------------------ types */

export type Mode = "add" | "subtract" | "intersect";
export type ToolKind =
  | "subject"
  | "sky"
  | "background"
  | "people"
  | "landscape"
  | "object"
  | "brush"
  | "linear"
  | "radial"
  | "color"
  | "luminance"
  | "depth"
  /** Object Removal: a freehand area. */
  | "lasso";
export type P = [number, number];
export type Stroke = { pts: P[]; size: number; feather: number; flow: number; erase: boolean };
export type Shape =
  | { t: "blobs"; blobs: P[][]; feather: number }
  | { t: "linear"; x1: number; y1: number; x2: number; y2: number }
  | { t: "radial"; cx: number; cy: number; rx: number; ry: number; rot: number; feather: number }
  | { t: "brush"; strokes: Stroke[] }
  /** Real AI mask (greyscale image), looked up by ref — see AI masks below. */
  | {
      t: "raster";
      ref: string;
      /** Object parts: later Object Box / Brush picks in the same part, added
       *  to or erased from it (not from the rest of the mask), in order. */
      extra?: { ref: string; erase: boolean }[];
    };
export type Component = {
  id: string;
  kind: ToolKind;
  label: string;
  mode: Mode;
  invert: boolean;
  shape: Shape;
  /** Range masks: 0–100 refine (grows / shrinks the selection). */
  refine?: number;
  /** Select Object: 0–100 softens the edge. */
  feather?: number;
  /** Select Object: −100…100 shrinks / grows the selection's edge. */
  edge?: number;
};

export const ADJ_KEYS = [
  "temp",
  "tint",
  "exposure",
  "contrast",
  "highlights",
  "shadows",
  "whites",
  "blacks",
  "hue",
  "saturation",
  "texture",
  "clarity",
  "dehaze",
  "sharpness",
  "noise",
  "moire",
  "defringe",
] as const;
export type AdjKey = (typeof ADJ_KEYS)[number];

export type Mask = {
  id: string;
  name: string;
  components: Component[];
  hidden: boolean;
  inverted: boolean;
  /** 0–200, 100 = as set (Lightroom's mask Amount). */
  amount: number;
  adj: Partial<Record<AdjKey, number>>;
  /** Colour tint swatch (null = none). */
  tintColor: string | null;
};

/**
 * Object Removal: an area to remove, built from the same Components as a mask
 * (Add / Subtract only). No adjustments, no invert.
 */
export type Removal = {
  id: string;
  name: string;
  components: Component[];
  hidden: boolean;
  /**
   * What was actually removed (the components when Remove was last run).
   * Drawn with a Manual Patch tool, a removal is pending until Remove; editing
   * it afterwards makes it pending again, and Cancel goes back to this.
   */
  done?: Component[];
  /** Made by Smart Object Removal's scan (not a Manual Patch tool). */
  smart?: boolean;
};
/** What the mask rows, overlay and pins work on: a mask or a removal. */
export type Layer = { id: string; name: string; components: Component[]; hidden: boolean; inverted?: boolean };
/** Which list the canvas and the panel are working on (Masking or Object Removal). */
export type Scope = "mask" | "removal";

type PhotoMasks = { masks: Mask[]; seq: number; removals?: Removal[] };

export type PersonPart = { key: PartKey; label: string; ref: string };
export type Person = {
  id: string;
  name: string;
  ref: string;
  box: [number, number, number, number];
  /** Lightroom's finer parts (face skin, hair, clothes…) that were found. */
  parts: PersonPart[];
};

export type OverlayMode = "color" | "colorBW" | "imageBlack" | "imageWhite" | "whiteBlack";
export const OVERLAY_MODES: { id: OverlayMode; label: string }[] = [
  { id: "color", label: "Color Overlay" },
  { id: "colorBW", label: "Color Overlay on B&W" },
  { id: "imageBlack", label: "Image on Black" },
  { id: "imageWhite", label: "Image on White" },
  { id: "whiteBlack", label: "White on Black" },
];

/** target: "new" = a new mask, "removal" = a new removal, else the mask / removal id to add to. */
export type ActiveTool = {
  kind: ToolKind;
  mode: Mode;
  target: "new" | "removal" | string;
  /** Select Object: box or brush for this run (Masking uses its own Box / Brush switch when unset). */
  variant?: "box" | "brush";
} | null;

export type UiState = {
  photo: string;
  /** Masking or Object Removal: selection, keys and new layers follow it. */
  scope: Scope;
  /** URL of the current photo file (AI masks are computed from it). */
  src: string;
  aspect: number; // width / height of the photo box
  selMask: string | null;
  selComp: string | null;
  /** Set when the MASK itself was selected (its row or dot), as `${mask}|${part}`;
   *  any other selection — a part's row, a part just made — clears it. */
  maskFocus: string | null;
  /** Brush / Object switched off on its bar while its part stays selected, as
   *  `${mask}|${part}`; picking anything else clears it. */
  partOff: string | null;
  hoverMask: string | null;
  /** People / Landscape picker row under the mouse: the photo previews just that mask. */
  pickHover: string | null;
  tool: ActiveTool;
  busy: string | null;
  /** Non-blocking status while the photo's AI masks are still coming in. */
  analyzing: string | null;
  overlay: {
    show: boolean;
    auto: boolean;
    mode: OverlayMode;
    color: string;
    opacity: number;
  };
  pins: boolean;
  brush: { size: number; feather: number; flow: number; erase: boolean; autoMask: boolean };
  peoplePicker: boolean;
  /** Picked keys: "p0" = entire Person 1, "p0:hair" = a part of Person 1. */
  peopleSel: string[];
  /** Picker limited to one person (from its tile), or all people. */
  peopleOnly: string | null;
  /** One mask per picked item instead of one combined mask. */
  peopleSeparate: boolean;
  /** Landscape picker (Add / Subtract → Landscape). */
  landPicker: boolean;
  landSel: LandKey[];
  /** Select Object: drag a box, or paint over the object. */
  objectMode: "box" | "brush";
  /** Object toolbar's subtract: the next pick erases from the selected object part. */
  objectErase: boolean;
  /** Select Object: Feather / Edge given to the next object. */
  objectOpts: { feather: number; edge: number };
  /** Object Removal scan still running (non-blocking status). */
  scanning: string | null;
  /** Object Removal: the result types ticked (previewed on the photo). */
  removalPicks: string[];
  /** A removed area being changed (its "Editing" section): changes apply right away. */
  editing: string | null;
};

/* ------------------------------------------------------------ persistence */

const LS_MASKS = "rawux.masks.v1";
const LS_UI = "rawux.maskUi.v1";

function load<T>(key: string, fallback: T): T {
  try {
    const raw = localStorage.getItem(key);
    return raw ? { ...fallback, ...JSON.parse(raw) } : fallback;
  } catch {
    return fallback;
  }
}
function save(key: string, v: unknown) {
  try {
    localStorage.setItem(key, JSON.stringify(v));
  } catch {
    /* storage full / blocked — keep in memory */
  }
}

let db: Record<string, PhotoMasks> = load(LS_MASKS, {} as Record<string, PhotoMasks>);
/** Settings each rail keeps for itself: Masking and Object Removal work the same way but a
 *  brush / overlay / pins / Select Object change in one never reaches the other. */
type ScopeSettings = Pick<UiState, "overlay" | "brush" | "pins" | "objectOpts">;
type SavedSettings = Partial<Pick<ScopeSettings, "overlay" | "brush" | "pins">>;
// Mask settings stay at the top level (the shape saved before removal had its own).
const savedUi = load(LS_UI, {} as SavedSettings & { removal?: SavedSettings });

function settingsFrom(saved: SavedSettings | undefined, removal = false): ScopeSettings {
  return {
    overlay: {
      show: true,
      auto: true,
      mode: "color",
      color: "#ff3b30",
      opacity: 50,
      // Masking: Show Overlay always starts on (not remembered). Object Removal
      // remembers it and its opacity. Colour / mode are fixed (no UI for them).
      ...(saved?.overlay && removal ? { show: saved.overlay.show, opacity: saved.overlay.opacity ?? 50 } : {}),
    },
    pins: saved?.pins ?? true,
    brush: {
      size: 0.05,
      feather: 0.5,
      flow: 1,
      erase: false,
      autoMask: false,
      ...(saved?.brush ?? {}),
      // Object Removal's brush has only a Size: its feather / flow are fixed.
      ...(removal ? REMOVAL_BRUSH : {}),
    },
    objectOpts: { feather: 0, edge: 0 },
  };
}
/** Object Removal's brush: only Size is the user's; feather and flow are these. */
export const REMOVAL_BRUSH = { feather: 0.5, flow: 1 } as const;
/** The settings of the rail NOT in view (the one in view lives in `ui`). */
const stash: Record<Scope, ScopeSettings> = {
  mask: settingsFrom(savedUi),
  removal: settingsFrom(savedUi.removal, true),
};
/** Each rail's selection when it was left (per photo), to come back to. */
const selStash: Partial<Record<Scope, { photo: string; selMask: string | null; selComp: string | null }>> = {};
function settingsOf(scope: Scope): ScopeSettings {
  return scope === ui.scope
    ? { overlay: ui.overlay, brush: ui.brush, pins: ui.pins, objectOpts: ui.objectOpts }
    : stash[scope];
}

let ui: UiState = {
  photo: "",
  scope: "mask",
  src: "",
  aspect: 1.5,
  selMask: null,
  selComp: null,
  maskFocus: null,
  partOff: null,
  hoverMask: null,
  pickHover: null,
  tool: null,
  busy: null,
  analyzing: null,
  ...stash.mask,
  peoplePicker: false,
  peopleSel: [],
  peopleOnly: null,
  peopleSeparate: false,
  objectMode: "box",
  objectErase: false,
  landPicker: false,
  landSel: [],
  scanning: null,
  removalPicks: [],
  editing: null,
};

let saveTimer: ReturnType<typeof setTimeout> | null = null;
function persistSoon() {
  if (saveTimer) clearTimeout(saveTimer);
  saveTimer = setTimeout(() => {
    save(LS_MASKS, db);
    const pick = ({ overlay, brush, pins }: ScopeSettings): SavedSettings => ({ overlay, brush, pins });
    save(LS_UI, { ...pick(settingsOf("mask")), removal: pick(settingsOf("removal")) });
  }, 250);
}

/* -------------------------------------------------------------- reactivity */

let version = 0;
const listeners = new Set<() => void>();
function emit(persist = true) {
  version++;
  if (persist) persistSoon();
  listeners.forEach((l) => l());
}
const subscribe = (l: () => void) => {
  listeners.add(l);
  return () => listeners.delete(l);
};

// While you drag on the photo (painting, moving a gradient or its handles),
// the side panel and Masks list don't need to redraw every frame: `lazy`
// subscribers hold still and catch up once on release, so the photo gets
// every frame to itself.
let canvasHeld = false;
let heldVersion = 0;
if (typeof window !== "undefined") {
  window.addEventListener(
    "pointerdown",
    (e) => {
      const t = e.target as Element | null;
      if (e.button !== 0 || !t?.closest?.("[data-mask-surface], [data-mask-indicator]")) return;
      canvasHeld = true;
      heldVersion = version;
    },
    true,
  );
  const up = () => {
    if (!canvasHeld) return;
    canvasHeld = false;
    emit(false);
  };
  window.addEventListener("pointerup", up, true);
  window.addEventListener("pointercancel", up, true);
}

/** Re-renders on any mask change. `lazy` (panel UI): not during a drag on the
 *  photo; it catches up when the drag ends. */
export function useMaskStore(lazy = false) {
  useSyncExternalStore(
    subscribe,
    () => (lazy && canvasHeld ? heldVersion : version),
    () => 0,
  );
  return { ui, masks: masksOf(ui.photo) };
}

/**
 * Masks are saved per photo. Photo numbers repeat across albums, so photos
 * from other albums are keyed by their file too; Sample Album photos (numeric
 * file names) keep their original keys, so masks already made there stay.
 */
export function maskKeyFor(src: string, photoKey: string | number) {
  const file = photoFileKey(src);
  return /^\d+$/.test(file) ? String(photoKey) : `${file}#${photoKey}`;
}

// One shared empty list: a fresh [] each call made every photo with no masks
// look "changed" to anything comparing lists by reference (the mask history
// then recorded an edit on every photo you scrolled past).
const NO_MASKS: Mask[] = [];
const NO_REMOVALS: Removal[] = [];
export function masksOf(photo: string): Mask[] {
  return db[photo]?.masks ?? NO_MASKS;
}
export function removalsOf(photo: string): Removal[] {
  return db[photo]?.removals ?? NO_REMOVALS;
}
/**
 * A photo's removals, re-rendering only when that photo's list changes (the
 * filmstrip's thumbnails: hundreds of tiles, so no whole-store subscription).
 */
export function useRemovalsOf(photo: string): Removal[] {
  return useSyncExternalStore(subscribe, () => removalsOf(photo), () => NO_REMOVALS);
}
/** The masks or the removals of a photo, as the scope says. */
export function layersOf(photo: string, scope: Scope = ui.scope): Layer[] {
  if (scope !== "removal") return masksOf(photo);
  const d = photo === ui.photo ? draftLayer() : null;
  return d ? [...removalsOf(photo), d] : removalsOf(photo);
}

/* ------------------------------------------------------- removal draft */

// The ongoing removal: what's being drawn before Remove. Not saved — it lives
// here only, for the current photo, with its own undo / redo, and is dropped
// on switching photo or tool. Remove turns it into a saved removal.

export const DRAFT_ID = "draft";
type Draft = { components: Component[]; past: Component[][]; future: Component[][]; tag: string; at: number };
let draft: Draft | null = null;
let draftCache: { c: Component[]; name: string; l: Removal } | null = null;

/** The name the draft will be saved under (the next free "Removal N"). */
function nextRemovalName() {
  const used = new Set(removalsOf(ui.photo).map((r) => r.name));
  let i = 1;
  while (used.has(`Removal ${i}`)) i++;
  return `Removal ${i}`;
}

/** The draft as a removal (null when there's nothing in it). */
export function draftLayer(): Removal | null {
  if (!draft || !draft.components.length) return null;
  const name = nextRemovalName();
  if (draftCache?.c !== draft.components || draftCache.name !== name)
    draftCache = { c: draft.components, name, l: { id: DRAFT_ID, name, components: draft.components, hidden: false } };
  return draftCache.l;
}
/** True while there's a draft with something to show or undo. */
export function hasDraft() {
  return !!draft && (draft.components.length > 0 || draft.past.length > 0 || draft.future.length > 0);
}

/**
 * Changes the draft. Each change is one undo step, except `record: false`
 * (a brush stroke growing) and quick repeats of the same `tag` (a slider drag).
 */
function setDraft(fn: (c: Component[]) => Component[], opts: { record?: boolean; tag?: string } = {}) {
  const cur = draft?.components ?? [];
  const next = fn(cur);
  if (next === cur) return;
  const now = Date.now();
  const tag = opts.tag ?? "";
  if (draft && (opts.record === false || (tag && draft.tag === tag && now - draft.at < 700)))
    draft = { ...draft, components: next, at: now };
  else draft = { components: next, past: [...(draft?.past ?? []), cur].slice(-50), future: [], tag, at: now };
  emit(false);
}

function draftStep(dir: "undo" | "redo") {
  if (!draft) return false;
  const from = dir === "undo" ? draft.past : draft.future;
  if (!from.length) return true; // nothing left — still the draft's ⌘Z, not the album's
  const to = from[from.length - 1];
  const cur = draft.components;
  draft =
    dir === "undo"
      ? { ...draft, components: to, past: draft.past.slice(0, -1), future: [...draft.future, cur], tag: "" }
      : { ...draft, components: to, future: draft.future.slice(0, -1), past: [...draft.past, cur], tag: "" };
  const keep = to.some((c) => c.id === ui.selComp);
  ui = {
    ...ui,
    tool: null,
    selMask: to.length ? DRAFT_ID : ui.selMask === DRAFT_ID ? null : ui.selMask,
    selComp: keep ? ui.selComp : null,
  };
  emit(false);
  return true;
}

export const draftActions = {
  /** ⌘Z / ⇧⌘Z while there's a draft: its own history. False = no draft. */
  undo: () => draftStep("undo"),
  redo: () => draftStep("redo"),
  /** Clear: empties the draft (undoable). */
  clear() {
    setDraft(() => []);
    if (ui.selMask === DRAFT_ID) setUi({ selMask: null, selComp: null, tool: null });
  },
  /** Drops the draft and its history (switching photo / tool). */
  discard() {
    if (!draft) return;
    draft = null;
    ui = { ...ui, selMask: ui.selMask === DRAFT_ID ? null : ui.selMask, selComp: ui.selMask === DRAFT_ID ? null : ui.selComp };
    emit(false);
  },
};

/** Remove: applies the draft and saves it as a removal in one step (Undo in the toast). */
export function removeDraft() {
  const photo = ui.photo;
  const d = draftLayer();
  if (!d || ui.busy) return;
  const comps = d.components;
  setUi({ busy: "Removing object…", tool: null });
  void fillThen(comps, () => {
    ui = { ...ui, busy: null };
    // Switched photo / tool, or the draft changed meanwhile: nothing to save.
    if (ui.photo !== photo || draft?.components !== comps) return emit(false);
    const before = draft;
    const r: Removal = { id: uid(), name: nextName("removal"), components: comps, hidden: false, done: comps };
    draft = null;
    setRemovals((rs) => [...rs, r], photo);
    // Removed: just its pin on the photo; clicking the pin opens its edit bar.
    setUi({ selMask: null, selComp: null });
    useCullStore.getState().showToast("Removed", {
      label: "Undo",
      onClick: () => {
        // Takes the removal back off; on the same photo the draft comes back to keep editing.
        setRemovals((rs) => rs.filter((x) => x.id !== r.id), photo);
        if (ui.photo === photo && ui.scope === "removal" && !hasDraft()) {
          draft = before;
          setUi({ selMask: DRAFT_ID, selComp: null });
        } else if (ui.selMask === r.id) setUi({ selMask: null, selComp: null });
      },
    }, "canvas");
  });
}
/** Deletes a removed area: the photo comes back there (Undo in the toast puts it back). */
export function deleteRemoval(id: string) {
  const photo = ui.photo;
  const rs = removalsOf(photo);
  const at = rs.findIndex((x) => x.id === id);
  if (at < 0) return;
  // Unsaved edits go; Undo brings back what was removed.
  const r = rs[at].done ? { ...rs[at], components: rs[at].done! } : rs[at];
  if (ui.editing === id) ui = { ...ui, editing: null };
  setRemovals((xs) => xs.filter((x) => x.id !== id), photo);
  if (ui.selMask === id) setUi({ selMask: null, selComp: null, tool: null });
  useCullStore.getState().showToast("Deleted", {
    label: "Undo",
    onClick: () => {
      setRemovals((xs) => (xs.some((x) => x.id === r.id) ? xs : [...xs.slice(0, at), r, ...xs.slice(at)]), photo);
      if (ui.photo === photo && ui.scope === "removal") setUi({ selMask: r.id, selComp: null });
    },
  }, "canvas");
}
/**
 * A section's reset. "manual": every hand-drawn removal on this photo (and the
 * draft); "smart": only what Smart Object Removal removed. Each leaves the
 * other's removals alone. Undo in the toast.
 */
export function resetRemovals(only: "manual" | "smart") {
  const photo = ui.photo;
  const all = removalsOf(photo);
  const gone = all.filter((r) => (only === "smart" ? r.smart : !r.smart));
  const dropDraft = only === "manual" && hasDraft();
  if (!gone.length && !dropDraft) return;
  if (ui.tool) cancelTool();
  if (dropDraft) draft = null;
  if (gone.some((r) => r.id === ui.selMask || r.id === ui.editing) || dropDraft)
    ui = { ...ui, editing: null, selMask: null, selComp: null };
  setRemovals((xs) => xs.filter((x) => !gone.some((g) => g.id === x.id)), photo);
  if (!gone.length) return;
  useCullStore.getState().showToast(only === "smart" ? "Auto removals reset" : "Manual patches reset", {
    label: "Undo",
    onClick: () => setRemovals((xs) => [...gone, ...xs.filter((x) => !gone.some((b) => b.id === x.id))], photo),
  }, "canvas");
}
/** The types (Fire Alarms, …) on the current photo with an object removed by
 *  Smart Object Removal. */
export function smartRemovedTypes(photo = ui.photo): Set<string> {
  const byLabel = new Map((scans[photo] ?? []).map((o) => [o.label, o.type]));
  const types = new Set<string>();
  for (const r of removalsOf(photo))
    if (r.smart) for (const c of r.done ?? r.components) if (byLabel.has(c.label)) types.add(byLabel.get(c.label)!);
  return types;
}
/** Resets one type's smart removals on the current photo: its objects come
 *  back, ready to be ticked and removed again (no new scan). */
export function resetSmartType(type: string) {
  const photo = ui.photo;
  const labels = new Set((scans[photo] ?? []).filter((o) => o.type === type).map((o) => o.label));
  const gone = removalsOf(photo).filter((r) => r.smart && (r.done ?? r.components).some((c) => labels.has(c.label)));
  if (!gone.length) return;
  if (ui.tool) cancelTool();
  if (gone.some((r) => r.id === ui.selMask || r.id === ui.editing)) ui = { ...ui, editing: null, selMask: null, selComp: null };
  setRemovals((xs) => xs.filter((x) => !gone.some((g) => g.id === x.id)), photo);
  useCullStore.getState().showToast(`${type} reset`, {
    label: "Undo",
    onClick: () => setRemovals((xs) => [...xs.filter((x) => !gone.some((b) => b.id === x.id)), ...gone], photo),
  }, "canvas");
}
export function getUi() {
  return ui;
}

function photoMasks(photo = ui.photo): PhotoMasks {
  if (!db[photo]) db = { ...db, [photo]: { masks: [], seq: 0 } };
  return db[photo];
}
function setMasks(fn: (m: Mask[]) => Mask[], photo = ui.photo) {
  const pm = photoMasks(photo);
  db = { ...db, [photo]: { ...pm, masks: fn(pm.masks) } };
  emit();
}
function setRemovals(fn: (r: Removal[]) => Removal[], photo = ui.photo) {
  const pm = photoMasks(photo);
  db = { ...db, [photo]: { ...pm, removals: fn(pm.removals ?? []) } };
  emit();
}
/** Changes (or, returning null, deletes) the mask or removal with this id. */
function setLayer(id: string, fn: (l: Layer) => Layer | null, photo = ui.photo, tag?: string, record?: boolean) {
  if (id === DRAFT_ID) {
    const d = draftLayer();
    if (d) setDraft(() => fn(d)?.components ?? [], { tag, record });
    return;
  }
  let reshaped = false;
  const one = <T extends Layer>(ls: T[]): T[] =>
    ls.flatMap((l) => {
      if (l.id !== id) return [l];
      const x = fn(l);
      if (x && x.components !== l.components) reshaped = true;
      return x ? [x as T] : [];
    });
  if (masksOf(photo).some((m) => m.id === id)) setMasks(one, photo);
  else if (removalsOf(photo).some((r) => r.id === id)) {
    // Changing a removed area opens its Editing section; the change waits
    // for Save Changes (Clear takes it back to what was removed).
    setRemovals(one, photo);
    if (reshaped && photo === ui.photo && ui.editing !== id) setUi({ editing: id });
  }
}

/** Is this target a removal (the draft, a new one, or a removed area)? */
export function isRemovalTarget(target: string | undefined) {
  return target === "removal" || target === DRAFT_ID || (!!target && removalsOf(ui.photo).some((r) => r.id === target));
}
function scopeOfLayer(id: string, photo = ui.photo): Scope | null {
  if (id === DRAFT_ID) return draftLayer() ? "removal" : null;
  if (masksOf(photo).some((m) => m.id === id)) return "mask";
  if (removalsOf(photo).some((r) => r.id === id)) return "removal";
  return null;
}
/** Listen to every mask / ui change (mask history records the mask ones). */
export const subscribeMasks = subscribe;

/** Undo / Redo: put a photo's masks back as they were. Any tool in hand is
 *  dropped, and the selection kept only if that mask / part still exists. */
export function restoreMasks(photo: string, masks: Mask[]) {
  const pm = photoMasks(photo);
  db = { ...db, [photo]: { ...pm, masks } };
  // Only Masking's selection follows (Object Removal keeps its own).
  if (photo === ui.photo && ui.scope === "mask") {
    const m = masks.find((x) => x.id === ui.selMask) ?? null;
    ui = {
      ...ui,
      tool: null,
      peoplePicker: false,
      landPicker: false,
      selMask: m?.id ?? masks[masks.length - 1]?.id ?? null,
      selComp: m?.components.some((c) => c.id === ui.selComp) ? ui.selComp : null,
    };
  }
  emit();
}

function setUi(patch: Partial<UiState>, persist = false) {
  ui = { ...ui, ...patch };
  emit(persist);
}

const uid = () => Math.random().toString(36).slice(2, 9);

/* -------------------------------------------------------------- AI masks */

// Subject / People / Background come from real models (ai-masks.ts), run once
// per photo file and kept forever in IndexedDB. Object masks (MobileSAM on a
// drawn box) are stored there too. Components reference them by ref.

type Raster = { url: string; center: [number, number]; box: [number, number, number, number] };
const rasters = new Map<string, Raster>();
let rasterVersion = 0;
// Decoded images for canvas compositing (see maskUrl).
const rasterImgs = new Map<string, HTMLImageElement>();
function addRaster(ref: string, r: AiMaskOut) {
  // Already loaded (e.g. coming back to a photo): keep it. Re-adding would
  // re-decode the image and bump rasterVersion, which throws away every cached
  // mask render — that was the freeze when moving between photos.
  if (rasters.get(ref)?.url === r.url) return;
  rasters.set(ref, { url: r.url, center: r.center, box: r.box });
  rasterVersion++;
  const img = new Image();
  img.onload = () => {
    rasterVersion++;
    emit(false);
  };
  img.src = r.url;
  rasterImgs.set(ref, img);
}

export type LandPart = { key: LandKey; label: string; ref: string };
let analysis: {
  file: string;
  people: Person[] | null;
  /** null = still being computed. */
  land: LandPart[] | null;
  subject: boolean;
  subjectSource: AnalyzeResult["subjectSource"] | null;
} | null = null;

function registerLandscape(src: string, a: Pick<AnalyzeResult, "landscape">): LandPart[] {
  const f = photoFileKey(src);
  const out: LandPart[] = [];
  for (const [key, label] of LANDSCAPE_PARTS) {
    const m = a.landscape?.[key];
    if (!m) continue;
    const ref = `ai:${f}:land:${key}`;
    addRaster(ref, m);
    out.push({ key, label, ref });
  }
  return out;
}

/** Sky + landscape categories found in the current photo. */
export function landOf(): LandPart[] {
  return (analysis && analysis.file === fileOf() && analysis.land) || [];
}
const fileOf = (src = ui.src) => photoFileKey(src);

function registerSubject(src: string, a: Pick<AnalyzeResult, "subject" | "background">) {
  const f = photoFileKey(src);
  addRaster(`ai:${f}:subject`, a.subject);
  addRaster(`ai:${f}:background`, a.background);
}

function registerPeople(src: string, a: Pick<AnalyzeResult, "people" | "parts">): Person[] {
  const f = photoFileKey(src);
  return a.people.map((p, i) => {
    const ref = `ai:${f}:person:${i}`;
    addRaster(ref, p);
    const found = a.parts?.[i] ?? {};
    const parts: PersonPart[] = [];
    for (const [key, label] of PERSON_PARTS) {
      const out = found[key];
      if (!out) continue;
      addRaster(`${ref}:${key}`, out);
      parts.push({ key, label, ref: `${ref}:${key}` });
    }
    return { id: `p${i}`, name: `Person ${i + 1}`, ref, box: p.box, parts };
  });
}

/** People found in the current photo (empty until it's been analysed). */
export function peopleOf(): Person[] {
  return (analysis && analysis.file === fileOf() && analysis.people) || [];
}

/** Which groups of the current photo's AI masks are still being computed. */
export function aiPending() {
  const a = analysis && analysis.file === fileOf() ? analysis : null;
  return { subject: !a?.subject, land: !a?.land, people: !a?.people };
}

/** Resolves once the current photo has `part` ready (or its analysis fails). */
function waitFor(part: "subject" | "land" | "people"): Promise<boolean> {
  const f = fileOf();
  const ready = () => fileOf() !== f || !aiPending()[part];
  const full = ensureAnalysis();
  full.catch(() => undefined);
  if (ready()) return Promise.resolve(fileOf() === f);
  return new Promise((res) => {
    const check = () => {
      if (!ready()) return;
      listeners.delete(check);
      res(fileOf() === f);
    };
    listeners.add(check);
    full.then(check, () => {
      listeners.delete(check);
      res(false);
    });
  });
}
export function hasDetections() {
  return !!analysis && analysis.file === fileOf();
}
export function analysisInfo() {
  return hasDetections() ? analysis : null;
}

/**
 * Runs the AI analysis for the current photo — once; cached forever after.
 * Never blocks the tools: Subject / Background, then Sky / Landscape, then
 * People appear as each is ready.
 */
const inflight = new Map<string, Promise<unknown>>();
export function ensureAnalysis(): Promise<unknown> {
  const src = ui.src;
  if (!src) return Promise.reject(new Error("No photo"));
  const f = photoFileKey(src);
  if (analysis?.file === f && analysis.people && analysis.land && analysis.subject) return Promise.resolve(analysis);
  let p = inflight.get(f);
  if (p) return p;
  if (analysis?.file !== f) analysis = { file: f, people: null, land: null, subject: false, subjectSource: null };
  const mine = () => (analysis?.file === f ? analysis : null);
  const status = () => {
    const a = mine();
    if (!a || fileOf() !== f) return;
    const left = [!a.subject && "Subject", !a.land && "Landscape", !a.people && "People"].filter(Boolean);
    const next = left.length ? `Finding ${left.join(", ")}…` : null;
    if (ui.analyzing !== next) ui = { ...ui, analyzing: next };
  };
  status();
  p = analyzePhoto(src, (prog) => {
    let a = mine();
    if (!a) {
      if (fileOf() !== f) return;
      a = analysis = { file: f, people: null, land: null, subject: false, subjectSource: null };
    }
    if (prog.subject && prog.background && !a.subject) {
      registerSubject(src, prog as AnalyzeResult);
      a.subject = true;
      a.subjectSource = prog.subjectSource ?? null;
    }
    if (prog.landscape && !a.land) a.land = registerLandscape(src, prog as AnalyzeResult);
    if (prog.people && !a.people) a.people = registerPeople(src, prog as AnalyzeResult);
    status();
    emit(false);
  })
    .catch((e) => {
      console.error("[masking] AI analysis failed", e);
      if (fileOf() === f) setUi({ analyzing: null });
      throw e;
    })
    .finally(() => inflight.delete(f));
  inflight.set(f, p);
  return p;
}

/** The current photo's AI masks (null until analysed). */
export type AiMaskItem = {
  kind: ToolKind;
  label: string;
  ref: string;
  url: string;
  group: "subject" | "people" | "landscape";
  personId?: string;
};
export function aiMasksOf(): AiMaskItem[] | null {
  if (!hasDetections() || !analysis) return null;
  const f = analysis.file;
  const land = analysis.land ?? [];
  const people = analysis.people ?? [];
  const list: Omit<AiMaskItem, "url">[] = [
    { kind: "subject", label: "Subject", ref: `ai:${f}:subject`, group: "subject" },
    ...land
      .filter((x) => x.key === "sky")
      .map((x) => ({ kind: "sky" as ToolKind, label: x.label, ref: x.ref, group: "subject" as const })),
    { kind: "background", label: "Background", ref: `ai:${f}:background`, group: "subject" },
    ...people.map((p) => ({
      kind: "people" as ToolKind,
      label: p.name,
      ref: p.ref,
      group: "people" as const,
      personId: p.id,
    })),
    ...land
      .filter((x) => x.key !== "sky")
      .map((x) => ({ kind: "landscape" as ToolKind, label: x.label, ref: x.ref, group: "landscape" as const })),
  ];
  return list.flatMap((x) => {
    const r = rasters.get(x.ref);
    return r ? [{ ...x, url: r.url }] : [];
  });
}

/** One click on an AI mask tile: a new mask from it. */
export function createAiMask(kind: ToolKind, ref: string, label: string) {
  commitComponent(kind, { t: "raster", ref }, { label, target: "new", mode: "add" });
}

/** Loads the stored masks that this photo's saved components use. */
async function loadRasters(photo: string) {
  const refs = new Set<string>();
  for (const m of [...masksOf(photo), ...removalsOf(photo)])
    for (const c of m.components)
      if (c.shape.t === "raster")
        for (const r of [c.shape.ref, ...(c.shape.extra ?? []).map((x) => x.ref)]) if (!rasters.has(r)) refs.add(r);
  if (!refs.size) return;
  // AI masks stream in (and redraw) as the analysis delivers them.
  if ([...refs].some((r) => r.startsWith("ai:")) && ui.src) void ensureAnalysis().catch(() => undefined);
  for (const r of refs)
    if (r.startsWith("obj:") && !rasters.has(r)) {
      const v = await idbGet<AiMaskOut>(r);
      if (v) addRaster(r, v);
    }
  emit(false);
}

/* --------------------------------------------------- range-mask helpers */

export function hash(s: string) {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 16777619);
  return h >>> 0;
}
export function rng(seed: number) {
  let a = seed || 1;
  return () => {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
export function ell(cx: number, cy: number, rx: number, ry: number, r: () => number, wob = 0.06, n = 22): P[] {
  const pts: P[] = [];
  for (let i = 0; i < n; i++) {
    const a = (i / n) * Math.PI * 2;
    const k = 1 + (r() - 0.5) * wob;
    pts.push([cx + Math.cos(a) * rx * k, cy + Math.sin(a) * ry * k]);
  }
  return pts;
}
/* ------------------------------------------------------- component labels */

export const TOOL_LABEL: Record<ToolKind, string> = {
  subject: "Subject",
  sky: "Sky",
  background: "Background",
  people: "People",
  landscape: "Landscape",
  object: "Object",
  brush: "Brush",
  linear: "Linear Gradient",
  radial: "Radial Gradient",
  color: "Color Range",
  luminance: "Luminance Range",
  depth: "Depth Range",
  lasso: "Lasso",
};

/* -------------------------------------------------------- mask operations */

/** Name the next new mask (Mask 1, Mask 2, …) or removal (Removal 1, …). */
export function nextName(scope: Scope = "mask", photo = ui.photo) {
  const word = scope === "removal" ? "Removal" : "Mask";
  const used = new Set(layersOf(photo, scope).map((m) => m.name));
  let i = 1;
  while (used.has(`${word} ${i}`)) i++;
  return `${word} ${i}`;
}

function newMask(comp: Component): Mask {
  return {
    id: uid(),
    name: nextName(),
    components: [comp],
    hidden: false,
    inverted: false,
    amount: 100,
    adj: {},
    tintColor: null,
  };
}

/** Puts a freshly made component where the active tool says (new mask or add/sub/intersect). */
export function commitComponent(
  kind: ToolKind,
  shape: Shape,
  opts: {
    label?: string;
    invert?: boolean;
    mode?: Mode;
    target?: "new" | string;
    refine?: number;
    feather?: number;
    edge?: number;
  } = {},
) {
  const mode = opts.mode ?? ui.tool?.mode ?? "add";
  const target = opts.target ?? ui.tool?.target ?? (ui.scope === "removal" ? "removal" : "new");
  // Object Removal draws into the draft (its ongoing removal).
  const toDraft = target === "removal" || target === DRAFT_ID || (target !== "new" && ui.scope === "removal" && !scopeOfLayer(target));
  const into = toDraft ? "removal" : target === "new" ? null : scopeOfLayer(target);
  const comp: Component = {
    id: uid(),
    kind,
    label: opts.label ?? TOOL_LABEL[kind],
    // Removals only Add / Subtract.
    mode: !into ? "add" : into === "removal" && mode === "intersect" ? "add" : mode,
    invert: opts.invert ?? false,
    shape,
    refine: opts.refine,
    feather: opts.feather,
    edge: opts.edge,
  };
  if (toDraft) {
    setDraft((cs) => [...cs, comp]);
    // Drawing a new removal ends editing a removed one.
    ui = { ...ui, editing: null };
    ui = { ...ui, selMask: DRAFT_ID, selComp: comp.id, tool: null };
  } else if (!into) {
    const m = newMask(comp);
    setMasks((ms) => [...ms, m]);
    ui = { ...ui, selMask: m.id, selComp: comp.id, tool: null };
  } else {
    setLayer(target, (l) => ({ ...l, components: [...l.components, comp] }));
    ui = { ...ui, selMask: target, selComp: comp.id, tool: null };
  }
  emit();
  return comp;
}

/** Starts a mask tool. Instant tools (Subject, Sky, …) create right away. */
export async function startTool(
  kind: ToolKind,
  mode: Mode = "add",
  target: "new" | "removal" | string = "new",
  variant?: "box" | "brush",
) {
  if (target !== "removal" && target !== DRAFT_ID && removalsOf(ui.photo).some((r) => r.id === target))
    ui = { ...ui, editing: target, selMask: target };
  // Only Select Object's own run blocks other tools; the AI analysis never does.
  if (ui.busy && kind === "object") return;
  // A newly picked Object tool starts a new object part: adding, not erasing.
  if (kind === "object") ui = { ...ui, objectErase: false };
  if (kind === "sky") {
    setUi({ tool: { kind, mode, target } });
    if (!(await waitFor("land"))) {
      setUi({ tool: null });
      return;
    }
    const sky = landOf().find((x) => x.key === "sky");
    if (sky) commitComponent("sky", { t: "raster", ref: sky.ref }, { mode, target });
    else setUi({ tool: null });
    return;
  }
  if (kind === "landscape") {
    if (!(await waitFor("land"))) return;
    const first = landOf().find((x) => x.key !== "sky");
    setUi({ landPicker: true, landSel: first ? [first.key] : [], peoplePicker: false, tool: { kind, mode, target } });
    return;
  }
  if (kind === "people") {
    if (!(await waitFor("people"))) return;
    openPeople(null, mode, target);
    return;
  }
  if (kind === "subject" || kind === "background") {
    setUi({ tool: { kind, mode, target } });
    if (!(await waitFor("subject"))) {
      setUi({ tool: null });
      return;
    }
    commitComponent(kind, { t: "raster", ref: `ai:${fileOf()}:${kind}` }, { mode, target });
    return;
  }
  if (kind === "luminance" || kind === "depth") {
    const r = rng(hash(`${kind}:${ui.photo}:${Date.now()}`));
    const blobs: P[][] =
      kind === "depth"
        ? [[[-0.02, 0.55 + r() * 0.1], [1.02, 0.5 + r() * 0.1], [1.02, 1.02], [-0.02, 1.02]]]
        : Array.from({ length: 5 + Math.floor(r() * 4) }, () =>
            ell(r(), r() * 0.6, 0.04 + r() * 0.1, 0.04 + r() * 0.1, r, 0.4),
          );
    commitComponent(kind, { t: "blobs", blobs, feather: kind === "depth" ? 0.06 : 0.02 }, { mode, target, refine: 50 });
    return;
  }
  // Interactive tools wait for the photo: drag (linear / radial / object), click (color), paint (brush).
  // No layers: the brush is just Brush (adds) / Eraser (removes) on the mask.
  // Add → Brush starts on Brush, Subtract → Brush starts on Eraser; both paint
  // into the mask's latest brush (see beginStroke). Intersect → Brush stays its own.
  // Object Removal works the same (a removal not started yet counts as new), so
  // the floating toolbar's Brush / Eraser always shows what the panel picked.
  if (kind === "brush") {
    // Add → Brush and Subtract → Brush each start a brush part of their own,
    // in that mode: Subtract → Brush's strokes cut from the WHOLE mask
    // (an Object, Subject, … included). Both start on Brush; the toolbar's
    // Eraser then only takes back that part's own strokes (see maskCanvas),
    // never the rest of the mask.
    if (ui.brush.erase) ui = { ...ui, brush: { ...ui.brush, erase: false } };
  }
  setUi({ tool: { kind, mode, target, variant }, peoplePicker: false, landPicker: false });
}

export function cancelTool() {
  setUi({ tool: null, peoplePicker: false, landPicker: false });
}

/** The mask (on this photo) that holds the part with this id. */
function maskHolding(compId: string): string | null {
  return masksOf(ui.photo).find((m) => m.components.some((c) => c.id === compId))?.id ?? null;
}

/** Creates the picked landscape categories: one combined mask, or one mask each. */
export function commitLandscape(keys: LandKey[], separate = ui.peopleSeparate) {
  if (!keys.length) return;
  const tool = ui.tool ?? { kind: "landscape" as ToolKind, mode: "add" as Mode, target: "new" };
  const oneEach = separate && tool.target === "new";
  let target = tool.target;
  for (const x of landOf()) {
    if (!keys.includes(x.key)) continue;
    const c = commitComponent(x.key === "sky" ? "sky" : "landscape", { t: "raster", ref: x.ref }, {
      label: x.label,
      mode: tool.mode,
      target: oneEach ? "new" : target,
    });
    if (!oneEach) target = maskHolding(c.id) ?? target;
  }
  setUi({ landPicker: false, tool: null });
}

/** Opens the people picker — for one person (its tile) or everyone. */
export function openPeople(personId: string | null, mode: Mode = "add", target: "new" | string = "new") {
  const ps = peopleOf();
  const first = personId ?? ps[0]?.id;
  setUi({
    peoplePicker: true,
    landPicker: false,
    peopleOnly: personId,
    peopleSel: first ? [first] : [],
    peopleSeparate: false,
    tool: { kind: "people", mode, target },
  });
}

/** Creates the picked people / parts: one combined mask, or one mask each. */
export function commitPeople(keys: string[], separate = ui.peopleSeparate) {
  const ps = peopleOf();
  if (!keys.length) return;
  const tool = ui.tool ?? { kind: "people" as ToolKind, mode: "add" as Mode, target: "new" };
  const oneEach = separate && tool.target === "new";
  let target = tool.target;
  // Keep Lightroom's order: person by person, entire person first, then parts.
  for (const p of ps)
    for (const item of [{ key: p.id, ref: p.ref, label: p.name }, ...p.parts.map((x) => ({ key: `${p.id}:${x.key}`, ref: x.ref, label: `${p.name} ${x.label}` }))]) {
      if (!keys.includes(item.key)) continue;
      const c = commitComponent("people", { t: "raster", ref: item.ref }, { label: item.label, mode: tool.mode, target: oneEach ? "new" : target });
      // Combined (checkbox off): the rest go into the mask this one landed in —
      // looked up by the part itself, not by whatever is selected right now.
      if (!oneEach) target = maskHolding(c.id) ?? target;
    }
  setUi({ peoplePicker: false, tool: null });
}

/** Color Range: click a colour on the photo. */
export function commitColorAt(x: number, y: number) {
  const r = rng(hash(`color:${ui.photo}:${x.toFixed(3)}:${y.toFixed(3)}`));
  const blobs: P[][] = [ell(x, y, 0.05 + r() * 0.05, 0.05 + r() * 0.06, r, 0.5)];
  const n = 2 + Math.floor(r() * 5);
  for (let i = 0; i < n; i++) blobs.push(ell(r(), r(), 0.02 + r() * 0.07, 0.02 + r() * 0.07, r, 0.5));
  commitComponent("color", { t: "blobs", blobs, feather: 0.015 }, { refine: 50 });
}

/** Select Object: MobileSAM segments the object inside the box you drew. */
export async function commitObjectRect(
  x1: number,
  y1: number,
  x2: number,
  y2: number,
  points?: [number, number][],
) {
  if (x2 - x1 < 0.01 || y2 - y1 < 0.01 || ui.busy) return;
  const tool = ui.tool;
  const src = ui.src;
  // Masking: with an object part selected (and no new tool picked), the pick
  // refines THAT part — adds to it, or erases from it with the toolbar's
  // subtract — like Brush / Eraser on a brush part. Never the rest of the mask.
  const into = objectPartSelected();
  const erase = ui.objectErase;
  if (!into && erase && ui.scope === "mask") return;
  setUi({ busy: "Selecting object…" });
  try {
    const r = await segmentObject(src, [x1, y1, x2, y2], points);
    const ref = `obj:${uid()}`;
    addRaster(ref, r);
    void idbSet(ref, r);
    ui = { ...ui, busy: null };
    if (into) {
      maskActions.updateComp(into.maskId, into.compId, (c) =>
        c.shape.t === "raster" ? { ...c, shape: { ...c.shape, extra: [...(c.shape.extra ?? []), { ref, erase }] } } : c,
      );
      setUi({ selMask: into.maskId, selComp: into.compId });
      return;
    }
    commitComponent(
      "object",
      { t: "raster", ref },
      {
        // Brush select passes points along the stroke; a box has none.
        label: points ? "Object Brush" : "Object Box",
        mode: tool?.mode,
        target: tool?.target,
        feather: ui.objectOpts.feather,
        edge: ui.objectOpts.edge,
      },
    );
  } catch (e) {
    console.error("[masking] object selection failed", e);
    setUi({ busy: null });
  }
}

/** Masking, no tool picked: the selected part when it's an Object part. */
function objectPartSelected(): { maskId: string; compId: string } | null {
  if (ui.tool || ui.scope !== "mask") return null;
  const { mask, comp } = selectedLayer();
  return mask && comp && comp.kind === "object" && comp.shape.t === "raster" ? { maskId: mask.id, compId: comp.id } : null;
}

/** The Object part the Feather / Edge sliders act on: the selected one, or the
 *  one being refined with Add / Subtract → Object. */
export function objectPartInHand(): { maskId: string; compId: string; feather: number; edge: number } | null {
  if (ui.scope !== "mask") return null;
  if (ui.tool && (ui.tool.kind !== "object" || ui.tool.target === "new")) return null;
  const { mask, comp } = selectedLayer();
  if (!mask || !comp || comp.kind !== "object" || comp.shape.t !== "raster") return null;
  if (ui.tool && ui.tool.target !== mask.id) return null;
  return { maskId: mask.id, compId: comp.id, feather: comp.feather ?? 0, edge: comp.edge ?? 0 };
}

/** True when the Object tool works on click / drag: picked from Add / Subtract,
 *  or (Masking) an Object part is selected — then picks refine that part. */
export function objectArmed() {
  if (ui.tool) return ui.tool.kind === "object";
  return !partIsOff() && !!objectPartSelected();
}

// Brush size stays the same size ON SCREEN when you zoom (as in Lightroom):
// zoomed in 4×, the brush covers a quarter as much of the photo. The size
// setting itself (slider, readout) doesn't change. MaskLayer reports the zoom.
let viewZoom = 1;
export function setBrushViewZoom(z: number) {
  viewZoom = Math.max(1, z);
}
/** The brush's size on the photo (fraction of its width) at the current zoom. */
export function brushSizeOnPhoto(size = ui.brush.size) {
  return size / viewZoom;
}

/** Brush select: the painted area's box + points along the stroke go to SAM. */
export function commitObjectStroke(points: P[]) {
  if (!points.length) return;
  const rx = brushSizeOnPhoto() / 2; // brush size is a fraction of the photo width
  const ry = rx * ui.aspect;
  let x1 = 1, y1 = 1, x2 = 0, y2 = 0;
  for (const [x, y] of points) {
    x1 = Math.min(x1, x - rx);
    y1 = Math.min(y1, y - ry);
    x2 = Math.max(x2, x + rx);
    y2 = Math.max(y2, y + ry);
  }
  const clamp = (v: number) => Math.max(0, Math.min(1, v));
  // Up to 12 points spread evenly along what was painted.
  const n = Math.min(12, points.length);
  const picks = Array.from({ length: n }, (_, i) => points[Math.floor((i * (points.length - 1)) / Math.max(1, n - 1))]);
  void commitObjectRect(clamp(x1), clamp(y1), clamp(x2), clamp(y2), picks);
}

/* ------------------------------------------------------- object removal */

// Object Removal's scan. Detection is mocked: each photo gets its own objects,
// always the same ones (seeded by the photo), found after a short fake delay
// once and then cached in localStorage like the masks.

export const REMOVAL_TYPES: { type: string; one: string }[] = [
  { type: "Exit Signs", one: "Exit Sign" },
  { type: "Fire Alarms", one: "Fire Alarm" },
  { type: "Thermostats", one: "Thermostat" },
  { type: "Fire Extinguishers", one: "Fire Extinguisher" },
];
export type Detected = { type: string; label: string; blob: P[] };

const LS_SCAN = "rawux.removalScan.v1";
const SCAN_MS = 1400;
/**
 * Fills an area (MI-GAN, inpaint.ts), then runs `then` — Remove, Save Changes
 * and the Smart removal show their busy chip meanwhile. A failed fill still
 * goes through: the canvas shows a blur there instead.
 */
function fillThen(comps: Component[], then: () => void) {
  return ensureFill(ui.src, comps, ui.aspect).then(then);
}
let scans: Record<string, Detected[]> = load(LS_SCAN, {} as Record<string, Detected[]>);
const scanning = new Set<string>();
const SCAN_STATUS = "Finding distractions…";

function detectObjects(photo: string, aspect: number): Detected[] {
  const r = rng(hash(`removal:${photo}`));
  const out: Detected[] = [];
  for (const t of REMOVAL_TYPES) {
    const n = r() < 0.4 ? 0 : 1 + Math.floor(r() * 2);
    for (let i = 0; i < n; i++) {
      const rx = 0.015 + r() * 0.03;
      const ry = rx * aspect * (0.8 + r() * 0.8);
      const cx = 0.08 + r() * 0.84;
      const cy = 0.08 + r() * 0.6;
      out.push({ type: t.type, label: `${t.one} ${i + 1}`, blob: ell(cx, cy, rx, ry, r, 0.25) });
    }
  }
  return out;
}

/** A photo's objects not removed yet: its scan minus what its smart removals took. */
export function pendingDetected(photo = ui.photo): Detected[] {
  const gone = new Set(
    removalsOf(photo)
      .filter((r) => r.smart)
      .flatMap((r) => (r.done ?? r.components).map((c) => c.label)),
  );
  return (scans[photo] ?? []).filter((o) => !gone.has(o.label));
}

/* Album-wide Smart Object Removal (album-removal.ts) works on any photo. */

/** Scans a photo with no UI (cached, like scanPhoto). */
export function scanQuietly(photo: string, aspect: number): Detected[] {
  if (!scans[photo]) scans = { ...scans, [photo]: detectObjects(photo, aspect) };
  return scans[photo];
}
/** Saves the scan cache and tells the panel (after a batch of quiet scans). */
export function scansChanged() {
  save(LS_SCAN, scans);
  emit(false);
}
/** Forgets these photos' scans (a stopped album scan loses what it found). */
export function forgetScans(photos: string[]) {
  if (!photos.length) return;
  const drop = new Set(photos);
  scans = Object.fromEntries(Object.entries(scans).filter(([k]) => !drop.has(k)));
  scansChanged();
}
/** Adds removed objects to a photo as smart removals, one per object (already
 *  filled). Returns their ids. */
export function addSmartRemovals(photo: string, each: Component[][]): string[] {
  const ids: string[] = [];
  for (const comps of each) {
    const r: Removal = { id: uid(), name: nextName("removal", photo), components: comps, hidden: false, done: comps, smart: true };
    setRemovals((xs) => [...xs, r], photo);
    ids.push(r.id);
  }
  return ids;
}
/** Takes these removals off a photo (a stopped album removal). */
export function dropRemovals(photo: string, ids: string[]) {
  if (photo === ui.photo && ids.includes(ui.selMask ?? "")) ui = { ...ui, selMask: null, selComp: null, editing: null };
  setRemovals((xs) => xs.filter((x) => !ids.includes(x.id)), photo);
}
/** A detected object as a removal's component. */
export function objectComp(o: Detected): Component {
  return { id: uid(), kind: "object", label: o.label, mode: "add", invert: false, shape: { t: "blobs", blobs: [o.blob], feather: 0.004 } };
}

/** The current photo's scan results (null until it's been scanned). */
export function scanResultsOf(photo = ui.photo): Detected[] | null {
  return scans[photo] ?? null;
}

/** Scans the current photo — once; cached after (`again`: scan anew). Never
 *  blocks the tools. Finding nothing says so in a toast. */
export function scanPhoto(again = false) {
  const photo = ui.photo;
  if (!photo || scanning.has(photo)) return;
  // Retry: forget the cached result and scan again.
  if (again && scans[photo]) {
    const { [photo]: _, ...rest } = scans;
    scans = rest;
  }
  if (scans[photo]) return;
  scanning.add(photo);
  const aspect = ui.aspect;
  setUi({ scanning: SCAN_STATUS });
  setTimeout(() => {
    scanning.delete(photo);
    const found = detectObjects(photo, aspect);
    scans = { ...scans, [photo]: found };
    save(LS_SCAN, scans);
    if (ui.photo === photo) ui = { ...ui, scanning: null };
    emit(false);
    if (!found.length && ui.photo === photo) useCullStore.getState().showToast("No distractions found", undefined, "canvas");
  }, SCAN_MS);
}

/** Removes the ticked types' objects: one removal, one component per object. */
export function removeDetected(types: string[]) {
  const photo = ui.photo;
  // Only what's still there (an album removal may have taken some already).
  const objs = pendingDetected(photo).filter((o) => types.includes(o.type));
  if (!objs.length || ui.busy) return;
  setUi({ busy: objs.length > 1 ? `Removing ${objs.length} objects…` : "Removing object…", tool: null });
  // One removal per object (each gets its own pin), removed right away (this
  // was its Remove). All are filled first, then added together.
  const each: Component[][] = objs.map((o) => [objectComp(o)]);
  const src = ui.src;
  const aspect = ui.aspect;
  void Promise.all(each.map((comps) => ensureFill(src, comps, aspect))).then(() => {
    ui = { ...ui, busy: null };
    if (ui.photo !== photo) return emit(false);
    addSmartRemovals(photo, each);
    setUi({ selMask: null, selComp: null, tool: null });
  });
}

/** Drawn (or changed) since it was last removed: waiting for Remove / Cancel. */
export function removalPending(r: Removal) {
  return !r.done || JSON.stringify(r.done) !== JSON.stringify(r.components);
}

/** Removes what a removal covers now: fills it (MI-GAN), then marks it removed. */
export function removeArea(id: string) {
  const photo = ui.photo;
  const r = removalsOf(photo).find((x) => x.id === id);
  if (ui.busy || !r) return;
  // Save Changes on a removed area, or Remove on a new one.
  setUi({ busy: r.done ? "Saving changes…" : "Removing object…", tool: null });
  const comps = r.components;
  void fillThen(comps, () => {
    ui = { ...ui, busy: null, editing: ui.editing === id ? null : ui.editing };
    // Saved: back to just the pin.
    if (ui.selMask === id) ui = { ...ui, selMask: null, selComp: null };
    setRemovals((rs) => rs.map((x) => (x.id === id ? { ...x, done: comps } : x)), photo);
  });
}

/** Clear: back to what was last removed (ends editing) — or, never removed, drop the removal. */
export function cancelArea(id: string) {
  const r = removalsOf(ui.photo).find((x) => x.id === id);
  if (!r) return;
  if (!r.done) return maskActions.deleteMask(id);
  if (ui.editing === id) ui = { ...ui, editing: null };
  setRemovals((rs) => rs.map((x) => (x.id === id ? { ...x, components: x.done! } : x)));
  setUi({ selComp: null, tool: null });
}

/** Leaving a photo or Object Removal: unsaved changes to removed areas are dropped (like the draft). */
function dropUnsavedEdits(photo: string) {
  if (!removalsOf(photo).some((r) => r.done && removalPending(r))) return;
  setRemovals((rs) => rs.map((r) => (r.done && removalPending(r) ? { ...r, components: r.done } : r)), photo);
}

/** Rough box [x1, y1, x2, y2] of what a removal covers (for the Remove / Cancel bar). */
export function boundsOf(l: Pick<Layer, "components">): [number, number, number, number] | null {
  let x1 = 1, y1 = 1, x2 = 0, y2 = 0;
  const add = (x: number, y: number, rx = 0, ry = 0) => {
    x1 = Math.min(x1, x - rx);
    y1 = Math.min(y1, y - ry);
    x2 = Math.max(x2, x + rx);
    y2 = Math.max(y2, y + ry);
  };
  for (const c of l.components) {
    if (c.mode === "subtract") continue;
    const s = c.shape;
    if (s.t === "blobs") s.blobs.forEach((b) => b.forEach(([x, y]) => add(x, y)));
    else if (s.t === "brush") {
      for (const st of s.strokes) {
        if (!st.erase) st.pts.forEach(([x, y]) => add(x, y, st.size / 2, (st.size / 2) * ui.aspect));
      }
    } else if (s.t === "raster") {
      const b = rasters.get(s.ref)?.box;
      if (b) {
        add(b[0], b[1]);
        add(b[2], b[3]);
      }
    } else if (s.t === "radial") add(s.cx, s.cy, s.rx, s.ry);
  }
  if (x2 <= x1 || y2 <= y1) return null;
  const c = (v: number) => Math.max(0, Math.min(1, v));
  return [c(x1), c(y1), c(x2), c(y2)];
}

/**
 * Rough box of what changed on a removed area since it was last removed: new
 * parts and new strokes, added or subtracted (so the Clear / Save Changes bar
 * sits under the edit, like Remove under a new drawing). Null = no change to
 * place it by (e.g. a part taken out); then the whole area is used.
 */
export function changeBoundsOf(r: Removal): [number, number, number, number] | null {
  const before = new Map((r.done ?? []).map((c) => [c.id, c]));
  const changed: Component[] = [];
  for (const c of r.components) {
    const old = before.get(c.id);
    if (!old) changed.push(c);
    else if (c.shape.t === "brush" && old.shape.t === "brush" && c.shape.strokes.length > old.shape.strokes.length)
      changed.push({ ...c, shape: { ...c.shape, strokes: c.shape.strokes.slice(old.shape.strokes.length) } });
  }
  // Placed by where the edit is, whether it adds or takes away.
  const asAdd = changed.map((c) => ({
    ...c,
    mode: "add" as const,
    shape: c.shape.t === "brush" ? { ...c.shape, strokes: c.shape.strokes.map((st) => ({ ...st, erase: false })) } : c.shape,
  }));
  return boundsOf({ components: asAdd });
}

export const maskActions = {
  /** Object Removal: the ticked result types, previewed on the photo. */
  removalPicks(types: string[]) {
    if (types.join("|") !== ui.removalPicks.join("|")) setUi({ removalPicks: types });
  },
  objectErase(v: boolean) {
    setUi({ objectErase: v });
  },
  objectMode(m: "box" | "brush") {
    setUi({ objectMode: m });
  },
  /** Feather / Edge: the next object picked uses them, and an Object part
   *  that's selected (or being refined) changes right away. */
  objectOpts(patch: Partial<UiState["objectOpts"]>) {
    setUi({ objectOpts: { ...ui.objectOpts, ...patch } });
    const part = objectPartInHand();
    if (part) maskActions.updateComp(part.maskId, part.compId, (c) => ({ ...c, ...patch }));
  },
  /** Masking or Object Removal: selects that list's last entry, drops any tool. */
  setScope(scope: Scope) {
    if (scope === ui.scope) return;
    if (scope !== "removal") draft = null;
    if (ui.scope === "removal") dropUnsavedEdits(ui.photo);
    stash[ui.scope] = settingsOf(ui.scope);
    // Each rail comes back to what it had selected on this photo (else its last entry).
    selStash[ui.scope] = { photo: ui.photo, selMask: ui.selMask, selComp: ui.selComp };
    ui = { ...ui, editing: null, ...stash[scope] };
    const ls = layersOf(ui.photo, scope);
    const back = selStash[scope];
    const kept = back?.photo === ui.photo ? ls.find((m) => m.id === back.selMask) : undefined;
    const last = ls[ls.length - 1];
    setUi({
      scope,
      // Object Removal opens with nothing selected: just the pins; a click on
      // one selects it.
      selMask: scope === "removal" ? null : (kept?.id ?? last?.id ?? null),
      selComp: kept
        ? (kept.components.some((c) => c.id === back!.selComp) ? back!.selComp : null)
        : scope === "removal"
          ? null // a removal is selected as a whole (no part, so nothing gets armed)
          : (last?.components[0]?.id ?? null),
      hoverMask: null,
      tool: null,
      peoplePicker: false,
      landPicker: false,
    });
  },
  setPhoto(photo: string, src = ui.src) {
    if (photo === ui.photo && src === ui.src) return;
    if (photo !== ui.photo) {
      draft = null;
      if (ui.photo) dropUnsavedEdits(ui.photo);
      ui = { ...ui, editing: null };
    }
    const ms = layersOf(photo);
    ui = {
      ...ui,
      photo,
      src,
      // Object Removal: nothing selected, just the pins (a click on one selects it).
      selMask: ui.scope === "removal" ? null : (ms[ms.length - 1]?.id ?? null),
      selComp: ui.scope === "removal" ? null : (ms[ms.length - 1]?.components[0]?.id ?? null),
      hoverMask: null,
      pickHover: null,
      tool: null,
      peoplePicker: false,
      landPicker: false,
      scanning: scanning.has(photo) ? SCAN_STATUS : null,
    };
    void loadRasters(photo);
    emit(false);
  },
  setAspect(a: number) {
    if (Math.abs(a - ui.aspect) < 0.001) return;
    setUi({ aspect: a });
  },
  /** `focus: "mask"`: the mask itself was picked (its row / dot), even though
   *  its first part gets selected with it — Delete then removes the mask. */
  select(maskId: string | null, compId: string | null = null, focus: "mask" | "part" = "part") {
    setUi({ selMask: maskId, selComp: compId, maskFocus: focus === "mask" ? `${maskId}|${compId}` : null });
  },
  /** Brush / Object on its bar: off keeps the part selected, on paints into it again. */
  partOff(off: boolean) {
    setUi({ partOff: off ? `${ui.selMask}|${ui.selComp}` : null });
  },
  peopleSeparate(v: boolean) {
    setUi({ peopleSeparate: v });
  },
  toggleLand(k: LandKey) {
    setUi({ landSel: ui.landSel.includes(k) ? ui.landSel.filter((x) => x !== k) : [...ui.landSel, k] });
  },
  togglePerson(id: string) {
    const s = ui.peopleSel.includes(id) ? ui.peopleSel.filter((x) => x !== id) : [...ui.peopleSel, id];
    setUi({ peopleSel: s });
  },
  pickHover(key: string | null) {
    if (ui.pickHover !== key) setUi({ pickHover: key });
  },
  hover(maskId: string | null) {
    if (ui.hoverMask !== maskId) setUi({ hoverMask: maskId });
  },
  // Rename / hide / edit / delete work on a mask or a removal alike (by id).
  updateMask(id: string, patch: Partial<Mask>) {
    setLayer(id, (l) => ({ ...l, ...patch }));
  },
  /** `record` / `tag`: how a draft change goes into the draft's undo (see setDraft). */
  updateComp(maskId: string, compId: string, fn: (c: Component) => Component, record = true, tag = `comp:${compId}`) {
    setLayer(
      maskId,
      (l) => ({ ...l, components: l.components.map((c) => (c.id === compId ? fn(c) : c)) }),
      ui.photo,
      tag,
      record,
    );
  },
  /** Closes a removed area's Editing section (nothing unsaved in it). */
  doneEditing() {
    if (ui.editing) setUi({ editing: null, tool: null, peoplePicker: false, landPicker: false });
  },
  deleteMask(id: string) {
    if (ui.editing === id) ui = { ...ui, editing: null };
    const scope = scopeOfLayer(id) ?? ui.scope;
    setLayer(id, () => null);
    const ls = layersOf(ui.photo, scope);
    const last = ls[ls.length - 1];
    setUi({ selMask: last?.id ?? null, selComp: scope === "removal" ? null : (last?.components[0]?.id ?? null) });
  },
  deleteComp(maskId: string, compId: string) {
    const m = layersOf(ui.photo, scopeOfLayer(maskId) ?? ui.scope).find((x) => x.id === maskId);
    if (!m) return;
    if (m.components.length <= 1) return maskActions.deleteMask(maskId);
    setLayer(maskId, (x) => ({ ...x, components: x.components.filter((c) => c.id !== compId) }));
    setUi({ selComp: null });
  },
  duplicateMask(id: string, invert = false) {
    const src = masksOf(ui.photo).find((m) => m.id === id);
    if (!src) return;
    const copy: Mask = {
      ...structuredClone(src),
      id: uid(),
      name: `${src.name} copy`,
      inverted: invert ? !src.inverted : src.inverted,
    };
    copy.components = copy.components.map((c) => ({ ...c, id: uid() }));
    setMasks((ms) => {
      const i = ms.findIndex((m) => m.id === id);
      const out = [...ms];
      out.splice(i + 1, 0, copy);
      return out;
    });
    setUi({ selMask: copy.id, selComp: copy.components[0]?.id ?? null });
  },
  moveMask(id: string, dir: -1 | 1) {
    setMasks((ms) => {
      const i = ms.findIndex((m) => m.id === id);
      const j = i + dir;
      if (i < 0 || j < 0 || j >= ms.length) return ms;
      const out = [...ms];
      [out[i], out[j]] = [out[j], out[i]];
      return out;
    });
  },
  deleteAll() {
    setMasks(() => []);
    setUi({ selMask: null, selComp: null, tool: null });
  },
  setAdj(maskId: string, key: AdjKey, v: number) {
    setMasks((ms) =>
      ms.map((m) => (m.id === maskId ? { ...m, adj: { ...m.adj, [key]: v } } : m)),
    );
  },
  resetAdj(maskId: string) {
    maskActions.updateMask(maskId, { adj: {}, amount: 100, tintColor: null });
  },
  applyPreset(maskId: string, preset: string) {
    const p = PRESETS.find((x) => x.name === preset);
    if (p) maskActions.updateMask(maskId, { adj: { ...p.adj }, amount: 100 });
  },
  overlay(patch: Partial<UiState["overlay"]>) {
    setUi({ overlay: { ...ui.overlay, ...patch } }, true);
  },
  brush(patch: Partial<UiState["brush"]>) {
    // Object Removal's feather / flow stay fixed (REMOVAL_BRUSH).
    const fixed = ui.scope === "removal" ? REMOVAL_BRUSH : {};
    setUi({ brush: { ...ui.brush, ...patch, ...fixed } }, true);
  },
  togglePins() {
    setUi({ pins: !ui.pins }, true);
  },
  /** Brush painting: begins a stroke in the selected brush component (creating one when needed). */
  beginStroke(pt: P, eraseOverride: boolean): { maskId: string; compId: string } | null {
    // Object Removal ignores feather / flow (see REMOVAL_BRUSH).
    const b = ui.scope === "removal" ? { ...ui.brush, ...REMOVAL_BRUSH } : ui.brush;
    const stroke: Stroke = {
      pts: [pt],
      size: brushSizeOnPhoto(b.size),
      feather: b.feather,
      flow: b.flow,
      // Alt flips to the other mode while held (Lightroom): brush ⇄ eraser.
      erase: eraseOverride !== b.erase,
    };
    const sel = selectedLayer();
    const append = (mId: string, cId: string, st: Stroke) => {
      // Each new stroke is its own undo step.
      maskActions.updateComp(
        mId,
        cId,
        (c) => (c.shape.t === "brush" ? { ...c, shape: { t: "brush", strokes: [...c.shape.strokes, st] } } : c),
        true,
        `stroke:${uid()}`,
      );
      return { maskId: mId, compId: cId };
    };
    // A brush is a layer of its own. Add → Brush / Subtract → Brush starts a
    // new brush layer with its first stroke (and selects it); from then on,
    // Brush and Eraser on the toolbar both paint into that same layer — the
    // Eraser only removes this brush's own paint, never the Subject / Sky /
    // gradients / other brushes in the mask (see maskCanvas).
    if (!ui.tool && sel.comp?.shape.t === "brush" && sel.mask) return append(sel.mask.id, sel.comp.id, stroke);
    // No brush layer yet: nothing for an eraser to act on.
    if (stroke.erase) return null;
    const comp = commitComponent("brush", { t: "brush", strokes: [stroke] });
    return { maskId: ui.selMask!, compId: comp.id };
  },
  extendStroke(ref: { maskId: string; compId: string }, pts: P[]) {
    // Part of the stroke it grows: one undo step with its start.
    maskActions.updateComp(
      ref.maskId,
      ref.compId,
      (c) => {
        if (c.shape.t !== "brush") return c;
        const strokes = c.shape.strokes.slice();
        const last = strokes[strokes.length - 1];
        strokes[strokes.length - 1] = { ...last, pts: [...last.pts, ...pts] };
        return { ...c, shape: { t: "brush", strokes } };
      },
      false,
    );
  },
};

export function selected() {
  const ms = masksOf(ui.photo);
  const mask = ms.find((m) => m.id === ui.selMask) ?? null;
  const comp = mask?.components.find((c) => c.id === ui.selComp) ?? null;
  return { mask, comp };
}

/** The selected mask or removal (as the scope says), and its selected component. */
export function selectedLayer(): { mask: Layer | null; comp: Component | null } {
  const ls = layersOf(ui.photo);
  const mask = ls.find((m) => m.id === ui.selMask) ?? null;
  const comp = mask?.components.find((c) => c.id === ui.selComp) ?? null;
  return { mask, comp };
}

/** The selected Brush / Object part was switched off on its bar (it stays selected). */
export function partIsOff() {
  return !!ui.partOff && ui.partOff === `${ui.selMask}|${ui.selComp}`;
}

/** True while the mask itself (not one of its parts) is what's selected. */
export function maskFocused() {
  return !!ui.maskFocus && ui.maskFocus === `${ui.selMask}|${ui.selComp}`;
}

/** True when the brush paints on click-drag (Brush tool armed, or a brush component selected). */
export function brushArmed() {
  if (ui.tool) return ui.tool.kind === "brush";
  if (partIsOff()) return false;
  const { comp } = selectedLayer();
  return comp?.shape.t === "brush";
}

/** A brush of any kind is ready on the photo: the Brush, or Select Object's
 *  Object Brush (it paints with the same size). The trackpad sizes it. */
export function anyBrushArmed() {
  if (brushArmed()) return true;
  if (!objectArmed()) return false;
  const v = ui.tool?.variant ?? (ui.scope === "mask" ? ui.objectMode : "box");
  return v === "brush";
}

/* --------------------------------------------------------------- presets */

export const PRESETS: { name: string; adj: Partial<Record<AdjKey, number>> }[] = [
  { name: "Brighten Subject", adj: { exposure: 35, shadows: 20, clarity: 10 } },
  { name: "Darken Sky", adj: { exposure: -40, highlights: -30, saturation: 15, dehaze: 15 } },
  { name: "Dramatic Sky", adj: { exposure: -25, contrast: 35, dehaze: 35, clarity: 20 } },
  { name: "Blur Background", adj: { sharpness: -80, noise: 60, clarity: -40 } },
  { name: "Warm Background", adj: { temp: 35, saturation: 10 } },
  { name: "Soften Skin", adj: { texture: -45, clarity: -25 } },
  { name: "Whiten Teeth", adj: { exposure: 15, saturation: -60 } },
  { name: "Enhance Eyes", adj: { exposure: 20, clarity: 25, saturation: 10 } },
  { name: "Pop Subject", adj: { contrast: 20, clarity: 20, saturation: 15 } },
  { name: "Vignette (Radial)", adj: { exposure: -45, highlights: -20 } },
];

/* ---------------------------------------------------------- SVG rendering */

const SVG_W = 1000;

function pathOf(pts: P[], W: number, H: number, scale = 1) {
  const n = pts.length;
  if (n < 3) return "";
  let cx = 0;
  let cy = 0;
  if (scale !== 1) {
    cx = pts.reduce((s, p) => s + p[0], 0) / n;
    cy = pts.reduce((s, p) => s + p[1], 0) / n;
  }
  const q = pts.map(([x, y]) => [
    (scale === 1 ? x : cx + (x - cx) * scale) * W,
    (scale === 1 ? y : cy + (y - cy) * scale) * H,
  ]);
  const f = (v: number) => v.toFixed(1);
  let d = `M${f(q[0][0])} ${f(q[0][1])}`;
  for (let i = 0; i < n; i++) {
    const p0 = q[(i - 1 + n) % n];
    const p1 = q[i];
    const p2 = q[(i + 1) % n];
    const p3 = q[(i + 2) % n];
    d += `C${f(p1[0] + (p2[0] - p0[0]) / 6)} ${f(p1[1] + (p2[1] - p0[1]) / 6)} ${f(
      p2[0] - (p3[0] - p1[0]) / 6,
    )} ${f(p2[1] - (p3[1] - p1[1]) / 6)} ${f(p2[0])} ${f(p2[1])}`;
  }
  return `${d}Z`;
}

function blurFilter(id: string, std: number, W: number, H: number) {
  return `<filter id="${id}" filterUnits="userSpaceOnUse" x="${-W * 0.1}" y="${-H * 0.1}" width="${W * 1.2}" height="${H * 1.2}"><feGaussianBlur stdDeviation="${std.toFixed(2)}"/></filter>`;
}

function shapeSvg(c: Component, id: string, W: number, H: number, defs: string[]): string {
  const s = c.shape;
  if (s.t === "raster") {
    const r = rasters.get(s.ref);
    return r
      ? `<image href="${r.url}" x="0" y="0" width="${W}" height="${H}" preserveAspectRatio="none"/>`
      : "";
  }
  if (s.t === "blobs") {
    const scale = c.refine === undefined ? 1 : 0.55 + (c.refine / 100) * 0.9;
    const d = s.blobs.map((b) => pathOf(b, W, H, scale)).join("");
    const std = s.feather * W;
    if (std > 0.3) defs.push(blurFilter(`${id}f`, std, W, H));
    return `<path d="${d}" fill="white"${std > 0.3 ? ` filter="url(#${id}f)"` : ""}/>`;
  }
  if (s.t === "linear") {
    defs.push(
      `<linearGradient id="${id}g" gradientUnits="userSpaceOnUse" x1="${s.x1 * W}" y1="${s.y1 * H}" x2="${s.x2 * W}" y2="${s.y2 * H}"><stop offset="0" stop-color="white"/><stop offset="1" stop-color="white" stop-opacity="0"/></linearGradient>`,
    );
    return `<rect x="${-W}" y="${-H}" width="${W * 3}" height="${H * 3}" fill="url(#${id}g)"/>`;
  }
  if (s.t === "radial") {
    const inner = Math.max(0, Math.min(0.99, 1 - s.feather));
    defs.push(
      `<radialGradient id="${id}g"><stop offset="${inner}" stop-color="white"/><stop offset="1" stop-color="white" stop-opacity="0"/></radialGradient>`,
    );
    const cx = s.cx * W;
    const cy = s.cy * H;
    return `<ellipse cx="${cx}" cy="${cy}" rx="${s.rx * W}" ry="${s.ry * H}" transform="rotate(${s.rot} ${cx} ${cy})" fill="url(#${id}g)"/>`;
  }
  // brush
  let out = "";
  s.strokes.forEach((st, k) => {
    const w = st.size * W;
    const std = st.feather * w * 0.35;
    const fid = `${id}s${k}`;
    if (std > 0.3) defs.push(blurFilter(fid, std, W, H));
    const pts = st.pts.map(([x, y]) => `${(x * W).toFixed(1)} ${(y * H).toFixed(1)}`);
    const d = pts.length === 1 ? `M${pts[0]}L${pts[0]}` : `M${pts.join("L")}`;
    out += `<path d="${d}" fill="none" stroke="${st.erase ? "black" : "white"}" stroke-opacity="${st.flow}" stroke-width="${w.toFixed(1)}" stroke-linecap="round" stroke-linejoin="round"${std > 0.3 ? ` filter="url(#${fid})"` : ""}/>`;
  });
  return out;
}

/**
 * The mask as an SVG whose ALPHA is the mask (white = full effect), sized to the
 * photo box's aspect. Usable as a CSS mask-image or an <img>.
 */
export function maskSvg(m: MaskLike, aspect: number, invertExtra = false) {
  const W = SVG_W;
  const H = Math.round(SVG_W / (aspect || 1.5));
  const defs: string[] = [];
  const full = (fill: string, mask: string) =>
    `<rect width="${W}" height="${H}" fill="${fill}" mask="url(#${mask})"/>`;
  const mk = (id: string, body: string) =>
    `<mask id="${id}" maskUnits="userSpaceOnUse" x="0" y="0" width="${W}" height="${H}">${body}</mask>`;
  let acc = "";
  m.components.forEach((c, i) => {
    const id = `c${i}`;
    defs.push(mk(`${id}r`, `<rect width="${W}" height="${H}" fill="black"/>${shapeSvg(c, id, W, H, defs)}`));
    let cov = `${id}r`;
    if (c.invert) {
      defs.push(mk(id, `<rect width="${W}" height="${H}" fill="white"/>${full("black", `${id}r`)}`));
      cov = id;
    }
    if (c.mode === "add") acc += full("white", cov);
    else if (c.mode === "subtract") acc += full("black", cov);
    else acc = `<g mask="url(#${cov})">${acc}</g>`;
  });
  defs.push(mk("all", `<rect width="${W}" height="${H}" fill="black"/>${acc}`));
  let out = full("white", "all");
  if (!!m.inverted !== invertExtra) {
    defs.push(mk("inv", `<rect width="${W}" height="${H}" fill="white"/>${full("black", "all")}`));
    out = full("white", "inv");
  }
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${W} ${H}" width="${W}" height="${H}" preserveAspectRatio="none"><defs>${defs.join("")}</defs>${out}</svg>`;
}

const urlCache = new Map<string, string>();
const MASK_W = 640;

function newCanvas(w: number, h: number) {
  const c = document.createElement("canvas");
  c.width = w;
  c.height = h;
  return c;
}

/** Edge: −100 shrinks, +100 grows the selection (blur, then re-threshold the alpha). */
function shiftEdge(ctx: CanvasRenderingContext2D, W: number, H: number, edge: number) {
  const r = (Math.abs(edge) / 100) * 0.02 * W;
  if (r < 0.3) return;
  const src = newCanvas(W, H);
  src.getContext("2d")!.drawImage(ctx.canvas, 0, 0);
  ctx.clearRect(0, 0, W, H);
  ctx.filter = `blur(${r.toFixed(2)}px)`;
  ctx.drawImage(src, 0, 0);
  ctx.filter = "none";
  const id = ctx.getImageData(0, 0, W, H);
  const d = id.data;
  const t = edge > 0 ? 40 : 215; // low cut grows, high cut shrinks
  for (let i = 3; i < d.length; i += 4) {
    const v = (d[i] - t) / 50 + 0.5;
    d[i] = v <= 0 ? 0 : v >= 1 ? 255 : Math.round(v * v * (3 - 2 * v) * 255);
  }
  ctx.putImageData(id, 0, 0);
}

// Coverage canvases are reused while their component is unchanged, so painting
// a brush stroke doesn't re-blur every AI mask in the same mask each frame.
const covCache = new Map<string, HTMLCanvasElement>();
// Fast path by object identity (components are replaced, never mutated), so an
// unchanged component skips re-serialising its stroke points every frame.
const covById = new WeakMap<Component, { key: string; cv: HTMLCanvasElement }>();
function coverage(c: Component, W: number, H: number): HTMLCanvasElement {
  const idKey = `${rasterVersion}|${W}x${H}`;
  const hit = covById.get(c);
  if (hit && hit.key === idKey) return hit.cv;
  // Brush parts: built incrementally while painting (no re-serialising every
  // point into a cache key, no redrawing the whole stroke each frame).
  if (c.shape.t === "brush") {
    const cv = brushCoverage(c, c.shape.strokes, W, H);
    covById.set(c, { key: idKey, cv });
    return cv;
  }
  const key = `${idKey}|${JSON.stringify(c)}`;
  let cv = covCache.get(key);
  if (!cv) {
    cv = drawCoverage(c, W, H);
    if (covCache.size > 80) covCache.clear();
    covCache.set(key, cv);
  }
  covById.set(c, { key: idKey, cv });
  return cv;
}

/** One component's coverage (white, alpha = amount) on its own canvas. */
/** One brush stroke (or its points from `from` on) onto ctx. `opaque`: at full
 *  strength and always painting (the stroke in progress, composited later
 *  with its flow / eraser mode). */
function paintStroke(ctx: CanvasRenderingContext2D, st: Stroke, W: number, H: number, from = 0, opaque = false) {
  if (!st.pts.length) return;
  ctx.lineCap = "round";
  ctx.lineJoin = "round";
  ctx.strokeStyle = "#fff";
  // Same look as drawCoverage: Size is the solid core, feather fades outward.
  const w = st.size * W;
  const fade = st.feather * (w / 2);
  const blur = fade / 4;
  ctx.globalCompositeOperation = opaque ? "source-over" : st.erase ? "destination-out" : "source-over";
  ctx.globalAlpha = opaque ? 1 : st.flow;
  ctx.lineWidth = w + fade;
  ctx.filter = blur > 0.3 ? `blur(${blur.toFixed(2)}px)` : "none";
  const start = Math.max(0, from);
  const pts = st.pts;
  ctx.beginPath();
  ctx.moveTo(pts[start][0] * W, pts[start][1] * H);
  if (start === pts.length - 1) ctx.lineTo(pts[start][0] * W, pts[start][1] * H);
  for (let i = start + 1; i < pts.length; i++) ctx.lineTo(pts[i][0] * W, pts[i][1] * H);
  ctx.stroke();
  ctx.globalCompositeOperation = "source-over";
  ctx.globalAlpha = 1;
  ctx.filter = "none";
}

/** Per brush part: every finished stroke on `base`, the stroke being painted
 *  on `live` (opaque). A new point only adds its segment to `live`. */
type BrushLive = { W: number; H: number; strokes: Stroke[]; base: HTMLCanvasElement; live: HTMLCanvasElement; drawn: number };
const brushLive = new Map<string, BrushLive>();
function brushCoverage(c: Component, strokes: Stroke[], W: number, H: number): HTMLCanvasElement {
  const n = strokes.length;
  const last = strokes[n - 1];
  // Per size too: the photo, its overlay and the thumbnails may ask at different heights.
  const key = `${c.id}|${W}x${H}`;
  let b = brushLive.get(key);
  const sameEarlier = (k: number) => {
    for (let i = 0; i < k; i++) if (b!.strokes[i] !== strokes[i]) return false;
    return true;
  };
  const sameStart = (a: Stroke | undefined, z: Stroke | undefined) =>
    !!a && !!z && a.size === z.size && a.feather === z.feather && a.flow === z.flow && a.erase === z.erase && a.pts[0] === z.pts[0];
  if (b && b.W === W && b.H === H && n === b.strokes.length && n > 0 && sameEarlier(n - 1) && sameStart(b.strokes[n - 1], last) && last.pts.length >= b.drawn && last.pts[b.drawn - 1] === b.strokes[n - 1].pts[b.drawn - 1]) {
    // The same stroke, longer: draw just the new part.
    if (last.pts.length > b.drawn) paintStroke(b.live.getContext("2d")!, last, W, H, b.drawn - 1, true);
  } else if (b && b.W === W && b.H === H && n === b.strokes.length + 1 && sameEarlier(n - 1)) {
    // A new stroke: the one before it goes onto base (drawn exactly), then start fresh.
    const prev = strokes[n - 2];
    if (prev) paintStroke(b.base.getContext("2d")!, prev, W, H);
    const lc = b.live.getContext("2d")!;
    lc.clearRect(0, 0, W, H);
    paintStroke(lc, last, W, H, 0, true);
  } else {
    // Anything else (undo, a reload, another size): rebuild.
    b = { W, H, strokes, base: newCanvas(W, H), live: newCanvas(W, H), drawn: 0 };
    const bc = b.base.getContext("2d")!;
    for (let i = 0; i < n - 1; i++) paintStroke(bc, strokes[i], W, H);
    if (last) paintStroke(b.live.getContext("2d")!, last, W, H, 0, true);
  }
  b.strokes = strokes;
  b.drawn = last?.pts.length ?? 0;
  if (!brushLive.has(key) && brushLive.size > 40) brushLive.clear();
  brushLive.set(key, b);
  // This frame's picture: finished strokes + the live one at its flow / mode.
  const out = newCanvas(W, H);
  const ctx = out.getContext("2d")!;
  ctx.drawImage(b.base, 0, 0);
  if (last) {
    ctx.globalAlpha = last.flow;
    ctx.globalCompositeOperation = last.erase ? "destination-out" : "source-over";
    ctx.drawImage(b.live, 0, 0);
    ctx.globalAlpha = 1;
    ctx.globalCompositeOperation = "source-over";
  }
  return c.invert ? invertAlpha(out) : out;
}

function drawCoverage(c: Component, W: number, H: number): HTMLCanvasElement {
  const cv = newCanvas(W, H);
  const ctx = cv.getContext("2d")!;
  const s = c.shape;
  if (s.t === "raster") {
    const img = rasterImgs.get(s.ref);
    if (img?.complete && img.naturalWidth) {
      ctx.drawImage(img, 0, 0, W, H);
      // An object part's own refinements: added to / erased from this part only.
      for (const x of s.extra ?? []) {
        const more = rasterImgs.get(x.ref);
        if (!more?.complete || !more.naturalWidth) continue;
        ctx.globalCompositeOperation = x.erase ? "destination-out" : "source-over";
        ctx.drawImage(more, 0, 0, W, H);
      }
      ctx.globalCompositeOperation = "source-over";
      if (c.edge) shiftEdge(ctx, W, H, c.edge);
      if (c.feather) {
        // Soften: redraw through a blur.
        const tmp = newCanvas(W, H);
        tmp.getContext("2d")!.drawImage(cv, 0, 0);
        ctx.clearRect(0, 0, W, H);
        ctx.filter = `blur(${((c.feather / 100) * 0.025 * W).toFixed(2)}px)`;
        ctx.drawImage(tmp, 0, 0);
        ctx.filter = "none";
      }
    }
  } else if (s.t === "blobs") {
    const scale = c.refine === undefined ? 1 : 0.55 + (c.refine / 100) * 0.9;
    ctx.fillStyle = "#fff";
    const blur = s.feather * W;
    if (blur > 0.3) ctx.filter = `blur(${blur.toFixed(2)}px)`;
    for (const b of s.blobs) {
      const d = pathOf(b, W, H, scale);
      if (d) ctx.fill(new Path2D(d));
    }
    ctx.filter = "none";
  } else if (s.t === "linear") {
    const g = ctx.createLinearGradient(s.x1 * W, s.y1 * H, s.x2 * W, s.y2 * H);
    g.addColorStop(0, "rgba(255,255,255,1)");
    g.addColorStop(1, "rgba(255,255,255,0)");
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, W, H);
  } else if (s.t === "radial") {
    const rx = Math.max(0.5, s.rx * W);
    const ry = Math.max(0.5, s.ry * H);
    const inner = Math.max(0, Math.min(0.99, 1 - s.feather));
    ctx.save();
    ctx.translate(s.cx * W, s.cy * H);
    ctx.rotate((s.rot * Math.PI) / 180);
    ctx.scale(1, ry / rx);
    const g = ctx.createRadialGradient(0, 0, rx * inner, 0, 0, rx);
    g.addColorStop(0, "rgba(255,255,255,1)");
    g.addColorStop(1, "rgba(255,255,255,0)");
    ctx.fillStyle = g;
    ctx.beginPath();
    ctx.arc(0, 0, rx, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  } else {
    ctx.lineCap = "round";
    ctx.lineJoin = "round";
    ctx.strokeStyle = "#fff";
    for (const st of s.strokes) {
      if (!st.pts.length) continue;
      // Size is the full-strength core; feather fades OUTWARD beyond it by
      // feather × radius (as in Lightroom). Blur is centred on the middle of
      // that fade band, so the core stays solid and the edge ends at the ring.
      const w = st.size * W;
      const fade = st.feather * (w / 2);
      const blur = fade / 4;
      ctx.globalCompositeOperation = st.erase ? "destination-out" : "source-over";
      ctx.globalAlpha = st.flow;
      ctx.lineWidth = w + fade;
      ctx.filter = blur > 0.3 ? `blur(${blur.toFixed(2)}px)` : "none";
      ctx.beginPath();
      ctx.moveTo(st.pts[0][0] * W, st.pts[0][1] * H);
      for (const [x, y] of st.pts.length === 1 ? [st.pts[0]] : st.pts.slice(1)) ctx.lineTo(x * W, y * H);
      ctx.stroke();
    }
    ctx.globalCompositeOperation = "source-over";
    ctx.globalAlpha = 1;
    ctx.filter = "none";
  }
  if (c.invert) return invertAlpha(cv);
  return cv;
}

function invertAlpha(src: HTMLCanvasElement) {
  const out = newCanvas(src.width, src.height);
  const ctx = out.getContext("2d")!;
  ctx.fillStyle = "#fff";
  ctx.fillRect(0, 0, out.width, out.height);
  ctx.globalCompositeOperation = "destination-out";
  ctx.drawImage(src, 0, 0);
  return out;
}

/**
 * CSS url(...) of the mask as a PNG whose ALPHA is the mask (white = full
 * effect). Built with canvas compositing: Add = draw over, Subtract =
 * destination-out, Intersect = destination-in. (Cached on the mask's JSON.)
 */
// Same identity fast path for whole masks: every render of the effect layers,
// overlay and panel thumbnails would otherwise re-serialise every component.
const urlById = new WeakMap<Component[], Map<string, string>>();
/** Anything with components: a mask, a removal, a preview. */
export type MaskLike = { components: Component[]; inverted?: boolean };
export function maskUrl(m: MaskLike, aspect: number, invertExtra = false) {
  const idKey = `${rasterVersion}|${aspect.toFixed(3)}|${invertExtra}|${!!m.inverted}`;
  let byId = urlById.get(m.components);
  const fast = byId?.get(idKey);
  if (fast) return fast;
  const key = `${idKey}|${JSON.stringify(m.components)}`;
  let u = urlCache.get(key);
  if (!u) {
    u = `url("${maskCanvas(m, aspect, invertExtra).toDataURL("image/png")}")`;
    if (urlCache.size > 300) urlCache.clear();
    urlCache.set(key, u);
  }
  if (!byId) urlById.set(m.components, (byId = new Map()));
  byId.set(idKey, u);
  return u;
}

/**
 * The mask itself as a canvas (alpha = amount), for the WebGL renderer to
 * upload directly — no PNG round trip. Cached per components array.
 */
const canvasById = new WeakMap<Component[], Map<string, HTMLCanvasElement>>();
export function maskCanvas(m: MaskLike, aspect: number, invertExtra = false) {
  const idKey = `${rasterVersion}|${aspect.toFixed(3)}|${invertExtra}|${!!m.inverted}`;
  let byId = canvasById.get(m.components);
  const hit = byId?.get(idKey);
  if (hit) return hit;
  const W = MASK_W;
  const H = Math.max(1, Math.round(MASK_W / (aspect || 1.5)));
  let acc = newCanvas(W, H);
  const ctx = acc.getContext("2d")!;
  m.components.forEach((c, i) => {
    // Every part — brushes included — is built on its own (a brush's Eraser
    // strokes only cut that brush's paint), then combined with the mask so
    // far: Add = draw over, Subtract = cut out, Intersect = keep the overlap.
    const cov = coverage(c, W, H);
    ctx.globalCompositeOperation =
      c.mode === "add" ? "source-over" : c.mode === "subtract" ? "destination-out" : "destination-in";
    ctx.drawImage(cov, 0, 0);
  });
  ctx.globalCompositeOperation = "source-over";
  if (!!m.inverted !== invertExtra) acc = invertAlpha(acc);
  if (!byId) canvasById.set(m.components, (byId = new Map()));
  byId.set(idKey, acc);
  return acc;
}

/* -------------------------------------------------------- effect preview */

const clamp = (v: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, v));

// The Masking panel's sliders — the proto's own SliderRow / Section, stored in
// the album history (per image, Undo-able) under a scope per mask.
export const MASK_SLIDERS: {
  section: "White Balance" | "Light" | "Presence";
  label: string;
  gradient?: "temperature" | "tint" | "rainbow";
  initial?: number;
  max?: number;
}[] = [
  { section: "White Balance", label: "Temperature", gradient: "temperature", initial: 70, max: 10000 },
  { section: "White Balance", label: "Tint", gradient: "tint" },
  { section: "Light", label: "Exposure" },
  { section: "Light", label: "Contrast" },
  { section: "Light", label: "Highlights" },
  { section: "Light", label: "Shadows" },
  { section: "Light", label: "Whites" },
  { section: "Light", label: "Blacks" },
  { section: "Presence", label: "Texture" },
  { section: "Presence", label: "Clarity" },
  { section: "Presence", label: "Dehaze" },
  { section: "Presence", label: "Vibrance", gradient: "rainbow" },
  { section: "Presence", label: "Saturation", gradient: "rainbow" },
];
export const maskScope = (maskId: string, section: string) => `${maskId} · ${section}`;

/** Reads a stored slider position (0–100) — undefined = at default. */
export type SliderGet = (scope: string, label: string) => number | undefined;

/** Cheap CSS approximation of a mask's local adjustments (like edit-preview). */
export function maskLook(
  m: Mask,
  get: SliderGet,
): { filter: string; washes: { color: string; opacity: number; blend: string }[] } | null {
  let moved = false;
  const d = (label: string) => {
    const def = MASK_SLIDERS.find((x) => x.label === label)!;
    const init = def.initial ?? 50;
    const v = get(maskScope(m.id, def.section), label);
    if (v === undefined || Math.abs(v - init) < 0.5) return 0;
    moved = true;
    return clamp((v - init) / (v > init ? 100 - init : init), -1, 1);
  };
  const temp = d("Temperature");
  const tint = d("Tint");
  const exposure = d("Exposure");
  const contrast = d("Contrast");
  const highlights = d("Highlights");
  const shadows = d("Shadows");
  const whites = d("Whites");
  const blacks = d("Blacks");
  const texture = d("Texture");
  const clarity = d("Clarity");
  const dehaze = d("Dehaze");
  const vibrance = d("Vibrance");
  const saturation = d("Saturation");
  if (!moved) return null;
  const brightness = clamp(
    1 + 0.45 * exposure + 0.08 * highlights + 0.12 * shadows + 0.07 * whites + 0.06 * blacks - 0.05 * dehaze,
    0.2,
    2.2,
  );
  const contrastF = clamp(1 + 0.35 * contrast + 0.12 * clarity + 0.2 * dehaze + 0.06 * texture, 0.4, 1.9);
  const saturate = clamp(1 + 0.6 * saturation + 0.35 * vibrance + 0.05 * dehaze, 0, 2.5);
  const soft = Math.max(0, -texture) * 1.2 + Math.max(0, -clarity) * 1;
  const filter = [
    `brightness(${brightness.toFixed(3)})`,
    `contrast(${contrastF.toFixed(3)})`,
    `saturate(${saturate.toFixed(3)})`,
    soft > 0.05 ? `blur(${soft.toFixed(2)}px)` : "",
  ]
    .filter(Boolean)
    .join(" ");
  const washes: { color: string; opacity: number; blend: string }[] = [];
  if (temp)
    washes.push({ color: temp > 0 ? "rgb(255,150,40)" : "rgb(40,120,255)", opacity: clamp(Math.abs(temp) * 0.4, 0, 0.45), blend: "overlay" });
  if (tint)
    washes.push({ color: tint > 0 ? "rgb(200,60,210)" : "rgb(60,200,90)", opacity: clamp(Math.abs(tint) * 0.3, 0, 0.35), blend: "overlay" });
  if (dehaze < 0) washes.push({ color: "rgb(235,235,240)", opacity: clamp(-dehaze * 0.35, 0, 0.4), blend: "screen" });
  return { filter, washes };
}

/** A point to hang the mask's pin on. With a crop `view`, the pin sits on the
 *  part of the mask the crop shows (and never outside the crop). */
export function pinOf(m: Pick<Layer, "components">, view?: CropView | null): P | null {
  const base = basePinOf(m);
  if (!base || !view) return base;
  const M = 0.03;
  if (view.inside(base, M)) return base;
  const s = m.components[0].shape;
  let vis: P | null = null;
  if (s.t === "brush") {
    for (const st of s.strokes) {
      vis = st.pts.find((p) => view.inside(p, M)) ?? null;
      if (vis) break;
    }
  } else if (s.t === "raster") {
    vis = rasterPinIn(s.ref, view);
  } else if (s.t !== "linear" && s.t !== "radial") {
    const pts = (s.blobs[0] ?? []).filter((p) => view.inside(p));
    if (pts.length) vis = [pts.reduce((t, p) => t + p[0], 0) / pts.length, pts.reduce((t, p) => t + p[1], 0) / pts.length];
  }
  return view.clamp(vis ?? base, M);
}

// Centroid of an AI mask's pixels inside the crop (cached per mask + crop).
const rasterPinCache = new Map<string, P | null>();
function rasterPinIn(ref: string, view: CropView): P | null {
  const img = rasterImgs.get(ref);
  if (!img || !img.complete || !img.naturalWidth) return null;
  const ck = `${ref}|${img.src.length}|${view.key}`;
  if (rasterPinCache.has(ck)) return rasterPinCache.get(ck)!;
  const S = 128;
  const w = img.naturalWidth >= img.naturalHeight ? S : Math.max(1, Math.round((S * img.naturalWidth) / img.naturalHeight));
  const h = img.naturalWidth >= img.naturalHeight ? Math.max(1, Math.round((S * img.naturalHeight) / img.naturalWidth)) : S;
  const cv = document.createElement("canvas");
  cv.width = w;
  cv.height = h;
  const ctx = cv.getContext("2d", { willReadFrequently: true });
  let out: P | null = null;
  if (ctx) {
    ctx.drawImage(img, 0, 0, w, h);
    const d = ctx.getImageData(0, 0, w, h).data;
    let sx = 0;
    let sy = 0;
    let n = 0;
    for (let y = 0; y < h; y++)
      for (let x = 0; x < w; x++) {
        if (d[(y * w + x) * 4 + 3] <= 127) continue;
        const p: P = [(x + 0.5) / w, (y + 0.5) / h];
        if (!view.inside(p)) continue;
        sx += p[0];
        sy += p[1];
        n++;
      }
    out = n ? [sx / n, sy / n] : null;
  }
  if (rasterPinCache.size > 200) rasterPinCache.clear();
  rasterPinCache.set(ck, out);
  return out;
}

function basePinOf(m: Pick<Layer, "components">): P | null {
  const c = m.components[0];
  if (!c) return null;
  const s = c.shape;
  if (s.t === "linear") return [(s.x1 + s.x2) / 2, (s.y1 + s.y2) / 2];
  if (s.t === "radial") return [s.cx, s.cy];
  if (s.t === "brush") return s.strokes[0]?.pts[0] ?? null;
  if (s.t === "raster") return rasters.get(s.ref)?.center ?? null;
  const pts = s.blobs[0] ?? [];
  if (!pts.length) return null;
  let x = pts.reduce((t, p) => t + p[0], 0) / pts.length;
  let y = pts.reduce((t, p) => t + p[1], 0) / pts.length;
  x = clamp(x, 0.03, 0.97);
  y = clamp(y, 0.03, 0.97);
  return [x, y];
}
