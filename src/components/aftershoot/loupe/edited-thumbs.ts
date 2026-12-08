import { useCallback, useEffect, useRef, useSyncExternalStore, type RefObject } from "react";
import { useAlbumHistoryContext, type AlbumHistory } from "../history/album-history";
import { editParamsOf, maskParamsOf } from "./edit-params";
import { maskCanvas, maskKeyFor, masksOf, useMaskStore } from "./mask-store";
import { draw, setup, uploadPhoto, type GLMask, type GLState } from "./PhotoGL";
import { photoUrl } from "../cull-data";

// Edited thumbnails (filmstrip, grid, duplicates strip) rendered by the same
// WebGL pipeline as the loupe — one shared offscreen renderer, so hundreds of
// tiles never need hundreds of GL contexts. Only tiles on screen are rendered,
// only when their edits change, throttled while a slider is being dragged.
// Until a tile's render is ready it shows its CSS approximation.
//
// Nothing runs until an edit changes: each change is diffed against the last
// one to find exactly which photos it touched, and only those tiles re-render
// (once the slider settles). Scrolling, navigating or remounting tiles does no
// work — a tile keeps its last render. Photos never edited here show the CSS
// look. A render is a GPU bitmap painted straight into a <canvas>.

type Entry = {
  image: number;
  photoId: number | string;
  src: string;
  visible: number;
  mounted: number;
  /** Its edits changed since its last render. */
  dirty: boolean;
  gen: number;
  /** The mask list it was last rendered with (reference). */
  masks: unknown;
  bmp: ImageBitmap | null;
  listeners: Set<() => void>;
};

const entries = new Map<string, Entry>();
let history: AlbumHistory | null = null;

/* --------------------------------------------------------------- renderer */

let gl: GLState | null | undefined;
let glCanvas: HTMLCanvasElement | null = null;
function renderer() {
  if (gl === undefined) {
    glCanvas = document.createElement("canvas");
    try {
      gl = setup(glCanvas);
    } catch (e) {
      console.warn("[thumbs] WebGL unavailable", e);
      gl = null;
    }
  }
  return gl;
}

const imgs = new Map<string, Promise<HTMLImageElement | null>>();
function loadImg(src: string) {
  let p = imgs.get(src);
  if (!p) {
    p = new Promise((res) => {
      const im = new Image();
      im.crossOrigin = "anonymous";
      im.onload = () => res(im);
      im.onerror = () => res(null);
      im.src = src;
    });
    if (imgs.size > 400) imgs.clear();
    imgs.set(src, p);
  }
  return p;
}

/* ------------------------------------------------------------- scheduling */

/* -------------------------------------------------------- change tracking */

const histKey = (e: Entry) => (typeof e.photoId === "number" ? e.photoId : e.image);
const maskKeyOf = (e: Entry) => maskKeyFor(photoUrl(e.image, 1600), e.photoId);

/** Photos edited in this session: only these ever get a GL render. */
const touched = new Set<number>();
let lastValues: Record<string, number> | null = null;

/** Diffs the edit values against the last seen ones; marks the photos that changed. */
function collectChanges() {
  const cur = history?.values;
  if (!cur || cur === lastValues) return;
  const prev = lastValues;
  lastValues = cur;
  if (!prev) return; // first look: the starting edits, nothing changed yet
  const changed = new Set<number>();
  const note = (k: string) => {
    const bar = k.indexOf("|");
    if (bar > 0) changed.add(Number(k.slice(0, bar)));
  };
  for (const k in cur) if (cur[k] !== prev[k]) note(k);
  for (const k in prev) if (!(k in cur)) note(k);
  if (!changed.size) return;
  changed.forEach((id) => touched.add(id));
  for (const e of entries.values()) if (changed.has(histKey(e))) e.dirty = true;
}

function masksFor(e: Entry, aspect: number): GLMask[] {
  const out: GLMask[] = [];
  for (const m of masksOf(maskKeyOf(e))) {
    if (m.hidden || !m.components.length || out.length >= 8) continue;
    const p = maskParamsOf(history, histKey(e), m);
    if (p) out.push({ canvas: maskCanvas(m, aspect), p });
  }
  return out;
}

const aspects = new Map<string, number>();
let timer = 0;
let running = false;
let again = false;

/**
 * Re-checks on-screen tiles once edits settle (debounced): nothing renders
 * while a slider is being dragged, so the drag itself stays smooth.
 */
function schedule() {
  window.clearTimeout(timer);
  timer = window.setTimeout(() => {
    timer = 0;
    void run();
  }, 250);
}

const idle = () =>
  new Promise<void>((res) =>
    "requestIdleCallback" in window
      ? (window as any).requestIdleCallback(() => res(), { timeout: 500 })
      : globalThis.setTimeout(res, 16),
  );

async function run() {
  if (running) {
    again = true;
    return;
  }
  running = true;
  try {
    collectChanges();
    for (const e of [...entries.values()]) {
      // A mask edit on this photo (new list) counts as a change too.
      const ml = masksOf(maskKeyOf(e));
      if (ml !== e.masks) {
        e.masks = ml;
        e.dirty = true;
        touched.add(histKey(e));
      }
      // Off-screen tiles stay dirty and render when scrolled into view.
      if (!e.dirty || !e.visible || !e.mounted) continue;
      e.dirty = false;
      const params = editParamsOf(history, histKey(e));
      const aspect = aspects.get(e.src) ?? 1.5;
      const masks = masksFor(e, aspect);
      if (params.neutral && !masks.length) {
        setBmp(e, null);
        continue;
      }
      const gen = ++e.gen;
      // One tile per idle slice: never in the way of navigation or animation.
      await idle();
      const st = renderer();
      if (!st || !glCanvas) return;
      const im = await loadImg(e.src);
      if (!im) continue;
      const a = im.naturalWidth / im.naturalHeight;
      if (Math.abs(a - aspect) > 0.001) {
        aspects.set(e.src, a);
        e.dirty = true; // masks were built for a guessed shape: redo next pass
        again = true;
        continue;
      }
      const w = im.naturalWidth;
      const h = im.naturalHeight;
      glCanvas.width = w;
      glCanvas.height = h;
      uploadPhoto(st, im);
      draw(st, w, h, params, masks);
      // Snapshot taken now (right after the draw); stays on the GPU.
      const bmp = await createImageBitmap(glCanvas);
      if (e.gen === gen && !e.dirty) setBmp(e, bmp);
      else bmp.close();
    }
  } finally {
    running = false;
    if (again) {
      again = false;
      schedule();
    }
  }
}

function setBmp(e: Entry, bmp: ImageBitmap | null) {
  if (e.bmp === bmp) return;
  const old = e.bmp;
  e.bmp = bmp;
  e.listeners.forEach((l) => l());
  // Tiles have repainted from the new one by now.
  if (old) window.setTimeout(() => old.close(), 1000);
}

/* ----------------------------------------------------------------- hooks */

let io: IntersectionObserver | null = null;
const observed = new WeakMap<Element, Entry>();
function observer() {
  if (!io)
    io = new IntersectionObserver(
      (items) => {
        for (const it of items) {
          const e = observed.get(it.target);
          if (!e) continue;
          e.visible += it.isIntersecting ? 1 : -1;
          e.visible = Math.max(0, e.visible);
          // Only worth a pass if this tile has a pending change.
          if (it.isIntersecting && e.dirty) schedule();
        }
      },
      { rootMargin: "200px" },
    );
  return io;
}

/**
 * The edited render of a thumbnail (a GPU bitmap to paint into a canvas), or
 * null while it isn't ready or the photo has no edits. `el` is the tile, for
 * on-screen tracking.
 */
export function useEditedThumb(
  image: number | undefined,
  photoId: number | string | undefined,
  src: string,
  el: RefObject<Element | null>,
): ImageBitmap | null {
  const key = image === undefined ? "" : `${image}|${photoId ?? image}|${src}`;
  let entry = key ? entries.get(key) : undefined;
  if (key && !entry) {
    const pid = photoId ?? image!;
    const e: Entry = { image: image!, photoId: pid, src, visible: 0, mounted: 0, dirty: false, masks: null, gen: 0, bmp: null, listeners: new Set() };
    e.masks = masksOf(maskKeyOf(e));
    // A photo already edited this session (e.g. a new tile size) needs a render.
    e.dirty = touched.has(histKey(e));
    entry = e;
    entries.set(key, entry);
  }
  const ref = useRef(entry);
  ref.current = entry;

  useEffect(() => {
    const e = ref.current;
    const node = el.current;
    if (!e || !node) return;
    e.mounted++;
    observed.set(node, e);
    observer().observe(node);
    return () => {
      e.mounted--;
      observer().unobserve(node);
      observed.delete(node);
      e.visible = 0;
    };
  }, [key, el]);

  const subscribe = useCallback(
    (l: () => void) => {
      const e = key ? entries.get(key) : undefined;
      if (!e) return () => undefined;
      e.listeners.add(l);
      return () => e.listeners.delete(l);
    },
    [key],
  );
  return useSyncExternalStore(
    subscribe,
    () => ref.current?.bmp ?? null,
    () => null,
  );
}

/**
 * Mounted once inside the album-history provider: hands the latest edits to
 * the thumbnail renderer whenever they (or any mask) change.
 */
export function EditedThumbsSync() {
  const h = useAlbumHistoryContext();
  const { masks } = useMaskStore();
  history = h;
  // Only when the edits (history) or masks actually change — not on every
  // render of the page (selection, navigation…).
  useEffect(() => schedule(), [h, masks]);
  return null;
}
