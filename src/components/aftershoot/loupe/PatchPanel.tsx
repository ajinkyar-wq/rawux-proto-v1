import { useEffect, useState } from "react";
import {
  BoundingBox,
  CaretDown,
  Mountains,
  PaintBrush,
  User,
  UsersThree,
  Warning,
} from "@phosphor-icons/react";
import { SliderHistoryContext, useHistoryToggle, useHistoryValues } from "../history/album-history";
import { Section } from "./EditPanel";
import {
  RemovalBrushSliders,
  RemovalLandscapePicker,
  RemovalObjectEdgeOptions,
  RemovalObjectOptions,
  RemovalPeoplePicker,
  RemovalRow,
  type RemovalMenuItem,
} from "./RemovalParts";
import {
  Button,
  Checkbox,
  IconButton,
  Lasso,
  PaintBrush as BrushIcon,
  Selection,
  type Icon,
} from "@/features/import/ui-kit";
import { type as dsType } from "@/features/import/ui-kit/tokens";
import {
  brushArmed,
  cancelTool,
  DRAFT_ID,
  draftActions,
  draftLayer,
  layersOf,
  maskActions,
  REMOVAL_TYPES,
  removalsOf,
  removeDetected,
  removeDraft,
  scanPhoto,
  scanResultsOf,
  startTool,
  useMaskStore,
  type Mode,
  type Removal,
  type ToolKind,
} from "./mask-store";

// Object Removal. Same interactions as Masking, on the photo's removals
// (mask-store): the scan's results pick objects like the People picker, the
// Manual Patch tools draw like Masking's Brush / Select Object. The rows,
// pickers and options are Object Removal's own (RemovalParts), so they can
// change without touching Masking. The canvas side is MaskLayer (scope "removal").

type PatchTool = "brush" | "rect" | "lasso";
const PATCH_TOOLS: {
  id: PatchTool;
  label: string;
  icon: Icon;
  kind: ToolKind;
  variant?: "box" | "brush";
}[] = [
  { id: "brush", label: "Brush", icon: BrushIcon, kind: "brush" },
  { id: "rect", label: "Rectangle select", icon: Selection, kind: "object", variant: "box" },
  { id: "lasso", label: "Lasso", icon: Lasso, kind: "lasso" },
];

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
    <div className="flex flex-col gap-2">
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
            className={`text-neutral-400 transition-transform ${smartOpen ? "" : "-rotate-90"}`}
          />
          <SectionTitle>Smart Object Removal</SectionTitle>
        </button>
        <span className="rounded border border-white/15 px-1.5 py-px text-[10px] font-medium text-neutral-200">
          Beta
        </span>
      </div>
      {smartOpen && (
        <>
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
        </>
      )}
    </div>
  );
  const manualSection = (
    <>
      {/* Manual Patch: pick how to mark what to remove on the photo. */}
      <section className="flex flex-col gap-3">
        <SectionTitle>Manual Patch</SectionTitle>
        <div className="flex items-center gap-2">
          {PATCH_TOOLS.map((t) => {
            const active = t.kind === "brush" ? brushArmed() : ui.tool?.kind === t.kind;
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

      {/* With a draft or an Editing section, its tool options and pickers sit there. */}
      {!draftLayer() && !editingRemoval && (
        <>
          <PatchToolOptions />
          {ui.peoplePicker && <RemovalPeoplePicker />}
          {ui.landPicker && <RemovalLandscapePicker />}
        </>
      )}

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

/** Brush: Size / Feather / Flow. Rectangle select: Feather / Edge (and after, per object). */
function PatchToolOptions() {
  const { ui } = useMaskStore();
  const mask = layersOf(ui.photo, "removal").find((r) => r.id === ui.selMask) ?? null;
  const sel = { mask, comp: mask?.components.find((c) => c.id === ui.selComp) ?? null };
  if (ui.tool?.kind === "object")
    return ui.tool.variant === "brush" ? (
      <RemovalObjectOptions title="Object Brush" size />
    ) : (
      <RemovalObjectOptions title="Rectangle select" />
    );
  if (!ui.tool && sel.mask && sel.comp?.kind === "object" && sel.comp.shape.t === "raster")
    return <RemovalObjectEdgeOptions comp={sel.comp} layerId={sel.mask.id} />;
  if (!brushArmed()) return null;
  return (
    <SliderHistoryContext.Provider value={null}>
      <Section title="Brush">
        <RemovalBrushSliders compId={sel.comp?.id} />
      </Section>
    </SliderHistoryContext.Provider>
  );
}

/* ---------------------------------------------------------- removal draft */

type DraftItem = {
  label: string;
  kind: ToolKind;
  variant?: "box" | "brush";
  icon: React.ReactNode;
};
const ic = (I: typeof User) => <I size={16} weight="light" />;
const OBJECT_BOX: DraftItem = {
  label: "Object Box",
  kind: "object",
  variant: "box",
  icon: ic(BoundingBox),
};
const OBJECT_BRUSH: DraftItem = {
  label: "Object Brush",
  kind: "object",
  variant: "brush",
  icon: ic(PaintBrush),
};
const BRUSH: DraftItem = { label: "Brush", kind: "brush", icon: ic(PaintBrush) };
const PEOPLE: DraftItem = { label: "People…", kind: "people", icon: ic(UsersThree) };
// No Subject / Sky / Landscape under Add: those take whole regions, not objects.
const DRAFT_ADD: DraftItem[] = [PEOPLE, OBJECT_BOX, OBJECT_BRUSH, BRUSH];
// Subtract = keep these out of the removal.
const DRAFT_SUBTRACT: DraftItem[] = [
  { label: "Subject", kind: "subject", icon: ic(User) },
  PEOPLE,
  { label: "Landscape…", kind: "landscape", icon: ic(Mountains) },
  OBJECT_BOX,
  OBJECT_BRUSH,
  BRUSH,
];

/** Add / Subtract menus for the draft ("removal") or a removed area (its id). */
function removalMenus(target: string) {
  return (mode: Mode): RemovalMenuItem[] => [
    ...(mode === "subtract" ? [{ label: "Keep", heading: true, onClick: () => undefined }] : []),
    ...(mode === "add" ? DRAFT_ADD : DRAFT_SUBTRACT).map((it) => ({
      label: it.label,
      icon: it.icon,
      onClick: () => void startTool(it.kind, mode, target, it.variant),
    })),
  ];
}

/**
 * A removed area being changed (Add / Subtract on it, or painting into it):
 * "Editing “Removal 2”" (Applied) at the top like the draft, its row, then
 * Delete removal · Done. Changes apply right away, so there's nothing to save.
 */
function EditingEntry({ removal }: { removal: Removal }) {
  const { ui } = useMaskStore();
  return (
    <>
      <section className="flex flex-col gap-3">
        <div className="flex h-6 items-center gap-2">
          <SectionTitle>Editing “{removal.name}”</SectionTitle>
          <span className="rounded bg-emerald-500/15 px-1.5 py-px text-[10px] font-medium text-emerald-300">
            Applied
          </span>
        </div>
        <RemovalRow
          removal={removal}
          active={ui.selMask === removal.id}
          addItems={removalMenus(removal.id)}
        />
        {ui.peoplePicker && <RemovalPeoplePicker />}
        {ui.landPicker && <RemovalLandscapePicker />}
        <p className="text-[11px] leading-4 text-neutral-500">
          Changes apply right away. Draw to add, hold ⌥ to subtract.
        </p>
        <div className="flex gap-2">
          <div className="flex-1">
            <SecondaryButton danger onClick={() => maskActions.deleteMask(removal.id)}>
              Delete removal
            </SecondaryButton>
          </div>
          <div className="flex-1">
            <PrimaryButton onClick={maskActions.doneEditing}>Done</PrimaryButton>
          </div>
        </div>
      </section>
      <PatchToolOptions />
    </>
  );
}

/**
 * The removal being drawn: a "New removal" section (Draft) holding it as an
 * accordion row like a mask in Masking — its sub-masks and Add / Subtract open
 * under it — then Clear · Remove. The picked tool's options and pickers sit
 * outside the row, below, as in Masking.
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
        {ui.peoplePicker && <RemovalPeoplePicker />}
        {ui.landPicker && <RemovalLandscapePicker />}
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

function SecondaryButton({
  children,
  onClick,
  danger = false,
}: {
  children: React.ReactNode;
  onClick?: () => void;
  /** Destructive action (Delete removal): the DS error text colour. */
  danger?: boolean;
}) {
  return (
    <Button
      variant="secondary"
      size="md"
      onClick={onClick}
      style={{ width: "100%", ...(danger ? { color: dsType.error } : {}) }}
    >
      {children}
    </Button>
  );
}
