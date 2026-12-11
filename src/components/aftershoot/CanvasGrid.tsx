import { useContext, useEffect, useRef } from "react";
import { useTetherShots } from "./tether-shots";
import { Flag, GalleryVerticalEnd } from "lucide-react";
import { StarFour } from "@phosphor-icons/react";
import { dupOf, duplicateCount, imageOf, photoName } from "./duplicates";
import { CULL_IMAGES, photoUrl } from "./cull-data";
import { RatingChip } from "./RatingChip";
import { useAlbumHistoryContext } from "./history/album-history";
import { FittedCroppedPhoto } from "./loupe/CroppedPhoto";
import { cropOf } from "./loupe/crop-config";
import { editLookOf } from "./loupe/edit-preview";
import { PhotoContextMenu, PhotoMenuContext } from "./PhotoContextMenu";
import { tilesOf, usePhotoFilter } from "./photo-filters";
import type { Ratings } from "./use-ratings";

// Clickable image tile grid in the main canvas. Columns are driven by the
// bottom-bar zoom slider. Tiles come from the shared CULL_IMAGES dataset so the
// FilterBar and the side-panel Cull Filters filter the SAME images.
//
// Allowed to shrink (`min-h-0`) so a tall filmstrip below it doesn't push the
// bottom bar off-screen.

const MIN_COLS = 2;
const MAX_COLS = 5;

/** Map a 0-100 zoom percentage to a discrete column count.
 *  Slider far-left (0) = MAX_COLS smallest tiles (5).
 *  Slider far-right (100) = MIN_COLS biggest tiles (2). */
export function zoomToCols(zoom: number) {
  const span = MAX_COLS - MIN_COLS;
  const clamped = Math.max(0, Math.min(100, zoom));
  return MAX_COLS - Math.round((clamped / 100) * span);
}

/** Tile to scroll into view; `n` re-triggers. "start" (default) glides the
 *  tile to the top (Undo/Redo landing); "nearest" scrolls only as far as
 *  needed to show it (arrow-key navigation). */
export type GridScrollTarget = { id: number; n: number; block?: "start" | "nearest" };

export function CanvasGrid({
  selected,
  selection,
  onSelect,
  onOpenInLoupe,
  cols,
  ratings,
  scrollTarget,
  showDuplicates = false,
  activeId,
  onSelectPhoto,
  before = false,
}: {
  /** Before / After: true shows every tile as imported (crop kept). */
  before?: boolean;
  selected: number;
  /** Multi-selection (⌘-click toggles, ⇧-click selects a range). */
  selection?: Set<number>;
  onSelect: (i: number, mode: "single" | "toggle" | "range") => void;
  onOpenInLoupe?: (i: number) => void;
  cols: number;
  /** Shared rating state (override → cull rating → unrated). */
  ratings: Ratings;
  /** Scroll this tile into view (Undo/Redo landing in Grid). `n` re-triggers. */
  scrollTarget?: GridScrollTarget | null;
  /** Culling (after a cull): the duplicates marker on stacked photos. */
  showDuplicates?: boolean;
  /** The photo in view (a duplicate when one is picked). */
  activeId?: number;
  /** Unstacked Culling: a duplicate's tile was clicked. */
  onSelectPhoto?: (id: number, mode: "single" | "toggle" | "range") => void;
}) {
  const scrollerRef = useRef<HTMLDivElement>(null);
  // Double-clicking the album on Home lands its second click on a grid tile:
  // ignore double-clicks right after the grid appears so the album opens in
  // Grid, not Loupe.
  const shownAt = useRef(performance.now());
  useEffect(() => {
    if (!scrollTarget) return;
    const scroller = scrollerRef.current;
    const el = scroller?.querySelector<HTMLElement>(`[data-tile-id="${scrollTarget.id}"]`);
    if (!scroller || !el) return;
    if (scrollTarget.block === "nearest") {
      el.scrollIntoView({ block: "nearest" });
      return;
    }
    // Smooth-scroll so the user sees the grid travel to the affected images;
    // fall back to an instant jump if smooth scrolling didn't get there.
    el.scrollIntoView({ behavior: "smooth", block: "start" });
    const t = window.setTimeout(() => {
      const top = el.getBoundingClientRect().top - scroller.getBoundingClientRect().top;
      if (Math.abs(top) > 4) el.scrollIntoView({ block: "start" });
    }, 700);
    return () => window.clearTimeout(t);
  }, [scrollTarget]);
  const { ratingOf, setRating } = ratings;
  // Crops live in the album history (per image).
  const history = useAlbumHistoryContext();
  // The filter bar's filters (stack-aware in Culling).
  const filter = usePhotoFilter();
  // Unstacked (Edit & Retouch, or Culling without Cull Filters): every duplicate gets its own tile.
  const flat = filter.flat;
  const active = activeId ?? selected;
  const menu = useContext(PhotoMenuContext);
  const flagged = menu?.flagged;
  const highlighted = menu?.highlighted;
  // A tethered album shows its captures instead of the sample album.
  const tetherShots = useTetherShots();

  return (
    // Scroller fills the canvas; the grid inside only takes the height its
    // rows need (a filtered, short list must not stretch rows to fill).
    <div ref={scrollerRef} className="min-h-0 flex-1 overflow-auto bg-[#1a1a1a]">
      <div
        className="grid content-start"
        style={{ gridTemplateColumns: `repeat(${cols}, minmax(0, 1fr))` }}
      >
        {(tetherShots ? tetherShots.map((_, i) => i) : CULL_IMAGES.map((img) => img.id)).flatMap(
          (image0) =>
            tilesOf(image0, flat).map((id) => {
              const image = imageOf(id);
              const isPrimary = flat ? id === active : selected === id;
              // The multi-selection holds album images: in the flat grid it marks
              // each image's first tile.
              const isSelected = selection
                ? isPrimary ||
                  (selection.has(image) && dupOf(id) === 0 && image !== imageOf(active))
                : isPrimary;
              const rating = ratingOf(id);
              if (flat ? !filter.showPhoto(id) : !filter.showImage(image)) return null;
              const mode = (e: React.MouseEvent) =>
                e.shiftKey ? "range" : e.metaKey || e.ctrlKey ? "toggle" : "single";
              return (
                <PhotoContextMenu key={id} id={id} surface="grid">
                  <div
                    data-tile-id={id}
                    onClick={(e) =>
                      flat && onSelectPhoto ? onSelectPhoto(id, mode(e)) : onSelect(image, mode(e))
                    }
                    onDoubleClick={() => {
                      if (performance.now() - shownAt.current < 600) return;
                      if (flat) onSelectPhoto?.(id, "single");
                      onOpenInLoupe?.(image);
                    }}
                    className={`flex cursor-pointer flex-col gap-1.5 border-b border-r border-white/[0.06] bg-[#1a1a1a] p-2 text-left transition-colors hover:bg-white/[0.02] ${
                      isSelected
                        ? isPrimary
                          ? "bg-white/[0.05] ring-1 ring-inset ring-white/60"
                          : "bg-white/[0.04] ring-1 ring-inset ring-white/30"
                        : ""
                    }`}
                  >
                    {/* Filename, and (culling) the duplicates marker on the right. */}
                    <div className="flex min-h-[22px] items-center gap-2">
                      <span className="min-w-0 flex-1 truncate text-[11px] text-neutral-400">
                        {photoName(id)}
                      </span>
                      {showDuplicates && duplicateCount(image) > 1 && (
                        <span className="flex shrink-0 items-center gap-1 rounded-md bg-[#141414] px-1.5 py-0.5 text-[12px] leading-4 text-white">
                          <GalleryVerticalEnd className="h-3.5 w-3.5" strokeWidth={1.75} />
                          {duplicateCount(image)}
                        </span>
                      )}
                    </div>

                    {/* Photo: the tile keeps its 3:2 size; the cropped photo is
                  fitted inside it (portrait crops narrow, wide crops short). */}
                    <FittedCroppedPhoto
                      src={photoUrl(id, 480)}
                      crop={cropOf(history, id)}
                      look={before ? null : editLookOf(history, id)}
                      frameClassName="bg-[#2a2a2a]"
                      image={image}
                      photoId={id}
                      before={before}
                    />

                    {/* Status footer: highlight + rating chip (clickable stars) + flag */}
                    <div className="flex items-center justify-center gap-2 pt-0.5">
                      <StarFour
                        aria-label={highlighted?.has(id) ? "In Highlights" : undefined}
                        className={`h-3.5 w-3.5 shrink-0 ${highlighted?.has(id) ? "text-white" : "text-neutral-500"}`}
                        weight={highlighted?.has(id) ? "fill" : "regular"}
                      />
                      <RatingChip rating={rating} onRate={(v) => setRating(id, v)} />
                      <Flag
                        className={`h-3.5 w-3.5 shrink-0 ${flagged?.has(id) ? "text-white" : "text-neutral-500"}`}
                        fill={flagged?.has(id) ? "currentColor" : "none"}
                        strokeWidth={1.75}
                      />
                    </div>
                  </div>
                </PhotoContextMenu>
              );
            }),
        )}
      </div>
    </div>
  );
}
