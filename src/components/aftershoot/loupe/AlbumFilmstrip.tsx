import { memo, useCallback, useContext, useEffect, useMemo, useRef, useState } from "react";
import { CULL_IMAGES, photoUrl } from "../cull-data";
import { ratingColorHex } from "../rating";
import { useAlbumHistoryContext } from "../history/album-history";
import { cropAspect, effectiveCropOf, straightenOf, stripTileRatios, type CropRect } from "./crop-config";
import { editLookOf, type EditLook } from "./edit-preview";
import { CroppedPhoto } from "./CroppedPhoto";
import { PhotoContextMenu, PhotoMenuContext } from "../PhotoContextMenu";
import { GalleryVerticalEnd } from "lucide-react";
import { dupOf, duplicateCount, imageOf } from "../duplicates";
import { tilesOf, usePhotoFilter } from "../photo-filters";
import { useTetherShots } from "../tether-shots";
import { Palette } from "@phosphor-icons/react";
import { BandaidIcon, editStatusMap, statusIn } from "../edit-status";

// Horizontal filmstrip of all images in the album, Lightroom style: every
// thumbnail is the same height and as wide as its photo's (cropped) shape, so
// a square crop is narrow and a 16:9 crop is wide. Extreme crops are held
// between 1:2 and 4:1 (stripTileFit): a panorama letterboxes inside a 4:1
// tile, a sliver sits centred in a 1:2 one. Selected tile outlined
// white; clicking a tile switches the loupe to that image. Height is
// drag-resizable via the grab handle on its top edge (double-click resets).
// Top edge keeps generous breathing room; the bottom edge is tight so the
// pill sits close to the bottom (independent values, not a shared VPAD).
const TOP_PAD = 10;
const BOTTOM_PAD = 10; // room for the thin horizontal scrollbar
const DEFAULT_HEIGHT = 108;
// Floor: below this, portrait thumbnails get thinner than their rating pill
// and the strip stops reading as photos.
const MIN_HEIGHT = 80;
const MAX_HEIGHT = 260;

// The height survives remounts (Loupe ↔ Grid ↔ Survey, CULL ↔ ENHANCE) and is
// shared by the Loupe and Survey strips, so it stays where the user left it.
let savedHeight = DEFAULT_HEIGHT;

// Edit & Retouch: narrowest a tile gets, so the Edited and Retouched chips
// (20px each + gap + 4px insets) both fit with room to spare. A narrower photo
// (tall portrait crop) sits centred in the tile.
const MIN_STATUS_TILE_W = 56;

const ALBUM_TILE_COUNT = 232; // matches the "1 / 232" in the bottom bar

// Each tile's rating comes from the shared cull dataset (wrapped to fill the
// strip), so filmstrip pills match the grid's per-image ratings/colors.
function tileRating(i: number) {
  return CULL_IMAGES[i % CULL_IMAGES.length].rating;
}

// Memoized: the loupe re-renders on every resize (its fit % readout), and
// rebuilding ~600 tiles each time made dragging the strip stutter.
export const AlbumFilmstrip = memo(function AlbumFilmstrip({
  selectedIndex,
  onSelect,
  cullComplete = false,
  highlight,
  selection,
  showDuplicates = false,
  activeId,
  onSelectPhoto,
  showEditStatus = false,
  allRetouched = false,
}: {
  /** Edit & Retouch: Edited / Retouched icons on each thumbnail. */
  showEditStatus?: boolean;
  /** AI Retouching has run: every photo counts as retouched. */
  allRetouched?: boolean;
  selectedIndex: number;
  /** `id`: the clicked tile's photo (a duplicate's own id when unstacked). */
  onSelect: (i: number, e?: React.MouseEvent, id?: number) => void;
  // Ratings (pill colors) only appear after AI cull; before that they're grey.
  cullComplete?: boolean;
  // Survey: images currently in the comparison set get a soft outline.
  highlight?: number[];
  // Loupe: multi-selected images (⌘/⇧-click) get the same white outline;
  // unstacked, it holds photo ids (one per duplicate tile).
  selection?: Set<number>;
  /** Culling only: the duplicates marker on stacked photos. */
  showDuplicates?: boolean;
  /** The photo in view (a duplicate when one is picked). */
  activeId?: number;
  /** Unstacked Culling: a duplicate's tile was clicked. */
  onSelectPhoto?: (id: number) => void;
}) {
  const inSet = highlight ? new Set(highlight) : null;
  // The filter bar's filters (stack-aware in Culling).
  const filter = usePhotoFilter();
  // Unstacked (Edit & Retouch, or Culling without Cull Filters): every duplicate gets its own tile.
  const flat = filter.flat;
  const active = activeId ?? selectedIndex;
  // Pills use the photo's live rating (manual ratings, stack picks), the same
  // one the grid, bottom bar and filters use.
  const ratingOf = useContext(PhotoMenuContext)?.ratingOf ?? tileRating;
  // A tethered album shows its captures instead of the sample album.
  const tetherShots = useTetherShots();
  const rootRef = useRef<HTMLDivElement>(null);
  const scrollerRef = useRef<HTMLDivElement>(null);
  const selectedRef = useRef<HTMLButtonElement>(null);
  const [stripHeight, setStripHeightState] = useState(() => Math.max(MIN_HEIGHT, savedHeight));
  const setStripHeight = (h: number) => {
    savedHeight = h;
    setStripHeightState(h);
  };
  const [resizing, setResizing] = useState(false);

  // Each tile = image + a status pill below it. Reserve room for the pill
  // (PILL_H) and the gap between them so nothing clips as the strip resizes.
  // image→pill gap, kept tight (matches BOTTOM_PAD so the pill region is even).
  // No pill before cull (nothing to show), so tiles get the full height.
  const PILL_H = cullComplete ? 4 : 0;
  const PILL_GAP = cullComplete ? 4 : 0;
  // The image keeps a ~16:10 ratio and scales with the strip height as it's dragged.
  const tileHeightFor = (h: number) => h - TOP_PAD - BOTTOM_PAD - PILL_H - PILL_GAP;
  const tileHeight = tileHeightFor(stripHeight);
  // Crops live in the album history (per image, revert on Undo).
  const history = useAlbumHistoryContext();
  // Edited / Retouched chips: every photo's status in one pass, only when edits change.
  const statusMap = useMemo(
    () => (showEditStatus ? editStatusMap(history?.values) : null),
    [showEditStatus, history?.values],
  );
  // One stable click handler for every tile, so tiles can skip re-rendering.
  const clickRef = useRef<(id: number, i: number, e: React.MouseEvent) => void>(() => undefined);
  clickRef.current = (id, i, e) =>
    flat && onSelectPhoto && !(e.metaKey || e.ctrlKey || e.shiftKey) ? onSelectPhoto(id) : onSelect(i, e, id);
  const onTileClick = useCallback((id: number, i: number, e: React.MouseEvent) => clickRef.current(id, i, e), []);

  // Keep the current image centred in the strip: smoothly when it changes,
  // instantly on first show and whenever the strip resizes (panel opens,
  // strip height drag, window resize).
  const centerSelected = (behavior: ScrollBehavior) => {
    const scroller = scrollerRef.current;
    const tile = selectedRef.current;
    if (!scroller || !tile) return;
    const s = scroller.getBoundingClientRect();
    const t = tile.getBoundingClientRect();
    const left = scroller.scrollLeft + (t.left - s.left) + t.width / 2 - scroller.clientWidth / 2;
    scroller.scrollTo({ left: Math.max(0, left), behavior });
  };
  const firstCenter = useRef(true);
  useEffect(() => {
    centerSelected(firstCenter.current ? "auto" : "smooth");
    firstCenter.current = false;
  }, [selectedIndex, active, flat]);
  useEffect(() => {
    const scroller = scrollerRef.current;
    if (!scroller) return;
    const ro = new ResizeObserver(() => centerSelected("auto"));
    ro.observe(scroller);
    return () => ro.disconnect();
  }, []);
  useEffect(() => {
    centerSelected("auto");
    // Re-centre when the strip height or any crop (tile widths) changes.
  }, [tileHeight, history?.cursor]);

  // Drag the top edge to grow the strip upward / shrink it downward. While
  // dragging, the height goes straight onto the DOM (strip height + the
  // tiles' --film-tile-h) so no React render runs per pointer move; the state
  // catches up once, on release.
  function startResize(e: React.PointerEvent) {
    e.preventDefault();
    const startY = e.clientY;
    const startHeight = stripHeight;
    let latest = startHeight;
    let frame = 0;
    setResizing(true);
    // Keep the resize cursor everywhere while dragging, not just on the handle.
    const prevCursor = document.body.style.cursor;
    document.body.style.cursor = "ns-resize";

    const apply = () => {
      frame = 0;
      const root = rootRef.current;
      const scroller = scrollerRef.current;
      if (!root || !scroller) return;
      root.style.height = `${latest}px`;
      scroller.style.setProperty("--film-tile-h", `${tileHeightFor(latest)}px`);
      centerSelected("auto");
    };
    function onMove(ev: PointerEvent) {
      // Dragging up (smaller clientY) makes the strip taller.
      latest = Math.min(MAX_HEIGHT, Math.max(MIN_HEIGHT, startHeight + (startY - ev.clientY)));
      // At most once per frame, however fast the pointer reports.
      if (!frame) frame = requestAnimationFrame(apply);
    }
    function onUp() {
      if (frame) cancelAnimationFrame(frame);
      apply();
      setStripHeight(latest);
      setResizing(false);
      document.body.style.cursor = prevCursor;
      window.removeEventListener("pointermove", onMove);
      window.removeEventListener("pointerup", onUp);
    }
    window.addEventListener("pointermove", onMove);
    window.addEventListener("pointerup", onUp);
  }

  return (
    <div
      ref={rootRef}
      className="relative shrink-0 border-t border-white/[0.05] bg-[#1c1c1c]"
      style={{ height: stripHeight }}
    >
      {/* Resize handle on the top edge: the edge line lights up on hover and
          a grab pill sits in the middle. Double-click resets the height. */}
      <div
        onPointerDown={startResize}
        onDoubleClick={() => setStripHeight(DEFAULT_HEIGHT)}
        title="Drag to resize filmstrip · double-click to reset"
        className="group absolute inset-x-0 -top-[5px] z-[5] flex h-[10px] cursor-ns-resize items-center justify-center"
      >
        <div
          className={`absolute inset-x-0 top-1/2 h-px -translate-y-1/2 transition-colors ${
            resizing ? "bg-white/40" : "bg-transparent group-hover:bg-white/25"
          }`}
        />
        <div
          className={`relative h-[4px] w-8 rounded-full transition-colors ${
            resizing ? "bg-white/70" : "bg-white/20 group-hover:bg-white/50"
          }`}
        />
      </div>

      <div
        ref={scrollerRef}
        className="flex h-full items-start justify-start gap-1.5 overflow-x-auto overflow-y-hidden px-2 [scrollbar-color:rgba(255,255,255,0.25)_transparent] [scrollbar-width:thin] [&::-webkit-scrollbar-thumb]:rounded-full [&::-webkit-scrollbar-thumb]:bg-white/25 [&::-webkit-scrollbar]:h-1"
        // Tiles size off this variable (see FilmTile), so resizing the strip
        // re-renders none of the ~600 tiles: only this one style changes.
        style={{ paddingTop: TOP_PAD, paddingBottom: BOTTOM_PAD, ["--film-tile-h" as string]: `${tileHeight}px` }}
      >
        {Array.from({ length: tetherShots?.length ?? ALBUM_TILE_COUNT }).flatMap((_, image) =>
          tilesOf(image, flat).map((id) => {
            if (flat ? !filter.showPhoto(id) : !filter.showImage(image)) return null;
            const i = image;
            // The applied crop: constrained to the straightened photo, as in the loupe.
            const crop = effectiveCropOf(history, id);
            const rotation = straightenOf(history, id);
            const fit = stripTileRatios(cropAspect(crop, i));
            const minWidth = showEditStatus ? MIN_STATUS_TILE_W : 0;
            const width = Math.max(tileHeight * fit.box, minWidth);
            const current = flat ? id === active : i === selectedIndex;
            // Stacked, the multi-selection holds album images; unstacked, photo ids.
            const picked = flat
              ? !!selection?.has(id) && id !== active
              : !!selection?.has(i) && dupOf(id) === 0 && i !== imageOf(active);
            const look = editLookOf(history, id);
            const status = statusMap ? statusIn(statusMap, id) : null;
            const dups = showDuplicates && cullComplete && duplicateCount(i) > 1 && width >= 44 ? duplicateCount(i) : 0;
            return (
              <FilmTile
                key={id}
                id={id}
                image={i}
                box={fit.box}
                photoW={fit.photoW}
                photoH={fit.photoH}
                minWidth={minWidth}
                crop={crop}
                rotation={rotation}
                cropKey={`${crop.x},${crop.y},${crop.w},${crop.h},${crop.o ? `${crop.o.q}${+crop.o.fh}${+crop.o.fv}` : ""}`}
                look={look}
                lookKey={look ? look.filter + JSON.stringify(look.washes) : ""}
                outline={current || picked ? "on" : inSet?.has(i) ? "set" : "off"}
                dups={dups}
                edited={!!status?.edited}
                retouched={!!status && (status.retouched || allRetouched)}
                pill={cullComplete ? ratingColorHex(ratingOf(id)) : null}
                tileRef={current ? selectedRef : undefined}
                onTileClick={onTileClick}
              />
            );
          }),
        )}
      </div>
    </div>
  );
});

type FilmTileProps = {
  id: number;
  image: number;
  /**
   * Tile width and the photo's size inside it, as multiples of the tile
   * height (the strip's --film-tile-h). Ratios, not pixels, so dragging the
   * strip taller changes no props and no tile re-renders.
   */
  box: number;
  photoW: number;
  photoH: number;
  /** Narrowest the tile gets (px), for the Edit & Retouch chips; 0 = none. */
  minWidth: number;
  crop: CropRect;
  /** Straightening (degrees). */
  rotation: number;
  cropKey: string;
  look: EditLook | null;
  lookKey: string;
  outline: "on" | "set" | "off";
  dups: number;
  edited: boolean;
  retouched: boolean;
  pill: string | null;
  tileRef?: React.Ref<HTMLButtonElement>;
  onTileClick: (id: number, i: number, e: React.MouseEvent) => void;
};

// One filmstrip thumbnail. Memoized on plain values: a slider drag re-renders
// only the tile whose look changed, not all ~600 tiles.
const FilmTile = memo(
  function FilmTile({ id, image, box, photoW, photoH, minWidth, crop, rotation, look, outline, dups, edited, retouched, pill, tileRef, onTileClick }: FilmTileProps) {
    const width = `max(calc(var(--film-tile-h) * ${box}), ${minWidth}px)`;
    return (
      <PhotoContextMenu id={id} surface="film">
        <button
          ref={tileRef}
          onClick={(e) => onTileClick(id, image, e)}
          style={{ width }}
          className="flex shrink-0 flex-col items-center gap-1"
        >
          {/* Thumbnail: only the cropped area of the photo, at its shape. */}
          <div
            style={{ height: "var(--film-tile-h)", width }}
            className={`relative flex items-center justify-center overflow-hidden rounded-[3px] bg-[#242424] ${
              outline === "on"
                ? "outline outline-[1.5px] outline-white"
                : outline === "set"
                  ? "outline outline-[1.5px] -outline-offset-1 outline-white/50"
                  : "outline outline-1 -outline-offset-1 outline-[#303030]"
            }`}
          >
            <CroppedPhoto
              src={photoUrl(image, 240)}
              crop={crop}
              rotation={rotation}
              removals
              look={look}
              image={image}
              photoId={id}
              className="shrink-0"
              // Its size is fixed, so off-screen tiles skip laying out / painting
              // their photo: resizing the strip lays out only the tiles in view,
              // not all ~600. (On the photo, not the tile, so the selected
              // tile's outline isn't clipped by the paint containment.)
              style={{
                width: `calc(var(--film-tile-h) * ${photoW})`,
                height: `calc(var(--film-tile-h) * ${photoH})`,
                contentVisibility: "auto",
              }}
            />
            {/* Duplicates marker (culling only): the set's size, once cull has grouped them. */}
            {dups > 0 && (
              <span className="pointer-events-none absolute right-1 top-1 flex items-center gap-0.5 rounded bg-[#1c1c1c]/85 px-1 py-px text-[10px] font-medium leading-[14px] text-white">
                <GalleryVerticalEnd className="h-2.5 w-2.5" strokeWidth={2} />
                {dups}
              </span>
            )}
            {/* Edit & Retouch: the grid's Edited (palette) / Retouched (bandaid)
                chips, top-left, sized for the filmstrip. */}
            {(edited || retouched) && (
              <span className="pointer-events-none absolute left-1 top-1 flex items-center gap-0.5">
                {edited && (
                  <span
                    title="Edited"
                    className="flex h-5 w-5 items-center justify-center rounded border-[0.5px] border-[#474747] bg-[var(--ui-surface-transparent--overlay0)] text-[#e2e2e2] backdrop-blur-[2px]"
                  >
                    <Palette size={14} />
                  </span>
                )}
                {retouched && (
                  <span
                    title="Retouched"
                    className="flex h-5 w-5 items-center justify-center rounded border-[0.5px] border-[#474747] bg-[var(--ui-surface-transparent--overlay0)] text-[#e2e2e2] backdrop-blur-[2px]"
                  >
                    <BandaidIcon className="h-3.5 w-3.5" />
                  </span>
                )}
              </span>
            )}
          </div>
          {/* Status pill below the image — the image's rating color once
              cull has run, grey/unrated before that. */}
          {pill && (
            <span
              className="h-1 rounded-full"
              style={{
                backgroundColor: pill,
                // Never wider than its thumbnail, so pills don't run together.
                width: `min(28px, calc(${width} - 8px))`,
              }}
            />
          )}
        </button>
      </PhotoContextMenu>
    );
  },
  (a, b) =>
    a.id === b.id &&
    a.image === b.image &&
    a.box === b.box &&
    a.photoW === b.photoW &&
    a.photoH === b.photoH &&
    a.minWidth === b.minWidth &&
    a.cropKey === b.cropKey &&
    a.rotation === b.rotation &&
    a.lookKey === b.lookKey &&
    a.outline === b.outline &&
    a.dups === b.dups &&
    a.edited === b.edited &&
    a.retouched === b.retouched &&
    a.pill === b.pill &&
    a.tileRef === b.tileRef &&
    a.onTileClick === b.onTileClick,
);
