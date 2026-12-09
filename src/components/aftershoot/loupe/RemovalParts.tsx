import { useEffect, useLayoutEffect, useRef, useState, type ReactNode } from "react";
import { CaretDown, Eye, EyeSlash, X } from "@phosphor-icons/react";
import { Checkbox } from "../primitives";
import { IconTooltip } from "../IconTooltip";
import { SliderHistoryContext } from "../history/album-history";
import { SliderRow } from "./slider-primitives";
import { Section } from "./EditPanel";
import {
  cancelTool,
  commitLandscape,
  commitPeople,
  landOf,
  maskActions,
  maskUrl,
  peopleOf,
  useMaskStore,
  type Component,
  type Layer,
  type MaskLike,
  type Mode,
} from "./mask-store";
import { maskImageStyle } from "./MaskLayer";

// Object Removal's own panel pieces: the removal row (with its sub-masks and
// Add / Subtract), the People / Landscape pickers, Select Object and Brush
// options, and the menu. They started as copies of Masking's (MaskingPanel)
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

/* --------------------------------------------------------------- pickers */

const pickRow = "flex cursor-pointer items-center gap-2 text-[12px] text-neutral-200";

/** The picker's button: what it does to the removal it was opened from. */
function commitLabel(mode: Mode | undefined) {
  return mode === "subtract" ? "Subtract from removal" : "Add to removal";
}

function PickerButtons({ disabled, onCommit }: { disabled: boolean; onCommit: () => void }) {
  const { ui } = useMaskStore();
  return (
    <div className="flex gap-2">
      <button
        type="button"
        disabled={disabled}
        onClick={onCommit}
        className="rounded bg-white/[0.08] px-2 py-1 text-[12px] text-white hover:bg-white/[0.12] disabled:opacity-40"
      >
        {commitLabel(ui.tool?.mode)}
      </button>
      <button type="button" onClick={cancelTool} className="px-2 py-1 text-[12px] text-neutral-400 hover:text-white">
        Cancel
      </button>
    </div>
  );
}

export function RemovalPeoplePicker() {
  const { ui } = useMaskStore();
  const people = peopleOf().filter((p) => !ui.peopleOnly || p.id === ui.peopleOnly);
  return (
    <div className="flex flex-col gap-3">
      {people.length === 0 && <span className="text-[12px] text-neutral-400">No people detected</span>}
      {people.map((p) => (
        <div key={p.id} className="flex flex-col gap-2">
          <span className="text-[12px] text-neutral-400">{p.name}</span>
          <label className={pickRow}>
            <Checkbox checked={ui.peopleSel.includes(p.id)} onChange={() => maskActions.togglePerson(p.id)} />
            Entire Person
          </label>
          {p.parts.map((x) => {
            const key = `${p.id}:${x.key}`;
            return (
              <label key={key} className={pickRow}>
                <Checkbox checked={ui.peopleSel.includes(key)} onChange={() => maskActions.togglePerson(key)} />
                {x.label}
              </label>
            );
          })}
        </div>
      ))}
      <PickerButtons disabled={!ui.peopleSel.length} onCommit={() => commitPeople(ui.peopleSel, false)} />
    </div>
  );
}

export function RemovalLandscapePicker() {
  const { ui } = useMaskStore();
  const land = landOf();
  return (
    <div className="flex flex-col gap-3">
      <div className="flex flex-col gap-2">
        <span className="text-[12px] text-neutral-400">Landscape</span>
        {land.length === 0 && <span className="text-[12px] text-neutral-400">No landscape detected</span>}
        {land.map((x) => (
          <label key={x.key} className={pickRow}>
            <Checkbox checked={ui.landSel.includes(x.key)} onChange={() => maskActions.toggleLand(x.key)} />
            {x.label}
          </label>
        ))}
      </div>
      <PickerButtons disabled={!ui.landSel.length} onCommit={() => commitLandscape(ui.landSel, false)} />
    </div>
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

/** A removal (or the draft) as an accordion row: its sub-masks, then Add / Subtract. */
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
  const [expanded, setExpanded] = useState(true);
  // Click selects (and expands); clicking the selected row again collapses / expands it.
  const select = () => {
    if (active) {
      setExpanded((v) => !v);
      return;
    }
    setExpanded(true);
    maskActions.select(removal.id, removal.components[0]?.id ?? null);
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
        <button
          type="button"
          aria-label={active && expanded ? "Collapse" : "Expand"}
          onClick={(e) => {
            e.stopPropagation();
            select();
          }}
          className="-mr-1.5 shrink-0"
        >
          <CaretDown
            size={12}
            weight="fill"
            className={`text-neutral-400 transition-transform ${active && expanded ? "" : "-rotate-90"}`}
          />
        </button>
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
        )}
      </div>

      {active && expanded && (
        <div className="ml-[40px] flex flex-col gap-1 border-l border-white/10 pl-3">
          {removal.components.map((c, i) => (
            <PartRow key={c.id} layer={removal} comp={c} first={i === 0} />
          ))}
          <div className="flex gap-3 pt-0.5">
            <AddButton mode="add" items={addItems("add")} />
            <AddButton mode="subtract" items={addItems("subtract")} />
          </div>
        </div>
      )}

      {menu && (
        <RemovalMenu
          at={menu}
          onClose={() => setMenu(null)}
          items={[
            { label: "Rename", onClick: () => setRenaming(true) },
            { label: "Delete", onClick: () => maskActions.deleteMask(removal.id) },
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

/** One sub-mask of a removal: select it, or ✕ to take it out. */
function PartRow({ layer, comp, first }: { layer: Layer; comp: Component; first: boolean }) {
  const { ui } = useMaskStore();
  const active = ui.selComp === comp.id;
  return (
    <div
      role="button"
      tabIndex={0}
      onClick={() => maskActions.select(layer.id, comp.id)}
      onKeyDown={(e) => e.key === "Enter" && maskActions.select(layer.id, comp.id)}
      className={`-mx-1.5 flex cursor-pointer items-center gap-2 rounded px-1.5 py-1 ${
        active ? "bg-white/[0.08]" : "hover:bg-white/[0.04]"
      }`}
    >
      <RemovalThumb mask={{ components: [{ ...comp, mode: "add" }], inverted: false }} size={24} />
      <span className="min-w-0 flex-1 truncate text-[12px] text-neutral-200">
        {!first && comp.mode !== "add" ? `${MODE_LABEL[comp.mode]} · ` : ""}
        {comp.label}
      </span>
      <IconTooltip label="Remove">
        <button
          type="button"
          onClick={(e) => {
            e.stopPropagation();
            maskActions.deleteComp(layer.id, comp.id);
          }}
          className="rounded p-0.5 text-neutral-500 hover:bg-white/5 hover:text-white"
        >
          <X size={14} weight="light" />
        </button>
      </IconTooltip>
    </div>
  );
}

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

/* ------------------------------------------------------------ tool options */

/** Rectangle select / Object Brush: Feather / Edge for the next object (and Size for the brush). */
export function RemovalObjectOptions({ title, size = false }: { title: string; size?: boolean }) {
  const { ui } = useMaskStore();
  return (
    <SliderHistoryContext.Provider value={null}>
      <Section title={title}>
        {size && (
          <SliderRow
            key="obj-size"
            label="Size"
            signed={false}
            initial={(ui.brush.size / 0.4) * 100}
            max={100}
            onChange={(v) => maskActions.brush({ size: Math.max(0.004, (v / 100) * 0.4) })}
          />
        )}
        <SliderRow
          key="obj-feather"
          label="Feather"
          signed={false}
          initial={ui.objectOpts.feather}
          onChange={(v) => maskActions.objectOpts({ feather: v })}
        />
        <SliderRow
          key="obj-edge"
          label="Edge"
          initial={ui.objectOpts.edge}
          onChange={(v) => maskActions.objectOpts({ edge: v })}
        />
      </Section>
    </SliderHistoryContext.Provider>
  );
}

/** A selected object in a removal: tune its Feather / Edge after it's made. */
export function RemovalObjectEdgeOptions({ comp, layerId }: { comp: Component; layerId: string }) {
  const upd = (patch: Partial<Component>) => maskActions.updateComp(layerId, comp.id, (c) => ({ ...c, ...patch }));
  return (
    <SliderHistoryContext.Provider value={null}>
      <Section title={comp.label}>
        <SliderRow
          key={`feather-${comp.id}`}
          label="Feather"
          signed={false}
          initial={comp.feather ?? 0}
          onChange={(v) => upd({ feather: v })}
        />
        <SliderRow key={`edge-${comp.id}`} label="Edge" initial={comp.edge ?? 0} onChange={(v) => upd({ edge: v })} />
      </Section>
    </SliderHistoryContext.Provider>
  );
}

/** The removal brush's Size / Feather / Flow. */
export function RemovalBrushSliders({ compId }: { compId?: string }) {
  const { ui } = useMaskStore();
  return (
    <>
      <SliderRow
        key={`size-${compId}`}
        label="Size"
        signed={false}
        initial={(ui.brush.size / 0.4) * 100}
        max={100}
        onChange={(v) => maskActions.brush({ size: Math.max(0.004, (v / 100) * 0.4) })}
      />
      <SliderRow
        key={`feather-${compId}`}
        label="Feather"
        signed={false}
        initial={ui.brush.feather * 100}
        onChange={(v) => maskActions.brush({ feather: v / 100 })}
      />
      <SliderRow
        key={`flow-${compId}`}
        label="Flow"
        signed={false}
        initial={ui.brush.flow * 100}
        onChange={(v) => maskActions.brush({ flow: Math.max(0.01, v / 100) })}
      />
    </>
  );
}
