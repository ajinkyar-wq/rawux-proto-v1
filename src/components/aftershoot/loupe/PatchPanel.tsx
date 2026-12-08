import { useEffect } from "react";
import { Warning } from "@phosphor-icons/react";
import { Brush, Lasso, SquareDashed } from "lucide-react";
import { Checkbox } from "../primitives";
import { IconTooltip } from "../IconTooltip";
import { SliderHistoryContext, useHistoryToggle, useHistoryValues } from "../history/album-history";
import { Section } from "./EditPanel";
import { BrushSliders, MaskRow, ObjectEdgeOptions, ObjectOptions } from "./MaskingPanel";
import {
  brushArmed,
  cancelArea,
  cancelTool,
  maskActions,
  REMOVAL_TYPES,
  removalPending,
  removalsOf,
  removeArea,
  removeDetected,
  scanPhoto,
  scanResultsOf,
  startTool,
  useMaskStore,
  type ToolKind,
} from "./mask-store";

// Object Removal. Same interactions as Masking, on the photo's removals
// (mask-store): the scan's results pick objects like the People picker, the
// Manual Patch tools draw like Masking's Brush / Select Object, and the removed
// list is Masking's mask rows. The canvas side is MaskLayer (scope "removal").

type PatchTool = "brush" | "rect" | "lasso";
const PATCH_TOOLS: { id: PatchTool; label: string; icon: typeof Brush; kind: ToolKind }[] = [
  { id: "brush", label: "Brush", icon: Brush, kind: "brush" },
  { id: "rect", label: "Rectangle select", icon: SquareDashed, kind: "object" },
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
  const hasObjects = !!results && results.length > 0;
  const overlayToggle = (
    <label className="flex cursor-pointer items-center gap-2 text-[12px] text-neutral-200">
      <Checkbox checked={ui.overlay.show} onChange={(v) => maskActions.overlay({ show: v })} />
      Show Overlay
    </label>
  );

  const smartSection = (
    <div className="flex flex-col gap-2">
      {/* Title row — same header style as the other loupe panels. */}
      <div className="flex h-6 items-center gap-2">
        <SectionTitle>Smart Object Removal</SectionTitle>
        <span className="rounded border border-white/15 px-1.5 py-px text-[10px] font-medium text-neutral-200">
          Beta
        </span>
      </div>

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
                <label
                  key={r.label}
                  className={`flex h-4 min-w-0 items-center gap-2 ${
                    r.count === null ? "pointer-events-none opacity-50" : "cursor-pointer"
                  }`}
                >
                  <Checkbox checked={selected.has(r.label)} onChange={() => toggle(r.label)} />
                  <span className="flex min-w-0 items-center gap-1">
                    <span className="truncate text-[11px] leading-4 text-[#e2e2e2]">{r.label}</span>
                    <span className="shrink-0 text-[10px] font-medium leading-3 text-[#777]">
                      {r.count ?? "…"}
                    </span>
                  </span>
                </label>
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
  );
  const manualSection = (
    <>
      {/* Manual Patch: pick how to mark what to remove on the photo. */}
      <section className="flex flex-col gap-3">
        <SectionTitle>Manual Patch</SectionTitle>
        <div className="flex items-center gap-2">
          {PATCH_TOOLS.map((t) => {
            const Icon = t.icon;
            const active = t.kind === "brush" ? brushArmed() : ui.tool?.kind === t.kind;
            return (
              <IconTooltip key={t.id} label={t.label}>
                <button
                  type="button"
                  aria-label={t.label}
                  aria-pressed={active}
                  onClick={() => {
                    // Clicking the active tool puts it down again.
                    if (!active) void startTool(t.kind, "add", "removal");
                    else if (ui.tool) cancelTool();
                    else maskActions.select(ui.selMask, null);
                  }}
                  className={`flex h-8 w-8 items-center justify-center rounded-md ${
                    active
                      ? "border border-white/15 bg-white/[0.08] text-white"
                      : "text-neutral-500 hover:bg-white/[0.04] hover:text-neutral-200"
                  }`}
                >
                  <Icon className="h-4 w-4" strokeWidth={1.5} />
                </button>
              </IconTooltip>
            );
          })}
        </div>
      </section>

      <PatchToolOptions />

      {/* A drawn area waiting to be removed (same as the bar under it on the photo). */}
      {(() => {
        const r = removals.find((x) => x.id === ui.selMask);
        if (!r || ui.tool || !removalPending(r)) return null;
        return (
          <div className="flex flex-col gap-2">
            <PrimaryButton disabled={!!ui.busy} onClick={() => removeArea(r.id)}>
              Remove
            </PrimaryButton>
            <button
              type="button"
              onClick={() => cancelArea(r.id)}
              className="text-[11px] text-[#777] hover:text-[#ababab]"
            >
              Cancel
            </button>
          </div>
        );
      })()}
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

      {removals.length > 0 && (
        <>
          <div className="h-px bg-white/5" />
          <section className="flex flex-col gap-3">
            <SectionTitle>Removed</SectionTitle>
            <div className="flex flex-col gap-2">
              {removals.map((r) => (
                <MaskRow key={r.id} mask={r} active={ui.selMask === r.id} removal />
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
  const mask = removalsOf(ui.photo).find((r) => r.id === ui.selMask) ?? null;
  const sel = { mask, comp: mask?.components.find((c) => c.id === ui.selComp) ?? null };
  if (ui.tool?.kind === "object") return <ObjectOptions title="Rectangle select" modes={false} />;
  if (!ui.tool && sel.mask && sel.comp?.kind === "object" && sel.comp.shape.t === "raster")
    return <ObjectEdgeOptions comp={sel.comp} maskId={sel.mask.id} />;
  if (!brushArmed()) return null;
  return (
    <SliderHistoryContext.Provider value={null}>
      <Section title="Brush">
        <BrushSliders compId={sel.comp?.id} />
      </Section>
    </SliderHistoryContext.Provider>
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
    <button
      type="button"
      disabled={disabled}
      onClick={onClick}
      className={`flex h-9 w-full items-center justify-center rounded px-3 text-[12px] font-medium transition-colors ${
        disabled
          ? "cursor-not-allowed bg-[#1e2a45] text-[#474747]"
          : "cursor-pointer bg-[#2563eb] text-white hover:bg-[#1d56d1]"
      }`}
    >
      {children}
    </button>
  );
}

function SecondaryButton({ children }: { children: React.ReactNode }) {
  return (
    <button
      type="button"
      className="flex h-9 w-full items-center justify-center rounded bg-[#2c2c2c] px-3 text-[12px] font-medium text-[#e2e2e2] transition-colors hover:bg-[#343434]"
    >
      {children}
    </button>
  );
}
