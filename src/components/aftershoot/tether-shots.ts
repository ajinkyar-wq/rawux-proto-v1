import { useSyncExternalStore } from "react";

// The open tethered album's photos, in capture order. Null when the open album
// isn't tethered (it then shows the usual sample album). Each capture adds one
// photo, or two (a CR3 and a JPG of the same frame) when RAW + JPEG import is on.
// Kept here, outside React, so photoUrl / photoName / duplicateCount can read it.

export type TetherShot = {
  /** Capture number: a RAW + JPEG pair shares it (IMG_0001.CR3 / IMG_0001.JPG). */
  n: number;
  /** Which sample photo stands in for the frame. */
  sample: number;
  ext: "CR3" | "JPG";
};

let shots: TetherShot[] | null = null;
const listeners = new Set<() => void>();

export function setTetherShots(next: TetherShot[] | null) {
  if (next === shots) return;
  shots = next;
  listeners.forEach((l) => l());
}

export const getTetherShots = () => shots;

const subscribe = (l: () => void) => {
  listeners.add(l);
  return () => listeners.delete(l);
};

/** The open tethered album's photos (null when the album isn't tethered). */
export const useTetherShots = () => useSyncExternalStore(subscribe, getTetherShots);

/** Album size: the tethered album's photo count, else the sample album's. */
export const albumCount = (fallback: number) => shots?.length ?? fallback;
