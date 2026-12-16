import { useEffect, useState, type ReactNode } from "react";
import { createPortal } from "react-dom";
import * as DM from "@radix-ui/react-dropdown-menu";
import {
  Check,
  ChevronDown,
  ChevronRight,
  Info,
  Share,
  X,
} from "lucide-react";

// Export: the AppBar's Export button, its dropdown, and the Export to Folder
// modal. Self-contained (React, Radix dropdown-menu, lucide only) so the same
// file drops into any fork of this proto. Menu styling matches the right-click
// menu (PhotoContextMenu).
//
// Use:
//   <ExportButton count={n} nudge="edit" onNudge={…} onExport={…} />
//   openExportFolder(n)   // e.g. from the right-click "Export to Folder…"

/* ----------------------------- Menu styling ----------------------------- */

const CELL =
  "flex cursor-default select-none items-center gap-1.5 rounded px-2 py-2 text-[12px] font-medium leading-4 text-[#ababab] outline-none data-[highlighted]:bg-[rgba(226,226,226,0.1)] data-[highlighted]:text-[#e2e2e2] data-[state=open]:bg-[rgba(226,226,226,0.1)] data-[state=open]:text-[#e2e2e2] data-[disabled]:pointer-events-none data-[disabled]:text-[#5a5a5a]";
const PANEL =
  "z-[200] flex flex-col gap-0.5 rounded-lg border border-[#474747] bg-[#242424] p-1 font-[Geist,-apple-system,BlinkMacSystemFont,'Segoe_UI',sans-serif] shadow-2xl";
const SECTION_TITLE =
  "px-2 pb-1 pt-2 text-[11px] font-medium uppercase tracking-[0.5px] text-[#777]";

function MenuItem({
  icon,
  label,
  onSelect,
}: {
  icon?: ReactNode;
  label: string;
  onSelect: () => void;
}) {
  return (
    <DM.Item onSelect={onSelect} className={CELL}>
      {icon && <span className="flex size-4 shrink-0 items-center justify-center">{icon}</span>}
      <span className="flex-1 truncate">{label}</span>
    </DM.Item>
  );
}

function Separator() {
  return <DM.Separator className="mx-1 h-px shrink-0 bg-[#474747]" />;
}

/* ---------------------------- Open from anywhere ---------------------------- */

const OPEN_EVENT = "aftershoot:export-folder";

/** Opens the Export to Folder modal (needs an <ExportButton /> mounted). */
export function openExportFolder(count: number) {
  window.dispatchEvent(new CustomEvent(OPEN_EVENT, { detail: { count } }));
}

/* ------------------------------ Export button ------------------------------ */

export type ExportNudge = "edit" | "retouch" | null;

export type ExportButtonProps = {
  /** Photos the export acts on (the selection, or the whole album). */
  count?: number;
  /** Banner at the top of the menu: photos not edited yet / retouching found. */
  nudge?: ExportNudge;
  /** "Try Editing" / "Try Retouching". */
  onNudge?: (nudge: Exclude<ExportNudge, null>) => void;
  /** An export started: target is "Folder", "Final JPEG", "Photoshop", … */
  onExport?: (target: string, count: number) => void;
};

const NUDGE = {
  edit: {
    title: "You haven't edited these photos yet",
    body: "Try AI Editing to bring out the best before exporting.",
    cta: "Try Editing",
    bg: "radial-gradient(120% 140% at 100% 100%, rgba(150,95,55,0.45) 0%, rgba(80,55,40,0.25) 55%, rgba(48,48,48,0.6) 100%)",
  },
  retouch: {
    title: "Found Retouching Opportunities",
    body: "Try Retouching for a polished finish before exporting.",
    cta: "Try Retouching",
    bg: "radial-gradient(120% 140% at 100% 100%, rgba(110,120,60,0.45) 0%, rgba(70,72,45,0.25) 55%, rgba(48,48,48,0.6) 100%)",
  },
} as const;

export function ExportButton({ count = 1, nudge = null, onNudge, onExport }: ExportButtonProps) {
  const [modal, setModal] = useState<null | { count: number }>(null);
  // The banner can be dismissed; it comes back when the nudge kind changes.
  const [dismissed, setDismissed] = useState<ExportNudge>(null);
  const banner = nudge && dismissed !== nudge ? NUDGE[nudge] : null;

  useEffect(() => {
    const open = (e: Event) => {
      setModal({ count: (e as CustomEvent<{ count: number }>).detail.count });
    };
    window.addEventListener(OPEN_EVENT, open);
    return () => window.removeEventListener(OPEN_EVENT, open);
  }, []);

  const noun = `${count} ${count === 1 ? "Photo" : "Photos"}`;

  return (
    <>
      <DM.Root modal={false}>
        <DM.Trigger asChild>
          <button className="flex h-7 items-center justify-center gap-1 rounded bg-[#303030] pl-2 pr-3 text-[12px] font-medium text-[#e2e2e2] outline-none hover:bg-[#383838] data-[state=open]:bg-[#383838]">
            <Share className="size-4" strokeWidth={1.5} />
            Export
          </button>
        </DM.Trigger>
        <DM.Portal>
          <DM.Content align="end" sideOffset={6} className={`${PANEL} w-[248px]`}>
            {banner && nudge && (
              <div
                className="relative mb-0.5 rounded-md border border-white/[0.08] px-2.5 pb-2.5 pt-2"
                style={{ background: banner.bg }}
              >
                <button
                  onClick={() => setDismissed(nudge)}
                  className="absolute right-1.5 top-1.5 rounded p-0.5 text-[#ababab] hover:bg-white/10 hover:text-white"
                  aria-label="Dismiss"
                >
                  <X className="size-3.5" strokeWidth={1.5} />
                </button>
                <div className="pr-5 text-[12px] font-medium leading-4 text-[#e2e2e2]">
                  {banner.title}
                </div>
                <p className="mt-1 text-[11px] leading-[15px] text-[#ababab]">{banner.body}</p>
                <DM.Item
                  onSelect={() => onNudge?.(nudge)}
                  className="mt-1.5 inline-block cursor-pointer text-[11px] font-medium text-[#ababab] underline underline-offset-2 outline-none hover:text-white data-[highlighted]:text-white"
                >
                  {banner.cta}
                </DM.Item>
              </div>
            )}
            <div className="px-2 pb-1 pt-1.5 text-[11px] font-medium text-[#ababab]">
              {noun} Selected
            </div>
            <Separator />
            <MenuItem
              label="Export to Folder…"
              onSelect={() => setModal({ count })}
            />
            <MenuItem
              label="Previous Settings"
              onSelect={() => onExport?.("Previous Settings", count)}
            />
            <MenuItem
              label="Final"
              onSelect={() => onExport?.("Final JPEG", count)}
            />
            <Separator />
            <div className={SECTION_TITLE}>Open in</div>
            <MenuItem
              label="Lightroom Classic"
              onSelect={() => onExport?.("Lightroom Classic", count)}
            />
            <MenuItem
              label="Photoshop"
              onSelect={() => onExport?.("Photoshop", count)}
            />
            <DM.Sub>
              <DM.SubTrigger className={CELL}>
                <span className="flex-1 truncate">Other Apps</span>
                <ChevronRight className="size-4 text-[#777]" strokeWidth={1.5} />
              </DM.SubTrigger>
              <DM.Portal>
                <DM.SubContent sideOffset={6} alignOffset={-4} className={`${PANEL} w-[180px]`}>
                  {["Lightroom", "Capture One", "Adobe Bridge"].map((app) => (
                    <MenuItem key={app} label={app} onSelect={() => onExport?.(app, count)} />
                  ))}
                </DM.SubContent>
              </DM.Portal>
            </DM.Sub>
          </DM.Content>
        </DM.Portal>
      </DM.Root>

      {modal &&
        createPortal(
          <ExportFolderModal
            count={modal.count}
            onClose={() => setModal(null)}
            onExport={() => {
              onExport?.("Folder", modal.count);
              setModal(null);
            }}
          />,
          document.body,
        )}
    </>
  );
}

/* --------------------------- Export to Folder modal --------------------------- */

export type ExportSettings = {
  location: string;
  subfolder: boolean;
  subfolderName: string;
  divide: boolean;
  divideBy: string;
  naming: string;
  start: string;
  customName: string;
  type: string;
  qualityMode: "percent" | "size";
  quality: number;
  sizeLimit: string;
  colorSpace: string;
  sizing: string;
  width: string;
  height: string;
  edge: string;
  sizeUnit: string;
  resolution: string;
  resUnit: string;
  watermark: string;
  trainProfile: boolean;
};

const DEFAULTS: ExportSettings = {
  location: "Same Folder as Original",
  subfolder: false,
  subfolderName: "Untitled",
  divide: false,
  divideBy: "AI Cull Groups",
  naming: "Original Filename",
  start: "01",
  customName: "Untitled",
  type: "JPEG",
  qualityMode: "percent",
  quality: 100,
  sizeLimit: "100",
  colorSpace: "sRGB IEC61966-2.1",
  sizing: "Full Size",
  width: "1000",
  height: "1000",
  edge: "2048",
  sizeUnit: "Pixels",
  resolution: "72",
  resUnit: "Pixels per inch",
  watermark: "No Watermark",
  trainProfile: true,
};

const OPTIONS = {
  location: ["Same Folder as Original", "Desktop", "Pictures", "Choose Folder…"],
  divideBy: ["AI Cull Groups", "Star Rating", "Color Label"],
  naming: [
    "Original Filename",
    "Custom Name",
    "Sequence - Custom Name",
    "Custom Name - Sequence",
    "Date - Original Filename",
  ],
  type: ["JPEG", "TIFF", "PNG", "DNG", "PSD"],
  colorSpace: ["sRGB IEC61966-2.1", "Adobe RGB (1998)", "Display P3", "ProPhoto RGB"],
  sizing: ["Full Size", "Width & Height", "Long Edge", "Short Edge"],
  sizeUnit: ["Pixels", "Inches", "cm"],
  resUnit: ["Pixels per inch", "Pixels per cm"],
  watermark: ["No Watermark", "Logo – Bottom Right", "Text – Copyright", "Edit Watermarks…"],
};

const EXT: Record<string, string> = { JPEG: "jpg", TIFF: "tif", PNG: "png", DNG: "dng", PSD: "psd" };

function exampleName(s: ExportSettings) {
  const ext = EXT[s.type] ?? "jpg";
  const name = s.customName || "Untitled";
  const seq = s.start || "01";
  switch (s.naming) {
    case "Custom Name":
      return `${name}.${ext}`;
    case "Custom Name - Sequence":
      return `${name}-${seq}.${ext}`;
    case "Date - Original Filename":
      return `2026-12-16-DSC03000.${ext}`;
    default:
      return `${seq}-${name}.${ext}`;
  }
}

export function ExportFolderModal({
  count,
  onClose,
  onExport,
}: {
  count: number;
  onClose: () => void;
  onExport: (settings: ExportSettings) => void;
}) {
  const [s, setS] = useState<ExportSettings>(DEFAULTS);
  const set = <K extends keyof ExportSettings>(key: K, value: ExportSettings[K]) =>
    setS((prev) => ({ ...prev, [key]: value }));

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);

  const noun = `${count} ${count === 1 ? "Photo" : "Photos"}`;
  const custom = s.naming !== "Original Filename";
  const hasQuality = s.type === "JPEG";

  return (
    <div
      className="fixed inset-0 z-[150] flex items-center justify-center bg-black/60 p-6"
      onMouseDown={(e) => e.target === e.currentTarget && onClose()}
    >
      <div className="flex max-h-[90vh] w-[560px] flex-col overflow-hidden rounded-xl border border-white/10 bg-[#1f1f1f] font-[Geist,-apple-system,BlinkMacSystemFont,'Segoe_UI',sans-serif] text-[13px] text-[#e2e2e2] shadow-2xl">
        <div className="flex shrink-0 items-center justify-between px-6 pb-2 pt-5">
          <h2 className="text-[16px] font-semibold text-white">Export {noun}</h2>
          <button
            onClick={onClose}
            className="rounded p-1 text-[#ababab] hover:bg-white/5 hover:text-white"
            aria-label="Close"
          >
            <X className="size-4" strokeWidth={1.5} />
          </button>
        </div>

        <div className="min-h-0 flex-1 overflow-y-auto px-6">
          <Group>
            <Row label="Export Location">
              <Select value={s.location} options={OPTIONS.location} onChange={(v) => set("location", v)} />
            </Row>
            <Row label="File Organization">
              <div className="flex items-center gap-3">
                <Checkbox checked={s.subfolder} onChange={(v) => set("subfolder", v)} label="Put in Subfolder" />
                {s.subfolder && (
                  <TextInput
                    value={s.subfolderName}
                    onChange={(v) => set("subfolderName", v)}
                    className="flex-1"
                  />
                )}
              </div>
            </Row>
            <Row label="">
              <div className="flex items-center gap-3">
                <div className="flex items-center gap-1">
                  <Checkbox checked={s.divide} onChange={(v) => set("divide", v)} label="Divide by Rating" />
                  <span title="Puts photos in folders by their cull group, star rating or color label.">
                    <Info className="size-3 text-[#777]" strokeWidth={1.5} />
                  </span>
                </div>
                {s.divide && (
                  <Select value={s.divideBy} options={OPTIONS.divideBy} onChange={(v) => set("divideBy", v)} />
                )}
              </div>
            </Row>
          </Group>

          <Group>
            <Row label="File Naming">
              <Select value={s.naming} options={OPTIONS.naming} onChange={(v) => set("naming", v)} />
            </Row>
            {custom && (
              <>
                <Row label="">
                  <div className="flex items-center gap-2">
                    {s.naming.startsWith("Sequence") && (
                      <>
                        <TextInput value={s.start} onChange={(v) => set("start", v)} className="w-[56px]" />
                        <span className="text-[#777]">-</span>
                      </>
                    )}
                    {s.naming.includes("Custom Name") && (
                      <TextInput value={s.customName} onChange={(v) => set("customName", v)} className="flex-1" />
                    )}
                    {s.naming.endsWith("Sequence") && (
                      <>
                        <span className="text-[#777]">-</span>
                        <TextInput value={s.start} onChange={(v) => set("start", v)} className="w-[56px]" />
                      </>
                    )}
                  </div>
                </Row>
                <Row label="">
                  <span className="text-[12px] text-[#777]">Example: {exampleName(s)}</span>
                </Row>
              </>
            )}
          </Group>

          <Group>
            <Row label="Image Type">
              <Select value={s.type} options={OPTIONS.type} onChange={(v) => set("type", v)} />
            </Row>
            {hasQuality && (
              <>
                <Row label="Quality">
                  <div className="flex items-center gap-6">
                    <Radio
                      checked={s.qualityMode === "percent"}
                      onChange={() => set("qualityMode", "percent")}
                      label="Percentage"
                    />
                    <Radio
                      checked={s.qualityMode === "size"}
                      onChange={() => set("qualityMode", "size")}
                      label="Limit File Size"
                    />
                  </div>
                </Row>
                <Row label="">
                  {s.qualityMode === "percent" ? (
                    <QualitySlider value={s.quality} onChange={(v) => set("quality", v)} />
                  ) : (
                    <TextInput
                      value={s.sizeLimit}
                      onChange={(v) => set("sizeLimit", v)}
                      suffix="MB"
                      className="w-[56px]"
                    />
                  )}
                </Row>
              </>
            )}
            <Row label="Color Space">
              <Select value={s.colorSpace} options={OPTIONS.colorSpace} onChange={(v) => set("colorSpace", v)} />
            </Row>
          </Group>

          <Group>
            <Row label="Image Sizing">
              <Select value={s.sizing} options={OPTIONS.sizing} onChange={(v) => set("sizing", v)} />
            </Row>
            {s.sizing !== "Full Size" && (
              <Row label="">
                <div className="flex items-center gap-4">
                  {s.sizing === "Width & Height" ? (
                    <>
                      <TextInput prefix="W:" value={s.width} onChange={(v) => set("width", v)} className="w-[56px]" />
                      <TextInput prefix="H:" value={s.height} onChange={(v) => set("height", v)} className="w-[56px]" />
                    </>
                  ) : (
                    <TextInput value={s.edge} onChange={(v) => set("edge", v)} className="w-[56px]" />
                  )}
                  <Select value={s.sizeUnit} options={OPTIONS.sizeUnit} onChange={(v) => set("sizeUnit", v)} />
                </div>
              </Row>
            )}
            <Row label="Resolution">
              <div className="flex items-center gap-4">
                <TextInput
                  value={s.resolution}
                  onChange={(v) => set("resolution", v)}
                  className="w-[56px]"
                  bare
                />
                <Select value={s.resUnit} options={OPTIONS.resUnit} onChange={(v) => set("resUnit", v)} />
              </div>
            </Row>
          </Group>

          <Group>
            <Row label="Watermarking">
              <Select value={s.watermark} options={OPTIONS.watermark} onChange={(v) => set("watermark", v)} />
            </Row>
          </Group>

          <Group>
            <Row label="Train Profile">
              <Checkbox
                checked={s.trainProfile}
                onChange={(v) => set("trainProfile", v)}
                label="Improve my profile"
              />
            </Row>
          </Group>
        </div>

        <div className="flex shrink-0 justify-end px-6 pb-5 pt-8">
          <button
            onClick={() => onExport(s)}
            className="h-9 rounded-md bg-[#3866e6] px-5 text-[13px] font-medium text-white hover:bg-[#4573f0]"
          >
            Export {noun}
          </button>
        </div>
      </div>
    </div>
  );
}

// Quality 0–100%: thin blue track, value pill riding above the thumb,
// LOW / BEST under the ends.
function QualitySlider({ value, onChange }: { value: number; onChange: (v: number) => void }) {
  return (
    <div className="flex flex-col gap-1.5 pt-1">
      <div className="relative h-5">
        <span
          className="absolute top-0 rounded bg-white/[0.06] px-1 text-[12px] tabular-nums text-[#e2e2e2]"
          style={{ left: `${value}%`, transform: `translateX(-${value}%)` }}
        >
          {value}%
        </span>
      </div>
      <div className="relative flex h-3 items-center">
        <div className="h-[3px] w-full rounded-full bg-white/15" />
        <div className="absolute left-0 h-[3px] rounded-full bg-[#3866e6]" style={{ width: `${value}%` }} />
        {[0, 50].map((t) => (
          <span
            key={t}
            className="absolute size-[2px] rounded-full bg-white/50"
            style={{ left: `calc(${t}% + 3px)` }}
          />
        ))}
        <span
          className="pointer-events-none absolute h-3 w-[3px] rounded-[1px] bg-[#ababab]"
          style={{ left: `calc(${value}% - ${(value / 100) * 3}px)` }}
        />
        <input
          type="range"
          min={0}
          max={100}
          value={value}
          onChange={(e) => onChange(Number(e.target.value))}
          aria-label="Quality"
          className="absolute inset-0 w-full cursor-pointer opacity-0"
        />
      </div>
      <div className="flex justify-between text-[11px] font-medium uppercase tracking-[0.5px] text-[#999]">
        <span>Low</span>
        <span>Best</span>
      </div>
    </div>
  );
}

/* ------------------------------ Form pieces ------------------------------ */

function Group({ children }: { children: ReactNode }) {
  return (
    <div className="flex flex-col gap-3 border-b border-white/[0.06] py-4 first:pt-3 last:border-b-0">
      {children}
    </div>
  );
}

function Row({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="flex min-h-7 items-center">
      <span className="w-[156px] shrink-0 text-[#999]">{label}</span>
      <div className="min-w-0 flex-1">{children}</div>
    </div>
  );
}

function Select({
  value,
  options,
  onChange,
  disabled,
}: {
  value: string;
  options: readonly string[];
  onChange: (v: string) => void;
  disabled?: boolean;
}) {
  return (
    <DM.Root modal={false}>
      <DM.Trigger
        disabled={disabled}
        className="flex h-7 items-center gap-1.5 rounded text-[13px] text-[#e2e2e2] outline-none hover:text-white disabled:opacity-40 data-[state=open]:text-white"
      >
        <span className="truncate">{value}</span>
        <ChevronDown className="size-4 shrink-0 text-[#ababab]" strokeWidth={1.5} />
      </DM.Trigger>
      <DM.Portal>
        <DM.Content align="start" sideOffset={4} className={`${PANEL} min-w-[160px]`}>
          {options.map((o) => (
            <DM.Item key={o} onSelect={() => onChange(o)} className={CELL}>
              <span className="flex-1 truncate">{o}</span>
              {o === value && <Check className="size-3.5 text-[#e2e2e2]" strokeWidth={2} />}
            </DM.Item>
          ))}
        </DM.Content>
      </DM.Portal>
    </DM.Root>
  );
}

function TextInput({
  value,
  onChange,
  prefix,
  suffix,
  disabled,
  bare,
  className = "",
}: {
  /** No underline (e.g. Resolution). */
  bare?: boolean;
  value: string;
  onChange: (v: string) => void;
  prefix?: string;
  suffix?: string;
  disabled?: boolean;
  className?: string;
}) {
  return (
    <div className={`flex items-center gap-1.5 ${disabled ? "opacity-40" : ""}`}>
      {prefix && <span className="text-[#ababab]">{prefix}</span>}
      <input
        value={value}
        disabled={disabled}
        onChange={(e) => onChange(e.target.value)}
        className={`h-7 min-w-0 border-b ${bare ? "border-transparent" : "border-white/15"} bg-transparent text-[13px] text-[#e2e2e2] outline-none focus:border-[#3866e6] ${className}`}
      />
      {suffix && <span className="text-[#777]">{suffix}</span>}
    </div>
  );
}

function Checkbox({
  checked,
  onChange,
  label,
}: {
  checked: boolean;
  onChange: (v: boolean) => void;
  label: string;
}) {
  return (
    <button
      type="button"
      role="checkbox"
      aria-checked={checked}
      onClick={() => onChange(!checked)}
      className={`flex shrink-0 items-center gap-2 ${checked ? "text-[#e2e2e2]" : "text-[#ababab]"}`}
    >
      <span
        className={`flex size-3.5 items-center justify-center rounded-[3px] border ${
          checked ? "border-[#3866e6] bg-[#3866e6]" : "border-white/15 bg-white/10"
        }`}
      >
        {checked && <Check className="size-2.5 text-white" strokeWidth={3} />}
      </span>
      {label}
    </button>
  );
}

function Radio({
  checked,
  onChange,
  label,
}: {
  checked: boolean;
  onChange: () => void;
  label: string;
}) {
  return (
    <button
      type="button"
      role="radio"
      aria-checked={checked}
      onClick={onChange}
      className={`flex items-center gap-2 ${checked ? "text-[#e2e2e2]" : "text-[#ababab]"}`}
    >
      <span
        className={`flex size-3.5 items-center justify-center rounded-full border ${
          checked ? "border-[#3866e6]" : "border-white/15 bg-white/10"
        }`}
      >
        {checked && <span className="size-2 rounded-full bg-[#3866e6]" />}
      </span>
      {label}
    </button>
  );
}
