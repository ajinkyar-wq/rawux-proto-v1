import { useEffect, useState } from "react";
import {
  CaretDown,
  Warning,
} from "@phosphor-icons/react";
import { useHistoryToggle, useHistoryValues } from "../history/album-history";
import {
  RemovalObjectEdgeOptions,
  RemovalRow,
  type RemovalMenuItem,
} from "./RemovalParts";
import {
  Button,
  Checkbox,
  IconButton,
} from "@/features/import/ui-kit";
import { activeRemovalTool, REMOVAL_TOOLS } from "./removal-tools";
import { warmInpaint } from "./inpaint";
import {
  cancelTool,
  DRAFT_ID,
  draftActions,
  draftLayer,
  layersOf,
  maskActions,
  REMOVAL_TYPES,
  removalsOf,
  removeDetected,
  removalPending,
  removeArea,
  cancelArea,
  removeDraft,
  scanPhoto,
  scanResultsOf,
  startTool,
  useMaskStore,
  type Mode,
  type Removal,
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

  const removals = removalsOf(ui.photo);
  const smartDone = removals.some((r) => r.smart);
  const editingRemoval = removals.find((r) => r.id === ui.editing) ?? null;
  const listed = removals.filter((r) => r !== editingRemoval);
  // A manual removal in progress (a draft, or a Manual Patch / Add / Subtract
  // tool out) folds Smart Object Removal away; opening / closing it by hand
  // holds until that changes.
  const manualBusy =
    !!draftLayer() || !!ui.editing || (ui.scope === "removal" && ui.tool?.target === "removal");
  const [smartPinned, setSmartPinned] = useState<boolean | null>(null);
  useEffect(() => setSmartPinned(null), [manualBusy]);
  const smartOpen = smartPinned ?? !manualBusy;
  const hasObjects = !!results && results.length > 0;
  const overlayToggle = (
    <Checkbox
      size="sm"
      label="Show Overlay"
      checked={ui.overlay.show}
      onChange={(v) => maskActions.overlay({ show: v })}
    />
  );

  const smartSection = (
    <div className="flex flex-col">
      {/* Title row — an accordion like the Edit panel's sections. Folded while a
          manual removal is going on (open it again any time). */}
      <div className="flex h-6 items-center gap-2">
        <button
          type="button"
          aria-expanded={smartOpen}
          onClick={() => setSmartPinned(!smartOpen)}
          className="flex items-center gap-2"
        >
          <CaretDown
            size={12}
            weight="fill"
            className={`text-neutral-400 transition-transform duration-300 ease-[cubic-bezier(0.4,0,0.2,1)] motion-reduce:transition-none ${smartOpen ? "" : "-rotate-90"}`}
          />
          <SectionTitle>Smart Object Removal</SectionTitle>
        </button>
        <span className="rounded border border-white/15 px-1.5 py-px text-[10px] font-medium text-neutral-200">
          Beta
        </span>
      </div>
      {/* Height animates (grid rows 0fr ⇄ 1fr) with a fade, so folding and
          opening glide instead of jumping. Kept mounted; inert while folded. */}
      <div
        inert={!smartOpen}
        aria-hidden={!smartOpen}
        className={`grid transition-[grid-template-rows,opacity] duration-300 ease-[cubic-bezier(0.4,0,0.2,1)] motion-reduce:transition-none ${
          smartOpen ? "grid-rows-[1fr] opacity-100" : "grid-rows-[0fr] opacity-0"
        }`}
      >
        <div className="min-h-0 overflow-hidden">
        <div className="flex flex-col gap-2 pt-2">
          {!scanned ? (
            <>
              <img
                src="/patch/graphic.png"
                alt=""
                draggable={false}
                className="w-full rounded object-cover"
              />
              <p className="text-[12px] leading-4 text-[#ababab]">
                Aftershoot currently removes a fixed set of 4 distraction types.
              </p>
              <div className="mt-1 flex flex-col gap-2">
                <PrimaryButton
                  onClick={() => {
                    setScanned(true);
                    scanPhoto();
                  }}
                >
                  Remove from this Image
                </PrimaryButton>
                <SecondaryButton>Remove from All Images</SecondaryButton>
              </div>
            </>
          ) : results && results.length === 0 ? (
            <div className="mt-1 flex w-full flex-col items-center gap-4 rounded bg-[#242424] p-5">
              <Warning size={32} className="text-[#e2e2e2]" />
              <div className="flex flex-col gap-1 text-center">
                <p className="text-[16px] font-semibold leading-5 text-[#e2e2e2]">
                  No distractions detected
                </p>
                <p className="text-[13px] leading-4 text-[#ababab]">Think we missed something?</p>
              </div>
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
                        checked={selected.has(r.label)}
                        disabled={r.count === null}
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
                <PrimaryButton
                  disabled={!canRemove}
                  onClick={() => {
                    removeDetected([...selected]);
                    setPicks(NO_OBJECTS);
                  }}
                >
                  {removeLabel}
                </PrimaryButton>
                <SecondaryButton>Remove from All Images</SecondaryButton>
                <button
                  type="button"
                  onClick={() => {
                    setScanned(false);
                    if (selected.size) setPicks(NO_OBJECTS);
                  }}
                  className="text-[11px] text-[#777] hover:text-[#ababab]"
                >
                  Reset preview
                </button>
              </div>
            </>
          )}
        </div>
        </div>
      </div>
    </div>
  );
  const manualSection = (
    <>
      {/* Manual Patch: pick how to mark what to remove on the photo. */}
      <section className="flex flex-col gap-3">
        <SectionTitle>Manual Patch</SectionTitle>
        <div className="flex items-center gap-2">
          {REMOVAL_TOOLS.map((t) => {
            const active = activeRemovalTool() === t.id;
            return (
              <IconButton
                key={t.id}
                icon={t.icon}
                label={t.label}
                active={active}
                aria-pressed={active}
                onClick={() => {
                  // Clicking the active tool puts it down again.
                  if (!active) void startTool(t.kind, "add", "removal", t.variant);
                  else if (ui.tool) cancelTool();
                  else maskActions.select(ui.selMask, null);
                }}
              />
            );
          })}
        </div>
      </section>

      {/* With a draft or an Editing section, its options sit there. */}
      {!draftLayer() && !editingRemoval && <PatchToolOptions />}

      {/* The ongoing removal (not saved yet). */}
      <DraftEntry />

      {/* A removed area being changed: up here like the draft, not in the list. */}
      {editingRemoval && <EditingEntry removal={editingRemoval} />}
    </>
  );

  return (
    <div className="flex flex-col gap-4">
      {/* Once the scan's objects are removed on this photo, Manual Patch moves
          to the top: what's left to fix is by hand. */}
      {smartDone ? (
        <>
          {manualSection}
          <div className="h-px bg-white/5" />
          {smartSection}
        </>
      ) : (
        <>
          {smartSection}
          <div className="h-px bg-white/5" />
          {manualSection}
        </>
      )}

      {listed.length > 0 && (
        <>
          <div className="h-px bg-white/5" />
          <section className="flex flex-col gap-3">
            <SectionTitle>Removed</SectionTitle>
            <div className="flex flex-col gap-2">
              {listed.map((r) => (
                <RemovalRow
                  key={r.id}
                  removal={r}
                  active={ui.selMask === r.id}
                  addItems={removalMenus(r.id)}
                />
              ))}
            </div>
            {!hasObjects && overlayToggle}
          </section>
        </>
      )}
    </div>
  );
}

/**
 * A selected object in a removal: its Feather / Edge. The tools' own settings
 * (brush Size / Feather / Flow, Select Object Feather / Edge) are on the
 * floating toolbar only.
 */
function PatchToolOptions() {
  const { ui } = useMaskStore();
  const mask = layersOf(ui.photo, "removal").find((r) => r.id === ui.selMask) ?? null;
  const comp = mask?.components.find((c) => c.id === ui.selComp) ?? null;
  if (ui.tool || !mask || comp?.kind !== "object" || comp.shape.t !== "raster") return null;
  return <RemovalObjectEdgeOptions comp={comp} layerId={mask.id} />;
}

/* ---------------------------------------------------------- removal draft */

/**
 * Add / Subtract menus for the draft ("removal") or a removed area (its id):
 * Retouch's own tools only (no Subject / People / Landscape), same as the
 * Manual Patch row and the toolbar.
 */
function removalMenus(target: string) {
  return (mode: Mode): RemovalMenuItem[] =>
    REMOVAL_TOOLS.map((t) => {
      const I = t.icon;
      return {
        label: t.label,
        icon: <I size={16} weight="light" />,
        onClick: () => void startTool(t.kind, mode, target, t.variant),
      };
    });
}

/**
 * A removed area being changed (Add / Subtract on it, or painting into it):
 * "Editing “Removal 2”" at the top like the draft, its row, then Clear · Save
 * Changes — the same pair as the bar on the photo. Changes wait for Save
 * Changes; Clear takes it back to what was removed.
 */
function EditingEntry({ removal }: { removal: Removal }) {
  const { ui } = useMaskStore();
  const changed = removalPending(removal);
  return (
    <>
      <section className="flex flex-col gap-3">
        <div className="flex h-6 items-center gap-2">
          <SectionTitle>Editing “{removal.name}”</SectionTitle>
          {changed ? (
            <span className="rounded border border-white/15 px-1.5 py-px text-[10px] font-medium text-neutral-200">
              Unsaved
            </span>
          ) : (
            <span className="rounded bg-emerald-500/15 px-1.5 py-px text-[10px] font-medium text-emerald-300">
              Applied
            </span>
          )}
        </div>
        <RemovalRow
          removal={removal}
          active={ui.selMask === removal.id}
          addItems={removalMenus(removal.id)}
        />
        <p className="text-[11px] leading-4 text-neutral-500">
          Draw to add, hold ⌥ to subtract. Save Changes to apply.
        </p>
        <div className="flex gap-2">
          <div className="flex-1">
            <SecondaryButton onClick={() => cancelArea(removal.id)}>Clear</SecondaryButton>
          </div>
          <div className="flex-1">
            <PrimaryButton disabled={!changed || !!ui.busy} onClick={() => removeArea(removal.id)}>
              Save Changes <span className="ml-1.5 text-white/60">↵</span>
            </PrimaryButton>
          </div>
        </div>
      </section>
      <PatchToolOptions />
    </>
  );
}

/**
 * The removal being drawn: a "New removal" section (Draft) holding it as one
 * row (no list of its strokes / objects) with Add / Subtract under it, then
 * Clear · Remove. A just-made object's Feather / Edge sit below.
 */
function DraftEntry() {
  const { ui } = useMaskStore();
  const d = draftLayer();
  if (!d) return null;
  return (
    <>
      <section className="flex flex-col gap-3">
        <div className="flex h-6 items-center gap-2">
          <SectionTitle>New removal</SectionTitle>
          <span className="rounded border border-white/15 px-1.5 py-px text-[10px] font-medium text-neutral-200">
            Draft
          </span>
        </div>
        <RemovalRow
          removal={d}
          active={ui.selMask === DRAFT_ID}
          draft
          addItems={removalMenus("removal")}
        />
        <div className="flex gap-2">
          <div className="flex-1">
            <SecondaryButton onClick={draftActions.clear}>Clear</SecondaryButton>
          </div>
          <div className="flex-1">
            <PrimaryButton disabled={!!ui.busy} onClick={removeDraft}>
              Remove <span className="ml-1.5 text-white/60">↵</span>
            </PrimaryButton>
          </div>
        </div>
      </section>
      <PatchToolOptions />
    </>
  );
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
