import {
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type ComponentType,
  type ReactNode,
} from "react";
import { Eye, EyeSlash, X } from "@phosphor-icons/react";
import {
  edge,
  radius,
  spacing,
  stroke,
  surface,
  textStyle,
  type as typeColor,
} from "@/features/import/ui-kit";
import { IconTooltip } from "../IconTooltip";
import {
  deleteRemoval,
  maskActions,
  maskUrl,
  useMaskStore,
  type Layer,
  type MaskLike,
  type Mode,
} from "./mask-store";
import { maskImageStyle } from "./MaskLayer";

// Object Removal's own panel pieces: the removal row (with its sub-masks and
// Add / Subtract), a selected object's Feather / Edge, and the menu. They started as copies of Masking's (MaskingPanel)
// and are kept apart on purpose: change them here for Object Removal only.
// What drawing does (mask-store) and the canvas (MaskLayer) stay shared.

/* ------------------------------------------------------------------ menu */

export type RemovalMenuItem = { label: string; onClick: () => void; icon?: ReactNode; heading?: boolean };

/** Small fixed-position menu. Opens above its button without room below, kept inside the window. */
export function RemovalMenu({
  at,
  anchorTop,
  items,
  onClose,
}: {
  at: { x: number; y: number };
  /** Top of the button it drops from: where it opens above when there's no room below. */
  anchorTop?: number;
  items: RemovalMenuItem[];
  onClose: () => void;
}) {
  const ref = useRef<HTMLDivElement>(null);
  const [pos, setPos] = useState<{ left: number; top: number } | null>(null);
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    const M = 8;
    const { width: w, height: h } = el.getBoundingClientRect();
    let top = at.y;
    if (top + h > window.innerHeight - M) {
      const above = (anchorTop ?? at.y) - 4 - h;
      top = above >= M ? above : Math.max(M, window.innerHeight - M - h);
    }
    const left = Math.max(M, Math.min(at.x, window.innerWidth - M - w));
    setPos({ left, top });
  }, [at.x, at.y, anchorTop, items.length]);
  useEffect(() => {
    const close = (e: PointerEvent) => !ref.current?.contains(e.target as Node) && onClose();
    const esc = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    window.addEventListener("pointerdown", close);
    window.addEventListener("keydown", esc);
    return () => {
      window.removeEventListener("pointerdown", close);
      window.removeEventListener("keydown", esc);
    };
  }, [onClose]);
  return (
    <div
      ref={ref}
      className="fixed z-50 flex min-w-[160px] flex-col rounded-md border border-white/10 bg-[#1f1f1f] py-1 shadow-xl"
      style={{ left: pos?.left ?? at.x, top: pos?.top ?? at.y, visibility: pos ? undefined : "hidden" }}
    >
      {items.map((it, i) =>
        it.heading ? (
          <div
            key={`h-${it.label}`}
            className={`px-3 pb-1 pt-1.5 text-[11px] text-neutral-500 ${i > 0 ? "mt-1 border-t border-white/10" : ""}`}
          >
            {it.label}
          </div>
        ) : (
          <button
            key={it.label}
            type="button"
            onClick={() => {
              onClose();
              it.onClick();
            }}
            className="flex items-center gap-2 px-3 py-1.5 text-left text-[12px] text-neutral-200 hover:bg-white/[0.07]"
          >
            {it.icon && <span className="text-neutral-400">{it.icon}</span>}
            {it.label}
          </button>
        ),
      )}
    </div>
  );
}

/* --------------------------------------------------- manual patch tiles */

/**
 * A Manual Patch tool: Masking's tool tile (54px box, 4px corners, 20px icon,
 * 12px label, in a 4-column grid), regular-weight icon. Lit while the tool is
 * in hand.
 */
export function RemovalToolTile({
  icon: Icon,
  label,
  active,
  onClick,
}: {
  icon: ComponentType<{ size?: number; weight?: "light" | "regular" | "fill"; color?: string }>;
  label: string;
  active: boolean;
  onClick: () => void;
}) {
  return (
    <button
      type="button"
      aria-pressed={active}
      onClick={onClick}
      className="group flex min-w-0 flex-col items-center gap-1.5"
    >
      <span
        className={`relative flex h-[54px] w-full items-center justify-center overflow-hidden rounded-[4px] border transition-colors ${
          active
            ? "border-white/40 bg-white/[0.12] text-white"
            : "border-transparent bg-white/[0.06] text-neutral-400 group-hover:bg-white/[0.1] group-hover:text-white"
        }`}
      >
        <Icon size={20} weight="regular" />
      </span>
      <span
        className={`w-full truncate text-center text-[12px] ${active ? "text-white" : "text-neutral-300 group-hover:text-white"}`}
      >
        {label}
      </span>
    </button>
  );
}

/* ------------------------------------------------- distraction type chip */

/**
 * One of the types Smart Object Removal looks for, in its opening state: an
 * icon and the name. It reads the list out — nothing to pick here, so unlike
 * the ui-kit's Pill it isn't a button (what gets removed is chosen after the
 * scan, by the checkboxes).
 */
export function DistractionChip({
  icon: Icon,
  label,
}: {
  icon: ComponentType<{ size?: number; weight?: "light" | "regular" }>;
  label: string;
}) {
  return (
    <span
      className="inline-flex items-center"
      style={{
        gap: spacing[6],
        height: 28,
        boxSizing: "border-box",
        padding: `0 ${spacing[10]}`,
        borderRadius: radius.sm,
        border: `${stroke[0]} solid ${edge.subtle}`,
        background: surface.elevated,
        color: typeColor.muted,
      }}
    >
      <Icon size={14} weight="regular" />
      <span style={{ ...textStyle("body-13"), color: typeColor.secondary, whiteSpace: "nowrap" }}>
        {label}
      </span>
    </span>
  );
}

/* ----------------------------------------------------------- removal row */

export function RemovalThumb({ mask, size }: { mask: MaskLike; size: number }) {
  const { ui } = useMaskStore();
  const a = ui.aspect || 1.5;
  return (
    <div
      className="flex shrink-0 items-center justify-center overflow-hidden rounded bg-black"
      style={{ width: size, height: size }}
    >
      <div className="relative" style={{ width: a >= 1 ? size : size * a, height: a >= 1 ? size / a : size }}>
        {mask.components.length > 0 && (
          <div className="absolute inset-0 bg-white/80" style={maskImageStyle(maskUrl(mask, a))} />
        )}
      </div>
    </div>
  );
}

/**
 * A removal (or the draft) as one row: thumbnail, name, eye. No list of the
 * strokes / objects it's made of; selected, it shows Add / Subtract under it.
 */
export function RemovalRow({
  removal,
  active,
  draft = false,
  addItems,
}: {
  removal: Layer;
  active: boolean;
  /** The removal being drawn: no eye / rename / menu. */
  draft?: boolean;
  /** The Add / Subtract menus. */
  addItems: (mode: Mode) => RemovalMenuItem[];
}) {
  const [renaming, setRenaming] = useState(false);
  const [menu, setMenu] = useState<{ x: number; y: number } | null>(null);
  // Selects the removal itself (no part), so nothing gets armed by it.
  const select = () => {
    if (!active) maskActions.select(removal.id, null);
  };

  return (
    <div className="flex flex-col gap-1">
      <div
        role="button"
        tabIndex={0}
        aria-pressed={active}
        onClick={select}
        onKeyDown={(e) => e.target === e.currentTarget && (e.key === "Enter" || e.key === " ") && select()}
        onContextMenu={(e) => {
          e.preventDefault();
          if (!draft) setMenu({ x: e.clientX, y: e.clientY });
        }}
        className={`-mx-1.5 flex cursor-pointer items-center gap-3 rounded px-1.5 py-1 ${
          active ? "bg-white/[0.08]" : "hover:bg-white/[0.04]"
        }`}
      >
        <RemovalThumb mask={removal} size={40} />
        {renaming ? (
          <RenameInput layer={removal} onDone={() => setRenaming(false)} />
        ) : (
          <span
            className={`flex-1 truncate text-[12px] ${removal.hidden ? "text-neutral-500" : "text-white"}`}
            onDoubleClick={(e) => {
              e.stopPropagation();
              if (!draft) setRenaming(true);
            }}
          >
            {removal.name}
          </span>
        )}
        {!draft && (
          <>
          <IconTooltip label={removal.hidden ? "Show removal" : "Hide removal"}>
            <button
              type="button"
              aria-pressed={removal.hidden}
              onClick={(e) => {
                e.stopPropagation();
                maskActions.updateMask(removal.id, { hidden: !removal.hidden });
              }}
              className="rounded p-0.5 text-neutral-500 hover:bg-white/5 hover:text-white"
            >
              {removal.hidden ? <EyeSlash size={16} weight="light" /> : <Eye size={16} weight="light" />}
            </button>
          </IconTooltip>
          <IconTooltip label="Delete removal">
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                deleteRemoval(removal.id);
              }}
              className="rounded p-0.5 text-neutral-500 hover:bg-white/5 hover:text-white"
            >
              <X size={16} weight="light" />
            </button>
          </IconTooltip>
          </>
        )}
      </div>

      {active && (
        <div className="ml-[52px] flex gap-3">
          <AddButton mode="add" items={addItems("add")} />
          <AddButton mode="subtract" items={addItems("subtract")} />
        </div>
      )}

      {menu && (
        <RemovalMenu
          at={menu}
          onClose={() => setMenu(null)}
          items={[
            { label: "Rename", onClick: () => setRenaming(true) },
            { label: "Delete", onClick: () => deleteRemoval(removal.id) },
          ]}
        />
      )}
    </div>
  );
}

function RenameInput({ layer, onDone }: { layer: Layer; onDone: () => void }) {
  const [name, setName] = useState(layer.name);
  const commit = () => {
    if (name.trim()) maskActions.updateMask(layer.id, { name: name.trim() });
    onDone();
  };
  return (
    <input
      autoFocus
      value={name}
      onChange={(e) => setName(e.target.value)}
      onBlur={commit}
      onClick={(e) => e.stopPropagation()}
      onKeyDown={(e) => {
        e.stopPropagation();
        if (e.key === "Enter") commit();
        if (e.key === "Escape") onDone();
      }}
      className="min-w-0 flex-1 rounded bg-black/40 px-1 py-0.5 text-[12px] text-white outline-none"
    />
  );
}

const MODE_LABEL: Record<Mode, string> = { add: "Add", subtract: "Subtract", intersect: "Intersect" };

function AddButton({ mode, items }: { mode: Mode; items: RemovalMenuItem[] }) {
  const [at, setAt] = useState<{ x: number; y: number; top: number } | null>(null);
  return (
    <>
      <button
        type="button"
        onClick={(e) => {
          const r = e.currentTarget.getBoundingClientRect();
          setAt({ x: r.left, y: r.bottom + 4, top: r.top });
        }}
        className="text-[12px] text-neutral-400 hover:text-white"
      >
        {MODE_LABEL[mode]}
      </button>
      {at && <RemovalMenu at={at} anchorTop={at.top} onClose={() => setAt(null)} items={items} />}
    </>
  );
}
