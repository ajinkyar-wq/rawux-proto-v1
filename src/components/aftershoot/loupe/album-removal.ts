import { useSyncExternalStore } from "react";
import { useCullStore } from "@/features/import/store/useCullStore";
import { CULL_IMAGES, photoUrl } from "../cull-data";
import { ensureFill } from "./inpaint";
import {
  addSmartRemovals,
  dropRemovals,
  forgetScans,
  maskKeyFor,
  objectComp,
  pendingDetected,
  REMOVAL_TYPES,
  scanQuietly,
  scanResultsOf,
  scansChanged,
  type Component,
  type Detected,
} from "./mask-store";

// Smart Object Removal across the whole album: "Find in All Images" scans every
// photo (progress; Stop loses what was found), then the panel shows the
// album's counts per type. "Remove N Objects from All Images" fills every
// photo's ticked objects in the background (progress), each object its own
// smart removal on its photo — the same as removing it from that photo.

export type AlbumPhoto = { key: string; src: string };

type Job =
  | { phase: "idle" }
  | { phase: "scanning"; done: number; total: number }
  | { phase: "found"; picks: string[] }
  | { phase: "removing"; done: number; total: number };

let job: Job = { phase: "idle" };
let version = 0;
const listeners = new Set<() => void>();
const set = (j: Job) => {
  job = j;
  version++;
  listeners.forEach((l) => l());
};
// Bumped by Stop: a running scan sees it changed and quits.
let run = 0;

/** Mock detector speed per photo (the single-photo scan takes longer, for show). */
const SCAN_STEP_MS = 25;

/** Every photo in the album: its mask-store key and the file the fill reads. */
export function albumPhotos(): AlbumPhoto[] {
  return CULL_IMAGES.map((im) => {
    const src = photoUrl(im.id, 1600);
    return { key: maskKeyFor(src, im.id), src };
  });
}

/** A photo's width / height, read from the file (cached by the browser). */
const aspects = new Map<string, Promise<number>>();
function aspectOf(src: string): Promise<number> {
  let p = aspects.get(src);
  if (!p) {
    p = new Promise((res) => {
      const im = new Image();
      im.onload = () => res(im.naturalWidth / Math.max(1, im.naturalHeight));
      im.onerror = () => res(1.5);
      im.src = src;
    });
    aspects.set(src, p);
  }
  return p;
}

const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));

/** Album counts per type: objects not removed yet, over every photo scanned. */
export function albumCounts(photos = albumPhotos()): Record<string, number> {
  const out: Record<string, number> = Object.fromEntries(REMOVAL_TYPES.map((t) => [t.type, 0]));
  for (const p of photos) for (const o of pendingDetected(p.key)) out[o.type] = (out[o.type] ?? 0) + 1;
  return out;
}

/** Scans every photo in the album, one after another. */
export async function findInAlbum(again = false) {
  if (job.phase === "scanning" || job.phase === "removing") return;
  const me = ++run;
  const photos = albumPhotos();
  // Retry: every photo is scanned anew.
  if (again) forgetScans(photos.map((p) => p.key));
  const fresh: string[] = [];
  set({ phase: "scanning", done: 0, total: photos.length });
  for (let i = 0; i < photos.length; i++) {
    const p = photos[i];
    // Already scanned (here or by an earlier run): kept as it is.
    if (!scanResultsOf(p.key)) {
      scanQuietly(p.key, await aspectOf(p.src));
      fresh.push(p.key);
    }
    await wait(SCAN_STEP_MS);
    // Stopped: drop what this run found.
    if (run !== me) return forgetScans(fresh);
    set({ phase: "scanning", done: i + 1, total: photos.length });
  }
  scansChanged();
  const counts = albumCounts(photos);
  const picks = Object.keys(counts).filter((t) => counts[t] > 0);
  if (!picks.length) useCullStore.getState().showToast("No distractions found", undefined, "canvas");
  set({ phase: "found", picks });
}
/** Stop: a scan quits and loses what it found; a removal quits, takes back
 *  what it removed so far and discards the findings. */
export function stopAlbum() {
  if (job.phase !== "scanning" && job.phase !== "removing") return;
  run++;
  set({ phase: "idle" });
}

/** Ticks / unticks a type in the album results. */
export function toggleAlbumPick(type: string) {
  if (job.phase !== "found") return;
  const picks = job.picks.includes(type) ? job.picks.filter((t) => t !== type) : [...job.picks, type];
  set({ phase: "found", picks });
}

/** Leaves the album results (back to the photo's own state). */
export function closeAlbum() {
  if (job.phase === "found") set({ phase: "idle" });
}

/** Removes the ticked types' objects from every photo, one photo after another. */
export async function removeFromAlbum() {
  if (job.phase !== "found") return;
  const types = job.picks;
  const photos = albumPhotos()
    .map((p) => ({ ...p, objs: pendingDetected(p.key).filter((o: Detected) => types.includes(o.type)) }))
    .filter((p) => p.objs.length);
  if (!photos.length) return;
  const me = ++run;
  set({ phase: "removing", done: 0, total: photos.length });
  let objects = 0;
  // What this run added, per photo: taken back again if it's stopped.
  const added: { key: string; ids: string[] }[] = [];
  for (let i = 0; i < photos.length; i++) {
    const p = photos[i];
    const aspect = await aspectOf(p.src);
    const each: Component[][] = p.objs.map((o) => [objectComp(o)]);
    await Promise.all(each.map((comps) => ensureFill(p.src, comps, aspect)));
    if (run !== me) break;
    added.push({ key: p.key, ids: addSmartRemovals(p.key, each) });
    objects += each.length;
    set({ phase: "removing", done: i + 1, total: photos.length });
  }
  // Stopped: everything this run removed comes back, and the findings go.
  if (run !== me) {
    for (const a of added) dropRemovals(a.key, a.ids);
    forgetScans(albumPhotos().map((p) => p.key));
    return;
  }
  set({ phase: "idle" });
  useCullStore
    .getState()
    .showToast(
      `Removed ${objects} ${objects === 1 ? "object" : "objects"} from ${photos.length} ${photos.length === 1 ? "image" : "images"}`,
      undefined,
      "canvas",
    );
}

/** The album job, for the panel. */
export function useAlbumRemoval(): Job {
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
  return job;
}
