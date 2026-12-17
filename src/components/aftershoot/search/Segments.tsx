import { useEffect, useRef, useState } from "react";
import {
  ArrowBendDownRight,
  CheckCircle,
  DotsThree,
  Flag,
  MagicWand,
  PaintBrush,
  PencilSimple,
  Plus,
  PlusCircle,
  SlidersHorizontal,
  Trash,
  UploadSimple,
} from "@phosphor-icons/react";
import { Menu, type MenuEntry } from "@/features/import/ui-kit/components/Menu";
import { ui } from "./search-ui";

// List view's segments: AI sections and the user's own segments share one
// card (CanvasGrid's grouped layout). Each card's ⋯ menu is the path to acting
// on it (PRD: cull / edit / retouch / export a set), to correcting it (move
// the selected photos in) and, for the user's own, to renaming or deleting.

export type SegmentAction = "cull" | "edit" | "retouch" | "export";

const ACTIONS: Array<{ action: SegmentAction; label: string; icon: typeof Flag }> = [
  { action: "cull", label: "Cull with different settings", icon: Flag },
  { action: "edit", label: "Apply an AI edit profile", icon: MagicWand },
  { action: "retouch", label: "Retouch", icon: PaintBrush },
  { action: "export", label: "Export", icon: UploadSimple },
];

export function SegmentMenu({
  name,
  selectedCount,
  onMoveHere,
  onAction,
  onRename,
  onDelete,
}: {
  name: string;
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
    ...ACTIONS.map(({ action, label, icon }) => ({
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
 * The user's segment preference, at the end of the list view: which AI
 * segments albums are organised into (Storyline's "Pick Segment to
 * Organize"). Collapsed it's one line; open it's the chip picker, inline so
 * the cards above stay in view while they regroup.
 */
export function SegmentPicker({
  genre,
  segments,
  picked,
  onChange,
}: {
  /** "Wedding". */
  genre: string;
  segments: Array<{ id: string; name: string }>;
  picked: string[];
  onChange: (ids: string[]) => void;
}) {
  const [open, setOpen] = useState(false);
  const pickedSet = new Set(picked);
  const count = segments.filter((s) => pickedSet.has(s.id)).length;

  if (!open)
    return (
      <button
        onClick={() => setOpen(true)}
        className={`flex h-[34px] w-full items-center justify-center gap-1.5 rounded-[var(--ui-rounded-lg)] border border-[var(--ui-edge-6)] text-[13px] leading-4 text-[var(--ui-type-2)] transition-colors duration-150 hover:border-[var(--ui-edge-5)] hover:bg-[var(--ui-surface-1)] hover:text-[var(--ui-type-1)] ${ui.focusRing}`}
      >
        <SlidersHorizontal size={16} />
        Choose segments
        <span className="tabular-nums text-[var(--ui-type-3)]">
          {count}/{segments.length}
        </span>
      </button>
    );

  return (
    <section
      aria-label="Choose segments"
      className="flex flex-col gap-3 rounded-[var(--ui-rounded-lg)] border border-[var(--ui-edge-5)] bg-[var(--ui-surface-1)] p-3"
    >
      <div className="flex items-baseline gap-1.5">
        <h3 className="text-[13px] font-medium leading-4 text-[var(--ui-type-1)]">
          {genre} · Pick segments to organise
        </h3>
        <span className="text-[12px] tabular-nums leading-4 text-[var(--ui-type-3)]">
          ({count}/{segments.length})
        </span>
      </div>
      <div className="flex flex-wrap gap-2">
        {segments.map((s) => {
          const on = pickedSet.has(s.id);
          // At least one segment stays picked, or there'd be nowhere to put the photos.
          const locked = on && count === 1;
          return (
            <button
              key={s.id}
              type="button"
              aria-pressed={on}
              disabled={locked}
              title={
                locked
                  ? undefined
                  : on
                    ? `Stop organising into ${s.name}`
                    : `Organise into ${s.name}`
              }
              onClick={() =>
                onChange(
                  on
                    ? picked.filter((id) => id !== s.id)
                    : segments.filter((x) => x.id === s.id || pickedSet.has(x.id)).map((x) => x.id),
                )
              }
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
      <div className="flex items-center justify-between gap-3">
        <p className="text-[11px] leading-4 text-[var(--ui-type-3)]">
          Photos regroup into the segments you pick. Applies to every {genre.toLowerCase()} album.
        </p>
        <button onClick={() => setOpen(false)} className={ui.ghostBtn}>
          Done
        </button>
      </div>
    </section>
  );
}
