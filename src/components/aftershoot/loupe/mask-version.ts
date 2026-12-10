import { useSyncExternalStore } from "react";

// Which masking design the prototype shows, picked from the selector at the
// top of the Masking panel. Persisted so a reload keeps the same version.
//   1 — Masks list floats over the photo; brush / object controls in the panel.
//   2 — Masks list back in the side panel, no Add / Subtract there; the mask
//       gets its own Add / Subtract controls on the canvas.
//   3 — hybrid: Masks list floats over the photo (as 1), Add / Subtract on
//       the canvas (as 2), brush / object controls in the side panel (as 1).
//   4 — Version 1's interactions, exactly, with a different look (photo
//       thumbnails, part rows, start panel). Everything that decides behaviour
//       reads useMaskVersion(), which reports 4 as 1; only the look reads
//       useMaskLook(), so 4 can never act differently from 1.
export type MaskVersion = 1 | 2 | 3 | 4;

export const MASK_VERSIONS: { id: MaskVersion; label: string; hint: string }[] = [
  { id: 1, label: "Version 1", hint: "Floating masks list" },
  { id: 2, label: "Version 2", hint: "Masks in panel, Add / Subtract on the canvas" },
  { id: 3, label: "Version 3", hint: "Floating masks list, Add / Subtract on the canvas" },
  { id: 4, label: "Version 4", hint: "Version 1, new look: photo thumbnails, simpler parts" },
];

const KEY = "rawux.maskVersion.v1";
const listeners = new Set<() => void>();
let version: MaskVersion | null = null;

const read = (): MaskVersion => {
  if (version) return version;
  try {
    const v = Number(localStorage.getItem(KEY));
    version = v === 2 || v === 3 || v === 4 ? v : 1;
  } catch {
    version = 1;
  }
  return version;
};

/** How masking behaves: 1, 2 or 3 (Version 4 behaves as 1). */
const behaviour = (v: MaskVersion): MaskVersion => (v === 4 ? 1 : v);

export function getMaskVersion(): MaskVersion {
  return behaviour(read());
}

export function setMaskVersion(v: MaskVersion) {
  version = v;
  try {
    localStorage.setItem(KEY, String(v));
  } catch {
    /* storage unavailable: keep in memory */
  }
  listeners.forEach((l) => l());
}

// Whether the chooser overlay is open: opened each time Masking opens, and by
// the "Version N" button on the canvas; closed by picking a version.
let chooserOpen = false;
export function openMaskChooser(open = true) {
  chooserOpen = open;
  listeners.forEach((l) => l());
}
export function useMaskChooserOpen(): boolean {
  return useSyncExternalStore(
    (l) => {
      listeners.add(l);
      return () => listeners.delete(l);
    },
    () => chooserOpen,
    () => false,
  );
}

const subscribe = (l: () => void) => {
  listeners.add(l);
  return () => listeners.delete(l);
};

/** The version as picked (1–4): only for the chooser. */
export function useMaskVersionId(): MaskVersion {
  return useSyncExternalStore(subscribe, read, () => 1);
}

/** How masking behaves: 1, 2 or 3. Version 4 reports 1. */
export function useMaskVersion(): MaskVersion {
  return behaviour(useMaskVersionId());
}

/** Version 4's look (visual only; never use it to change behaviour). */
export function useMaskLook(): boolean {
  return useMaskVersionId() === 4;
}
