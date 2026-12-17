import { Home, ImagePlus, MessageCircle, Pencil, Settings, Share } from "lucide-react";
import {
  ArrowsDownUpIcon,
  ColumnsIcon,
  FunnelIcon,
  ListIcon,
  MonitorIcon,
  SquaresFourIcon,
} from "@phosphor-icons/react";
import { useRef } from "react";
import { FilterControls, FilterPanel } from "./FilterBar";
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

const viewBtn = (active: boolean) =>
  `flex size-7 items-center justify-center rounded-[var(--ui-rounded-sm)] border-[0.5px] transition-colors duration-150 ${
    active
      ? "border-[var(--ui-edge-4)] bg-white/10 text-[var(--ui-type-0)]"
      : "border-transparent text-[var(--ui-type-2)] hover:bg-white/5 hover:text-[var(--ui-type-0)]"
  }`;

// The bar over the image area (Figma frame 1984078949): view toggles + sort on
// the left, the album search centred, and the filter funnel on the right. The
// funnel opens the Filters panel (./FilterBar FilterPanel).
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
  onListClick,
}: {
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
  /** The album search bar, centred in the bar. */
  search?: React.ReactNode;
  /** The funnel's Filters panel is open. */
  filtersOpen?: boolean;
  onToggleFilters?: () => void;
  // Survey mode is a culling activity, so it only appears once AI culling has
  // run — matching how cull filters, key faces, and duplicates are gated.
  cullComplete?: boolean;
}) {
  const scope = tab === "cull" ? "cull" : "edit";
  const applied = filterCount(useFilters(scope));
  const funnelRef = useRef<HTMLButtonElement>(null);
  const showGrid = (layout: GridLayout) => {
    onChangeGridLayout?.(layout);
    if (viewMode !== "grid") onChangeViewMode("grid");
  };
  return (
    <>
      <div className="grid h-10 shrink-0 grid-cols-[1fr_auto_1fr] items-center gap-2 border-b border-white/5 bg-[#1a1a1a] px-3">
        <div className="flex min-w-0 items-center gap-1">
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
              <IconTooltip label="List view (segments)" side="bottom">
                <button
                  className={viewBtn(viewMode === "grid" && gridLayout === "grouped")}
                  onClick={() => (onListClick ? onListClick() : showGrid("grouped"))}
                >
                  <ListIcon size={16} weight="bold" />
                </button>
              </IconTooltip>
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
              <div className="w-2" />
            </>
          )}
          <IconTooltip label="Sort" side="bottom">
            <button className={viewBtn(false)}>
              <ArrowsDownUpIcon size={16} />
            </button>
          </IconTooltip>
        </div>

        <div className="flex min-w-0 justify-center">{search}</div>

        <div className="flex items-center justify-end">
          {filtersInline ? (
            <FilterControls
              scope={scope}
              cullComplete={cullComplete}
              // Culling grid: Cull Filters live in the side panel already.
              showCullFilters={!(tab === "cull" && viewMode === "grid")}
            />
          ) : (
            <IconTooltip label="Filters" side="bottom">
              <button
                ref={funnelRef}
                className={`relative ${viewBtn(filtersOpen)}`}
                onClick={onToggleFilters}
                aria-pressed={filtersOpen}
              >
                <FunnelIcon size={16} weight="fill" />
                {applied > 0 && (
                  <span className="absolute right-0.5 top-0.5 size-1.5 rounded-full bg-[var(--ui-type-accent)]" />
                )}
              </button>
            </IconTooltip>
          )}
        </div>
      </div>
      {filtersOpen && !filtersInline && (
        <FilterPanel
          scope={scope}
          cullComplete={cullComplete}
          // Culling grid: Cull Filters live in the side panel already.
          showCullFilters={!(tab === "cull" && viewMode === "grid")}
          anchorRef={funnelRef}
          onClose={() => onToggleFilters?.()}
        />
      )}
    </>
  );
}
