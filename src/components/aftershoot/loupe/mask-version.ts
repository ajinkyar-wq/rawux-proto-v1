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
//   5 — Apple-style: masks live in a glass dock under the photo; click
//       anything in the photo to mask it (⇧ adds, ⌥ removes). The side panel
//       and its tools behave as 1.
//   6 — Version 4's layout (floating, named Masks list with thumbnails and
//       parts) with Version 5's way of working: click the photo to mask, Tab,
//       ⇧ / ⌥, Undo in the messages, its keys, a clean start.
export type MaskVersion = 1 | 2 | 3 | 4 | 5 | 6;

export const MASK_VERSIONS: { id: MaskVersion; label: string; hint: string }[] = [
  { id: 1, label: "Version 1", hint: "Floating masks list" },
  { id: 2, label: "Version 2", hint: "Masks in panel, tool controls on canvas" },
  { id: 3, label: "Version 3", hint: "Floating masks, tool controls in panel" },
  { id: 4, label: "Version 4", hint: "Version 1, new look: photo thumbnails, simpler parts" },
  { id: 5, label: "Version 5", hint: "Apple-style: click the photo to mask, masks in a glass dock" },
  { id: 6, label: "Version 6", hint: "Version 4's masks list, Version 5's click-the-photo speed" },
];

const KEY = "rawux.maskVersion.v1";
const listeners = new Set<() => void>();
let version: MaskVersion | null = null;

const read = (): MaskVersion => {
  if (version) return version;
  try {
    const v = Number(localStorage.getItem(KEY));
    version = v === 2 || v === 3 || v === 4 || v === 5 || v === 6 ? v : 1;
  } catch {
    version = 1;
  }
  return version;
};

/** How masking behaves: 1, 2 or 3 (Versions 4 and 5 behave as 1). */
const behaviour = (v: MaskVersion): MaskVersion => (v >= 4 ? 1 : v);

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

/** The version as picked (1–5): only for the chooser. */
export function useMaskVersionId(): MaskVersion {
  return useSyncExternalStore(subscribe, read, () => 1);
}

/** How masking behaves: 1, 2 or 3. Version 4 reports 1. */
export function useMaskVersion(): MaskVersion {
  return behaviour(useMaskVersionId());
}

/** Version 4's look (visual only; never use it to change behaviour).
 *  Version 5 shares it for the side panel. */
export function useMaskLook(): boolean {
  return useMaskVersionId() >= 4;
}

/** Version 5: the strip under the photo its dock sits in (px); the photo fits above it. */
export const DOCK_SPACE = 64;

/** Version 5: the glass dock and point-and-click on the photo. */
export function useMaskApple(): boolean {
  return useMaskVersionId() === 5;
}
export function getMaskApple(): boolean {
  return read() === 5;
}

/** Versions 5 and 6: click the photo to mask (Tab, ⇧ / ⌥), Undo in the
 *  messages, the masking keys, nothing selected on entry. */
export function useMaskPick(): boolean {
  const v = useMaskVersionId();
  return v === 5 || v === 6;
}
export function getMaskPick(): boolean {
  const v = read();
  return v === 5 || v === 6;
}

// The Masks list's own layout, like Lightroom's Masks panel: collapsed to its
// header while floating, or docked in the side panel above the sliders (and
// floated back out). Versions 1 and 3 only; Version 2 always has it docked.
// Persisted, so it stays how it was left.
type ListLayout = { docked: boolean; collapsed: boolean };
const LIST_KEY = "rawux.maskList.v1";
let listLayout: ListLayout | null = null;
const readList = (): ListLayout => {
  if (listLayout) return listLayout;
  try {
    const v = JSON.parse(localStorage.getItem(LIST_KEY) ?? "{}");
    listLayout = { docked: v.docked === true, collapsed: v.collapsed === true };
  } catch {
    listLayout = { docked: false, collapsed: false };
  }
  return listLayout;
};
const SERVER_LIST: ListLayout = { docked: false, collapsed: false };

export function setMaskListLayout(patch: Partial<ListLayout>) {
  listLayout = { ...readList(), ...patch };
  try {
    localStorage.setItem(LIST_KEY, JSON.stringify(listLayout));
  } catch {
    /* storage unavailable: keep in memory */
  }
  listeners.forEach((l) => l());
}

export function useMaskListLayout(): ListLayout {
  return useSyncExternalStore(
    (l) => {
      listeners.add(l);
      return () => listeners.delete(l);
    },
    readList,
    () => SERVER_LIST,
  );
}
