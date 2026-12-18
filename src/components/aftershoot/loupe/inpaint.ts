import { useSyncExternalStore } from "react";
import type { Component } from "./mask-store";
import { boundsOf, maskCanvas } from "./mask-store";
import type { InpaintReq } from "./inpaint-worker";

// Object Removal's fill: what a removed area shows instead of the photo. MI-GAN
// (inpaint-worker) fills a crop around the area; the result is cached per photo
// and per exact shape, so Remove / Save Changes compute it once and the canvas,
// Undo and reloads find it (or recompute it) by the same key.

/** A filled crop: drawn at `rect` (normalized [x0, y0, x1, y1]) under the removal's mask. */
export type Fill = { url: string; rect: [number, number, number, number] };

/* ---------------------------------------------------------------- worker */

let worker: Worker | null = null;
let seq = 0;
const pending = new Map<number, { res: (v: unknown) => void; rej: (e: Error) => void }>();
function call<T>(msg: Omit<InpaintReq, "id"> | { warm: true }, transfer: Transferable[] = []): Promise<T> {
  if (!worker) {
    worker = new Worker(new URL("./inpaint-worker.ts", import.meta.url), { type: "module" });
    worker.onmessage = (e) => {
      const p = pending.get(e.data.id);
      if (!p) return;
      pending.delete(e.data.id);
      if (e.data.ok) p.res(e.data.result);
      else p.rej(new Error(e.data.error));
    };
    // A worker that dies (out of memory, failed script load) never answers:
    // fail what's waiting and start a fresh one next call, instead of a fill
    // that never comes.
    worker.onerror = (e) => {
      e.preventDefault();
      const err = new Error(`Fill worker crashed: ${e.message || "unknown error"}`);
      for (const p of pending.values()) p.rej(err);
      pending.clear();
      worker?.terminate();
      worker = null;
    };
  }
  const id = ++seq;
  return new Promise<T>((res, rej) => {
    pending.set(id, { res: res as (v: unknown) => void, rej });
    worker!.postMessage({ ...msg, id }, transfer);
  });
}

/** Loads the model ahead of the first Remove (on opening Object Removal). */
export function warmInpaint() {
  call({ warm: true }).catch(() => {});
}

/* ----------------------------------------------------------------- cache */

const fills = new Map<string, Fill | null>();
const running = new Map<string, Promise<Fill | null>>();
const listeners = new Set<() => void>();
let version = 0;
const emit = () => {
  version++;
  listeners.forEach((l) => l());
};

/** The photo shape each src's fills were last made at (thumbnails reuse them). */
const srcAspects = new Map<string, number>();
export const fillAspectOf = (src: string) => srcAspects.get(src);

const keyOf = (src: string, comps: Component[], aspect: number) =>
  `${src}|${aspect.toFixed(3)}|${JSON.stringify(comps)}`;

/**
 * The crop to run: the area plus room around it to fill from (half its size
 * each way, at least 4% of the photo), kept inside the photo.
 */
function cropOf(b: [number, number, number, number], aspect: number): [number, number, number, number] {
  const bw = b[2] - b[0];
  const bh = b[3] - b[1];
  // Same padding in px on both axes: y is in units of the photo's height.
  const pad = Math.max(0.04, Math.max(bw, bh * (1 / aspect)) * 0.5);
  const c = (v: number) => Math.max(0, Math.min(1, v));
  return [c(b[0] - pad), c(b[1] - pad * aspect), c(b[2] + pad), c(b[3] + pad * aspect)];
}

/**
 * The fill for a removed area: cached, or computed now. Resolves null when
 * there's nothing to fill or the model fails (the canvas then falls back to a
 * blur, as before).
 */
export function ensureFill(src: string, comps: Component[], aspect: number): Promise<Fill | null> {
  srcAspects.set(src, aspect);
  const key = keyOf(src, comps, aspect);
  if (fills.has(key)) return Promise.resolve(fills.get(key)!);
  const run = running.get(key);
  if (run) return run;
  const b = src && comps.length ? boundsOf({ components: comps }) : null;
  if (!b) return Promise.resolve(null);
  const rect = cropOf(b, aspect);
  // The removal's own mask (the one the canvas shows), cut to the crop.
  const m = maskCanvas({ components: comps }, aspect);
  const mx = Math.floor(rect[0] * m.width);
  const my = Math.floor(rect[1] * m.height);
  const mw = Math.max(1, Math.ceil(rect[2] * m.width) - mx);
  const mh = Math.max(1, Math.ceil(rect[3] * m.height) - my);
  const data = m.getContext("2d")!.getImageData(mx, my, mw, mh).data;
  // The mask was cut on whole mask px: draw the fill over the same box.
  const drawn: Fill["rect"] = [mx / m.width, my / m.height, (mx + mw) / m.width, (my + mh) / m.height];
  const p = call<Blob>({ src, rect: drawn, mask: { data, w: mw, h: mh } }, [data.buffer])
    .then((blob) => ({ url: URL.createObjectURL(blob), rect: drawn }))
    .catch((e) => {
      console.warn("Object Removal: fill failed, showing a blur instead.", e);
      return null;
    })
    .then((f) => {
      running.delete(key);
      if (fills.size > 60) {
        for (const v of fills.values()) if (v) URL.revokeObjectURL(v.url);
        fills.clear();
      }
      fills.set(key, f);
      emit();
      return f;
    });
  running.set(key, p);
  return p;
}

/** The fill for a removed area on the canvas: undefined while it's being made (and starts making it). */
export function useFill(src: string, comps: Component[] | undefined, aspect: number): Fill | null | undefined {
  useSyncExternalStore(
    (l) => {
      listeners.add(l);
      return () => {
        listeners.delete(l);
      };
    },
    () => version,
    () => version,
  );
  if (!comps?.length || !src) return null;
  const key = keyOf(src, comps, aspect);
  if (fills.has(key)) return fills.get(key);
  // Not made yet (a reload, an Undo that brought a removal back): make it now.
  queueMicrotask(() => void ensureFill(src, comps, aspect));
  return undefined;
}
