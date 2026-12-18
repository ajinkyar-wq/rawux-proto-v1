import { useLayoutEffect, useRef, useState } from "react";
import { Home, ImagePlus, MessageCircle, Pencil, Settings, Share } from "lucide-react";
import {
  ArrowsDownUpIcon,
  ColumnsIcon,
  FunnelIcon,
  MagnifyingGlassIcon,
  // ListIcon, // parked with the list (segments) view switcher
  MonitorIcon,
  SquaresFourIcon,
} from "@phosphor-icons/react";
import { FilterControls } from "./FilterBar";
import { filterCount, useFilters } from "./photo-filters";
import { FlagsMenu } from "./FlagsMenu";
import { IconTooltip } from "./IconTooltip";
import type { AppTab } from "./rail-config";

export type ViewMode = "grid" | "loupe" | "survey";

const TAB_LABEL: Record<AppTab, string> = {
  cull: "CULL",
  tether: "Tether",
  enhance: "Edit & Retouch",
};

// Two rows, like the main app:
//   AppBar  — full width: album, CULL / ENHANCE tabs, Export.
//   ViewBar — view toggles + filters. Spans only the image area; the side
//             panel and rail run up to the AppBar beside it.
export function AppBar({
  tab,
  onChangeTab,
  onHome,
  albumName = "Album Name",
  onAdd,
  onOpenSettings,
  onCreateGallery,
  tabs = ["cull", "enhance"],
  center,
}: {
  /** "Search on top bar" flag: shown in place of the tab switcher (the search bar). */
  center?: React.ReactNode;
  tab: AppTab;
  onChangeTab: (tab: AppTab) => void;
  // Tabs in the switcher: a tethered album has Tether + Edit & Retouch, no CULL.
  tabs?: AppTab[];
  // Home returns to the Home screen.
  onHome?: () => void;
  albumName?: string;
  // Add opens the import flow to bring more photos into this album.
  onAdd?: () => void;
  // App Settings (gear). Its Shortcuts link opens the Keyboard Shortcuts modal.
  onOpenSettings?: () => void;
  onCreateGallery?: () => void;
}) {
  return (
    <div className="relative flex h-10 shrink-0 items-center justify-between bg-[#1c1c1c] py-1.5 pl-2 pr-3">
      {/* Left controls */}
      <div className="flex w-[400px] shrink-0 items-center gap-2">
        <IconTooltip label="Home" side="bottom">
          <button
            onClick={onHome}
            className="flex size-6 shrink-0 items-center justify-center rounded text-[#ababab] hover:bg-white/5 hover:text-white"
          >
            <Home className="size-4" strokeWidth={1.5} />
          </button>
        </IconTooltip>
        <span className="h-4 w-px shrink-0 bg-white/10" />
        <button className="group flex h-7 items-center gap-1 rounded-md px-2 text-[12px] font-medium text-[#e2e2e2]">
          <span className="max-w-[220px] truncate">{albumName}</span>
          <Pencil className="size-4 text-[#777] group-hover:text-[#ababab]" strokeWidth={1.5} />
        </button>
        <span className="h-4 w-px shrink-0 bg-white/10" />
        <button
          onClick={onAdd}
          className="flex items-center gap-1 rounded text-[12px] font-medium text-[#ababab] hover:text-white"
        >
          <ImagePlus className="size-4" strokeWidth={1.5} />
          Add
        </button>
      </div>

      {/* CULL / EDIT & RETOUCH feature switcher (TETHER / EDIT & RETOUCH when tethered) */}
      {center ? (
        <div className="flex min-w-0 flex-1 justify-center">{center}</div>
      ) : (
        <div className="flex items-center rounded bg-[#111] p-0.5">
          {tabs.map((key) => (
            <button
              key={key}
              onClick={() => onChangeTab(key)}
              className={`flex min-w-20 items-center justify-center whitespace-nowrap rounded px-3 py-1.5 text-[11px] font-semibold uppercase leading-3 tracking-[0.5px] ${
                tab === key ? "bg-[#303030] text-[#e2e2e2]" : "text-[#777] hover:text-[#ababab]"
              }`}
            >
              {TAB_LABEL[key]}
            </button>
          ))}
        </div>
      )}

      {/* Right controls */}
      <div className="flex w-[400px] shrink-0 items-center justify-end gap-2">
        <button
          onClick={onCreateGallery}
          className="flex h-7 items-center justify-center rounded bg-[#303030] px-3 text-[12px] font-medium text-[#e2e2e2] hover:bg-[#383838]"
        >
          Create Gallery
        </button>
        <button className="flex h-7 items-center justify-center gap-1 rounded bg-[#303030] pl-2 pr-3 text-[12px] font-medium text-[#e2e2e2] hover:bg-[#383838]">
          <Share className="size-4" strokeWidth={1.5} />
          Export
        </button>
        <button className="relative flex size-6 shrink-0 items-center justify-center rounded text-[#ababab] hover:bg-white/5 hover:text-white">
          <MessageCircle className="size-4" strokeWidth={1.5} />
          <span className="absolute right-0 top-[3px] size-2 rounded-full bg-[#2ecc71]" />
        </button>
        {/* <IconTooltip label="Settings" side="bottom">
          <button
            onClick={onOpenSettings}
            className="flex size-6 shrink-0 items-center justify-center rounded text-[#ababab] hover:bg-white/5 hover:text-white"
          >
            <Settings className="size-4" strokeWidth={1.5} />
          </button>
        </IconTooltip> */}
        <FlagsMenu />
      </div>
    </div>
  );
}

export type GridLayout = "tiles" | "grouped";

// View bar spacing (px-3, gap-2), the search's base and min widths, and the
// least space kept between the search and the open filters before the search
// folds into its button.
const BAR_PAD_X = 12;
const GAP_2 = 8;
const SEARCH_BASE = 420;
const SEARCH_MIN = 200;
const SEARCH_FILTERS_GAP = 220;

const viewBtn = (active: boolean) =>
  `flex size-7 items-center justify-center rounded-[var(--ui-rounded-sm)] border-[0.5px] transition-colors duration-150 ${
    active
      ? "border-[var(--ui-edge-4)] bg-white/10 text-[var(--ui-type-0)]"
      : "border-transparent text-[var(--ui-type-2)] hover:bg-white/5 hover:text-[var(--ui-type-0)]"
  }`;

// The bar over the image area: view toggles, the album search (left), and on
// the right the filters (while the funnel is on), the funnel and sort. With the "Search on top bar" flag the filters
// are always shown (no funnel) and the search lives in the AppBar instead.
export function ViewBar({
  tab,
  viewMode,
  onChangeViewMode,
  gridLayout = "tiles",
  onChangeGridLayout,
  cullComplete = false,
  search,
  filtersOpen = false,
  onToggleFilters,
  filtersInline = false,
  searchApplied = false,
  onListClick,
}: {
  /** The search has chips: lights a dot on its button while it's folded. */
  searchApplied?: boolean;
  /** The list (segments) icon: the parent decides (it may ask for segments setup first). */
  onListClick?: () => void;
  tab: AppTab;
  /** "Search on top bar" flag: the filters sit upfront in the bar, no funnel. */
  filtersInline?: boolean;
  viewMode: ViewMode;
  onChangeViewMode: (mode: ViewMode) => void;
  /** Grid as plain tiles, or as the list of segments (grouped). */
  gridLayout?: GridLayout;
  onChangeGridLayout?: (layout: GridLayout) => void;
  /** The album search bar, on the right of the bar. */
  search?: React.ReactNode;
  /** The funnel is on: the filters show inline after it. */
  filtersOpen?: boolean;
  onToggleFilters?: () => void;
  // Survey mode is a culling activity, so it only appears once AI culling has
  // run — matching how cull filters, key faces, and duplicates are gated.
  cullComplete?: boolean;
}) {
  const scope = tab === "cull" ? "cull" : "edit";
  // The funnel's dot is for the normal filters only: Cull Filters are their own
  // set (side panel), so a cull filter alone doesn't light it.
  const filters = useFilters(scope);
  const applied = filterCount(filters) - filters.cull.size;
  const showGrid = (layout: GridLayout) => {
    onChangeGridLayout?.(layout);
    if (viewMode !== "grid") onChangeViewMode("grid");
  };
  const filtersShown = filtersInline || filtersOpen;
  const showCullFilters = !(tab === "cull" && viewMode === "grid");

  // Narrow windows: when the filters are open and the space between them and
  // the search (at its base width) would drop under SEARCH_FILTERS_GAP, the
  // search folds into an icon button. Clicking it
  // opens the search in place (the filters step aside while it's in use); it
  // folds back once focus leaves it. A hidden copy of the filters gives their
  // natural width.
  const barRef = useRef<HTMLDivElement>(null);
  const leftRef = useRef<HTMLDivElement>(null);
  const buttonsRef = useRef<HTMLDivElement>(null);
  const measureRef = useRef<HTMLDivElement>(null);
  const searchRef = useRef<HTMLDivElement>(null);
  const [tight, setTight] = useState(false);
  const [searchOpen, setSearchOpen] = useState(false);
  const hasSearch = Boolean(search);
  const hasSeparator = hasSearch && tab !== "tether";
  const canFold = hasSearch && filtersShown;

  useLayoutEffect(() => {
    if (!canFold) return;
    const check = () => {
      const bar = barRef.current;
      const measure = measureRef.current;
      if (!bar || !measure) return;
      const needed =
        BAR_PAD_X * 2 +
        (leftRef.current?.offsetWidth ?? 0) +
        (hasSeparator ? GAP_2 + 1 : 0) +
        GAP_2 +
        SEARCH_BASE +
        SEARCH_FILTERS_GAP +
        measure.offsetWidth +
        GAP_2 +
        (buttonsRef.current?.offsetWidth ?? 0);
      setTight(needed > bar.clientWidth);
    };
    check();
    const ro = new ResizeObserver(check);
    for (const el of [barRef.current, measureRef.current, leftRef.current]) if (el) ro.observe(el);
    return () => ro.disconnect();
  }, [canFold, hasSeparator]);

  const folded = canFold && tight;
  // Room again (or filters closed): the search is back for good.
  if (!folded && searchOpen) setSearchOpen(false);
  const searchShown = hasSearch && (!folded || searchOpen);

  // Opened from its button: focus the field.
  useLayoutEffect(() => {
    if (searchOpen) searchRef.current?.querySelector("input")?.focus();
  }, [searchOpen]);

  return (
    <div
      ref={barRef}
      className="relative flex h-10 shrink-0 items-center gap-2 border-b border-white/5 bg-[#1a1a1a] px-3"
    >
      <div ref={leftRef} className="flex min-w-0 shrink-0 items-center gap-1">
        {/* Tether is Loupe-only: no Grid / List / Loupe toggles. */}
        {tab !== "tether" && (
          <>
            <IconTooltip label="Grid view" side="bottom">
              <button
                className={viewBtn(viewMode === "grid" && gridLayout === "tiles")}
                onClick={() => showGrid("tiles")}
              >
                <SquaresFourIcon size={16} weight="fill" />
              </button>
            </IconTooltip>
            {/* PARKED: list (segments) view switcher. Restore with the ListIcon import.
            <IconTooltip label="List view (segments)" side="bottom">
              <button
                className={viewBtn(viewMode === "grid" && gridLayout === "grouped")}
                onClick={() => (onListClick ? onListClick() : showGrid("grouped"))}
              >
                <ListIcon size={16} weight="bold" />
              </button>
            </IconTooltip>
            */}
            <IconTooltip label="Loupe view" side="bottom">
              <button
                className={viewBtn(viewMode === "loupe")}
                onClick={() => onChangeViewMode("loupe")}
              >
                <MonitorIcon size={16} weight="fill" />
              </button>
            </IconTooltip>
            {/* Survey is a culling activity → CULL tab only. */}
            {cullComplete && tab === "cull" && (
              <IconTooltip label="Survey mode" side="bottom">
                <button
                  className={viewBtn(viewMode === "survey")}
                  onClick={() => onChangeViewMode("survey")}
                >
                  <ColumnsIcon size={16} weight="fill" />
                </button>
              </IconTooltip>
            )}
          </>
        )}
      </div>

      {/* Search, left, right after the view toggles. */}
      {hasSearch && (
        <>
          {hasSeparator && <span className="h-4 w-px shrink-0 bg-white/10" aria-hidden />}
          {searchShown ? (
            <div
              ref={searchRef}
              // Opened from its button: folds back once focus leaves it (the
              // search's dropdown keeps the field focused while it's used).
              onBlur={
                folded
                  ? (e) => {
                      if (!e.currentTarget.contains(e.relatedTarget as Node | null))
                        setSearchOpen(false);
                    }
                  : undefined
              }
              className={`flex shrink justify-start ${folded ? "flex-1" : ""}`}
              style={{ flexBasis: SEARCH_BASE, minWidth: SEARCH_MIN }}
            >
              {search}
            </div>
          ) : (
            <IconTooltip label="Search" side="bottom">
              <button
                className={`relative shrink-0 ${viewBtn(false)}`}
                onClick={() => setSearchOpen(true)}
                aria-label="Search"
              >
                <MagnifyingGlassIcon size={16} />
                {searchApplied && (
                  <span className="absolute right-0.5 top-0.5 size-1.5 rounded-full bg-[var(--ui-type-accent)]" />
                )}
              </button>
            </IconTooltip>
          )}
        </>
      )}

      {/* Filters (while the funnel is on, or always with the flag), then the
          funnel and sort on the far right. */}
      <div className="ml-auto flex min-w-0 items-center gap-2">
        {/* While the folded search is open, it has the room instead. */}
        {filtersShown && !(folded && searchOpen) && (
          <FilterControls
            scope={scope}
            cullComplete={cullComplete}
            // Culling grid: Cull Filters live in the side panel already.
            showCullFilters={showCullFilters}
          />
        )}
        <div ref={buttonsRef} className="flex shrink-0 items-center gap-1">
          {!filtersInline && (
            <IconTooltip label={filtersOpen ? "Hide filters" : "Filters"} side="bottom">
              <button
                className={`relative ${viewBtn(filtersOpen)}`}
                onClick={onToggleFilters}
                aria-pressed={filtersOpen}
              >
                <FunnelIcon size={16} weight="fill" />
                {applied > 0 && !filtersOpen && (
                  <span className="absolute right-0.5 top-0.5 size-1.5 rounded-full bg-[var(--ui-type-accent)]" />
                )}
              </button>
            </IconTooltip>
          )}
          <IconTooltip label="Sort" side="bottom">
            <button className={viewBtn(false)}>
              <ArrowsDownUpIcon size={16} />
            </button>
          </IconTooltip>
        </div>
      </div>

      {/* The filters' natural width, measured even while they step aside. */}
      {canFold && (
        <div
          ref={measureRef}
          aria-hidden
          inert
          className="pointer-events-none invisible absolute left-0 top-0 flex w-max items-center"
        >
          <FilterControls
            scope={scope}
            cullComplete={cullComplete}
            showCullFilters={showCullFilters}
          />
        </div>
      )}
    </div>
  );
}
