import { createContext, useContext, type ReactNode } from "react";

/**
 * The drag grip of a block docked in the Masking side panel (DockBlock). The
 * block provides it; the block's header row (Section, the brush / Feather &
 * Edge headers, the docked Masks list) renders it with <DockGrip />, so it
 * always sits at the same place relative to the title (a pill above it for a
 * block that can be pulled out, six dots in the left gutter for reorder-only).
 * The header row must be `relative group/dockhead`.
 * Outside a docked block it renders nothing.
 */
export const DockGripContext = createContext<ReactNode>(null);

export function DockGrip() {
  return <>{useContext(DockGripContext)}</>;
}
