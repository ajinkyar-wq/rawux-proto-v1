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
  { id: 2, label: "Version 2", hint: "Masks in panel, tool controls on canvas" },
  { id: 3, label: "Version 3", hint: "Floating masks, tool controls in panel" },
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

// The Masking panel's blocks — the Masks list, the tool settings band (Brush /
// Object / Feather & Edge) and the mask's slider sections (White Balance,
// Light, Presence) — sit in the side panel in an order you pick by dragging.
// The Masks list and tool settings can also float over the photo where they
// were dropped. Persisted.
export type MaskBlock = "masks" | "tools" | "wb" | "light" | "presence";
/** The slider sections: reordered in the panel, never floated. */
export const SLIDER_BLOCKS: MaskBlock[] = ["wb", "light", "presence"];
type Pos = { x: number; y: number };
type PanelLayout = {
  order: MaskBlock[];
  /** Floating blocks: their place in the canvas (px from its top-left); null = the default place. */
  float: Partial<Record<MaskBlock, Pos | null>>;
  /** Floating cards folded down to their header (the tab on their left edge). */
  collapsed?: Partial<Record<MaskBlock, boolean>>;
};
const PANEL_KEY = "rawux.maskPanel.v1";
const ALL_BLOCKS: MaskBlock[] = ["masks", "tools", "wb", "light", "presence"];
let panelLayout: PanelLayout | null = null;
const readPanel = (): PanelLayout => {
  if (panelLayout) return panelLayout;
  try {
    const raw = localStorage.getItem(PANEL_KEY);
    if (raw) {
      const v = JSON.parse(raw);
      // An earlier layout had one "settings" block: its three sections take its place.
      const order = (Array.isArray(v.order) ? v.order : [])
        .flatMap((b: string) => (b === "settings" ? SLIDER_BLOCKS : [b]))
        .filter((b: string) => ALL_BLOCKS.includes(b as MaskBlock)) as MaskBlock[];
      for (const b of ALL_BLOCKS) if (!order.includes(b)) order.push(b);
      const float = { ...(v.float && typeof v.float === "object" ? v.float : {}) };
      for (const k of Object.keys(float)) if (k !== "masks" && k !== "tools") delete float[k];
      panelLayout = {
        order,
        float,
        collapsed: v.collapsed && typeof v.collapsed === "object" ? v.collapsed : {},
      };
    } else {
      // First time: the Masks list floats (top right) unless it had been docked.
      panelLayout = { order: [...ALL_BLOCKS], float: readList().docked ? {} : { masks: null } };
    }
  } catch {
    panelLayout = { order: [...ALL_BLOCKS], float: { masks: null } };
  }
  return panelLayout;
};
const SERVER_PANEL: PanelLayout = { order: ALL_BLOCKS, float: { masks: null } };

function writePanel(next: PanelLayout) {
  panelLayout = next;
  try {
    localStorage.setItem(PANEL_KEY, JSON.stringify(next));
  } catch {
    /* storage unavailable: keep in memory */
  }
  listeners.forEach((l) => l());
}

/** Dock a block in the side panel, just before `before` (or after `after`; neither = last). */
export function dockMaskBlock(id: MaskBlock, at: { before?: MaskBlock | null; after?: MaskBlock | null }) {
  const cur = readPanel();
  const order = cur.order.filter((b) => b !== id);
  let i = order.length;
  if (at.before && order.includes(at.before)) i = order.indexOf(at.before);
  else if (at.after && order.includes(at.after)) i = order.indexOf(at.after) + 1;
  order.splice(i, 0, id);
  const float = { ...cur.float };
  delete float[id];
  writePanel({ ...cur, order, float });
}

/** Fold a floating block to its slim form (the tool card → the toolbar), or open it out. */
export function setMaskBlockCollapsed(id: MaskBlock, v: boolean) {
  const cur = readPanel();
  writePanel({ ...cur, collapsed: { ...cur.collapsed, [id]: v } });
}

/** Float a block over the photo at `pos` (px in the canvas). */
export function floatMaskBlock(id: MaskBlock, pos: Pos | null) {
  const cur = readPanel();
  writePanel({ ...cur, float: { ...cur.float, [id]: pos } });
}

export function useMaskPanelLayout(): PanelLayout {
  return useSyncExternalStore(
    (l) => {
      listeners.add(l);
      return () => listeners.delete(l);
    },
    readPanel,
    () => SERVER_PANEL,
  );
}

// The sliders' order inside each section (White Balance, Light, Presence),
// dragged by their grips. Labels; missing ones keep their default place.
type SliderOrder = Partial<Record<string, string[]>>;
const SLIDER_ORDER_KEY = "rawux.maskSliderOrder.v1";
let sliderOrder: SliderOrder | null = null;
const readSliderOrder = (): SliderOrder => {
  if (sliderOrder) return sliderOrder;
  try {
    const v = JSON.parse(localStorage.getItem(SLIDER_ORDER_KEY) ?? "{}");
    sliderOrder = v && typeof v === "object" ? v : {};
  } catch {
    sliderOrder = {};
  }
  return sliderOrder!;
};
const SERVER_SLIDER_ORDER: SliderOrder = {};

export function setMaskSliderOrder(section: string, labels: string[]) {
  sliderOrder = { ...readSliderOrder(), [section]: labels };
  try {
    localStorage.setItem(SLIDER_ORDER_KEY, JSON.stringify(sliderOrder));
  } catch {
    /* storage unavailable: keep in memory */
  }
  listeners.forEach((l) => l());
}

export function useMaskSliderOrder(): SliderOrder {
  return useSyncExternalStore(
    (l) => {
      listeners.add(l);
      return () => listeners.delete(l);
    },
    readSliderOrder,
    () => SERVER_SLIDER_ORDER,
  );
}
