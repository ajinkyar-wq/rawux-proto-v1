import type { PointerEvent as ReactPointerEvent } from "react";
import {
  boundsOf,
  cancelArea,
  DRAFT_ID,
  draftActions,
  draftLayer,
  maskUrl,
  removalPending,
  removalsOf,
  removeArea,
  removeDraft,
  scanResultsOf,
  useMaskStore,
  type MaskLike,
} from "./mask-store";
import { maskImageStyle } from "./MaskLayer";

// Object Removal's own pieces on the photo, drawn by MaskLayer (the canvas
// both rails share for drawing): what's been removed, the Clear / Remove bar
// under a drawn area, and the scan's preview. Change them here for Object
// Removal only.

/** What's been removed: filled from its surroundings (mocked with a heavy blur of the photo inside the area). */
export function RemovedFills({
  photo,
  src,
  aspect,
  width,
  baseFilter,
}: {
  photo: string;
  src: string;
  aspect: number;
  /** The photo box's width in px (sets the blur). */
  width: number;
  baseFilter?: string;
}) {
  return (
    <>
      {removalsOf(photo).map((r) =>
        r.hidden || !r.done?.length ? null : (
          <div
            key={`rm-${r.id}`}
            aria-hidden
            className="pointer-events-none absolute inset-0 overflow-hidden"
            style={maskImageStyle(maskUrl({ components: r.done }, aspect))}
          >
            <img
              src={src}
              alt=""
              draggable={false}
              className="absolute inset-0 h-full w-full max-w-none object-cover"
              style={{
                filter: `${baseFilter ?? ""} blur(${Math.max(8, (width || 1000) * 0.025)}px)`.trim(),
                transform: "scale(1.04)",
              }}
            />
          </div>
        ),
      )}
    </>
  );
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

/**
 * A drawn removal waiting: a bar under it. The draft: Clear / Remove. A removed
 * area that was changed: Cancel / Remove.
 */
export function RemovalActionBar({
  photo,
  k,
  onPointerDown,
  onPointerMove,
}: {
  photo: string;
  /** On-screen px per layer px: keeps the bar's gap the same at any zoom. */
  k: number;
  onPointerDown: (e: ReactPointerEvent) => void;
  onPointerMove: (e: ReactPointerEvent) => void;
}) {
  const { ui } = useMaskStore();
  const isDraft = ui.selMask === DRAFT_ID;
  const r = isDraft ? draftLayer() : removalsOf(photo).find((x) => x.id === ui.selMask);
  const b = r && removalPending(r) ? boundsOf(r) : null;
  if (!r || !b) return null;
  return (
    <div
      data-loupe-ui="brush"
      className="absolute flex items-center gap-1 rounded-[8px] bg-black/70 p-1 backdrop-blur-sm"
      style={{
        left: `${Math.max(8, Math.min(92, ((b[0] + b[2]) / 2) * 100))}%`,
        top: `${Math.min(94, b[3] * 100)}%`,
        marginTop: 10 / k,
        transform: "translateX(-50%) scale(calc(1 / var(--k, 1)))",
        transformOrigin: "top center",
        zIndex: 5,
      }}
      onPointerDown={onPointerDown}
      onPointerMove={onPointerMove}
    >
      <button
        type="button"
        onClick={() => (isDraft ? draftActions.clear() : cancelArea(r.id))}
        className="rounded-[5px] px-2.5 py-1 text-[12px] text-[#ababab] transition-colors hover:bg-white/10 hover:text-white"
      >
        {isDraft ? "Clear" : "Cancel"}
      </button>
      <button
        type="button"
        onClick={() => (isDraft ? removeDraft() : removeArea(r.id))}
        className="rounded-[5px] bg-blue-500/80 px-2.5 py-1 text-[12px] font-medium text-white transition-colors hover:bg-blue-500"
      >
        Remove
      </button>
    </div>
  );
}
