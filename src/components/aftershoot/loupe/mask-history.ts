import { useEffect, useRef } from "react";
import { useAlbumHistoryContext } from "../history/album-history";
import { masksOf, restoreMasks, subscribeMasks, type Mask } from "./mask-store";

// Mask operations in the album history (⌘Z / ⇧⌘Z, the History panel).
//
// The history stores numbers per photo, so each finished operation saves a
// snapshot of that photo's masks and records one ordinary "change" step whose
// value is the snapshot's id. Undo / Redo move that value; when it moves, the
// photo's masks are put back from the snapshot (undefined = as they were when
// first seen this session). One step per operation: a whole brush stroke or
// handle drag is one step (recorded on pointer up), as is anything else that
// settles (a new mask, Subject, Object, Delete, Invert, …).

const KEY = "mask:state";
const snaps = new Map<number, { photo: string; masks: Mask[] }>();
let snapId = 0;
// Per history image: its masks before any step this session, and the value
// last put on screen.
const baseline = new Map<number, { photo: string; masks: Mask[] }>();
const applied = new Map<number, number | undefined>();

let pointerDown = false;
if (typeof window !== "undefined") {
  window.addEventListener("pointerdown", () => (pointerDown = true), true);
  const up = () => (pointerDown = false);
  window.addEventListener("pointerup", up, true);
  window.addEventListener("pointercancel", up, true);
}

const MODE: Record<string, string> = { add: "Add", subtract: "Subtract", intersect: "Intersect" };

/** What changed, for the history row: op = the mask, value = what was done. */
function describe(prev: Mask[], next: Mask[]): { op: string; value: string } {
  if (next.length > prev.length) {
    const m = next.find((x) => !prev.some((p) => p.id === x.id)) ?? next[next.length - 1];
    return { op: m.name, value: `New · ${m.components[0]?.label ?? "Mask"}` };
  }
  if (next.length < prev.length) {
    const m = prev.find((x) => !next.some((n) => n.id === x.id)) ?? prev[prev.length - 1];
    return { op: m.name, value: "Delete" };
  }
  const i = next.findIndex((m, j) => m !== prev[j]);
  const m = next[Math.max(0, i)];
  const was = prev[Math.max(0, i)];
  if (!m || !was) return { op: "Masking", value: "Edit" };
  if (m.name !== was.name) return { op: m.name, value: "Rename" };
  if (m.inverted !== was.inverted) return { op: m.name, value: m.inverted ? "Invert" : "Un-invert" };
  if (m.hidden !== was.hidden) return { op: m.name, value: m.hidden ? "Hide" : "Show" };
  if (m.components.length > was.components.length) {
    const c = m.components[m.components.length - 1];
    return { op: m.name, value: m.components.length > 1 ? `${MODE[c.mode]} · ${c.label}` : c.label };
  }
  if (m.components.length < was.components.length) {
    const c = was.components.find((x) => !m.components.some((y) => y.id === x.id));
    return { op: m.name, value: `Remove · ${c?.label ?? "Part"}` };
  }
  const c = m.components.find((x, j) => x !== was.components[j]);
  if (c?.shape.t === "brush") {
    const last = c.shape.strokes[c.shape.strokes.length - 1];
    return { op: m.name, value: last?.erase ? "Eraser" : "Brush" };
  }
  if (c && c.invert !== was.components.find((x) => x.id === c.id)?.invert)
    return { op: m.name, value: `Invert · ${c.label}` };
  return { op: m.name, value: c ? `Edit · ${c.label}` : "Edit" };
}

/**
 * Records this photo's mask operations as history steps, and puts its masks
 * back when Undo / Redo move them. `photo` is the mask-store key of the
 * history image `image`.
 */
export function useMaskHistory(image: number, photo: string) {
  const history = useAlbumHistoryContext();
  const historyRef = useRef(history);
  historyRef.current = history;
  // The masks last recorded (or restored) — changes from there become a step.
  const committed = useRef<Mask[] | null>(null);

  // Record: when the masks change and the pointer is up, after a short settle.
  useEffect(() => {
    if (!baseline.has(image)) baseline.set(image, { photo, masks: masksOf(photo) });
    if (!applied.has(image)) applied.set(image, history?.getValue(image, KEY));
    committed.current = masksOf(photo);
    let timer = 0;
    const commit = () => {
      timer = 0;
      const h = historyRef.current;
      const prev = committed.current;
      const next = masksOf(photo);
      // No masks before or after isn't an edit (viewing a photo must never mark it Edited).
      if (!h || !prev || next === prev || (!prev.length && !next.length)) return;
      if (pointerDown) return void (timer = window.setTimeout(commit, 120));
      const id = ++snapId;
      snaps.set(id, { photo, masks: next });
      applied.set(image, id);
      committed.current = next;
      const { op, value } = describe(prev, next);
      h.record({
        kind: "change",
        op,
        value,
        view: "loupe",
        tool: "mask",
        images: [image],
        effects: [{ image, key: KEY, prev: h.getValue(image, KEY), next: id }],
      });
    };
    const off = subscribeMasks(() => {
      if (masksOf(photo) === committed.current) return;
      if (timer) clearTimeout(timer);
      timer = window.setTimeout(commit, 250);
    });
    return () => {
      off();
      if (timer) {
        clearTimeout(timer);
        commit();
      }
    };
  }, [image, photo]);

  // Restore: Undo / Redo moved this photo's value.
  const value = history?.getValue(image, KEY);
  useEffect(() => {
    if (!applied.has(image) || applied.get(image) === value) return;
    applied.set(image, value);
    const to = value === undefined ? baseline.get(image) : snaps.get(value);
    if (!to) return;
    committed.current = to.masks;
    if (masksOf(to.photo) !== to.masks) restoreMasks(to.photo, to.masks);
  }, [image, value]);
}
