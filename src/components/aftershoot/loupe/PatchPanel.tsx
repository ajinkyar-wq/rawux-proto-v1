import { useEffect, useRef } from "react";
import { useHistoryToggle, useHistoryValues } from "../history/album-history";
import { DistractionChip, RemovalToolTile } from "./RemovalParts";
import {
  ArrowCounterClockwise,
  Bell,
  Button,
  Checkbox,
  DoorOpen,
  FireExtinguisher,
  IconButton,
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

  // A scan started from "Remove from this Image": once its results are in, every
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
  // The ticked types preview their objects on the photo.
  useEffect(() => {
    maskActions.removalPicks(scanned && pickKey ? pickKey.split("|") : []);
  }, [scanned, pickKey]);
  useEffect(() => () => maskActions.removalPicks([]), []);

  const setPicks = (next: Record<string, number>) => {
    picks.onChange(next);
    picks.onCommit();
  };
  const toggle = (label: string) =>
    setPicks({ ...picks.value, [label]: picks.value[label] ? 0 : 1 });

  const selectedCount = counts
    .filter((r) => selected.has(r.label))
    .reduce((sum, r) => sum + (r.count ?? 0), 0);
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
            disabled={!smartRemoved && (!scanned || nothingFound)}
            onClick={() => {
              resetRemovals("smart");
              setScanned(false);
              if (selected.size) setPicks(NO_OBJECTS);
            }}
          />
        </span>
      </div>
      {/* Subtext under the title: what it does, or that this photo had nothing. */}
      {(!scanned || nothingFound) && (
        <p className="mt-1 text-[13px] leading-5 text-[#ababab]">
          {nothingFound ? "No distractions detected on this image" : "Removes these distraction types without drawing a mask."}
        </p>
      )}
      <div className="flex flex-col gap-2 pt-2">
          {!scanned ? (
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
                  Remove from this Image
                </PrimaryButton>
                <SecondaryButton>Remove from All Images</SecondaryButton>
              </div>
            </>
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
                        checked={selected.has(r.label)}
                        disabled={!r.count}
                        onChange={() => toggle(r.label)}
                      />
                      <span className="shrink-0 text-[10px] font-medium leading-3 text-[#777]">
                        {r.count ?? "…"}
                      </span>
                    </div>
                  ))}
              </div>
              {hasObjects && <div className="mt-2">{overlayToggle}</div>}
              <div className="mt-2 flex flex-col gap-2">
                {nothingFound ? (
                  // Nothing found: every type shows 0 (greyed); scan again instead.
                  <PrimaryButton
                    onClick={() => {
                      preselect.current = true;
                      scanPhoto(true);
                    }}
                  >
                    Retry
                  </PrimaryButton>
                ) : (
                  <PrimaryButton
                    disabled={!canRemove}
                    onClick={() => {
                      removeDetected([...selected]);
                      setPicks(NO_OBJECTS);
                    }}
                  >
                    {removeLabel}
                  </PrimaryButton>
                )}
                <SecondaryButton>Remove from All Images</SecondaryButton>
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
      <div className="flex min-w-0 items-center gap-2">
        <Checkbox size="sm" label="Object brush" checked={objectBrush} onChange={setObjectBrush} />
        <span className="min-w-0 truncate text-[12px] leading-4 text-[#777]">
          finds the object you paint over
        </span>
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

function SecondaryButton({ children, onClick }: { children: React.ReactNode; onClick?: () => void }) {
  return (
    <Button variant="secondary" size="md" onClick={onClick} style={{ width: "100%" }}>
      {children}
    </Button>
  );
}
