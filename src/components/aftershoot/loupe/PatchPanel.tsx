import { useEffect } from "react";
import { useHistoryValues } from "../history/album-history";
import { RemovalToolTile } from "./RemovalParts";
import {
  ArrowCounterClockwise,
  Button,
  Checkbox,
  CircleNotch,
  colors,
  HoverTooltip,
  IconButton,
  Info,
} from "@/features/import/ui-kit";
import { useCullStore } from "@/features/import/store/useCullStore";
import { activeRemovalTool, REMOVAL_TOOLS } from "./removal-tools";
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
// (mask-store): Manual Patch's tools (Brush, Object Brush, Object Box) draw
// like Masking's Brush / Select Object; Auto remove distractions finds and
// removes the ticked types. The rows,
// pickers and options are Object Removal's own (RemovalParts), so they can
// change without touching Masking. The canvas side is MaskLayer (scope "removal").

const NO_OBJECTS = Object.fromEntries(REMOVAL_TYPES.map((r) => [r.type, 0])) as Record<
  string,
  number
>;

/** Smart removals already applied per photo and type this session: not re-applied
 *  if the user deletes them from the photo afterwards (the tick just stays). */
const applied = new Set<string>();

/** "Exit Signs" → "Exit signs" (the design's sentence case). */
const sentence = (t: string) => t.charAt(0) + t.slice(1).toLowerCase();

export function PatchPanel() {
  const { ui } = useMaskStore();
  // This panel works on removals (MaskLayer sets it too; this covers any gap).
  useEffect(() => {
    if (ui.scope !== "removal") maskActions.setScope("removal");
  }, [ui.scope]);
  // Load the fill model (MI-GAN) now, so the first Remove doesn't wait for it.
  useEffect(() => warmInpaint(), []);

  // Auto remove distractions: the ticked types, stored per image in the album
  // history (key `patch:Objects`), so they're undoable and Sync Settings'
  // "Smart Object" copies them to other photos — which then find and remove
  // the same types when they're opened here. The removals live in mask-store.
  const picks = useHistoryValues("Objects", NO_OBJECTS, (v) =>
    String(Object.values(v).filter(Boolean).length),
  );
  const ticked = REMOVAL_TYPES.map((t) => t.type).filter((t) => picks.value[t]);
  const tickKey = ticked.join("|");
  const setPick = (type: string, on: boolean) => {
    picks.onChange({ ...picks.value, [type]: on ? 1 : 0 });
    picks.onCommit();
  };
  // Removed here already (Undo on a reset can bring one back unticked: it still shows ticked).
  const removedTypes = smartRemovedTypes();
  const results = scanResultsOf();
  // Ticked but not removed yet: scan the photo if needed, then remove them.
  useEffect(() => {
    const photo = ui.photo;
    if (!photo) return;
    const want = ticked.filter((t) => !removedTypes.has(t) && !applied.has(`${photo}|${t}`));
    if (!want.length) return;
    if (!results) return void scanPhoto();
    if (ui.busy) return;
    want.forEach((t) => applied.add(`${photo}|${t}`));
    const here = new Set(pendingDetected(photo).map((o) => o.type));
    const found = want.filter((t) => here.has(t));
    const missing = want.filter((t) => !results.some((o) => o.type === t));
    if (found.length) removeDetected(found);
    if (missing.length) {
      // Not on this photo: say so and take the tick back off.
      picks.onChange({ ...picks.value, ...Object.fromEntries(missing.map((t) => [t, 0])) });
      picks.onCommit();
      useCullStore
        .getState()
        .showToast(`No ${missing.map((t) => sentence(t).toLowerCase()).join(", ")} found`, undefined, "canvas");
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ui.photo, tickKey, !!results, ui.busy, removedTypes.size]);

  // The Manual Patch tile lit for the tool in hand.
  const tool = activeRemovalTool();
  const brushy = tool === "brush" || tool === "objBrush";

  const smartSection = (
    <section className="flex flex-col gap-3">
      {/* Header: Manual Patch's (section title, reset on the right), with the
          info tooltip and the Beta tag after the title. */}
      <div className="flex flex-col gap-1">
        <div className="flex h-6 items-center justify-between">
          <div className="flex min-w-0 items-center gap-2">
            <SectionTitle>Auto remove distractions</SectionTitle>
            <HoverTooltip message="Use Sync Settings to remove these from multiple images">
              <span className="inline-flex text-[#ababab]" aria-label="Use Sync Settings to remove these from multiple images">
                <Info size={16} weight="regular" />
              </span>
            </HoverTooltip>
            <span className="inline-flex h-5 items-center rounded-[4px] border-[0.5px] border-[#474747] bg-[#111111d9] px-1 text-[11px] font-medium leading-3 text-[#e2e2e2]">
              Beta
            </span>
          </div>
          {/* Brings back what it removed on this photo and clears the ticks (Undo in the toast). */}
          <IconButton
            icon={ArrowCounterClockwise}
            label="Reset auto removals"
            tooltipAlign="end"
            variant="flat"
            disabled={!!ui.busy || (!ticked.length && !removedTypes.size)}
            onClick={() => {
              REMOVAL_TYPES.forEach(({ type }) => applied.delete(`${ui.photo}|${type}`));
              if (ticked.length) {
                picks.onChange(NO_OBJECTS);
                picks.onCommit();
              }
              resetRemovals("smart");
            }}
          />
        </div>
        <p className="text-[12px] leading-4 text-[#777]">Pick the objects to find and remove from this image</p>
      </div>
      {/* Labels in #ababab as in the design (the kit's Checkbox labels are
          #e2e2e2; changed here only, not for every checkbox). */}
      <div className="flex flex-col gap-2 [&_button>span:last-child]:!text-[#ababab]">
        {REMOVAL_TYPES.map(({ type }) => {
          const on = !!picks.value[type] || removedTypes.has(type);
          // Scanned and not on this photo: nothing to tick.
          const notFound = !!results && !on && !results.some((o) => o.type === type);
          const box = (
            <Checkbox
              size="sm"
              label={sentence(type)}
              checked={on}
              disabled={!!ui.busy || notFound}
              onChange={(v) => {
                if (v) return setPick(type, true);
                // Untick: the photo comes back there (Undo in the toast).
                setPick(type, false);
                applied.delete(`${ui.photo}|${type}`);
                resetSmartType(type);
              }}
            />
          );
          // Ticked, not removed yet: being found (scan) or removed.
          const finding = on && !removedTypes.has(type) && (!!ui.scanning || !!ui.busy || !results);
          // The row's end: its status — "Finding" with a spinner, or "Not found".
          // Not found: the box dimmed (the kit's disabled look) and the label in
          // the disabled text colour.
          return (
            <div
              key={type}
              className={`flex w-full items-center justify-between gap-2 ${
                notFound
                  ? "[&_button]:!opacity-100 [&_button>span:first-child]:opacity-50 [&_button>span:last-child]:!text-[var(--ui-type-3)]"
                  : ""
              }`}
            >
              {box}
              {finding ? (
                <span className="inline-flex items-center gap-1 text-[12px] leading-4" style={{ color: colors.type.disabled }}>
                  <CircleNotch size={12} className="animate-spin" />
                  Finding
                </span>
              ) : notFound ? (
                <span className="text-[12px] italic leading-4" style={{ color: colors.type.disabled }}>
                  Not found
                </span>
              ) : null}
            </div>
          );
        })}
      </div>
    </section>
  );

  const manualSection = (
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
      {/* Three tiles, 88px each (Retouching Explorations), so "Object Brush" fits. */}
      <div className="grid grid-cols-[repeat(3,88px)] gap-2">
        {REMOVAL_TOOLS.map((t) => {
          const active = tool === t.id;
          return (
            <RemovalToolTile
              key={t.id}
              icon={t.icon}
              label={t.label}
              active={active}
              onClick={() => {
                // Clicking the active tool puts it down again.
                if (active) {
                  if (ui.tool) cancelTool();
                  else maskActions.select(ui.selMask, null);
                  return;
                }
                // From one tool to another: the new one draws where the last one did.
                const target = ui.tool?.target ?? panelTarget();
                if (ui.tool) cancelTool();
                void startTool(t.kind, "add", target, t.variant);
              }}
            />
          );
        })}
      </div>
      {/* Brush Size, under Brush / Object Brush. */}
      {brushy && <BrushOptions />}
      {/* Once a patch is removed: how to get back into it (its dot on the photo). */}
      {removalsOf(ui.photo).some((r) => !r.smart && r.done?.length) && (
        <p className="flex items-center gap-2 text-[13px] leading-4 text-[#777]">
          <Info size={16} weight="regular" className="shrink-0" />
          Click a patch dot on the image to edit it
        </p>
      )}
    </section>
  );

  return (
    <div className="flex flex-col gap-4">
      {/* Manual Patch leads; Auto remove distractions is a light option under it. */}
      {manualSection}
      <div className="h-px bg-white/5" />
      {smartSection}
    </div>
  );
}

/**
 * Under the Brush / Object Brush tiles: the brush Size (the same `ui.brush.size`
 * the canvas bars set, so they agree).
 */
function BrushOptions() {
  const { ui } = useMaskStore();
  // 0.004–0.4 of the photo shown as 2–200.
  const size = Math.max(1, Math.round(ui.brush.size / 0.002));
  return (
    <BrushSliderRow
      label="Size"
      value={size}
      min={1}
      max={200}
      initial={50}
      labelWidth={44}
      onChange={(n) => maskActions.brush({ size: Math.max(0.004, Math.min(0.4, n * 0.002)) })}
    />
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
