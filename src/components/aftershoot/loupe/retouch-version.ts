import { useSyncExternalStore } from "react";

// Which Retouch (Object Removal) design the prototype shows, picked from the
// chooser over the photo each time Retouch opens. Persisted so a reload keeps
// the same version.
//   1 — a drawn patch's bar has Cancel / Remove only.
//   2 — the drawn patch's bar also has Add ▾ / Subtract ▾ (the brush types), so
//       the patch can be refined before the first removal.
export type RetouchVersion = 1 | 2;

export const RETOUCH_VERSIONS: { id: RetouchVersion; label: string; hint: string }[] = [
  { id: 1, label: "Version 1", hint: "Cancel / Remove on a drawn patch" },
  { id: 2, label: "Version 2", hint: "Add / Subtract on a drawn patch before removing" },
];

const KEY = "rawux.retouchVersion.v1";
const listeners = new Set<() => void>();
const notify = () => listeners.forEach((l) => l());
const subscribe = (l: () => void) => {
  listeners.add(l);
  return () => listeners.delete(l);
};
let version: RetouchVersion | null = null;

const read = (): RetouchVersion => {
  if (version) return version;
  try {
    version = Number(localStorage.getItem(KEY)) === 2 ? 2 : 1;
  } catch {
    version = 1;
  }
  return version;
};

export function setRetouchVersion(v: RetouchVersion) {
  version = v;
  try {
    localStorage.setItem(KEY, String(v));
  } catch {
    /* storage unavailable: keep in memory */
  }
  notify();
}

export function useRetouchVersion(): RetouchVersion {
  return useSyncExternalStore(subscribe, read, () => 1);
}

// Whether the chooser is open: each time Retouch opens, and from the
// "Version N" button on the canvas; closed by picking a version.
let chooserOpen = false;
export function openRetouchChooser(open = true) {
  chooserOpen = open;
  notify();
}
export function useRetouchChooserOpen(): boolean {
  return useSyncExternalStore(subscribe, () => chooserOpen, () => false);
}
