// How masks are named in the list (Versions 4 and 5), and Version 5's point
// and click: what's under the cursor on the photo. The AI regions (people,
// sky, landscape, subject) and the masks already made are sampled at the
// pointer from their mask canvases (read once each).

import { useSyncExternalStore } from "react";
import { aiMasksOf, getUi, maskActions, maskCanvas, masksOf, restoreMasks, type AiMaskItem, type Component, type Mask } from "./mask-store";

/** What a mask is called in Version 4's list: its own name once renamed;
 *  until then, what it holds ("Subject", "Sky 2") rather than "Mask 1". */
export function maskTitle(mask: Mask, all: Mask[]): string {
  if (!/^Mask \d+$/.test(mask.name)) return mask.name;
  const base = mask.components[0]?.label;
  if (!base) return mask.name;
  const same = all.filter((m) => /^Mask \d+$/.test(m.name) && m.components[0]?.label === base);
  const i = same.findIndex((m) => m.id === mask.id);
  return same.length > 1 && i > 0 ? `${base} ${i + 1}` : base;
}

type Sampled = { a: Uint8ClampedArray; w: number; h: number; area: number };
const sampled = new WeakMap<HTMLCanvasElement, Sampled>();
function read(cv: HTMLCanvasElement): Sampled {
  let s = sampled.get(cv);
  if (s) return s;
  const ctx = cv.getContext("2d", { willReadFrequently: true })!;
  const a = ctx.getImageData(0, 0, cv.width, cv.height).data;
  let on = 0;
  for (let i = 3; i < a.length; i += 4) if (a[i] > 127) on++;
  s = { a, w: cv.width, h: cv.height, area: on / (cv.width * cv.height) };
  sampled.set(cv, s);
  return s;
}
const alphaAt = (s: Sampled, p: [number, number]) => {
  const x = Math.min(s.w - 1, Math.max(0, Math.floor(p[0] * s.w)));
  const y = Math.min(s.h - 1, Math.max(0, Math.floor(p[1] * s.h)));
  return s.a[(y * s.w + x) * 4 + 3];
};

// One stable components array per region, so the mask canvas cache holds.
const comps = new Map<string, Component[]>();
export function regionComponents(it: AiMaskItem): Component[] {
  let c = comps.get(it.ref);
  if (!c) {
    c = [{ id: it.ref, kind: it.kind, label: it.label, mode: "add", invert: false, shape: { t: "raster", ref: it.ref } }];
    comps.set(it.ref, c);
  }
  return c;
}

/** The most specific AI region under `p` (the smallest one that covers it).
 *  Background only when nothing else is there. */
export function regionAt(p: [number, number], aspect: number): AiMaskItem | null {
  let best: AiMaskItem | null = null;
  let bestArea = Infinity;
  let bg: AiMaskItem | null = null;
  for (const it of aiMasksOf() ?? []) {
    const s = read(maskCanvas({ components: regionComponents(it), inverted: false }, aspect));
    if (alphaAt(s, p) < 128) continue;
    if (it.kind === "background") {
      bg = it;
      continue;
    }
    if (s.area < bestArea) {
      best = it;
      bestArea = s.area;
    }
  }
  return best ?? bg;
}

/** Everything a click at `p` could take, smallest first — e.g. Person 2,
 *  then Subject, then Background last. Tab steps through it (Version 5).
 *  With nothing but Background there, the first step is nothing (`null`):
 *  a plain click on empty space never makes a Background mask by accident. */
export function regionsAt(p: [number, number], aspect: number): (AiMaskItem | null)[] {
  const hits: { it: AiMaskItem; area: number }[] = [];
  let bg: AiMaskItem | null = null;
  for (const it of aiMasksOf() ?? []) {
    const s = read(maskCanvas({ components: regionComponents(it), inverted: false }, aspect));
    if (alphaAt(s, p) < 128) continue;
    if (it.kind === "background") bg = it;
    else hits.push({ it, area: s.area });
  }
  hits.sort((a, b) => a.area - b.area);
  const out: (AiMaskItem | null)[] = hits.map((h) => h.it);
  if (!out.length) out.push(null);
  if (bg) out.push(bg);
  return out;
}

/** The top-most visible mask covering `p`. */
export function maskAt(masks: Mask[], p: [number, number], aspect: number): Mask | null {
  for (let i = masks.length - 1; i >= 0; i--) {
    const m = masks[i];
    if (m.hidden || !m.components.length) continue;
    if (alphaAt(read(maskCanvas(m, aspect)), p) >= 128) return m;
  }
  return null;
}

/** The box a mask covers (fractions of the photo), for Version 5's dock tiles. */
export type Bounds = { x0: number; y0: number; x1: number; y1: number };
const boundsOf = new WeakMap<HTMLCanvasElement, Bounds | null>();
export function maskBounds(m: { components: Component[]; inverted?: boolean }, aspect: number): Bounds | null {
  const cv = maskCanvas(m, aspect);
  if (boundsOf.has(cv)) return boundsOf.get(cv)!;
  const { a, w, h } = read(cv);
  let x0 = w, y0 = h, x1 = -1, y1 = -1;
  const step = Math.max(1, Math.floor(Math.max(w, h) / 256));
  for (let y = 0; y < h; y += step)
    for (let x = 0; x < w; x += step)
      if (a[(y * w + x) * 4 + 3] > 40) {
        if (x < x0) x0 = x;
        if (x > x1) x1 = x;
        if (y < y0) y0 = y;
        if (y > y1) y1 = y;
      }
  const b = x1 < 0 ? null : { x0: x0 / w, y0: y0 / h, x1: Math.min(1, (x1 + step) / w), y1: Math.min(1, (y1 + step) / h) };
  boundsOf.set(cv, b);
  return b;
}

// The mask under the pointer in Version 5's dock: the photo spotlights it
// (everything else dims), so a dock item always shows where it is.
let dockHover: string | null = null;
const subs = new Set<() => void>();
export function setDockHover(id: string | null) {
  if (dockHover === id) return;
  dockHover = id;
  subs.forEach((f) => f());
}
export function useDockHover() {
  return useSyncExternalStore(
    (f) => (subs.add(f), () => subs.delete(f)),
    () => dockHover,
    () => null,
  );
}

// Version 5: a short status line above the dock ("Added Sky to Person 2"),
// so every action says what it did — and what to do next — then fades.
export type DockToast = { id: number; text: string; hint?: string; info?: boolean; action?: { label: string; run: () => void } };
let toast: DockToast | null = null;
let toastTimer = 0;
const toastSubs = new Set<() => void>();
/** `info`: not something that was done (e.g. "Still finding…") — no tick. */
export function dockToast(text: string, hint?: string, info = false, action?: DockToast["action"]) {
  toast = { id: Date.now() + Math.random(), text, hint, info, action };
  toastSubs.forEach((f) => f());
  window.clearTimeout(toastTimer);
  toastTimer = window.setTimeout(() => {
    toast = null;
    toastSubs.forEach((f) => f());
  }, action ? 6000 : 3200);
}
export function clearDockToast() {
  window.clearTimeout(toastTimer);
  toast = null;
  toastSubs.forEach((f) => f());
}

/** Version 5: take one part out of a mask, with Undo in the message. */
export function removePartWithUndo(maskId: string, compId: string) {
  const photo = getUi().photo;
  const before = masksOf(photo);
  const m = before.find((x) => x.id === maskId);
  const c = m?.components.find((x) => x.id === compId);
  if (!m || !c) return;
  const rest = m.components.filter((x) => x.id !== compId);
  maskActions.deleteComp(maskId, compId);
  if (rest.length) maskActions.select(maskId, rest[0].id);
  dockToast(`Removed ${c.label} from ${maskTitle(m, before)}`, undefined, false, {
    label: "Undo",
    run: () => {
      restoreMasks(photo, before);
      maskActions.select(maskId, compId);
    },
  });
}

/** Version 5: delete a mask, with an Undo right in the message that says so. */
export function removeMaskWithUndo(id: string) {
  const photo = getUi().photo;
  const before = masksOf(photo);
  const m = before.find((x) => x.id === id);
  if (!m) return;
  const name = maskTitle(m, before);
  maskActions.deleteMask(id);
  dockToast(`Deleted ${name}`, undefined, false, {
    label: "Undo",
    run: () => {
      restoreMasks(photo, before);
      maskActions.select(id, null, "mask");
      dockToast(`${name} is back`);
    },
  });
}
/** Version 5: hide / show a mask (dock eye, ⇧H). */
export function toggleMaskHidden(id: string) {
  const all = masksOf(getUi().photo);
  const m = all.find((x) => x.id === id);
  if (!m) return;
  const t = maskTitle(m, all);
  maskActions.updateMask(id, { hidden: !m.hidden });
  dockToast(m.hidden ? `${t} is showing again` : `${t} is hidden`, m.hidden ? undefined : "Its edits are off until you show it  ·  ⇧H");
}

/** Version 5: invert a mask (dock button, ⇧I). */
export function toggleMaskInverted(id: string) {
  const all = masksOf(getUi().photo);
  const m = all.find((x) => x.id === id);
  if (!m) return;
  const t = maskTitle(m, all);
  maskActions.updateMask(id, { inverted: !m.inverted });
  dockToast(m.inverted ? `${t} is back to normal` : `${t} is inverted`, m.inverted ? undefined : "It now covers everything except what it did  ·  ⇧I");
}

/** Version 5: duplicate a mask (menu, ⌘J). */
export function duplicateMaskNamed(id: string) {
  const all = masksOf(getUi().photo);
  const m = all.find((x) => x.id === id);
  if (!m) return;
  maskActions.duplicateMask(id);
  dockToast(`Duplicated ${maskTitle(m, all)}`, "⌘J");
}

export function useDockToast() {
  return useSyncExternalStore(
    (f) => (toastSubs.add(f), () => toastSubs.delete(f)),
    () => toast,
    () => null,
  );
}
