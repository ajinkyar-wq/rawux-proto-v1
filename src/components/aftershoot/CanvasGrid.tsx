import { useContext, useEffect, useRef, useState } from "react";
import { CaretDownIcon, DotsSixIcon } from "@phosphor-icons/react";
import { useTetherShots } from "./tether-shots";
import { Flag, GalleryVerticalEnd } from "lucide-react";
import { Palette, StarFour } from "@phosphor-icons/react";
import { dupOf, duplicateCount, imageOf, photoName } from "./duplicates";
import { CULL_IMAGES, photoUrl } from "./cull-data";
import { RatingChip } from "./RatingChip";
import { useAlbumHistoryContext } from "./history/album-history";
import { FittedCroppedPhoto } from "./loupe/CroppedPhoto";
import { cropOf } from "./loupe/crop-config";
import { toolOfKey } from "./history/edit-state";
import type { AlbumHistory, Tool } from "./history/album-history";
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
const RETOUCH_TOOLS: Tool[] = ["retouch", "background", "patch"];

/** Edit & Retouch grid: whether a photo has edits (Edit / Crop / Mask) and retouching (Retouch / Background / Object Removal) stored. */
function editStatusOf(history: AlbumHistory | null, id: number) {
  let edited = false;
  let retouched = false;
  for (const key of history?.imageKeys(id) ?? []) {
    const tool = toolOfKey(key);
    if (!tool) continue;
    if (RETOUCH_TOOLS.includes(tool)) retouched = true;
    else edited = true;
  }
  return { edited, retouched };
}

/** Bandaid (Figma "Bandaid-Custom"): a single plaster, unlike Phosphor's crossed pair. */
function BandaidIcon({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 16 16" fill="currentColor" aria-hidden className={className}>
      <path d="Bandaid-Custom" />
      <path d="Vector" />
      <path d="M8.83325 8.00651V8C8.83325 7.72386 9.05711 7.5 9.33325 7.5C9.60939 7.5 9.83325 7.72386 9.83325 8V8.00651C9.83325 8.28265 9.60939 8.50651 9.33325 8.50651C9.05711 8.50651 8.83325 8.28265 8.83325 8.00651Z" />
      <path d="M6.16675 8.00651V8C6.16675 7.72386 6.39061 7.5 6.66675 7.5C6.94289 7.5 7.16675 7.72386 7.16675 8V8.00651C7.16675 8.28265 6.94289 8.50651 6.66675 8.50651C6.39061 8.50651 6.16675 8.28265 6.16675 8.00651Z" />
      <path d="M7.5 6.67314V6.66663C7.5 6.39048 7.72386 6.16663 8 6.16663C8.27614 6.16663 8.5 6.39048 8.5 6.66663V6.67314C8.5 6.94928 8.27614 7.17314 8 7.17314C7.72386 7.17314 7.5 6.94928 7.5 6.67314Z" />
      <path d="M7.5 9.33988V9.33337C7.5 9.05723 7.72386 8.83337 8 8.83337C8.27614 8.83337 8.5 9.05723 8.5 9.33337V9.33988C8.5 9.61603 8.27614 9.83988 8 9.83988C7.72386 9.83988 7.5 9.61603 7.5 9.33988Z" />
      <path d="M13.4668 5.33305C13.4667 4.59075 13.1713 3.87884 12.6465 3.35388C12.1214 2.82881 11.4086 2.53357 10.666 2.53357C9.92358 2.53366 9.21184 2.82889 8.68685 3.35388L3.35352 8.68722C2.82853 9.2122 2.5333 9.92395 2.5332 10.6664C2.5332 11.4089 2.82845 12.1218 3.35352 12.6469C3.87847 13.1717 4.59039 13.4671 5.33268 13.4672C6.07524 13.4672 6.78808 13.1719 7.31315 12.6469L12.6465 7.31352C13.1716 6.78845 13.4668 6.07561 13.4668 5.33305ZM14.4668 5.33305C14.4668 6.34083 14.0661 7.30794 13.3535 8.02055L8.02018 13.3539C7.30758 14.0665 6.34046 14.4672 5.33268 14.4672C4.32517 14.4671 3.35898 14.0662 2.64648 13.3539C1.93388 12.6413 1.5332 11.6742 1.5332 10.6664C1.5333 9.65873 1.93396 8.69271 2.64648 7.98018L7.97982 2.64685C8.69234 1.93433 9.65836 1.53366 10.666 1.53357C11.6738 1.53357 12.6409 1.93424 13.3535 2.64685C14.0659 3.35935 14.4667 4.32554 14.4668 5.33305Z" />
    </svg>
  );
}

/** Status tag in a tile's header (Figma "Edited" / "Retouched"). */
function StatusTag({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <span
      title={label}
      aria-label={label}
      className="flex h-6 min-w-6 shrink-0 items-center justify-center rounded border-[0.5px] border-[#474747] bg-[var(--ui-surface-transparent--overlay0)] p-1 text-[#e2e2e2] backdrop-blur-[2px]"
    >
      {children}
    </span>
  );
}

export type GridScrollTarget = { id: number; n: number; block?: "start" | "nearest" };

/** One card in the grouped (list) layout: an AI section or a user segment. */
export type GridGroup = {
  id: string;
  title: React.ReactNode;
  /** Album image index → in this group. */
  has: (image: number) => boolean;
  /** After the title: what's been run on it with its own settings. */
  tags?: React.ReactNode;
  /** Right of the count: the group's ⋯ menu. */
  actions?: React.ReactNode;
  /** Replaces the count while the group is still being worked out. */
  status?: React.ReactNode;
  /** Show the card even when no photo in it passes the filters (user segments). */
  keepWhenEmpty?: boolean;
  /** Shown inside an empty card. */
  emptyHint?: string;
  /** Can be dragged to a new place (segments; not Unassigned). */
  draggable?: boolean;
};

export type GroupDropPlace = "before" | "after";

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
  showEditStatus = false,
  allRetouched = false,
  groups,
  groupsFooter,
  onReorderGroups,
}: {
  /** List view: a draggable card was dropped before / after another. */
  onReorderGroups?: (dragId: string, targetId: string, place: GroupDropPlace) => void;
  /** List view: tiles in collapsible cards, the Ingest flow's grouped layout. */
  groups?: GridGroup[];
  /** Under the last card (Add Segment). */
  groupsFooter?: React.ReactNode;
  /** Edit & Retouch: the Edited / Retouched tags in each tile's header. */
  showEditStatus?: boolean;
  /** AI Retouching has run: every photo counts as retouched. */
  allRetouched?: boolean;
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

  const [collapsed, setCollapsed] = useState<Record<string, boolean>>({});
  // List view reordering: the card being dragged, and where it would land.
  const [dragId, setDragId] = useState<string | null>(null);
  const [dropAt, setDropAt] = useState<{ id: string; place: GroupDropPlace } | null>(null);
  // A keyboard move re-orders the cards; keep focus on the moved card's handle.
  const refocusHandle = useRef<string | null>(null);
  useEffect(() => {
    const id = refocusHandle.current;
    if (!id) return;
    refocusHandle.current = null;
    const el = scrollerRef.current?.querySelector<HTMLElement>(
      `[data-group-handle="${CSS.escape(id)}"]`,
    );
    el?.focus();
    el?.scrollIntoView({ block: "nearest" });
  });

  // Every tile that passes the filters, in album order.
  const visibleIds = (
    tetherShots ? tetherShots.map((_, i) => i) : CULL_IMAGES.map((img) => img.id)
  ).flatMap((image0) =>
    tilesOf(image0, flat).filter((id) =>
      flat ? filter.showPhoto(id) : filter.showImage(imageOf(id)),
    ),
  );

  const renderTile = (id: number) => {
    const image = imageOf(id);
    const isPrimary = flat ? id === active : selected === id;
    // The multi-selection holds album images: in the flat grid it marks
    // each image's first tile.
    const isSelected = selection
      ? isPrimary || (selection.has(image) && dupOf(id) === 0 && image !== imageOf(active))
      : isPrimary;
    const rating = ratingOf(id);
    const status = showEditStatus ? editStatusOf(history, id) : null;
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
          {/* Filename, and on the right (Edit & Retouch) the Edited /
                        Retouched tags or (culling) the duplicates marker. */}
          <div className="flex min-h-6 items-center gap-2">
            <span className="min-w-0 flex-1 truncate text-[11px] text-neutral-400">
              {photoName(id)}
            </span>
            {showDuplicates && duplicateCount(image) > 1 && (
              <span className="flex shrink-0 items-center gap-1 rounded-md bg-[#141414] px-1.5 py-0.5 text-[12px] leading-4 text-white">
                <GalleryVerticalEnd className="h-3.5 w-3.5" strokeWidth={1.75} />
                {duplicateCount(image)}
              </span>
            )}
            {status && (status.edited || status.retouched || allRetouched) && (
              <div className="flex shrink-0 items-center gap-0.5">
                {status.edited && (
                  <StatusTag label="Edited">
                    <Palette size={16} />
                  </StatusTag>
                )}
                {(status.retouched || allRetouched) && (
                  <StatusTag label="Retouched">
                    <BandaidIcon className="h-4 w-4" />
                  </StatusTag>
                )}
              </div>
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
  };

  const cols_ = { gridTemplateColumns: `repeat(${cols}, minmax(0, 1fr))` };

  if (groups) {
    // Draggable cards actually on screen, in order (arrow keys move between these).
    const shownDraggable = groups
      .filter((g) => g.draggable)
      .filter((g) => g.keepWhenEmpty || g.status || visibleIds.some((id) => g.has(imageOf(id))))
      .map((g) => g.id);
    const endDrag = () => {
      setDragId(null);
      setDropAt(null);
    };
    return (
      <div ref={scrollerRef} className="min-h-0 flex-1 overflow-auto bg-[#111]">
        <div className="flex flex-col gap-2 p-2">
          {groups.map((g) => {
            const ids = visibleIds.filter((id) => g.has(imageOf(id)));
            if (!ids.length && !g.keepWhenEmpty && !g.status) return null;
            const isCollapsed = !!collapsed[g.id];
            const canDrop = !!dragId && !!g.draggable && dragId !== g.id;
            const dropHere = dropAt?.id === g.id ? dropAt.place : null;
            const pos = shownDraggable.indexOf(g.id);
            return (
              <div
                key={g.id}
                className="relative"
                onDragOver={(e) => {
                  if (!canDrop) return;
                  e.preventDefault();
                  e.dataTransfer.dropEffect = "move";
                  const r = e.currentTarget.getBoundingClientRect();
                  // Tall cards: decide on the header band, not the card's middle.
                  const mid = r.top + Math.min(r.height / 2, 60);
                  const place: GroupDropPlace = e.clientY < mid ? "before" : "after";
                  if (dropAt?.id !== g.id || dropAt.place !== place) setDropAt({ id: g.id, place });
                }}
                onDrop={(e) => {
                  if (!canDrop || !dropHere) return;
                  e.preventDefault();
                  onReorderGroups?.(dragId!, g.id, dropHere);
                  endDrag();
                }}
              >
                {dropHere && (
                  <span
                    aria-hidden
                    className={`pointer-events-none absolute inset-x-1 z-10 h-0.5 rounded-full bg-[var(--ui-type-accent)] ${
                      dropHere === "before" ? "-top-[5px]" : "-bottom-[5px]"
                    }`}
                  />
                )}
                <section
                  className={`overflow-hidden rounded-[var(--ui-rounded-lg)] border border-[var(--ui-edge-6)] bg-[var(--ui-surface-1)] transition-opacity duration-150 ${
                    dragId === g.id ? "opacity-40" : ""
                  }`}
                >
                  <header className="group/seg relative flex h-[34px] items-center gap-2 bg-[var(--ui-surface-2)] pl-3 pr-2">
                    {g.draggable && onReorderGroups && (
                      // Drag handle: shows on hover (or keyboard focus), centred in the header.
                      // Arrow up / down move the card with the keyboard.
                      <button
                        type="button"
                        draggable
                        aria-label={`Reorder ${typeof g.title === "string" ? g.title : "segment"}. Drag, or use the up and down arrow keys.`}
                        title="Drag to reorder"
                        onDragStart={(e) => {
                          e.dataTransfer.effectAllowed = "move";
                          e.dataTransfer.setData("text/plain", g.id);
                          const header = e.currentTarget.parentElement;
                          if (header)
                            e.dataTransfer.setDragImage(header, header.offsetWidth / 2, 17);
                          // After the drag image is taken, so it isn't drawn dimmed.
                          requestAnimationFrame(() => setDragId(g.id));
                        }}
                        onDragEnd={endDrag}
                        onKeyDown={(e) => {
                          const to =
                            e.key === "ArrowUp"
                              ? shownDraggable[pos - 1]
                              : e.key === "ArrowDown"
                                ? shownDraggable[pos + 1]
                                : undefined;
                          if (!to) return;
                          e.preventDefault();
                          e.stopPropagation();
                          onReorderGroups(g.id, to, e.key === "ArrowUp" ? "before" : "after");
                          refocusHandle.current = g.id;
                        }}
                        data-group-handle={g.id}
                        className={`absolute left-1/2 top-1/2 z-[1] flex h-5 w-8 -translate-x-1/2 -translate-y-1/2 cursor-grab items-center justify-center rounded-[var(--ui-rounded-sm)] text-[var(--ui-type-3)] opacity-0 transition-[opacity,background-color,color] duration-150 hover:bg-[var(--ui-surface-clear--default--hover)] hover:text-[var(--ui-type-1)] focus-visible:opacity-100 focus-visible:outline focus-visible:outline-1 focus-visible:outline-[var(--ui-edge-accent--default--focus)] active:cursor-grabbing group-hover/seg:opacity-100 ${
                          dragId === g.id ? "opacity-100" : ""
                        }`}
                      >
                        <DotsSixIcon size={16} weight="bold" />
                      </button>
                    )}
                    <button
                      type="button"
                      aria-label={isCollapsed ? "Expand" : "Collapse"}
                      aria-expanded={!isCollapsed}
                      onClick={() => setCollapsed((c) => ({ ...c, [g.id]: !isCollapsed }))}
                      className="flex min-w-0 flex-1 items-center gap-2 text-left"
                    >
                      <CaretDownIcon
                        size={12}
                        weight="fill"
                        className="shrink-0 text-[var(--ui-type-2)] transition-transform duration-150"
                        style={{ transform: isCollapsed ? "rotate(-90deg)" : "none" }}
                      />
                      <span className="min-w-0 truncate text-[13px] leading-4 text-[var(--ui-type-1)]">
                        {g.title}
                      </span>
                      {g.tags}
                    </button>
                    <span className="shrink-0 text-[12px] tabular-nums leading-4 text-[var(--ui-type-3)]">
                      {g.status ?? `${ids.length} Photo${ids.length === 1 ? "" : "s"}`}
                    </span>
                    {g.actions}
                  </header>
                  {!isCollapsed &&
                    (ids.length ? (
                      <div className="grid content-start" style={cols_}>
                        {ids.map(renderTile)}
                      </div>
                    ) : g.emptyHint ? (
                      <p className="px-4 py-3 text-[12px] leading-4 text-[var(--ui-type-3)]">
                        {g.emptyHint}
                      </p>
                    ) : null)}
                </section>
              </div>
            );
          })}
          {groupsFooter}
        </div>
      </div>
    );
  }

  return (
    // Scroller fills the canvas; the grid inside only takes the height its
    // rows need (a filtered, short list must not stretch rows to fill).
    <div ref={scrollerRef} className="min-h-0 flex-1 overflow-auto bg-[#1a1a1a]">
      <div className="grid content-start" style={cols_}>
        {visibleIds.map(renderTile)}
      </div>
    </div>
  );
}
