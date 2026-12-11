import { BoundingBox, Lasso, PaintBrush, ScribbleLoop, type Icon } from "@phosphor-icons/react";
import { brushArmed, getUi, scanResultsOf, type MaskLike, type ToolKind } from "./mask-store";

// Object Removal's manual tools: one list for the Manual Patch row and the
// floating toolbar, so both show the same tools, names, icons and order, and
// light up the same one.

export type RemovalToolId = "brush" | "objBrush" | "objBox" | "lasso";

export const REMOVAL_TOOLS: {
  id: RemovalToolId;
  label: string;
  icon: Icon;
  kind: ToolKind;
  variant?: "box" | "brush";
}[] = [
  { id: "brush", label: "Brush", icon: PaintBrush, kind: "brush" },
  { id: "objBrush", label: "Object Brush", icon: ScribbleLoop, kind: "object", variant: "brush" },
  { id: "objBox", label: "Object Box", icon: BoundingBox, kind: "object", variant: "box" },
  { id: "lasso", label: "Lasso", icon: Lasso, kind: "lasso" },
];

/**
 * The tools the Manual Patch row offers as tiles. Object Brush isn't one of
 * them: it's going under Brush. It stays in REMOVAL_TOOLS, so the toolbar and
 * the Add / Subtract menus still reach it until that lands.
 */
export const PANEL_TOOLS = REMOVAL_TOOLS.filter((t) => t.id !== "objBrush");

export const removalTool = (id: RemovalToolId) => REMOVAL_TOOLS.find((t) => t.id === id)!;

/** The tool in hand (an object tool by its Box / Brush variant), or null. */
export function activeRemovalTool(): RemovalToolId | null {
  // Until the store has switched to Object Removal, what's in hand is Masking's.
  if (getUi().scope !== "removal") return null;
  const t = getUi().tool;
  if (t?.kind === "object") return t.variant === "brush" ? "objBrush" : "objBox";
  if (t?.kind === "lasso") return "lasso";
  if (brushArmed()) return "brush";
  return null;
}

/** The scan's ticked result types, previewed on the photo like a mask. */
export function scanPreviewOf(photo: string, picks: string[]): MaskLike | null {
  if (!picks.length) return null;
  const picked = (scanResultsOf(photo) ?? []).filter((o) => picks.includes(o.type));
  if (!picked.length) return null;
  return {
    components: picked.map((o, i) => ({
      id: `pick${i}`,
      kind: "object",
      label: o.label,
      mode: "add",
      invert: false,
      shape: { t: "blobs", blobs: [o.blob], feather: 0.004 },
    })),
  };
}
