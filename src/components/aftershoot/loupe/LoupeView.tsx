import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { editLookOf } from "./edit-preview";
import { BottomBar } from "../BottomBar";
import { dupId, duplicateCount, photoName, stackOrder } from "../duplicates";
import { nextShown, usePhotoFilter } from "../photo-filters";
import { useDupStripPrefs } from "./dup-strip-prefs";
import { ratingColorHex } from "../rating";
import { DuplicatesStrip } from "../DuplicatesStrip";
import { AlbumFilmstrip } from "./AlbumFilmstrip";
import { CaptureButton, TetherEmptyState } from "./TetherEmptyState";
import { albumCount, useTetherShots } from "../tether-shots";
import { CropOverlay } from "./CropOverlay";
import {
  SliderHistoryContext,
  SliderScopeContext,
  sliderKey,
  useAlbumHistoryContext,
} from "../history/album-history";
import { effectiveCropOf, straightenOf } from "./crop-config";
import { useWbPickerActive, wbPicker } from "./wb-picker";
import { MaskLayer } from "./MaskLayer";
import {
  MaskBrushBarV2,
  MaskCanvasBar,
  MaskFloatingBlocks,
  MaskVersionSelector,
  setMaskFaceImage,
} from "./MaskingPanel";
import { EditedPhotoGL } from "./PhotoGL";
import { anyBrushArmed, getUi, maskActions, maskKeyFor, masksOf, removalsOf, useMaskStore } from "./mask-store";
import { toolOfKey } from "../history/edit-state";
import {
  COMPARE_DEFAULT,
  CompareLabel,
  toggleCompare,
  type CompareMode,
  type CompareState,
} from "./compare";
import { photoUrl } from "../cull-data";
import { RetouchVersionSelector } from "./RetouchVersionSelector";
import { ImageInfoCard } from "./ImageInfoCard";
import { faceCount, faceZoomPercent, facePos, takePendingFace } from "../faces";
import type { FaceControls } from "../panels/KeyFacesGrid";
import { LoupeImage } from "./LoupeImage";
import { PhotoContextMenu } from "../PhotoContextMenu";
import { useCullStore } from "@/features/import/store/useCullStore";
import { LoupeRail } from "./LoupeRail";
import { LoupeRailPanel, type LoupeAIState } from "./LoupeRailPanel";
import { loupeRailInTab, type LoupeRailKey } from "./loupe-rail-config";
import { useShortcuts } from "../shortcuts/shortcutRegistry";
import { getZoomPrefs, persistZoomKey, type ZoomMode } from "../zoom-prefs";
import type { Ratings } from "../use-ratings";
import type { AIAction } from "../panels/ImagePanel";
import type { AppTab, RailKey as GridRailKey } from "../rail-config";

const ALBUM_LAST = 231; // 232 images in the album
// The last image index, read when used: a tethered album grows with each capture.
const albumLast = () => albumCount(ALBUM_LAST + 1) - 1;

const PANEL_SHORTCUTS: { rail: LoupeRailKey; key: string; shift?: boolean; label: string }[] = [
  { rail: "edit", key: "e", label: "Manual Editing" },
  { rail: "crop", key: "r", label: "Crop & Rotate" },
  { rail: "mask", key: "m", label: "Masking" },
  { rail: "retouch", key: "f", shift: true, label: "Retouching" },
  { rail: "background", key: "b", shift: true, label: "Background Changer" },
  { rail: "patch", key: "j", shift: true, label: "Object Removal" },
];

export function LoupeView({
  viewBar,
  tab,
  selectedIndex,
  onSelectIndex,
  onSelectFilm,
  selection,
  dupIndex,
  onSelectDup,
  onSelectPhoto,
  cullFiltersVisible,
  ai,
  entryRail,
  ratings,
  railRequest,
  drawerToggle = 0,
  lastRail,
  onRailChange,
  onOpenShortcuts,
  onOpenSurvey,
  onExit,
}: {
  // Filter row (ViewBar) — sits above the image area only.
  viewBar?: React.ReactNode;
  // CULL / ENHANCE app tab — decides which tools the loupe rail offers.
  tab: AppTab;
  selectedIndex: number;
  onSelectIndex: (i: number) => void;
  /** Filmstrip click (⌘ toggles, ⇧ ranges) and the resulting multi-selection. */
  onSelectFilm: (i: number, e?: React.MouseEvent, id?: number) => void;
  selection: Set<number>;
  // Which photo of the image's duplicate set is showing (0 = the image itself).
  // Duplicates are the same sample picture, so this only changes the badge,
  // name and rating; shared with Survey so both show the same photo.
  dupIndex: number;
  onSelectDup: (k: number) => void;
  /** Jump to a specific photo (image + duplicate) in one step. */
  onSelectPhoto: (id: number) => void;
  // Cull filters exist only for an Automated cull, surfaced inside the AI
  // Actions panel's CULL tab.
  cullFiltersVisible: boolean;
  // Shared AI Actions state — the same panel as grid view, lifted to the screen
  // so the active results tab carries across views.
  ai: LoupeAIState;
  // The rail active in grid view when loupe was opened. Used to pick the loupe
  // landing rail when no AI action has run (e.g. grid Crop → loupe Crop).
  entryRail: GridRailKey;
  ratings: Ratings;
  // Undo/Redo (UX-1) asks loupe to jump to the tool an action happened in.
  // `n` changes on every request so repeated requests for the same tool fire.
  railRequest?: { key: LoupeRailKey; n: number } | null;
  /** Bumped by the drawer key ( / ): toggles the right panel. */
  drawerToggle?: number;
  // Last loupe tool, kept by the parent across view switches.
  lastRail?: LoupeRailKey | null;
  onRailChange?: (key: LoupeRailKey) => void;
  // The rail's Keyboard icon opens the Keyboard Shortcuts modal instead of a
  // side panel. Gets the tool that was open so the modal can start on the
  // shortcuts that matter there (e.g. Crop / Mask → Crop & Masking).
  onOpenShortcuts?: (from: LoupeRailKey) => void;
  // Cull tab only, and only once a cull has produced duplicate stacks: pinching
  // out past fit opens Survey Mode to compare the stack.
  onOpenSurvey?: () => void;
  /** Esc: leave Loupe and go back to the Grid. */
  onExit?: () => void;
}) {
  // Which rail loupe opens on is contextual to how you arrived. See initialRail.
  // Returning to loupe restores the tool the user last had open here.
  const [activeRail, setActiveRail] = useState<LoupeRailKey>(() => {
    // Coming from a grid Editing / Retouching tab always lands on that tool.
    const preferred =
      gridToolRail(entryRail) ?? lastRail ?? initialRail(ai.actionStatuses, entryRail);
    if (loupeRailInTab(preferred, tab)) return preferred;
    return tab === "cull" ? "ai" : tab === "tether" ? "camera" : "edit";
  });
  useEffect(() => {
    onRailChange?.(activeRail);
  }, [activeRail, onRailChange]);
  // Image zoom (0 = fit) — loupe-only, so it never changes the grid's columns.
  // `actualZoom` is % of the photo's natural pixels; null = fit to canvas.
  const [actualZoom, setActualZoom] = useState<number | null>(null);
  // Key Faces: clicking a face zooms the canvas to it (click again to fit).
  const [activeFace, setActiveFace] = useState<number | null>(() => takePendingFace());
  const [faceSize, setFaceSize] = useState(110);
  const [faceScores, setFaceScores] = useState(true);
  const activeFaceRef = useRef(activeFace);
  activeFaceRef.current = activeFace;
  // Cull tab uses the Cull Persist zoom setting; Edit / Retouch use their own.
  const zoomMode: ZoomMode = tab === "cull" ? "cull" : "edit";
  const zoomModeRef = useRef(zoomMode);
  zoomModeRef.current = zoomMode;
  const firstRun = useRef(true);
  useEffect(() => {
    if (firstRun.current) {
      firstRun.current = false;
      return;
    }
    // Moving to another image (not a duplicate) while zoomed on a face: fit it.
    // Without Persist zoom, every image opens at Fit.
    if (activeFaceRef.current !== null || !getZoomPrefs()[persistZoomKey(zoomModeRef.current)]) {
      setActualZoom(null);
      setPointFocus(null);
    }
    setActiveFace(null);
  }, [selectedIndex]);
  // Stable while only the fit % changes (the loupe resizing as the filmstrip
  // is dragged), so the memoized side panel doesn't re-render with it: the
  // click reads the live fit % / image from a ref.
  // Filled in below, once fitPercent is declared.
  const faceLive = useRef({ fitPercent: 100, selectedIndex, activeFace });
  const faceControls: FaceControls = useMemo(
    () => ({
      active: activeFace,
      onSelect: (k) => {
        const live = faceLive.current;
        if (live.activeFace === k) {
          setActiveFace(null);
          setActualZoom(null);
        } else {
          setActiveFace(k);
          setActualZoom(live.fitPercent * (faceZoomPercent(live.selectedIndex, k) / 100));
        }
      },
      size: faceSize,
      onSize: setFaceSize,
      scores: faceScores,
      onScores: setFaceScores,
      panelStyle: true,
    }),
    [activeFace, faceSize, faceScores],
  );
  // Floating image info card (stays open while you move between photos).
  const [infoOpen, setInfoOpen] = useState(false);
  useEffect(() => {
    if (!infoOpen) return;
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && setInfoOpen(false);
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [infoOpen]);
  const [fitPercent, setFitPercent] = useState(100);
  faceLive.current = { fitPercent, selectedIndex, activeFace };
  // Option + Right / Left: zoom to the next / previous key face (wraps around).
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (!e.altKey || e.metaKey || e.ctrlKey) return;
      if (e.key !== "ArrowRight" && e.key !== "ArrowLeft") return;
      const n = faceCount(selectedIndex);
      if (n === 0) return;
      e.preventDefault();
      e.stopPropagation();
      const cur = activeFaceRef.current;
      const dir = e.key === "ArrowRight" ? 1 : -1;
      const k = cur === null ? (dir === 1 ? 0 : n - 1) : (cur + dir + n) % n;
      setActiveFace(k);
      setActualZoom(fitPercent * (faceZoomPercent(selectedIndex, k) / 100));
    };
    window.addEventListener("keydown", onKey, true);
    return () => window.removeEventListener("keydown", onKey, true);
  }, [selectedIndex, fitPercent]);
  // Last zoom level used, so Space can return to it from Fit (default 100%).
  const lastZoomRef = useRef<{
    zoom: number;
    face: number | null;
    point: { x: number; y: number } | null;
    image: number;
  }>({ zoom: 100, face: null, point: null, image: -1 });
  const activeZoomRef = useRef(actualZoom);
  activeZoomRef.current = actualZoom;
  const selectedIndexRef = useRef(selectedIndex);
  selectedIndexRef.current = selectedIndex;
  // Before / After (see compare.tsx): what the canvas shows.
  const [compareRaw, setCompare] = useState<CompareState>(COMPARE_DEFAULT);
  // WebGL photo renderer: null = not known yet, false = unavailable (CSS fallback).
  const [glOk, setGlOk] = useState<boolean | null>(null);
  // Crops live in the album history (per image, revert on Undo).
  const history = useAlbumHistoryContext();
  const wbPicking = useWbPickerActive();
  const [fillPercent, setFillPercent] = useState(100);
  const handleMetrics = useCallback((m: { fitPercent: number; fillPercent: number }) => {
    setFitPercent(m.fitPercent);
    setFillPercent(m.fillPercent);
  }, []);
  // Click on the photo: zoom to 100% at that point (click again to fit).
  const [pointFocus, setPointFocus] = useState<{ x: number; y: number } | null>(null);
  useEffect(() => {
    if (actualZoom === null) setPointFocus(null);
  }, [actualZoom]);
  const zoomedIn = actualZoom !== null && actualZoom > fitPercent * 1.01;
  const handlePointClick = (p: { x: number; y: number }) => {
    if (zoomedIn) {
      setActualZoom(null);
      return;
    }
    if (fitPercent >= 100) return; // already at/above 100% at fit
    setActiveFace(null);
    setPointFocus(p);
    setActualZoom(100);
  };
  // Remember where Space should return to (zoom level + face / clicked point).
  useEffect(() => {
    if (actualZoom !== null)
      lastZoomRef.current = {
        zoom: actualZoom,
        face: activeFace,
        point: pointFocus,
        image: selectedIndex,
      };
  }, [actualZoom, activeFace, pointFocus, selectedIndex]);
  const faceFocus = activeFace === null ? pointFocus : facePos(selectedIndex, activeFace);
  // Opened from a grid face click: zoom in once the fit size is known.
  const pendingZoom = useRef(activeFace !== null);
  useEffect(() => {
    if (pendingZoom.current && fitPercent > 0) {
      pendingZoom.current = false;
      if (activeFace !== null)
        setActualZoom(fitPercent * (faceZoomPercent(selectedIndex, activeFace) / 100));
    }
  }, [fitPercent]);
  useEffect(() => {
    if (actualZoom === null && !pendingZoom.current) setActiveFace(null);
  }, [actualZoom]);
  const [showDuplicates, setShowDuplicates] = useState(true);
  // The right side panel collapses when you click the already-active rail icon
  // again; clicking it once more (or a different icon) reopens it.
  const [panelOpen, setPanelOpen] = useState(true);

  // The duplicates filmstrip is contextual to culling: it shows only while
  // duplicates are stacked (Cull Filters on) and the AI Actions panel is open
  // ("No Duplicates" when the photo has none).
  const { stacked, showImage } = usePhotoFilter();
  const showDuplicatesStrip =
    stacked && panelOpen && activeRail === "ai" && ai.actionStatuses.cull === "complete";

  // Drawer key: toggle the right panel (not on mount, e.g. after a tab switch).
  const drawerSeen = useRef(drawerToggle);
  useEffect(() => {
    if (drawerToggle === drawerSeen.current) return;
    drawerSeen.current = drawerToggle;
    setPanelOpen((o) => !o);
  }, [drawerToggle]);

  useEffect(() => {
    if (!railRequest) return;
    setActiveRail(railRequest.key);
    setPanelOpen(true);
  }, [railRequest]);

  // Duplicate traversal (cull only): , and . step through the set and flow into
  // the neighbouring image's set at either end; ' and ;
  // jump to the next / previous image's set.
  const cullDone = tab === "cull" && ai.actionStatuses.cull === "complete";
  const dupTotal = duplicateCount(selectedIndex);
  const photoId = dupId(selectedIndex, dupIndex);
  // Masking's Person tiles show faces from this image's face detection.
  setMaskFaceImage(selectedIndex);
  // Masking and Object Removal draw through MaskLayer, which owns the pointer /
  // Space / Esc like a brush tool does.
  const maskRail = activeRail === "mask" || activeRail === "patch";
  const brushActiveRef = useRef(maskRail);
  brushActiveRef.current = maskRail;

  // Compare: which kinds of change this photo has. Edits = Edit sliders, AI
  // edit, masks; retouching = Retouch, Background, Object Removal, AI retouch.
  // (Crop / straighten aren't compared — they stay on in Before too.)
  useMaskStore();
  const photoKey = maskKeyFor(photoUrl(selectedIndex, 1600), photoId);
  const photoMasks = masksOf(photoKey);
  // Object Removal's removed areas (applied ones) count as retouching.
  const removedCount = removalsOf(photoKey).filter((r) => r.done?.length).length;
  const changeKeys = (history?.imageKeys(photoId) ?? []).filter((k) => toolOfKey(k) !== null);
  const hasEdits =
    ai.actionStatuses.edit === "complete" ||
    photoMasks.some((m) => m.components.length > 0) ||
    changeKeys.some((k) => toolOfKey(k) === "edit" || toolOfKey(k) === "mask");
  const hasRetouch =
    ai.actionStatuses.retouch === "complete" ||
    removedCount > 0 ||
    changeKeys.some((k) => ["retouch", "background", "patch"].includes(toolOfKey(k)!));
  // The Full / Only edits / Only retouch choice exists only with both kinds.
  const compareSplit = hasEdits && hasRetouch;
  const compare: CompareState = compareSplit ? compareRaw : { ...compareRaw, mode: "full" };
  const showAfter = compare.after;
  // Edits render in After, except in Only retouch.
  const editsOn = compare.after && compare.mode !== "retouch";
  // Retouching (removed objects) renders in After, except in Only edits.
  const retouchOn = compare.after && compare.mode !== "edits";
  // Back to After · Full changes on any change to the photo, a tool switch or
  // another photo (leaving the loupe unmounts this, which does the same).
  const changeSig = changeKeys.map((k) => `${k}=${history?.getValue(photoId, k)}`).join("|");
  useEffect(() => {
    setCompare((c) => (c.after && c.mode === "full" ? c : COMPARE_DEFAULT));
  }, [photoId, activeRail, changeSig, photoMasks.length ? photoMasks : null, removedCount]);
  const pickCompare = (mode: CompareMode) => setCompare({ after: true, mode });
  // \ = Before vs Full changes; ⇧\ / ⌥\ = Before vs Only edits / Only retouch
  // (those two only when the photo has both kinds of change).
  useShortcuts(
    () =>
      tab === "cull"
        ? []
        : [
            {
              id: "loupe.compare.full",
              combo: { key: "\\" },
              label: "Before / After (Full changes)",
              section: "View",
              run: () =>
                setCompare((c) => toggleCompare(compareSplit ? c : { ...c, mode: "full" }, "full")),
            },
            ...(compareSplit
              ? (
                  [
                    ["edits", { key: "\\", shift: true }, "Before / After (Only edits)"],
                    ["retouch", { key: "\\", alt: true }, "Before / After (Only retouch)"],
                  ] as const
                ).map(([mode, combo, label]) => ({
                  id: `loupe.compare.${mode}`,
                  combo,
                  label,
                  section: "View",
                  run: () => setCompare((c) => toggleCompare(c, mode)),
                }))
              : []),
          ],
    [tab, compareSplit],
  );
  // The stack's order as the duplicates strip shows it (Sort by Importance).
  const stripPrefs = useDupStripPrefs();
  const orderOf = (image: number) =>
    stackOrder(image, ratings.ratingOf, stripPrefs.sortByImportance);
  const stepDup = (dir: 1 | -1, wrap: boolean) => {
    const order = orderOf(selectedIndex);
    const pos = order.indexOf(dupIndex);
    const next = pos + dir;
    if (next >= 0 && next < order.length) return onSelectDup(order[next]);
    if (wrap && order.length > 1) return onSelectDup(order[(next + order.length) % order.length]);
    // Next image the filter bar shows (hidden ones are skipped).
    const image = nextShown(selectedIndex, dir, albumLast(), showImage);
    if (image === null) return;
    const o = orderOf(image);
    onSelectPhoto(dupId(image, dir === 1 ? o[0] : o[o.length - 1]));
  };
  useShortcuts(
    () =>
      cullDone
        ? [
            // , / . step through the stack in the strip's order. With Cycle
            // through Duplicates on they wrap inside the stack (a single photo
            // just moves on); off, they flow into the neighbouring image's stack.
            {
              id: "loupe.dup.next",
              combo: { key: "." },
              label: "Next in duplicate set",
              section: "Cull",
              run: () => stepDup(1, stripPrefs.cycle),
            },
            {
              id: "loupe.dup.prev",
              combo: { key: "," },
              label: "Previous in duplicate set",
              section: "Cull",
              run: () => stepDup(-1, stripPrefs.cycle),
            },
            // Duplicates strip open + Cycle on: ↑ / ↓ cycle through the stack
            // (wrapping), staying on this image's stack.
            ...(showDuplicatesStrip && dupTotal > 1 && stripPrefs.cycle
              ? [
                  {
                    id: "loupe.dup.cycleDown",
                    combo: { key: "arrowdown" },
                    label: "Next photo in duplicate stack",
                    section: "Cull",
                    run: () => stepDup(1, true),
                  },
                  {
                    id: "loupe.dup.cycleUp",
                    combo: { key: "arrowup" },
                    label: "Previous photo in duplicate stack",
                    section: "Cull",
                    run: () => stepDup(-1, true),
                  },
                ]
              : []),
            {
              id: "loupe.set.next",
              combo: { key: "'" },
              label: "Next duplicate set",
              section: "Cull",
              run: () => onSelectIndex(Math.min(selectedIndex + 1, albumLast())),
            },
            {
              id: "loupe.set.prev",
              combo: { key: ";" },
              label: "Previous duplicate set",
              section: "Cull",
              run: () => onSelectIndex(Math.max(selectedIndex - 1, 0)),
            },
          ]
        : [],
    [
      cullDone,
      showDuplicatesStrip,
      dupIndex,
      dupTotal,
      selectedIndex,
      onSelectDup,
      onSelectIndex,
      onSelectPhoto,
      stripPrefs,
      ratings.ratingOf,
    ],
  );

  const openOneClick = useCullStore((s) => s.openOneClick);

  function handleRailSelect(key: LoupeRailKey) {
    if (key === "oneClick") {
      openOneClick();
      return;
    }
    if (key === "keyboard") {
      onOpenShortcuts?.(activeRail);
      return;
    }
    if (key === activeRail) {
      // Re-clicking the active icon toggles the panel open/closed.
      setPanelOpen((v) => !v);
    } else {
      setActiveRail(key);
      setPanelOpen(true);
    }
  }

  // Esc leaves Loupe for the Grid. Anything else that owns Esc (an open
  // menu / dialog, a text field, the Crop tool, a brush, the info card) wins.
  const exitRef = useRef({ onExit, infoOpen, rail: activeRail });
  exitRef.current = { onExit, infoOpen, rail: activeRail };
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== "Escape" || e.defaultPrevented || e.metaKey || e.ctrlKey || e.altKey) return;
      const t = e.target as HTMLElement | null;
      if (t && (t.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(t.tagName))) return;
      const x = exitRef.current;
      if (!x.onExit || x.infoOpen || x.rail === "crop" || brushActiveRef.current) return;
      if (
        document.querySelector('[role="dialog"],[role="alertdialog"],[role="menu"],.fixed.inset-0')
      )
        return;
      x.onExit();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  // Enter in Crop commits the crop and goes back to the editing sliders.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== "Enter" || e.defaultPrevented || e.metaKey || e.ctrlKey || e.altKey) return;
      if (exitRef.current.rail !== "crop") return;
      const t = e.target as HTMLElement | null;
      if (t && (t.isContentEditable || /^(INPUT|TEXTAREA|SELECT|BUTTON)$/.test(t.tagName))) return;
      if (
        document.querySelector('[role="dialog"],[role="alertdialog"],[role="menu"],.fixed.inset-0')
      )
        return;
      e.preventDefault();
      setActiveRail("edit");
      setPanelOpen(true);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  // Space toggles between Fit and the last zoom level (100% by default).
  useShortcuts(
    () => [
      {
        id: "loupe.zoom.toggle",
        combo: { key: " " },
        label: "Toggle Fit / Zoom",
        section: "View",
        run: () => {
          // With a brush active, Space is the hand tool (hold + drag to pan).
          if (brushActiveRef.current) return;
          if (activeZoomRef.current !== null) {
            setActualZoom(null);
            return;
          }
          const l = lastZoomRef.current;
          const sameImage = l.image === selectedIndexRef.current;
          setActiveFace(sameImage ? l.face : null);
          setPointFocus(l.point);
          setActualZoom(l.zoom);
        },
      },
    ],
    [],
  );

  // Panel shortcuts shown on the rail tooltips (E / R / M / ⇧F / ⇧B / ⇧J).
  // Re-registered each render so the handlers see the latest rail state.
  useShortcuts(
    () =>
      // Crop / Masking / Retouch tabs are app-wide (routes/index.tsx); E stays here.
      PANEL_SHORTCUTS.filter((s) => s.rail === "edit" && loupeRailInTab(s.rail, tab)).map((s) => ({
        id: `loupe.panel.${s.rail}`,
        combo: { key: s.key, shift: s.shift },
        label: s.label,
        section: "Tool",
        run: () => handleRailSelect(s.rail),
      })),
    [tab, activeRail, panelOpen, onOpenShortcuts],
  );

  // A tethered album has no shots yet (no capture in the prototype): the
  // canvas shows the waiting state and there is no filmstrip.
  const tetherShots = useTetherShots();
  const tetherEmpty = tetherShots !== null && tetherShots.length === 0;

  return (
    <div className="flex min-h-0 min-w-0 flex-1">
      <div className="flex min-h-0 min-w-0 flex-1 flex-col">
        {viewBar}
        {/* Canvas; a tethered album floats the Capture button over it. The
            speed edit slider sits at its bottom, just above the filmstrip. */}
        <div data-quick-edit-hud-host="canvas" className="relative flex min-h-0 flex-1 flex-col">
          {tetherEmpty ? (
            <TetherEmptyState />
          ) : (
            <PhotoContextMenu id={photoId} surface="loupe">
              <div className="relative flex min-h-0 flex-1 flex-col">
                <LoupeImage
                  image={selectedIndex}
                  // Masking / Object Removal with a brush in hand: two-finger swipe
                  // (or the wheel) sizes the brush; pinch zooms the photo.
                  onBrushWheel={
                    maskRail && anyBrushArmed()
                      ? (dy) => {
                          const size = getUi().brush.size * Math.exp(-dy * 0.0025);
                          maskActions.brush({ size: Math.max(0.004, Math.min(0.4, size)) });
                        }
                      : undefined
                  }
                  onScrollStep={(d) =>
                    onSelectIndex(Math.max(0, Math.min(selectedIndex + d, albumLast())))
                  }
                  // The applied crop — except while the Crop tool is open (full photo
                  // + crop box to adjust). Before keeps it so both views line up.
                  crop={activeRail === "crop" ? undefined : effectiveCropOf(history, photoId)}
                  cropBox={activeRail === "crop" ? effectiveCropOf(history, photoId) : undefined}
                  // Straightening (Crop panel; 0–100 slider, centre = 0°, ±45°).
                  rotation={straightenOf(history, photoId)}
                  // Live edit preview — WebGL renders every slider and mask for real;
                  // the CSS look is only the fallback when WebGL isn't available.
                  look={editsOn && !glOk ? editLookOf(history, photoId) : null}
                  photoGL={
                    glOk !== false ? (
                      <EditedPhotoGL
                        image={photoId}
                        photoKey={photoId}
                        src={photoUrl(selectedIndex, 1600)}
                        showAfter={editsOn}
                        onStatus={setGlOk}
                      />
                    ) : undefined
                  }
                  photoLayer={
                    <MaskLayer
                      photoKey={photoId}
                      historyImage={photoId}
                      src={photoUrl(selectedIndex, 1600)}
                      baseFilter={
                        editsOn && !glOk ? editLookOf(history, photoId)?.filter : undefined
                      }
                      interactive={maskRail}
                      scope={activeRail === "patch" ? "removal" : "mask"}
                      // WebGL applies the masks' adjustments itself.
                      showEffects={editsOn && !glOk}
                      // Removed objects show in After (Full / Only retouch), come back in Before.
                      showRemovals={retouchOn}
                    />
                  }
                  actualZoom={actualZoom}
                  focus={faceFocus}
                  onPointClick={
                    activeRail === "crop" ||
                    activeRail === "mask" ||
                    activeRail === "patch" ||
                    wbPicking
                      ? undefined
                      : handlePointClick
                  }
                  onPickFace={activeRail === "ai" ? faceControls.onSelect : undefined}
                  // Cmd/Ctrl-drag marquee zoom works in every tool (brush tools included);
                  // only the Crop box and the WB eyedropper own the pointer.
                  onMarqueeZoom={
                    activeRail === "crop" || wbPicking
                      ? undefined
                      : (z) => {
                          setActiveFace(null);
                          setPointFocus({ x: z.x, y: z.y });
                          setActualZoom(z.percent);
                        }
                  }
                  onMetrics={handleMetrics}
                  onActualZoomChange={setActualZoom}
                  onPullToSurvey={
                    tab === "cull" && ai.actionStatuses.cull === "complete"
                      ? onOpenSurvey
                      : undefined
                  }
                  badge={
                    <CompareLabel
                      value={compare}
                      split={tab !== "cull"}
                      limited={!compareSplit}
                      onPick={pickCompare}
                    />
                  }
                  overlay={
                    activeRail === "crop" ? (
                      <SliderHistoryContext.Provider value={{ image: photoId, tool: "crop" }}>
                        <SliderScopeContext.Provider value="Crop">
                          <CropOverlay />
                        </SliderScopeContext.Provider>
                      </SliderHistoryContext.Provider>
                    ) : wbPicking ? (
                      // White balance eyedropper: click a neutral spot on the photo.
                      <button
                        type="button"
                        aria-label="Pick white balance from the photo"
                        onClick={() => wbPicker.pick()}
                        className="absolute inset-0 z-10 cursor-crosshair"
                      />
                    ) : null
                  }
                  canvasOverlay={
                    <>
                      {/* Brush toolbar: Masking's sits in its side panel (the Masks list
                      floats here). Object Removal's tools are in its panel and on
                      each removed area's edit bar. */}
                      {/* Masking: the Masks list (and any block dragged out of the panel) floats over the photo. */}
                      {activeRail === "mask" && <MaskFloatingBlocks />}
                      {/* Masking, Version 2: Add / Subtract bar for the selected mask. */}
                      {activeRail === "mask" && <MaskCanvasBar />}
                      {/* Version 2: the floating brush bar while a brush / object tool is in use. */}
                      {activeRail === "mask" && <MaskBrushBarV2 />}
                      {/* Masking: prototype version chooser (blocks the canvas, each time Masking opens). */}
                      {activeRail === "mask" && <MaskVersionSelector />}
                      {/* Retouch: prototype version chooser (blocks the canvas, each time Retouch opens). */}
                      {activeRail === "patch" && <RetouchVersionSelector />}
                      {/* Image info floats over the canvas (ⓘ in the bottom bar). */}
                      {infoOpen && (
                        <ImageInfoCard
                          image={photoId}
                          name={photoName(photoId)}
                          onClose={() => setInfoOpen(false)}
                        />
                      )}
                    </>
                  }
                />
                {/* Show color border (duplicates strip gear): a 5px frame round the
                canvas in the current photo's rating colour. */}
                {stripPrefs.colorBorder && cullDone && ratings.ratingOf(photoId) > 0 && (
                  <div
                    aria-hidden
                    className="pointer-events-none absolute inset-0 z-20 border-[5px]"
                    style={{ borderColor: ratingColorHex(ratings.ratingOf(photoId)) }}
                  />
                )}
              </div>
            </PhotoContextMenu>
          )}
          {tetherShots && <CaptureButton />}
        </div>

        {/* Duplicates strip: contextual to culling — appears only while the AI
            Actions panel is open after a cull has run. Its own collapse tab is
            independent of the album filmstrip. */}
        {showDuplicatesStrip && !tetherEmpty && (
          <DuplicatesStrip
            expanded={showDuplicates}
            onToggle={() => setShowDuplicates((v) => !v)}
            selectedGridTile={selectedIndex}
            activeDup={dupIndex}
            onSelectDup={onSelectDup}
            size="compact"
            ratingOf={ratings.ratingOf}
            withMenu
          />
        )}

        {!tetherEmpty && (
          <AlbumFilmstrip
            selectedIndex={selectedIndex}
            onSelect={onSelectFilm}
            selection={selection}
            cullComplete={ai.actionStatuses.cull === "complete"}
            showDuplicates={tab === "cull"}
            showEditStatus={tab === "enhance"}
            allRetouched={ai.actionStatuses.retouch === "complete"}
            activeId={photoId}
            onSelectPhoto={onSelectPhoto}
          />
        )}
        {!tetherEmpty && (
          <BottomBar
            zoom={0}
            total={tetherShots?.length}
            onZoomChange={() => {}}
            imageZoom={{
              fit: actualZoom === null,
              percent: actualZoom ?? fitPercent,
              onFit: () => setActualZoom(null),
              onPercent: setActualZoom,
              fillPercent,
              education: true,
              mode: zoomMode,
            }}
            showAfter={showAfter}
            onToggleAfter={() => setCompare((c) => ({ ...c, after: !c.after }))}
            compare={
              tab === "cull"
                ? undefined
                : { mode: compare.mode, split: compareSplit, onPick: pickCompare }
            }
            showSprayCan={false}
            rating={ratings.ratingOf(photoId)}
            onRate={(v) => ratings.setRating(photoId, v)}
            index={selectedIndex}
            imageName={photoName(photoId)}
            infoOpen={infoOpen}
            onToggleInfo={() => setInfoOpen((v) => !v)}
          />
        )}
      </div>

      {/* Single 340px panel slot — the AI Actions panel and the editing rail
          panels share it (never shown at once). */}
      {panelOpen && (
        <div className="relative flex min-h-0 shrink-0">
          <LoupeRailPanel
            activeRail={activeRail}
            selectedIndex={selectedIndex}
            editImage={photoId}
            ai={ai}
            faces={faceControls}
            selection={selection}
          />
        </div>
      )}

      <LoupeRail tab={tab} activeRail={panelOpen ? activeRail : null} onSelect={handleRailSelect} />
    </div>
  );
}

// Decide which rail loupe opens on — contextual to how the user arrived.
//
// If an AI action has run, that wins (a single completed action lands you in
// its context; more than one defaults to Edit sliders):
//   cull only    → AI Actions panel (culling results)
//   edit only    → Edit sliders
//   retouch only → Retouch
//   mixed        → Edit
//
// If NO AI action has run, fall back to the grid rail the user came from:
//   grid AI Editing          → loupe Edit
//   grid AI Retouching       → loupe Retouch
//   grid AI Culling / other  → loupe AI Actions
function initialRail(
  statuses: LoupeAIState["actionStatuses"],
  entryRail: GridRailKey,
): LoupeRailKey {
  const done = (["cull", "edit", "retouch"] as AIAction[]).filter(
    (a) => statuses[a] === "complete",
  );
  if (done.length === 1) {
    switch (done[0]) {
      case "cull":
        return "ai"; // AI Actions panel — culling results.
      case "edit":
        return "edit";
      case "retouch":
        return "retouch";
    }
  }
  if (done.length > 1) return "edit";

  // No AI action run yet — mirror the grid context.
  switch (entryRail) {
    case "edit":
    case "editRetouch": // UI-2 Edit & Retouch
    case "editRetouchAll": // one-tab layout Editing & Retouching
      return "edit"; // grid AI Editing → loupe Edit sliders.
    case "aiTools": // UI-2 AI Crop, Masking & Denoise → loupe Crop
      return "crop";
    case "retouch":
      return "retouch";
    default:
      return "ai"; // AI Culling (also the default for Info/History/etc.).
  }
}

// Grid Edit / Retouch tabs are contextual: opening an image from one always
// lands on the matching loupe tool, whatever was open last time.
function gridToolRail(entryRail: GridRailKey): LoupeRailKey | null {
  switch (entryRail) {
    case "edit":
    case "editRetouch":
    case "editRetouchAll":
      return "edit";
    case "retouch":
      return "retouch";
    case "aiTools":
      return "crop";
    default:
      return null;
  }
}

// Re-exported for callers that build the AI state object.
export type { AIAction };
