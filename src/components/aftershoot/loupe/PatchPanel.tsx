import { useEffect, useRef, useState } from "react";
import { useHistoryToggle, useHistoryValues } from "../history/album-history";
import { DistractionChip, RemovalToolTile } from "./RemovalParts";
import {
  albumCounts,
  closeAlbum,
  findInAlbum,
  removeFromAlbum,
  stopAlbum,
  toggleAlbumPick,
  useAlbumRemoval,
} from "./album-removal";
import {
  ArrowCounterClockwise,
  Bell,
  Button,
  Checkbox,
  CircleNotch,
  Info,
  textStyle,
  DoorOpen,
  FireExtinguisher,
  IconButton,
  ProgressBar,
  Thermometer,
  type Icon,
} from "@/features/import/ui-kit";
import { activeRemovalTool, PANEL_TOOLS, removalTool } from "./removal-tools";
import { BrushSliderRow } from "./BrushToolbar";
import { warmInpaint } from "./inpaint";
import {
  cancelTool,
  getUi,
  hasDraft,
  pendingDetected,
  resetSmartType,
  smartRemovedTypes,
  removalsOf,
  resetRemovals,
  maskActions,
  REMOVAL_TYPES,
  removeDetected,
  scanPhoto,
  scanResultsOf,
  startTool,
  useMaskStore,
} from "./mask-store";

// Object Removal. Same interactions as Masking, on the photo's removals
// (mask-store): the scan's results pick objects like the People picker, the
// Manual Patch tools draw like Masking's Brush / Select Object. The rows,
// pickers and options are Object Removal's own (RemovalParts), so they can
// change without touching Masking. The canvas side is MaskLayer (scope "removal").

const NO_OBJECTS = Object.fromEntries(REMOVAL_TYPES.map((r) => [r.type, 0])) as Record<
  string,
  number
>;

/** What each distraction type looks like in the opening state's chips. */
const TYPE_ICONS: Record<string, Icon> = {
  "Exit Signs": DoorOpen,
  "Fire Alarms": Bell,
  Thermostats: Thermometer,
  "Fire Extinguishers": FireExtinguisher,
};

export function PatchPanel() {
  const { ui } = useMaskStore();
  // This panel works on removals (MaskLayer sets it too; this covers any gap).
  useEffect(() => {
    if (ui.scope !== "removal") maskActions.setScope("removal");
  }, [ui.scope]);
  // Load the fill model (MI-GAN) now, so the first Remove doesn't wait for it.
  useEffect(() => warmInpaint(), []);
  // Scan state and picked objects are stored per image in the album history
  // (keys `patch:…`), so they're undoable and the footer's Reset / Sync see
  // them. The objects themselves (and the removals) live in mask-store.
  const [scanned, setScanned] = useHistoryToggle("Scanned", false);
  const picks = useHistoryValues("Objects", NO_OBJECTS, (v) =>
    String(Object.values(v).filter(Boolean).length),
  );
  const selected = new Set(Object.keys(picks.value).filter((k) => picks.value[k]));
  const pickKey = [...selected].sort().join("|");

  const results = scanned ? scanResultsOf() : null;
  const counts = REMOVAL_TYPES.map((t) => ({
    label: t.type,
    count: results ? results.filter((o) => o.type === t.type).length : null,
  }));

  // A scan started from "Find Distractions": once its results are in, every
  // type it found starts ticked (Remove N Objects ready to go).
  const preselect = useRef(false);
  useEffect(() => {
    if (!preselect.current || !results) return;
    preselect.current = false;
    const found = Object.fromEntries(
      REMOVAL_TYPES.map((t) => [t.type, results.some((o) => o.type === t.type) ? 1 : 0]),
    );
    picks.onChange(found);
    picks.onCommit();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [results]);

  // A scanned photo whose results aren't cached (yet) scans again.
  useEffect(() => {
    if (scanned && ui.photo && !scanResultsOf()) scanPhoto();
  }, [scanned, ui.photo]);
  // The whole album (Find in All Images): scanning, its results, removing.
  const album = useAlbumRemoval();
  const albumPickKey = album.phase === "found" ? album.picks.join("|") : "";
  const [confirmStop, setConfirmStop] = useState(false);
  useEffect(() => setConfirmStop(false), [album.phase]);

  // The ticked types preview their objects on the photo (the album's, while
  // its results are up).
  useEffect(() => {
    const ks = album.phase === "found" ? albumPickKey : scanned ? pickKey : "";
    maskActions.removalPicks(ks ? ks.split("|") : []);
  }, [scanned, pickKey, album.phase, albumPickKey]);
  useEffect(() => () => maskActions.removalPicks([]), []);

  const setPicks = (next: Record<string, number>) => {
    picks.onChange(next);
    picks.onCommit();
  };
  const toggle = (label: string) =>
    setPicks({ ...picks.value, [label]: picks.value[label] ? 0 : 1 });

  // Types with objects removed here: a reset button on their row.
  const removedTypes = smartRemovedTypes();
  // Only what's still on the photo counts toward Remove.
  const pending = scanned ? pendingDetected() : [];
  const selectedCount = pending.filter((o) => selected.has(o.type)).length;
  const canRemove = selectedCount > 0 && !ui.busy;
  const removeLabel = selectedCount > 1 ? `Remove ${selectedCount} Objects` : "Remove Object";

  // The Brush tile covers both brushes: the plain one and Object Brush.
  const tool = activeRemovalTool();
  const brushTile = tool === "brush" || tool === "objBrush";
  const hasObjects = !!results && results.length > 0;
  const smartRemoved = removalsOf(ui.photo).some((r) => r.smart);
  // Scanned and found nothing: zero counts, Retry, and nothing to reset.
  const nothingFound = !!results && results.length === 0;
  const overlayToggle = (
    <Checkbox
      size="sm"
      label="Show Overlay"
      checked={ui.overlay.show}
      onChange={(v) => maskActions.overlay({ show: v })}
    />
  );

  // Album results: counts over every photo; "This Image" = the photo on screen.
  const aCounts = album.phase === "found" ? albumCounts() : null;
  const albumNothing = !!aCounts && Object.values(aCounts).every((n) => !n);
  const aPicks = album.phase === "found" ? album.picks : [];
  const albumTotal = aCounts ? aPicks.reduce((n, t) => n + (aCounts[t] ?? 0), 0) : 0;
  const hereTotal = pendingDetected().filter((o) => aPicks.includes(o.type)).length;
  const objectsWord = (n: number) => (n === 1 ? "Object" : "Objects");
  const progress = (text: string, done: number, total: number) => (
    <div className="mt-2 flex flex-col items-center gap-3 py-4">
      <CircleNotch size={24} className="animate-spin text-[#e2e2e2]" />
      <span className="text-[13px] leading-5 text-[#ababab]">
        {text} {done} / {total}
      </span>
      <div className="w-full">
        <ProgressBar value={total ? (done / total) * 100 : 0} />
      </div>
    </div>
  );
  // Stop, after a confirm saying what's lost.
  const stopper = (question: string) =>
    confirmStop ? (
      <div className="mt-1 flex flex-col gap-2">
        <p className="text-[13px] leading-5 text-[#e2e2e2]">{question}</p>
        <div className="flex gap-2">
          <div className="flex-1">
            <SecondaryButton onClick={() => setConfirmStop(false)}>Keep Going</SecondaryButton>
          </div>
          <div className="flex-1">
            <PrimaryButton onClick={stopAlbum}>Stop</PrimaryButton>
          </div>
        </div>
      </div>
    ) : (
      <SecondaryButton onClick={() => setConfirmStop(true)}>Stop</SecondaryButton>
    );
  const albumBody =
    album.phase === "scanning" ? (
      <>
        {progress("Finding distractions…", album.done, album.total)}
        {stopper("Stop finding distractions? You'll lose the progress made.")}
      </>
    ) : album.phase === "removing" ? (
      <>
        {progress("Removing distractions…", album.done, album.total)}
        {stopper("Stop removing distractions? Everything removed so far and all the findings will be discarded.")}
      </>
    ) : aCounts ? (
      <>
        <div className="mt-2 grid grid-cols-2 gap-4">
          {REMOVAL_TYPES.map((t) => ({ label: t.type, count: aCounts[t.type] ?? 0 }))
            .sort((a, b) => Number(b.count > 0) - Number(a.count > 0))
            .map((r) => (
              <div key={r.label} className="flex min-w-0 items-center gap-1">
                <Checkbox
                  size="sm"
                  label={r.label}
                  checked={aPicks.includes(r.label)}
                  disabled={!r.count}
                  onChange={() => toggleAlbumPick(r.label)}
                />
                <span className="shrink-0" style={{ ...textStyle("body-13"), color: "#777" }}>{r.count}</span>
              </div>
            ))}
        </div>
        {hereTotal > 0 && <div className="mt-2">{overlayToggle}</div>}
        <div className="mt-2 flex flex-col gap-2">
          {albumNothing ? (
            <SecondaryButton onClick={() => void findInAlbum(true)}>Retry</SecondaryButton>
          ) : (
            <>
              <PrimaryButton disabled={!albumTotal || !!ui.busy} onClick={() => void removeFromAlbum()}>
                Remove {albumTotal} {objectsWord(albumTotal)} from All Images
              </PrimaryButton>
              <SecondaryButton
                disabled={!hereTotal || !!ui.busy}
                onClick={() => removeDetected(aPicks)}
              >
                Remove {hereTotal} {objectsWord(hereTotal)} from This Image
              </SecondaryButton>
            </>
          )}
        </div>
      </>
    ) : null;

  const smartSection = (
    <section className="flex flex-col">
      <div className="flex h-6 items-center gap-2">
        <SectionTitle>Smart Object Removal</SectionTitle>
        <span className="rounded border border-white/15 px-1.5 py-px text-[10px] font-medium text-neutral-200">
          Beta
        </span>
        {/* Like Manual Patch's: takes back what this section removed and
            returns it to its opening state (replaces "Reset preview"). */}
        <span className="ml-auto">
          <IconButton
            icon={ArrowCounterClockwise}
            label="Reset smart removals"
            tooltipAlign="end"
            variant="flat"
            disabled={
              album.phase === "scanning" ||
              album.phase === "removing" ||
              (album.phase !== "found" && !smartRemoved && (!scanned || nothingFound))
            }
            onClick={() => {
              closeAlbum();
              resetRemovals("smart");
              setScanned(false);
              if (selected.size) setPicks(NO_OBJECTS);
            }}
          />
        </span>
      </div>
      {/* Subtext under the title: what it does, or that this photo had nothing. */}
      {album.phase === "idle" && (!scanned || nothingFound) && (
        <p className="mt-1 text-[13px] leading-5 text-[#ababab]">
          {nothingFound ? "No distractions detected on this image" : "Removes these distraction types without drawing a mask."}
        </p>
      )}
      {albumNothing && (
        <p className="mt-1 text-[13px] leading-5 text-[#ababab]">No distractions detected in this album</p>
      )}
      <div className="flex flex-col gap-2 pt-2">
          {album.phase !== "idle" ? (
            albumBody
          ) : !scanned ? (
            <>
              <div className="flex flex-wrap gap-2">
                {REMOVAL_TYPES.map((t) => (
                  <DistractionChip key={t.type} icon={TYPE_ICONS[t.type]} label={t.type} />
                ))}
              </div>
              <div className="mt-1 flex flex-col gap-2">
                <PrimaryButton
                  onClick={() => {
                    preselect.current = true;
                    setScanned(true);
                    scanPhoto();
                  }}
                >
                  Find in This Image
                </PrimaryButton>
                <SecondaryButton onClick={() => void findInAlbum()}>Find in All Images</SecondaryButton>
              </div>
            </>
          ) : !results ? (
            // Scanning: a loader in place of the types and buttons.
            <div className="mt-2 flex flex-col items-center gap-3 py-4">
              <CircleNotch size={24} className="animate-spin text-[#e2e2e2]" />
              <span className="text-[13px] leading-5 text-[#ababab]">Finding distractions…</span>
            </div>
          ) : (
            <>
              <div className="mt-2 grid grid-cols-2 gap-4">
                {[...counts]
                  .sort((a, b) => Number((b.count ?? 0) > 0) - Number((a.count ?? 0) > 0))
                  .map((r) => (
                    <div key={r.label} className="flex min-w-0 items-center gap-1">
                      <Checkbox
                        size="sm"
                        label={r.label}
                        // Removed types stay ticked (their reset button brings them back).
                        checked={selected.has(r.label) || removedTypes.has(r.label)}
                        disabled={!r.count}
                        onChange={() => {
                          if (!removedTypes.has(r.label)) toggle(r.label);
                        }}
                      />
                      <span className="shrink-0" style={{ ...textStyle("body-13"), color: "#777" }}>
                        {r.count ?? "…"}
                      </span>
                      {removedTypes.has(r.label) && (
                        <IconButton
                          icon={ArrowCounterClockwise}
                          label={`Reset ${r.label}`}
                          size="sm"
                          variant="flat"
                          disabled={!!ui.busy}
                          onClick={() => {
                            resetSmartType(r.label);
                            setPicks({ ...picks.value, [r.label]: 0 });
                          }}
                        />
                      )}
                    </div>
                  ))}
              </div>
              {hasObjects && <div className="mt-2">{overlayToggle}</div>}
              <div className="mt-2 flex flex-col gap-2">
                {nothingFound ? (
                  // Nothing found here: look across the album first; scanning again is secondary.
                  <>
                    <PrimaryButton onClick={() => void findInAlbum()}>Find in All Images</PrimaryButton>
                    <SecondaryButton
                      onClick={() => {
                        preselect.current = true;
                        scanPhoto(true);
                      }}
                    >
                      Retry
                    </SecondaryButton>
                  </>
                ) : (
                  <>
                    <PrimaryButton
                      disabled={!canRemove}
                      onClick={() => {
                        removeDetected([...selected]);
                        setPicks(NO_OBJECTS);
                      }}
                    >
                      {removeLabel}
                    </PrimaryButton>
                    <SecondaryButton onClick={() => void findInAlbum()}>Find in All Images</SecondaryButton>
                  </>
                )}
              </div>
            </>
          )}
      </div>
    </section>
  );
  const manualSection = (
    <>
      {/* Manual Patch: pick how to mark what to remove on the photo. */}
      <section className="flex flex-col gap-3">
        <div className="flex h-6 items-center justify-between">
          <SectionTitle>Manual Patch</SectionTitle>
          {/* Back to the photo as it was before anything was removed (Undo in the toast). */}
          <IconButton
            icon={ArrowCounterClockwise}
            label="Reset manual patches"
            tooltipAlign="end"
            variant="flat"
            disabled={!removalsOf(ui.photo).some((r) => !r.smart) && !hasDraft()}
            onClick={() => resetRemovals("manual")}
          />
        </div>
        {/* Masking's tool grid: four columns, so the tiles are Masking's size. */}
        <div className="grid grid-cols-4 gap-x-2.5 gap-y-3">
          {PANEL_TOOLS.map((t) => {
            // Object Brush lives under Brush (the checkbox below), so the
            // Brush tile is the one lit while it's in hand.
            const active = t.id === "brush" ? brushTile : activeRemovalTool() === t.id;
            return (
              <RemovalToolTile
                key={t.id}
                icon={t.icon}
                label={t.label}
                active={active}
                onClick={() => {
                  // Clicking the active tool puts it down again.
                  if (!active) void startTool(t.kind, "add", panelTarget(), t.variant);
                  else if (ui.tool) cancelTool();
                  else maskActions.select(ui.selMask, null);
                }}
              />
            );
          })}
        </div>
        {/* Brush's own settings, under its tile. */}
        {brushTile && <BrushOptions />}
        {/* Once a patch is removed: how to get back into it (its dot on the photo). */}
        {removalsOf(ui.photo).some((r) => !r.smart && r.done?.length) && (
          <p className="flex items-center gap-1.5 text-[13px] leading-5 text-[#777]">
            <Info size={16} weight="regular" className="shrink-0" />
            <span className="inline-flex flex-wrap items-center gap-1">
              Click
              {/* The dot as it looks on the photo. */}
              <span
                aria-label="dot"
                className="inline-block h-2.5 w-2.5 shrink-0 rounded-full border-[1.5px] border-white/70 opacity-60"
                style={{ background: "#3b82f6" }}
              />
              on the image to edit patch
            </span>
          </p>
        )}
      </section>
    </>
  );

  return (
    <div className="flex flex-col gap-4">
      {/* Manual Patch leads: drawing what to remove is the tool you reach for,
          and Smart Object Removal is the shortcut under it. */}
      {manualSection}
      <div className="h-px bg-white/5" />
      {smartSection}
    </div>
  );
}

/**
 * What sits under the Brush tile: its Size, and Object Brush as a mode of the
 * brush rather than a tool of its own — tick it and painting over something
 * picks that object out, untick it and the stroke is what it covers. Size is
 * the same `ui.brush.size` the floating toolbar sets, so the two agree.
 */
function BrushOptions() {
  const { ui } = useMaskStore();
  const objectBrush = activeRemovalTool() === "objBrush";
  // The toolbar's own scale: 0.004–0.4 of the photo shown as 2–200.
  const size = Math.max(1, Math.round(ui.brush.size / 0.002));
  const setObjectBrush = (on: boolean) => {
    const t = removalTool(on ? "objBrush" : "brush");
    const target = ui.tool?.target ?? panelTarget();
    if (ui.tool) cancelTool();
    void startTool(t.kind, "add", target, t.variant);
  };
  return (
    <div className="flex flex-col gap-3">
      <BrushSliderRow
        label="Size"
        value={size}
        min={1}
        max={200}
        initial={50}
        labelWidth={44}
        onChange={(n) => maskActions.brush({ size: Math.max(0.004, Math.min(0.4, n * 0.002)) })}
      />
      <div className="flex min-w-0 flex-col gap-1">
        <Checkbox size="sm" label="Object brush" checked={objectBrush} onChange={setObjectBrush} />
        {/* Lined up with the label: the kit's sm box (12px) + its gap (6px). */}
        <span className="pl-[18px] text-[12px] leading-4 text-[#777]">Finds the object you paint over</span>
      </div>
    </div>
  );
}

/**
 * What the panel's tools draw into: the removed area open on the photo (picked
 * from its pin — so editing a smart one keeps it Smart Object Removal's), else
 * a new removal.
 */
function panelTarget(): string {
  const { selMask, photo } = getUi();
  return removalsOf(photo).some((r) => r.id === selMask && r.done) ? selMask! : "removal";
}

// Same as the section headers in the other loupe panels (WHITE BALANCE,
// LIGHT, FACE BLEMISH…): 12px semibold uppercase.
function SectionTitle({ children }: { children: React.ReactNode }) {
  return (
    <span className="text-[12px] font-semibold uppercase tracking-wider text-neutral-200">
      {children}
    </span>
  );
}

// The design system's Button (md, 32px), stretched to fill its row.
function PrimaryButton({
  children,
  disabled,
  onClick,
}: {
  children: React.ReactNode;
  disabled?: boolean;
  onClick?: () => void;
}) {
  return (
    <Button
      variant="primary"
      size="md"
      disabled={disabled}
      onClick={onClick}
      style={{ width: "100%" }}
    >
      {children}
    </Button>
  );
}

function SecondaryButton({
  children,
  onClick,
  disabled,
}: {
  children: React.ReactNode;
  onClick?: () => void;
  disabled?: boolean;
}) {
  return (
    <Button variant="secondary" size="md" onClick={onClick} disabled={disabled} style={{ width: "100%" }}>
      {children}
    </Button>
  );
}
