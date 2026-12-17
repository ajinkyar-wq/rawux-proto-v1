import { useEffect, useRef, useState } from "react";
import {
  ArrowBendUpRight,
  BookmarkSimple,
  DotsThree,
  Flag,
  MagicWand,
  MinusCircle,
  PaintBrush,
  PencilSimple,
  Plus,
  Sparkle,
  Trash,
  UploadSimple,
} from "@phosphor-icons/react";
import { Menu, type MenuEntry } from "@/features/import/ui-kit/components/Menu";
import type { SetScope } from "./search-store";
import type { QuickSetCount, SectionCount } from "./use-album-search";
import { AI_ACCENT, Spinner, ui } from "./search-ui";

// Second row under the view bar: AI sections and quick sets as one concept.
// Each is a pill that scopes the grid (search then applies inside it); its ⋯
// menu is the path to acting on the set. With photos selected, "Move" files
// them into a section (correcting the AI) or a quick set.

export type SetAction = "cull" | "edit" | "retouch" | "export";

const ACTIONS: Array<{ action: SetAction; label: string; icon: typeof Flag }> = [
  { action: "cull", label: "Cull with different settings", icon: Flag },
  { action: "edit", label: "Apply an AI edit profile", icon: MagicWand },
  { action: "retouch", label: "Retouch", icon: PaintBrush },
  { action: "export", label: "Export", icon: UploadSimple },
];

// Same divider as the view bar above (./primitives).
const Divider = () => <div className="mx-1 h-4 w-px shrink-0 bg-white/10" />;

function MenuButton({
  entries,
  visible,
  title,
}: {
  entries: MenuEntry[];
  visible: boolean;
  title: string;
}) {
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLButtonElement>(null);
  return (
    <>
      <button
        ref={ref}
        onClick={() => setOpen((o) => !o)}
        title={title}
        className={`mr-0.5 ${ui.iconBtn("md")} focus-visible:opacity-100 ${
          visible || open ? "opacity-100" : "opacity-0 group-hover:opacity-100"
        } ${open ? "bg-[var(--ui-surface-clear--default--active)] text-[var(--ui-type-0)]" : ""}`}
      >
        <DotsThree size={14} weight="bold" />
      </button>
      <Menu
        isOpen={open}
        onClose={() => setOpen(false)}
        anchorRef={ref}
        entries={entries}
        minWidth={220}
      />
    </>
  );
}

function Pill({
  active,
  label,
  count,
  onClick,
  menu,
}: {
  active: boolean;
  label: React.ReactNode;
  count: number;
  onClick: () => void;
  menu?: React.ReactNode;
}) {
  return (
    <div className={ui.pill(active)}>
      <button
        onClick={onClick}
        aria-pressed={active}
        className={`flex h-full items-center gap-1.5 whitespace-nowrap rounded-[var(--ui-rounded-sm)] pl-2 ${menu ? "pr-1" : "pr-2"} text-[12px] transition-colors duration-200 ${ui.focusRing} ${
          active
            ? "text-[var(--ui-type-0)]"
            : "text-[var(--ui-type-2)] hover:text-[var(--ui-type-1)]"
        }`}
      >
        {label}
        <span
          className={`text-[11px] tabular-nums ${active ? "text-[var(--ui-type-2)]" : "text-[var(--ui-type-3)]"}`}
        >
          {count}
        </span>
      </button>
      {menu}
    </div>
  );
}

function RenameInput({
  initial,
  onDone,
}: {
  initial: string;
  onDone: (name: string | null) => void;
}) {
  const [value, setValue] = useState(initial);
  const ref = useRef<HTMLInputElement>(null);
  useEffect(() => ref.current?.select(), []);
  return (
    <input
      ref={ref}
      autoFocus
      value={value}
      onChange={(e) => setValue(e.target.value)}
      onBlur={() => onDone(value.trim() || null)}
      onKeyDown={(e) => {
        if (e.key === "Enter") onDone(value.trim() || null);
        if (e.key === "Escape") onDone(null);
      }}
      className={`${ui.input} h-6! w-40 shrink-0`}
    />
  );
}

export function SetsBar({
  totalCount,
  sections,
  sectionsEnabled,
  sectionsStatus,
  quickSets,
  scope,
  onScopeChange,
  selectedCount,
  onMoveToSection,
  onAddToQuickSet,
  onRemoveFromQuickSet,
  onRenameQuickSet,
  onDeleteQuickSet,
  onSetAction,
}: {
  totalCount: number;
  /** null while the album is still being organised. */
  sections: SectionCount[] | null;
  sectionsEnabled: boolean;
  sectionsStatus: string;
  quickSets: QuickSetCount[];
  scope: SetScope;
  onScopeChange: (scope: SetScope) => void;
  selectedCount: number;
  onMoveToSection: (sectionId: string) => void;
  onAddToQuickSet: (setId: string) => void;
  onRemoveFromQuickSet: (setId: string) => void;
  onRenameQuickSet: (setId: string, name: string) => void;
  onDeleteQuickSet: (setId: string) => void;
  onSetAction: (action: SetAction, setName: string) => void;
}) {
  const [renaming, setRenaming] = useState<string | null>(null);
  const [moveOpen, setMoveOpen] = useState(false);
  const moveRef = useRef<HTMLButtonElement>(null);

  const isActive = (s: SetScope) =>
    s.type === scope.type &&
    (s.type === "all" || (scope.type !== "all" && "id" in s && s.id === scope.id));
  const toggle = (s: SetScope) => onScopeChange(isActive(s) ? { type: "all" } : s);

  const actionEntries = (name: string): MenuEntry[] => [
    { kind: "header", key: "h", label: `Apply to “${name}”` },
    ...ACTIONS.map(({ action, label, icon }) => ({
      key: action,
      label,
      icon,
      onSelect: () => onSetAction(action, name),
    })),
  ];

  const activeQuickSet =
    scope.type === "quickset" ? quickSets.find((q) => q.id === scope.id) : undefined;
  const moveEntries: MenuEntry[] = [
    ...(sections?.length
      ? [
          { kind: "header" as const, key: "sec-h", label: "Move to section" },
          ...sections.map((s) => ({
            key: `sec-${s.id}`,
            label: s.name,
            icon: Sparkle,
            onSelect: () => onMoveToSection(s.id),
          })),
        ]
      : []),
    ...(quickSets.length
      ? [
          ...(sections?.length ? [{ kind: "divider" as const, key: "d1" }] : []),
          { kind: "header" as const, key: "qs-h", label: "Add to quick set" },
          ...quickSets.map((q) => ({
            key: `qs-${q.id}`,
            label: q.name,
            icon: Plus,
            onSelect: () => onAddToQuickSet(q.id),
          })),
        ]
      : []),
    ...(activeQuickSet
      ? [
          { kind: "divider" as const, key: "d2" },
          {
            key: "remove",
            label: `Remove from “${activeQuickSet.name}”`,
            icon: MinusCircle,
            onSelect: () => onRemoveFromQuickSet(activeQuickSet.id),
          },
        ]
      : []),
  ];

  return (
    <div className="flex h-9 shrink-0 items-center gap-1 border-b border-white/5 bg-[#1a1a1a] px-3">
      <div className="no-scrollbar flex min-w-0 flex-1 items-center gap-1 overflow-x-auto">
        <Pill
          active={scope.type === "all"}
          label="All photos"
          count={totalCount}
          onClick={() => onScopeChange({ type: "all" })}
        />

        {sectionsEnabled && (
          <>
            <Divider />
            <span className={ui.groupLabel} title="Sections organised by AI">
              <Sparkle size={12} weight="fill" style={{ color: AI_ACCENT }} />
              Sections
            </span>
            {sections == null ? (
              <span className={`flex items-center gap-1.5 ${ui.hint}`}>
                <Spinner size={10} />
                {sectionsStatus}
              </span>
            ) : (
              sections
                .filter((s) => s.count > 0 || isActive({ type: "section", id: s.id }))
                .map((s) => (
                  <Pill
                    key={s.id}
                    active={isActive({ type: "section", id: s.id })}
                    label={s.name}
                    count={s.count}
                    onClick={() => toggle({ type: "section", id: s.id })}
                    menu={
                      <MenuButton
                        title="Section actions"
                        visible={isActive({ type: "section", id: s.id })}
                        entries={actionEntries(s.name)}
                      />
                    }
                  />
                ))
            )}
          </>
        )}

        <Divider />
        <span className={ui.groupLabel}>
          <BookmarkSimple size={12} weight="fill" />
          Quick sets
        </span>
        {quickSets.length === 0 && (
          <span className={ui.hint}>Search, then Save set to keep results here</span>
        )}
        {quickSets.map((q) =>
          renaming === q.id ? (
            <RenameInput
              key={q.id}
              initial={q.name}
              onDone={(name) => {
                if (name) onRenameQuickSet(q.id, name);
                setRenaming(null);
              }}
            />
          ) : (
            <Pill
              key={q.id}
              active={isActive({ type: "quickset", id: q.id })}
              label={<span className="max-w-[160px] truncate">{q.name}</span>}
              count={q.count}
              onClick={() => toggle({ type: "quickset", id: q.id })}
              menu={
                <MenuButton
                  title="Quick set actions"
                  visible={isActive({ type: "quickset", id: q.id })}
                  entries={[
                    ...actionEntries(q.name),
                    { kind: "divider", key: "d" },
                    {
                      key: "rename",
                      label: "Rename",
                      icon: PencilSimple,
                      onSelect: () => setRenaming(q.id),
                    },
                    {
                      key: "delete",
                      label: "Delete set",
                      icon: Trash,
                      isDanger: true,
                      onSelect: () => onDeleteQuickSet(q.id),
                    },
                  ]}
                />
              }
            />
          ),
        )}
      </div>

      {selectedCount > 0 && moveEntries.length > 0 && (
        <>
          <button
            ref={moveRef}
            onClick={() => setMoveOpen((o) => !o)}
            className={ui.action(moveOpen)}
          >
            <ArrowBendUpRight size={14} />
            Move {selectedCount} photo{selectedCount === 1 ? "" : "s"}
          </button>
          <Menu
            isOpen={moveOpen}
            onClose={() => setMoveOpen(false)}
            anchorRef={moveRef}
            entries={moveEntries}
            align="right"
            minWidth={220}
          />
        </>
      )}
    </div>
  );
}
