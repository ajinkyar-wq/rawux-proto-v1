import { useEffect, useRef, useState } from "react";
import {
  ArrowBendDownRight,
  CheckCircle,
  DotsThree,
  FolderSimple,
  Flag,
  MagicWand,
  PaintBrush,
  PencilSimple,
  Plus,
  PlusCircle,
  Trash,
  UploadSimple,
} from "@phosphor-icons/react";
import { Menu, type MenuEntry } from "@/features/import/ui-kit/components/Menu";
import { SettingsModal } from "../modals/SettingsModal";
import { Checkbox, Dropdown } from "../primitives";
import type { SegmentRunKind } from "./search-store";
import { ui } from "./search-ui";

// List view's segments: AI sections and the user's own segments share one
// card (CanvasGrid's grouped layout). Each card's ⋯ menu follows the PRD
// ("Semantic search in Aftershoot"):
//   • acting on a set: its own cull settings, its own AI edit profile, its own
//     retouching, exported separately;
//   • correcting a section: move the selected photos in;
//   • and renaming (the user's own) / deleting (any; a deleted AI section's
//     photos become Unassigned).

export type SegmentAction = "cull" | "edit" | "retouch" | "export";

const ACTIONS: Array<{ action: SegmentAction; label: string; icon: typeof Flag }> = [
  { action: "cull", label: "Cull with its own settings", icon: Flag },
  { action: "edit", label: "Edit with its own AI profile", icon: MagicWand },
  { action: "retouch", label: "Retouch with its own settings", icon: PaintBrush },
  { action: "export", label: "Export separately", icon: UploadSimple },
];

export function SegmentMenu({
  name,
  selectedCount,
  onMoveHere,
  onAction,
  onRename,
  onDelete,
  hidden = [],
}: {
  name: string;
  /** Actions this album can't run (a tethered album has no Cull). */
  hidden?: SegmentAction[];
  /** Grid selection size; offers "Move N photos here" when > 0. */
  selectedCount: number;
  onMoveHere: () => void;
  onAction: (action: SegmentAction) => void;
  /** User segments only. */
  onRename?: () => void;
  onDelete?: () => void;
}) {
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLButtonElement>(null);
  const entries: MenuEntry[] = [
    { kind: "header", key: "h", label: `Apply to “${name}”` },
    ...ACTIONS.filter((a) => !hidden.includes(a.action)).map(({ action, label, icon }) => ({
      key: action,
      label,
      icon,
      onSelect: () => onAction(action),
    })),
    ...(selectedCount > 0
      ? [
          { kind: "divider" as const, key: "d0" },
          {
            key: "move",
            label: `Move ${selectedCount} selected photo${selectedCount === 1 ? "" : "s"} here`,
            icon: ArrowBendDownRight,
            onSelect: onMoveHere,
          },
        ]
      : []),
    ...(onRename || onDelete ? [{ kind: "divider" as const, key: "d1" }] : []),
    ...(onRename
      ? [{ key: "rename", label: "Rename", icon: PencilSimple, onSelect: onRename }]
      : []),
    ...(onDelete
      ? [
          {
            key: "delete",
            label: "Delete segment",
            icon: Trash,
            isDanger: true,
            onSelect: onDelete,
          },
        ]
      : []),
  ];
  return (
    <>
      <button
        ref={ref}
        onClick={() => setOpen((o) => !o)}
        title="Segment actions"
        aria-label={`${name} actions`}
        className={`${ui.iconBtn("md")} ${open ? "bg-[var(--ui-surface-clear--default--active)] text-[var(--ui-type-0)]" : ""}`}
      >
        <DotsThree size={16} weight="bold" />
      </button>
      <Menu
        isOpen={open}
        onClose={() => setOpen(false)}
        anchorRef={ref}
        entries={entries}
        align="right"
        minWidth={240}
      />
    </>
  );
}

/** Inline name field, used to name a new segment or rename one. */
export function SegmentNameInput({
  initial = "",
  placeholder,
  onDone,
  className = "",
}: {
  initial?: string;
  placeholder?: string;
  onDone: (name: string | null) => void;
  className?: string;
}) {
  const [value, setValue] = useState(initial);
  const ref = useRef<HTMLInputElement>(null);
  useEffect(() => ref.current?.select(), []);
  return (
    <input
      ref={ref}
      autoFocus
      value={value}
      placeholder={placeholder}
      aria-label="Segment name"
      onClick={(e) => e.stopPropagation()}
      onChange={(e) => setValue(e.target.value)}
      onBlur={() => onDone(value.trim() || null)}
      onKeyDown={(e) => {
        e.stopPropagation();
        if (e.key === "Enter") onDone(value.trim() || null);
        if (e.key === "Escape") onDone(null);
      }}
      className={`${ui.input} ${className}`}
    />
  );
}

/** The card after the last segment: "+ Add Segment" (Figma, list view). */
export function AddSegment({
  selectedCount,
  onCreate,
}: {
  selectedCount: number;
  /** Creates the segment with the grid's selected photos (if any). */
  onCreate: (name: string) => void;
}) {
  const [naming, setNaming] = useState(false);
  if (naming)
    return (
      <div className="flex h-[34px] items-center gap-2 rounded-[var(--ui-rounded-lg)] border border-[var(--ui-edge-5)] bg-[var(--ui-surface-1)] px-2">
        <SegmentNameInput
          placeholder="Segment name"
          className="h-6! min-w-0 flex-1"
          onDone={(name) => {
            if (name) onCreate(name);
            setNaming(false);
          }}
        />
        <span className="shrink-0 pr-1 text-[11px] leading-4 text-[var(--ui-type-3)]">
          {selectedCount > 0
            ? `With ${selectedCount} selected photo${selectedCount === 1 ? "" : "s"}`
            : "Empty: move photos in from a segment’s ⋯ menu"}
        </span>
      </div>
    );
  return (
    <button
      onClick={() => setNaming(true)}
      className={`flex h-[34px] w-full items-center justify-center gap-1.5 rounded-[var(--ui-rounded-lg)] border border-[var(--ui-edge-6)] text-[13px] leading-4 text-[var(--ui-type-2)] transition-colors duration-150 hover:border-[var(--ui-edge-5)] hover:bg-[var(--ui-surface-1)] hover:text-[var(--ui-type-1)] ${ui.focusRing}`}
    >
      <Plus size={16} />
      Add Segment
    </button>
  );
}

/**
 * Segments setup: which AI segments this wedding is organised into
 * (Storyline's "Pick Segment to Organize"). A one-time step, asked the first
 * time an album's list view is opened, and again from the list icon while the
 * list view is showing. The pick is the photographer's preference, shared by
 * every wedding album.
 */
export function SegmentSetupModal({
  genre,
  segments,
  picked,
  onConfirm,
  onClose,
}: {
  /** "Wedding". */
  genre: string;
  segments: Array<{ id: string; name: string }>;
  /** The current preference; the modal edits a draft of it. */
  picked: string[];
  onConfirm: (ids: string[]) => void;
  onClose: () => void;
}) {
  const [draft, setDraft] = useState(() => {
    const valid = segments.filter((s) => picked.includes(s.id)).map((s) => s.id);
    return valid.length ? valid : segments.map((s) => s.id);
  });
  const draftSet = new Set(draft);
  const count = draft.length;
  const all = count === segments.length;

  useEscapeToClose(onClose);

  const toggle = (id: string) =>
    setDraft(
      draftSet.has(id)
        ? draft.filter((x) => x !== id)
        : segments.filter((x) => x.id === id || draftSet.has(x.id)).map((x) => x.id),
    );

  return (
    <SettingsModal
      title="Organise into segments"
      onClose={onClose}
      widthClass="w-[520px] max-w-full"
      footer={
        <>
          <p className="text-[11px] leading-4 text-[var(--ui-type-3)]">
            Applies to every {genre.toLowerCase()} album
          </p>
          <div className="flex items-center gap-2">
            <button
              onClick={onClose}
              className={`h-7 rounded-md px-3 text-[12px] font-medium text-[var(--ui-type-2)] transition-colors duration-150 hover:bg-white/5 hover:text-[var(--ui-type-1)] ${ui.focusRing}`}
            >
              Not now
            </button>
            <button
              autoFocus
              onClick={() => onConfirm(draft)}
              className={`flex h-7 items-center justify-center rounded-md bg-[#3b5bff] px-3 text-[12px] font-medium text-white transition-colors duration-150 hover:bg-[#4866ff] ${ui.focusRing}`}
            >
              Organise photos
            </button>
          </div>
        </>
      }
    >
      <p className="max-w-[60ch] text-[12px] leading-[18px] text-[var(--ui-type-2)]">
        AI groups this {genre.toLowerCase()}&rsquo;s photos into the moments you pick. Each one
        becomes a segment in the list view.
      </p>

      <div className="mb-2 mt-4 flex items-baseline justify-between">
        <span className="text-[11px] tabular-nums leading-4 text-[var(--ui-type-3)]">
          {count} of {segments.length} selected
        </span>
        {!all && (
          <button
            onClick={() => setDraft(segments.map((s) => s.id))}
            className={`rounded-sm text-[11px] font-medium leading-4 text-[var(--ui-type-2)] transition-colors duration-150 hover:text-[var(--ui-type-0)] ${ui.focusRing}`}
          >
            Select all
          </button>
        )}
      </div>

      <div className="flex flex-wrap gap-2" role="group" aria-label={`${genre} segments`}>
        {segments.map((s) => {
          const on = draftSet.has(s.id);
          // At least one stays picked, or there'd be nowhere to put the photos.
          const locked = on && count === 1;
          return (
            <button
              key={s.id}
              type="button"
              aria-pressed={on}
              disabled={locked}
              onClick={() => toggle(s.id)}
              className={`flex h-7 items-center gap-1.5 rounded-full border-[0.5px] pl-1 pr-3 text-[12px] font-medium leading-4 transition-colors duration-150 disabled:cursor-default ${ui.focusRing} ${
                on
                  ? "border-[var(--ui-edge-4)] bg-[var(--ui-surface-3)] text-[var(--ui-type-0)]"
                  : "border-[var(--ui-edge-6)] text-[var(--ui-type-2)] hover:border-[var(--ui-edge-4)] hover:text-[var(--ui-type-1)]"
              }`}
            >
              {on ? (
                <CheckCircle size={20} weight="fill" className="text-[var(--ui-type-accent)]" />
              ) : (
                <PlusCircle size={20} className="text-[var(--ui-type-3)]" />
              )}
              {s.name}
            </button>
          );
        })}
      </div>
    </SettingsModal>
  );
}

/** Esc closes a modal, and no grid shortcut fires underneath while it's open. */
function useEscapeToClose(onClose: () => void) {
  const ref = useRef(onClose);
  ref.current = onClose;
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== "Escape") return;
      e.stopPropagation();
      ref.current();
    };
    window.addEventListener("keydown", onKey, true);
    return () => window.removeEventListener("keydown", onKey, true);
  }, []);
}

const RUN_ICON: Record<SegmentRunKind, typeof Flag> = {
  cull: Flag,
  edit: MagicWand,
  retouch: PaintBrush,
  export: UploadSimple,
};

/**
 * On a segment card, after its title: what's been run on it with its own
 * settings ("Automated cull", "AI profile: Moody", "Exported · JPEG").
 */
export function SegmentTags({ applied }: { applied?: Partial<Record<SegmentRunKind, string>> }) {
  const runs = (Object.keys(RUN_ICON) as SegmentRunKind[]).filter((k) => applied?.[k]);
  if (!runs.length) return null;
  return (
    <span className="flex min-w-0 shrink items-center gap-1 overflow-hidden">
      {runs.map((k) => {
        const Icon = RUN_ICON[k];
        return (
          <span
            key={k}
            title={applied![k]}
            className="flex h-5 shrink-0 items-center gap-1 whitespace-nowrap rounded-[var(--ui-rounded-sm)] bg-[var(--ui-surface-3)] px-1.5 text-[11px] leading-4 text-[var(--ui-type-2)]"
          >
            <Icon size={12} className="shrink-0 text-[var(--ui-type-3)]" />
            {applied![k]}
          </span>
        );
      })}
    </span>
  );
}

/**
 * Floats above a settings modal opened from a segment's ⋯ menu, through every
 * step of it, so the settings read as this segment's own, not the album's.
 */
export function SegmentScopeLabel({ name, count }: { name: string; count: number }) {
  return (
    <div
      role="status"
      className="pointer-events-none fixed left-1/2 top-6 z-[60] flex h-7 -translate-x-1/2 items-center gap-1.5 whitespace-nowrap rounded-full border border-[var(--ui-edge-5)] bg-[var(--ui-surface-2)] pl-2.5 pr-3 text-[12px] font-medium leading-4 text-[var(--ui-type-1)] shadow-[var(--ui-shadow-elevated)]"
    >
      <span className="h-1.5 w-1.5 rounded-full bg-[var(--ui-type-accent)]" aria-hidden />
      Only for “{name}”
      <span className="tabular-nums text-[var(--ui-type-3)]">
        · {count} photo{count === 1 ? "" : "s"}
      </span>
    </div>
  );
}

const EXPORT_FORMATS = ["JPEG", "TIFF", "DNG", "Original files"];
const EXPORT_SIZES = ["Full size", "Long edge 4096 px", "Long edge 2048 px", "Long edge 1080 px"];

/**
 * Export a segment separately (PRD: quick sets "exported separately"). A
 * prototype flow: settings, then a progress run that ends in a confirmation.
 * Nothing is written to disk.
 */
export function SegmentExportModal({
  album,
  name,
  count,
  onClose,
  onExported,
}: {
  album: string;
  name: string;
  count: number;
  onClose: () => void;
  /** Called once the export finishes, with a short label for the segment card. */
  onExported: (label: string) => void;
}) {
  const [format, setFormat] = useState(EXPORT_FORMATS[0]);
  const [size, setSize] = useState(EXPORT_SIZES[0]);
  const [withEdits, setWithEdits] = useState(true);
  const [phase, setPhase] = useState<"settings" | "exporting" | "done">("settings");
  const [done, setDone] = useState(0);
  const originals = format === "Original files";
  const destination = `~/Pictures/Aftershoot/${album}/${name}`;
  useEscapeToClose(onClose);

  // About two seconds whatever the count.
  useEffect(() => {
    if (phase !== "exporting") return;
    const step = Math.max(1, Math.ceil(count / 28));
    const t = window.setInterval(() => setDone((d) => Math.min(count, d + step)), 70);
    return () => window.clearInterval(t);
  }, [phase, count]);
  const finished = useRef(false);
  useEffect(() => {
    if (phase !== "exporting" || done < count || finished.current) return;
    finished.current = true;
    setPhase("done");
    onExported(`Exported · ${originals ? "Originals" : format}`);
  }, [phase, done, count, format, originals, onExported]);

  const photosLabel = `${count} photo${count === 1 ? "" : "s"}`;
  const row = (label: string, control: React.ReactNode) => (
    <div className="grid grid-cols-[88px_1fr] items-center gap-3">
      <span className="text-[12px] leading-4 text-[var(--ui-type-2)]">{label}</span>
      {control}
    </div>
  );
  const ghost = `h-7 rounded-md px-3 text-[12px] font-medium text-[var(--ui-type-2)] transition-colors duration-150 hover:bg-white/5 hover:text-[var(--ui-type-1)] ${ui.focusRing}`;
  const primary = `flex h-7 items-center justify-center rounded-md bg-[#3b5bff] px-3 text-[12px] font-medium text-white transition-colors duration-150 hover:bg-[#4866ff] disabled:pointer-events-none disabled:opacity-50 ${ui.focusRing}`;

  return (
    <SettingsModal
      title={`Export “${name}”`}
      onClose={onClose}
      widthClass="w-[440px] max-w-full"
      footer={
        phase === "done" ? (
          <button autoFocus onClick={onClose} className={`${primary} ml-auto`}>
            Done
          </button>
        ) : (
          <>
            <span className="text-[11px] tabular-nums leading-4 text-[var(--ui-type-3)]">
              {photosLabel}
            </span>
            <div className="flex items-center gap-2">
              <button onClick={onClose} className={ghost}>
                Cancel
              </button>
              <button
                autoFocus
                disabled={phase === "exporting" || count === 0}
                onClick={() => setPhase("exporting")}
                className={primary}
              >
                {phase === "exporting" ? "Exporting…" : `Export ${photosLabel}`}
              </button>
            </div>
          </>
        )
      }
    >
      {phase === "settings" ? (
        <div className="flex flex-col gap-3 pt-1">
          {row("Format", <Dropdown value={format} options={EXPORT_FORMATS} onChange={setFormat} />)}
          {!originals &&
            row("Size", <Dropdown value={size} options={EXPORT_SIZES} onChange={setSize} />)}
          {!originals &&
            row(
              "Edits",
              <label className="flex cursor-pointer items-center gap-2 text-[12px] leading-4 text-[var(--ui-type-1)]">
                <Checkbox checked={withEdits} onChange={setWithEdits} />
                Apply edits and retouching
              </label>,
            )}
          {row(
            "Save to",
            <span
              title={destination}
              className="flex h-7 min-w-0 items-center gap-1.5 rounded-md border border-white/10 bg-[#111] px-2 text-[12px] leading-4 text-[var(--ui-type-1)]"
            >
              <FolderSimple size={14} className="shrink-0 text-[var(--ui-type-3)]" />
              <span className="truncate">{destination}</span>
            </span>,
          )}
        </div>
      ) : phase === "exporting" ? (
        <div className="flex flex-col gap-2 py-3" role="status" aria-live="polite">
          <div className="flex items-baseline justify-between text-[12px] leading-4">
            <span className="text-[var(--ui-type-1)]">Exporting {name}</span>
            <span className="tabular-nums text-[var(--ui-type-3)]">
              {done} of {count}
            </span>
          </div>
          <div className="h-1 overflow-hidden rounded-full bg-white/10">
            <div
              className="h-full rounded-full bg-[#3b5bff] transition-[width] duration-75 ease-linear"
              style={{ width: `${count ? (done / count) * 100 : 0}%` }}
            />
          </div>
        </div>
      ) : (
        <div className="flex items-start gap-2.5 py-3" role="status">
          <CheckCircle size={20} weight="fill" className="shrink-0 text-[#2ecc71]" />
          <div className="flex min-w-0 flex-col gap-1">
            <span className="text-[13px] font-medium leading-5 text-[var(--ui-type-0)]">
              Exported {photosLabel}
            </span>
            <span
              className="truncate text-[12px] leading-4 text-[var(--ui-type-2)]"
              title={destination}
            >
              {destination}
            </span>
          </div>
        </div>
      )}
    </SettingsModal>
  );
}
