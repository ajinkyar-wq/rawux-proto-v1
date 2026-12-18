import { createFileRoute } from "@tanstack/react-router";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { EditedThumbsSync } from "@/components/aftershoot/loupe/edited-thumbs";

import { BottomBar } from "@/components/aftershoot/BottomBar";
import { useShortcuts } from "@/components/aftershoot/shortcuts/shortcutRegistry";
import {
  CanvasGrid,
  zoomToCols,
  type GridGroup,
  type GroupDropPlace,
  type GridScrollTarget,
} from "@/components/aftershoot/CanvasGrid";
import { Rail } from "@/components/aftershoot/Rail";
import {
  PhotoMenuContext,
  type MenuTab,
  type PhotoMenuApi,
} from "@/components/aftershoot/PhotoContextMenu";
import { AppBar, ViewBar, type GridLayout, type ViewMode } from "@/components/aftershoot/Toolbar";
import {
  ACTION_RUN_DURATION_MS,
  INITIAL_ACTION_STATUSES,
  type ActionStatuses,
} from "@/components/aftershoot/action-status";
import { LoupeView } from "@/components/aftershoot/loupe/LoupeView";
import { CaptureButton, TetherEmptyState } from "@/components/aftershoot/loupe/TetherEmptyState";
import { albumCount, getTetherShots, useTetherShots } from "@/components/aftershoot/tether-shots";
import { TetherSetupModal } from "@/components/aftershoot/modals/TetherSetupModal";
import { SurveyView } from "@/components/aftershoot/survey/SurveyView";
import { CullSettingsModal } from "@/components/aftershoot/modals/CullSettingsModal";
import { EditSettingsModal } from "@/components/aftershoot/modals/EditSettingsModal";
import { RetouchSettingsModal } from "@/components/aftershoot/modals/RetouchSettingsModal";
import { RailPanel } from "@/components/aftershoot/panels/RailPanel";
import type { AIAction } from "@/components/aftershoot/panels/ImagePanel";
import {
  TAB_DEFAULT_RAIL,
  railForAction,
  tabOfRail,
  type AppTab,
  type Layout,
  type RailKey,
} from "@/components/aftershoot/rail-config";
import { useFlag } from "@/components/aftershoot/feature-flags";
import { useRatings, type Ratings } from "@/components/aftershoot/use-ratings";
import {
  AlbumHistoryContext,
  TOOL_LABEL,
  VIEW_LABEL,
  imageName,
  useAlbumHistory,
  RATING_KEY,
  SEED_END,
  ratingLabel,
  sliderKey,
  type AlbumEntry,
  type UxMode,
} from "@/components/aftershoot/history/album-history";
import { syncEffects } from "@/components/aftershoot/history/edit-state";
import { getEditPrefs } from "@/components/aftershoot/panels/edit-prefs";
import { AI_PROFILE_NAMES } from "@/components/aftershoot/loupe/BrowsePanels";
import {
  getCopiedEdits,
  getSyncSettings,
  setCopiedEdits,
  setSyncSettings,
  SyncSettingsModal,
  syncMatcher,
  useCopiedEdits,
} from "@/components/aftershoot/modals/SyncSettingsModal";
import { dupId, dupOf, imageOf } from "@/components/aftershoot/duplicates";
import { CULL_IMAGES } from "@/components/aftershoot/cull-data";
import { UndoToast, type UndoFeedbackItem } from "@/components/aftershoot/history/UndoFeedback";
import { tabOfLoupeRail, type LoupeRailKey } from "@/components/aftershoot/loupe/loupe-rail-config";
import { HomeScreen } from "@/features/import/components/Home/HomeScreen";
import { CopyScreen } from "@/features/import/components/Import/CopyScreen";
import { CreateAlbumModal } from "@/features/import/components/Import/CreateAlbumModal";
import { FinderDialog } from "@/features/import/components/Import/FinderDialog";
import { IngestDialog } from "@/features/import/components/Import/IngestDialog";
import { NewAlbumModal } from "@/features/import/components/Import/NewAlbumModal";
import { PreviewScreen } from "@/features/import/components/Import/PreviewScreen";
import { OneClickWorkflowModal } from "@/features/import/components/shared/OneClickWorkflowModal";
import { ToastHost } from "@/features/import/components/shared/ToastHost";
import { useCullStore, type AppSection } from "@/features/import/store/useCullStore";
import { useImportStore } from "@/features/import/store/useImportStore";
import { KeyBindingsPanel } from "@/components/aftershoot/shortcuts/KeyBindingsPanel";
import { SpeedEditHud } from "@/components/aftershoot/shortcuts/QuickEditHud";
import { buildSliderRegistry } from "@/components/aftershoot/shortcuts/sliderRegistry";
import { useKeyBindings } from "@/components/aftershoot/shortcuts/useKeyBindings";
import {
  isSpeedEditHolding,
  useSpeedEdit,
} from "@/components/aftershoot/shortcuts/useSpeedEdit";
import { SettingsDialog } from "@/components/aftershoot/shortcuts/SettingsDialog";
import {
  setOpenFaceHandler,
  setPendingFace,
  toPeople,
  useSubjects,
} from "@/components/aftershoot/faces";
import {
  makeFilterApi,
  nextShown,
  nextShownPhoto,
  PhotoFilterContext,
  tilesOf,
  toggleIn,
  updateFilters,
  useFilters,
} from "@/components/aftershoot/photo-filters";
import { FaceDetectionRunner } from "@/components/aftershoot/FaceDetectionRunner";
import { SemanticIndexRunner } from "@/components/aftershoot/search/SemanticIndexRunner";
import SearchBar from "@/components/aftershoot/search/SearchBar";
import {
  CLEARED_CHIP_FILTERS,
  clearFilterChip,
  filterChips,
  isFilterChip,
  SCOPE_CHIP,
  termIsOn,
  termOffFilters,
  termToFilters,
  type ShownChip,
} from "@/components/aftershoot/search/filter-chips";
import {
  // AddSegment, // parked: Add Segment is commented out below for now
  SegmentMenu,
  SegmentNameInput,
  SegmentExportModal,
  SegmentScopeLabel,
  SegmentSetupModal,
  SegmentTags,
  type SegmentAction,
} from "@/components/aftershoot/search/Segments";
import { WEDDING_SECTIONS } from "@/lib/semanticSearch/sections";
import { Spinner } from "@/components/aftershoot/search/search-ui";
import { useAlbumSearch } from "@/components/aftershoot/search/use-album-search";
import {
  addQuickSet,
  deleteQuickSet,
  moveToQuickSet,
  moveToSection,
  updateQuickSet,
  setSegmentPicks,
  markSegmentsSetUp,
  markSegmentApplied,
  setSegmentOrder,
  removeSection,
  type SetScope,
  updateTabSearch,
} from "@/components/aftershoot/search/search-store";
import { photoSample } from "@/components/aftershoot/cull-data";
import {
  comboFromMapKey,
  requestShortcutSection,
  useShortcutMapKeys,
} from "@/components/aftershoot/shortcuts/shortcutMap";
import { readShortcutMode } from "@/components/aftershoot/shortcuts/useShortcutMode";
import {
  defaultSettings,
  type EditSettings,
} from "@/components/aftershoot/shortcuts/edit-settings";

/** Tool-tab shortcuts: shortcut-map row id -> Loupe tool. */
const TOOL_TAB_SHORTCUTS: { id: string; rail: LoupeRailKey; label: string }[] = [
  { id: "crop", rail: "crop", label: "Crop & Rotate" },
  { id: "masking", rail: "mask", label: "Masking" },
  { id: "subjectTab", rail: "retouch", label: "Retouching" },
  { id: "backgroundTab", rail: "background", label: "Background Changer" },
  { id: "patchTab", rail: "patch", label: "Object Removal" },
];

export const Route = createFileRoute("/")({
  head: () => ({
    meta: [
      { title: "Aftershoot" },
      { name: "description", content: "AI Cull, Edit & Retouch for photographers." },
    ],
  }),
  component: AftershootScreen,
});

// Undo/Redo behaviour is fixed to UX-2: Undo/Redo goes to the image and view
// of the change but stays in the current tool, and a toast says what was
// undone and where. (UX-1, which also switches to the change's tool, is
// still supported below.)
const SAMPLE_ALBUM_COUNT = 232;
// Images in the open album: a tethered album has only what's been captured.
const albumImageCount = () => albumCount(SAMPLE_ALBUM_COUNT);
// The grid's images: the sample set, or a tethered album's captures.
const gridImageIds = () => getTetherShots()?.map((_, i) => i) ?? CULL_IMAGES.map((img) => img.id);
const gridImageCount = () => gridImageIds().length;
const UNDO_MODE: UxMode = "ux2";

// Entry: Home (the layout selector is off; UI-2 "Separate tabs" is the only
// layout in use). From Home an album
// opens either directly or at the end of the import flow (New Album → sources
// → ingest → Create Album). Each time an album opens it starts a fresh
// session (album Undo/Redo is session-only, per the History spec).
function AftershootScreen() {
  const layout: Layout = "ui1"; // "UI - 2 · Separate tabs"
  // Clicking a button never moves keyboard focus onto it, so arrow keys /
  // Space keep driving the app (not the last thing clicked) and no focus
  // rings appear while moving around the filmstrip.
  useEffect(() => {
    const onDown = (e: MouseEvent) => {
      const el = (e.target as HTMLElement | null)?.closest("button, [role='button']");
      if (el && !el.closest("input, textarea, select, [contenteditable='true']"))
        e.preventDefault();
    };
    document.addEventListener("mousedown", onDown);
    return () => document.removeEventListener("mousedown", onDown);
  }, []);
  const screen = useCullStore((s) => s.screen);
  const albumSession = useCullStore((s) => s.albumSession);
  const albumName = useCullStore((s) => s.albumName);
  const section = useCullStore((s) => s.activeSection);
  const isAlbumNew = useCullStore((s) => s.isAlbumNew);
  const goHome = useCullStore((s) => s.goHome);
  const openNewAlbum = useImportStore((s) => s.openNewAlbum);
  const inAlbum = screen === "album";
  useImportBodyStyles(!inAlbum);

  return (
    <>
      {inAlbum ? (
        <Workspace
          key={albumSession}
          layout={layout}
          uxMode={UNDO_MODE}
          albumName={albumName}
          section={section}
          isNew={isAlbumNew}
          onHome={goHome}
          onAdd={() => openNewAlbum(albumName)}
        />
      ) : (
        <div className="as-import as-import-screen">
          {screen === "home" && <HomeScreen />}
          {screen === "copy" && <CopyScreen />}
          {screen === "preview" && <PreviewScreen />}
        </div>
      )}
      {/* The import dialogs open over whatever is showing, the album included. */}
      <div className="as-import contents">
        <NewAlbumModal />
        <IngestDialog />
        <FinderDialog />
        <CreateAlbumModal />
        <OneClickWorkflowModal />
        <ToastHost />
      </div>
    </>
  );
}

// The Home and import screens portal their menus and tooltips onto <body>,
// outside the .as-import wrapper, so body carries their font and colours too
// while one of those screens (or an import dialog over the album) is showing.
function useImportBodyStyles(onImportScreen: boolean) {
  const dialogOpen = useImportStore(
    (s) => s.isNewAlbumOpen || s.isIngestOpen || s.finder !== null || s.createAlbum !== null,
  );
  const oneClickOpen = useCullStore((s) => s.oneClick.isOpen);
  const active = onImportScreen || dialogOpen || oneClickOpen;
  useEffect(() => {
    document.body.classList.toggle("as-import-body", active);
    return () => document.body.classList.remove("as-import-body");
  }, [active]);
}

/** A segment acted on from its ⋯ menu: an AI section or a user segment (quick set). */
type SegmentRef = { key: string; name: string; scope: SetScope; images: number[] };

// Where an album opens: Cull on the CULL tab, Edit and Retouch on ENHANCE
// with their own panel (the combined panel in the one-tab layout and UI-2).
const sectionTab = (section: AppSection): AppTab => (section === "cull" ? "cull" : "enhance");
const sectionRail = (layout: Layout, section: AppSection): RailKey =>
  section === "retouch"
    ? railForAction(layout, "retouch")
    : TAB_DEFAULT_RAIL[layout][sectionTab(section)];

function Workspace({
  layout,
  uxMode,
  albumName,
  section,
  isNew,
  onHome,
  onAdd,
}: {
  layout: Layout;
  uxMode: UxMode;
  albumName: string;
  // The section the album opens on (Cull Now / Edit Now on Home, or the mode
  // picked in Create Album).
  section: AppSection;
  // An album created in this session: nothing culled, rated or edited yet.
  // Every other album opens on the seeded demo session.
  isNew: boolean;
  onHome: () => void;
  onAdd: () => void;
}) {
  // The seeded album history leaves the user in Grid on SEED_END.image; a new
  // album starts in Grid on its first image.
  // A tethered album (Tethered Shooting in the import flow) has TETHER and
  // EDIT & RETOUCH tabs (no CULL), and opens on Tether, in Loupe on Tethering.
  const [tethered] = useState(() => useCullStore.getState().isAlbumTethered);
  const startImage = isNew || tethered ? 0 : SEED_END.image;
  const [viewMode, setViewMode] = useState<ViewMode>(
    tethered ? "loupe" : isNew ? "grid" : SEED_END.view,
  );
  // Grid as tiles, or the list view: tiles grouped into segments.
  const [gridLayout, setGridLayout] = useState<GridLayout>("tiles");
  // The filter row under the view bar (the funnel).
  const [filtersOpen, setFiltersOpen] = useState(false);
  const [renamingSegment, setRenamingSegment] = useState<string | null>(null);
  // CULL / ENHANCE app tab (toolbar).
  const [appTab, setAppTab] = useState<AppTab>(tethered ? "tether" : sectionTab(section));
  const [activeRail, setActiveRail] = useState<RailKey>(sectionRail(layout, section));
  // "Search on top bar" flag: no CULL / ENHANCE tabs. One rail carries both
  // tabs' tools and the icon picks the mode; the search bar takes the tabs'
  // place and the filters sit upfront in the view bar. Tethered albums keep
  // their TETHER / EDIT & RETOUCH tabs.
  const combinedRail = useFlag("searchTopBar") && !tethered;
  // Grid side panel collapses when the active rail icon is clicked again
  // (same behaviour as loupe); clicking it again or another icon reopens it.
  const [gridPanelOpen, setGridPanelOpen] = useState(true);
  const selectGridRail = (key: RailKey) => {
    // Keyboard opens the Keyboard Shortcuts modal, not a side panel.
    if (key === "keyboard") {
      openShortcuts(appTab === "cull" ? "cull.duplicates" : "edit.sliders");
      return;
    }
    if (combinedRail && tabOfRail(key) !== appTab) {
      changeTab(tabOfRail(key));
      setActiveRail(key);
      return;
    }
    if (key === activeRail) {
      setGridPanelOpen((v) => !v);
    } else {
      setActiveRail(key);
      setGridPanelOpen(true);
    }
  };
  // Combined rail in Loupe / Survey: a tool from the other tab switches to it
  // and opens that tool (Survey is Cull-only, so Edit tools land in Loupe).
  const switchTabFromRail = (tab: AppTab, key: LoupeRailKey) => {
    changeTab(tab);
    if (viewMode === "survey") setViewMode("loupe");
    setRailRequest({ key, n: Date.now() });
  };
  const [selectedGridTile, setSelectedGridTile] = useState(startImage);
  // Which photo of the selected image's duplicate set Loupe / Survey show
  // (0 = the image itself). Tied to the image: moving to another image drops
  // back to its first photo.
  const [dupState, setDupState] = useState({ image: startImage, dup: 0 });
  const dupIndex = dupState.image === selectedGridTile ? dupState.dup : 0;
  const activePhoto = dupId(selectedGridTile, dupIndex);
  const [activeModal, setActiveModal] = useState<AIAction | null>(null);

  // ---- Keyboard Shortcuts modal + App Settings ----
  // The modal opens on the section that matters where it was opened from
  // (requestShortcutSection is read once by the panel when it mounts):
  //   rail Keyboard icon → Cull: Duplicates & Faces; Enhance: Edit sliders,
  //                        or Crop & Masking from loupe Crop / Mask;
  //   Settings → Shortcuts → Global: Image Properties. Settings closes, and
  //                        reopens when the Shortcuts modal closes.
  const [shortcutsOpen, setShortcutsOpen] = useState(false);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [shortcutsFromSettings, setShortcutsFromSettings] = useState(false);
  const [shortcutMode] = useState(() => readShortcutMode() ?? "hold");
  // Rebindable keys from the Keyboard Shortcuts modal (G, L, N, /, ⌘D, tool tabs…).
  const mapKeys = useShortcutMapKeys();
  // Slider values the speed-edit key list is built from.
  const [editSettings, setEditSettings] = useState<EditSettings>(() => ({ ...defaultSettings }));
  const openShortcuts = (section: string) => {
    requestShortcutSection(section);
    setShortcutsOpen(true);
  };
  const closeShortcuts = () => {
    setShortcutsOpen(false);
    if (shortcutsFromSettings) {
      setShortcutsFromSettings(false);
      setSettingsOpen(true);
    }
  };
  const openShortcutsFromSettings = () => {
    setSettingsOpen(false);
    setShortcutsFromSettings(true);
    openShortcuts("global.imageProperties");
  };
  const openShortcutsFromLoupe = (from: LoupeRailKey) =>
    openShortcuts(
      appTab === "cull"
        ? "cull.duplicates"
        : from === "crop" || from === "mask"
          ? "edit.cropMasking"
          : "edit.sliders",
    );
  // The history demo starts with an Automated AI cull already done, so cull
  // ratings, filters, key faces, duplicates and Survey are all available. A
  // new album has had nothing run on it.
  const [actionStatuses, setActionStatuses] = useState<ActionStatuses>({
    ...INITIAL_ACTION_STATUSES,
    cull: isNew ? "idle" : "complete",
  });
  const [activeResultsTab, setActiveResultsTab] = useState<AIAction | null>(null);
  // Which cull mode the user ran. Assisted = AI only groups duplicates / key
  // faces and the user selects (no AI ratings → no cull filters). Automated =
  // AI rates & selects (cull filters available). null until a cull is run.
  const [cullMode, setCullMode] = useState<"assisted" | "automated" | null>(
    isNew ? null : "automated",
  );
  // Bottom-bar zoom 0-100 driving the canvas grid column count.
  const [zoom, setZoom] = useState(55);
  // The filter bar's filters (one set per tab, see photo-filters). The side
  // panel's Cull Filters tick the same star ratings as the bar's Ratings.
  const filterScope = appTab === "cull" ? "cull" : "edit";
  const filters = useFilters(filterScope);
  const ratingFilter = filters.ratings;
  const toggleRatingFilter = (rating: number) =>
    updateFilters(filterScope, { ratings: toggleIn(filters.ratings, rating) });
  const subjects = useSubjects();

  // Shared rating state: grid tiles and the loupe bottom-bar chip read/write
  // the same overrides, so a rating set in one view shows in the other. Images
  // are unrated until AI cull completes, then carry their cull rating.

  const baseRatings = useRatings(actionStatuses.cull === "complete");

  // ---- Album-level Undo/Redo (act-out prototype) ----
  const history = useAlbumHistory(!isNew);
  // Latest history for callbacks that fire later (e.g. when an AI run finishes).
  const historyRef = useRef(history);
  historyRef.current = history;
  // Loupe's open tool survives switching to Grid/Survey and back.
  const [lastLoupeRail, setLastLoupeRail] = useState<LoupeRailKey | null>(null);
  const [railRequest, setRailRequest] = useState<{ key: LoupeRailKey; n: number } | null>(null);
  const [toast, setToast] = useState<UndoFeedbackItem | null>(null);
  const clearToast = useCallback(() => setToast(null), []);

  // Switch CULL ↔ ENHANCE: the rails swap to that tab's tools. Survey is a
  // culling view, so leaving CULL from Survey drops back to Grid.
  // Tethered albums: Tether is Loupe-only (camera + capture).
  const changeTab = (tab: AppTab) => {
    if (tab === appTab) return;
    setAppTab(tab);
    // Photos added to this album later come back to the tab they were added from.
    useCullStore.getState().setActiveSection(tab === "cull" ? "cull" : "edit");
    setActiveRail(TAB_DEFAULT_RAIL[layout][tab]);
    setGridPanelOpen(true);
    setRailRequest(null);
    if (tab === "tether") setViewMode("loupe");
    else if (tab !== "cull" && viewMode === "survey") setViewMode("grid");
  };

  // Grid multi-selection (⌘-click toggles, ⇧-click selects a range).
  // Undo/Redo landing in Grid scrolls the affected images into view.
  const [gridScrollTarget, setGridScrollTarget] = useState<GridScrollTarget | null>(null);
  const [gridSelection, setGridSelection] = useState<Set<number>>(() => new Set([startImage]));
  // The moving end of a range (⇧-click / ⇧-arrow); the primary image is its anchor.
  const gridRangeEndRef = useRef(startImage);
  const selectInGrid = (i: number, mode: "single" | "toggle" | "range") => {
    gridRangeEndRef.current = i;
    if (mode === "single") {
      setGridSelection(new Set([i]));
    } else if (mode === "toggle") {
      setGridSelection((prev) => {
        const next = new Set(prev);
        if (next.has(i) && next.size > 1) next.delete(i);
        else next.add(i);
        return next;
      });
    } else {
      const [lo, hi] = [Math.min(selectedGridTile, i), Math.max(selectedGridTile, i)];
      setGridSelection(new Set(Array.from({ length: hi - lo + 1 }, (_, k) => lo + k)));
      return; // keep the range anchor as the primary image
    }
    setSelectedGridTile(i);
  };
  // Tethering: with Auto Advance on, each capture selects its new photo.
  const lastCapture = useCullStore((s) => s.lastCapture);
  useEffect(() => {
    if (!tethered || !lastCapture || !useCullStore.getState().tetherAutoAdvance) return;
    const i = lastCapture.index;
    gridRangeEndRef.current = i;
    setGridSelection(new Set([i]));
    setSelectedGridTile(i);
    setGridScrollTarget({ id: i, n: lastCapture.at, block: "nearest" });
  }, [tethered, lastCapture]);

  // ---- Speed edit keys (hold a key to quick-edit its slider) ----
  // One bindings store shared with the Keyboard Shortcuts modal, so a key
  // rebound there works straight away. Active on every screen, off while a
  // modal is open.
  const { bindings, setBinding, resetDefaults, replaceAll, lookupSliderForKey } = useKeyBindings();
  // Import dialogs (Add photos, One Click) open over the album: keys pause.
  const importModalOpen = useImportStore(
    (s) => s.isNewAlbumOpen || s.isIngestOpen || s.finder !== null || s.createAlbum !== null,
  );
  const oneClickOpen = useCullStore((s) => s.oneClick.isOpen);
  const importDialogOpen = importModalOpen || oneClickOpen;
  useSpeedEdit({
    history,
    image: activePhoto,
    view: viewMode,
    // Quick edits (hold-key slider editing): only in Edit & Retouch.
    enabled:
      appTab === "enhance" && !activeModal && !shortcutsOpen && !settingsOpen && !importDialogOpen,
    shortcutMode,
    lookupSliderForKey,
  });

  // Ratings live in the album history store (fall back to AI cull rating).
  const ratingOf = useCallback(
    (id: number) => history.getValue(id, RATING_KEY) ?? baseRatings.ratingOf(id),
    [history, baseRatings],
  );
  // Rate one or many images → ONE history step (a batch when several).
  const rateImages = (ids: number[], stars: number) => {
    const targets = ids.filter((i) => ratingOf(i) !== stars);
    if (targets.length === 0) return;
    history.record({
      kind: "change",
      op: "Star Rating",
      value: ratingLabel(stars),
      view: viewMode,
      tool: "ai",
      images: targets,
      effects: targets.map((i) => ({
        image: i,
        key: RATING_KEY,
        prev: history.getValue(i, RATING_KEY),
        next: stars,
      })),
    });
  };
  const ratings: Ratings = {
    ratingOf,
    setRating: (id: number, value: number) => rateImages([id], value),
  };

  // Loupe → Grid is contextual: land on the grid panel matching the loupe tool
  // you were in (Retouch / Background / Object Removal → Retouching; Edit /
  // Crop / Masking → Editing). Other tools (Info, History…) keep the panel.
  const syncGridRailFromLoupe = () => {
    if (appTab !== "enhance" || !lastLoupeRail) return;
    const action = ["retouch", "background", "patch"].includes(lastLoupeRail)
      ? "retouch"
      : ["edit", "crop", "mask"].includes(lastLoupeRail)
        ? "edit"
        : null;
    if (!action) return;
    setActiveRail(railForAction(layout, action));
    setGridPanelOpen(true);
  };

  // View switches are recorded as album navigation.
  const changeView = (mode: ViewMode) => {
    // Tether is Loupe-only (G / Esc don't leave it).
    if (mode === viewMode || appTab === "tether") return;
    if (mode === "grid" && viewMode === "loupe") syncGridRailFromLoupe();
    history.record({
      kind: "nav",
      op: "View",
      value: VIEW_LABEL[mode],
      from: { view: viewMode, image: selectedGridTile },
      to: { view: mode, image: selectedGridTile },
    });
    if (mode === "grid") setGridSelection(new Set([selectedGridTile]));
    setRailRequest(null);
    setViewMode(mode);
  };
  // Switching images in Loupe / Survey is recorded as album navigation.
  const changeImage = (i: number) => {
    setGridSelection(new Set([i]));
    if (i === selectedGridTile) return;
    history.record({
      kind: "nav",
      op: "Image",
      value: imageName(i),
      from: { view: viewMode, image: selectedGridTile },
      to: { view: viewMode, image: i },
    });
    setSelectedGridTile(i);
  };

  // Filmstrip click in Loupe: ⌘/Ctrl toggles, ⇧ selects a range from the
  // current image, plain click switches image (and resets the selection).
  // Unstacked, every duplicate has its own tile, so the selection holds photo
  // ids (an image's first photo id is the image itself).
  const selectInFilmstrip = (i: number, e?: React.MouseEvent, id: number = i) => {
    const flat = photoFilter.flat;
    const target = flat ? id : i;
    const current = flat ? activePhoto : selectedGridTile;
    if (e?.metaKey || e?.ctrlKey) {
      // Toggle without moving the canvas: the current photo stays put and
      // always remains part of the selection.
      setGridSelection((prev) => {
        const next = new Set(prev);
        if (next.has(target)) next.delete(target);
        else next.add(target);
        next.add(current);
        return next;
      });
    } else if (e?.shiftKey && flat) {
      // Range over the tiles the strip shows, from the current photo.
      const tiles = gridImageIds()
        .flatMap((img) => tilesOf(img, true))
        .filter((t) => photoFilter.showPhoto(t));
      const a = tiles.indexOf(current);
      const b = tiles.indexOf(target);
      if (a < 0 || b < 0) return;
      setGridSelection(new Set([current, ...tiles.slice(Math.min(a, b), Math.max(a, b) + 1)]));
    } else if (e?.shiftKey) selectInGrid(i, "range");
    else changeImage(i);
  };

  // Undo/Redo has already reverted/re-applied the values in the store. Here we
  // only decide what the user SEES: UX-1 navigates to where the action
  // happened; UX-2 stays put and confirms with a toast.
  const actOut = (entry: AlbumEntry, direction: "undo" | "redo") => {
    // Move to an image in a view (both UX modes — PRD §6.1: navigation steps
    // move the user, and the view change counts as a step of its own).
    const goTo = (view: ViewMode, images: number[]) => {
      // A pending tool request must not replay when loupe remounts later.
      if (view !== "loupe") setRailRequest(null);
      // History never takes you to Cull (Survey is a culling view).
      if (view === "survey") view = "grid";
      // Tether is Loupe-only: a Grid step lands in Edit & Retouch.
      if (view === "grid" && appTab === "tether") {
        setAppTab("enhance");
        setActiveRail(TAB_DEFAULT_RAIL[layout].enhance);
      }
      if (view === "grid" && viewMode === "loupe") syncGridRailFromLoupe();
      setViewMode(view);
      const albumImages = images.map(imageOf);
      setSelectedGridTile(albumImages[0]);
      setDupState({ image: albumImages[0], dup: dupOf(images[0]) });
      if (view === "grid") {
        setGridSelection(new Set(albumImages));
        setGridScrollTarget({ id: Math.min(...albumImages), n: Date.now() });
      }
    };

    if (entry.kind === "nav") {
      const target = direction === "undo" ? entry.from : entry.to;
      goTo(target.view, [target.image]);
      return;
    }

    // An image change. Make sure we're on its image/view (the stack's own
    // navigation steps normally already put us there).
    goTo(entry.view, entry.images);

    // PRD §6.2 (open point) — changes made across tools on the same image:
    //   UX-1: switch to the tool the change was made in.
    //   UX-2: stay in the current tool; only show that the undo happened.
    if (uxMode === "ux1") {
      if (entry.view === "loupe") {
        const tab = tabOfLoupeRail(entry.tool);
        if (tab && tab !== "cull" && tab !== appTab) changeTab(tab);
        setRailRequest({ key: entry.tool, n: Date.now() });
      }
      return;
    }
    setToast({
      key: Date.now(),
      direction,
      title: `${entry.op} : ${entry.value}`,
      context: `${
        entry.images.length > 1 ? `${entry.images.length} images` : imageName(entry.images[0])
      } · ${TOOL_LABEL[entry.tool]}`,
    });
  };

  // Keyboard: ⌘Z / ⇧⌘Z (Ctrl on Windows) and 0–5 to rate. In Grid the rating
  // applies to the whole multi-selection; in Loupe / Survey to the current
  // image. Ref keeps the single listener on the latest state.
  const keyHandler = useRef<(e: KeyboardEvent) => void>(() => {});
  keyHandler.current = (e: KeyboardEvent) => {
    const t = e.target as HTMLElement | null;
    if (t && (t.tagName === "INPUT" || t.tagName === "TEXTAREA" || t.isContentEditable)) return;
    if (activeModal || shortcutsOpen || settingsOpen || isSpeedEditHolding()) return;
    // An import dialog is open over the album (Add photos, One Click).
    if (document.body.classList.contains("as-import-body")) return;
    // ⌘C copies the current photo's edits (asking with Sync and Copy Settings
    // unless turned off); ⌘V pastes them onto the selection.
    if (copyFrom !== null) return;
    if ((e.metaKey || e.ctrlKey) && !e.shiftKey && !e.altKey && e.key.toLowerCase() === "c") {
      if (window.getSelection()?.toString()) return;
      e.preventDefault();
      copyEditsFrom(selectedGridTile);
      return;
    }
    if ((e.metaKey || e.ctrlKey) && !e.shiftKey && !e.altKey && e.key.toLowerCase() === "v") {
      if (!getCopiedEdits()) return;
      e.preventDefault();
      const ids =
        viewMode === "grid" || (gridSelection.has(activePhoto) && gridSelection.size > 1)
          ? [...gridSelection]
          : [activePhoto];
      pasteEditsTo(ids);
      return;
    }
    if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "z") {
      e.preventDefault();
      const dir = e.shiftKey ? "redo" : "undo";
      const entry = dir === "undo" ? history.undo() : history.redo();
      if (entry) actOut(entry, dir);
      return;
    }
    // ← / → step to the previous / next image in Grid and Loupe (Survey has
    // its own handler, which also supports ⇧ to add to the comparison).
    if (
      (e.key === "ArrowLeft" || e.key === "ArrowRight") &&
      !e.metaKey &&
      !e.ctrlKey &&
      !e.altKey &&
      !e.shiftKey &&
      viewMode !== "survey"
    ) {
      const dir = e.key === "ArrowRight" ? 1 : -1;
      const lastImage = (viewMode === "grid" ? gridImageCount() : albumImageCount()) - 1;
      // Unstacked (every duplicate its own tile): step through each photo.
      if (photoFilter.flat) {
        const id = nextShownPhoto(activePhoto, dir, lastImage, photoFilter.showPhoto);
        if (id !== null) {
          e.preventDefault();
          selectGridPhoto(id, "single");
          if (viewMode === "grid") setGridScrollTarget({ id, n: Date.now(), block: "nearest" });
        }
        return;
      }
      // Skip photos the filter bar hides (no ghost selection).
      const n = nextShown(
        selectedGridTile,
        e.key === "ArrowRight" ? 1 : -1,
        // The grid shows the sample set; Loupe's filmstrip the whole album.
        (viewMode === "grid" ? gridImageCount() : albumImageCount()) - 1,
        photoFilter.showImage,
      );
      if (n !== null) {
        e.preventDefault();
        if (viewMode === "grid") {
          selectInGrid(n, "single");
          setGridScrollTarget({ id: n, n: Date.now(), block: "nearest" });
        } else changeImage(n);
      }
      return;
    }
    // The grid's tiles in order, as photo ids: one per image when stacked,
    // every duplicate when unstacked; only the ones the filter bar shows.
    const visibleTiles = () =>
      gridImageIds()
        .flatMap((id) => tilesOf(id, photoFilter.flat))
        .filter((id) => (photoFilter.flat ? photoFilter.showPhoto(id) : photoFilter.showImage(id)));
    // The tile the selection sits on.
    const currentTile = photoFilter.flat ? activePhoto : selectedGridTile;
    const selectTile = (id: number) =>
      photoFilter.flat ? selectGridPhoto(id, "single") : selectInGrid(id, "single");
    // ⇧ + arrows in Grid grow / shrink a range from the primary photo (the
    // anchor, as with ⇧-click): ← / → by one tile, ↑ / ↓ by one row.
    if (
      e.key.startsWith("Arrow") &&
      e.shiftKey &&
      !e.metaKey &&
      !e.ctrlKey &&
      !e.altKey &&
      !e.defaultPrevented &&
      viewMode === "grid"
    ) {
      e.preventDefault();
      const visible = visibleTiles();
      const cols = zoomToCols(zoom);
      const step =
        e.key === "ArrowRight"
          ? 1
          : e.key === "ArrowLeft"
            ? -1
            : e.key === "ArrowDown"
              ? cols
              : -cols;
      // Start from the anchor unless a range is already being extended.
      const extending =
        gridRangeEndRef.current !== currentTile &&
        visible.includes(gridRangeEndRef.current) &&
        gridSelection.has(imageOf(gridRangeEndRef.current));
      const from = extending ? gridRangeEndRef.current : currentTile;
      const pos = visible.indexOf(from);
      const end = pos < 0 ? undefined : visible[pos + step];
      if (end === undefined) return;
      gridRangeEndRef.current = end;
      const a = visible.indexOf(currentTile);
      const b = pos + step;
      const range = a < 0 ? [end] : visible.slice(Math.min(a, b), Math.max(a, b) + 1);
      setGridSelection(new Set([selectedGridTile, ...range.map(imageOf)]));
      setGridScrollTarget({ id: end, n: Date.now(), block: "nearest" });
      return;
    }
    // ⌥↑ / ⌥↓ in Grid: page up / down, a screenful of rows at a time.
    if (
      (e.key === "ArrowUp" || e.key === "ArrowDown") &&
      e.altKey &&
      !e.metaKey &&
      !e.ctrlKey &&
      !e.shiftKey &&
      viewMode === "grid"
    ) {
      e.preventDefault();
      const visible = visibleTiles();
      const cols = zoomToCols(zoom);
      // Rows that fit in the grid's viewport, from a rendered tile.
      const tile = document.querySelector<HTMLElement>("[data-tile-id]");
      let scroller = tile?.parentElement ?? null;
      while (scroller && scroller.scrollHeight <= scroller.clientHeight) scroller = scroller.parentElement;
      const rowH = tile ? tile.getBoundingClientRect().height + 8 : 0;
      const rows = scroller && rowH ? Math.max(1, Math.floor(scroller.clientHeight / rowH)) : 3;
      const pos = visible.indexOf(currentTile);
      const target = (pos < 0 ? 0 : pos) + cols * rows * (e.key === "ArrowDown" ? 1 : -1);
      const n = visible[Math.max(0, Math.min(visible.length - 1, target))];
      if (n === undefined || n === currentTile) return;
      selectTile(n);
      gridRangeEndRef.current = n;
      setGridScrollTarget({ id: n, n: Date.now(), block: "nearest" });
      return;
    }
    // ↑ / ↓ in Grid move the selection one row up / down (instead of scrolling
    // the grid), over the tiles the filter bar leaves visible.
    if (
      (e.key === "ArrowUp" || e.key === "ArrowDown") &&
      !e.metaKey &&
      !e.ctrlKey &&
      !e.altKey &&
      !e.shiftKey &&
      !e.defaultPrevented &&
      viewMode === "grid"
    ) {
      e.preventDefault();
      const visible = visibleTiles();
      const pos = visible.indexOf(currentTile);
      const step = zoomToCols(zoom) * (e.key === "ArrowDown" ? 1 : -1);
      const n = pos < 0 ? visible[0] : visible[pos + step];
      if (n === undefined || n === currentTile) return;
      selectTile(n);
      gridRangeEndRef.current = n;
      setGridScrollTarget({ id: n, n: Date.now(), block: "nearest" });
      return;
    }
    if (!e.metaKey && !e.ctrlKey && !e.altKey && /^[0-5]$/.test(e.key)) {
      const ids = viewMode === "grid" ? [...gridSelection].sort((x, y) => x - y) : [activePhoto];
      rateImages(ids, Number(e.key));
    }
  };
  useEffect(() => {
    const h = (e: KeyboardEvent) => keyHandler.current(e);
    window.addEventListener("keydown", h);
    return () => window.removeEventListener("keydown", h);
  }, []);

  // From a segment's ⋯ menu (`seg`): runs on just that segment's photos (the
  // AI edit's profile lands on those only), and its card is tagged with what
  // ran (`label`, or the AI profile for an edit).
  const startAction = (action: AIAction, seg?: SegmentRef, label?: string) => {
    setActiveModal(null);
    setSegmentRun(null);
    setActionStatuses((s) => ({ ...s, [action]: "running" }));
    window.setTimeout(() => {
      // AI Edit applies the AI Profile picked in Edit Preferences to every
      // photo, so Loupe's Editing panel shows it (one Undo step).
      if (action === "edit") {
        const h = historyRef.current;
        const profile = getEditPrefs().profile;
        const idx = AI_PROFILE_NAMES.indexOf(profile);
        const key = sliderKey("edit", "", "AI Profile");
        const images = seg ? seg.images : Array.from({ length: albumImageCount() }, (_, i) => i);
        if (idx >= 0 && images.length)
          h.record({
            kind: "change",
            op: "AI Profile",
            value: profile,
            view: "grid",
            tool: "edit",
            images,
            effects: images.map((i) => ({
              image: i,
              key,
              prev: h.getValue(i, key),
              next: idx,
            })),
          });
      }
      if (seg) {
        const tag = action === "edit" ? `AI profile: ${getEditPrefs().profile}` : (label ?? "");
        markSegmentApplied(albumName, seg.key, action, tag);
        showToast(`“${seg.name}”: ${tag} · ${photos(seg.images)}`);
      }
      setActionStatuses((s) => ({ ...s, [action]: "complete" }));
      setActiveResultsTab(action);
      // Jump to the matching tab + AI Culling/Editing/Retouching panel.
      setAppTab(action === "cull" ? "cull" : "enhance");
      setActiveRail(railForAction(layout, action));
      setGridPanelOpen(true);
    }, ACTION_RUN_DURATION_MS);
  };
  // Restart: back to "not run yet" — the panel shows its settings again
  // (keeping the previous choices) so they can be changed and re-run.
  const resetAction = (action: AIAction) => setActionStatuses((s) => ({ ...s, [action]: "idle" }));

  // Survey / Loupe: show a specific photo of a duplicate set. Moving to another
  // image is recorded as album navigation, like changeImage.
  const selectPhoto = (id: number) => {
    changeImage(imageOf(id));
    setDupState({ image: imageOf(id), dup: dupOf(id) });
    // Unstacked filmstrip: the selection starts at this very photo.
    if (photoFilter.flat) setGridSelection(new Set([id]));
  };
  // Unstacked: a duplicate's own tile (grid, or ← / → anywhere).
  const selectGridPhoto = (id: number, mode: "single" | "toggle" | "range") => {
    if (viewMode !== "grid") return selectPhoto(id);
    selectInGrid(imageOf(id), mode);
    if (mode === "single") setDupState({ image: imageOf(id), dup: dupOf(id) });
  };

  const openInLoupe = (i: number) => {
    if (viewMode !== "loupe")
      history.record({
        kind: "nav",
        op: "View",
        value: VIEW_LABEL.loupe,
        from: { view: viewMode, image: i },
        to: { view: "loupe", image: i },
      });
    setSelectedGridTile(i);
    setViewMode("loupe");
  };

  // Key Faces clicked in the grid panel → Loupe on that photo, zoomed to the face.
  const openInLoupeRef = useRef(openInLoupe);
  openInLoupeRef.current = openInLoupe;
  const gridTileRef = useRef(selectedGridTile);
  gridTileRef.current = selectedGridTile;
  useEffect(() => {
    setOpenFaceHandler((k) => {
      setPendingFace(k);
      openInLoupeRef.current(gridTileRef.current);
    });
    return () => setOpenFaceHandler(null);
  }, []);

  // ---- Right-click photo menu (same menu in every tab and view) ----
  const showToast = useCullStore((st) => st.showToast);
  const [flagged, setFlagged] = useState<Set<number>>(() => new Set());
  const [highlighted, setHighlighted] = useState<Set<number>>(() => new Set());
  const copiedEdits = useCopiedEdits();
  // Image whose edits ⌘C is about to copy, while the settings modal asks.
  const [copyFrom, setCopyFrom] = useState<number | null>(null);
  const copyEditsFrom = (image: number) => {
    const s = getSyncSettings();
    if (s.askOnCopy) setCopyFrom(image);
    else {
      setCopiedEdits({ image, settings: s });
      showToast("Edit settings copied");
    }
  };
  // Paste = Sync from the copied photo, with the settings chosen at copy time.
  const pasteEditsTo = (ids: number[]) => {
    const clip = getCopiedEdits();
    if (!clip) return;
    const targets = [...new Set(ids)].filter((i) => i !== clip.image);
    if (targets.length === 0) return;
    const effects = syncEffects(history, clip.image, targets, syncMatcher(clip.settings));
    if (effects.length > 0)
      history.record({
        kind: "change",
        op: "Paste",
        value: `Settings from ${imageName(imageOf(clip.image))}`,
        view: viewMode,
        tool: "edit",
        images: targets,
        effects,
      });
    showToast(`Edit settings pasted to ${photos(targets)}`);
  };
  const retouching =
    activeRail === "retouch" ||
    (lastLoupeRail !== null && ["retouch", "background", "patch"].includes(lastLoupeRail));
  const menuTab: MenuTab = appTab === "cull" ? "Culling" : retouching ? "Retouching" : "Editing";
  const photos = (ids: number[]) => (ids.length === 1 ? "1 photo" : `${ids.length} photos`);
  const photoMenu: PhotoMenuApi = {
    tab: menuTab,
    view: viewMode,
    selection: gridSelection,
    flagged,
    highlighted,
    busy: Object.values(actionStatuses).some((st) => st === "running"),
    surveyAvailable: actionStatuses.cull === "complete",
    canPaste: copiedEdits !== null,
    prepare: (id) => {
      if (!gridSelection.has(id)) selectInGrid(id, "single");
    },
    rate: rateImages,
    ratingOf,
    toggleFlag: (ids) =>
      setFlagged((prev) => {
        const next = new Set(prev);
        const all = ids.every((i) => prev.has(i));
        ids.forEach((i) => (all ? next.delete(i) : next.add(i)));
        return next;
      }),
    toggleHighlight: (ids) => {
      const all = ids.every((i) => highlighted.has(i));
      setHighlighted((prev) => {
        const next = new Set(prev);
        ids.forEach((i) => (all ? next.delete(i) : next.add(i)));
        return next;
      });
      showToast(
        all ? `Removed ${photos(ids)} from Highlights` : `Added ${photos(ids)} to Highlights`,
      );
    },
    openFullscreen: () => showToast("Open in Fullscreen"),
    clone: (ids) => showToast(`Cloned ${photos(ids)}`),
    openLoupe: (id) => openInLoupe(imageOf(id)),
    openSurvey: (id) => {
      changeView("survey");
      setSelectedGridTile(imageOf(id));
    },
    rotate: (ids, dir) => showToast(`Rotated ${photos(ids)} ${dir}`),
    copyEdits: (id) => copyEditsFrom(id),
    pasteEdits: pasteEditsTo,
    exportTo: (ids, target) => showToast(`Exporting ${photos(ids)} to ${target}`),
    reveal: () => showToast("Revealed in Finder"),
    setAlbumCover: () => showToast("Album cover updated"),
    editCaptureTime: () => showToast("Edit Capture Time"),
    reportIssue: () => showToast(`Report AI issues · ${menuTab}`),
    remove: (ids) => showToast(`Delete ${photos(ids)}`),
  };
  // One stable object for the context, reading the latest values on access:
  // otherwise every render (each slider tick) re-renders every photo's
  // right-click menu — ~600 of them in the filmstrip.
  const photoMenuRef = useRef(photoMenu);
  photoMenuRef.current = photoMenu;
  const stablePhotoMenu = useMemo(
    () =>
      new Proxy({} as PhotoMenuApi, {
        get: (_, k) => photoMenuRef.current[k as keyof PhotoMenuApi],
      }),
    [],
  );

  // What the grid, filmstrip and duplicates strip show. Duplicates only
  // stack in Culling while Cull Filters are on (a stack shows if any of its
  // photos passes); otherwise every photo is checked on its own.
  // Search bar + AI sections / quick sets: one more filter on top of the bar's.
  const albumGenre = useCullStore((s) => s.albums.find((a) => a.name === albumName)?.genre);
  const albumSearch = useAlbumSearch({
    album: albumName,
    scope: filterScope,
    ctx: { ratingOf, flagged, history, subjects },
    total: albumImageCount(),
    sectionsEnabled: albumGenre === "Weddings",
  });
  const setSearch = (patch: Parameters<typeof updateTabSearch>[2]) =>
    updateTabSearch(albumName, filterScope, patch);
  const selectedImages = viewMode === "grid" ? [...gridSelection] : [];

  const photoFilter = makeFilterApi(
    filters,
    {
      ratingOf,
      flagged,
      history,
      subjects,
      scope: albumSearch.scopePredicate,
      search: albumSearch.chipsPredicate,
      match: albumSearch.match,
    },
    appTab === "cull" && actionStatuses.cull === "complete" && filters.cull.size > 0,
    albumImageCount(),
    // Duplicates aren't stacked (each is its own tile) in Edit & Retouch, and
    // in Culling while Cull Filters are off — so both tabs show every photo.
    actionStatuses.cull === "complete" && (appTab !== "cull" || filters.cull.size === 0),
  );
  // The list (segments) icon. A wedding album asks which segments to organise
  // into the first time its list view opens (a setup step); clicking the icon
  // again while the list view shows reopens it to change them.
  const [segmentSetupOpen, setSegmentSetupOpen] = useState(false);
  // A segment's ⋯ action in progress: its settings modal (or Export) is open.
  const [segmentRun, setSegmentRun] = useState<{
    action: SegmentAction;
    seg: SegmentRef;
  } | null>(null);
  const showList = () => {
    setGridLayout("grouped");
    if (viewMode !== "grid") changeView("grid");
  };
  const openList = () => {
    const inList = viewMode === "grid" && gridLayout === "grouped";
    if (albumSearch.sectionsEnabled && (!albumSearch.segmentsSetUp || inList))
      setSegmentSetupOpen(true);
    else showList();
  };

  // The search bar and the filter bar share state: the filter bar's flag,
  // ratings, labels, people, Edit Status and More show in the field as chips,
  // and picking one of those in search ticks it in the filter bar.
  // The segment the grid is scoped to (from a segment's ⋯ action) shows first.
  const scopeName =
    albumSearch.scope.type === "section"
      ? WEDDING_SECTIONS.find((x) => x.id === (albumSearch.scope as { id: string }).id)?.name
      : albumSearch.scope.type === "quickset"
        ? albumSearch.rawQuickSets.find((q) => q.id === (albumSearch.scope as { id: string }).id)
            ?.name
        : undefined;
  const scopeChips: ShownChip[] =
    albumSearch.scope.type !== "all" && scopeName
      ? [
          {
            id: SCOPE_CHIP,
            raw: scopeName,
            term: { kind: "section", id: albumSearch.scope.id, name: scopeName },
            join: "and",
            label: scopeName,
            category: "Segment",
            filter: true,
          },
        ]
      : [];
  const shownChips: ShownChip[] = [
    ...scopeChips,
    ...filterChips(filters, toPeople(subjects)),
    ...albumSearch.chips,
  ];
  // What the grid shows (filters + search), for the count and Save segment.
  const shownImages = () => {
    const out: number[] = [];
    for (let image = 0; image < albumImageCount(); image++)
      if (photoFilter.showImage(image)) out.push(image);
    return out;
  };
  const searchBar = (
    <SearchBar
      chips={shownChips}
      onAddTerm={(raw, term) => {
        const patch = termToFilters(term, filters);
        if (patch) return updateFilters(filterScope, patch);
        const id = `chip-${Date.now()}-${albumSearch.chips.length}`;
        setSearch({ chips: [...albumSearch.chips, { id, raw, term, join: "and" }] });
      }}
      isTermOn={(term) => termIsOn(term, filters)}
      onRemoveTerm={(term) => {
        const patch = termOffFilters(term, filters);
        if (patch) updateFilters(filterScope, patch);
      }}
      onRemoveChip={(id) => {
        if (id === SCOPE_CHIP) setSearch({ scope: { type: "all" } });
        else if (isFilterChip(id)) updateFilters(filterScope, clearFilterChip(id, filters));
        else setSearch({ chips: albumSearch.chips.filter((c) => c.id !== id) });
      }}
      onClear={() => {
        updateFilters(filterScope, CLEARED_CHIP_FILTERS);
        setSearch({ chips: [], scope: { type: "all" } });
      }}
      match={albumSearch.match}
      onMatchChange={(match) => setSearch({ match })}
      parseContext={albumSearch.parseContext}
      catalog={albumSearch.catalog}
      status={albumSearch.status}
      pendingTexts={albumSearch.pending}
      weakTexts={albumSearch.weak}
      resultCount={shownChips.length ? shownImages().length : null}
      suggestions={albumSearch.suggestions}
      placeholder={`Search in ${albumName}`}
      // On the top bar it's centred; in the view bar it sits left, full width.
      align={combinedRail ? "center" : "start"}
      // PARKED: Save segment (saving search/filters) is off for now.
      /* onSaveSegment={(name) => {
        const images = shownImages();
        addQuickSet(albumName, {
          id: `qs-${Date.now()}`,
          name,
          images,
          query: shownChips.map((c) => c.label ?? c.raw),
          createdAt: Date.now(),
        });
        // Show it where segments live: the list view, unfiltered.
        updateFilters(filterScope, CLEARED_CHIP_FILTERS);
        setSearch({ chips: [], scope: { type: "all" } });
        setGridLayout("grouped");
        if (viewMode !== "grid") changeView("grid");
        showToast(`Saved “${name}” · ${photos(images)}`);
      }} */
    />
  );
  // Filter row, rendered inside each view above the image area: view toggles,
  // search, filters; AI sections and quick sets underneath. With the "Search
  // on top bar" flag the search moves to the AppBar and the filters sit
  // upfront here.
  const viewBar = (
    <ViewBar
      tab={appTab}
      viewMode={viewMode}
      onChangeViewMode={changeView}
      gridLayout={gridLayout}
      onChangeGridLayout={setGridLayout}
      filtersOpen={filtersOpen}
      onToggleFilters={() => setFiltersOpen((v) => !v)}
      cullComplete={actionStatuses.cull === "complete"}
      filtersInline={combinedRail}
      // onListClick={openList} // parked with the list (segments) view switcher
      search={combinedRail ? undefined : searchBar}
      searchApplied={shownChips.length > 0}
    />
  );

  // List view: AI sections (weddings) and the user's own segments as cards,
  // then Add Segment.
  // Acting on a segment (PRD "acting on a set"): the view narrows to the
  // segment in the action's mode, and that mode's usual settings modal opens,
  // labelled as this segment's own. Start runs it on those photos only.
  // Export opens its own modal.
  // One segment per photo (albumSearch.segmentOfImage): a segment's photos.
  const inSegment = (type: "section" | "quickset", id: string) => (image: number) => {
    const seg = albumSearch.segmentOfImage(image);
    return seg?.type === type && seg.id === id;
  };
  const segmentImages = (type: "section" | "quickset", id: string) =>
    Array.from({ length: albumImageCount() }, (_, i) => i).filter(inSegment(type, id));
  const runOnSegment = (action: SegmentAction, seg: SegmentRef) => {
    setSegmentRun({ action, seg });
    if (action === "export") return;
    updateTabSearch(albumName, action === "cull" ? "cull" : "edit", { scope: seg.scope });
    const tab: AppTab = action === "cull" ? "cull" : "enhance";
    if (appTab !== tab) changeTab(tab);
    setGridLayout("tiles");
    if (viewMode !== "grid") changeView("grid");
    setActiveModal(action);
  };
  const closeActionModal = () => {
    setActiveModal(null);
    setSegmentRun(null);
  };
  const sectionGroups: GridGroup[] = !albumSearch.sectionsEnabled
    ? []
    : albumSearch.sections == null
      ? [
          {
            id: "organising",
            title: "All photos",
            has: () => true,
            status: (
              <span className="flex items-center gap-1.5">
                <Spinner size={10} />
                {albumSearch.sectionsStatus}
              </span>
            ),
          },
        ]
      : albumSearch.sections.map((sec) => ({
          id: `sec-${sec.id}`,
          title: sec.name,
          draggable: true,
          has: inSegment("section", sec.id),
          tags: <SegmentTags applied={albumSearch.applied[`sec-${sec.id}`]} />,
          actions: (
            <SegmentMenu
              name={sec.name}
              selectedCount={selectedImages.length}
              hidden={tethered ? ["cull"] : []}
              onAction={(a) =>
                runOnSegment(a, {
                  key: `sec-${sec.id}`,
                  name: sec.name,
                  scope: { type: "section", id: sec.id },
                  images: segmentImages("section", sec.id),
                })
              }
              onMoveHere={() => {
                moveToSection(albumName, selectedImages, selectedImages.map(photoSample), sec.id);
                showToast(`Moved ${photos(selectedImages)} to ${sec.name}`);
              }}
              onDelete={() => {
                const n = sec.count;
                removeSection(albumName, sec.id);
                showToast(
                  n
                    ? `Deleted “${sec.name}” · its ${n === 1 ? "photo is" : `${n} photos are`} now Unassigned`
                    : `Deleted “${sec.name}”`,
                );
              }}
            />
          ),
        }));
  const userGroups: GridGroup[] = albumSearch.rawQuickSets.map((q) => {
    return {
      id: q.id,
      draggable: true,
      title:
        renamingSegment === q.id ? (
          <SegmentNameInput
            initial={q.name}
            className="h-6! w-56"
            onDone={(name) => {
              if (name) updateQuickSet(albumName, q.id, (x) => ({ ...x, name }));
              setRenamingSegment(null);
            }}
          />
        ) : (
          q.name
        ),
      has: inSegment("quickset", q.id),
      tags: <SegmentTags applied={albumSearch.applied[q.id]} />,
      keepWhenEmpty: true,
      emptyHint:
        q.images.length === 0
          ? "No photos yet. Select photos, then use this segment’s ⋯ menu to move them in."
          : "No photos in this segment match the current search or filters.",
      actions: (
        <SegmentMenu
          name={q.name}
          selectedCount={selectedImages.length}
          hidden={tethered ? ["cull"] : []}
          onAction={(a) =>
            runOnSegment(a, {
              key: q.id,
              name: q.name,
              scope: { type: "quickset", id: q.id },
              images: segmentImages("quickset", q.id),
            })
          }
          onMoveHere={() => {
            moveToQuickSet(albumName, q.id, selectedImages);
            showToast(`Moved ${photos(selectedImages)} to “${q.name}”`);
          }}
          onRename={() => setRenamingSegment(q.id)}
          onDelete={() => {
            deleteQuickSet(albumName, q.id);
            showToast(`Deleted “${q.name}”`);
          }}
        />
      ),
    };
  });
  // Photos that fall under nothing still need a home: with AI sections, the
  // ones no section fits (or whose section was deleted); without, the ones in
  // none of the user's segments. Hidden when empty.
  const restGroup: GridGroup[] = albumSearch.sectionsEnabled
    ? albumSearch.sections == null
      ? []
      : [
          {
            id: "unassigned",
            title: "Unassigned",
            has: (image: number) => !albumSearch.segmentOfImage(image),
          },
        ]
    : [
        {
          id: "rest",
          title: userGroups.length ? "Unassigned" : "All photos",
          has: (image: number) => !albumSearch.segmentOfImage(image),
        },
      ];
  // The user's order (drag a card's handle); cards it doesn't list yet (a new
  // segment) keep their place after the ordered ones. Unassigned stays last.
  const orderedGroups = (() => {
    const order = albumSearch.segmentOrder;
    const rank = (id: string, k: number) => {
      const at = order.indexOf(id);
      return at >= 0 ? at : order.length + k;
    };
    return [...sectionGroups, ...userGroups]
      .map((g, k) => ({ g, r: rank(g.id, k) }))
      .sort((a, b) => a.r - b.r)
      .map(({ g }) => g);
  })();
  const reorderGroups = (dragId: string, targetId: string, place: GroupDropPlace) => {
    const ids = orderedGroups.filter((g) => g.draggable).map((g) => g.id);
    const without = ids.filter((id) => id !== dragId);
    const at = without.indexOf(targetId);
    if (at < 0) return;
    without.splice(place === "before" ? at : at + 1, 0, dragId);
    setSegmentOrder(albumName, without);
  };
  const segmentGroups = gridLayout === "grouped" ? [...orderedGroups, ...restGroup] : undefined;
  // Add Segment is parked for now (its name field was too wide to type into
  // comfortably). Segments can still be made with Save segment in search.
  /*
  const addSegment = (
    <AddSegment
      selectedCount={selectedImages.length}
      onCreate={(name) => {
        addQuickSet(albumName, {
          id: `qs-${Date.now()}`,
          name,
          images: selectedImages,
          query: [],
          createdAt: Date.now(),
        });
        showToast(
          selectedImages.length
            ? `Created “${name}” with ${photos(selectedImages)}`
            : `Created “${name}”`,
        );
      }}
    />
  );
  */

  // A filter change that hides the current photo moves the selection to the
  // first photo still shown, so it never sits on a hidden one.
  const reselectRef = useRef(() => {});
  reselectRef.current = () => {
    const last = (viewMode === "grid" ? gridImageCount() : albumImageCount()) - 1;
    if (photoFilter.flat) {
      if (photoFilter.showPhoto(activePhoto)) return;
      const id = nextShownPhoto(-1, 1, last, photoFilter.showPhoto);
      if (id !== null) selectGridPhoto(id, "single");
      return;
    }
    if (photoFilter.showImage(selectedGridTile)) return;
    const n = nextShown(-1, 1, last, photoFilter.showImage);
    if (n === null) return;
    if (viewMode === "grid") selectInGrid(n, "single");
    else changeImage(n);
  };
  useEffect(() => reselectRef.current(), [filters]);

  // ---- Photo menu keyboard shortcuts (the keys shown in the right-click menu) ----
  // Grid acts on the selection; Loupe / Survey on the photo in view. Skipped
  // while a modal, dialog or menu is open. A ref keeps the handlers current.
  const cullKeysRef = useRef({
    photoMenu,
    viewMode,
    changeView,
    gridSelection,
    activePhoto,
    blocked: false,
  });
  cullKeysRef.current = {
    photoMenu,
    viewMode,
    changeView,
    gridSelection,
    activePhoto,
    blocked: !!activeModal || shortcutsOpen || settingsOpen || importDialogOpen,
  };
  useShortcuts(() => {
    const cull = appTab === "cull";
    const act = (fn: (k: typeof cullKeysRef.current, ids: number[]) => void) => () => {
      const k = cullKeysRef.current;
      if (k.blocked || document.querySelector('[role="dialog"],[role="alertdialog"],[role="menu"]'))
        return;
      const ids =
        k.viewMode === "grid" ? [...k.gridSelection].sort((x, y) => x - y) : [k.activePhoto];
      fn(k, ids);
    };
    const sc = (id: string, key: string, label: string, run: () => void, mod = false) => ({
      id: `menu.${id}`,
      combo: { key, mod },
      label,
      section: cull ? "Cull" : "Edit",
      run,
    });
    // Views keys follow the Keyboard Shortcuts modal (dropped when unbound).
    const mapped = (id: string, mapId: string, label: string, run: () => void) => {
      const combo = comboFromMapKey(mapKeys.keys[mapId] ?? "");
      return combo
        ? [{ id: `menu.${id}`, combo, label, section: cull ? "Cull" : "Edit", run }]
        : [];
    };
    return [
      sc(
        "flag",
        "d",
        "Flag Image",
        act((k, ids) => k.photoMenu.toggleFlag(ids)),
      ),
      sc(
        "highlight",
        "y",
        "Add to Highlights",
        act((k, ids) => k.photoMenu.toggleHighlight(ids)),
      ),
      ...mapped(
        "loupe",
        "loupeView",
        "Open in Loupe View",
        act((k, ids) => k.viewMode !== "loupe" && k.photoMenu.openLoupe(ids[0])),
      ),
      ...(cull
        ? []
        : [
            sc(
              "clone",
              "'",
              "Clone Image",
              act((k, ids) => k.photoMenu.clone(ids)),
              true,
            ),
          ]),
      ...mapped(
        "survey",
        "surveyMode",
        "Open in Survey Mode",
        act(
          (k, ids) =>
            cull &&
            k.viewMode !== "survey" &&
            k.photoMenu.surveyAvailable &&
            k.photoMenu.openSurvey(ids[0]),
        ),
      ),
      sc(
        "fullscreen",
        "f",
        "Open in Fullscreen",
        act((k, ids) => k.photoMenu.openFullscreen(ids[0])),
      ),
      sc(
        "rotateLeft",
        "[",
        "Rotate Image Left",
        act((k, ids) => k.photoMenu.rotate(ids, "left")),
        true,
      ),
      sc(
        "rotateRight",
        "]",
        "Rotate Image Right",
        act((k, ids) => k.photoMenu.rotate(ids, "right")),
        true,
      ),
      sc(
        "delete",
        "backspace",
        "Delete Image",
        act((k, ids) => !k.photoMenu.busy && k.photoMenu.remove(ids)),
      ),
    ];
  }, [appTab, mapKeys.keys]);
  // G: back to Grid from Loupe / Survey (every tab). Key follows the modal.
  useShortcuts(
    () => [
      {
        id: "view.grid",
        combo: comboFromMapKey(mapKeys.keys.gridView ?? "") ?? { key: "" },
        label: "Go to Grid",
        section: "View",
        run: () => {
          const k = cullKeysRef.current;
          if (k.blocked || k.viewMode === "grid") return;
          if (document.querySelector('[role="dialog"],[role="alertdialog"],[role="menu"]')) return;
          k.changeView("grid");
        },
      },
    ].filter((sh) => sh.combo.key),
    [mapKeys.keys],
  );

  // Drawer ( / ), Select none (⌘D) and Select all (⌘A), in Grid and Loupe.
  const [loupeDrawerToggle, setLoupeDrawerToggle] = useState(0);
  const navKeysRef = useRef({ viewMode, selectedGridTile, activePhoto, photoFilter });
  navKeysRef.current = { viewMode, selectedGridTile, activePhoto, photoFilter };
  useShortcuts(() => {
    const guard = (fn: () => void) => () => {
      if (cullKeysRef.current.blocked) return;
      if (document.querySelector('[role="dialog"],[role="alertdialog"],[role="menu"]')) return;
      fn();
    };
    const list = [
      {
        id: "nav.drawer",
        combo: comboFromMapKey(mapKeys.keys.drawer ?? ""),
        label: "Show/Hide the right drawer",
        run: guard(() => {
          const { viewMode: v } = navKeysRef.current;
          if (v === "grid") setGridPanelOpen((o) => !o);
          else if (v === "loupe") setLoupeDrawerToggle((n) => n + 1);
        }),
      },
      {
        id: "nav.selectNone",
        combo: comboFromMapKey(mapKeys.keys.selectNone ?? ""),
        label: "Select none",
        // The current photo stays the primary; everything else is dropped.
        // Unstacked Loupe: the filmstrip selection holds photo ids.
        run: guard(() => {
          const { viewMode: v, photoFilter: pf, selectedGridTile: tile, activePhoto: photo } = navKeysRef.current;
          setGridSelection(new Set([pf.flat && v === "loupe" ? photo : tile]));
        }),
      },
      {
        id: "nav.selectAll",
        combo: { key: "a", mod: true },
        label: "Select all",
        run: guard(() => {
          const { viewMode: v, photoFilter: pf, selectedGridTile: tile, activePhoto: photo } = navKeysRef.current;
          if (v === "survey") return;
          // Unstacked Loupe: the filmstrip selection holds photo ids.
          const byPhoto = pf.flat && v === "loupe";
          // Every image the filter bar shows.
          const ids = gridImageIds()
            .flatMap((id) => tilesOf(id, pf.flat))
            .filter((id) => (pf.flat ? pf.showPhoto(id) : pf.showImage(id)))
            .map((id) => (byPhoto ? id : imageOf(id)));
          setGridSelection(new Set([byPhoto ? photo : tile, ...ids]));
        }),
      },
    ];
    return list
      .filter((x) => x.combo)
      .map((x) => ({ ...x, combo: x.combo!, section: "Navigation" }));
  }, [mapKeys.keys]);

  // Tool tabs (Crop, Masking, Retouch's Subject / Background / Patch) work
  // from any tab and view: they go to Edit & Retouch, open Loupe on the
  // current image and open the tool. Keys follow the Keyboard Shortcuts modal.
  const toolKeysRef = useRef({
    appTab,
    viewMode,
    selectedGridTile,
    lastLoupeRail,
    changeTab,
    openInLoupe,
  });
  toolKeysRef.current = {
    appTab,
    viewMode,
    selectedGridTile,
    lastLoupeRail,
    changeTab,
    openInLoupe,
  };
  useShortcuts(
    () =>
      TOOL_TAB_SHORTCUTS.flatMap(({ id, rail, label }) => {
        const combo = comboFromMapKey(mapKeys.keys[id] ?? "");
        if (!combo) return [];
        return [
          {
            id: `tool.${rail}`,
            combo,
            label,
            section: "Navigation",
            run: () => {
              const k = toolKeysRef.current;
              if (cullKeysRef.current.blocked) return;
              if (document.querySelector('[role="dialog"],[role="alertdialog"],[role="menu"]'))
                return;
              // Crop / Masking already open: the same key goes back to the sliders.
              const open =
                k.appTab === "enhance" && k.viewMode === "loupe" && k.lastLoupeRail === rail;
              if (open && (rail === "crop" || rail === "mask")) {
                setRailRequest({ key: "edit", n: Date.now() });
                return;
              }
              if (k.appTab !== "enhance") k.changeTab("enhance");
              if (k.viewMode !== "loupe") k.openInLoupe(k.selectedGridTile);
              setRailRequest({ key: rail, n: Date.now() });
            },
          },
        ];
      }),
    [mapKeys.keys],
  );

  return (
    <PhotoMenuContext.Provider value={stablePhotoMenu}>
      <PhotoFilterContext.Provider value={photoFilter}>
        <AlbumHistoryContext.Provider value={history}>
          {/* Renders edited thumbnails (filmstrip / grid / duplicates) for real. */}
          <EditedThumbsSync />
          <>
            <div className="flex h-screen flex-col bg-[#1a1a1a] text-neutral-300 font-sans select-none text-[13px]">
              {actionStatuses.cull === "complete" && <FaceDetectionRunner />}
              <SemanticIndexRunner />
              <TetherSetupModal />
              <AppBar
                tab={appTab}
                onChangeTab={(tab) => {
                  changeTab(tab);
                  // Tethered album: clicking Edit & Retouch always lands on its Grid.
                  if (tethered && tab === "enhance") {
                    if (viewMode !== "grid") setGridSelection(new Set([selectedGridTile]));
                    setRailRequest(null);
                    setViewMode("grid");
                  }
                }}
                tabs={tethered ? ["tether", "enhance"] : undefined}
                onHome={onHome}
                albumName={albumName}
                onAdd={onAdd}
                onOpenSettings={() => setSettingsOpen(true)}
                onCreateGallery={() => showToast("Create Gallery is coming soon")}
                center={combinedRail ? searchBar : undefined}
              />

              <div className="relative flex min-h-0 flex-1 overflow-hidden">
                {/* Speed edit HUD anchor: floats above the bottom bar, any view. */}
                <div
                  data-quick-edit-hud-host
                  className="pointer-events-none absolute inset-x-0 bottom-13 z-30 h-10"
                />
                {viewMode === "grid" && (
                  <GridView
                    activePhoto={activePhoto}
                    onSelectPhoto={selectGridPhoto}
                    viewBar={viewBar}
                    layout={layout}
                    tab={appTab}
                    combinedRail={combinedRail}
                    activeRail={activeRail}
                    onSelectRail={selectGridRail}
                    panelOpen={gridPanelOpen}
                    selectedGridTile={selectedGridTile}
                    gridSelection={gridSelection}
                    onSelectInGrid={selectInGrid}
                    gridScrollTarget={gridScrollTarget}
                    actionStatuses={actionStatuses}
                    zoom={zoom}
                    setZoom={setZoom}
                    onAction={setActiveModal}
                    onStartAction={startAction}
                    onResetAction={resetAction}
                    onOpenInLoupe={openInLoupe}
                    ratingFilter={ratingFilter}
                    onToggleRating={toggleRatingFilter}
                    ratings={ratings}
                    cullMode={cullMode}
                    groups={segmentGroups}
                    onReorderGroups={reorderGroups}
                  />
                )}
                {viewMode === "loupe" && (
                  <LoupeView
                    viewBar={viewBar}
                    key={appTab}
                    tab={appTab}
                    selectedIndex={selectedGridTile}
                    onSelectIndex={changeImage}
                    onSelectFilm={selectInFilmstrip}
                    selection={gridSelection}
                    dupIndex={dupIndex}
                    onSelectDup={(k) => setDupState({ image: selectedGridTile, dup: k })}
                    onSelectPhoto={selectPhoto}
                    railRequest={railRequest}
                    drawerToggle={loupeDrawerToggle}
                    lastRail={lastLoupeRail}
                    onRailChange={setLastLoupeRail}
                    onOpenShortcuts={openShortcutsFromLoupe}
                    onOpenSurvey={() => changeView("survey")}
                    onExit={() => changeView("grid")}
                    cullFiltersVisible={
                      actionStatuses.cull === "complete" && cullMode === "automated"
                    }
                    ai={{
                      actionStatuses,
                      activeResultsTab,
                      onSelectResultsTab: setActiveResultsTab,
                      onAction: setActiveModal,
                      ratingFilter,
                      onToggleRating: toggleRatingFilter,
                      cullFiltersVisible:
                        actionStatuses.cull === "complete" && cullMode === "automated",
                    }}
                    entryRail={activeRail}
                    ratings={ratings}
                    combinedRail={combinedRail}
                    onSwitchTab={switchTabFromRail}
                  />
                )}
                {viewMode === "survey" && (
                  <SurveyView
                    viewBar={viewBar}
                    selectedIndex={selectedGridTile}
                    dupIndex={dupIndex}
                    onSelectPhoto={selectPhoto}
                    onOpenInLoupe={openInLoupe}
                    zoom={zoom}
                    onZoomChange={setZoom}
                    cullComplete={actionStatuses.cull === "complete"}
                    cullFiltersVisible={
                      actionStatuses.cull === "complete" && cullMode === "automated"
                    }
                    ratings={ratings}
                    onOpenShortcuts={openShortcutsFromLoupe}
                    combinedRail={combinedRail}
                    onSwitchTab={switchTabFromRail}
                    ai={{
                      actionStatuses,
                      activeResultsTab,
                      onSelectResultsTab: setActiveResultsTab,
                      onAction: setActiveModal,
                      ratingFilter,
                      onToggleRating: toggleRatingFilter,
                      cullFiltersVisible:
                        actionStatuses.cull === "complete" && cullMode === "automated",
                    }}
                  />
                )}
              </div>

              {/* PARKED: segments setup modal (asked on first list view). The list
                  view switcher is parked too, so nothing opens it for now.
              {segmentSetupOpen && (
                <SegmentSetupModal
                  genre="Wedding"
                  segments={WEDDING_SECTIONS.map(({ id, name }) => ({ id, name }))}
                  picked={albumSearch.segmentPicks}
                  onClose={() => setSegmentSetupOpen(false)}
                  onConfirm={(ids) => {
                    setSegmentPicks(ids);
                    markSegmentsSetUp(albumName, ids);
                    setSegmentSetupOpen(false);
                    showList();
                  }}
                />
              )}
              */}
              {activeModal === "cull" && (
                <CullSettingsModal
                  onClose={closeActionModal}
                  onStart={(mode) => {
                    setCullMode(mode);
                    startAction(
                      "cull",
                      segmentRun?.seg,
                      mode === "automated" ? "Automated cull" : "Assisted cull",
                    );
                  }}
                />
              )}
              {activeModal === "edit" && (
                <EditSettingsModal
                  onClose={closeActionModal}
                  onStart={() => startAction("edit", segmentRun?.seg)}
                />
              )}
              {activeModal === "retouch" && (
                <RetouchSettingsModal
                  onClose={closeActionModal}
                  onStart={() => startAction("retouch", segmentRun?.seg, "Retouched")}
                />
              )}
              {activeModal && segmentRun && (
                <SegmentScopeLabel
                  name={segmentRun.seg.name}
                  count={segmentRun.seg.images.length}
                />
              )}
              {segmentRun?.action === "export" && (
                <SegmentExportModal
                  album={albumName}
                  name={segmentRun.seg.name}
                  count={segmentRun.seg.images.length}
                  onClose={() => setSegmentRun(null)}
                  onExported={(label) =>
                    markSegmentApplied(albumName, segmentRun.seg.key, "export", label)
                  }
                />
              )}

              {copyFrom !== null && (
                <SyncSettingsModal
                  initial={getSyncSettings()}
                  copy={{ from: imageName(copyFrom) }}
                  onClose={() => setCopyFrom(null)}
                  onSave={(st) => {
                    setSyncSettings(st);
                    setCopiedEdits({ image: copyFrom, settings: st });
                    showToast("Edit settings copied");
                  }}
                />
              )}
              {shortcutsOpen && (
                <KeyBindingsPanel
                  open
                  onClose={closeShortcuts}
                  sliderDefs={buildSliderRegistry(editSettings, setEditSettings, [])}
                  bindings={bindings}
                  onSetBinding={setBinding}
                  onResetDefaults={resetDefaults}
                  onReplaceBindings={replaceAll}
                  shortcutMode={shortcutMode}
                  cull={appTab === "cull"}
                />
              )}
              <SpeedEditHud />
              <SettingsDialog
                open={settingsOpen}
                onClose={() => setSettingsOpen(false)}
                onOpenShortcuts={openShortcutsFromSettings}
              />

              <UndoToast item={toast} onDone={clearToast} />
            </div>
          </>
        </AlbumHistoryContext.Provider>
      </PhotoFilterContext.Provider>
    </PhotoMenuContext.Provider>
  );
}

function GridView({
  viewBar,
  layout,
  tab,
  activeRail,
  onSelectRail,
  panelOpen,
  selectedGridTile,
  gridSelection,
  onSelectInGrid,
  gridScrollTarget,
  actionStatuses,
  zoom,
  setZoom,
  onAction,
  onStartAction,
  onResetAction,
  onOpenInLoupe,
  ratingFilter,
  onToggleRating,
  ratings,
  cullMode,
  activePhoto,
  onSelectPhoto,
  groups,
  groupsFooter,
  onReorderGroups,
  combinedRail = false,
}: {
  /** One rail for Cull and Edit ("Search on top bar" flag). */
  combinedRail?: boolean;
  /** List view's segment cards (undefined = plain grid). */
  groups?: GridGroup[];
  groupsFooter?: React.ReactNode;
  onReorderGroups?: (dragId: string, targetId: string, place: GroupDropPlace) => void;
  activePhoto: number;
  onSelectPhoto: (id: number, mode: "single" | "toggle" | "range") => void;
  viewBar: React.ReactNode;
  layout: Layout;
  tab: AppTab;
  activeRail: RailKey;
  onSelectRail: (key: RailKey) => void;
  panelOpen: boolean;
  selectedGridTile: number;
  gridSelection: Set<number>;
  onSelectInGrid: (i: number, mode: "single" | "toggle" | "range") => void;
  gridScrollTarget: GridScrollTarget | null;
  actionStatuses: ActionStatuses;
  zoom: number;
  setZoom: (v: number) => void;
  onAction: (a: AIAction) => void;
  onStartAction: (a: AIAction) => void;
  onResetAction: (a: AIAction) => void;
  onOpenInLoupe: (i: number) => void;
  ratingFilter: Set<number>;
  onToggleRating: (rating: number) => void;
  ratings: Ratings;
  cullMode: "assisted" | "automated" | null;
}) {
  // Cull filters only exist for an Automated cull (AI made the ratings). An
  // Assisted cull groups duplicates / key faces but adds no AI ratings.
  const cullFiltersVisible = actionStatuses.cull === "complete" && cullMode === "automated";
  // Before / After in the Editing and Retouching grids (\ or the bottom-bar
  // toggle): every tile as imported, crop kept. Back to After on a tab / tool switch.
  const compareOn = tab !== "cull";
  const [gridAfter, setGridAfter] = useState(true);
  useEffect(() => setGridAfter(true), [tab, activeRail]);
  useShortcuts(
    () =>
      compareOn
        ? [
            {
              id: "grid.compare",
              combo: { key: "\\" },
              label: "Before / After",
              section: "View",
              run: () => setGridAfter((v) => !v),
            },
          ]
        : [],
    [compareOn],
  );
  // A tethered album with no captures yet: Grid waits for the first one too.
  const tetherShots = useTetherShots();
  const tetherEmpty = tetherShots !== null && tetherShots.length === 0;
  return (
    <>
      <div className="relative flex min-h-0 min-w-0 flex-1 flex-col">
        {viewBar}
        {compareOn && !gridAfter && (
          <span className="pointer-events-none absolute left-1/2 top-12 z-10 -translate-x-1/2 rounded bg-black/60 px-2 py-0.5 text-[11px] font-medium text-white">
            Before
          </span>
        )}
        {/* Canvas; a tethered album floats the Capture button over it. */}
        <div className="relative flex min-h-0 flex-1 flex-col">
          {tetherEmpty ? (
            <TetherEmptyState />
          ) : (
            <CanvasGrid
              before={compareOn && !gridAfter}
              selected={selectedGridTile}
              selection={gridSelection}
              onSelect={onSelectInGrid}
              scrollTarget={gridScrollTarget}
              onOpenInLoupe={onOpenInLoupe}
              cols={zoomToCols(zoom)}
              ratings={ratings}
              showDuplicates={tab === "cull" && actionStatuses.cull === "complete"}
              showEditStatus={tab === "enhance"}
              allRetouched={actionStatuses.retouch === "complete"}
              activeId={activePhoto}
              onSelectPhoto={onSelectPhoto}
              groups={groups}
              groupsFooter={groupsFooter}
              onReorderGroups={onReorderGroups}
            />
          )}
          {tetherShots && <CaptureButton />}
        </div>
        {!tetherEmpty && (
          <BottomBar
            zoom={zoom}
            onZoomChange={setZoom}
            index={selectedGridTile}
            total={tetherShots?.length}
            countSuffix={
              gridSelection.size > 1 ? `Images · ${gridSelection.size} selected` : "Images"
            }
            showSprayCan={false}
            showCompare={compareOn}
            showAfter={gridAfter}
            onToggleAfter={() => setGridAfter((v) => !v)}
          />
        )}
      </div>

      {panelOpen && (
        <RailPanel
          railKey={activeRail}
          onAction={onAction}
          onStartAction={onStartAction}
          onResetAction={onResetAction}
          actionStatuses={actionStatuses}
          selectedGridTile={selectedGridTile}
          ratingFilter={ratingFilter}
          onToggleRating={onToggleRating}
          cullFiltersVisible={cullFiltersVisible}
          ratings={ratings}
        />
      )}
      <Rail
        layout={layout}
        tab={tab}
        combined={combinedRail}
        activeRail={panelOpen ? activeRail : null}
        onSelect={onSelectRail}
      />
    </>
  );
}
