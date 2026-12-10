import { useSyncExternalStore } from "react";

// Which masking design the prototype shows, picked from the selector at the
// top of the Masking panel. Persisted so a reload keeps the same version.
//   1 — Masks list floats over the photo; brush / object controls in the panel.
//   2 — Masks list back in the side panel, no Add / Subtract there; the mask
//       gets its own Add / Subtract controls on the canvas.
//   3 — hybrid: Masks list floats over the photo (as 1), Add / Subtract on
//       the canvas (as 2), brush / object controls in the side panel (as 1).
export type MaskVersion = 1 | 2 | 3;

export const MASK_VERSIONS: { id: MaskVersion; label: string; hint: string }[] = [
  { id: 1, label: "Version 1", hint: "Floating masks list" },
  { id: 2, label: "Version 2", hint: "Masks in panel, Add / Subtract on the canvas" },
  { id: 3, label: "Version 3", hint: "Floating masks list, Add / Subtract on the canvas" },
];

const KEY = "rawux.maskVersion.v1";
const listeners = new Set<() => void>();
let version: MaskVersion | null = null;

const read = (): MaskVersion => {
  if (version) return version;
  try {
    const v = Number(localStorage.getItem(KEY));
    version = v === 2 || v === 3 ? v : 1;
  } catch {
    version = 1;
  }
  return version;
};

export function getMaskVersion(): MaskVersion {
  return read();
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

export function useMaskVersion(): MaskVersion {
  return useSyncExternalStore(
    (l) => {
      listeners.add(l);
      return () => listeners.delete(l);
    },
    read,
    () => 1,
  );
}
